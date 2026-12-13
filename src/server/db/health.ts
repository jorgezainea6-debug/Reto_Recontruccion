import "server-only";
import { getClickHouse } from "./clickhouse";
import { query } from "./postgres";

export type Status = "CONNECTED" | "NOT_CONFIGURED" | "UNAVAILABLE";

async function postgresStatus(): Promise<Status> {
  if (!process.env.DATABASE_URL) return "NOT_CONFIGURED";
  try {
    await query("SELECT 1");
    return "CONNECTED";
  } catch {
    return "UNAVAILABLE";
  }
}

async function clickhouseStatus(): Promise<Status> {
  try {
    const client = getClickHouse();
    if (!client) return "NOT_CONFIGURED";
    return (await client.ping({ select: true })).success ? "CONNECTED" : "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}

export async function checkServices() {
  const [postgres, clickhouse] = await Promise.all([postgresStatus(), clickhouseStatus()]);
  return { ok: postgres === "CONNECTED", postgres, clickhouse };
}
