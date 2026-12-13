import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { Pool } from "pg";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { demoId as id, emergencyId } from "../database/demo-ids";
import { withTransaction } from "../src/server/db/postgres";
import { type Context } from "../src/server/services/base";
import { createEmergency } from "../src/server/services/emergencias";
import { createItem, simulate, redistribute } from "../src/server/services/rubros";
import { reserve } from "../src/server/services/asignaciones";
import { withdraw } from "../src/server/services/aportes";
import { snapshot } from "../src/server/services/presupuesto";
import { testPool, context, next, cmd, order, enable, allocationPlan, url } from "./budget-fixtures";

vi.mock("server-only",()=>({}));

describe.skipIf(!url)("Transacciones concurrentes en escudo_test",()=>{
  let pool:Pool;
  beforeAll(()=>{ vi.stubEnv("DEMO_MODE","true"); pool=testPool(); });
  afterAll(async()=>{ await pool?.end(); vi.unstubAllEnvs(); });

  // Cada carrera necesita una emergencia confirmada, visible desde sesiones distintas.
  async function setup() {
    return withTransaction(async db=>{
      const c=await context(db);
      const event=await createEmergency(next(c),{
        codigo:"TEST-"+randomUUID(),nombre:"Concurrencia",tipo:"SISMO",descripcion:"Solo PostgreSQL local",
        fecha_inicio:"2026-06-01",clave_idempotencia:randomUUID(),justificacion:"Escenario independiente",
      });
      const e:string=event.id;
      const a=await enable(c,id("actor"),"450000000",e);
      await enable(c,id("actor",1),"550000000",e);
      const water=await createItem(next(c),{...cmd(e),codigo:"AGUA",nombre:"Agua",
        porcentaje_maximo:"30.0000",piso_minimo:"0.00"});
      await createItem(next(c),{...cmd(e),codigo:"OTRO",nombre:"Otro",
        porcentaje_maximo:"65.0000",piso_minimo:"0.00"});
      const suppliers=await db.query(`INSERT INTO escudo.proveedor_emergencia
        (proveedor_id,emergencia_id,fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,
        inhabilidad_confirmada,beneficiarios_finales_verificados,cupo_autorizado,evidencia_validacion,origen_validacion)
        SELECT proveedor_id,$1,fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,
        inhabilidad_confirmada,beneficiarios_finales_verificados,300000000,evidencia_validacion,origen_validacion
        FROM escudo.proveedor_emergencia WHERE emergencia_id=$2 AND proveedor_id IN ($3,$4)`,
      [e,emergencyId,id("proveedor"),id("proveedor",1)]);
      expect(suppliers.rowCount).toBe(2);
      const dest={emergencia_id:e,rubro_id:water.rubro_id};
      const initial=await reserve(next(c),order({...dest,cantidad:"200000",precio_unitario:"1400"}));
      expect(initial.estado).toBe("ASIGNADA");
      expect((await snapshot(db,e)).rubros[0].saldo).toBe("20000000.00");
      const plan=await allocationPlan(c,{AGUA:"28.5000",OTRO:"66.5000"},e);
      const review=await simulate(c,plan);
      expect(review.valida).toBe(true);
      return { e,first:order(dest),second:order({...dest,actor_id:id("actor",1),proveedor_id:id("proveedor",1)}),
        revision:{...cmd(e),porcentajes:plan.porcentajes,version:review.version},
        reduction:{...cmd(e),tipo:"VOLUNTARIO" as const,aporte_id:a.id,monto:"50000000.00",soporte_retiro:"Prueba"} };
    },pool);
  }

  type Job = (ctx:Context)=>Promise<string>;
  // El tercer cliente retiene la fila hasta observar dos esperas reales del servidor.
  // La aplicación usa exactamente el mismo bloqueo tanto en pruebas como en Next.
  async function race(e:string,label:string,first:Job,second:Job) {
    const gate=await pool.connect();
    const pids:number[]=[];
    const jobs:Promise<string>[]=[];
    try {
      await gate.query("BEGIN");
      await context(gate);
      await gate.query("SELECT id FROM escudo.emergencias WHERE id=$1 FOR UPDATE",[e]);
      for (const job of [first,second]) {
        const work=withTransaction(async db=>{
          await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
          await db.query("SET LOCAL lock_timeout='4s'");
          const c=await context(db);
          pids.push((await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
          return job(c);
        },pool).catch((err:unknown)=>{
          if (err instanceof Error && "code" in err) return String(err.code);
          return "ERROR_TECNICO";
        });
        jobs.push(work);
        const until=Date.now()+1500;
        let waiting=0;
        do {
          await wait(5);
          const check=await gate.query(`SELECT count(*)::int AS waiting FROM unnest($1::int[]) pid
            WHERE cardinality(pg_blocking_pids(pid))>0`,[pids]);
          waiting=check.rows[0].waiting;
        } while (waiting!==jobs.length && Date.now()<until);
        expect(waiting).toBe(jobs.length);
      }
      expect(new Set(pids).size).toBe(2);
    } finally {
      await gate.query("ROLLBACK");
      gate.release();
    }
    const outcomes=await Promise.all(jobs);
    const {rows:[end]}=await pool.query(`SELECT saldo,tope,asignado_acumulado,
      (SELECT count(*)::int FROM escudo.asignaciones WHERE emergencia_id=$1 AND monto_aprobado=15000000) AS nuevas,
      (SELECT count(*)::int FROM escudo.outbox WHERE tipo_evento='ASIGNACION_CREADA'
        AND payload->>'emergencia_id'=$1::text) AS eventos
      FROM escudo.v_presupuesto_rubros WHERE emergencia_id=$1 AND codigo='AGUA'`,[e]);
    console.info(JSON.stringify({label,pids,outcomes,...end}));
    expect(end.saldo).toBe("5000000.00");
    expect(end.eventos).toBe(1+end.nuevas);
    return {outcomes,end};
  }

  it("31: dos actores y proveedores con capacidad, dos claves y una aprobación",async()=>{
    const {e,first,second}=await setup();
    const {outcomes,end}=await race(e,"dos claves",async c=>(await reserve(c,first)).estado,
      async c=>{
        const r=await reserve(c,second);
        expect(r.motivos).toEqual(["RUBRO_INSUFICIENTE"]);
        return r.estado;
      });
    expect(outcomes).toEqual(["ASIGNADA","BLOQUEADA"]);
    expect(end.nuevas).toBe(1);
  });
  it("32: dos conexiones y la misma clave obtienen una sola asignación",async()=>{
    const {e,first}=await setup();
    const job:Job=async c=>{
      const result=await reserve(c,first);
      return "asignacion_id" in result ? result.asignacion_id as string : result.estado;
    };
    const {outcomes,end}=await race(e,"misma clave",job,job);
    expect(outcomes[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(outcomes[1]).toBe(outcomes[0]);
    expect(end.nuevas).toBe(1);
  });
  it.each(["tope","retiro"] as const)("33–35: primero %s y después reserva",async mode=>{
    const {e,first,revision,reduction}=await setup();
    const {outcomes,end}=await race(e,mode+" primero",async c=>{
      if (mode==="tope") await redistribute(c,revision);
      else await withdraw(c,reduction);
      return "CONFIRMADA";
    },async c=>(await reserve(c,first)).estado);
    expect(outcomes).toEqual(["CONFIRMADA","BLOQUEADA"]);
    expect(end).toMatchObject({tope:"285000000.00",nuevas:0});
  });
  it.each(["tope","retiro"] as const)("33–35: primero reserva y después %s",async mode=>{
    const {e,first,revision,reduction}=await setup();
    const {outcomes,end}=await race(e,"reserva antes de "+mode,async c=>(await reserve(c,first)).estado,
      async c=>{
        if (mode==="tope") await redistribute(c,revision);
        else await withdraw(c,reduction);
        return "CONFIRMADA";
      });
    expect(outcomes).toEqual(["ASIGNADA",mode==="tope" ? "SIMULACION_DESACTUALIZADA" : "RETIRO_COMPROMETE_OBLIGACIONES"]);
    expect(end).toMatchObject({tope:"300000000.00",nuevas:1});
  });
  it("45: un fallo SQL antes del COMMIT revierte reserva, origen, auditoría, movimientos y eventos",async()=>{
    const {e,first}=await setup();
    const correlation=randomUUID();
    await expect(withTransaction(async db=>{
      const c=await context(db);
      const result=await reserve({...c,correlation},first);
      expect(result.estado).toBe("ASIGNADA");
      const events=await db.query("SELECT 1 FROM escudo.outbox WHERE payload->>'correlation_id'=$1",[correlation]);
      expect(events.rowCount).toBe(3); // SOLICITUD_EVALUADA, MODELO_EVALUADO y ASIGNACION_CREADA (Fase C)
      await db.query("SELECT 1/0");
    },pool)).rejects.toMatchObject({code:"22012"});
    const {rows:[r]}=await pool.query(`SELECT
      (SELECT count(*) FROM escudo.operaciones WHERE id=$1) AS operaciones,
      (SELECT count(*) FROM escudo.solicitudes WHERE clave_idempotencia=$2) AS solicitudes,
      (SELECT count(*) FROM escudo.asignaciones WHERE emergencia_id=$3) AS asignaciones,
      (SELECT count(*) FROM escudo.asignacion_aportes WHERE emergencia_id=$3) AS fuentes,
      (SELECT count(*) FROM escudo.movimientos_presupuestales WHERE emergencia_id=$3 AND tipo='ASIGNACION_CREADA') AS movimientos,
      (SELECT count(*) FROM escudo.auditoria WHERE correlation_id=$1) AS auditoria,
      (SELECT count(*) FROM escudo.outbox WHERE payload->>'correlation_id'=$1::text) AS eventos,
      (SELECT saldo FROM escudo.v_presupuesto_rubros WHERE emergencia_id=$3 AND codigo='AGUA') AS saldo`,
    [correlation,first.clave_idempotencia,e]);
    expect(r).toEqual({operaciones:"0",solicitudes:"0",asignaciones:"1",fuentes:"1",
      movimientos:"1",auditoria:"0",eventos:"0",saldo:"20000000.00"});
  });
});
