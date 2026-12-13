import { run } from "./db";
import { closePool, withTransaction } from "../src/server/db/postgres";
import { verifyDemo } from "../database/verify";

run(async () => {
  try {
    const result = await withTransaction(async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return verifyDemo(client);
    });
    console.table(result.counts);
    console.table(result.budgets);
    console.log("Cuadre inicial en COP", result.totals);
    console.log("Integridad verificada.");
  } finally {
    await closePool();
  }
});
