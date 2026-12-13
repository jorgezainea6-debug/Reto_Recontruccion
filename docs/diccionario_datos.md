# Diccionario de datos — ClickHouse (base `escudo`)

_Generado por `python -m scripts.diccionario_datos` el 2026-12-13 desde `system.columns`; no editar a mano._

PostgreSQL (backend de Persona 1) es la **fuente oficial** de saldos, asignaciones, facturas, pagos y auditoría; su
diccionario está en sus migraciones (`database/migrations`). ClickHouse guarda históricos, resultados de modelos e
indicadores; **nunca** decide una transacción.

**Clases de dato** (ver [proteccion_datos.md](proteccion_datos.md)): `PUBLICO` fuente abierta sin personas naturales ·
`SEUDONIMIZADO` identificadores como huella · `INTERNO` operación de la plataforma sin datos personales ·
`RESTRINGIDO` puede contener datos personales, acceso solo técnico.

## Glosario de columnas recurrentes

| Columna | Significado |
|---|---|
| `nit_proveedor` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `nit_huella` | SHA-256 de `escudo:{nit}`: permite cruzar sin exponer el NIT. |
| `usuario_huella` | SHA-256 de `escudo-outbox:{usuario_id}`. |
| `cod_dane` | Código DIVIPOLA de 5 dígitos (municipio). |
| `precio_base_real` | Precio por unidad base en pesos constantes de la fecha de corte del IPC. |
| `estado` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `efecto_motor` | NINGUNO · AVISO · REVISION. Los modelos nunca bloquean. |
| `es_demo` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `valor_cop` | Pesos colombianos corrientes, salvo que la columna diga `_real`. |
| `calculado_en` | Momento del cálculo (UTC). |
| `cargado_en` | Momento de la carga a ClickHouse. |
| `registro` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `evidencia` | JSON con los IDs de las filas de PostgreSQL que sustentan el valor. |
| `calculo` | JSON con los insumos del cálculo (precio, límite, cantidad, disponible…). |

## Resumen de tablas

