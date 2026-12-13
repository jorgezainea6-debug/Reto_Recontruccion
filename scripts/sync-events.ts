import { createPool, withTransaction } from "../src/server/db/postgres";
import { closeClickHouse } from "../src/server/db/clickhouse";
import { outboxStatus, syncOnce } from "../src/server/sync/outbox";
import { clickHouseSink, fileSink } from "../src/server/sync/sinks";
import { assertDevelopment, developmentTarget, run, SetupError } from "./db";

// Ejecución finita (lotes acotados): apta para cron o ejecución manual, nunca un proceso infinito en Vercel.
run(async () => {
  const connection = process.env.DATABASE_URL_UNPOOLED ?? "";
  const target = developmentTarget(connection);
  const fileArg = process.argv.find(a => a.startsWith("--archivo="))?.slice("--archivo=".length);
  const sink = clickHouseSink() ?? (fileArg && target === "local" ? fileSink(fileArg) : null);
  if (!sink) throw new SetupError("ClickHouse no configurado. En local puedes usar --archivo=<ruta.jsonl>. No se modificó el outbox.");
  const pool = createPool(connection, 2);
  try {
    await withTransaction(db => assertDevelopment(db, target), pool);
    const result = await syncOnce(pool, sink, {
      lote: Number(process.env.SYNC_LOTE ?? 100), maxLotes: Number(process.env.SYNC_MAX_LOTES ?? 20),
    });
    console.log(JSON.stringify({ destino: sink.name, ...result }));
    console.table(await outboxStatus(pool));
    if (result.fallidos) {
      // Fallo solo de sincronización: aviso operativo. Los eventos quedan en ERROR y se reintentan; las
      // asignaciones ya confirmadas en PostgreSQL no se revierten.
      console.warn("AVISO operativo: " + result.fallidos + " eventos sin sincronizar; se conservan para reintento.");
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
    await closeClickHouse();
  }
});
