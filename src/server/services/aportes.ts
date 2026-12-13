import { z } from "zod";
import { D, authorize, command, emergency, label, money, positiveAmount, requireRule, uuid, type Context, type Page } from "./base";
import { write } from "./operacion";
import { record, movement } from "./auditoria";
import { problems, reconcile, restrictions, validateDestination, worsens } from "./financiacion";
import { snapshot } from "./presupuesto";

export const newContribution = command.extend({
  actor_id:uuid, monto:positiveAmount, moneda:z.literal("COP").default("COP"), fuente:label,
  referencia_soporte:label, restricciones_financiacion:restrictions.default({}), fecha:z.iso.date(),
});
export const transition = command.extend({ aporte_id:uuid });
export const withdrawal = transition.extend({
  tipo:z.enum(["VOLUNTARIO","INEVITABLE"]), monto:positiveAmount, soporte_retiro:label,
});
type Change = z.infer<typeof newContribution> | z.infer<typeof transition>;
type Contribution = { id:string; actor_id:string; estado:string; monto:string; monto_retirado:string;
  referencia_soporte:string; verificado_por:string|null; restricciones_financiacion:unknown };

export async function listContributions(ctx: Context,
  { emergencia_id:id, limite, desplazamiento }: { emergencia_id:string } & Page) {
  authorize(ctx,"ACTOR","COORDINADOR","AUDITOR");
  await emergency(ctx,id);
  return (await ctx.db.query(`SELECT a.*,f.neto,f.comprometido FROM escudo.aportes a
    JOIN escudo.v_financiacion f ON f.id=a.id JOIN escudo.actores t ON t.id=a.actor_id
    WHERE a.emergencia_id=$1 AND t.es_demo AND ($2::uuid IS NULL OR a.actor_id=$2)
    ORDER BY a.fecha,a.id LIMIT $3 OFFSET $4`,
  [id,ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null,limite,desplazamiento])).rows;
}

async function trace(ctx:Context,input:Change,action:string,before:Contribution|null,after:Contribution,
  amount=after.monto, extra={}) {
  const id = input.emergencia_id;
  const value = { ...after, ...extra };
  await movement(ctx,id,action,amount,input.justificacion,before,value,{ actor_id:after.actor_id,aporte_id:after.id });
  await record(ctx,id,action,"aportes",after.id,before,value,input.justificacion,
    { actor_id:after.actor_id,monto:amount,moneda:"COP",estado:after.estado,monto_retirado:after.monto_retirado });
}

async function find(ctx:Context,input:z.infer<typeof transition>) {
  const { rows:[a] } = await ctx.db.query<Contribution>(`SELECT a.* FROM escudo.aportes a
    JOIN escudo.actores t ON a.actor_id=t.id
    WHERE a.emergencia_id=$1 AND a.id=$2 AND t.estado='ACTIVO' AND t.es_demo FOR UPDATE OF a`,
  [input.emergencia_id,input.aporte_id]);
  requireRule(a,"APORTE_NO_ENCONTRADO","Aporte o actor no disponible.",404);
  return a;
}

export async function register(ctx:Context,input:z.infer<typeof newContribution>) {
  return write(ctx,input,"APORTE_REGISTRADO",async () => {
    await validateDestination(ctx,input.emergencia_id,input.restricciones_financiacion);
    const { rows:[a] } = await ctx.db.query<Contribution>(`INSERT INTO escudo.aportes
      (emergencia_id,actor_id,monto,moneda,estado,fuente,referencia_soporte,restricciones_financiacion,fecha,registrado_por)
      SELECT $1,t.id,$3,'COP','PROMETIDO',$4,$5,$6,$7,$8 FROM escudo.actores t
      WHERE t.id=$2 AND t.es_demo AND t.estado='ACTIVO' RETURNING *`,
    [input.emergencia_id,input.actor_id,input.monto,input.fuente,input.referencia_soporte,
      input.restricciones_financiacion,input.fecha,ctx.user.id]);
    requireRule(a,"ACTOR_NO_AUTORIZADO","Actor no disponible.",403);
    await trace(ctx,input,"APORTE_REGISTRADO",null,a);
    return a;
  });
}

async function updateCaps(ctx:Context,input:Change,prior:Awaited<ReturnType<typeof snapshot>>,voluntary:boolean) {
  const id = input.emergencia_id;
  const next = await snapshot(ctx.db,id);
  const issues = await problems(ctx,next);
  await record(ctx,id,"TOPES_MODIFICADOS","emergencias",id,prior,next,input.justificacion,
    { presupuesto:next.presupuesto, voluntario:voluntary });
  await reconcile(ctx,id,issues,input.justificacion);
  return next.presupuesto;
}