| Tabla | Clase | Filas | Grano | Origen | Descripción |
|---|---|---:|---|---|---|
| `raw_dane_municipios` | PUBLICO | 2,244 | 1 fila por municipio | Croma DANE | Censo 2018 e IPM municipal. |
| `raw_eventos_outbox` | RESTRINGIDO | 45 | 1 fila por event_id (ReplacingMergeTree) | PostgreSQL `escudo.outbox` (backend, Persona 1) | Aterrizaje de eventos del backend (`npm run sync:events`, DDL en database/clickhouse/): payload completo, incluye `usuario_id`. Acceso solo técnico; los tableros usan processed_eventos_outbox. |
| `raw_ipc` | PUBLICO | 406 | 1 fila por mes y serie | Croma BanRep | IPC total y de alimentos (deflactor). |
| `raw_proveedores_registro` | PUBLICO | 10,214 | 1 fila por proveedor | datos.gov.co qmzu-gj57 | Proveedores registrados en SECOP II (sin contacto ni representantes). |
| `raw_rues` | PUBLICO | 40 | 1 fila por NIT consultado | Croma RUES | Consulta RUES por NIT (matrícula, renovación, CIIU, financieros). |
| `raw_secop_cali` | PUBLICO | 7,038 | 1 fila por contrato | datos.gov.co f789-7hwg, jbjy-vk9h; Croma | Contratos de Cali (SECOP I y II, datos.gov.co) de 2010–2011, 2020–2022 y 2026. |
| `raw_secop_contratos` | PUBLICO | 15,080 | 1 fila por contrato | Croma `secop_contratos_emergencia` | Contratos de emergencia SECOP I/II vía Croma, registro original sin datos de personas naturales. |
| `raw_secop_sanciones` | PUBLICO | 1,574 | 1 fila por sanción | Croma `secop_sanciones` | Multas y sanciones a contratistas. |
| `raw_tvec_items` | PUBLICO | 110,910 | 1 fila por ítem | datos.gov.co 3hdv-smhz | Ítems de órdenes de la Tienda Virtual del Estado (precio unitario por producto). |
| `raw_tvec_ordenes` | PUBLICO | 34,582 | 1 fila por orden | datos.gov.co rgxm-mmea | Órdenes de compra de la TVEC (entidad, proveedor, fecha, total). |
| `processed_asignaciones` | INTERNO | 8 | 1 fila por asignación | PostgreSQL | Asignaciones con su solicitud (monto vigente = aprobado − cancelado). |
| `processed_contratos` | PUBLICO | 21,989 | 1 fila por contrato | raw_secop_* | Contratos limpios: NIT normalizado, modalidad homologada, UNSPSC, valores en pesos reales, territorio DIVIPOLA. |
| `processed_dim_municipios` | INTERNO | 8 | 1 fila por municipio | PostgreSQL | Dimensión municipio de la emergencia. |
| `processed_dim_productos` | INTERNO | 10 | 1 fila por producto | PostgreSQL | Dimensión producto con su código de catálogo del Modelo 1. |
| `processed_dim_proveedores` | SEUDONIMIZADO | 21 | 1 fila por proveedor | PostgreSQL + Modelo 2 | Dimensión proveedor: tamaño, nivel del Modelo 2 y NIT como huella. |
| `processed_dim_rubros` | INTERNO | 7 | 1 fila por rubro | PostgreSQL `v_presupuesto_rubros` | Dimensión rubro con estado presupuestal actual (ABIERTO, RESERVADO, EXCEDIDO…). |
| `processed_eventos_outbox` | SEUDONIMIZADO | 45 | 1 fila por event_id (ReplacingMergeTree) | raw_eventos_outbox → scripts/consumir_outbox | Eventos del backend MINIMIZADOS: `usuario_id` → `usuario_huella`; sin justificaciones, soportes ni contacto. |
| `processed_ipc` | PUBLICO | 203 | 1 fila por mes | raw_ipc | Índices de precios mensuales. |
| `processed_municipios` | PUBLICO | 1,122 | 1 fila por municipio | raw_dane_municipios | Municipios con población, IPM y privaciones (DANE). |
| `processed_necesidades` | INTERNO | 40 | 1 fila por necesidad | PostgreSQL | Necesidades territoriales registradas. |
| `processed_precios` | PUBLICO | 41,740 | 1 fila por ítem | raw_tvec_*, raw_secop_cali | Precios unitarios TVEC/SECOP normalizados a unidad base y deflactados. |
| `processed_proveedores` | PUBLICO | 12,764 | 1 fila por NIT | raw_* | Perfil del proveedor: historial SECOP/TVEC, RUES, sanciones. |
| `processed_recibidos` | INTERNO | 6 | 1 fila por recibido | PostgreSQL | Constancias de recibido y su estado de validación. |
| `processed_referencia_precios` | PUBLICO | 1,247 | 1 fila por producto × territorio | processed_precios | Referencias IQR por producto y territorio (municipio → departamento → nacional). |
| `processed_sanciones` | PUBLICO | 1,574 | 1 fila por sanción | raw_secop_sanciones | Sanciones limpias con NIT normalizado. |
| `processed_solicitudes` | INTERNO | 10 | 1 fila por evento | processed_eventos_outbox | Decisiones de solicitudes desde los eventos (incluye evaluaciones sin reserva). |
| `processed_solicitudes_estado` | INTERNO | 35 | 1 fila por solicitud | PostgreSQL `escudo.solicitudes` | Estado actual de cada solicitud con la señal de precio del Modelo 1 (para impacto). |
| `results_ahorro_evidencia` | INTERNO | 2 | 1 fila por ahorro | foto PostgreSQL | Cada ahorro demostrable con su cálculo y los IDs de evidencia (sin evidencia no hay ahorro). |
| `results_cobertura` | INTERNO | 40 | 1 fila por necesidad | foto PostgreSQL | Cobertura por necesidad: asignada y recibida validada frente a la necesidad. |
| `results_distribucion_precios` | PUBLICO | 63,597 | 1 fila por percentil | Modelo 1 | Percentiles de precio real por producto y territorio (Laboratorio). |
| `results_equidad` | INTERNO | 78 | 1 fila por dimensión × grupo × indicador | foto PostgreSQL + eventos | Brechas territoriales y por tamaño de proveedor (formato largo). |
| `results_impacto` | PUBLICO | 31 | 1 fila por indicador | Modelos 1 y 2 | Cifras de escala del análisis histórico (docs/impacto.md). |
| `results_impacto_monetario` | INTERNO | 132 | 1 fila por emergencia × dimensión × grupo × indicador | foto PostgreSQL | Embudo del gasto con controles y valores observados, retenidos, bloqueados y ahorrados (COP). |
| `results_indicadores_region` | PUBLICO | 33 | 1 fila por departamento | Modelos 1 y 2 | Indicadores por departamento: contratos, proveedores ALTO, precios marcados, exceso estimado. |
| `results_metricas` | PUBLICO | 291 | 1 fila por modelo × métrica | entrenamiento | Métricas de evaluación de los modelos por versión. |
| `results_precios_cali` | PUBLICO | 503 | 1 fila por compra | Modelo 1 | Compras de Cali evaluadas por el Modelo 1 (IQR + GB P95) con estado y efecto en el motor. |
| `results_proveedores` | PUBLICO | 12,447 | 1 fila por NIT | Modelo 2 | Proveedores evaluados por el Modelo 2 (Isolation Forest): percentil por segmento, nivel y explicación. |

