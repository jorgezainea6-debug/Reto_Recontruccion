import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { Pool } from "pg";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { withTransaction } from "../src/server/db/postgres";
import { type Context } from "../src/server/services/base";
import { cancel } from "../src/server/services/asignaciones";
import { withdraw } from "../src/server/services/aportes";
import { registerInvoice, reviewInvoice } from "../src/server/services/facturas";
import { registerReceipt, reviewReceipt } from "../src/server/services/recibidos";
import { simulatePayment } from "../src/server/services/pagos";
import { testPool, context, next, cmd, url } from "./budget-fixtures";
import { demoId } from "../database/demo-ids";
import { bill, delivery, isolatedEmergency, ok } from "./documental-fixtures";

vi.mock("server-only", () => ({}));
// Las transacciones de esta batería se confirman y el CUFE es único en toda la base: cada ejecución
// necesita CUFE nuevos. Este doble de prueba acepta solo CUFE con prefijo 7E57 y conserva el resto.
vi.mock("../src/server/integrations/dian", async importOriginal => {
  const real = await importOriginal<typeof import("../src/server/integrations/dian")>();
  return { ...real, consultDian: (q: Parameters<typeof real.consultDian>[0], demo: boolean) =>
    q.cufe.startsWith("7E57") ? { origen: "SIMULADA", oficial: false, catalogo: "doble-de-prueba",
      advertencia: "Doble de prueba", resultado: "VALIDADA_SIMULADA", diferencias: [] } : real.consultDian(q, demo) };
});

const cufe = () => "7E57" + randomBytes(46).toString("hex").toUpperCase();
const unique = (e: string, asignacion: string, cantidad: string, extra: Record<string, unknown> = {}) =>
  bill(asignacion, "FE-1001", { cufe: cufe(), numero: "T-" + randomUUID().slice(0, 12), cantidad, ...extra }, e);
type Outcome = Promise<string>;
type Job = (pids: number[]) => Outcome;
const outcome = (r: object) => "bloqueo" in r ? (r.bloqueo as { codigo: string }).codigo :
  "factura" in r ? (r.factura as { estado: string }).estado : "recibido" in r ? (r.recibido as { estado: string }).estado :
  "pago" in r ? (r.pago as { estado: string }).estado : "CONFIRMADA";