export function changeState(state:"VERIFICADO"|"HABILITADO"|"RECHAZADO") {
  return async (ctx:Context,input:z.infer<typeof transition>) => write(ctx,input,"APORTE_"+state,async () => {
    const id = input.emergencia_id;
    const previous = await find(ctx,input);
    const allowed = state === "RECHAZADO" ? ["PROMETIDO","VERIFICADO"] :
      [state === "HABILITADO" ? "VERIFICADO" : "PROMETIDO"];
    requireRule(allowed.includes(previous.estado),"TRANSICION_INVALIDA","El estado previo no admite esta transición.");
    if (state !== "RECHAZADO") {
      requireRule(previous.referencia_soporte.trim() && (state !== "HABILITADO" || previous.verificado_por),
        "SOPORTE_REQUERIDO","Falta soporte o verificación.");
      const policy = restrictions.safeParse(previous.restricciones_financiacion);
      requireRule(policy.success,"RESTRICCION_FINANCIACION","Restricción no admitida.");
      await validateDestination(ctx,id,policy.data);
    }
    const prior = state === "HABILITADO" ? await snapshot(ctx.db,id) : null;
    const { rows:[a] } = await ctx.db.query<Contribution>(`UPDATE escudo.aportes SET estado=$2,
      verificado_por=CASE WHEN $2='VERIFICADO' THEN $3 ELSE verificado_por END,
      habilitado_por=CASE WHEN $2='HABILITADO' THEN $3 ELSE habilitado_por END
      WHERE id=$1 RETURNING *`, [previous.id,state,ctx.user.id]);
    await trace(ctx,input,"APORTE_"+state,previous,a);
    if (prior) await updateCaps(ctx,input,prior,true);
    return a;
  });
}

export async function withdraw(ctx:Context,input:z.infer<typeof withdrawal>) {
  return write(ctx,input,"APORTE_RETIRADO",async () => {
    const id = input.emergencia_id;
    const previous = await find(ctx,input);
    const total = new D(previous.monto_retirado).plus(input.monto);
    requireRule(previous.estado === "HABILITADO" && total.lte(previous.monto),
      "RETIRO_INVALIDO","El retiro excede el monto habilitado o el aporte está cerrado.");
    const prior = await snapshot(ctx.db,id);
    const voluntary = input.tipo === "VOLUNTARIO";
    const before = voluntary ? await problems(ctx,prior) : [];
    const { rows:[a] } = await ctx.db.query<Contribution>(`UPDATE escudo.aportes
      SET monto_retirado=$2,estado=CASE WHEN monto=$2 THEN 'RETIRADO' ELSE 'HABILITADO' END
      WHERE id=$1 RETURNING *`, [previous.id,money(total)]);
    if (voluntary) {
      const issues = await problems(ctx,await snapshot(ctx.db,id));
      requireRule(!worsens(before,issues),"RETIRO_COMPROMETE_OBLIGACIONES",
        "El retiro deja obligaciones o pisos sin cobertura.",409,issues);
    }
    await trace(ctx,input,"APORTE_RETIRADO",previous,a,input.monto,
      { tipo_retiro:input.tipo,soporte_retiro:input.soporte_retiro });
    const presupuesto = await updateCaps(ctx,input,prior,voluntary);
    return { aporte:a,presupuesto };
  });
}

// C8. Un aporte RECHAZADO o RETIRADO vuelve a PROMETIDO con un soporte nuevo. Debe verificarse y
// habilitarse otra vez, así que no aumenta fondos por sí solo. El historial (auditoría y movimientos) se conserva.
export const reactivation = transition.extend({ referencia_soporte:label });
export async function reactivate(ctx:Context,input:z.infer<typeof reactivation>) {
  return write(ctx,input,"APORTE_REACTIVADO",async () => {
    const previous = await find(ctx,input);
    requireRule(["RECHAZADO","RETIRADO"].includes(previous.estado),"TRANSICION_INVALIDA",
      "Solo se reactivan aportes rechazados o retirados.");
    requireRule(input.referencia_soporte.trim() !== previous.referencia_soporte.trim(),"SOPORTE_REQUERIDO",
      "La reactivación requiere un soporte nuevo.");
    const { rows:[a] } = await ctx.db.query<Contribution>(`UPDATE escudo.aportes SET estado='PROMETIDO',
      monto_retirado=0,referencia_soporte=$2,verificado_por=NULL,habilitado_por=NULL,reactivado_por=$3,
      reactivaciones=reactivaciones+1 WHERE id=$1 RETURNING *`,[previous.id,input.referencia_soporte,ctx.user.id]);
    await trace(ctx,input,"APORTE_REACTIVADO",previous,a,a.monto,
      { estado_anterior:previous.estado,monto_retirado_anterior:previous.monto_retirado });
    return a;
  });
}
