import type { Context } from "./base";

export async function publish(ctx: Context, event: string, entity: string, id: string,
  emergency: string | null, fields: object) {
  const payload = { ...fields, version: 1, fecha: new Date().toISOString(), emergencia_id: emergency, correlation_id: ctx.correlation,
    usuario_id: ctx.user.id, es_demo: true };
  await ctx.db.query(`INSERT INTO escudo.outbox (tipo_evento,entidad,entidad_id,payload)
    VALUES ($1,$2,$3,$4)`, [event,entity,id,payload]);
}
