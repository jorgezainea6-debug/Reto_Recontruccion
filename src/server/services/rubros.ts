import { createHash } from "node:crypto";
import { z } from "zod";
import { D, amount, authorize, command, emergency, label, money, percent, requireRule, scope, uuid, type Context } from "./base";
import { projectRubro, snapshot } from "./presupuesto";
import { earmarks, problems, reconcile } from "./financiacion";
import { write } from "./operacion";
import { record, movement } from "./auditoria";

export async function getRubros(ctx: Context, { emergencia_id }: { emergencia_id: string }) {
  await emergency(ctx, emergencia_id);
  return (await snapshot(ctx.db, emergencia_id)).rubros;
}

export const newItem = command.extend({
  codigo:label, nombre:label, porcentaje_maximo:percent, piso_minimo:amount.default("0.00"),
});

export async function createItem(ctx:Context,p:z.infer<typeof newItem>) {
  const id = p.emergencia_id;
  return write(ctx,p,"RUBRO_CREADO",async()=>{
    const prior = await snapshot(ctx.db,id);
    const sum = prior.rubros.reduce((n,r)=>r.activo ? n.plus(r.porcentaje_maximo) : n,new D(p.porcentaje_maximo));
    requireRule(sum.lte(100),"PORCENTAJE_EXCESIVO","La suma de porcentajes supera el 100 %.");
    const { rows:[item] } = await ctx.db.query(`INSERT INTO escudo.rubros
      (emergencia_id,codigo,nombre,porcentaje_maximo,piso_minimo)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`,[id,p.codigo,p.nombre,p.porcentaje_maximo,p.piso_minimo]);
    const next = await snapshot(ctx.db,id);
    const created = next.rubros.find(r=>r.rubro_id===item.id)!;
    requireRule(new D(created.tope).gte(created.piso_minimo),"PISO_MINIMO","Tope inferior al piso.");
    requireRule(new D(next.presupuesto.saldo_operativo_neto).gte(0),"PRESUPUESTO_INSUFICIENTE","Fondos sin cobertura.");
    if (new D(created.tope).gt(0)) await movement(ctx,id,"RUBRO_CREADO",created.tope,p.justificacion,
      null,created,{rubro_id:item.id});
    await record(ctx,id,"TOPES_MODIFICADOS","rubros",item.id,null,created,p.justificacion,created);
    return created;
  });
}

const percentages = z.array(z.strictObject({ rubro_id:uuid, porcentaje_maximo:percent })).min(1).max(250)
  .transform(items=>items.sort((a,b)=>a.rubro_id.localeCompare(b.rubro_id)));
export const proposal = scope.extend({ porcentajes:percentages });
export const confirmation = command.extend({ porcentajes:percentages, version:z.string().regex(/^[0-9a-f]{64}$/) });