## Capa raw — registro original para trazabilidad

### `raw_dane_municipios`

Censo 2018 e IPM municipal.

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_eventos_outbox`

Aterrizaje de eventos del backend (`npm run sync:events`, DDL en database/clickhouse/): payload completo, incluye `usuario_id`. Acceso solo técnico; los tableros usan processed_eventos_outbox.

| Columna | Tipo | Nota |
|---|---|---|
| `event_id` | `UUID` |  |
| `tipo_evento` | `LowCardinality(String)` |  |
| `entidad` | `LowCardinality(String)` |  |
| `entidad_id` | `UUID` |  |
| `emergencia_id` | `Nullable(UUID)` |  |
| `payload` | `String` |  |
| `creado_en` | `DateTime64(3, 'UTC')` |  |
| `recibido_en` | `DateTime64(3, 'UTC')` |  |

### `raw_ipc`

IPC total y de alimentos (deflactor).

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_proveedores_registro`

Proveedores registrados en SECOP II (sin contacto ni representantes).

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_rues`

Consulta RUES por NIT (matrícula, renovación, CIIU, financieros).

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_secop_cali`

Contratos de Cali (SECOP I y II, datos.gov.co) de 2010–2011, 2020–2022 y 2026.

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_secop_contratos`

Contratos de emergencia SECOP I/II vía Croma, registro original sin datos de personas naturales.

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_secop_sanciones`

Multas y sanciones a contratistas.

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_tvec_items`

Ítems de órdenes de la Tienda Virtual del Estado (precio unitario por producto).

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `raw_tvec_ordenes`

Órdenes de compra de la TVEC (entidad, proveedor, fecha, total).

| Columna | Tipo | Nota |
|---|---|---|
| `id_registro` | `String` |  |
| `archivo` | `String` |  |
| `registro` | `String` | JSON del registro original de la fuente, sin campos de personas naturales. |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

## Capa processed — datos limpios y dimensiones

### `processed_asignaciones`

Asignaciones con su solicitud (monto vigente = aprobado − cancelado).

| Columna | Tipo | Nota |
|---|---|---|
| `asignacion_id` | `String` |  |
| `solicitud_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `proveedor_id` | `String` |  |
| `monto_aprobado` | `Nullable(Float64)` |  |
| `monto_cancelado` | `Nullable(Float64)` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `fecha_aprobacion` | `Nullable(Date32)` |  |
| `necesidad_id` | `String` |  |
| `municipio_id` | `String` |  |
| `rubro_id` | `String` |  |
| `producto_id` | `String` |  |
| `actor_id` | `String` |  |
| `cantidad` | `Nullable(Float64)` |  |
| `precio_unitario` | `Nullable(Float64)` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_contratos`

Contratos limpios: NIT normalizado, modalidad homologada, UNSPSC, valores en pesos reales, territorio DIVIPOLA.

| Columna | Tipo | Nota |
|---|---|---|
| `id_contrato` | `String` |  |
| `plataforma` | `String` |  |
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `dv_proveedor` | `String` |  |
| `proveedor` | `String` |  |
| `entidad_nit` | `String` |  |
| `entidad` | `String` |  |
| `proveedor_es_pyme` | `Nullable(UInt8)` |  |
| `proveedor_tamano` | `String` |  |
| `objeto` | `String` |  |
| `modalidad_original` | `String` |  |
| `modalidad` | `String` |  |
| `tipo_contrato` | `String` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `unspsc_segmento` | `String` |  |
| `unspsc_familia` | `String` |  |
| `unspsc_clase` | `String` |  |
| `unspsc_producto` | `String` |  |
| `fecha_firma` | `Nullable(Date32)` |  |
| `fecha_inicio` | `Nullable(Date32)` |  |
| `fecha_fin` | `Nullable(Date32)` |  |
| `valor` | `Nullable(Float64)` |  |
| `valor_adiciones` | `Nullable(Float64)` |  |
| `valor_total` | `Nullable(Float64)` |  |
| `valor_pagado` | `Nullable(Float64)` |  |
| `duracion_dias` | `Nullable(Float64)` |  |
| `departamento_original` | `String` |  |
| `municipio_original` | `String` |  |
| `cod_dane` | `String` | Código DIVIPOLA de 5 dígitos (municipio). |
| `cod_departamento` | `String` |  |
| `valor_real` | `Nullable(Float64)` |  |
| `consultas` | `String` |  |
| `fuente_descarga` | `String` |  |
| `url` | `String` |  |
| `posible_duplicado` | `UInt8` |  |
| `fechas_inconsistentes` | `UInt8` |  |
| `en_alcance_cali` | `UInt8` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_dim_municipios`

