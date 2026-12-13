-- =====================================================================
-- ESCUDO RECONSTRUCCIÓN · Esquema analítico (ClickHouse Cloud)
-- Históricos, características y resultados de modelos.
-- NO se usa para saldos ni transacciones presupuestales.
-- Responsable: Persona 2
-- =====================================================================

CREATE DATABASE IF NOT EXISTS escudo;

-- Precios históricos por ítem (SECOP II / TVEC) — insumo Modelo 1 (sobrecostos)
CREATE TABLE IF NOT EXISTS escudo.precios_historicos
(
    fuente                LowCardinality(String),      -- 'SECOP_II' | 'TVEC'
    id_origen             String,                      -- id del proceso / orden en la fuente
    fecha                 Date,
    entidad               String,
    nit_proveedor         String,
    proveedor             String,
    producto_original     String,
    producto_normalizado  LowCardinality(String),
    codigo_unspsc         LowCardinality(String),
    presentacion          String,
    unidad_original       String,
    unidad_normalizada    LowCardinality(String),
    factor_conversion     Float64 DEFAULT 1,
    cantidad              Float64,
    precio_unitario       Float64,                     -- en unidad normalizada, pesos corrientes
    precio_unitario_real  Float64,                     -- ajustado por IPC (pesos constantes)
    departamento          LowCardinality(String),
    municipio             String,
    cod_dane              FixedString(5),
    cargado_en            DateTime DEFAULT now()
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(fecha)
ORDER BY (codigo_unspsc, producto_normalizado, fecha);

-- IPC mensual DANE para deflactar precios
CREATE TABLE IF NOT EXISTS escudo.ipc
(
    periodo  Date,            -- primer día del mes
    indice   Float64
)
ENGINE = ReplacingMergeTree
ORDER BY periodo;

-- Histórico contractual por proveedor — insumo Modelo 2 (anomalías)
CREATE TABLE IF NOT EXISTS escudo.contratos_proveedor
(
    fuente          LowCardinality(String),
    id_contrato     String,
    nit_proveedor   String,
    proveedor       String,
    entidad         String,
    fecha_firma     Date,
    valor           Float64,
    modalidad       LowCardinality(String),           -- contratación directa, mínima cuantía, etc.
    objeto          String,
    departamento    LowCardinality(String),
    cod_dane        FixedString(5),
    cargado_en      DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (nit_proveedor, fecha_firma);

-- Resultados de modelos (trazabilidad de cada score emitido)
CREATE TABLE IF NOT EXISTS escudo.resultados_modelos
(
    ts              DateTime DEFAULT now(),
    modelo          LowCardinality(String),           -- 'sobrecostos_iqr', 'anomalias_proveedor', ...
    version_modelo  LowCardinality(String),
    entidad         LowCardinality(String),           -- 'asignacion' | 'proveedor' | 'municipio'
    entidad_id      String,
    score           Float64,
    alerta          UInt8,
    detalle         String                            -- JSON con variables / umbrales
)
ENGINE = MergeTree
ORDER BY (modelo, entidad, ts);
