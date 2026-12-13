import { createHmac } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getClickHouse } from "../db/clickhouse";
import type { OutboxEvent, Sink } from "./outbox";

// P2-08 (Ley 1581): ningún identificador de usuario sale en claro hacia ClickHouse ni hacia archivos.
// Cada clave de usuario (usuario_*, *_por) se reemplaza por <clave sin _id>_huella = HMAC-SHA256(sal, valor):
// estable para agrupar por persona, pero no reversible sin la sal. Sin sal, la huella queda en null.
const userKey = /^usuario(_|$)|_por$/;
export function eventSalt(env: Partial<Record<string, string>> = process.env) {
  const salt = env.EVENTOS_SAL_USUARIOS ?? "";
  return salt.length >= 32 ? salt : null;
}
export function pseudonymize(value: unknown, salt: string | null): unknown {
  if (Array.isArray(value)) return value.map(v => pseudonymize(v, salt));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => userKey.test(k) && (typeof v === "string" || v === null)
    ? [k.replace(/_id$/, "") + "_huella", v && salt ? createHmac("sha256", salt).update("escudo-usuario-v1|" + v).digest("hex") : null]
    : [k, pseudonymize(v, salt)]));
}

const row = (e: OutboxEvent, salt: string | null) => ({
  event_id: e.event_id, tipo_evento: e.tipo_evento, entidad: e.entidad, entidad_id: e.entidad_id,
  emergencia_id: (e.payload.emergencia_id as string | null) ?? null, payload: JSON.stringify(pseudonymize(e.payload, salt)),
  creado_en: e.created_at.toISOString().replace("T", " ").replace("Z", ""),
});

// Nombre de la tabla de ingesta acordado con Persona 2 (capa raw_). Configurable, pero solo como identificador simple.
export function eventsTable(name = process.env.CLICKHOUSE_TABLA_EVENTOS || "raw_eventos_outbox") {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw Error("CLICKHOUSE_TABLA_EVENTOS no es un identificador válido.");
  return name;
}

// Destino real. La tabla se crea si no existe; insertar dos veces el mismo event_id no duplica tras FINAL.
export function clickHouseSink(): Sink | null {
  const client = getClickHouse();
  if (!client) return null;
  const table = eventsTable();
  const salt = eventSalt();
  // Sin sal no se envía nada: los eventos se quedan en PostgreSQL para reintento.
  if (!salt) throw Error("EVENTOS_SAL_USUARIOS (32 caracteres o más) es obligatoria para enviar eventos a ClickHouse.");
  let ready = false;
  return {
    name: "clickhouse",
    async send(events) {
      if (!ready) {
        const ddl = readFileSync(join(process.cwd(), "database", "clickhouse", "raw_eventos_outbox.sql"), "utf8")
          .split("\n").filter(l => !l.startsWith("--")).join("\n").replace("{tabla}", table);
        await client.command({ query: ddl });
        ready = true;
      }
      await client.insert({ table, values: events.map(e => row(e, salt)), format: "JSONEachRow" });
    },
  };
}

// Solo para desarrollo local sin credenciales: anexa líneas JSON. No deduplica; quien lo lea agrupa por event_id.
export function fileSink(path: string): Sink {
  return { name: "archivo", async send(events) {
    const salt = eventSalt();
    await appendFile(path, events.map(e => JSON.stringify(row(e, salt)) + "\n").join(""), "utf8");
  } };
}
