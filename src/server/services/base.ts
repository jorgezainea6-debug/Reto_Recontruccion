import "server-only";
import Decimal from "decimal.js";
import type { PoolClient } from "pg";
import { z } from "zod";

export const D = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });
export const money = (v: Decimal.Value) => new D(v).toFixed(2);
export const positive = (v: Decimal.Value) => D.max(0, v);
export const cap = (total: Decimal.Value, percent: string) =>
  new D(total).times(percent).div(100).toDecimalPlaces(2, D.ROUND_DOWN);

export const uuid = z.uuid().transform(v => v.toLowerCase());
export const label = z.string().trim().min(1).max(250);
export const reason = z.string().trim().min(3).max(1500);
export const amount = z.string().regex(/^(0|[1-9]\d{0,17})(\.\d{1,2})?$/).transform(money);
export const positiveAmount = amount.refine(v => new D(v).gt(0));
export const percent = z.string().regex(/^(0|[1-9]\d{0,2})(\.\d{1,4})?$/)
  .transform(v => new D(v).toFixed(4)).refine(v => new D(v).lte(100));
export const scope = z.strictObject({ emergencia_id: uuid });
// Paginación de listados: llegan como texto en la query string. No intervienen en cálculos monetarios.
const pageFields = {
  limite: z.coerce.number().int().min(1).max(500).default(100),
  desplazamiento: z.coerce.number().int().min(0).max(1_000_000).default(0),
};
export const page = z.strictObject(pageFields);
export const scopedPage = scope.extend(pageFields);
export type Page = z.infer<typeof page>;
export const key = z.string().trim().regex(/^[A-Za-z0-9_.:-]{8,128}$/);
export const command = scope.extend({ clave_idempotencia: key, justificacion: reason });

export class BusinessError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export function requireRule(ok: unknown, code: string, message: string, status = 409, details?: unknown): asserts ok {
  if (!ok) throw new BusinessError(status, code, message, details);
}
export type Role = "COORDINADOR" | "ACTOR" | "REVISOR" | "AUDITOR";
export type User = { id: string; rol: Role; actor_id: string | null };
export type Context = { db: PoolClient; user: User; correlation: string };

export function authorize(ctx: Context, ...roles: Role[]) {
  requireRule(roles.includes(ctx.user.rol), "ACCESO_DENEGADO", "Operación fuera de su alcance.", 403);
}

export async function currentUser(db: PoolClient, id: string): Promise<User> {
  requireRule(process.env.DEMO_MODE === "true", "DEMO_DESACTIVADA", "Acceso demo desactivado.", 403);
  const { rows } = await db.query<User>(`
    SELECT u.id,u.actor_id,u.rol FROM escudo.usuarios u
    LEFT JOIN escudo.actores a ON a.id=u.actor_id
    WHERE u.id=$1 AND u.activo AND u.es_demo AND
      (u.rol <> 'ACTOR' OR (a.es_demo AND a.estado='ACTIVO'))`, [id]);
  requireRule(rows[0], "SESION_INVALIDA", "Sesión no autorizada.", 401);
  return rows[0];
}

export async function emergency(ctx: Context, id: string, lock = false) {
  const { rows } = await ctx.db.query<{ id:string; estado:string; es_demo:boolean }>(
    `SELECT id,estado,es_demo FROM escudo.emergencias WHERE id=$1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  const event = rows[0];
  requireRule(event?.es_demo, "EMERGENCIA_NO_ENCONTRADA", "Emergencia no disponible.", 404);
  if (ctx.user.rol === "ACTOR") {
    const { rowCount } = await ctx.db.query(
      "SELECT 1 FROM escudo.aportes WHERE emergencia_id=$1 AND actor_id=$2 LIMIT 1", [id, ctx.user.actor_id]);
    requireRule(rowCount, "ACTOR_NO_AUTORIZADO", "No participa en la emergencia.", 403);
  }
  return event;
}
