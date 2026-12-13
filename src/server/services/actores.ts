import { z } from "zod";
import { key, label, reason, type Context, type Page } from "./base";
import { write } from "./operacion";
import { record } from "./auditoria";

export const newActor = z.strictObject({
  nit: label, nombre: label, tipo: z.enum(["PUBLICO","PRIVADO","ONG","COOPERACION"]),
  departamento: label, municipio: label, clave_idempotencia: key, justificacion: reason,
});

export async function createActor(ctx: Context, input: z.infer<typeof newActor>) {
  return write(ctx,input,"ACTOR",async () => {
    const { rows: [actor] } = await ctx.db.query(`INSERT INTO escudo.actores
      (nit,nombre,tipo,departamento,municipio,estado,es_demo)
      VALUES ($1,$2,$3,$4,$5,'ACTIVO',true) RETURNING *`,
    [input.nit,input.nombre,input.tipo,input.departamento,input.municipio]);
    await record(ctx,null,"ACTOR_REGISTRADO","actores",actor.id,null,actor,input.justificacion);
    return actor;
  });
}

export async function listActors(ctx: Context, { limite, desplazamiento }: Page) {
  return (await ctx.db.query(`SELECT id,nombre,tipo,departamento,municipio,estado FROM escudo.actores
    WHERE es_demo AND ($1::uuid IS NULL OR id=$1) ORDER BY nombre,id LIMIT $2 OFFSET $3`,
  [ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null, limite, desplazamiento])).rows;
}
