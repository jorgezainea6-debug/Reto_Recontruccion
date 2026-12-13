import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { reserve } from "../src/server/services/asignaciones";
import { listAlerts, reviewAlert } from "../src/server/services/revisiones";
import { increasedQuota, listSuppliers, newSupplier, registerSupplier, validateSupplier } from "../src/server/services/proveedores";
import { registerInvoice, reviewInvoice } from "../src/server/services/facturas";
import { registerReceipt, reviewReceipt } from "../src/server/services/recibidos";
import { simulate } from "../src/server/services/rubros";
import { createEmergency } from "../src/server/services/emergencias";
import type { Models } from "../src/server/integrations/ml";
import { testPool, context, next, cmd, order, url, allocationPlan } from "./budget-fixtures";
import { bill, delivery, ok } from "./documental-fixtures";

vi.mock("server-only", () => ({}));

// Señal del Modelo 2 «sin historial» (contrato de Persona 2: HISTORIAL_INSUFICIENTE → INSUFICIENTE, efecto AVISO).
const sinHistorial = (proveedor_id: string, nit: string) => ({
  proveedor: { proveedor_id, nit, estado: "INSUFICIENTE", score_anomalia: null, percentil_anomalia: null,
    senales: ["HISTORIAL_INSUFICIENTE"], modelo: "anomalias-proveedores", version: "0.2.0", fecha_evaluacion: "2026-12-09",
    origen: "REAL", efecto: "AVISO", explicacion: "Sin historial observable" },
  precio: {}, huella: "", evaluado_en: "",
}) as unknown as Models;

describe("cupo progresivo (función pura)", () => {
  it("suma el valor entregado y no supera el objetivo", () => {
    expect(increasedQuota("10000000.00", "20000000.00", "900000.00").toFixed(2)).toBe("10900000.00");
    expect(increasedQuota("19500000.00", "20000000.00", "900000.00").toFixed(2)).toBe("20000000.00");
    expect(increasedQuota("10000000.00", "20000000.00", "900000.00", "0.5").toFixed(2)).toBe("10450000.00");
  });
});

