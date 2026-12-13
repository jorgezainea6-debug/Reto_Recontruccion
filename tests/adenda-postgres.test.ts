import { createHash, randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as seed } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { cancel, reserve } from "../src/server/services/asignaciones";
import { listAlerts, reviewAlert } from "../src/server/services/revisiones";
import { listSuppliers, newSupplier, registerSupplier, supplierCategories, validateSupplier } from "../src/server/services/proveedores";
import { extractionControls, registerInvoice, reviewInvoice } from "../src/server/services/facturas";
import { registerReceipt, reviewReceipt } from "../src/server/services/recibidos";
import { evaluatePayment, simulatePayment } from "../src/server/services/pagos";
import { createEmergency } from "../src/server/services/emergencias";
import { createItem } from "../src/server/services/rubros";
import { getImpact } from "../src/server/services/impacto";
import { snapshot } from "../src/server/services/presupuesto";
import type { InvoiceExtraction } from "../src/server/integrations/ml";
import { testPool, context, next, cmd, order, url, enable } from "./budget-fixtures";
import { bill, blocked, delivery, isolatedEmergency, ok, pdf } from "./documental-fixtures";

vi.mock("server-only", () => ({}));

type Extracted = Extract<InvoiceExtraction, { estado: "EXTRAIDA" }>;
const extracted = (over: Partial<Extracted> = {}): Extracted => ({ estado: "EXTRAIDA", version: "t", formato: "XML_UBL_DIAN",
  sha256: "0".repeat(64), requiere_correccion_manual: [], linea_unica: null, moneda: null, comparacion_precios: [],
  campos: { subtotal: { valor: "15000000.00", confianza: 0.99, fuente: "XML" }, impuestos: { valor: "0.00", confianza: 0.95, fuente: "XML" },
    total: { valor: "15000000.00", confianza: 0.99, fuente: "XML" } },
  lineas: [{ descripcion: "Agua", cantidad: "10000", unidad: "94", precio_unitario: "1500", valor: "15000000.00", confianza: 0.99 }],
  ...over });
const registered = (cantidad = "10000", precio_unitario = "1500") =>
  ({ ...bill(id("asignacion"), "FE-1001"), cantidad, precio_unitario }) as Parameters<typeof extractionControls>[1];

describe("adenda: controles puros", () => {
  it("adenda 3: varias líneas, total distinto, totales incoherentes, moneda y señal estadística", () => {
    expect(extractionControls(extracted(), registered()).observaciones).toEqual([]);
    const two = extracted({ lineas: [...extracted().lineas, { ...extracted().lineas[0], descripcion: "Otra" }] });
    expect(extractionControls(two, registered()).observaciones).toContain("FACTURA_MULTILINEA");
    // Precio antes de impuestos registrado frente a un documento con IVA: no se mezclan valores sin homologar.
    const iva = extracted({ campos: { subtotal: { valor: "15000000.00", confianza: 1, fuente: "XML" },
      impuestos: { valor: "2850000.00", confianza: 1, fuente: "XML" }, total: { valor: "17850000.00", confianza: 1, fuente: "XML" } } });
    const pre = extractionControls(iva, registered());
    expect(pre.observaciones).toEqual(["TOTAL_EXTRAIDO_DISTINTO"]);
    expect(pre.homologacion).toMatchObject({ base: "VALOR_FINAL_CON_IMPUESTOS", precio_unitario_final_extraido: "1785.0000",
      precio_unitario_antes_impuestos_extraido: "1500.0000" });
    // Registrado con el precio final por unidad: coincide con el total a pagar.
    expect(extractionControls(iva, registered("10000", "1785")).observaciones).toEqual([]);
    const bad = extracted({ campos: { ...iva.campos, total: { valor: "15000000.00", confianza: 1, fuente: "XML" } } });
    expect(extractionControls(bad, registered()).observaciones).toEqual(["TOTALES_INCONSISTENTES"]);
    expect(extractionControls(extracted({ moneda: "USD" }), registered()).observaciones).toEqual(["MONEDA_DISTINTA"]);
    const stat = extractionControls(extracted({ comparacion_precios: [{ descripcion: "Agua", estado: "RIESGO_ALTO",
      efecto_motor: "REVISION", precio_referencia: "900", diferencia_pct: "66", version_modelo: "0.2.0" }] }), registered());
    expect(stat).toMatchObject({ observaciones: [], senales_estadisticas: ["SOBRECOSTO_ESTADISTICO"] });
  });

  it("adenda 2: categorías de proveedor separadas; la falta de historial no es fraude ni impide operar", () => {
    expect(supplierCategories({ estado_validacion: "VALIDADO", inhabilidad_confirmada: false,
      evidencia_validacion: { inscripcion_tardia: true, motivos_cupo_reducido: ["INSCRIPCION_TARDIA", "HISTORIAL_INSUFICIENTE"] } }))
      .toEqual({ categorias: ["NUEVO_EN_EMERGENCIA", "HISTORIAL_INSUFICIENTE"], puede_operar: true });
    expect(supplierCategories({ estado_validacion: "VALIDADO", inhabilidad_confirmada: false,
      evidencia_validacion: { modelo: { estado: "ATIPICO" } } })).toEqual({ categorias: ["ANOMALIA_ESTADISTICA"], puede_operar: true });
    expect(supplierCategories({ estado_validacion: "PENDIENTE", inhabilidad_confirmada: false }))
      .toEqual({ categorias: ["VALIDACION_DOCUMENTAL_PENDIENTE"], puede_operar: false });
    expect(supplierCategories({ estado_validacion: "INHABILITADO", inhabilidad_confirmada: true }))
      .toEqual({ categorias: ["INHABILIDAD_CONFIRMADA"], puede_operar: false });
  });
});

