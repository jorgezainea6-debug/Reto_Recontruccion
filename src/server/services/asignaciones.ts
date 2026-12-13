import { randomUUID } from "node:crypto";
import { z } from "zod";
import { D, authorize, command, emergency, key, money, positiveAmount, reason, requireRule, uuid, type Context, type Page } from "./base";
import { problems, reconcile } from "./financiacion";
import { snapshot } from "./presupuesto";
import { purchase, assess } from "./evaluacion";
import { record, movement } from "./auditoria";
import { write } from "./operacion";
import { controls, enginePolicy, findings, modelVersion, prepareModels, requestPrint, supplierQuota, territorial } from "./motor";
import type { Models } from "../integrations/ml";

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

// Hallazgos estadísticos y territoriales; solo aplican si las reglas presupuestales no bloquean.
async function integrate(ctx:Context,p:z.infer<typeof purchase>,models:Models|undefined) {
  const assessed = await assess(ctx,p);
  const { result } = assessed;
  const evidence = models ?? await prepareModels(ctx.db,p);
  const area = await territorial(ctx,p);
  const quota = result.resultado_presupuestal === "CUMPLE" ? await supplierQuota(ctx.db,p) : { historial_en_cupo:false };
  const found = result.estado === "BLOQUEADA" ? [] : findings(evidence,area,p,quota);
  const review = found.filter(f=>f.requiere_revision);
  const estado = result.estado === "BLOQUEADA" ? "BLOQUEADA" : review.length ? "REVISION" : result.estado;
  const integrated = { ...result, estado, resultado_inicial:result.resultado_presupuestal,
    controles_estadisticos:controls(evidence), riesgo_integral:review.length ? "REVISION" : found.length ? "AVISO" : "BAJO",
    hallazgos:found.map(f=>({tipo:f.tipo,severidad:f.severidad,requiere_revision:f.requiere_revision})),
    modelos:{precio:evidence.precio,proveedor:evidence.proveedor}, territorial:area,
    huella_datos:requestPrint(p), version_politica:enginePolicy, version_modelo:modelVersion(evidence) };
  return { ...assessed, result:integrated, parts:estado === "ELEGIBLE" ? assessed.parts : [], found, models:evidence };
}

export async function evaluate(ctx:Context,p:z.infer<typeof purchase>,models?:Models) {
  authorize(ctx,"COORDINADOR","ACTOR");
  return write(ctx,{ ...p,clave_idempotencia:ctx.correlation },"EVALUACION",async()=>{
    const { result } = await integrate(ctx,p,models);
    const event = { ...p,...result };
    await record(ctx,p.emergencia_id,"SOLICITUD_EVALUADA","operaciones",ctx.correlation,null,event,
      "Evaluación preventiva sin reserva",event);
    return result;
  },["COORDINADOR","ACTOR"]);
}

type Allocatable = Pick<RequestData,"emergencia_id"|"actor_id"|"proveedor_id"|"rubro_id"|"producto_id"|
  "municipio_id"|"necesidad_id"|"cantidad"|"precio_unitario"|"justificacion">;
// Crea la asignación con su respaldo de aportes. Se usa al reservar y al aprobar una revisión.
export async function allocate<E extends object>(ctx:Context,p:Allocatable,requestId:string,result:{monto_total:string},
  parts:{aporte_id:string;monto:string}[],event:E) {
  const {db,user} = ctx;
  const id = p.emergencia_id;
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

async function decide(ctx:Context,p:RequestData,models?:Models) {
  const {db,user} = ctx;
  const id = p.emergencia_id;
  const {result,representable,parts,found,models:evidence} = await integrate(ctx,p,models);
  const requestId = representable ? randomUUID() : null;
  const entity = requestId ? "solicitudes" : "intentos_bloqueados";
  const entityId = requestId ?? ctx.correlation;
  const event = {
    solicitud_id:requestId,actor_id:p.actor_id,proveedor_id:p.proveedor_id,rubro_id:p.rubro_id,
    producto_id:p.producto_id,municipio_id:p.municipio_id,necesidad_id:p.necesidad_id,
    cantidad:p.cantidad,precio_unitario:p.precio_unitario,moneda:"COP",...result,
    resultado_final:result.estado,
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
  if (result.estado !== "BLOQUEADA") await record(ctx,id,"MODELO_EVALUADO",entity,entityId,null,
    { modelos:result.modelos,hallazgos:result.hallazgos,territorial:result.territorial },p.justificacion,
    { solicitud_id:requestId,actor_id:p.actor_id,proveedor_id:p.proveedor_id,producto_id:p.producto_id,
      rubro_id:p.rubro_id,municipio_id:p.municipio_id,necesidad_id:p.necesidad_id,cantidad:p.cantidad,
      monto:result.monto_total,resultado_inicial:result.resultado_inicial,resultado_final:result.estado,
      motivo:result.hallazgos.map(h=>h.tipo).join(",") || null,version_modelo:result.version_modelo,
      version_politica:enginePolicy,origen_precio:evidence.precio.origen,origen_proveedor:evidence.proveedor.origen });

  if (!requestId || result.estado !== "ELEGIBLE") {
    const blocked = result.estado === "BLOQUEADA";
    const base = { ...event,operacion_id:ctx.correlation,es_demo:true,huella_datos:result.huella_datos };
    // Cada hallazgo genera su alerta; sin hallazgos se mantiene la retención por falta de autorización demo.
    const alerts = blocked ? [{tipo:"PRESUPUESTO",severidad:"ALTA",descripcion:"Solicitud bloqueada",requiere_revision:false}] :
      found.length ? found.map(f=>({tipo:f.tipo,severidad:f.severidad,descripcion:"Hallazgo del motor integrado",
        requiere_revision:f.requiere_revision,detalle:f.detalle})) :
      [{tipo:"CONTROLES_PENDIENTES",severidad:"MEDIA",descripcion:"Requiere controles estadísticos",requiere_revision:true}];
    for (const a of alerts) await db.query(`INSERT INTO escudo.alertas
      (emergencia_id,solicitud_id,tipo,severidad,estado,descripcion,evidencia,version_modelo,version_politica)
      VALUES ($1,$2,$3,$4,'ABIERTA',$5,$6,$7,$8)`,[id,requestId,a.tipo,a.severidad,a.descripcion,
      { ...base,requiere_revision:a.requiere_revision,detalle:"detalle" in a ? a.detalle : null },
      result.version_modelo,enginePolicy]);
    const review = !blocked && found.some(f=>f.requiere_revision);
    await record(ctx,id,blocked ? "SOLICITUD_BLOQUEADA" : review ? "SOLICITUD_EN_REVISION" : "SOLICITUD_RETENIDA",
      entity,entityId,null,event,p.justificacion,event);
    return { ...result,reserva_rechazada:true,solicitud_id:requestId,operacion_id:ctx.correlation };
  }
  return allocate(ctx,p,requestId,result,parts,event);
}

export async function reserve(ctx:Context,p:RequestData,models?:Models) {
  return write(ctx,p,"RESERVA",()=>decide(ctx,p,models),["ACTOR","COORDINADOR"]);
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
