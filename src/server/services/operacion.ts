import { createHash } from "node:crypto";
import { authorize, emergency, requireRule, type Context, type Role } from "./base";
import { developmentBranch } from "../db/target";

type Command = { emergencia_id?: string; clave_idempotencia: string };
export async function write<T>(ctx: Context, input: Command, kind: string, work: () => Promise<T>,
  roles: Role[] = ["COORDINADOR"]) : Promise<T> {
  authorize(ctx, ...roles);
  const { db, user, correlation } = ctx;
  const id = input.emergencia_id ?? null;
  const event = id ? await emergency(ctx, id, true) : null;
  const target = await db.query(`SELECT
    ((current_database()='escudo' AND current_setting('neon.branch_id',true)=$1)
    OR (current_database() IN ('escudo_dev','escudo_test') AND current_setting('neon.branch_id',true) IS NULL
      AND inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet))) AS permitido,
    to_regclass('escudo.operaciones') IS NOT NULL AS migrado`, [developmentBranch]);
  requireRule(target.rows[0].permitido && process.env.DEMO_MODE === "true",
    "DESTINO_NO_AUTORIZADO", "Solo se admite el entorno de demostración.", 403);
  requireRule(target.rows[0].migrado, "MIGRACION_PENDIENTE", "Fase B pendiente de habilitación.", 503);
  // Los objetos provienen de esquemas Zod estrictos, con orden y decimales normalizados.
  const digest = createHash("sha256").update(JSON.stringify([user.id,kind,input])).digest("hex");
  const result = await db.query(`INSERT INTO escudo.operaciones
    (id,emergencia_id,usuario_id,clave,tipo,huella) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (emergencia_id,clave) DO NOTHING RETURNING id`,
  [correlation,id,user.id,input.clave_idempotencia,kind,digest]);
  if (!result.rowCount) {
    const { rows: [previous] } = await db.query(`SELECT huella,respuesta FROM escudo.operaciones
      WHERE emergencia_id IS NOT DISTINCT FROM $1::uuid AND clave=$2`,[id,input.clave_idempotencia]);
    requireRule(previous?.huella === digest && previous.respuesta, "CLAVE_REUTILIZADA",
      "La clave ya identifica otra operación.");
    return previous.respuesta as T;
  }
  if (event && kind !== "RESERVA" && kind !== "EVALUACION") requireRule(event.estado === "ACTIVA",
    "EMERGENCIA_INACTIVA", "La emergencia está cerrada.");
  const response = await work();
  await db.query("UPDATE escudo.operaciones SET respuesta=$1 WHERE id=$2", [response,correlation]);
  return response;
}
