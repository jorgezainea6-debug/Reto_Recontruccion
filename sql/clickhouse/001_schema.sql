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

-- IPC mensual (BanRep vía Croma, base dic/2018=100) para deflactar precios
CREATE TABLE IF NOT EXISTS escudo.ipc
(
    periodo        Date,      -- primer día del mes
    ipc_total      Float64,
    ipc_alimentos  Nullable(Float64)
)
ENGINE = ReplacingMergeTree
ORDER BY periodo;

-- Histórico contractual por proveedor — insumo Modelo 2 (anomalías)
-- Fuente: SECOP I/II vía Croma (scripts/descargar_croma.py secop)
CREATE TABLE IF NOT EXISTS escudo.contratos_proveedor
(
    fuente               LowCardinality(String),      -- 'SECOP_I' | 'SECOP_II'
    id_contrato          String,
    id_proceso           String,
    nit_proveedor        String,
    proveedor            String,
    tipo_doc_proveedor   LowCardinality(String),
    proveedor_es_pyme    Nullable(UInt8),
    proveedor_tamano     LowCardinality(String),
    doc_representante    String,
    entidad              String,
    entidad_nit          String,
    entidad_orden        LowCardinality(String),
    sector               LowCardinality(String),
    departamento         LowCardinality(String),
    municipio            String,
    objeto               String,
    codigo_unspsc        LowCardinality(String),
    tipo_contrato        LowCardinality(String),
    modalidad            LowCardinality(String),
    justificacion_modalidad String,
    estado               LowCardinality(String),
    fecha_firma          Nullable(Date),
    fecha_inicio         Nullable(Date),
    fecha_fin            Nullable(Date),
    duracion_dias        Nullable(Int32),
    dias_adicionados     Nullable(Int32),
    valor                Float64,
    valor_adiciones      Float64,
    valor_total          Float64,
    valor_pagado         Float64,
    consultas            Array(String),                -- búsquedas que lo trajeron
    url                  String,
    cargado_en           DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY (nit_proveedor, id_contrato);

-- Multas y sanciones a contratistas (SECOP vía Croma) — señal de riesgo del Modelo 2
CREATE TABLE IF NOT EXISTS escudo.sanciones_proveedor
(
    id                 String,
    nit_proveedor      String,
    proveedor          String,
    entidad            String,
    entidad_nit        String,
    municipio          String,
    resolucion         String,
    numero_contrato    String,
    valor              Float64,
    fecha_publicacion  Nullable(Date),
    fecha_firmeza      Nullable(Date),
    anio               Nullable(UInt16),
    url                String,
    cargado_en         DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY (nit_proveedor, id);

-- Base municipal DANE (CNPV 2018 + IPM) — insumo Modelo 3 (prioridad territorial)
CREATE TABLE IF NOT EXISTS escudo.municipios_dane
(
    cod_dane         FixedString(5),
    nombre           String,
    cod_departamento FixedString(2),
    departamento     LowCardinality(String),
    latitud          Nullable(Float64),
    longitud         Nullable(Float64),
    poblacion_2018   Nullable(UInt32),
    ipm              Nullable(Float64),
    ipm_urbano       Nullable(Float64),
    ipm_rural        Nullable(Float64),
    detalle          String                           -- todas las columnas en JSON
)
ENGINE = ReplacingMergeTree
ORDER BY cod_dane;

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
