-- Generado por python -m scripts.cargar_clickhouse el 2026-12-12. No editar a mano.
CREATE DATABASE IF NOT EXISTS escudo;

-- raw: 15.080 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_secop_contratos
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 1.574 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_secop_sanciones
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 7.038 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_secop_cali
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 110.910 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_tvec_items
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 34.582 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_tvec_ordenes
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 10.214 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_proveedores_registro
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 40 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_rues
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 2.244 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_dane_municipios
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- raw: 406 filas al generar
CREATE TABLE IF NOT EXISTS escudo.raw_ipc
(
    `id_registro` String,
    `archivo` String,
    `registro` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`id_registro`);

-- processed: 41.740 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_precios
(
    `fuente` String,
    `id_origen` String,
    `fecha` Nullable(Date32),
    `entidad` String,
    `entidad_nit` String,
    `nit_proveedor` String,
    `proveedor` String,
    `producto_original` String,
    `producto_normalizado` String,
    `rubro` String,
    `unidad_original` String,
    `unidad_base` String,
    `variante_catalogo` String,
    `grupo_comparacion` String,
    `unidad_comparacion` String,
    `factor_conversion` Nullable(Float64),
    `regla_presentacion` String,
    `cantidad` Nullable(Float64),
    `precio_unitario` Nullable(Float64),
    `precio_base` Nullable(Float64),
    `precio_base_real` Nullable(Float64),
    `departamento` String,
    `cod_departamento` String,
    `municipio` String,
    `cod_dane` String,
    `valido_para_referencia` UInt8,
    `posible_error_unidad` UInt8,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`producto_normalizado`, `grupo_comparacion`);

-- processed: 1.247 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_referencia_precios
(
    `nivel` String,
    `territorio` String,
    `producto` String,
    `grupo_comparacion` String,
    `unidad` String,
    `n` Nullable(Int64),
    `mediana` Nullable(Float64),
    `q1` Nullable(Float64),
    `q3` Nullable(Float64),
    `p95` Nullable(Float64),
    `iqr` Nullable(Float64),
    `limite_superior` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`nivel`, `producto`, `grupo_comparacion`);

-- processed: 21.989 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_contratos
(
    `id_contrato` String,
    `plataforma` String,
    `nit_proveedor` String,
    `dv_proveedor` String,
    `proveedor` String,
    `entidad_nit` String,
    `entidad` String,
    `doc_representante` String,
    `proveedor_es_pyme` Nullable(UInt8),
    `proveedor_tamano` String,
    `objeto` String,
    `modalidad_original` String,
    `modalidad` String,
    `tipo_contrato` String,
    `estado` String,
    `unspsc_segmento` String,
    `unspsc_familia` String,
    `unspsc_clase` String,
    `unspsc_producto` String,
    `fecha_firma` Nullable(Date32),
    `fecha_inicio` Nullable(Date32),
    `fecha_fin` Nullable(Date32),
    `valor` Nullable(Float64),
    `valor_adiciones` Nullable(Float64),
    `valor_total` Nullable(Float64),
    `valor_pagado` Nullable(Float64),
    `duracion_dias` Nullable(Float64),
    `departamento_original` String,
    `municipio_original` String,
    `cod_dane` String,
    `cod_departamento` String,
    `valor_real` Nullable(Float64),
    `consultas` String,
    `fuente_descarga` String,
    `url` String,
    `posible_duplicado` UInt8,
    `fechas_inconsistentes` UInt8,
    `en_alcance_cali` UInt8,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`nit_proveedor`, `id_contrato`);

-- processed: 1.574 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_sanciones
(
    `id` String,
    `nit_proveedor` String,
    `proveedor` String,
    `entidad` String,
    `entidad_nit` String,
    `municipio_original` String,
    `resolucion` String,
    `numero_contrato` String,
    `valor` Nullable(Float64),
    `fecha_publicacion` Nullable(Date32),
    `fecha_firmeza` Nullable(Date32),
    `anio` Nullable(Int64),
    `url` String,
    `cod_dane` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`nit_proveedor`, `id`);