Dimensión municipio de la emergencia.

| Columna | Tipo | Nota |
|---|---|---|
| `municipio_id` | `String` |  |
| `nombre` | `String` |  |
| `departamento` | `String` |  |
| `poblacion` | `String` |  |
| `ipm` | `String` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_dim_productos`

Dimensión producto con su código de catálogo del Modelo 1.

| Columna | Tipo | Nota |
|---|---|---|
| `producto_id` | `String` |  |
| `codigo` | `String` |  |
| `nombre` | `String` |  |
| `unidad_medida` | `String` |  |
| `unspsc` | `String` |  |
| `codigo_catalogo` | `String` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_dim_proveedores`

Dimensión proveedor: tamaño, nivel del Modelo 2 y NIT como huella.

| Columna | Tipo | Nota |
|---|---|---|
| `proveedor_id` | `String` |  |
| `tamano` | `String` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `nivel_modelo2` | `String` |  |
| `nit_huella` | `String` | SHA-256 de `escudo:{nit}`: permite cruzar sin exponer el NIT. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_dim_rubros`

Dimensión rubro con estado presupuestal actual (ABIERTO, RESERVADO, EXCEDIDO…).

| Columna | Tipo | Nota |
|---|---|---|
| `rubro_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `rubro_codigo` | `String` |  |
| `rubro_nombre` | `String` |  |
| `es_reserva` | `UInt8` |  |
| `activo` | `UInt8` |  |
| `estado_rubro` | `String` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_eventos_outbox`

Eventos del backend MINIMIZADOS: `usuario_id` → `usuario_huella`; sin justificaciones, soportes ni contacto.

| Columna | Tipo | Nota |
|---|---|---|
| `event_id` | `UUID` |  |
| `tipo_evento` | `LowCardinality(String)` |  |
| `entidad` | `LowCardinality(String)` |  |
| `entidad_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `correlation_id` | `String` |  |
| `usuario_huella` | `String` | SHA-256 de `escudo-outbox:{usuario_id}`. |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `version_payload` | `UInt16` |  |
| `creado_en` | `DateTime64(3, 'UTC')` |  |
| `payload` | `String` |  |
| `ingerido_en` | `DateTime64(3, 'UTC')` |  |

### `processed_ipc`

Índices de precios mensuales.

| Columna | Tipo | Nota |
|---|---|---|
| `periodo` | `String` |  |
| `ipc_total` | `Nullable(Float64)` |  |
| `ipc_alimentos` | `Nullable(Float64)` |  |
| `fuente` | `String` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_municipios`

Municipios con población, IPM y privaciones (DANE).

| Columna | Tipo | Nota |
|---|---|---|
| `cod_dane` | `String` | Código DIVIPOLA de 5 dígitos (municipio). |
| `nombre` | `String` |  |
| `cod_departamento` | `String` |  |
| `departamento` | `String` |  |
| `latitud` | `Nullable(Float64)` |  |
| `longitud` | `Nullable(Float64)` |  |
| `area_km2` | `Nullable(Float64)` |  |
| `poblacion_2018` | `Nullable(Int64)` |  |
| `hogares` | `Nullable(Int64)` |  |
| `viviendas_sin_agua` | `Nullable(Int64)` |  |
| `viviendas_sin_alcantarillado` | `Nullable(Int64)` |  |
| `viviendas_sin_energia` | `Nullable(Int64)` |  |
| `ipm` | `Nullable(Float64)` |  |
| `ipm_urbano` | `Nullable(Float64)` |  |
| `ipm_rural` | `Nullable(Float64)` |  |
| `priv_illiteracy` | `Nullable(Float64)` |  |
| `priv_low_educational_attainment` | `Nullable(Float64)` |  |
| `priv_early_childhood_care_barriers` | `Nullable(Float64)` |  |
| `priv_health_access_barriers` | `Nullable(Float64)` |  |
| `priv_economic_dependency` | `Nullable(Float64)` |  |
| `priv_critical_overcrowding` | `Nullable(Float64)` |  |
| `priv_inadequate_sanitation` | `Nullable(Float64)` |  |
| `priv_school_non_attendance` | `Nullable(Float64)` |  |
| `priv_inadequate_wall_materials` | `Nullable(Float64)` |  |
| `priv_inadequate_floor_materials` | `Nullable(Float64)` |  |
| `priv_school_lag` | `Nullable(Float64)` |  |
| `priv_no_improved_water_source` | `Nullable(Float64)` |  |
| `priv_no_health_insurance` | `Nullable(Float64)` |  |
| `priv_child_labour` | `Nullable(Float64)` |  |
| `priv_informal_work` | `Nullable(Float64)` |  |
| `fuente` | `String` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_necesidades`

