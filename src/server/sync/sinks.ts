import { appendFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getClickHouse } from "../db/clickhouse";
import type { OutboxEvent, Sink } from "./outbox";

const row = (e: OutboxEvent) => ({
  event_id: e.event_id, tipo_evento: e.tipo_evento, entidad: e.entidad, entidad_id: e.entidad_id,
  emergencia_id: (e.payload.emergencia_id as string | null) ?? null, payload: JSON.stringify(e.payload),
  creado_en: e.created_at.toISOString().replace("T", " ").replace("Z", ""),
});

// Destino real. La tabla se crea si no existe; insertar dos veces el mismo event_id no duplica tras FINAL.
export function clickHouseSink(): Sink | null {
  const client = getClickHouse();
  if (!client) return null;
  let ready = false;
  return {
    name: "clickhouse",
    async send(events) {
      if (!ready) {
        const ddl = readFileSync(join(process.cwd(), "database", "clickhouse", "eventos_outbox.sql"), "utf8")
          .split("\n").filter(l => !l.startsWith("--")).join("\n");
        await client.command({ query: ddl });
        ready = true;
      }
      await client.insert({ table: "eventos_outbox", values: events.map(row), format: "JSONEachRow" });
    },
  };
}

// Solo para desarrollo local sin credenciales: anexa líneas JSON. No deduplica; quien lo lea agrupa por event_id.
export function fileSink(path: string): Sink {
  return { name: "archivo", async send(events) {
    await appendFile(path, events.map(e => JSON.stringify(row(e)) + "\n").join(""), "utf8");
  } };
}
