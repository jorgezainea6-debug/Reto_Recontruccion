import { randomUUID } from "node:crypto";
import { z } from "zod";
import { D, authorize, command, emergency, key, money, positiveAmount, reason, requireRule, uuid, type Context, type Page } from "./base";
import { problems, reconcile } from "./financiacion";
import { snapshot } from "./presupuesto";
import { purchase, assess } from "./evaluacion";
import { record, movement } from "./auditoria";
import { write } from "./operacion";

export const reservation = purchase.extend({ clave_idempotencia:key, justificacion:reason });
type RequestData = z.infer<typeof reservation>;

export async function listAssignments(ctx:Context,
  {emergencia_id:id,limite,desplazamiento}:{emergencia_id:string}&Page) {
  await emergency(ctx,id);
  return (await ctx.db.query(`SELECT a.*,s.actor_id,s.rubro_id,s.producto_id,s.municipio_id,s.codigo
    FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
    WHERE a.emergencia_id=$1 AND s.es_demo AND ($2::uuid IS NULL OR s.actor_id=$2)
    AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM escudo.alertas l WHERE l.solicitud_id=s.id))
    ORDER BY a.created_at DESC,a.id LIMIT $4 OFFSET $5`,[id,ctx.user.rol==="ACTOR" ? ctx.user.actor_id : null,
    ctx.user.rol==="REVISOR",limite,desplazamiento])).rows;
}

export async function evaluate(ctx:Context,p:z.infer<typeof purchase>) {
  authorize(ctx,"COORDINADOR","ACTOR");
  return write(ctx,{ ...p,clave_idempotencia:ctx.correlation },"EVALUACION",async()=>{
    const { result } = await assess(ctx,p);
    const event = { ...p,...result };
    await record(ctx,p.emergencia_id,"SOLICITUD_EVALUADA","operaciones",ctx.correlation,null,event,
      "Evaluación preventiva sin reserva",event);
    return result;
  },["COORDINADOR","ACTOR"]);
}

async function decide(ctx:Context,p:RequestData) {
  const {db,user} = ctx;
  const id = p.emergencia_id;
  const {result,representable,parts} = await assess(ctx,p);
  const requestId = representable ? randomUUID() : null;
  const entity = requestId ? "solicitudes" : "intentos_bloqueados";
  const entityId = requestId ?? ctx.correlation;
  const event = {
    solicitud_id:requestId,actor_id:p.actor_id,proveedor_id:p.proveedor_id,rubro_id:p.rubro_id,
    producto_id:p.producto_id,municipio_id:p.municipio_id,necesidad_id:p.necesidad_id,
    cantidad:p.cantidad,precio_unitario:p.precio_unitario,moneda:"COP",...result,
  };

  if (requestId) {
    await db.query(`INSERT INTO escudo.solicitudes (id,codigo,emergencia_id,actor_id,proveedor_id,
      rubro_id,producto_id,municipio_id,necesidad_id,usuario_id,cantidad,precio_unitario,monto_total,estado,
      justificacion,resultado_evaluacion,clave_idempotencia,es_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,true)`,
    [requestId,"SOL-"+requestId,id,p.actor_id,p.proveedor_id,p.rubro_id,p.producto_id,p.municipio_id,
      p.necesidad_id,user.id,p.cantidad,p.precio_unitario,result.monto_total,result.estado,
      p.justificacion,result,p.clave_idempotencia]);
  } else {
    await db.query(`INSERT INTO escudo.intentos_bloqueados
      (id,emergencia_id,usuario_id,entrada,resultado) VALUES ($1,$2,$3,$4,$5)`,
    [entityId,id,user.id,p,result]);
  }
  await record(ctx,id,"SOLICITUD_EVALUADA",entity,entityId,null,event,p.justificacion,event);

  if (!requestId || result.estado !== "ELEGIBLE") {
    const blocked = result.estado === "BLOQUEADA";
    await db.query(`INSERT INTO escudo.alertas
      (emergencia_id,solicitud_id,tipo,severidad,estado,descripcion,evidencia)
      VALUES ($1,$2,$3,$4,'ABIERTA',$5,$6)`,[id,requestId,blocked ? "PRESUPUESTO" : "CONTROLES_PENDIENTES",
      blocked ? "ALTA" : "MEDIA",blocked ? "Solicitud bloqueada" : "Requiere controles estadísticos",
      { ...event,operacion_id:ctx.correlation,es_demo:true }]);
    await record(ctx,id,blocked ? "SOLICITUD_BLOQUEADA" : "SOLICITUD_RETENIDA",
      entity,entityId,null,event,p.justificacion,event);
    return { ...result,reserva_rechazada:true,solicitud_id:requestId,operacion_id:ctx.correlation };
  }

  const { rows:[assignment] } = await db.query(`INSERT INTO escudo.asignaciones
    (emergencia_id,solicitud_id,proveedor_id,monto_aprobado,estado,usuario_aprobador_id,fecha_aprobacion)
    VALUES ($1,$2,$3,$4,'VIGENTE',$5,(now() AT TIME ZONE 'America/Bogota')::date) RETURNING id`,
  [id,requestId,p.proveedor_id,result.monto_total,user.id]);
  await db.query(`INSERT INTO escudo.asignacion_aportes (emergencia_id,actor_id,asignacion_id,aporte_id,monto)
    SELECT $1,$2,$3,b.aporte_id,b.monto FROM jsonb_to_recordset($4::jsonb) b(aporte_id uuid,monto numeric)`,
  [id,p.actor_id,assignment.id,JSON.stringify(parts)]);
  await db.query("UPDATE escudo.solicitudes SET estado='ASIGNADA' WHERE id=$1",[requestId]);
  const created = { ...event,asignacion_id:assignment.id,estado:"ASIGNADA",respaldos:parts };
  await movement(ctx,id,"ASIGNACION_CREADA",result.monto_total,p.justificacion,null,created,p);
  await record(ctx,id,"ASIGNACION_CREADA","asignaciones",assignment.id,null,created,p.justificacion,created);
  return created;
}

