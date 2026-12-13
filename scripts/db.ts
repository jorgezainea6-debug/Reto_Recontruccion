import { config } from "dotenv";
import { z } from "zod";
import type { PoolClient } from "pg";
import { createPool, withTransaction } from "../src/server/db/postgres";
import { developmentBranch } from "../src/server/db/target";

config({ path: ".env.local", override: false, quiet: true });

export class SetupError extends Error {}

// Única rama de desarrollo indicada por el equipo para young-firefly-66224335.
export { developmentBranch };

export function matchingPool(direct: string, application: string) {
  const target = new URL(direct);
  const app = new URL(application);
  const host = target.hostname.endsWith(".neon.tech")
    ? target.hostname.replace(".", "-pooler.")
    : target.hostname;
  return app.hostname === host && app.pathname === target.pathname &&
    (app.port || "5432") === (target.port || "5432");
}

export function developmentTarget(connection: string) {
  const parsed = z.url().safeParse(connection);
  if (!parsed.success) throw new SetupError("Falta una URL directa de desarrollo válida.");
  const url = new URL(parsed.data);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      ["/escudo_test", "/escudo_dev"].includes(url.pathname)) return "local";
  if (/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) &&
      !url.hostname.includes("-pooler.") && url.pathname === "/escudo") return "neon";
  throw new SetupError("Destino no autorizado. Revisa la base de desarrollo y la conexión directa.");
}

export async function assertDevelopment(client: PoolClient, target: "local" | "neon") {
  const { rows: [db] } = await client.query(`
    SELECT current_database() AS name, current_setting('neon.branch_id', true) AS branch,
           current_setting('server_version_num')::int AS version,
           inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet) AS local`);
  const authorized = target === "local"
    ? db.local && !db.branch && ["escudo_dev", "escudo_test"].includes(db.name)
    : db.name === "escudo" && db.branch === developmentBranch;
  if (!authorized || db.version < 160000) {
    throw new SetupError("Se requiere PostgreSQL 16+ y una base de desarrollo autorizada.");
  }
}

export async function runWrite(operation: (client: PoolClient) => Promise<void>) {
  const connection = process.env.DATABASE_URL_UNPOOLED ?? "";
  const target = developmentTarget(connection);
  if (process.env.DATABASE_URL && !matchingPool(connection, process.env.DATABASE_URL)) {
    throw new SetupError("Las URLs deben apuntar al mismo destino y usar el pooling correspondiente.");
  }
  const direct = createPool(connection, 1);
  try {
    await withTransaction(async client => {
      await assertDevelopment(client, target);
      await client.query("SET LOCAL lock_timeout = '10s'");
      await client.query("SELECT pg_advisory_xact_lock(2026, 601)");
      await client.query("SET LOCAL search_path = escudo, pg_temp");
      await operation(client);
    }, direct);
  } finally {
    await direct.end();
  }
}

export function run(task: () => Promise<void>) {
  task().catch((error: unknown) => {
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    const hint = /^[A-Z0-9]{5}$/.test(code) ? ` (SQLSTATE ${code})` : "";
    console.error(error instanceof SetupError ? error.message : `Falló la operación de base de datos${hint}.`);
    process.exitCode = 1;
  });
}
