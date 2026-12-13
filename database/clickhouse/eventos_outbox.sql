-- Destino del consumidor del outbox (C6). ReplacingMergeTree deduplica por event_id en las fusiones;
-- las consultas que necesiten exactitud inmediata deben usar FINAL o agrupar por event_id.
CREATE TABLE IF NOT EXISTS eventos_outbox (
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