-- processed: 12.764 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_proveedores
(
    `nit_proveedor` String,
    `proveedor` String,
    `n_contratos_secop` Nullable(Float64),
    `valor_real_secop` Nullable(Float64),
    `es_pyme_secop` Nullable(UInt8),
    `n_items_tvec` Nullable(Float64),
    `fecha_registro_secop` Nullable(Date32),
    `antiguedad_secop_anios` Nullable(Float64),
    `tipo_empresa` String,
    `es_pyme` Nullable(UInt8),
    `categoria_principal` String,
    `rues_encontrado` Nullable(UInt8),
    `rues_razon_social_rues` String,
    `rues_estado_matricula` String,
    `rues_fecha_matricula` Nullable(Date32),
    `rues_antiguedad_anios` Nullable(Float64),
    `rues_ultimo_anio_renovado` Nullable(Float64),
    `rues_renovacion_al_dia` Nullable(UInt8),
    `rues_organizacion_juridica` String,
    `rues_tipo_sociedad` String,
    `rues_ciiu_principal` String,
    `rues_ciiu_descripcion` String,
    `rues_camara` String,
    `rues_fecha_cancelacion` String,
    `rues_anio_financiero` String,
    `rues_activos_totales` Nullable(Float64),
    `rues_ingresos_ordinarios` Nullable(Float64),
    `rues_fuente` String,
    `sancionado_secop` UInt8,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`nit_proveedor`);

-- processed: 1.122 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_municipios
(
    `cod_dane` String,
    `nombre` String,
    `cod_departamento` String,
    `departamento` String,
    `latitud` Nullable(Float64),
    `longitud` Nullable(Float64),
    `area_km2` Nullable(Float64),
    `poblacion_2018` Nullable(Int64),
    `hogares` Nullable(Int64),
    `viviendas_sin_agua` Nullable(Int64),
    `viviendas_sin_alcantarillado` Nullable(Int64),
    `viviendas_sin_energia` Nullable(Int64),
    `ipm` Nullable(Float64),
    `ipm_urbano` Nullable(Float64),
    `ipm_rural` Nullable(Float64),
    `priv_illiteracy` Nullable(Float64),
    `priv_low_educational_attainment` Nullable(Float64),
    `priv_early_childhood_care_barriers` Nullable(Float64),
    `priv_health_access_barriers` Nullable(Float64),
    `priv_economic_dependency` Nullable(Float64),
    `priv_critical_overcrowding` Nullable(Float64),
    `priv_inadequate_sanitation` Nullable(Float64),
    `priv_school_non_attendance` Nullable(Float64),
    `priv_inadequate_wall_materials` Nullable(Float64),
    `priv_inadequate_floor_materials` Nullable(Float64),
    `priv_school_lag` Nullable(Float64),
    `priv_no_improved_water_source` Nullable(Float64),
    `priv_no_health_insurance` Nullable(Float64),
    `priv_child_labour` Nullable(Float64),
    `priv_informal_work` Nullable(Float64),
    `fuente` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`cod_dane`);

