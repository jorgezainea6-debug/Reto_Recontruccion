-- Eventos del backend MINIMIZADOS (Ley 1581), una fila por event_id. Los produce scripts/consumir_outbox a partir
-- de raw_eventos_outbox, la tabla de aterrizaje que escribe el backend (npm run sync:events, DDL en
-- database/clickhouse/raw_eventos_outbox.sql). Tableros e indicadores leen ESTA tabla, nunca la raw.
-- ReplacingMergeTree colapsa reentregas; consultar con FINAL (o argMax) para ver una sola versión por event_id.
CREATE TABLE IF NOT EXISTS {bd}.processed_eventos_outbox
(
    event_id        UUID,
    tipo_evento     LowCardinality(String),
    entidad         LowCardinality(String),
    entidad_id      String,
    emergencia_id   String,
    correlation_id  String,
    usuario_huella  String,                 -- SHA-256 de usuario_id (no se guarda el UUID del usuario)
    es_demo         UInt8,
    version_payload UInt16,
    creado_en       DateTime64(3, 'UTC'),
    payload         String,                 -- JSON minimizado
    ingerido_en     DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingerido_en)
PARTITION BY toYYYYMM(creado_en)
ORDER BY event_id