Necesidades territoriales registradas.

| Columna | Tipo | Nota |
|---|---|---|
| `necesidad_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `municipio_id` | `String` |  |
| `rubro_id` | `String` |  |
| `producto_id` | `String` |  |
| `periodo_inicio` | `Nullable(Date32)` |  |
| `periodo_fin` | `Nullable(Date32)` |  |
| `cantidad_necesaria` | `Nullable(Float64)` |  |
| `nivel_afectacion` | `Nullable(Float64)` |  |
| `urgencia` | `Nullable(Int64)` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_precios`

Precios unitarios TVEC/SECOP normalizados a unidad base y deflactados.

| Columna | Tipo | Nota |
|---|---|---|
| `fuente` | `String` |  |
| `id_origen` | `String` |  |
| `fecha` | `Nullable(Date32)` |  |
| `entidad` | `String` |  |
| `entidad_nit` | `String` |  |
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `proveedor` | `String` |  |
| `producto_original` | `String` |  |
| `producto_normalizado` | `String` |  |
| `rubro` | `String` |  |
| `unidad_original` | `String` |  |
| `unidad_base` | `String` |  |
| `variante_catalogo` | `String` |  |
| `grupo_comparacion` | `String` |  |
| `unidad_comparacion` | `String` |  |
| `factor_conversion` | `Nullable(Float64)` |  |
| `regla_presentacion` | `String` |  |
| `cantidad` | `Nullable(Float64)` |  |
| `precio_unitario` | `Nullable(Float64)` |  |
| `precio_base` | `Nullable(Float64)` |  |
| `precio_base_real` | `Nullable(Float64)` | Precio por unidad base en pesos constantes de la fecha de corte del IPC. |
| `departamento` | `String` |  |
| `cod_departamento` | `String` |  |
| `municipio` | `String` |  |
| `cod_dane` | `String` | Código DIVIPOLA de 5 dígitos (municipio). |
| `valido_para_referencia` | `UInt8` |  |
| `posible_error_unidad` | `UInt8` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_proveedores`

Perfil del proveedor: historial SECOP/TVEC, RUES, sanciones.

| Columna | Tipo | Nota |
|---|---|---|
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `proveedor` | `String` |  |
| `n_contratos_secop` | `Nullable(Float64)` |  |
| `valor_real_secop` | `Nullable(Float64)` |  |
| `es_pyme_secop` | `Nullable(UInt8)` |  |
| `n_items_tvec` | `Nullable(Float64)` |  |
| `fecha_registro_secop` | `Nullable(Date32)` |  |
| `antiguedad_secop_anios` | `Nullable(Float64)` |  |
| `tipo_empresa` | `String` |  |
| `es_pyme` | `Nullable(UInt8)` |  |
| `categoria_principal` | `String` |  |
| `rues_encontrado` | `Nullable(UInt8)` |  |
| `rues_razon_social_rues` | `String` |  |
| `rues_estado_matricula` | `String` |  |
| `rues_fecha_matricula` | `Nullable(Date32)` |  |
| `rues_antiguedad_anios` | `Nullable(Float64)` |  |
| `rues_ultimo_anio_renovado` | `Nullable(Float64)` |  |
| `rues_renovacion_al_dia` | `Nullable(UInt8)` |  |
| `rues_organizacion_juridica` | `String` |  |
| `rues_tipo_sociedad` | `String` |  |
| `rues_ciiu_principal` | `String` |  |
| `rues_ciiu_descripcion` | `String` |  |
| `rues_camara` | `String` |  |
| `rues_fecha_cancelacion` | `String` |  |
| `rues_anio_financiero` | `String` |  |
| `rues_activos_totales` | `Nullable(Float64)` |  |
| `rues_ingresos_ordinarios` | `Nullable(Float64)` |  |
| `rues_fuente` | `String` |  |
| `sancionado_secop` | `UInt8` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_recibidos`