async function preview(ctx:Context,p:z.infer<typeof proposal>) {
  const id = p.emergencia_id;
  const { presupuesto,rubros } = await snapshot(ctx.db,id);
  const active = rubros.filter(r=>r.activo);
  const changes = new Map(p.porcentajes.map(v=>[v.rubro_id,v.porcentaje_maximo]));
  requireRule(changes.size === p.porcentajes.length && changes.size === active.length &&
    active.every(r=>changes.has(r.rubro_id)), "CONJUNTO_INVALIDO",
  "Incluye cada rubro activo de la emergencia una sola vez.",422);
  const reserved = await earmarks(ctx,id);
  const violations = new Set<string>();
  if (!reserved) violations.add("RESTRICCION_FINANCIACION");
  const sum = p.porcentajes.reduce((n,r)=>n.plus(r.porcentaje_maximo),new D(0));
  if (sum.gt(100)) violations.add("PORCENTAJE_EXCESIVO");
  // Adenda 1: la redistribución debe sumar exactamente 100 % (incluida la reserva).
  else if (!sum.eq(100)) violations.add("SUMA_DISTINTA_100");
  if (active.filter(r=>r.es_reserva).length !== 1) violations.add("RESERVA_INVALIDA");
  let improves = false, hasDeficit = false;
  const detail = active.map(row=>{
    const proposed = projectRubro(row,presupuesto.presupuesto_total,changes.get(row.rubro_id)!);
    const errors:string[] = [];
    const top = new D(proposed.tope), previous = new D(row.tope);
    const policy = reserved?.get(row.rubro_id) ?? new D(0);
    if (top.lt(row.piso_minimo) && top.lt(previous)) errors.push("PISO_MINIMO");
    if (top.lt(policy) && top.lt(previous)) errors.push("RESTRICCION_FINANCIACION");
    if (new D(proposed.deficit).gt(row.deficit)) errors.push("DEFICIT_AGRAVADO");
    if (new D(row.deficit).gt(0)) hasDeficit = true;
    if (new D(proposed.deficit).lt(row.deficit)) improves = true;
    for (const error of errors) violations.add(error);
    return { rubro_id:row.rubro_id,codigo:row.codigo,porcentaje_anterior:row.porcentaje_maximo,
      porcentaje_propuesto:proposed.porcentaje_maximo,tope_anterior:row.tope,tope_nuevo:proposed.tope,
      asignado_vigente:row.asignado_acumulado,saldo_resultante:proposed.saldo,deficit:proposed.deficit,
      estado_resultante:proposed.estado,restricciones:errors };
  });
  if (hasDeficit && !improves) violations.add("DEFICIT_SIN_MEJORA");
  const contingency = detail.find(item=>active.some(r=>r.es_reserva && r.rubro_id===item.rubro_id));
  if (contingency && new D(contingency.tope_nuevo).gt(contingency.tope_anterior) &&
      new D(contingency.tope_nuevo).gt(presupuesto.saldo_global)) violations.add("RESERVA_SIN_COBERTURA");
  const version = createHash("sha256").update(JSON.stringify([presupuesto,rubros,detail,
    reserved && [...reserved].sort(([a],[b])=>a.localeCompare(b))])).digest("hex");
  return { version,porcentaje_total:sum.toFixed(4),valida:violations.size===0,
    restricciones:[...violations],rubros:detail };
}

export async function simulate(ctx:Context,p:z.infer<typeof proposal>) {
  authorize(ctx,"COORDINADOR");
  const event = await emergency(ctx,p.emergencia_id);
  requireRule(event.estado==="ACTIVA","EMERGENCIA_INACTIVA","Emergencia inactiva.");
  return preview(ctx,p);
}

export async function redistribute(ctx:Context,p:z.infer<typeof confirmation>) {
  const id = p.emergencia_id;
  return write(ctx,p,"REASIGNAR",async()=>{
    const review = await preview(ctx,p);
    requireRule(review.version===p.version,"SIMULACION_DESACTUALIZADA","Vuelve a simular la distribución.");
    requireRule(review.valida,"REASIGNACION_INVALIDA","La propuesta incumple restricciones.",409,review);
    const old = await snapshot(ctx.db,id);
    const changes = review.rubros.filter(r=>r.porcentaje_anterior!==r.porcentaje_propuesto);
    requireRule(changes.length,"SIN_CAMBIOS","No hay porcentajes nuevos.");
    for (const r of changes) {
      await ctx.db.query(`UPDATE escudo.rubros SET porcentaje_maximo=$3
        WHERE emergencia_id=$1 AND id=$2`, [id,r.rubro_id,r.porcentaje_propuesto]);
      const diff = new D(r.tope_nuevo).minus(r.tope_anterior);
      if (!diff.isZero()) await movement(ctx,id,"TOPES_MODIFICADOS",money(diff.abs()),p.justificacion,
        {porcentaje:r.porcentaje_anterior,tope:r.tope_anterior},
        {porcentaje:r.porcentaje_propuesto,tope:r.tope_nuevo},{rubro_id:r.rubro_id});
    }
    const next = await snapshot(ctx.db,id);
    await record(ctx,id,"TOPES_MODIFICADOS","emergencias",id,old,next,p.justificacion,{cambios:changes});
    await reconcile(ctx,id,await problems(ctx,next),p.justificacion);
    return next;
  });
}
