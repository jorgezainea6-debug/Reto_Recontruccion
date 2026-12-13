import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { withTransaction } from "../db/postgres";

/*
 * Consumidor del outbox (C6). Entrega "al menos una vez": un evento puede enviarse más de una vez
 * (por ejemplo, si el destino confirmó pero falló la marca en PostgreSQL). El destino deduplica por event_id.
 * Ninguna transacción de PostgreSQL queda abierta mientras se llama al destino.
 */
export type OutboxEvent = {
  event_id: string; tipo_evento: string; entidad: string; entidad_id: string; payload: Record<string, unknown>;
  created_at: Date; intentos: number;
};
export type Sink = { name: string; send(events: OutboxEvent[]): Promise<void> };
export type SyncOptions = {
  lote?: number; maxLotes?: number; maxIntentos?: number; leaseSegundos?: number; esperaSegundos?: number;
  emergenciaId?: string;
};

export async function claim(pool: Pool, token: string, consumer: string, o: Required<Omit<SyncOptions, "emergenciaId">> & SyncOptions) {
  return withTransaction(async db => {
    const { rows } = await db.query<OutboxEvent>(`UPDATE escudo.outbox o SET lease_token=$1,
      lease_hasta=now()+make_interval(secs=>$2),intentos=o.intentos+1,consumidor=$3
      WHERE o.event_id IN (SELECT event_id FROM escudo.outbox
        WHERE estado<>'PROCESADO' AND intentos<$4 AND (lease_hasta IS NULL OR lease_hasta<now())
          AND ($6::text IS NULL OR payload->>'emergencia_id'=$6)
        ORDER BY created_at,event_id LIMIT $5 FOR UPDATE SKIP LOCKED)
      RETURNING o.event_id,o.tipo_evento,o.entidad,o.entidad_id,o.payload,o.created_at,o.intentos`,
    [token, o.leaseSegundos, consumer, o.maxIntentos, o.lote, o.emergenciaId ?? null]);
    return rows.sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.event_id.localeCompare(b.event_id));
  }, pool);
}

export async function syncOnce(pool: Pool, sink: Sink, options: SyncOptions = {}) {
  const o = { lote: 100, maxLotes: 20, maxIntentos: 8, leaseSegundos: 60, esperaSegundos: 30, ...options };
  const result = { reclamados: 0, procesados: 0, fallidos: 0, lotes: 0, errores: [] as string[] };
  for (let i = 0; i < o.maxLotes; i++) {
    const token = randomUUID();
    const events = await claim(pool, token, sink.name, o);
    if (!events.length) break;
    result.lotes++;
    result.reclamados += events.length;
    const ids = events.map(e => e.event_id);
    try {
      await sink.send(events);
    } catch (error) {
      // Sin confirmación del destino no se marca como procesado: queda en ERROR y se reintenta tras la espera.
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await pool.query(`UPDATE escudo.outbox SET estado='ERROR',ultimo_error=$3,lease_token=NULL,
        lease_hasta=now()+make_interval(secs=>$4*intentos) WHERE event_id=ANY($1) AND lease_token=$2`,
      [ids, token, message, o.esperaSegundos]);
      result.fallidos += events.length;
      result.errores.push(message);
      break;
    }
    const { rowCount } = await pool.query(`UPDATE escudo.outbox SET estado='PROCESADO',processed_at=now(),
      ultimo_error=NULL,lease_token=NULL,lease_hasta=NULL WHERE event_id=ANY($1) AND lease_token=$2`, [ids, token]);
    result.procesados += rowCount ?? 0;
    if (events.length < o.lote) break;
  }
  return result;
}

export async function outboxStatus(pool: Pool) {
  const { rows } = await pool.query(`SELECT estado,count(*)::int AS eventos,max(intentos)::int AS max_intentos
    FROM escudo.outbox GROUP BY estado ORDER BY estado`);
  return rows;
}
