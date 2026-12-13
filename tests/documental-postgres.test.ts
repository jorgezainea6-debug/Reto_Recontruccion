import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { reserve } from "../src/server/services/asignaciones";
import { withdraw } from "../src/server/services/aportes";
import { snapshot } from "../src/server/services/presupuesto";
import { evaluateInvoice, extractionEvidence, registerInvoice, reviewInvoice, listInvoices } from "../src/server/services/facturas";
import { registerReceipt, reviewReceipt } from "../src/server/services/recibidos";
import { evaluatePayment, simulatePayment, listPayments } from "../src/server/services/pagos";
import { listReconciliation } from "../src/server/services/conciliacion";
import { readDocument } from "../src/server/services/documentos";
import { consultDian, signedCufe } from "../src/server/integrations/dian";
import { testPool, context, next, cmd, order, url } from "./budget-fixtures";
import { bill, blocked, delivery, isolatedEmergency, ok, pdf } from "./documental-fixtures";

vi.mock("server-only", () => ({}));

describe.skipIf(!url)("Fase C: control documental con PostgreSQL y rollback por caso", () => {
  let pool: Pool, db: PoolClient, c: Context, actor: Context, reviewer: Context;
  beforeAll(() => { pool = testPool(); });
  beforeEach(async () => {
    vi.stubEnv("DEMO_MODE", "true");
    db = await pool.connect();
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await db.query("SET LOCAL lock_timeout='5s'");
    c = await context(db);
    actor = await context(db, 0);
    reviewer = await context(db, 6);
  });
  afterEach(async () => {
    try { await db.query("ROLLBACK"); } finally { db.release(); vi.unstubAllEnvs(); }
  });
  afterAll(async () => { await pool?.end(); });

  // Reserva de 15.000.000 COP: 10.000 botellas a 1.500 COP con el actor 0 y el proveedor 0.
  async function buy(overrides: Record<string, unknown> = {}) {
    const r = await reserve(next(c), order(overrides));
    if (!("asignacion_id" in r)) throw Error("Sin asignación");
    return r.asignacion_id as string;
  }
  async function invoiced(asignacion: string, numero = "FE-1001", overrides: Record<string, unknown> = {}) {
    return ok(await registerInvoice(next(actor), bill(asignacion, numero, overrides)));
  }
  async function approved(asignacion: string, numero = "FE-1001") {
    const r = await invoiced(asignacion, numero);
    ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: r.factura.id, decision: "APROBAR" }));
    return r.factura.id as string;
  }
  async function received(factura: string, qty: string) {
    const r = ok(await registerReceipt(next(actor), delivery(factura, qty)));
    ok(await reviewReceipt(next(reviewer), { ...cmd(), recibido_id: r.recibido.id, decision: "APROBAR" }));
    return r.recibido.id as string;
  }
  const ledger = async (asignacion: string) =>
    (await listReconciliation(c, { emergencia_id: e, asignacion_id: asignacion, limite: 1, desplazamiento: 0 }))[0];
  const pay = (factura: string, monto: string) => simulatePayment(next(c), { ...cmd(), factura_id: factura, monto });

  it("1: factura válida con soporte, huella real, DIAN simulada y validación por otro usuario", async () => {
    const asignacion = await buy();
    const input = bill(asignacion);
    const r = ok(await registerInvoice(next(actor), input));
    expect(r).toMatchObject({ estado: "PENDIENTE_VALIDACION", observaciones: [],
      validacion_dian: { resultado: "VALIDADA_SIMULADA", oficial: false } });
    expect(r.factura).toMatchObject({ monto_total: "15000000.00", estado: "PENDIENTE", nit_emisor: "DEMOP1",
      soporte: "SOPORTE_CON_HUELLA", usuario_registro_id: id("usuario", 0) });
    const bytes = Buffer.from(input.soporte.contenido_base64, "base64");
    expect(r.factura.hash_sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    const v = ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: r.factura.id, decision: "APROBAR" }));
    expect(v.factura).toMatchObject({ estado: "VALIDADA", usuario_validacion_id: id("usuario", 6) });
    const { rows } = await db.query(`SELECT tipo_evento,payload FROM escudo.outbox
      WHERE entidad_id=$1 ORDER BY tipo_evento`, [r.factura.id]);
    expect(rows.map(x => x.tipo_evento)).toEqual(["FACTURA_REGISTRADA", "FACTURA_VALIDADA"]);
    expect(rows[0].payload).toMatchObject({ factura_id: r.factura.id, asignacion_id: asignacion, monto: "15000000.00",
      cantidad: "10000.0000", unidad: "botella", resultado_final: "PENDIENTE_VALIDACION", es_demo: true,
      version_politica: "control-documental-v1" });
    expect(JSON.stringify(rows)).not.toContain(input.soporte.contenido_base64);
    const audit = await db.query("SELECT valor_nuevo FROM escudo.auditoria WHERE entidad_id=$1", [r.factura.id]);
    expect(JSON.stringify(audit.rows)).not.toContain(input.soporte.contenido_base64);
  });

  it("2: factura superior al monto asignado se bloquea con evidencia y sin registro", async () => {
    const asignacion = await buy();
    const r = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1004", { cantidad: "10000", precio_unitario: "1600" })));
    expect(r.bloqueo.codigo).toBe("FACTURA_BLOQUEADA");
    expect(r.motivos).toContain("MONTO_EXCEDIDO");
    const { rows: [n] } = await db.query(`SELECT
      (SELECT count(*)::int FROM escudo.facturas WHERE asignacion_id=$1) AS facturas,
      (SELECT count(*)::int FROM escudo.intentos_bloqueados WHERE id=$2) AS intentos,
      (SELECT count(*)::int FROM escudo.alertas WHERE tipo='FACTURA_BLOQUEADA' AND evidencia->>'operacion_id'=$2::text) AS alertas,
      (SELECT count(*)::int FROM escudo.outbox WHERE tipo_evento='FACTURA_BLOQUEADA' AND entidad_id=$2) AS eventos,
      (SELECT count(*)::int FROM escudo.documentos WHERE emergencia_id=$3) AS documentos`,
    [asignacion, r.operacion_id, e]);
    expect(n).toEqual({ facturas: 0, intentos: 1, alertas: 1, eventos: 1, documentos: 0 });
  });

  it("3: cantidad acumulada (incluidas pendientes) superior a la autorizada", async () => {
    const asignacion = await buy();
    await invoiced(asignacion, "FE-1002");
    await invoiced(asignacion, "FE-1003");
    const r = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1005")));
    expect(r.motivos).toEqual(expect.arrayContaining(["CANTIDAD_EXCEDIDA", "MONTO_EXCEDIDO"]));
  });

  it("4–5: emisor distinto del proveedor y producto distinto del aprobado", async () => {
    const asignacion = await buy();
    const nit = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", { nit_emisor: "DEMO-P-2" })));
    expect(nit.motivos).toContain("NIT_EMISOR_DISTINTO");
    const product = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", { producto_id: id("producto", 1) })));
    expect(product.motivos).toEqual(["PRODUCTO_DISTINTO"]);
  });

  it("6: precio distinto del aprobado queda en revisión, no se valida y no habilita pago", async () => {
    const asignacion = await buy();
    const r = await invoiced(asignacion, "FE-1006", { cantidad: "1000", precio_unitario: "1600" });
    expect(r).toMatchObject({ estado: "REVISION", observaciones: ["PRECIO_DIFERENTE"] });
    const { rows: [alert] } = await db.query("SELECT tipo,bloquea_pago FROM escudo.alertas WHERE factura_id=$1", [r.factura.id]);
    expect(alert).toEqual({ tipo: "FACTURA_PRECIO_DIFERENTE", bloquea_pago: true });
    const v = blocked(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: r.factura.id, decision: "APROBAR" }));
    expect(v).toMatchObject({ bloqueo: { codigo: "FACTURA_NO_VALIDABLE" } });
    expect(v.motivos).toEqual(expect.arrayContaining(["PRECIO_DIFERENTE", "ALERTA_ABIERTA"]));
    expect((await ledger(asignacion)).monto_habilitado_pago).toBe("0.00");
  });

  it("7: CUFE duplicado se bloquea; el reintento con la misma clave es idempotente", async () => {
    const asignacion = await buy();
    const input = bill(asignacion);
    const first = ok(await registerInvoice(next(actor), input));
    const retry = ok(await registerInvoice(next(actor), input));
    expect(retry.factura.id).toBe(first.factura.id);
    const dup = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", { numero: "FE-777" })));
    expect(dup).toMatchObject({ bloqueo: { codigo: "FACTURA_DUPLICADA" } });
    const { rows: [alert] } = await db.query(`SELECT evidencia FROM escudo.alertas
      WHERE tipo='FACTURA_DUPLICADA' AND evidencia->>'operacion_id'=$1`, [dup.operacion_id]);
    expect(alert.evidencia).toMatchObject({ criterios: ["CUFE"], facturas_coincidentes: [first.factura.id] });
    expect((await db.query("SELECT count(*)::int AS n FROM escudo.facturas WHERE asignacion_id=$1", [asignacion])).rows[0].n).toBe(1);
  });

  it("8–9: número normalizado y huella de archivo duplicados", async () => {
    const asignacion = await buy();
    const input = bill(asignacion, "FE-1002");
    await invoiced(asignacion, "FE-1002", { soporte: input.soporte });
    const number = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1003", { numero: " fe 1002 " })));
    expect(number.motivos).toContain("FACTURA_DUPLICADA");
    const sameFile = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1003", { soporte: input.soporte })));
    expect(sameFile.bloqueo.codigo).toBe("FACTURA_DUPLICADA");
    const criteria = async (op: string) => (await db.query(`SELECT evidencia->'criterios' AS c FROM escudo.alertas
      WHERE evidencia->>'operacion_id'=$1`, [op])).rows[0].c;
    expect(await criteria(number.operacion_id)).toEqual(["NUMERO"]);
    expect(await criteria(sameFile.operacion_id)).toEqual(["HASH"]);
  });

  it("10: duplicidad entre actores y entre emergencias sin revelar la factura original", async () => {
    const first = await invoiced(await buy());
    const other = await buy({ actor_id: id("actor", 1), cantidad: "3000" });
    const actor1 = await context(db, 1);
    const r = blocked(await registerInvoice(next(actor1), bill(other, "FE-1001", { cantidad: "3000" })));
    expect(r.bloqueo.codigo).toBe("FACTURA_DUPLICADA");
    expect(JSON.stringify(r)).not.toContain(first.factura.id);
    const iso = await isolatedEmergency(c, db);
    const cross = blocked(await registerInvoice(next(c), bill(iso.asignacion, "FE-1001", {}, iso.e)));
    expect(cross.bloqueo.codigo).toBe("FACTURA_DUPLICADA");
    expect(JSON.stringify(cross)).not.toContain(first.factura.id);
    // Un actor ajeno tampoco puede usar la asignación de otro.
    await expect(registerInvoice(next(actor1), bill(first.factura.asignacion_id, "FE-1007")))
      .rejects.toMatchObject({ code: "ASIGNACION_NO_ENCONTRADA" });
  });

  it("11: DIAN simulada válida, inexistente, inconsistente y no disponible", async () => {
    const asignacion = await buy();
    const missing = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", { cufe: "A".repeat(96) })));
    expect(missing.motivos).toEqual(["DIAN_NO_ENCONTRADA"]);
    const wrong = blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", { fecha_factura: "2026-06-11" })));
    expect(wrong.motivos).toEqual(["DIAN_DATOS_INCONSISTENTES"]);
    const down = await invoiced(asignacion, "FE-1008");
    expect(down).toMatchObject({ estado: "REVISION", observaciones: ["DIAN_NO_DISPONIBLE"] });
    expect(consultDian({ cufe: "A".repeat(96), nit_emisor: "x", numero: "1", fecha_factura: "2026-06-01",
      monto_total: "1.00" }, false).resultado).toBe("NO_DISPONIBLE");
    const preview = await evaluateInvoice(actor, bill(asignacion, "FE-1002"));
    expect(preview).toMatchObject({ estado: "REGISTRABLE", validacion_dian: { resultado: "VALIDADA_SIMULADA" } });
  });

  it("11b: serie sintética firmada SIM: válida solo con firma del servidor y sin relajar la unicidad", async () => {
    const secret = "s".repeat(40);
    const asignacion = await buy();
    const issue = (numero: string, total = "15000000.00", key = secret) => ({ numero, fecha_factura: "2026-06-10",
      cufe: signedCufe({ nit: "DEMO-P-1", numero, fecha: "2026-06-10", total }, key) });
    // Sin secreto configurado la serie no existe.
    vi.stubEnv("DIAN_SIM_SECRET", "");
    expect(blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", issue("SIM-T-1")))).motivos)
      .toContain("DIAN_NO_ENCONTRADA");
    vi.stubEnv("DIAN_SIM_SECRET", secret);
    const r = ok(await registerInvoice(next(actor), bill(asignacion, "FE-1001", issue("SIM-T-1"))));
    expect(r.factura).toMatchObject({ numero: "SIM-T-1", validacion_dian: { resultado: "VALIDADA_SIMULADA",
      catalogo: "sintetico-firmado-v1", oficial: false } });
    // La misma factura otra vez sigue siendo duplicada.
    expect(blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", issue("SIM-T-1")))).motivos)
      .toContain("FACTURA_DUPLICADA");
    // Datos alterados, firma con otra clave, CUFE arbitrario y número fuera de la serie: no reconocidos.
    for (const fake of [issue("SIM-T-2", "14000000.00"), issue("SIM-T-3", "15000000.00", "k".repeat(40)),
      { numero: "SIM-T-4", fecha_factura: "2026-06-10", cufe: "A".repeat(96) },
      { ...issue("SIM-T-5"), numero: "FX-T-5" }]) {
      expect(blocked(await registerInvoice(next(actor), bill(asignacion, "FE-1001", fake))).motivos).toContain("DIAN_NO_ENCONTRADA");
    }
    // Fuera del modo demo la serie firmada no se reconoce.
    vi.stubEnv("DEMO_MODE", "false");
    expect(consultDian({ cufe: issue("SIM-T-6").cufe, nit_emisor: "DEMO-P-1", numero: "SIM-T-6",
      fecha_factura: "2026-06-10", monto_total: "15000000.00" }, true).resultado).toBe("NO_ENCONTRADA_SIMULADA");
  });

  it("11c: extracción asistida: el servidor reextrae el mismo archivo y guarda extracción y correcciones como evidencia", async () => {
    const asignacion = await buy(); // 15 M: cubre FE-1003 (9 M) y FE-1002 (6 M)
    // Sin servicio de extracción la factura se registra igual y la evidencia lo declara.
    vi.stubEnv("ML_API_URL", "");
    const sin = ok(await registerInvoice(next(actor), bill(asignacion, "FE-1003", { extraccion_asistida: true })));
    expect(sin.extraccion).toMatchObject({ estado: "NO_DISPONIBLE", motivo: "SIN_SERVICIO", origen: "SERVIDOR" });
    const { rows: [audit] } = await db.query(`SELECT valor_nuevo FROM escudo.auditoria WHERE accion='FACTURA_REGISTRADA'
      AND entidad_id=$1`, [sin.factura.id]);
    expect(audit.valor_nuevo.entrada.extraccion).toMatchObject({ estado: "NO_DISPONIBLE" });
    expect(JSON.stringify(audit.valor_nuevo)).not.toContain("contenido_base64");

    // Con servicio: extracción del MISMO archivo (huella verificada); número leído distinto y precio no leído.
    const soporte = pdf();
    const hash = createHash("sha256").update(Buffer.from(soporte.contenido_base64, "base64")).digest("hex");
    const f = bill(asignacion, "FE-1002", { extraccion_asistida: true, soporte });
    const answer = (sha256: string) => ({ archivo: { sha256 }, formato: "PDF_TEXTO", version: "0.1.0",
      campos: { cufe: { valor: f.cufe.toLowerCase(), confianza: 0.9, fuente: "PDF" },
        numero: { valor: "FE-9999", confianza: 0.8, fuente: "PDF" }, fecha: { valor: f.fecha_factura, confianza: 0.8, fuente: "PDF" },
        nit_emisor: { valor: f.nit_emisor + "-7", confianza: 0.6, fuente: "PDF" }, total: { valor: "99.00", confianza: 0.75, fuente: "PDF" } },
      lineas: [{ cantidad: f.cantidad, precio_unitario: null, confianza: 0.7 }], requiere_correccion_manual: ["nit_emisor"] });
    vi.stubEnv("ML_API_URL", "http://extractor.test/api/py");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { calls.push(url); return new Response(JSON.stringify(answer(hash)), { status: 200 }); });
    try {
      const r = ok(await registerInvoice(next(actor), f));
      expect(calls).toEqual(["http://extractor.test/api/py/facturas/extraer"]);
      expect(r.extraccion).toMatchObject({ estado: "EXTRAIDA", origen: "SERVIDOR", sha256: hash, correcciones: [
        { campo: "numero", tipo: "CORREGIDO", extraido: "FE-9999", registrado: "FE-1002" },
        { campo: "precio_unitario", tipo: "DIGITADO", extraido: null, registrado: f.precio_unitario }] });
      const { rows: [event] } = await db.query(`SELECT payload FROM escudo.outbox WHERE tipo_evento='FACTURA_REGISTRADA'
        AND payload->>'factura_id'=$1`, [r.factura.id]);
      // Adenda 3: el total del documento (99) no coincide con el valor registrado: queda en revisión con alerta.
      expect(event.payload.extraccion).toEqual({ estado: "EXTRAIDA", campos_corregidos: ["numero", "precio_unitario"],
        lineas: 1, observaciones: ["TOTAL_EXTRAIDO_DISTINTO"], senales_estadisticas: [] });
      expect(r.estado).toBe("REVISION");
      const { rows: [stored] } = await db.query(`SELECT estado,hash_sha256,campos_extraidos,valores_registrados,correcciones,
        usuario_id FROM escudo.extracciones_factura WHERE factura_id=$1`, [r.factura.id]);
      expect(stored).toMatchObject({ estado: "EXTRAIDA", hash_sha256: hash, usuario_id: actor.user.id,
        campos_extraidos: { numero: { valor: "FE-9999" } }, valores_registrados: { numero: "FE-1002" } });
      expect(stored.correcciones.map((c: { campo: string }) => c.campo)).toEqual(["numero", "precio_unitario"]);
      // Una respuesta que no corresponde al archivo recibido no se toma como evidencia.
      const otra = { estado: "EXTRAIDA" as const, version: "0.1.0", formato: "PDF_TEXTO", sha256: "0".repeat(64),
        campos: {}, linea_unica: null, requiere_correccion_manual: [], lineas: [], comparacion_precios: [], moneda: null };
      expect(extractionEvidence(otra, f, hash)).toMatchObject({ estado: "NO_CORRESPONDE", motivo: "HUELLA_DISTINTA", correcciones: [] });
    } finally { vi.unstubAllGlobals(); }
  });

  it("12: soporte ausente, tipo falso, XML con DTD y tamaño excesivo", async () => {
    const asignacion = await buy();
    expect(() => bill(asignacion, "FE-1001", { soporte: undefined })).toThrow();
    const png = { nombre_archivo: "f.pdf", tipo_mime: "application/pdf", contenido_base64:
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString("base64") };
    await expect(registerInvoice(next(actor), bill(asignacion, "FE-1001", { soporte: png })))
      .rejects.toMatchObject({ code: "SOPORTE_INVALIDO", status: 422 });
    const xml = { nombre_archivo: "f.xml", tipo_mime: "application/xml", contenido_base64:
      Buffer.from('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>').toString("base64") };
    await expect(registerInvoice(next(actor), bill(asignacion, "FE-1001", { soporte: xml })))
      .rejects.toMatchObject({ code: "SOPORTE_INVALIDO" });
    const big = { ...pdf(), contenido_base64: Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(2 * 1024 * 1024)]).toString("base64") };
    expect(() => bill(asignacion, "FE-1001", { soporte: big })).toThrow();
    expect((await db.query("SELECT count(*)::int AS n FROM escudo.operaciones WHERE tipo='FACTURA' AND emergencia_id=$1 AND created_at=now()", [e])).rows[0].n).toBe(0);
  });

  it("13: recibido completo validado por otro usuario habilita el total facturado", async () => {
    const asignacion = await buy();
    await received(await approved(asignacion), "10000");
    expect(await ledger(asignacion)).toMatchObject({ cantidad_recibida_validada: "10000.0000",
      monto_recibido_validado: "15000000.00", monto_habilitado_pago: "15000000.00", estado_conciliacion: "PENDIENTE_PAGO" });
  });

  it("14: recibido parcial y recibido pendiente que no respalda pagos", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    await received(factura, "8000");
    ok(await registerReceipt(next(actor), delivery(factura, "1000")));
    expect(await ledger(asignacion)).toMatchObject({ cantidad_recibida: "9000.0000",
      cantidad_recibida_validada: "8000.0000", monto_habilitado_pago: "12000000.00" });
  });

  it("15–16: recibidos acumulados excesivos y constancia repetida (número o archivo)", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    const first = delivery(factura, "8000", { numero_constancia: "CONST-001" });
    ok(await registerReceipt(next(actor), first));
    const excess = blocked(await registerReceipt(next(actor), delivery(factura, "3000")));
    expect(excess.motivos).toEqual(expect.arrayContaining(["CANTIDAD_EXCEDE_FACTURA", "CANTIDAD_EXCEDE_AUTORIZADA"]));
    const number = blocked(await registerReceipt(next(actor), delivery(factura, "10", { numero_constancia: "const 001" })));
    expect(number.bloqueo.codigo).toBe("RECIBIDO_DUPLICADO");
    const file = blocked(await registerReceipt(next(actor), delivery(factura, "10", { soporte: first.soporte })));
    expect(file.bloqueo.codigo).toBe("RECIBIDO_DUPLICADO");
  });

  it("17: recibido con datos de otra asignación, de otro actor o de otra emergencia", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    const place = blocked(await registerReceipt(next(actor), delivery(factura, "10", { municipio_id: "D0002",
      producto_id: id("producto", 3) })));
    expect(place.motivos).toEqual(["PRODUCTO_DISTINTO", "MUNICIPIO_DISTINTO"]);
    await expect(registerReceipt(next(await context(db, 1)), delivery(factura, "10")))
      .rejects.toMatchObject({ code: "ASIGNACION_NO_ENCONTRADA" });
    const iso = await isolatedEmergency(c, db);
    await expect(registerReceipt(next(c), delivery(factura, "10", {}, iso.e)))
      .rejects.toMatchObject({ code: "FACTURA_NO_ENCONTRADA" });
  });

  it("18: pago completo simulado reduce el comprometido sin tocar lo asignado ni el saldo", async () => {
    const before = await snapshot(db, e);
    const asignacion = await buy();
    const factura = await approved(asignacion);
    await received(factura, "10000");
    const reserved = await snapshot(db, e);
    const r = ok(await pay(factura, "15000000"));
    expect(r.pago).toMatchObject({ monto: "15000000.00", estado: "CONFIRMADO", es_simulado: true });
    expect(r.conciliacion).toMatchObject({ estado_conciliacion: "PAGADA", monto_habilitado_pago: "0.00" });
    const after = await snapshot(db, e);
    expect(after.presupuesto).toMatchObject({ asignado_acumulado: reserved.presupuesto.asignado_acumulado,
      saldo_global: reserved.presupuesto.saldo_global, disponible_operativo: reserved.presupuesto.disponible_operativo,
      pagado: "615000000.00", comprometido_pendiente: before.presupuesto.comprometido_pendiente });
    expect(after.rubros.find(x => x.codigo === "AGUA")).toMatchObject({ saldo: "5000000.00", pagado: "295000000.00" });
  });

  it("19: pago parcial de 10 millones deja 2 millones habilitados sin reducir otra vez el rubro", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    await received(factura, "8000");
    const water = (await snapshot(db, e)).rubros.find(x => x.codigo === "AGUA");
    blocked(await pay(factura, "15000000"));
    ok(await pay(factura, "10000000"));
    expect(await ledger(asignacion)).toMatchObject({ monto_pagado: "10000000.00", monto_habilitado_pago: "2000000.00",
      saldo_por_pagar: "5000000.00", estado_conciliacion: "PENDIENTE_PAGO" });
    expect((await snapshot(db, e)).rubros.find(x => x.codigo === "AGUA")).toMatchObject({ saldo: water?.saldo,
      disponible: water?.disponible });
  });

  it("20–21: pago sin recibido validado y pago superior a lo recibido", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    const none = blocked(await pay(factura, "1000"));
    expect(none.motivos).toEqual(["SIN_RECIBIDO_VALIDADO", "MONTO_EXCEDE_DISPONIBLE"]);
    await received(factura, "8000");
    const over = blocked(await pay(factura, "12000000.01"));
    expect(over.motivos).toEqual(["MONTO_EXCEDE_DISPONIBLE"]);
    expect(await evaluatePayment(c, { emergencia_id: e, factura_id: factura, monto: "12000000" }))
      .toMatchObject({ estado: "HABILITADO", calculo: { disponible_pago: "12000000.00" } });
    expect((await db.query(`SELECT count(*)::int AS n FROM escudo.intentos_bloqueados
      WHERE id = ANY($1)`, [[none.operacion_id, over.operacion_id]])).rows[0].n).toBe(2);
  });

  it("22: pago sin financiación respaldada tras una reducción inevitable del aporte", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    await received(factura, "10000");
    await withdraw(next(c), { ...cmd(), tipo: "INEVITABLE", monto: "200000000.00", aporte_id: id("aporte"),
      soporte_retiro: "Resolución demo" });
    const r = blocked(await pay(factura, "1000"));
    expect(r.motivos).toEqual(["FINANCIACION_SIN_RESPALDO"]);
    expect(await ledger(asignacion)).toMatchObject({ estado_conciliacion: "SIN_RESPALDO", monto_habilitado_pago: "0.00" });
  });

  it("23: pago idempotente: misma clave y datos devuelven el mismo pago", async () => {
    const asignacion = await buy();
    const factura = await approved(asignacion);
    await received(factura, "10000");
    const input = { ...cmd(), factura_id: factura, monto: "5000000.00" };
    const first = ok(await simulatePayment(next(c), input));
    const again = ok(await simulatePayment(next(c), input));
    expect(again.pago.id).toBe(first.pago.id);
    await expect(simulatePayment(next(c), { ...input, monto: "5000001.00" })).rejects.toMatchObject({ code: "CLAVE_REUTILIZADA" });
    expect((await listPayments(c, { emergencia_id: e, factura_id: factura, limite: 10, desplazamiento: 0 })).length).toBe(1);
  });

  it("31: un actor no consulta el soporte de otro; el coordinador sí y la huella coincide", async () => {
    const asignacion = await buy();
    const r = await invoiced(asignacion);
    const documento = r.factura.documento_id as string;
    await expect(readDocument(await context(db, 1), { id: documento })).rejects.toMatchObject({ code: "DOCUMENTO_NO_ENCONTRADO" });
    const own = await readDocument(actor, { id: documento });
    expect(createHash("sha256").update(own.contenido).digest("hex")).toBe(r.factura.hash_sha256);
    expect((await readDocument(await context(db, 7), { id: documento })).tipo_mime).toBe("application/pdf");
    const list = await listInvoices(await context(db, 1), { emergencia_id: e, limite: 100, desplazamiento: 0 });
    expect(list.some(f => f.id === r.factura.id)).toBe(false);
  });

  it("32: validación documental sin permisos y control dual", async () => {
    const asignacion = await buy();
    const r = await invoiced(asignacion, "FE-1002");
    const auditor = await context(db, 7);
    await expect(reviewInvoice(next(actor), { ...cmd(), factura_id: r.factura.id, decision: "APROBAR" }))
      .rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
    await expect(registerInvoice(next(auditor), bill(asignacion, "FE-1002"))).rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
    await expect(simulatePayment(next(reviewer), { ...cmd(), factura_id: r.factura.id, monto: "1.00" }))
      .rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
    const own = ok(await registerInvoice(next(c), bill(asignacion, "FE-1003")));
    await expect(reviewInvoice(next(c), { ...cmd(), factura_id: own.factura.id, decision: "APROBAR" }))
      .rejects.toMatchObject({ code: "CONTROL_DUAL", status: 403 });
    const rec = ok(await registerReceipt(next(c), delivery(r.factura.id, "10")));
    await expect(reviewReceipt(next(c), { ...cmd(), recibido_id: rec.recibido.id, decision: "APROBAR" }))
      .rejects.toMatchObject({ code: "CONTROL_DUAL" });
  });

  it("44: el seed conserva su conciliación heredada y el cuadre inicial", async () => {
    const rows = await listReconciliation(c, { emergencia_id: e, limite: 100, desplazamiento: 0 });
    const byCode = Object.fromEntries(rows.map(r => [r.codigo, r]));
    expect(rows).toHaveLength(5);
    expect(["DEMO-SOL-1", "DEMO-SOL-2", "DEMO-SOL-3"].map(k => byCode[k].estado_conciliacion)).toEqual(["PAGADA", "PAGADA", "PAGADA"]);
    expect(byCode["DEMO-SOL-4"]).toMatchObject({ estado_conciliacion: "PENDIENTE_PAGO", monto_habilitado_pago: "80000000.00" });
    expect(byCode["DEMO-SOL-5"]).toMatchObject({ estado_conciliacion: "PENDIENTE_ENTREGA", monto_habilitado_pago: "0.00" });
    expect((await snapshot(db, e)).presupuesto).toMatchObject({ presupuesto_total: "1000000000.00",
      asignado_acumulado: "720000000.00", pagado: "600000000.00", comprometido_pendiente: "120000000.00",
      saldo_global: "280000000.00", reserva_contingencia: "50000000.00", disponible_operativo: "230000000.00" });
    const legacy = (await listInvoices(c, { emergencia_id: e, limite: 100, desplazamiento: 0 }));
    expect(legacy.every(f => f.soporte === "LEGADO_DEMO_SIN_BINARIO")).toBe(true);
  });
});
