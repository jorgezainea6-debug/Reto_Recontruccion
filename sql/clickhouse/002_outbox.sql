-- Eventos del outbox de PostgreSQL (backend de Persona 1). Una fila por event_id.
-- ReplacingMergeTree colapsa reentregas del mismo evento (entrega "al menos una vez" + idempotencia).
-- Consultar con FINAL (o argMax) para ver una sola versión por event_id.
CREATE TABLE IF NOT EXISTS {bd}.raw_eventos_outbox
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
