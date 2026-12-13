import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { run, runWrite, SetupError } from "./db";

run(async () => {
  const dir = join(process.cwd(), "database", "migrations");
  const names = (await readdir(dir)).filter(name => /^\d+_[\w-]+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const migrations = await Promise.all(names.map(async name => {
    const sql = (await readFile(join(dir, name), "utf8")).replace(/\r\n/g, "\n");
    return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
  let applied = 0;
  await runWrite(async client => {
    await client.query("CREATE SCHEMA IF NOT EXISTS escudo");
    await client.query(`CREATE TABLE IF NOT EXISTS escudo.schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query("SELECT name, checksum FROM escudo.schema_migrations");
    const history = new Map(rows.map(row => [row.name, row.checksum]));
    if (history.size > migrations.length || migrations.slice(0, history.size).some(
      file => history.get(file.name) !== file.checksum
    )) throw new SetupError("Conflicto de migraciones. Revisa nombres, orden y checksums del historial.");

    for (const file of migrations.slice(history.size)) {
      await client.query(file.sql);
      await client.query("INSERT INTO escudo.schema_migrations (name, checksum) VALUES ($1, $2)",
        [file.name, file.checksum]);
      applied++;
    }
  });
  console.log(`Migraciones aplicadas: ${applied}. Total: ${migrations.length}.`);
});
