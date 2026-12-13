import { run, assertDevelopment, developmentTarget, matchingPool } from "./db";
import { checkServices, type Status } from "../src/server/db/health";
import { closePool, createPool } from "../src/server/db/postgres";
import { closeClickHouse } from "../src/server/db/clickhouse";

async function checkDirect(): Promise<Status> {
  const connection = process.env.DATABASE_URL_UNPOOLED;
  if (!connection) return "NOT_CONFIGURED";
  try {
    const target = developmentTarget(connection);
    if (process.env.DATABASE_URL && !matchingPool(connection, process.env.DATABASE_URL)) return "UNAVAILABLE";
    const pool = createPool(connection, 1);
    try {
      const client = await pool.connect();
      try {
        await assertDevelopment(client, target);
        return "CONNECTED";
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
    }
  } catch {
    return "UNAVAILABLE";
  }
}

run(async () => {
  try {
    const [services, directDevelopment] = await Promise.all([checkServices(), checkDirect()]);
    console.log({ ...services, directDevelopment });
    if (!services.ok || directDevelopment !== "CONNECTED") process.exitCode = 1;
  } finally {
    await Promise.all([closePool(), closeClickHouse()]);
  }
});
