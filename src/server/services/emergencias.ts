import { z } from "zod";
import { key, label, reason, type Context, type Page } from "./base";
import { write } from "./operacion";
import { record } from "./auditoria";

export const newEmergency = z.strictObject({
  codigo: label, nombre: label, tipo: label, descripcion: reason, fecha_inicio: z.iso.date(),
  clave_idempotencia: key, justificacion: reason,
});

export async function createEmergency(ctx: Context, input: z.infer<typeof newEmergency>) {
  return write(ctx,input,"EMERGENCIA",async () => {
    const { rows: [e] } = await ctx.db.query(`INSERT INTO escudo.emergencias
      (codigo,nombre,tipo,descripcion,fecha_inicio,estado,es_demo)
      VALUES ($1,$2,$3,$4,$5,'ACTIVA',true) RETURNING *`,
    [input.codigo,input.nombre,input.tipo,input.descripcion,input.fecha_inicio]);
    const { rows: [reserve] } = await ctx.db.query(`INSERT INTO escudo.rubros
      (emergencia_id,codigo,nombre,porcentaje_maximo,es_reserva)
      VALUES ($1,'RESERVA','Reserva de contingencia',5,true) RETURNING *`, [e.id]);
    await record(ctx,e.id,"EMERGENCIA_REGISTRADA","emergencias",e.id,null,e,input.justificacion);
    await record(ctx,e.id,"TOPES_MODIFICADOS","rubros",reserve.id,null,reserve,input.justificacion,
      { porcentaje_maximo: "5.0000" });
    return { ...e, reserva: reserve };
  });
}

export async function listEmergencies(ctx: Context, { limite, desplazamiento }: Page) {
  return (await ctx.db.query(`SELECT e.* FROM escudo.emergencias e WHERE es_demo AND
    ($1::uuid IS NULL OR EXISTS (SELECT 1 FROM escudo.aportes a WHERE a.emergencia_id=e.id AND a.actor_id=$1))
    ORDER BY fecha_inicio DESC,codigo LIMIT $2 OFFSET $3`,
  [ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null, limite, desplazamiento])).rows;
}
