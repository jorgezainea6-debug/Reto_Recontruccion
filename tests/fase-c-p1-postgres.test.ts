import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { reserve } from "../src/server/services/asignaciones";
import { changeState, newContribution, reactivate, register, withdraw } from "../src/server/services/aportes";
import { snapshot } from "../src/server/services/presupuesto";
import { registerInvoice, reviewInvoice } from "../src/server/services/facturas";
import { registerReceipt, reviewReceipt } from "../src/server/services/recibidos";
import { simulatePayment } from "../src/server/services/pagos";
import { getDashboard, listNeeds } from "../src/server/services/necesidades";
import { claim, syncOnce, type OutboxEvent, type Sink } from "../src/server/sync/outbox";
import { testPool, context, next, cmd, order, url } from "./budget-fixtures";
import { bill, delivery, ok } from "./documental-fixtures";

vi.mock("server-only", () => ({}));

// C7 y C8 con rollback por caso: nada de lo escrito aquí queda en escudo_test.
describe.skipIf(!url)("Fase C (P1/P2): necesidades, tablero y reactivación de aportes", () => {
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

  async function buy(overrides: Record<string, unknown> = {}) {
    const r = await reserve(next(c), order(overrides));
    if (!("asignacion_id" in r)) throw Error("Sin asignación " + JSON.stringify(r));
    return r.asignacion_id as string;
  }
  async function newNeed(cantidad: string, urgencia = 5) {
    const { rows: [n] } = await db.query(`INSERT INTO escudo.necesidades (emergencia_id,municipio_id,rubro_id,producto_id,
      periodo_inicio,periodo_fin,cantidad_necesaria,nivel_afectacion,urgencia,fuente,es_demo)
      VALUES ($1,'D0001',$2,$3,'2026-11-03','2026-11-04',$4,50,$5,'PRUEBA',true) RETURNING id`,
    [e, id("rubro"), id("producto"), cantidad, urgencia]);
    return n.id as string;
  }
  const need = async (necesidad: string) =>
    (await listNeeds(c, { emergencia_id: e, limite: 500, desplazamiento: 0 })).find(n => n.necesidad_id === necesidad)!;

  it("C7: cobertura por necesidad sin cobertura, parcial, cubierta y sobrecobertura", async () => {
    const n = await newNeed("12000");
    expect(await need(n)).toMatchObject({ estado: "SIN_COBERTURA", alerta: "BRECHA_URGENTE",
      cantidad_asignada_vigente: "0.0000", brecha_asignacion: "12000.0000" });
    await buy({ necesidad_id: n });
    expect(await need(n)).toMatchObject({ estado: "PARCIAL", cantidad_asignada_vigente: "10000.0000",
      brecha_asignacion: "2000.0000", cobertura: "83.33", alerta: null });
    // Una solicitud que excede la necesidad va a revisión y no cuenta como cobertura.
    const over = await reserve(next(c), order({ necesidad_id: n, cantidad: "3000" }));
    expect(over).toMatchObject({ estado: "REVISION" });
    expect((await need(n)).estado).toBe("PARCIAL");
    await buy({ necesidad_id: n, cantidad: "2000" });
    expect(await need(n)).toMatchObject({ estado: "CUBIERTA", cobertura: "100.00", brecha_asignacion: "0.0000" });
    await db.query("UPDATE escudo.necesidades SET cantidad_necesaria=11000 WHERE id=$1", [n]);
    expect(await need(n)).toMatchObject({ estado: "SOBRECOBERTURA", alerta: "REVISION_SOBRECOBERTURA", brecha_asignacion: "0.0000" });
    const filtered = await listNeeds(actor, { emergencia_id: e, estado: "SOBRECOBERTURA", limite: 50, desplazamiento: 0 });
    expect(filtered.map(x => x.necesidad_id)).toContain(n);
  });

  it("43: el tablero agrega por factura sin doble conteo de recibidos ni pagos", async () => {
    const before = await getDashboard(c, { emergencia_id: e });
    const asignacion = await buy();
    const f = ok(await registerInvoice(next(actor), bill(asignacion)));
    ok(await reviewInvoice(next(reviewer), { ...cmd(), factura_id: f.factura.id, decision: "APROBAR" }));
    for (const qty of ["4000", "4000"]) {
      const r = ok(await registerReceipt(next(actor), delivery(f.factura.id, qty)));
      ok(await reviewReceipt(next(reviewer), { ...cmd(), recibido_id: r.recibido.id, decision: "APROBAR" }));
    }
    for (const monto of ["5000000.00", "5000000.00"])
      ok(await simulatePayment(next(c), { ...cmd(), factura_id: f.factura.id, monto }));
    const after = await getDashboard(c, { emergencia_id: e });
    const delta = (k: keyof typeof after.ejecucion_documental) =>
      (Number(after.ejecucion_documental[k]) - Number(before.ejecucion_documental[k])).toFixed(2);
    expect(after.ejecucion_documental.facturas - before.ejecucion_documental.facturas).toBe(1);
    expect(delta("monto_facturado")).toBe("15000000.00");
    expect(delta("monto_facturado_validado")).toBe("15000000.00");
    expect(delta("monto_recibido_validado")).toBe("12000000.00");
    expect(delta("monto_pagado")).toBe("10000000.00");
    expect(delta("monto_disponible_por_factura")).toBe("2000000.00");
    // Coincide con las vistas presupuestales: el pagado del tablero sube lo mismo que el del presupuesto.
    const budget = (await snapshot(db, e)).presupuesto;
    expect(after.presupuesto.pagado).toBe(budget.pagado);
    expect((Number(budget.pagado) - Number(before.presupuesto.pagado)).toFixed(2)).toBe("10000000.00");
    expect(after.presupuesto.asignado_acumulado).toBe(budget.asignado_acumulado);
    await expect(getDashboard(actor, { emergencia_id: e })).rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
  });

  async function promised(monto = "20000000") {
    return register(next(c), newContribution.parse({ ...cmd(), actor_id: id("actor", 2), monto, fuente: "DEMO",
      referencia_soporte: "SOPORTE-ORIGINAL", fecha: "2026-06-01" }));
  }
  const step = (s: "VERIFICADO" | "HABILITADO" | "RECHAZADO", aporte_id: string) =>
    changeState(s)(next(c), { ...cmd(), aporte_id });

  it("C8: un aporte rechazado se reactiva como PROMETIDO y debe verificarse y habilitarse otra vez", async () => {
    const a = await promised();
    await step("RECHAZADO", a.id);
    const budget = (await snapshot(db, e)).presupuesto;
    await expect(reactivate(next(c), { ...cmd(), aporte_id: a.id, referencia_soporte: "SOPORTE-ORIGINAL" }))
      .rejects.toMatchObject({ code: "SOPORTE_REQUERIDO" });
    await expect(reactivate(next(actor), { ...cmd(), aporte_id: a.id, referencia_soporte: "SOPORTE-NUEVO" }))
      .rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
    const r = await reactivate(next(c), { ...cmd(), aporte_id: a.id, referencia_soporte: "SOPORTE-NUEVO" });
    expect(r).toMatchObject({ estado: "PROMETIDO", referencia_soporte: "SOPORTE-NUEVO", verificado_por: null,
      reactivaciones: 1, reactivado_por: c.user.id });
    expect((await snapshot(db, e)).presupuesto).toEqual(budget);
    await expect(step("HABILITADO", a.id)).rejects.toMatchObject({ code: "TRANSICION_INVALIDA" });
    await step("VERIFICADO", a.id);
    await step("HABILITADO", a.id);
    expect((await snapshot(db, e)).presupuesto.presupuesto_total)
      .toBe((Number(budget.presupuesto_total) + 20000000).toFixed(2));
    await expect(reactivate(next(c), { ...cmd(), aporte_id: a.id, referencia_soporte: "SOPORTE-OTRO" }))
      .rejects.toMatchObject({ code: "TRANSICION_INVALIDA" });
    const { rows } = await db.query(`SELECT accion FROM escudo.auditoria WHERE entidad_id=$1 ORDER BY created_at`, [a.id]);
    expect(rows.map(x => x.accion)).toContain("APORTE_REACTIVADO");
  });

  it("C8: un aporte retirado se reactiva sin restaurar fondos hasta habilitarse", async () => {
    const a = await promised("5000000");
    await step("VERIFICADO", a.id);
    await step("HABILITADO", a.id);
    const w = await withdraw(next(c), { ...cmd(), aporte_id: a.id, tipo: "INEVITABLE", monto: "5000000", soporte_retiro: "RETIRO" });
    expect(w.aporte.estado).toBe("RETIRADO");
    const budget = (await snapshot(db, e)).presupuesto;
    const r = await reactivate(next(c), { ...cmd(), aporte_id: a.id, referencia_soporte: "SOPORTE-NUEVO" });
    expect(r).toMatchObject({ estado: "PROMETIDO", monto_retirado: "0.00", habilitado_por: null });
    expect((await snapshot(db, e)).presupuesto).toEqual(budget);
  });
});

