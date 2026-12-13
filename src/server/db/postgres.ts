import "server-only";
import { Pool, types, type PoolClient, type QueryResultRow } from "pg";

// DATE (OID 1082) se conserva como 'YYYY-MM-DD'. Convertirlo a Date desplaza el día según la zona del servidor.
const dateOid = 1082;
const parsers = {
  getTypeParser: ((oid: number, format?: "text" | "binary") =>
    oid === dateOid && format !== "binary" ? (value: string) => value : types.getTypeParser(oid, format as "text")
  ) as typeof types.getTypeParser,
};

export function createPool(connectionString: string, max = 5) {
  // Conservar la configuración TLS de Neon, incluido channel_binding.
  const url = new URL(connectionString);
  const params = url.searchParams;
  if (!["postgresql:", "postgres:"].includes(url.protocol) ||
      ["host", "hostaddr", "port", "dbname", "options", "uselibpqcompat"].some(k => params.has(k)) ||
      (url.hostname.endsWith(".neon.tech") &&
       (params.getAll("sslmode").length !== 1 || !["require", "verify-full"].includes(params.get("sslmode")!)))) {
    throw new Error("Configuración de PostgreSQL inválida");
  }
  const pool = new Pool({
    connectionString, max, types: parsers,
    connectionTimeoutMillis: 8_000,
    idleTimeoutMillis: 20_000,
    query_timeout: 30_000,
    enableChannelBinding: params.get("channel_binding") === "require",
  });
  pool.on("error", () => console.error("PostgreSQL desconectó un cliente inactivo."));
  return pool;
}

let pool: Pool | undefined;

function applicationPool() {
  if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL");
  return pool ??= createPool(process.env.DATABASE_URL);
}

export function query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
  return applicationPool().query<T>(sql, values);
}

export async function withTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
  source = applicationPool(),
): Promise<T> {
  const client = await source.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    const end = await client.query("COMMIT");
    if (end.command !== "COMMIT") throw new Error("Transacción revertida");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function closePool() {
  await pool?.end();
  pool = undefined;
}
