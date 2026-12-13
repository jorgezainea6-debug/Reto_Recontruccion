import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { D, type Context } from "../src/server/services/base";
import { evaluate, reserve } from "../src/server/services/asignaciones";
import { snapshot } from "../src/server/services/presupuesto";
import { listAlerts, listReviews, reviewAlert } from "../src/server/services/revisiones";
import { listSuppliers, registerSupplier, validateSupplier, newSupplier } from "../src/server/services/proveedores";
import { evaluateModels } from "../src/server/integrations/ml";
import { createEmergency } from "../src/server/services/emergencias";
import { testPool, context, next, cmd, order, url } from "./budget-fixtures";

vi.mock("server-only", () => ({}));

describe.skipIf(!url)("Fase C: modelos, motor integrado y revisión humana", () => {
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

  const request = async (overrides: Record<string, unknown>, who: Context = actor) =>
    reserve(next(who), order(overrides)) as Promise<Record<string, unknown> & { estado: string }>;
  const alertsOf = async (solicitud: string) => (await db.query(`SELECT id,tipo,estado,evidencia FROM escudo.alertas
    WHERE solicitud_id=$1 ORDER BY tipo`, [solicitud])).rows;
  const decide = (alerta_id: string, decision: "APROBAR" | "RECHAZAR" | "SOLICITAR_ACLARACION", who = reviewer) =>
    reviewAlert(next(who), { ...cmd(), alerta_id, decision }) as Promise<Record<string, unknown>>;
  const assigned = async () => (await snapshot(db, e)).presupuesto.asignado_acumulado;

  it("33 y 37: un sobrecosto va a revisión, crea su alerta y no consume presupuesto", async () => {
    const r = await request({ cantidad: "5000", precio_unitario: "2000" });
    expect(r).toMatchObject({ estado: "REVISION", reserva_rechazada: true, resultado_inicial: "CUMPLE",
      controles_estadisticos: "SIMULADOS", riesgo_integral: "REVISION",
      modelos: { precio: { estado: "ATIPICO", origen: "SIMULADO", version: "fixture-demo-v1", limite_superior: "1750.0000" } } });
    const alerts = await alertsOf(r.solicitud_id as string);
    expect(alerts.map(a => a.tipo)).toEqual(["SOBRECOSTO_DETECTADO"]);
    expect(alerts[0].evidencia).toMatchObject({ requiere_revision: true, huella_datos: r.huella_datos });
    expect(await assigned()).toBe("720000000.00");
    const events = await db.query(`SELECT tipo_evento FROM escudo.outbox WHERE payload->>'correlation_id'=$1
      ORDER BY tipo_evento`, [r.operacion_id]);
    expect(events.rows.map(x => x.tipo_evento)).toEqual(["MODELO_EVALUADO", "SOLICITUD_EN_REVISION", "SOLICITUD_EVALUADA"]);
  });

  it("34: proveedor atípico genera revisión sin bloquear", async () => {
    const r = await request({ proveedor_id: id("proveedor", 14) });
    expect(r).toMatchObject({ estado: "REVISION", modelos: { proveedor: { estado: "ATIPICO", efecto: "REVISION" } } });
    expect(r.motivos).toEqual([]);
    expect((await alertsOf(r.solicitud_id as string)).map(a => a.tipo)).toEqual(["PROVEEDOR_ATIPICO"]);
  });

  it("35: modelo no disponible genera revisión y nunca NORMAL por defecto", async () => {
    vi.stubEnv("ML_API_URL", "http://127.0.0.1:9/api/py");
    vi.stubEnv("ML_TIMEOUT_MS", "500");
    const r = await request({});
    expect(r).toMatchObject({ estado: "REVISION", controles_estadisticos: "NO_DISPONIBLES",
      modelos: { precio: { estado: "NO_DISPONIBLE", origen: "NO_EVALUADO" }, proveedor: { estado: "NO_DISPONIBLE" } } });
    expect((await alertsOf(r.solicitud_id as string)).map(a => a.tipo)).toEqual(["MODELO_NO_DISPONIBLE", "MODELO_NO_DISPONIBLE"]);
    const outside = await evaluateModels({ producto_id: randomUUID(), codigo_producto: "X", producto: "X", unidad: "u", municipio_id: "D0001",
      cantidad: "1", precio_unitario: "1", proveedor_id: randomUUID(), nit: "X", perfil: null, demo: false });
    expect(outside.precio.estado).toBe("NO_DISPONIBLE");
  });

  it("C4: adaptador REAL traduce el contrato de Persona 2 (RIESGO_ALTO, BAJO y ATENCION)", async () => {
    vi.stubEnv("ML_API_URL", "http://ml.test/api/py");
    const calls: string[] = [];
    let priceState = "RIESGO_ALTO", effect = "REVISION";
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      calls.push(u);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(u.includes("/precio") ? { estado: priceState, precio_ofertado: 1500.0,
        precio_referencia: 1100.5, intervalo_esperado: [800, 1400], diferencia_pct: 36.3, n_observaciones: 94,
        explicacion: "Supera Q3 + 1,5 IQR", version_modelo: "sobrecostos-precios v0.2.0", efecto_motor: effect } :
        { nit: "DEMOP1", anomaly_score: 0.21, percentil: 0.4, nivel: "BAJO", explicacion: "Normal",
          version_modelo: "anomalias-proveedores v0.2.0", fecha_corte: "2026-12-09", efecto_motor: "NINGUNO" }), { status: 200 });
    });
    const r = await evaluate(actor, order({}));
    expect(r).toMatchObject({ estado: "REVISION", controles_estadisticos: "EVALUADOS", modelos: {
      precio: { estado: "ATIPICO", origen: "REAL", version: "0.2.0", precio_referencia: "1100.5", limite_superior: "1400" },
      proveedor: { estado: "NORMAL", origen: "REAL", percentil_anomalia: "0.4" } } });
    expect(calls).toEqual(["http://ml.test/api/py/evaluar/precio", "http://ml.test/api/py/evaluar/proveedor/DEMO-P-1"]);
    // Homologación: código del catálogo transaccional, unidad y municipio (D0001 → referencia nacional en Python).
    expect(bodies[0]).toEqual({ producto: "Agua embotellada", codigo_producto: "DEMO-PROD-1", unidad_medida: "botella",
      cantidad: 10000, precio_unitario: 1500, region: "D0001" });
    priceState = "ATENCION"; effect = "AVISO";
    const notice = await evaluate(next(actor), order({}));
    expect(notice).toMatchObject({ estado: "ELEGIBLE", riesgo_integral: "AVISO" });
  });

  it("D4: respuesta mal formada, error HTTP o tiempo agotado dan NO_DISPONIBLE, nunca NORMAL", async () => {
    vi.stubEnv("ML_API_URL", "http://ml.test/api/py");
    const input = { producto_id: id("producto"), codigo_producto: "DEMO-PROD-1", producto: "Agua embotellada",
      unidad: "botella", municipio_id: "D0001", cantidad: "10", precio_unitario: "1500", proveedor_id: id("proveedor"),
      nit: "DEMO-P-1", perfil: "TRAYECTORIA", demo: true };
    // Estado desconocido y efecto BLOQUEO: el esquema los rechaza.
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(u.includes("/precio")
      ? { estado: "OK", efecto_motor: "NINGUNO", version_modelo: "x v1" }
      : { nivel: "BAJO", efecto_motor: "BLOQUEO", version_modelo: "x v1" }), { status: 200 }));
    const malformed = await evaluateModels(input);
    expect(malformed.precio).toMatchObject({ estado: "NO_DISPONIBLE", origen: "NO_EVALUADO", senales: ["RESPUESTA_INVALIDA"], efecto: "REVISION" });
    expect(malformed.proveedor).toMatchObject({ estado: "NO_DISPONIBLE", senales: ["RESPUESTA_INVALIDA"] });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    expect((await evaluateModels(input)).precio.senales).toEqual(["HTTP_500"]);
    vi.stubEnv("ML_TIMEOUT_MS", "50");
    vi.stubGlobal("fetch", (_u: string, init?: RequestInit) => new Promise((_, reject) =>
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))));
    const slow = await evaluateModels(input);
    expect(slow.precio).toMatchObject({ estado: "NO_DISPONIBLE", senales: ["TIEMPO_AGOTADO"] });
    expect(slow.proveedor.estado).toBe("NO_DISPONIBLE");
  });

  it("36: evidencia insuficiente no se interpreta como NORMAL", async () => {
    const r = await request({ producto_id: id("producto", 8), cantidad: "100", precio_unitario: "4200" });
    expect(r).toMatchObject({ estado: "REVISION", modelos: { precio: { estado: "INSUFICIENTE", observaciones: 4 } } });
    expect((await alertsOf(r.solicitud_id as string)).map(a => a.tipo)).toEqual(["EVIDENCIA_INSUFICIENTE"]);
    const recent = await request({ proveedor_id: id("proveedor", 10), cantidad: "1000" });
    // Fase D: el historial insuficiente retiene para revisión aunque el modelo sugiera AVISO.
    expect(recent).toMatchObject({ estado: "REVISION", riesgo_integral: "REVISION",
      modelos: { proveedor: { estado: "INSUFICIENTE", efecto: "AVISO" } } });
    expect((await alertsOf(recent.solicitud_id as string)).map(a => a.tipo)).toEqual(["EVIDENCIA_INSUFICIENTE"]);
  });

  it("P2-04: historial insuficiente dentro del cupo progresivo es aviso; fuera de él, revisión o bloqueo", async () => {
    const recent = id("proveedor", 10);
    // El proveedor se validó con cupo reducido por historial insuficiente (cupo progresivo de Persona 2).
    await db.query(`UPDATE escudo.proveedor_emergencia SET evidencia_validacion=coalesce(evidencia_validacion,'{}')
      || '{"cupo_reducido":true,"motivos_cupo_reducido":["HISTORIAL_INSUFICIENTE"]}' WHERE emergencia_id=$1 AND proveedor_id=$2`,
    [e, recent]);
    const r = await request({ proveedor_id: recent, cantidad: "1000" });
    expect(r).toMatchObject({ estado: "ASIGNADA", riesgo_integral: "AVISO", version_politica: "motor-integrado-v2",
      hallazgos: [{ tipo: "HISTORIAL_INSUFICIENTE_EN_CUPO", severidad: "BAJA", requiere_revision: false }] });
    // La evidencia de precio insuficiente sigue en revisión aunque el proveedor esté dentro de su cupo.
    const price = await request({ proveedor_id: recent, producto_id: id("producto", 8), cantidad: "100", precio_unitario: "4200" });
    expect(price.estado).toBe("REVISION");
    expect((await alertsOf(price.solicitud_id as string)).map(a => a.tipo))
      .toEqual(["EVIDENCIA_INSUFICIENTE", "HISTORIAL_INSUFICIENTE_EN_CUPO"]);
    // Una compra que no cabe en el cupo del proveedor se bloquea antes de los modelos.
    const { rows: [q] } = await db.query(`SELECT cupo_disponible FROM escudo.v_cupo_proveedores
      WHERE emergencia_id=$1 AND proveedor_id=$2`, [e, recent]);
    const over = await request({ proveedor_id: recent, cantidad: "1", precio_unitario: new D(q.cupo_disponible).plus(1).toFixed(2) });
    expect(over).toMatchObject({ estado: "BLOQUEADA" });
    expect(over.motivos).toContain("CUPO_PROVEEDOR_INSUFICIENTE");
  });

  it("38: nadie revisa su propia solicitud; el actor no revisa", async () => {
    const r = await request({ cantidad: "5000", precio_unitario: "2000" }, c);
    const [alert] = await alertsOf(r.solicitud_id as string);
    await expect(decide(alert.id, "APROBAR", c)).rejects.toMatchObject({ code: "CONTROL_DUAL", status: 403 });
    await expect(decide(alert.id, "APROBAR", actor)).rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
  });

  it("15 y 41: aprobación compatible reserva tras revalidar; sin saldo, la revisión no lo ignora", async () => {
    const ok = await request({ cantidad: "5000", precio_unitario: "2000" });
    const [alert] = await alertsOf(ok.solicitud_id as string);
    const approved = await decide(alert.id, "APROBAR");
    expect(approved).toMatchObject({ estado: "ASIGNADA", solicitud_id: ok.solicitud_id });
    expect(await assigned()).toBe("730000000.00");
    const { rows: [a] } = await db.query("SELECT usuario_aprobador_id FROM escudo.asignaciones WHERE solicitud_id=$1", [ok.solicitud_id]);
    expect(a.usuario_aprobador_id).toBe(id("usuario", 6));
    expect((await listReviews(reviewer, { emergencia_id: e, solicitud_id: ok.solicitud_id as string, limite: 10, desplazamiento: 0 })))
      .toMatchObject([{ decision: "APROBAR", usuario_revisor: id("usuario", 6), version_politica: "motor-integrado-v2" }]);
    // Segunda solicitud en revisión; otra reserva consume el saldo del rubro antes de la aprobación.
    const late = await request({ cantidad: "4000", precio_unitario: "2000" });
    await request({ cantidad: "1000", precio_unitario: "1500" });
    await request({ cantidad: "1500", precio_unitario: "1500" });
    const [pending] = await alertsOf(late.solicitud_id as string);
    const denied = await decide(pending.id, "APROBAR");
    expect(denied).toMatchObject({ estado: "BLOQUEADA", reserva_rechazada: true });
    expect(denied.motivos).toEqual(expect.arrayContaining(["RUBRO_INSUFICIENTE"]));
    const { rows: [s] } = await db.query("SELECT estado FROM escudo.solicitudes WHERE id=$1", [late.solicitud_id]);
    expect(s.estado).toBe("BLOQUEADA");
  });

  it("39: la aprobación no supera una inhabilidad sobrevenida", async () => {
    const r = await request({ cantidad: "5000", precio_unitario: "2000" });
    await db.query(`UPDATE escudo.proveedor_emergencia SET estado_validacion='INHABILITADO',inhabilidad_confirmada=true
      WHERE emergencia_id=$1 AND proveedor_id=$2`, [e, id("proveedor")]);
    const [alert] = await alertsOf(r.solicitud_id as string);
    const result = await decide(alert.id, "APROBAR");
    expect(result).toMatchObject({ reserva_rechazada: true });
    expect(result.motivos).toEqual(expect.arrayContaining(["PROVEEDOR_INHABILITADO"]));
    expect(await assigned()).toBe("720000000.00");
  });

  it("40: un cambio en los datos de la solicitud invalida la aprobación", async () => {
    const r = await request({ cantidad: "5000", precio_unitario: "2000" });
    await db.query(`UPDATE escudo.solicitudes SET precio_unitario=1900,monto_total=round(cantidad*1900,2) WHERE id=$1`,
      [r.solicitud_id]);
    const [alert] = await alertsOf(r.solicitud_id as string);
    await expect(decide(alert.id, "APROBAR")).rejects.toMatchObject({ code: "APROBACION_INVALIDADA" });
  });

  it("varias alertas: cada una se decide y solo la última dispara la reserva; rechazo y aclaración", async () => {
    const r = await request({ proveedor_id: id("proveedor", 14), cantidad: "5000", precio_unitario: "2000" });
    const alerts = await alertsOf(r.solicitud_id as string);
    expect(alerts.map(a => a.tipo)).toEqual(["PROVEEDOR_ATIPICO", "SOBRECOSTO_DETECTADO"]);
    expect(await decide(alerts[0].id, "SOLICITAR_ACLARACION")).toMatchObject({ estado: "REVISION" });
    expect(await decide(alerts[0].id, "APROBAR")).toMatchObject({ estado: "REVISION", alertas_pendientes: 1 });
    await expect(decide(alerts[0].id, "APROBAR")).rejects.toMatchObject({ code: "ALERTA_CERRADA" });
    expect(await decide(alerts[1].id, "APROBAR")).toMatchObject({ estado: "ASIGNADA" });
    const other = await request({ cantidad: "1000", precio_unitario: "2000" });
    const [x] = await alertsOf(other.solicitud_id as string);
    expect(await decide(x.id, "RECHAZAR")).toMatchObject({ estado: "RECHAZADA" });
    const open = await listAlerts(reviewer, { emergencia_id: e, solicitud_id: other.solicitud_id as string, limite: 10, desplazamiento: 0 });
    expect(open.map(a => a.estado)).toEqual(["CERRADA"]);
  });

  it("C4.1: inscripción, RUES simulado, control dual, cupo reducido por inscripción tardía", async () => {
    const reg = (nit: string, event = e) => registerSupplier(next(c), newSupplier.parse({ ...cmd(event), nit,
      razon_social: "Proveedor ficticio " + nit, fecha_constitucion: "2019-01-01", actividad_economica: "Suministros",
      departamento: "Departamento DEMO", municipio: "Municipio DEMO 1", tamano: "PEQUENA", cupo_solicitado: "100000000" }));
    const check = (proveedor_id: string, event = e, who = reviewer) => validateSupplier(next(who), { ...cmd(event),
      proveedor_id, rut_validado: true, beneficiarios_finales_verificados: true, cupo_autorizado: "100000000.00" });
    const a = await reg("DEMO-N-1");
    await expect(check(a.proveedor_id, e, c)).rejects.toMatchObject({ code: "CONTROL_DUAL" });
    const v = await check(a.proveedor_id);
    expect(v).toMatchObject({ cupo_reducido: true, inscripcion: { estado_validacion: "VALIDADO", cupo_autorizado: "50000000.00" },
      rues: { resultado: "ACTIVA_SIMULADA", oficial: false }, modelo: { estado: "NO_DISPONIBLE", origen: "NO_EVALUADO" } });
    expect((await reg("DEMO-N-7").then(x => check(x.proveedor_id))).inscripcion.estado_validacion).toBe("INHABILITADO");
    await expect(reg("DEMO-N-6").then(x => check(x.proveedor_id))).rejects.toMatchObject({ code: "PROVEEDOR_NO_VALIDABLE" });
    await expect(reg("900-XYZ").then(x => check(x.proveedor_id))).rejects.toMatchObject({ code: "PROVEEDOR_NO_VALIDABLE" });
    await expect(reg("demo n 1")).rejects.toMatchObject({ code: "PROVEEDOR_YA_INSCRITO" });
    const { rows: [today] } = await db.query("SELECT (now() AT TIME ZONE 'America/Bogota')::date AS d");
    const fresh = await createEmergency(next(c), { codigo: "TEST-" + randomUUID(), nombre: "Nueva", tipo: "SISMO",
      descripcion: "Aislada", fecha_inicio: today.d, clave_idempotencia: randomUUID(), justificacion: "Prueba" });
    const b = await reg("DEMO-N-1", fresh.id);
    expect(await check(b.proveedor_id, fresh.id)).toMatchObject({ cupo_reducido: false,
      inscripcion: { cupo_autorizado: "100000000.00" } });
    expect((await listSuppliers(c, { emergencia_id: e, limite: 500, desplazamiento: 0 })).length).toBe(24);
  });
});