Constancias de recibido y su estado de validación.

| Columna | Tipo | Nota |
|---|---|---|
| `recibido_id` | `String` |  |
| `asignacion_id` | `String` |  |
| `factura_id` | `String` |  |
| `cantidad_recibida` | `Nullable(Float64)` |  |
| `fecha_recibido` | `Nullable(Date32)` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_referencia_precios`

Referencias IQR por producto y territorio (municipio → departamento → nacional).

| Columna | Tipo | Nota |
|---|---|---|
| `nivel` | `String` |  |
| `territorio` | `String` |  |
| `producto` | `String` |  |
| `grupo_comparacion` | `String` |  |
| `unidad` | `String` |  |
| `n` | `Nullable(Int64)` |  |
| `mediana` | `Nullable(Float64)` |  |
| `q1` | `Nullable(Float64)` |  |
| `q3` | `Nullable(Float64)` |  |
| `p95` | `Nullable(Float64)` |  |
| `iqr` | `Nullable(Float64)` |  |
| `limite_superior` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_sanciones`

Sanciones limpias con NIT normalizado.

| Columna | Tipo | Nota |
|---|---|---|
| `id` | `String` |  |
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `proveedor` | `String` |  |
| `entidad` | `String` |  |
| `entidad_nit` | `String` |  |
| `municipio_original` | `String` |  |
| `resolucion` | `String` |  |
| `numero_contrato` | `String` |  |
| `valor` | `Nullable(Float64)` |  |
| `fecha_publicacion` | `Nullable(Date32)` |  |
| `fecha_firmeza` | `Nullable(Date32)` |  |
| `anio` | `Nullable(Int64)` |  |
| `url` | `String` |  |
| `cod_dane` | `String` | Código DIVIPOLA de 5 dígitos (municipio). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_solicitudes`

Decisiones de solicitudes desde los eventos (incluye evaluaciones sin reserva).

| Columna | Tipo | Nota |
|---|---|---|
| `event_id` | `String` |  |
| `tipo_evento` | `String` |  |
| `tipo` | `String` |  |
| `solicitud_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `resultado_presupuestal` | `String` |  |
| `motivos` | `String` |  |
| `municipio_id` | `String` |  |
| `proveedor_id` | `String` |  |
| `rubro_id` | `String` |  |
| `producto_id` | `String` |  |
| `actor_id` | `String` |  |
| `cantidad` | `Nullable(Float64)` |  |
| `precio_unitario` | `Nullable(Float64)` |  |
| `monto_total` | `Nullable(Float64)` |  |
| `controles_estadisticos` | `String` |  |
| `riesgo_integral` | `String` |  |
| `senales_modelos` | `String` |  |
| `creado_en` | `Nullable(DateTime64(3))` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `processed_solicitudes_estado`

Estado actual de cada solicitud con la señal de precio del Modelo 1 (para impacto).

| Columna | Tipo | Nota |
|---|---|---|
| `solicitud_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `municipio_id` | `String` |  |
| `rubro_id` | `String` |  |
| `proveedor_id` | `String` |  |
| `cantidad` | `Nullable(Float64)` |  |
| `precio_unitario` | `Nullable(Float64)` |  |
| `monto_total` | `Nullable(Float64)` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `riesgo_integral` | `String` |  |
| `precio_estado` | `String` |  |
| `precio_efecto` | `String` |  |
| `precio_limite_superior` | `Nullable(Float64)` |  |
| `precio_referencia` | `Nullable(Float64)` |  |
| `precio_observaciones` | `Nullable(Float64)` |  |
| `precio_version` | `String` |  |
| `proveedor_efecto` | `String` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

## Capa results — salidas de modelos e indicadores

### `results_ahorro_evidencia`

Cada ahorro demostrable con su cálculo y los IDs de evidencia (sin evidencia no hay ahorro).

| Columna | Tipo | Nota |
|---|---|---|
| `emergencia_id` | `String` |  |
| `tipo_ahorro` | `String` |  |
| `entidad` | `String` |  |
| `entidad_id` | `String` |  |
| `valor_cop` | `Nullable(Float64)` | Pesos colombianos corrientes, salvo que la columna diga `_real`. |
| `calculo` | `String` | JSON con los insumos del cálculo (precio, límite, cantidad, disponible…). |
| `evidencia` | `String` | JSON con los IDs de las filas de PostgreSQL que sustentan el valor. |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_cobertura`

