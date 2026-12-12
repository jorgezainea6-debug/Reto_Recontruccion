-- =====================================================================
-- ESCUDO RECONSTRUCCIÓN · Esquema analítico (ClickHouse)
-- Históricos limpios, características y resultados de modelos.
-- NO se usa para saldos ni transacciones presupuestales (eso es PostgreSQL).
-- Se carga con: python -m scripts.ingenieria_datos && python -m scripts.cargar_clickhouse
-- Responsable: Persona 2
-- =====================================================================

CREATE DATABASE IF NOT EXISTS escudo;

-- Precios históricos por ítem (TVEC, datos.gov.co 3hdv-smhz + rgxm-mmea) — insumo Modelo 1
CREATE TABLE IF NOT EXISTS escudo.precios_historicos
(
    fuente                 LowCardinality(String),
    id_origen              String,                      -- orden de compra TVEC
    fecha                  Date,
    entidad                String,
    entidad_nit            String,
    nit_proveedor          String,
    proveedor              String,
    producto_original      String,
    producto_normalizado   LowCardinality(String),     -- código del catálogo (escudo/datos/productos.py)
    rubro                  LowCardinality(String),     -- AGUA | ALIM | ALBER | SALUD | LOGIS
    unidad_original        LowCardinality(String),
    unidad_base            LowCardinality(String),     -- L | KG | UND
    variante_catalogo      String,                      -- ítem de acuerdo marco (AYS:…, COV:…) o vacío
    grupo_comparacion      LowCardinality(String),     -- variante o MERCADO_ABIERTO
    unidad_comparacion     LowCardinality(String),     -- L | KG | UND | UND_CATALOGO
    factor_conversion      Nullable(Float64),           -- unidades base por unidad facturada
    regla_presentacion     LowCardinality(String),
    cantidad               Nullable(Float64),
    precio_unitario        Nullable(Float64),           -- COP corrientes por unidad facturada
    precio_base            Nullable(Float64),           -- COP corrientes por unidad de comparación
    precio_base_real       Nullable(Float64),           -- COP constantes (IPC) por unidad de comparación
    departamento           String,
    cod_departamento       String,
    municipio              String,
    cod_dane               String,
    valido_para_referencia UInt8,
    posible_error_unidad   UInt8,
    cargado_en             DateTime DEFAULT now()
)
ENGINE = MergeTree
PARTITION BY toYear(fecha)
ORDER BY (producto_normalizado, grupo_comparacion, fecha);