// C6 (prueba 42): el consumidor trabaja con transacciones confirmadas, así que usa eventos sintéticos
// de una emergencia ficticia y los filtra por emergencia. Solo toca filas creadas por la propia prueba.
describe.skipIf(!url)("42: consumidor del outbox con reintentos, arriendos y deduplicación", () => {
  let pool: Pool;
  beforeAll(() => { pool = testPool(); });
  afterAll(async () => { await pool?.end(); });

  async function seedEvents(n: number) {
    const emergencia = randomUUID();
    for (let i = 0; i < n; i++)
      await pool.query(`INSERT INTO escudo.outbox (tipo_evento,entidad,entidad_id,payload,created_at)
        VALUES ('PRUEBA_SYNC','prueba',$1,$2,now()+make_interval(secs=>$3))`,
      [randomUUID(), { emergencia_id: emergencia, version: 1, es_demo: true }, i]);
    return emergencia;
  }
  const rows = async (emergencia: string) => (await pool.query(`SELECT event_id,estado,intentos,ultimo_error,
    processed_at,lease_token FROM escudo.outbox WHERE payload->>'emergencia_id'=$1 ORDER BY created_at`, [emergencia])).rows;
  function memorySink(failures = 0) {
    const store = new Map<string, OutboxEvent>();
    let calls = 0;
    const sink: Sink = { name: "memoria", async send(events) {
      calls++;
      if (calls <= failures) throw Error("Destino caído (simulado)");
      for (const ev of events) store.set(ev.event_id, ev);
    } };
    return { sink, store, calls: () => calls };
  }

  it("un fallo deja ERROR con intento registrado y el reintento marca PROCESADO sin duplicar", async () => {
    const emergencia = await seedEvents(3);
    const m = memorySink(1);
    const first = await syncOnce(pool, m.sink, { emergenciaId: emergencia, esperaSegundos: 0 });
    expect(first).toMatchObject({ reclamados: 3, procesados: 0, fallidos: 3 });
    expect(await rows(emergencia)).toEqual(expect.arrayContaining([
      expect.objectContaining({ estado: "ERROR", intentos: 1, ultimo_error: "Destino caído (simulado)", processed_at: null, lease_token: null }),
    ]));
    expect(m.store.size).toBe(0);
    const second = await syncOnce(pool, m.sink, { emergenciaId: emergencia, esperaSegundos: 0 });
    expect(second).toMatchObject({ reclamados: 3, procesados: 3, fallidos: 0 });
    const done = await rows(emergencia);
    expect(done.every(r => r.estado === "PROCESADO" && r.intentos === 2 && r.ultimo_error === null && r.processed_at)).toBe(true);
    expect(m.store.size).toBe(3);
    // Sin pendientes no se vuelve a enviar.
    expect(await syncOnce(pool, m.sink, { emergenciaId: emergencia })).toMatchObject({ reclamados: 0 });
    expect(m.calls()).toBe(2);
  });

  it("la espera tras un error impide reclamar antes de tiempo y un arriendo vigente no se reclama dos veces", async () => {
    const emergencia = await seedEvents(2);
    await syncOnce(pool, memorySink(1).sink, { emergenciaId: emergencia, esperaSegundos: 60 });
    expect(await syncOnce(pool, memorySink().sink, { emergenciaId: emergencia })).toMatchObject({ reclamados: 0 });
    const other = await seedEvents(2);
    const base = { lote: 10, maxLotes: 1, maxIntentos: 8, leaseSegundos: 60, esperaSegundos: 0, emergenciaId: other };
    const held = await claim(pool, randomUUID(), "consumidor-a", base);
    expect(held).toHaveLength(2);
    expect(await claim(pool, randomUUID(), "consumidor-b", base)).toHaveLength(0);
  });

  it("consumidores concurrentes reparten los eventos con SKIP LOCKED y cada uno se entrega una vez", async () => {
    const emergencia = await seedEvents(40);
    const a = memorySink(), b = memorySink();
    const [ra, rb] = await Promise.all([
      syncOnce(pool, a.sink, { emergenciaId: emergencia, lote: 5 }),
      syncOnce(pool, b.sink, { emergenciaId: emergencia, lote: 5 }),
    ]);
    expect(ra.procesados + rb.procesados).toBe(40);
    const delivered = [...a.store.keys(), ...b.store.keys()];
    expect(new Set(delivered).size).toBe(40);
    expect(delivered).toHaveLength(40);
    expect((await rows(emergencia)).every(r => r.estado === "PROCESADO" && r.intentos === 1)).toBe(true);
  });

  it("al superar el máximo de intentos el evento queda en ERROR sin reclamarse", async () => {
    const emergencia = await seedEvents(1);
    const failing = memorySink(99);
    for (let i = 0; i < 3; i++) await syncOnce(pool, failing.sink, { emergenciaId: emergencia, esperaSegundos: 0, maxIntentos: 2 });
    expect(await rows(emergencia)).toEqual([expect.objectContaining({ estado: "ERROR", intentos: 2 })]);
    expect(failing.calls()).toBe(2);
  });
});
