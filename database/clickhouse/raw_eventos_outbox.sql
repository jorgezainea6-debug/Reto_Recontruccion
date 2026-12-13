-- Tabla de ingesta del outbox (capa raw_ de Persona 2, docs/acuerdo_integracion.md secciones 3 y 6).
-- {tabla} se sustituye por CLICKHOUSE_TABLA_EVENTOS (por defecto raw_eventos_outbox), validado como identificador.
-- ReplacingMergeTree deduplica por event_id en las fusiones: entrega al menos una vez, nunca exactly-once.
-- Las consultas que necesiten exactitud inmediata deben usar FINAL o agrupar por event_id.
CREATE TABLE IF NOT EXISTS {tabla} (
  event_id UUID,
  tipo_evento LowCardinality(String),
  entidad LowCardinality(String),
  entidad_id UUID,
  emergencia_id Nullable(UUID),
  payload String,
  creado_en DateTime64(3, 'UTC'),
  recibido_en DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(recibido_en)
ORDER BY event_id