describe.skipIf(!url)("Fase C: concurrencia documental en escudo_test", () => {
  let pool: Pool;
  beforeAll(() => { vi.stubEnv("DEMO_MODE", "true"); pool = testPool(); });
  afterAll(async () => { await pool?.end(); vi.unstubAllEnvs(); });

  const as = (index: number, job: (c: Context) => Promise<object>) => async (pids: number[]) => withTransaction(async db => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await db.query("SET LOCAL lock_timeout='4s'");
    pids.push((await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
    return outcome(await job(next(await context(db, index))));
  }, pool).catch((err: unknown) => err && typeof err === "object" && "code" in err ? String(err.code) : "ERROR_TECNICO");

  // Escenario confirmado: asignación de 15.000.000 COP y, opcionalmente, factura y recibido validados.
  async function scenario(stage: "asignada" | "facturada" | "recibida" = "asignada", received = "10000") {
    return withTransaction(async db => {
      const c = await context(db);
      const base = await isolatedEmergency(c, db);
      if (stage === "asignada") return { ...base, factura: "" };
      const actor = await context(db, 0), reviewer = await context(db, 6);
      const f = ok(await registerInvoice(next(actor), unique(base.e, base.asignacion, "10000")));
      ok(await reviewInvoice(next(reviewer), { ...cmd(base.e), factura_id: f.factura.id, decision: "APROBAR" }));
      if (stage === "recibida") {
        const r = ok(await registerReceipt(next(actor), delivery(f.factura.id, received, {}, base.e)));
        ok(await reviewReceipt(next(reviewer), { ...cmd(base.e), recibido_id: r.recibido.id, decision: "APROBAR" }));
      }
      return { ...base, factura: f.factura.id as string };
    }, pool);
  }

  // El cliente "gate" retiene los bloqueos hasta observar a ambos trabajos esperando en el servidor.
  async function race(hold: (gate: import("pg").PoolClient) => Promise<void>, jobs: Job[]) {
    const gate = await pool.connect();
    const pids: number[] = [];
    const running: Outcome[] = [];
    try {
      await gate.query("BEGIN");
      await hold(gate);
      for (const job of jobs) {
        running.push(job(pids));
        const until = Date.now() + 3000;
        let waiting = 0;
        do {
          await wait(5);
          const { rows: [w] } = await gate.query(`SELECT count(*)::int AS n FROM unnest($1::int[]) pid
            WHERE cardinality(pg_blocking_pids(pid))>0`, [pids]);
          waiting = w.n;
        } while (waiting !== running.length && Date.now() < until);
        expect(waiting).toBe(running.length);
      }
      expect(new Set(pids).size).toBe(jobs.length);
    } finally {
      await gate.query("ROLLBACK");
      gate.release();
    }
    return Promise.all(running);
  }
  const lock = (...ids: string[]) => async (gate: import("pg").PoolClient) => {
    await context(gate);
    await gate.query("SELECT id FROM escudo.emergencias WHERE id = ANY($1) ORDER BY id FOR UPDATE", [ids]);
  };
  const totals = async (e: string) => (await pool.query(`SELECT
    (SELECT coalesce(sum(cantidad),0) FROM escudo.facturas WHERE emergencia_id=$1 AND estado IN ('PENDIENTE','VALIDADA')) AS facturado,
    (SELECT coalesce(sum(r.cantidad_recibida),0) FROM escudo.recibidos r JOIN escudo.facturas f ON f.id=r.factura_id
      WHERE f.emergencia_id=$1 AND r.estado<>'RECHAZADO') AS recibido,
    (SELECT coalesce(sum(p.monto),0) FROM escudo.pagos p JOIN escudo.facturas f ON f.id=p.factura_id
      WHERE f.emergencia_id=$1 AND p.estado='CONFIRMADO') AS pagado,
    (SELECT count(*)::int FROM escudo.intentos_bloqueados WHERE emergencia_id=$1) AS bloqueos`, [e])).rows[0];

  it("24: dos facturas concurrentes que juntas exceden la asignación", async () => {
    const s = await scenario();
    const job = as(0, c => registerInvoice(c, unique(s.e, s.asignacion, "6000")));
    const outcomes = await race(lock(s.e), [job, job]);
    expect(outcomes).toEqual(["PENDIENTE", "FACTURA_BLOQUEADA"]);
    expect(await totals(s.e)).toMatchObject({ facturado: "6000.0000", bloqueos: 1 });
  });

  it("25: dos emergencias registran el mismo CUFE a la vez; la unicidad decide y deja evidencia", async () => {
    const [a, b, g] = [await scenario(), await scenario(), await scenario()];
    const shared = cufe();
    // El gate inserta sin confirmar el mismo CUFE: ambos trabajos superan la consulta previa y esperan en el índice.
    const hold = async (gate: import("pg").PoolClient) => {
      const { rows: [x] } = await gate.query("SELECT solicitud_id,proveedor_id FROM escudo.asignaciones WHERE id=$1", [g.asignacion]);
      await gate.query(`INSERT INTO escudo.facturas (asignacion_id,emergencia_id,solicitud_id,proveedor_id,numero,cufe,
        hash_sha256,fecha_factura,cantidad,precio_unitario,monto_total,estado,validacion_dian,referencia_soporte)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-06-10',1,1500,1500,'PENDIENTE','{}','gate')`,
      [g.asignacion, g.e, x.solicitud_id, x.proveedor_id, "G-" + randomUUID(), shared,
        createHash("sha256").update(randomUUID()).digest("hex")]);
    };
    const outcomes = await race(hold, [
      as(0, c => registerInvoice(c, unique(a.e, a.asignacion, "100", { cufe: shared }))),
      as(0, c => registerInvoice(c, unique(b.e, b.asignacion, "100", { cufe: shared }))),
    ]);
    expect([...outcomes].sort()).toEqual(["FACTURA_DUPLICADA", "PENDIENTE"]);
    const { rows } = await pool.query(`SELECT evidencia->'criterios' AS c FROM escudo.alertas
      WHERE tipo='FACTURA_DUPLICADA' AND emergencia_id = ANY($1)`, [[a.e, b.e]]);
    expect(rows.map(r => r.c)).toEqual([["CONCURRENTE"]]);
    expect((await pool.query("SELECT count(*)::int AS n FROM escudo.facturas WHERE cufe=$1", [shared])).rows[0].n).toBe(1);
  });

  it("26: dos recibidos concurrentes que exceden lo facturado", async () => {
    const s = await scenario("facturada");
    const job = as(0, c => registerReceipt(c, delivery(s.factura, "6000", {}, s.e)));
    const outcomes = await race(lock(s.e), [job, job]);
    expect(outcomes).toEqual(["PENDIENTE", "RECIBIDO_BLOQUEADO"]);
    expect(await totals(s.e)).toMatchObject({ recibido: "6000.0000", bloqueos: 1 });
  });

  it("27: dos pagos concurrentes que exceden el disponible", async () => {
    const s = await scenario("recibida");
    const job = as(5, c => simulatePayment(c, { ...cmd(s.e), factura_id: s.factura, monto: "10000000.00" }));
    const outcomes = await race(lock(s.e), [job, job]);
    expect(outcomes).toEqual(["CONFIRMADO", "PAGO_BLOQUEADO"]);
    expect(await totals(s.e)).toMatchObject({ pagado: "10000000.00", bloqueos: 1 });
  });

  it.each(["cancelacion", "factura"] as const)("28: factura concurrente con cancelación (%s primero)", async first => {
    const s = await scenario();
    const invoiceJob = as(0, c => registerInvoice(c, unique(s.e, s.asignacion, "100")));
    const cancelJob = as(5, c => cancel(c, { ...cmd(s.e), asignacion_id: s.asignacion }));
    const outcomes = await race(lock(s.e), first === "cancelacion" ? [cancelJob, invoiceJob] : [invoiceJob, cancelJob]);
    const { rows: [end] } = await pool.query("SELECT estado FROM escudo.asignaciones WHERE id=$1", [s.asignacion]);
    if (first === "cancelacion") {
      expect(outcomes).toEqual(["CONFIRMADA", "FACTURA_BLOQUEADA"]);
      expect(end.estado).toBe("CANCELADA");
      expect(await totals(s.e)).toMatchObject({ facturado: "0" });
    } else {
      expect(outcomes).toEqual(["PENDIENTE", "OBLIGACION_DOCUMENTAL"]);
      expect(end.estado).toBe("VIGENTE");
    }
  });

  it.each(["retiro", "pago"] as const)("29: pago concurrente con retiro inevitable de aporte (%s primero)", async first => {
    const s = await scenario("recibida");
    const payJob = as(5, c => simulatePayment(c, { ...cmd(s.e), factura_id: s.factura, monto: "15000000.00" }));
    const cutJob = as(5, async c => withdraw(c, { ...cmd(s.e), tipo: "INEVITABLE", aporte_id: s.aporte,
      monto: "440000000.00", soporte_retiro: "Resolución de prueba" }));
    const outcomes = await race(lock(s.e), first === "retiro" ? [cutJob, payJob] : [payJob, cutJob]);
    expect(outcomes).toEqual(first === "retiro" ? ["CONFIRMADA", "PAGO_BLOQUEADO"] : ["CONFIRMADO", "CONFIRMADA"]);
    const end = await totals(s.e);
    expect(end.pagado).toBe(first === "retiro" ? "0" : "15000000.00");
    if (first === "retiro") {
      const { rows: [b] } = await pool.query(`SELECT resultado->'motivos' AS m FROM escudo.intentos_bloqueados
        WHERE emergencia_id=$1`, [s.e]);
      expect(b.m).toEqual(["FINANCIACION_SIN_RESPALDO"]);
    }
  });

  // Adenda 2: proveedor con cupo reducido (20 M, objetivo 40 M) y dos constancias de 4.000 u (6 M c/u) pendientes.
  async function reducedQuota() {
    const s = await scenario("facturada");
    const receipts = await withTransaction(async db => {
      await db.query(`UPDATE escudo.proveedor_emergencia SET cupo_autorizado=20000000,
        evidencia_validacion=evidencia_validacion||'{"cupo_reducido":true,"cupo_objetivo":"40000000.00","incrementos_cupo":[]}'
        WHERE emergencia_id=$1 AND proveedor_id=$2`, [s.e, demoId("proveedor")]);
      const actor = await context(db, 0);
      const out: string[] = [];
      for (let i = 0; i < 2; i++) out.push(ok(await registerReceipt(next(actor), delivery(s.factura, "4000", {}, s.e))).recibido.id);
      return out;
    }, pool);
    const quota = async () => (await pool.query(`SELECT cupo_autorizado,
      evidencia_validacion->'incrementos_cupo' AS inc FROM escudo.proveedor_emergencia
      WHERE emergencia_id=$1 AND proveedor_id=$2`, [s.e, demoId("proveedor")])).rows[0];
    return { ...s, receipts, quota };
  }
  const validate = (e: string, recibido_id: string) =>
    as(6, c => reviewReceipt(c, { ...cmd(e), recibido_id, decision: "APROBAR" }));

  it("adenda 2: dos entregas validadas a la vez incrementan el cupo en serie, sin perder ni duplicar", async () => {
    const s = await reducedQuota();
    const outcomes = await race(lock(s.e), s.receipts.map(r => validate(s.e, r)));
    expect(outcomes).toEqual(["VALIDADO", "VALIDADO"]);
    const q = await s.quota();
    expect(q.cupo_autorizado).toBe("32000000.00");
    expect(q.inc.map((x: { recibido_id: string }) => x.recibido_id).sort()).toEqual([...s.receipts].sort());
    expect(q.inc.map((x: { cupo_anterior: string }) => x.cupo_anterior)).toEqual(["20000000.00", "26000000.00"]);
  });

  it("adenda 2: la misma entrega validada dos veces a la vez incrementa una sola vez", async () => {
    const s = await reducedQuota();
    const job = validate(s.e, s.receipts[0]);
    const outcomes = await race(lock(s.e), [job, job]);
    expect(outcomes).toEqual(["VALIDADO", "TRANSICION_INVALIDA"]);
    const q = await s.quota();
    expect(q.cupo_autorizado).toBe("26000000.00");
    expect(q.inc).toHaveLength(1);
    const { rows: [a] } = await pool.query(`SELECT count(*)::int AS n FROM escudo.auditoria
      WHERE accion='CUPO_INCREMENTADO' AND emergencia_id=$1`, [s.e]);
    expect(a.n).toBe(1);
  });

  it("30: un fallo técnico antes del COMMIT revierte pago, movimiento, auditoría, eventos y operación", async () => {
    const s = await scenario("recibida");
    const correlation = randomUUID();
    await expect(withTransaction(async db => {
      const c = await context(db, 5);
      const r = ok(await simulatePayment({ ...c, correlation }, { ...cmd(s.e), factura_id: s.factura, monto: "1000.00" }));
      expect(r.pago.estado).toBe("CONFIRMADO");
      await db.query("SELECT 1/0");
    }, pool)).rejects.toMatchObject({ code: "22012" });
    const { rows: [r] } = await pool.query(`SELECT
      (SELECT count(*)::int FROM escudo.operaciones WHERE id=$1) AS operaciones,
      (SELECT count(*)::int FROM escudo.pagos WHERE referencia='SIM-'||$1) AS pagos,
      (SELECT count(*)::int FROM escudo.movimientos_presupuestales WHERE emergencia_id=$2 AND tipo='PAGO_SIMULADO') AS movimientos,
      (SELECT count(*)::int FROM escudo.auditoria WHERE correlation_id=$1) AS auditoria,
      (SELECT count(*)::int FROM escudo.outbox WHERE payload->>'correlation_id'=$1::text) AS eventos`, [correlation, s.e]);
    expect(r).toEqual({ operaciones: 0, pagos: 0, movimientos: 0, auditoria: 0, eventos: 0 });
  });
});
