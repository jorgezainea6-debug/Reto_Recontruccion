-- Usuarios de ClickHouse con permisos mínimos (ver docs/clickhouse.md). PLANTILLA: las contraseñas reales NO van
-- en el repositorio. Reemplaza cada <...> antes de ejecutar y guarda las contraseñas en un gestor.
--
-- Probado en ClickHouse Cloud desde la SQL Console (2026-12-13):
--   * La consola no puede dar GRANT ALL: se usa GRANT CURRENT GRANTS (reparte todo lo que la consola puede dar;
--     es suficiente para cargar_clickhouse, consumir_outbox y diccionario_datos).
--   * Política de contraseñas de Cloud: al menos un carácter especial (usar . + * - _ ; evitar ' " $ # espacio).
--   * Ejecutar las sentencias de una en una.

CREATE DATABASE IF NOT EXISTS escudo;

-- Persona 2: cargas (scripts.cargar_clickhouse), lector de eventos e indicadores (scripts.consumir_outbox)
CREATE USER IF NOT EXISTS escudo_carga IDENTIFIED BY '<CONTRASEÑA_CARGA>';
GRANT CURRENT GRANTS ON escudo.* TO escudo_carga;      -- en ClickHouse propio (no Cloud) puede ser GRANT ALL

-- Persona 1: npm run sync:events. Solo su tabla de aterrizaje de eventos
CREATE USER IF NOT EXISTS escudo_backend IDENTIFIED BY '<CONTRASEÑA_BACKEND>';
GRANT CREATE TABLE, INSERT, SELECT ON escudo.raw_eventos_outbox TO escudo_backend;

-- Persona 3 y tableros: solo lectura, sin la tabla raw de eventos (contiene usuario_id)
CREATE USER IF NOT EXISTS escudo_lectura IDENTIFIED BY '<CONTRASEÑA_LECTURA>';
GRANT SELECT ON escudo.* TO escudo_lectura;
REVOKE SELECT ON escudo.raw_eventos_outbox FROM escudo_lectura;

-- Comprobación
SHOW GRANTS FOR escudo_lectura;   -- GRANT SELECT ON escudo.*  +  REVOKE SELECT ON escudo.raw_eventos_outbox
SHOW GRANTS FOR escudo_backend;   -- GRANT SELECT, INSERT, CREATE TABLE ON escudo.raw_eventos_outbox
SHOW GRANTS FOR escudo_carga;
