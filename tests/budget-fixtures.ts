import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { demoId as id, emergencyId } from "../database/demo-ids";
import { currentUser, type Context } from "../src/server/services/base";
import { createPool } from "../src/server/db/postgres";
import { assertDevelopment, developmentTarget } from "../scripts/db";
import { reservation } from "../src/server/services/asignaciones";
import { snapshot } from "../src/server/services/presupuesto";
import { newContribution, register, changeState } from "../src/server/services/aportes";

export const url = process.env.TEST_DATABASE_URL;
export function testPool() {
  if (!url || developmentTarget(url)!=="local" || new URL(url).pathname!=="/escudo_test")
    throw Error("La batería de integración solo admite escudo_test local.");
  return createPool(url,6);
}

export const cmd = (emergencia_id=emergencyId) => ({
  emergencia_id,clave_idempotencia:randomUUID(),justificacion:"Prueba aislada de presupuesto",
});
export const order = (overrides:Record<string,unknown>={}) => reservation.parse({
  ...cmd(),actor_id:id("actor"),proveedor_id:id("proveedor"),rubro_id:id("rubro"),
  producto_id:id("producto"),municipio_id:"D0001",cantidad:"10000",precio_unitario:"1500",
  autorizar_demo:true,...overrides,
});

export async function context(db:PoolClient,index=5):Promise<Context> {
  await assertDevelopment(db,"local");
  const user=await currentUser(db,id("usuario",index));
  return {db,user,correlation:randomUUID()};
}
export function next(ctx:Context) {
  return {...ctx,correlation:randomUUID()};
}
export async function enable(ctx:Context,actor_id:string,monto:string,
  emergencia_id=emergencyId,policy:Record<string,string>={}) {
  const payload=newContribution.parse({...cmd(emergencia_id),actor_id,monto,fuente:"DEMO",
    referencia_soporte:"SOPORTE-DEMO",fecha:"2026-06-01",restricciones_financiacion:policy});
  const a=await register(next(ctx),payload);
  await changeState("VERIFICADO")(next(ctx),{...cmd(emergencia_id),aporte_id:a.id});
  return changeState("HABILITADO")(next(ctx),{...cmd(emergencia_id),aporte_id:a.id});
}
export async function allocationPlan(ctx:Context,changes:Record<string,string>,emergencia_id=emergencyId) {
  const { rubros }=await snapshot(ctx.db,emergencia_id);
  return {emergencia_id, porcentajes:rubros.map(r=>({
    rubro_id:r.rubro_id,porcentaje_maximo:changes[r.codigo] ?? r.porcentaje_maximo,
  }))};
}