-- Referencia estadística de precios por grupo comparable (Modelo 1 · IQR)
CREATE TABLE IF NOT EXISTS escudo.referencia_precios
(
    producto           LowCardinality(String),
    grupo_comparacion  LowCardinality(String),
    unidad             LowCardinality(String),
    rubro              LowCardinality(String),
    n                  UInt32,
    desde              Date,
    hasta              Date,
    mediana            Float64,
    q1                 Float64,
    q3                 Float64,
    p95                Float64,
    iqr                Float64,
    limite_superior    Float64,
    cargado_en         DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY (producto, grupo_comparacion, unidad);

-- IPC mensual (BanRep vía Croma, base dic/2018=100)
CREATE TABLE IF NOT EXISTS escudo.ipc
(
    periodo        Date,
    ipc_total      Float64,
    ipc_alimentos  Nullable(Float64)
)
ENGINE = ReplacingMergeTree
ORDER BY periodo;

-- Contratos SECOP I/II de emergencia (vía Croma), estandarizados — insumo Modelo 2
CREATE TABLE IF NOT EXISTS escudo.contratos_proveedor
(
    id_contrato            String,
    plataforma             LowCardinality(String),
    nit_proveedor          String,
    dv_proveedor           String,
    proveedor              String,
    entidad_nit            String,
    entidad                String,
    doc_representante      String,
    proveedor_es_pyme      Nullable(UInt8),
    proveedor_tamano       LowCardinality(String),
    objeto                 String,
    modalidad_original     String,
    modalidad              LowCardinality(String),     -- homologada
    tipo_contrato          LowCardinality(String),
    estado                 LowCardinality(String),
    unspsc_segmento        LowCardinality(String),
    unspsc_familia         LowCardinality(String),
    unspsc_clase           LowCardinality(String),
    unspsc_producto        String,
    fecha_firma            Nullable(Date),
    fecha_inicio           Nullable(Date),
    fecha_fin              Nullable(Date),
    valor                  Nullable(Float64),
    valor_adiciones        Nullable(Float64),
    valor_total            Nullable(Float64),
    valor_pagado           Nullable(Float64),
    duracion_dias          Nullable(Float64),
    departamento_original  String,
    municipio_original     String,
    cod_dane               String,
    cod_departamento       String,
    valor_real             Nullable(Float64),           -- COP constantes (IPC total)
    consultas              String,
    url                    String,
    posible_duplicado      UInt8,
    fechas_inconsistentes  UInt8,
    cargado_en             DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY (nit_proveedor, id_contrato);

-- Multas y sanciones a contratistas (SECOP vía Croma) — señal de riesgo / validación Modelo 2
CREATE TABLE IF NOT EXISTS escudo.sanciones_proveedor
(
    id                 String,
    nit_proveedor      String,
    proveedor          String,
    entidad            String,
    entidad_nit        String,
    municipio_original String,
    resolucion         String,
    numero_contrato    String,
    valor              Nullable(Float64),
    fecha_publicacion  Nullable(Date),
    fecha_firmeza      Nullable(Date),
    anio               Nullable(Float64),
    url                String,
    cod_dane           String,
    cargado_en         DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY (nit_proveedor, id);

-- Dimensión de proveedores: SECOP + TVEC + registro SECOP II + RUES (muestra) + sanciones
CREATE TABLE IF NOT EXISTS escudo.proveedores
(
    nit_proveedor              String,
    proveedor                  String,
    n_contratos_secop          Nullable(Float64),
    valor_real_secop           Nullable(Float64),
    es_pyme_secop              Nullable(UInt8),
    n_items_tvec               Nullable(Float64),
    fecha_registro_secop       Nullable(Date),
    antiguedad_secop_anios     Nullable(Float64),
    tipo_empresa               String,
    es_pyme                    Nullable(UInt8),
    categoria_principal        String,
    rues_encontrado            Nullable(UInt8),
    rues_razon_social_rues     String,
    rues_estado_matricula      String,
    rues_fecha_matricula       String,
    rues_antiguedad_anios      Nullable(Float64),
    rues_ultimo_anio_renovado  Nullable(Float64),
    rues_renovacion_al_dia     Nullable(UInt8),
    rues_organizacion_juridica String,
    rues_tipo_sociedad         String,
    rues_ciiu_principal        String,
    rues_ciiu_descripcion      String,
    rues_camara                String,
    rues_fecha_cancelacion     String,
    rues_anio_financiero       Nullable(Float64),
    rues_activos_totales       Nullable(Float64),
    rues_ingresos_ordinarios   Nullable(Float64),
    rues_fuente                LowCardinality(String),  -- 'RUES (vía Croma)' | 'NO CONSULTADO'
    sancionado_secop           UInt8,
    cargado_en                 DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(cargado_en)
ORDER BY nit_proveedor;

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
    modelo          LowCardinality(String),           -- 'anomalias-proveedores', 'sobrecostos-iqr', …
    version_modelo  LowCardinality(String),
    entidad         LowCardinality(String),           -- 'asignacion' | 'proveedor' | 'municipio'
    entidad_id      String,
    score           Float64,
    alerta          UInt8,
    detalle         String                            -- JSON con variables / umbrales
)
ENGINE = MergeTree
ORDER BY (modelo, entidad, ts);
