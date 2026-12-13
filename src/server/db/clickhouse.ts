import "server-only";
import { createClient, ClickHouseLogLevel, type ClickHouseClient } from "@clickhouse/client";

let client: ClickHouseClient | undefined;

export function getClickHouse() {
  const { CLICKHOUSE_URL: url, CLICKHOUSE_USER: username, CLICKHOUSE_PASSWORD: password } = process.env;
  if (!url || !username || !password) return null;
  return client ??= createClient({
    url, username, password,
    database: process.env.CLICKHOUSE_DATABASE || "escudo",
    request_timeout: 4_000,
    max_open_connections: 3,
    log: { level: ClickHouseLogLevel.OFF },
  });
}

export async function closeClickHouse() {
  await client?.close();
  client = undefined;
}