describe.skipIf(!url)("adenda: PostgreSQL local escudo_test", () => {
  let pool: Pool, db: PoolClient, c: Context, actor: Context, reviewer: Context;
  beforeAll(() => { pool = testPool(); });
  beforeEach(async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("ML_API_URL", "");
    db = await pool.connect();
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await db.query("SET LOCAL lock_timeout='5s'");
    c = await context(db);
    actor = await context(db, 0);
    reviewer = await context(db, 6);
  });
  afterEach(async () => {
    try { await db.query("ROLLBACK"); } finally { db.release(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
  });
  afterAll(async () => { await pool?.end(); });

  // Factura FE-1001 validada y recibido validado por `qty` unidades sobre una asignación de 15 M.
  async function received(e: string, asignacion: string, qty = "10000", overrides: Record<string, unknown> = {}) {
    const f = ok(await registerInvoice(next(actor), bill(asignacion, "FE-1001", overrides, e)));
    ok(await reviewInvoice(next(reviewer), { ...cmd(e), factura_id: f.factura.id, decision: "APROBAR" }));
    const r = ok(await registerReceipt(next(actor), delivery(f.factura.id, qty, {}, e)));
    ok(await reviewReceipt(next(reviewer), { ...cmd(e), recibido_id: r.recibido.id, decision: "APROBAR" }));
    return f.factura.id as string;
  }
  const approve = async (r: Record<string, unknown>, e = seed) => {
    if (r.estado !== "REVISION") return r;
    for (const a of await listAlerts(next(reviewer), { emergencia_id: e, solicitud_id: r.solicitud_id as string,
      estado: "ABIERTA", limite: 50, desplazamiento: 0 }))
      r = await reviewAlert(next(reviewer), { ...cmd(e), alerta_id: a.id, decision: "APROBAR" }) as Record<string, unknown>;
    return r;
  };
  // Extractor de Persona 2 simulado: responde sobre el MISMO archivo (huella real) con los campos dados.
  const extractor = (soporte: ReturnType<typeof pdf>, body: Record<string, unknown>) => {
    const sha256 = createHash("sha256").update(Buffer.from(soporte.contenido_base64, "base64")).digest("hex");
    vi.stubEnv("ML_API_URL", "http://extractor.test/api/py");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ archivo: { sha256 }, formato: "XML_UBL_DIAN",
      version: "extractor-facturas v1", campos: extracted().campos, lineas: extracted().lineas, ...body }), { status: 200 }));
  };

  it("adenda 1: una distribución preliminar (< 100 %) no habilita operaciones; al completar el 100 % sí", async () => {
    const ev = await createEmergency(next(c), { codigo: "TEST-" + randomUUID(), nombre: "Preliminar", tipo: "SISMO",
      descripcion: "Solo PostgreSQL local", fecha_inicio: "2026-06-01", clave_idempotencia: randomUUID(), justificacion: "Prueba" });
    const e: string = ev.id;
    await enable(c, id("actor"), "450000000", e);
    const agua = await createItem(next(c), { ...cmd(e), codigo: "AGUA", nombre: "Agua", porcentaje_maximo: "30.0000", piso_minimo: "0.00" });
    await db.query(`INSERT INTO escudo.proveedor_emergencia (proveedor_id,emergencia_id,fecha_inscripcion,estado_validacion,
      existencia_legal,rut_validado,inhabilidad_confirmada,beneficiarios_finales_verificados,cupo_autorizado,evidencia_validacion,
      origen_validacion) SELECT proveedor_id,$1,fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,
      inhabilidad_confirmada,beneficiarios_finales_verificados,300000000,evidencia_validacion,origen_validacion
      FROM escudo.proveedor_emergencia WHERE emergencia_id=$2 AND proveedor_id=$3`, [e, seed, id("proveedor")]);
    const first = await reserve(next(c), order({ ...cmd(e), rubro_id: agua.rubro_id })) as Record<string, unknown>;
    expect(first).toMatchObject({ estado: "BLOQUEADA", reserva_rechazada: true });
    expect(first.motivos).toEqual(["DISTRIBUCION_INVALIDA"]);
    await createItem(next(c), { ...cmd(e), codigo: "OTRO", nombre: "Otro", porcentaje_maximo: "65.0000", piso_minimo: "0.00" });
    const second = await reserve(next(c), order({ ...cmd(e), rubro_id: agua.rubro_id })) as Record<string, unknown>;
    expect(second.motivos).toEqual([]);
    expect(second.asignacion_id).toBeTruthy();
  });

  it("adenda 2: la misma entrega no incrementa dos veces; el incremento no crea fondos ni cambia topes; cancelaciones", async () => {
    const p = await registerSupplier(next(c), newSupplier.parse({ ...cmd(), nit: "DEMO-N-2", razon_social: "Proveedor nuevo",
      fecha_constitucion: "2026-05-01", actividad_economica: "Suministros", departamento: "Departamento DEMO",
      municipio: "Municipio DEMO 1", tamano: "MICRO", cupo_solicitado: "20000000" }));
    await validateSupplier(next(reviewer), { ...cmd(), proveedor_id: p.proveedor_id, rut_validado: true,
      beneficiarios_finales_verificados: true, cupo_autorizado: "20000000.00" });
    const sup = async () => (await listSuppliers(c, { emergencia_id: seed, limite: 500, desplazamiento: 0 }))
      .find(s => s.proveedor_id === p.proveedor_id)!;
    expect((await sup()).clasificacion).toEqual({ categorias: ["NUEVO_EN_EMERGENCIA"], puede_operar: true });
    const r = await approve(await reserve(next(c), order({ proveedor_id: p.proveedor_id, cantidad: "1000" })) as Record<string, unknown>);
    expect(r.estado).toBe("ASIGNADA");
    const f = ok(await registerInvoice(next(actor), bill(r.asignacion_id as string, "FE-3201")));
    ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: f.factura.id, decision: "APROBAR" }));
    const before = await snapshot(db, seed);
    const rec = ok(await registerReceipt(next(actor), delivery(f.factura.id, "600")));
    const v = ok(await reviewReceipt(next(reviewer), { ...cmd(), recibido_id: rec.recibido.id, decision: "APROBAR" }));
    expect(v.cupo).toMatchObject({ recibido_id: rec.recibido.id, cupo_anterior: "10000000.00", cupo_nuevo: "10900000.00",
      cantidad_recibida: "600.0000", valor_entregado: "900000.00", politica: "cupo-progresivo-v1", usuario_id: reviewer.user.id });
    // Repetir la validación de la misma constancia no vuelve a incrementar.
    await expect(reviewReceipt(next(reviewer), { ...cmd(), recibido_id: rec.recibido.id, decision: "APROBAR" }))
      .rejects.toMatchObject({ code: "TRANSICION_INVALIDA" });
    const { rows: [pe] } = await db.query(`SELECT cupo_autorizado,evidencia_validacion->'incrementos_cupo' AS inc
      FROM escudo.proveedor_emergencia WHERE emergencia_id=$1 AND proveedor_id=$2`, [seed, p.proveedor_id]);
    expect(pe.cupo_autorizado).toBe("10900000.00");
    expect(pe.inc.map((x: { recibido_id: string }) => x.recibido_id)).toEqual([rec.recibido.id]);
    // El incremento solo amplía el límite del proveedor: presupuesto y topes de rubros intactos.
    const after = await snapshot(db, seed);
    expect(after.presupuesto.presupuesto_total).toBe(before.presupuesto.presupuesto_total);
    expect(after.rubros.map(x => x.tope)).toEqual(before.rubros.map(x => x.tope));
    // Cuenta de cupo: asignado vigente acumulado; una cancelación libera cupo disponible sin tocar el autorizado.
    expect(await sup()).toMatchObject({ cupo_autorizado: "10900000.00", asignado_acumulado: "1500000.00", cupo_disponible: "9400000.00" });
    // Historial para la UI (Persona 3): objetivo, motivos e incrementos, sin usuario ni justificación.
    const listed = await sup();
    expect(listed).toMatchObject({ cupo_objetivo: "20000000.00", motivos_cupo_reducido: ["INSCRIPCION_TARDIA"],
      incrementos_cupo: [{ recibido_id: rec.recibido.id, cupo_anterior: "10000000.00", cupo_nuevo: "10900000.00",
        valor_entregado: "900000.00", politica: "cupo-progresivo-v1" }] });
    expect(listed.incrementos_cupo[0]).not.toHaveProperty("usuario_id");
    expect(listed.incrementos_cupo[0]).not.toHaveProperty("justificacion");
    const extra = await approve(await reserve(next(c), order({ proveedor_id: p.proveedor_id, cantidad: "2000" })) as Record<string, unknown>);
    expect(extra.estado).toBe("ASIGNADA");
    expect(await sup()).toMatchObject({ asignado_acumulado: "4500000.00", cupo_disponible: "6400000.00" });
    await cancel(next(c), { ...cmd(), asignacion_id: extra.asignacion_id as string });
    expect(await sup()).toMatchObject({ cupo_autorizado: "10900000.00", asignado_acumulado: "1500000.00", cupo_disponible: "9400000.00" });
  });

  it("adenda 4: proveedor inhabilitado después de facturar → el pago se bloquea", async () => {
    const s = await isolatedEmergency(c, db);
    const factura = await received(s.e, s.asignacion);
    await db.query(`UPDATE escudo.proveedor_emergencia SET estado_validacion='INHABILITADO',inhabilidad_confirmada=true
      WHERE emergencia_id=$1 AND proveedor_id=$2`, [s.e, id("proveedor")]);
    const r = blocked(await simulatePayment(next(c), { ...cmd(s.e), factura_id: factura, monto: "15000000.00" }));
    expect(r.motivos).toContain("PROVEEDOR_NO_AUTORIZADO");
  });

  it("adenda 4: el pago de una obligación existente no se bloquea porque el rubro esté agotado para compras nuevas", async () => {
    const s = await isolatedEmergency(c, db);
    const factura = await received(s.e, s.asignacion);
    // Agota el rubro AGUA (tope 300 M) con otra asignación de 285 M.
    const fill = await reserve(next(c), order({ ...cmd(s.e), rubro_id: s.rubro, actor_id: id("actor", 1),
      proveedor_id: id("proveedor", 1), cantidad: "190000" })) as Record<string, unknown>;
    expect(fill.asignacion_id).toBeTruthy();
    const rubro = (await snapshot(db, s.e)).rubros.find(x => x.rubro_id === s.rubro)!;
    expect(rubro).toMatchObject({ estado: "LLENO", disponible: "0.00" });
    const nueva = await reserve(next(c), order({ ...cmd(s.e), rubro_id: s.rubro, cantidad: "10" })) as Record<string, unknown>;
    expect(nueva.motivos).toContain("RUBRO_INSUFICIENTE");
    const pago = ok(await simulatePayment(next(c), { ...cmd(s.e), factura_id: factura, monto: "15000000.00" }));
    expect(pago.pago).toMatchObject({ estado: "CONFIRMADO", es_simulado: true });
  });

  it("adenda 3–4: señal estadística de sobrecosto → revisión sin bloquear; separada de las violaciones obligatorias", async () => {
    const s = await isolatedEmergency(c, db);
    const soporte = pdf();
    extractor(soporte, { comparacion_precios: [{ descripcion: "Agua", estado: "RIESGO_ALTO", efecto_motor: "REVISION",
      precio_referencia: 900, diferencia_pct: 66.7, version_modelo: "0.2.0" }] });
    const f = ok(await registerInvoice(next(actor), bill(s.asignacion, "FE-1001", { soporte }, s.e)));
    expect(f).toMatchObject({ estado: "REVISION", observaciones: [], senales_estadisticas: ["SOBRECOSTO_ESTADISTICO"] });
    const { rows: [alerta] } = await db.query(`SELECT tipo,bloquea_pago,evidencia->>'naturaleza' AS naturaleza
      FROM escudo.alertas WHERE factura_id=$1`, [f.factura.id]);
    expect(alerta).toEqual({ tipo: "FACTURA_SOBRECOSTO_ESTADISTICO", bloquea_pago: false, naturaleza: "ESTADISTICA" });
    vi.unstubAllGlobals(); vi.stubEnv("ML_API_URL", "");
    ok(await reviewInvoice(next(reviewer), { ...cmd(s.e), factura_id: f.factura.id, decision: "APROBAR" }));
    const rec = ok(await registerReceipt(next(actor), delivery(f.factura.id, "10000", {}, s.e)));
    ok(await reviewReceipt(next(reviewer), { ...cmd(s.e), recibido_id: rec.recibido.id, decision: "APROBAR" }));
    const ev = await evaluatePayment(next(c), { emergencia_id: s.e, factura_id: f.factura.id, monto: "15000000.00" });
    expect(ev).toMatchObject({ estado: "HABILITADO", motivos: [], simulado: true });
    expect(ev.alertas_estadisticas.map(a => a.tipo)).toEqual(["FACTURA_SOBRECOSTO_ESTADISTICO"]);
  });

  it("adenda 3: factura de varias líneas queda retenida en revisión y la evidencia de extracción es inmutable", async () => {
    const s = await isolatedEmergency(c, db);
    const soporte = pdf();
    const line = extracted().lineas[0];
    extractor(soporte, { lineas: [{ ...line, cantidad: "5000", valor: "7500000.00" }, { ...line, descripcion: "Agua 2",
      cantidad: "5000", valor: "7500000.00" }] });
    const f = ok(await registerInvoice(next(actor), bill(s.asignacion, "FE-1001", { soporte }, s.e)));
    expect(f).toMatchObject({ estado: "REVISION", observaciones: ["FACTURA_MULTILINEA"] });
    vi.unstubAllGlobals();
    const v = blocked(await reviewInvoice(next(reviewer), { ...cmd(s.e), factura_id: f.factura.id, decision: "APROBAR" }));
    expect(v.motivos).toContain("ALERTA_ABIERTA");
    const { rows: [x] } = await db.query(`SELECT jsonb_array_length(lineas_extraidas) AS n,controles->'observaciones' AS obs,
      origen FROM escudo.extracciones_factura WHERE factura_id=$1`, [f.factura.id]);
    expect(x).toEqual({ n: 2, obs: ["FACTURA_MULTILINEA"], origen: "EXTRACTOR_PERSONA_2" });
    await db.query("SAVEPOINT inmutable");
    await expect(db.query("UPDATE escudo.extracciones_factura SET estado='NO_DISPONIBLE' WHERE factura_id=$1", [f.factura.id]))
      .rejects.toMatchObject({ code: "55000" });
    await db.query("ROLLBACK TO SAVEPOINT inmutable");
  });

  it("adenda 5: indicadores por obligación única: reintentos y alertas no duplican; bloqueado no es ahorro", async () => {
    const s = await isolatedEmergency(c, db);
    const factura = await received(s.e, s.asignacion, "8000"); // 12 M respaldados
    for (let i = 0; i < 2; i++) blocked(await simulatePayment(next(c), { ...cmd(s.e), factura_id: factura, monto: "15000000.00" }));
    ok(await simulatePayment(next(c), { ...cmd(s.e), factura_id: factura, monto: "10000000.00" }));
    for (let i = 0; i < 2; i++) {
      const r = await reserve(next(c), order({ ...cmd(s.e), rubro_id: s.rubro, cantidad: "300000" })) as Record<string, unknown>;
      expect(r.estado).toBe("BLOQUEADA");
    }
    const k = await getImpact(next(c), { emergencia_id: s.e });
    expect(k.asignado.vigente).toEqual({ valor: "15000000.00", n: 1 });
    expect(k.facturado).toEqual({ validado: { valor: "15000000.00", n: 1 }, respaldado_por_recibido_validado: { valor: "12000000.00", n: 1 } });
    expect(k.pagado).toEqual({ total: { valor: "10000000.00", n: 1 }, con_controles_cumplidos: { valor: "10000000.00", n: 1 }, simulado: true });
    // Dos intentos de pago bloqueados sobre la misma factura y dos reintentos de la misma compra: 2 obligaciones.
    expect(k.control.bloqueado).toEqual({ valor: "465000000.00", n: 2 });
    // Ahorro solo con evidencia: pago en exceso evitado = 15 M pedidos − 12 M disponibles, una vez.
    expect(k.ahorro_efectivo).toMatchObject({ valor: "3000000.00", n: 1, detalle: [{ tipo: "PAGO_EN_EXCESO_EVITADO", valor: "3000000.00" }] });
    expect(k.recuperado).toMatchObject({ valor: null, estado: "NO_DISPONIBLE" });
    expect(JSON.stringify(k)).not.toMatch(/nit|razon_social|DEMO-P/i);
    await expect(getImpact(next(actor), { emergencia_id: s.e })).rejects.toMatchObject({ code: "ACCESO_DENEGADO", status: 403 });
  });
});
