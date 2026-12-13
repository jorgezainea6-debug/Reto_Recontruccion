import { authorize, emergency, type Context } from "./base";
import { publish } from "./outbox";
import { z } from "zod";
import { scopedPage } from "./base";

export async function record(ctx: Context, emergencyId: string | null, action: string, entity: string,
  id: string, before: unknown, after: object, reason: string, payload: object = {}) {
  await ctx.db.query(`INSERT INTO escudo.auditoria
    (emergencia_id,usuario_id,accion,entidad,entidad_id,valor_anterior,valor_nuevo,justificacion,correlation_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [emergencyId,ctx.user.id,action,entity,id,before,after,reason,ctx.correlation]);
  await publish(ctx,action,entity,id,emergencyId,payload);
}

export async function movement(ctx: Context, emergencyId: string, action: string, amount: string, reason: string,
  before: unknown, after: object, ref: {actor_id?: string; aporte_id?: string; rubro_id?: string}) {
  await ctx.db.query(`INSERT INTO escudo.movimientos_presupuestales
    (emergencia_id,actor_id,aporte_id,rubro_id,usuario_id,tipo,monto,valor_anterior,valor_nuevo,justificacion)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [emergencyId,ref.actor_id,ref.aporte_id,ref.rubro_id,ctx.user.id,action,amount,before,after,reason]);
}

export const historyQuery = scopedPage.extend({ tipo: z.enum(["auditoria","movimientos","observadas"]).default("auditoria") });
export async function history(ctx: Context, input: z.infer<typeof historyQuery>) {
  const window = [input.limite, input.desplazamiento];
  if (input.tipo === "observadas") {
    authorize(ctx,"COORDINADOR","AUDITOR","REVISOR");
    await emergency(ctx,input.emergencia_id);
    return (await ctx.db.query(`SELECT l.id,l.created_at,l.solicitud_id,l.tipo,l.severidad,l.estado,
      s.codigo,s.estado AS estado_solicitud,l.evidencia->'motivos' AS motivos,
      l.evidencia->>'operacion_id' AS operacion_id, l.evidencia->>'deficit' AS deficit
      FROM escudo.alertas l LEFT JOIN escudo.solicitudes s ON s.id=l.solicitud_id
      WHERE l.emergencia_id=$1 AND (s.es_demo OR (l.solicitud_id IS NULL AND l.evidencia->>'es_demo'='true'))
      ORDER BY l.created_at DESC,l.id LIMIT $2 OFFSET $3`,[input.emergencia_id,...window])).rows;
  }
  authorize(ctx,"COORDINADOR","AUDITOR");
  await emergency(ctx,input.emergencia_id);
  const sql = input.tipo === "movimientos" ?
    "SELECT * FROM escudo.movimientos_presupuestales WHERE emergencia_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3" :
    "SELECT * FROM escudo.auditoria WHERE emergencia_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3";
  return (await ctx.db.query(sql,[input.emergencia_id,...window])).rows;
}