Cobertura por necesidad: asignada y recibida validada frente a la necesidad.

| Columna | Tipo | Nota |
|---|---|---|
| `necesidad_id` | `String` |  |
| `emergencia_id` | `String` |  |
| `municipio_id` | `String` |  |
| `rubro_id` | `String` |  |
| `producto_id` | `String` |  |
| `periodo_inicio` | `Nullable(Date32)` |  |
| `periodo_fin` | `Nullable(Date32)` |  |
| `cantidad_necesaria` | `Nullable(Float64)` |  |
| `nivel_afectacion` | `Nullable(Float64)` |  |
| `urgencia` | `Nullable(Int64)` |  |
| `es_demo` | `UInt8` | 1 = dato sintético de demostración; se excluye de informes reales y entrenamiento. |
| `cantidad_asignada` | `Nullable(Float64)` |  |
| `cantidad_recibida_validada` | `Nullable(Float64)` |  |
| `asignaciones` | `Nullable(Float64)` |  |
| `cobertura_asignada` | `Nullable(Float64)` |  |
| `cobertura_recibida` | `Nullable(Float64)` |  |
| `brecha_cantidad` | `Nullable(Float64)` |  |
| `municipio` | `String` |  |
| `rubro_codigo` | `String` |  |
| `producto_codigo` | `String` |  |
| `producto` | `String` |  |
| `unidad_medida` | `String` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_distribucion_precios`

Percentiles de precio real por producto y territorio (Laboratorio).

| Columna | Tipo | Nota |
|---|---|---|
| `nivel` | `String` |  |
| `territorio` | `String` |  |
| `producto` | `String` |  |
| `grupo_comparacion` | `String` |  |
| `unidad` | `String` |  |
| `percentil` | `Nullable(Float64)` |  |
| `precio_real` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_equidad`

Brechas territoriales y por tamaño de proveedor (formato largo).

| Columna | Tipo | Nota |
|---|---|---|
| `emergencia_id` | `String` |  |
| `dimension` | `String` |  |
| `grupo` | `String` |  |
| `indicador` | `String` |  |
| `valor` | `Nullable(Float64)` |  |
| `n` | `Nullable(Int64)` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_impacto`

Cifras de escala del análisis histórico (docs/impacto.md).

| Columna | Tipo | Nota |
|---|---|---|
| `seccion` | `String` |  |
| `indicador` | `String` |  |
| `valor` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_impacto_monetario`

Embudo del gasto con controles y valores observados, retenidos, bloqueados y ahorrados (COP).

| Columna | Tipo | Nota |
|---|---|---|
| `emergencia_id` | `String` |  |
| `dimension` | `String` |  |
| `grupo` | `String` |  |
| `indicador` | `String` |  |
| `valor_cop` | `Nullable(Float64)` | Pesos colombianos corrientes, salvo que la columna diga `_real`. |
| `n` | `Nullable(Int64)` |  |
| `definicion` | `String` |  |
| `calculado_en` | `Nullable(DateTime64(3))` | Momento del cálculo (UTC). |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_indicadores_region`

Indicadores por departamento: contratos, proveedores ALTO, precios marcados, exceso estimado.

| Columna | Tipo | Nota |
|---|---|---|
| `cod_departamento` | `String` |  |
| `departamento` | `String` |  |
| `poblacion_2018` | `Nullable(Int64)` |  |
| `ipm_ponderado` | `Nullable(Float64)` |  |
| `contratos_emergencia` | `Nullable(Int64)` |  |
| `valor_real_cop` | `Nullable(Float64)` |  |
| `proveedores` | `Nullable(Int64)` |  |
| `pct_contratos_proveedor_alto` | `Nullable(Float64)` |  |
| `valor_real_proveedor_alto_cop` | `Nullable(Float64)` |  |
| `compras_tvec_2025_2026` | `Nullable(Int64)` |  |
| `pct_precio_marcado` | `Nullable(Float64)` |  |
| `pct_precio_revision` | `Nullable(Float64)` |  |
| `exceso_estimado_cop` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_metricas`

Métricas de evaluación de los modelos por versión.