export async function reserve(ctx:Context,p:RequestData) {
  return write(ctx,p,"RESERVA",()=>decide(ctx,p),["ACTOR","COORDINADOR"]);
}

export const cancellation = command.extend({ asignacion_id:uuid, monto:positiveAmount.optional() });

export async function cancel(ctx:Context,p:z.infer<typeof cancellation>) {
  const id = p.emergencia_id;
  return write(ctx,p,"CANCELAR",async()=>{
    const { rows:[before] } = await ctx.db.query(`SELECT a.*,s.actor_id,s.rubro_id FROM escudo.asignaciones a
      JOIN escudo.solicitudes s ON s.id=a.solicitud_id JOIN escudo.actores t ON t.id=s.actor_id
      JOIN escudo.proveedores v ON v.id=s.proveedor_id
      WHERE a.emergencia_id=$1 AND a.id=$2 AND s.es_demo AND t.es_demo AND v.es_demo FOR UPDATE OF a,s`,
    [id,p.asignacion_id]);
    requireRule(before,"ASIGNACION_NO_ENCONTRADA","Asignación no disponible.",404);
    const net = new D(before.monto_aprobado).minus(before.monto_cancelado);
    const release = new D(p.monto ?? net);
    requireRule(["VIGENTE","PARCIALMENTE_CANCELADA"].includes(before.estado) && net.gte(release)
      && release.gt(0),"CANCELACION_INVALIDA","El monto ya fue liberado o la asignación no está vigente.");
    const documents = await ctx.db.query(`SELECT 1 FROM escudo.facturas f WHERE f.asignacion_id=$1 AND
      (f.estado IN ('PENDIENTE','VALIDADA') OR
       EXISTS(SELECT 1 FROM escudo.recibidos r WHERE r.factura_id=f.id AND r.estado<>'RECHAZADO') OR
       EXISTS(SELECT 1 FROM escudo.pagos g WHERE g.factura_id=f.id AND g.estado<>'RECHAZADO')) LIMIT 1`,[before.id]);
    requireRule(!documents.rowCount,"OBLIGACION_DOCUMENTAL","Hay facturas, recibidos o pagos que requieren ajuste previo.");
    const { rows:links } = await ctx.db.query(`SELECT aporte_id,monto-liberado AS neto
      FROM escudo.asignacion_aportes WHERE asignacion_id=$1 AND actor_id=$2 ORDER BY aporte_id FOR UPDATE`,
    [before.id,before.actor_id]);
    requireRule(links.reduce((n,r)=>n.plus(r.neto),new D(0)).eq(net),"RESPALDO_INCONSISTENTE",
      "Se requiere conciliar los aportes de origen.");
    let remaining = release;
    const released = [];
    for (const link of links) {
      if (remaining.eq(0)) break;
      const part = D.min(remaining,link.neto);
      if (!part.gt(0)) continue;
      await ctx.db.query(`UPDATE escudo.asignacion_aportes SET liberado=liberado+$3
        WHERE asignacion_id=$1 AND aporte_id=$2`,[before.id,link.aporte_id,money(part)]);
      released.push({aporte_id:link.aporte_id,monto:money(part)});
      remaining = remaining.minus(part);
    }
    const full = release.eq(net);
    const { rows:[after] } = await ctx.db.query(`UPDATE escudo.asignaciones
      SET monto_cancelado=monto_cancelado+$2,estado=$3 WHERE id=$1 RETURNING *`,
    [before.id,money(release),full ? "CANCELADA" : "PARCIALMENTE_CANCELADA"]);
    if (full) await ctx.db.query("UPDATE escudo.solicitudes SET estado='CANCELADA' WHERE id=$1",[before.solicitud_id]);
    const detail = { ...after,liberaciones:released };
    await movement(ctx,id,"ASIGNACION_CANCELADA",money(release),p.justificacion,before,detail,before);
    await record(ctx,id,"ASIGNACION_CANCELADA","asignaciones",before.id,before,detail,p.justificacion,
      { asignacion_id:before.id,solicitud_id:before.solicitud_id,monto:money(release),estado:after.estado,
        rubro_id:before.rubro_id,actor_id:before.actor_id,proveedor_id:before.proveedor_id,moneda:"COP" });
    const next = await snapshot(ctx.db,id);
    await reconcile(ctx,id,await problems(ctx,next),p.justificacion);
    return {asignacion:after,liberado:money(release),presupuesto:next.presupuesto};
  });
}