describe.skipIf(!url)("Adenda: cupo progresivo y redistribución al 100 %", () => {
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
    try { await db.query("ROLLBACK"); } finally { db.release(); vi.unstubAllEnvs(); }
  });
  afterAll(async () => { await pool?.end(); });

  const inscribir = (nit: string, event = e, cupo = "20000000") => registerSupplier(next(c), newSupplier.parse({
    ...cmd(event), nit, razon_social: "Proveedor local " + nit, fecha_constitucion: "2026-05-01",
    actividad_economica: "Suministros", departamento: "Departamento DEMO", municipio: "Municipio DEMO 1",
    tamano: "MICRO", cupo_solicitado: cupo }));
  const validar = (proveedor_id: string, event = e, models?: Models) => validateSupplier(next(reviewer), { ...cmd(event),
    proveedor_id, rut_validado: true, beneficiarios_finales_verificados: true, cupo_autorizado: "20000000.00" }, models);
  const cupoDe = async (proveedor_id: string, event = e) =>
    (await listSuppliers(c, { emergencia_id: event, limite: 500, desplazamiento: 0 }))
      .find(s => s.proveedor_id === proveedor_id)?.cupo_autorizado;

  it("adenda 2: sin historial suficiente (no tardía) → cupo inicial reducido, sin alerta de fraude", async () => {
    const { rows: [hoy] } = await db.query("SELECT (now() AT TIME ZONE 'America/Bogota')::date AS d");
    const fresh = await createEmergency(next(c), { codigo: "TEST-" + randomUUID(), nombre: "Nueva", tipo: "SISMO",
      descripcion: "Aislada", fecha_inicio: hoy.d, clave_idempotencia: randomUUID(), justificacion: "Prueba" });
    const p = await inscribir("DEMO-N-2", fresh.id);
    const v = await validar(p.proveedor_id, fresh.id, sinHistorial(p.proveedor_id, "DEMO-N-2"));
    expect(v).toMatchObject({ cupo_reducido: true, motivos_cupo_reducido: ["HISTORIAL_INSUFICIENTE"],
      cupo_objetivo: "20000000.00", inscripcion: { estado_validacion: "VALIDADO", cupo_autorizado: "10000000.00" } });
    const alertas = (await db.query(`SELECT tipo FROM escudo.alertas WHERE emergencia_id=$1`, [fresh.id])).rows.map(r => r.tipo);
    expect(alertas).not.toContain("PROVEEDOR_ATIPICO");
  });

  it("adenda 2: cada entrega validada incrementa el cupo, queda auditado y no supera el objetivo", async () => {
    const p = await inscribir("DEMO-N-2");
    const v = await validar(p.proveedor_id);
    expect(v).toMatchObject({ cupo_reducido: true, motivos_cupo_reducido: ["INSCRIPCION_TARDIA"],
      inscripcion: { cupo_autorizado: "10000000.00" } });
    // Asignación de 1.000 botellas a 1.500 con el proveedor nuevo (el modelo no lo conoce → revisión humana).
    let r = await reserve(next(c), order({ proveedor_id: p.proveedor_id, cantidad: "1000" })) as Record<string, unknown>;
    if (r.estado === "REVISION") {
      const alertas = await listAlerts(next(reviewer), { emergencia_id: e, solicitud_id: r.solicitud_id as string,
        estado: "ABIERTA", limite: 50, desplazamiento: 0 });
      for (const a of alertas) r = await reviewAlert(next(reviewer), { ...cmd(), alerta_id: a.id, decision: "APROBAR" }) as Record<string, unknown>;
    }
    expect(r.estado).toBe("ASIGNADA");
    const asignacion = r.asignacion_id as string;
    const f = ok(await registerInvoice(next(actor), bill(asignacion, "FE-3201")));
    ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: f.factura.id, decision: "APROBAR" }));
    const entregar = async (qty: string) => {
      const rec = ok(await registerReceipt(next(actor), delivery(f.factura.id, qty)));
      return ok(await reviewReceipt(next(reviewer), { ...cmd(), recibido_id: rec.recibido.id, decision: "APROBAR" }));
    };
    const primera = await entregar("600");
    expect(primera.cupo).toMatchObject({ cupo_anterior: "10000000.00", cupo_nuevo: "10900000.00", valor_entregado: "900000.00" });
    expect(await cupoDe(p.proveedor_id)).toBe("10900000.00");
    await entregar("400");
    expect(await cupoDe(p.proveedor_id)).toBe("11500000.00");
    const audit = (await db.query(`SELECT valor_anterior,valor_nuevo FROM escudo.auditoria
      WHERE accion='CUPO_INCREMENTADO' AND emergencia_id=$1 ORDER BY created_at`, [e])).rows;
    expect(audit.map(x => x.valor_nuevo.cupo_autorizado)).toEqual(["10900000.00", "11500000.00"]);
    const eventos = (await db.query(`SELECT count(*)::int AS n FROM escudo.outbox WHERE tipo_evento='CUPO_INCREMENTADO'
      AND payload->>'proveedor_id'=$1`, [p.proveedor_id])).rows[0].n;
    expect(eventos).toBe(2);
  });

  it("un proveedor sin cupo reducido no cambia su cupo con las entregas", async () => {
    const before = await cupoDe(id("proveedor"));
    const r = await reserve(next(c), order({ cantidad: "1000" })) as Record<string, unknown>;
    expect(r.estado).toBe("ASIGNADA");
    const f = ok(await registerInvoice(next(actor), bill(r.asignacion_id as string, "FE-1005", { cantidad: "1000" })));
    ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: f.factura.id, decision: "APROBAR" }));
    const rec = ok(await registerReceipt(next(actor), delivery(f.factura.id, "1000")));
    const v = ok(await reviewReceipt(next(reviewer), { ...cmd(), recibido_id: rec.recibido.id, decision: "APROBAR" }));
    expect(v.cupo).toBeNull();
    expect(await cupoDe(id("proveedor"))).toBe(before);
  });

  it("adenda 1: la redistribución debe sumar exactamente 100 %", async () => {
    const menos = await allocationPlan(c, { LOGISTICA: "4.0000" });
    expect((await simulate(next(c), menos)).restricciones).toContain("SUMA_DISTINTA_100");
    const igual = await allocationPlan(c, { LOGISTICA: "4.0000", ALIMENTACION: "16.0000" });
    const s = await simulate(next(c), igual);
    expect(s.restricciones).not.toContain("SUMA_DISTINTA_100");
    expect(s.porcentaje_total).toBe("100.0000");
  });
});