| Columna | Tipo | Nota |
|---|---|---|
| `modelo` | `String` |  |
| `version` | `String` |  |
| `ambito` | `String` |  |
| `metrica` | `String` |  |
| `valor` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_precios_cali`

Compras de Cali evaluadas por el Modelo 1 (IQR + GB P95) con estado y efecto en el motor.

| Columna | Tipo | Nota |
|---|---|---|
| `fuente` | `String` |  |
| `id_origen` | `String` |  |
| `fecha` | `Nullable(Date32)` |  |
| `entidad` | `String` |  |
| `entidad_nit` | `String` |  |
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `proveedor` | `String` |  |
| `producto_original` | `String` |  |
| `producto_normalizado` | `String` |  |
| `rubro` | `String` |  |
| `unidad_original` | `String` |  |
| `unidad_base` | `String` |  |
| `variante_catalogo` | `String` |  |
| `grupo_comparacion` | `String` |  |
| `unidad_comparacion` | `String` |  |
| `factor_conversion` | `Nullable(Float64)` |  |
| `regla_presentacion` | `String` |  |
| `cantidad` | `Nullable(Float64)` |  |
| `precio_unitario` | `Nullable(Float64)` |  |
| `precio_base` | `Nullable(Float64)` |  |
| `precio_base_real` | `Nullable(Float64)` | Precio por unidad base en pesos constantes de la fecha de corte del IPC. |
| `departamento` | `String` |  |
| `cod_departamento` | `String` |  |
| `municipio` | `String` |  |
| `cod_dane` | `String` | Código DIVIPOLA de 5 dígitos (municipio). |
| `valido_para_referencia` | `UInt8` |  |
| `posible_error_unidad` | `UInt8` |  |
| `nivel_referencia` | `String` |  |
| `n_referencia` | `Nullable(Float64)` |  |
| `mediana_ref` | `Nullable(Float64)` |  |
| `q3_ref` | `Nullable(Float64)` |  |
| `limite_iqr` | `Nullable(Float64)` |  |
| `alerta_iqr` | `UInt8` |  |
| `sobrecosto_vs_mediana_pct` | `Nullable(Float64)` |  |
| `gb_p05` | `Nullable(Float64)` |  |
| `gb_p50` | `Nullable(Float64)` |  |
| `gb_p95` | `Nullable(Float64)` |  |
| `alerta_gb` | `UInt8` |  |
| `alerta` | `UInt8` |  |
| `consenso` | `UInt8` |  |
| `estado` | `String` | Estado del registro o del modelo; ver el contrato en docs/integracion.md. |
| `efecto_motor` | `String` | NINGUNO · AVISO · REVISION. Los modelos nunca bloquean. |
| `marcada` | `UInt8` |  |
| `exceso_estimado_cop` | `Nullable(Float64)` |  |
| `periodo` | `String` |  |
| `valor_compra_cop` | `Nullable(Float64)` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |

### `results_proveedores`

Proveedores evaluados por el Modelo 2 (Isolation Forest): percentil por segmento, nivel y explicación.

| Columna | Tipo | Nota |
|---|---|---|
| `nit_proveedor` | `String` | NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`. |
| `n_contratos` | `Nullable(Int64)` |  |
| `valor_total` | `Nullable(Float64)` |  |
| `valor_mediano` | `Nullable(Float64)` |  |
| `valor_maximo` | `Nullable(Float64)` |  |
| `n_entidades` | `Nullable(Int64)` |  |
| `n_categorias` | `Nullable(Int64)` |  |
| `hhi_entidades` | `Nullable(Float64)` |  |
| `share_max_contrato` | `Nullable(Float64)` |  |
| `prop_valor_ultimo_anio` | `Nullable(Float64)` |  |
| `antiguedad_dias` | `Nullable(Int64)` |  |
| `prop_directa` | `Nullable(Float64)` |  |
| `primer_contrato` | `Nullable(Date32)` |  |
| `log_valor_total` | `Nullable(Float64)` |  |
| `log_valor_mediano` | `Nullable(Float64)` |  |
| `log_valor_maximo` | `Nullable(Float64)` |  |
| `log_antiguedad_dias` | `Nullable(Float64)` |  |
| `anomaly_score` | `Nullable(Float64)` |  |
| `percentil_global` | `Nullable(Float64)` |  |
| `percentil` | `Nullable(Float64)` |  |
| `segmento` | `String` |  |
| `nivel` | `String` |  |
| `variables_atipicas` | `String` |  |
| `explicacion` | `String` |  |
| `sanciones_previas` | `Nullable(Int64)` |  |
| `es_pyme` | `Nullable(UInt8)` |  |
| `rues_fuente` | `String` |  |
| `proveedor` | `String` |  |
| `version_modelo` | `String` |  |
| `fecha_corte` | `String` |  |
| `cargado_en` | `DateTime` | Momento de la carga a ClickHouse. |