-- processed: 203 filas al generar
CREATE TABLE IF NOT EXISTS escudo.processed_ipc
(
    `periodo` String,
    `ipc_total` Nullable(Float64),
    `ipc_alimentos` Nullable(Float64),
    `fuente` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY tuple();

-- results: 503 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_precios_cali
(
    `fuente` String,
    `id_origen` String,
    `fecha` Nullable(Date32),
    `entidad` String,
    `entidad_nit` String,
    `nit_proveedor` String,
    `proveedor` String,
    `producto_original` String,
    `producto_normalizado` String,
    `rubro` String,
    `unidad_original` String,
    `unidad_base` String,
    `variante_catalogo` String,
    `grupo_comparacion` String,
    `unidad_comparacion` String,
    `factor_conversion` Nullable(Float64),
    `regla_presentacion` String,
    `cantidad` Nullable(Float64),
    `precio_unitario` Nullable(Float64),
    `precio_base` Nullable(Float64),
    `precio_base_real` Nullable(Float64),
    `departamento` String,
    `cod_departamento` String,
    `municipio` String,
    `cod_dane` String,
    `valido_para_referencia` UInt8,
    `posible_error_unidad` UInt8,
    `nivel_referencia` String,
    `n_referencia` Nullable(Float64),
    `mediana_ref` Nullable(Float64),
    `q3_ref` Nullable(Float64),
    `limite_iqr` Nullable(Float64),
    `alerta_iqr` UInt8,
    `sobrecosto_vs_mediana_pct` Nullable(Float64),
    `gb_p05` Nullable(Float64),
    `gb_p50` Nullable(Float64),
    `gb_p95` Nullable(Float64),
    `alerta_gb` UInt8,
    `alerta` UInt8,
    `consenso` UInt8,
    `estado` String,
    `efecto_motor` String,
    `marcada` UInt8,
    `exceso_estimado_cop` Nullable(Float64),
    `periodo` String,
    `valor_compra_cop` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`estado`, `producto_normalizado`);

-- results: 12.447 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_proveedores
(
    `nit_proveedor` String,
    `n_contratos` Nullable(Int64),
    `valor_total` Nullable(Float64),
    `valor_mediano` Nullable(Float64),
    `valor_maximo` Nullable(Float64),
    `n_entidades` Nullable(Int64),
    `n_categorias` Nullable(Int64),
    `hhi_entidades` Nullable(Float64),
    `share_max_contrato` Nullable(Float64),
    `prop_valor_ultimo_anio` Nullable(Float64),
    `antiguedad_dias` Nullable(Int64),
    `prop_directa` Nullable(Float64),
    `primer_contrato` Nullable(Date32),
    `log_valor_total` Nullable(Float64),
    `log_valor_mediano` Nullable(Float64),
    `log_valor_maximo` Nullable(Float64),
    `log_antiguedad_dias` Nullable(Float64),
    `anomaly_score` Nullable(Float64),
    `percentil_global` Nullable(Float64),
    `percentil` Nullable(Float64),
    `segmento` String,
    `nivel` String,
    `variables_atipicas` String,
    `explicacion` String,
    `sanciones_previas` Nullable(Int64),
    `es_pyme` Nullable(UInt8),
    `rues_fuente` String,
    `proveedor` String,
    `version_modelo` String,
    `fecha_corte` String,
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`nivel`, `nit_proveedor`);

-- results: 291 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_metricas
(
    `modelo` String,
    `version` String,
    `ambito` String,
    `metrica` String,
    `valor` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`modelo`, `version`, `ambito`, `metrica`);

-- results: 33 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_indicadores_region
(
    `cod_departamento` String,
    `departamento` String,
    `poblacion_2018` Nullable(Int64),
    `ipm_ponderado` Nullable(Float64),
    `contratos_emergencia` Nullable(Int64),
    `valor_real_cop` Nullable(Float64),
    `proveedores` Nullable(Int64),
    `pct_contratos_proveedor_alto` Nullable(Float64),
    `valor_real_proveedor_alto_cop` Nullable(Float64),
    `compras_tvec_2025_2026` Nullable(Int64),
    `pct_precio_marcado` Nullable(Float64),
    `pct_precio_revision` Nullable(Float64),
    `exceso_estimado_cop` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`cod_departamento`);

-- results: 63.597 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_distribucion_precios
(
    `nivel` String,
    `territorio` String,
    `producto` String,
    `grupo_comparacion` String,
    `unidad` String,
    `percentil` Nullable(Float64),
    `precio_real` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`producto`, `grupo_comparacion`, `nivel`, `territorio`);

-- results: 31 filas al generar
CREATE TABLE IF NOT EXISTS escudo.results_impacto
(
    `seccion` String,
    `indicador` String,
    `valor` Nullable(Float64),
    `cargado_en` DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (`seccion`, `indicador`);
