# Reporte de calidad de datos

_Generado automáticamente por `python -m scripts.ingenieria_datos` el 2026-12-12._
Montos en pesos colombianos (COP). Precios reales en pesos constantes de **2026-11**
(IPC BanRep base dic/2018 = 100; alimentos con IPC de alimentos).

### SECOP I/II — contratos de emergencia (Croma)

**Crudo:** 21,989 filas · 33 columnas · duplicados exactos: **0** · duplicados por `id`: **0**

| Columna | % nulos (incl. 'No definido') |
|---|---|
| `provider_size` | 97.91 % |
| `location` | 66.9 % |
| `paid_value` | 66.76 % |
| `duration_days` | 64.26 % |
| `additions_value` | 64.23 % |
| `legal_rep_document` | 54.5 % |
| `entity_sector` | 43.95 % |
| `process_id` | 35.82 % |

**Después de limpieza:**
- `pct_nit_proveedor_valido`: 99.63
- `pct_nit_con_dv_separado`: 1.26
- `pct_fecha_firma_valida`: 100.0
- `pct_valor_valido`: 99.24
- `pct_municipio_homologado`: 92.71
- `pct_departamento_homologado`: 99.26
- `pct_unspsc_valido`: 97.54
- `posibles_duplicados_secop_i_ii`: 75
- `fechas_fin_antes_de_inicio`: 2
- `modalidades_originales`: 24
- `contratos_en_alcance_cali`: 7139
- `valor_real_base`: 2026-11

**Modalidades homologadas:** {"CONTRATACION_DIRECTA": 14163, "MINIMA_CUANTIA": 3781, "REGIMEN_ESPECIAL": 2982, "SELECCION_ABREVIADA": 795, "OTRA": 126, "LICITACION_PUBLICA": 74, "CONCURSO_MERITOS": 67, "ASOCIACION_PUBLICO_PRIVADA": 1}

### SECOP — sanciones a contratistas (Croma)

**Crudo:** 1,574 filas · 15 columnas · duplicados exactos: **0** · duplicados por `id`: **0**

| Columna | % nulos (incl. 'No definido') |
|---|---|
| `entity_nit` | 31.96 % |
| `value` | 14.93 % |
| `contract_number` | 0.57 % |
| `provider` | 0.32 % |
| `resolution_number` | 0.25 % |
| `provider_document` | 0.25 % |

**Después de limpieza:**
- `pct_nit_valido`: 99.43
- `pct_municipio_homologado`: 95.11
- `proveedores_sancionados_unicos`: 1038

### TVEC — compras por ítem (datos.gov.co 3hdv-smhz)

**Crudo:** 110,910 filas · 12 columnas · duplicados exactos: **2629**

| Columna | % nulos (incl. 'No definido') |
|---|---|
| `provedor` | 16.14 % |
| `nit_proveedor` | 16.14 % |
| `entidad` | 7.48 % |
| `nit_entidad` | 7.48 % |
| `line_total` | 6.46 % |
| `price` | 0.95 % |
| `cdp` | 0.01 % |

**Después de limpieza:**
- `items_descargados`: 110910
- `items_duplicados_exactos_eliminados`: 2629
- `pct_items_con_orden`: 95.0
- `items_clasificados_en_catalogo`: 41740
- `pct_items_clasificados`: 38.55
- `pct_presentacion_detectada`: 87.99
- `pct_validos_para_referencia`: 87.77
- `posibles_errores_de_unidad`: 2187
- `pct_items_acuerdo_marco`: 44.56
- `grupos_de_comparacion_con_referencia`: 79
- `pct_nit_proveedor_valido`: 85.46
- `pct_municipio_homologado`: 83.85
- `pct_departamento_homologado`: 93.76
- `rango_fechas`: ['2014-11-26', '2026-12-01']
- `precio_real_base`: 2026-11

**Ítems por producto:** {"JABON": 5106, "ALCOHOL_ANTISEPTICO": 4929, "TAPABOCAS": 4177, "AZUCAR": 3968, "PAPEL_HIGIENICO": 3721, "AGUA_POTABLE": 3687, "GUANTES": 3599, "GEL_ANTIBACTERIAL": 2234, "PANELA": 1596, "COLCHONETA": 1261, "BOTIQUIN": 1091, "KIT_ASEO": 880, "ACEITE_COCINA": 832, "TAPABOCAS_N95": 710, "LECHE_POLVO": 662, "FRAZADA_COBIJA": 568, "ARROZ": 542, "ATUN": 462, "FRIJOL": 448, "CARPA": 417, "LENTEJA": 306, "TANQUE_AGUA": 302, "HAMACA": 114, "TOLDILLO": 76, "PASTILLA_POTABILIZADORA": 25, "KIT_ALIMENTARIO": 16, "SUERO_ORAL": 11}

**Reglas de presentación:** {"unidad": 14083, "acuerdo_marco_xN": 12815, "peso": 3732, "volumen": 3174, "unidad_x_paquete": 2925, "sin_volumen": 2009, "sin_peso": 1491, "uom_no_comparable": 1319, "acuerdo_marco_sin_n": 192}

### TVEC — órdenes de compra (datos.gov.co rgxm-mmea)

**Crudo:** 34,582 filas · 19 columnas · duplicados exactos: **0** · duplicados por `identificador_de_la_orden`: **0**

| Columna | % nulos (incl. 'No definido') |
|---|---|
| `agregacion` | 68.42 % |
| `actividad_economica_proveedor` | 22.21 % |
| `nit_proveedor` | 22.19 % |
| `sector_de_la_entidad` | 17.4 % |
| `nit_entidad` | 7.76 % |
| `rama_de_la_entidad` | 7.76 % |
| `orden_de_la_entidad` | 7.76 % |
| `departamento` | 7.76 % |

**Después de limpieza:**


### SECOP II — proveedores registrados (datos.gov.co qmzu-gj57)

**Crudo:** 10,214 filas · 15 columnas · duplicados exactos: **0** · duplicados por `nit`: **278**

| Columna | % nulos (incl. 'No definido') |
|---|---|
| `codigo_categoria_principal` | 97.44 % |
| `descripcion_categoria_principal` | 97.44 % |
| `tama_o_entidad` | 72.41 % |
| `municipio` | 41.15 % |
| `ubicacion` | 37.26 % |
| `departamento` | 37.2 % |

**Después de limpieza:**
- `proveedores_unicos`: 9654
- `cuentas_duplicadas_por_nit`: 278
- `pct_con_fecha_registro`: 100.0
- `pct_municipio_homologado`: 58.39

### Dimensión de proveedores (SECOP + TVEC + registro + RUES + sanciones)

- `proveedores`: 12764
- `pct_en_registro_secop_ii`: 75.63
- `pct_con_rues_real`: 0.31
- `sancionados`: 28
- `en_secop_y_tvec`: 45

## Referencia de precios por producto (insumo Modelo 1 · IQR)

Precio por unidad base en pesos constantes; excluye ítems sin presentación y posibles errores de unidad.

| producto                | grupo_comparacion                | unidad       | rubro   |    n | desde      | hasta      |          mediana |               q1 |               q3 |              p95 |              iqr |   limite_superior |
|:------------------------|:---------------------------------|:-------------|:--------|-----:|:-----------|:-----------|-----------------:|-----------------:|-----------------:|-----------------:|-----------------:|------------------:|
| ACEITE_COCINA           | MERCADO_ABIERTO                  | L            | ALIM    |  419 | 2017-02-13 | 2026-11-09 |   8930.33        |   2942.53        |  11624.1         |  22255.9         |   8681.61        |   24646.5         |
| AGUA_POTABLE            | AYS:AGUA POTABLE 1               | UND_CATALOGO | AGUA    |  282 | 2023-03-28 | 2026-12-01 |    824.9         |    452.24        |   1123.96        |   1504.08        |    671.73        |    2131.55        |
| AGUA_POTABLE            | AYS:AGUA POTABLE 2               | UND_CATALOGO | AGUA    |  149 | 2023-03-30 | 2026-11-30 |   1704.82        |   1038.44        |   2008.46        |   2476.18        |    970.02        |    3463.48        |
| AGUA_POTABLE            | AYS:AGUA POTABLE 3               | UND_CATALOGO | AGUA    |   66 | 2023-03-30 | 2026-11-30 |   1818.02        |   1400.36        |   2404.17        |   2846.74        |   1003.81        |    3909.89        |
| AGUA_POTABLE            | AYS:AGUA POTABLE 4               | UND_CATALOGO | AGUA    | 2569 | 2023-03-24 | 2026-12-01 |  17737.9         |  11584.9         |  19628.9         |  30205.4         |   8044.01        |   31694.9         |
| AGUA_POTABLE            | MERCADO_ABIERTO                  | L            | AGUA    |  165 | 2016-04-28 | 2026-10-14 |   3848.76        |    766.3         |   6014.25        |  28834.3         |   5247.95        |   13886.2         |
| ALCOHOL_ANTISEPTICO     | AYS:ALCOHOL INDUSTRIAL 1         | UND_CATALOGO | SALUD   | 2014 | 2023-03-24 | 2026-12-01 |  18009.3         |  11418.2         |  23815.4         |  28564           |  12397.2         |   42411.2         |
| ALCOHOL_ANTISEPTICO     | AYS:ALCOHOL INDUSTRIAL 2         | UND_CATALOGO | SALUD   |  404 | 2023-03-28 | 2026-12-01 |   5961.53        |   3267.23        |   8672.45        |  10311.3         |   5405.22        |   16780.3         |
| ALCOHOL_ANTISEPTICO     | COV:PA-2                         | L            | SALUD   |  663 | 2020-04-03 | 2022-04-11 |      5.19731e+06 |      3.74089e+06 |      5.75845e+06 |      1.16081e+07 |      2.01756e+06 |       8.78478e+06 |
| ALCOHOL_ANTISEPTICO     | MERCADO_ABIERTO                  | L            | SALUD   |  909 | 2014-12-02 | 2026-11-30 |  14730.5         |  12295.2         |  19896.3         |  46663.3         |   7601.18        |   31298.1         |
| ARROZ                   | MERCADO_ABIERTO                  | KG           | ALIM    |  302 | 2017-03-13 | 2026-11-05 |   4262.01        |   3418.45        |   4932.9         |   8108.96        |   1514.45        |    7204.57        |
| ATUN                    | MERCADO_ABIERTO                  | KG           | ALIM    |  313 | 2016-08-19 | 2026-11-18 |  49781.5         |  38569.5         | 111436           | 190825           |  72866.6         |  220736           |
| AZUCAR                  | AYS:AZUCAR 1                     | UND_CATALOGO | ALIM    |  672 | 2023-03-28 | 2026-12-01 |   9492.93        |   7208.37        |  10189.4         |  14261.8         |   2981.01        |   14660.9         |
| AZUCAR                  | AYS:AZUCAR 2                     | UND_CATALOGO | ALIM    |  216 | 2023-12-05 | 2026-12-01 |   8394.72        |   6114.19        |   9097           |  11329.8         |   2982.81        |   13571.2         |
| AZUCAR                  | AYS:AZUCAR 3                     | UND_CATALOGO | ALIM    |   86 | 2023-12-04 | 2026-12-01 |   3610.34        |   3156.63        |   4166.06        |   5406.78        |   1009.43        |    5680.21        |
| AZUCAR                  | AYS:AZUCAR 4                     | UND_CATALOGO | ALIM    |   48 | 2023-12-04 | 2026-11-13 |   3641.79        |   2970.4         |   4050.14        |   6545.59        |   1079.74        |    5669.75        |
| AZUCAR                  | MERCADO_ABIERTO                  | KG           | ALIM    | 1141 | 2015-12-07 | 2026-12-01 |   7064.52        |   5481.75        |   8768.87        |  18434.5         |   3287.12        |   13699.5         |
| BOTIQUIN                | MERCADO_ABIERTO                  | UND          | SALUD   |  995 | 2016-11-02 | 2026-11-27 | 236528           | 122859           | 686214           |      1.48244e+06 | 563356           |       1.53125e+06 |
| CARPA                   | MERCADO_ABIERTO                  | UND          | ALBER   |  386 | 2015-10-28 | 2026-11-30 |      4.03568e+06 |      2.27228e+06 |      6.82215e+06 |      3.62301e+07 |      4.54987e+06 |       1.36469e+07 |
| COLCHONETA              | MERCADO_ABIERTO                  | UND          | ALBER   | 1172 | 2016-04-29 | 2026-12-01 | 230134           | 165573           | 285395           | 404686           | 119822           |  465127           |
| FRAZADA_COBIJA          | MERCADO_ABIERTO                  | UND          | ALBER   |  559 | 2014-11-26 | 2026-12-01 |  51525.1         |  44501.5         |  91652.1         | 180060           |  47150.6         |  162378           |
| FRIJOL                  | MERCADO_ABIERTO                  | KG           | ALIM    |  230 | 2017-04-25 | 2026-11-06 |  17052.6         |  10177           |  24125.8         |  33443.2         |  13948.8         |   45049           |
| GEL_ANTIBACTERIAL       | AYS:GEL ANTIBACTERIAL PARA MANOS | UND_CATALOGO | SALUD   |  616 | 2023-03-27 | 2026-12-01 |  21922           |  12687.3         |  26625.3         |  35001.9         |  13938           |   47532.4         |
| GEL_ANTIBACTERIAL       | COV:PA-18                        | L            | SALUD   |  363 | 2020-04-03 | 2022-03-30 |   7809.44        |   6276.77        |  19280.5         |  23857.8         |  13003.7         |   38786.1         |
| GEL_ANTIBACTERIAL       | MERCADO_ABIERTO                  | L            | SALUD   |  576 | 2015-10-02 | 2026-11-25 |  28159.1         |  19194.2         |  36105.8         |  65546.6         |  16911.6         |   61473.2         |
| GUANTES                 | COV:EPP-13                       | UND          | SALUD   |  280 | 2020-04-06 | 2024-11-21 |  50693.2         |  45614.3         |  66653.2         |  71371.9         |  21038.9         |   98211.6         |
| GUANTES                 | COV:EPP-14                       | UND          | SALUD   |  600 | 2020-04-24 | 2022-06-29 |  74043.3         |  64560.8         |  81136.9         |  87933.7         |  16576.1         |  106001           |
| GUANTES                 | MERCADO_ABIERTO                  | UND          | SALUD   | 2218 | 2015-11-03 | 2026-12-01 |  16891.6         |   1278.71        |  38155.1         |  99807.7         |  36876.4         |   93469.7         |
| HAMACA                  | MERCADO_ABIERTO                  | UND          | ALBER   |  104 | 2016-03-04 | 2026-11-30 | 215948           | 182705           | 249292           | 326637           |  66587.7         |  349174           |
| JABON                   | AYS:JABON ABRASIVO               | UND          | AGUA    |  481 | 2023-03-28 | 2026-12-01 |   3436.68        |   3373           |   3729.71        |   4595.45        |    356.71        |    4264.78        |
| JABON                   | AYS:JABON DE TOCADOR 1           | UND          | AGUA    |   58 | 2023-03-28 | 2026-11-30 |   3000.31        |   2626.55        |   3237.26        |   3413.84        |    610.71        |    4153.33        |
| JABON                   | AYS:JABON DE TOCADOR 2           | UND          | AGUA    |   49 | 2024-10-11 | 2026-11-30 |  29223           |   8782.59        |  43381.7         |  56169.5         |  34599.1         |   95280.3         |
| JABON                   | AYS:JABON EN BARRA               | UND          | AGUA    |  192 | 2023-12-04 | 2026-12-01 |   2662.13        |   1965.33        |   3278           |   3689.22        |   1312.67        |    5247.01        |
| JABON                   | AYS:JABON EN BARRA AZUL          | UND          | AGUA    |  337 | 2023-03-31 | 2026-12-01 |   2857           |   2473.33        |   3015.91        |   3557.29        |    542.58        |    3829.78        |
| JABON                   | AYS:JABON NEUTRO PARA PISOS 1    | UND          | AGUA    |  226 | 2023-03-31 | 2026-12-01 |   8513           |   5993.75        |  11294           |  11917.6         |   5300.25        |   19244.4         |
| JABON                   | AYS:JABON NEUTRO PARA PISOS 2    | UND          | AGUA    |   49 | 2023-12-04 | 2026-11-18 |  53756.2         |  27393.5         |  55382           |  57952.4         |  27988.5         |   97364.8         |
| JABON                   | COV:PA-35                        | UND          | AGUA    |   30 | 2020-05-11 | 2022-03-31 |  52814.8         |  40906.8         |  62458.5         |  69964.7         |  21551.7         |   94786.1         |
| JABON                   | COV:PA-37                        | UND          | AGUA    |   19 | 2020-04-08 | 2022-02-25 |  54756.6         |  53328.1         |  68162.8         |  75857.1         |  14834.7         |   90414.9         |
| JABON                   | MERCADO_ABIERTO                  | UND          | AGUA    | 3501 | 2014-12-02 | 2026-12-01 |   9903.59        |   4391.3         |  28038.2         | 140470           |  23646.9         |   63508.6         |
| KIT_ALIMENTARIO         | MERCADO_ABIERTO                  | UND          | ALIM    |   10 | 2018-11-28 | 2026-10-06 | 158896           | 110457           | 306680           | 340873           | 196223           |  601014           |
| KIT_ASEO                | MERCADO_ABIERTO                  | UND          | AGUA    |  876 | 2015-08-06 | 2026-12-01 |  24993.7         |  21451.3         |  29633           |  45059.1         |   8181.73        |   41905.6         |
| LECHE_POLVO             | MERCADO_ABIERTO                  | KG           | ALIM    |  494 | 2017-12-19 | 2026-11-12 |  40674.9         |  36458.3         |  45819.5         |  67326.9         |   9361.19        |   59861.3         |
| LENTEJA                 | MERCADO_ABIERTO                  | KG           | ALIM    |   77 | 2017-04-25 | 2026-11-05 |   7207.94        |   2260.26        |   8878.25        |  10439.5         |   6617.99        |   18805.2         |
| PANELA                  | AYS:PANELA                       | UND_CATALOGO | ALIM    |  854 | 2023-03-28 | 2026-12-01 |   7812.96        |   4299.79        |  10592.5         |  12777.6         |   6292.76        |   20031.7         |
| PANELA                  | AYS:PANELA PULVERIZADA 1         | UND_CATALOGO | ALIM    |   45 | 2025-08-11 | 2026-09-14 |   5740.55        |   5035.2         |   5864.89        |  12391.4         |    829.68        |    7109.41        |
| PANELA                  | AYS:PANELA PULVERIZADA 6         | UND_CATALOGO | ALIM    |   20 | 2025-09-18 | 2026-12-01 |   9458.1         |   8557.52        |  10128.6         |  13438           |   1571.09        |   12485.2         |
| PANELA                  | AYS:PANELA SABORIZADA 1          | UND_CATALOGO | ALIM    |   45 | 2025-09-05 | 2026-11-27 |  14498           |  13378           |  22577.9         |  23736.7         |   9199.93        |   36377.8         |
| PANELA                  | AYS:PANELA SABORIZADA 2          | UND_CATALOGO | ALIM    |   41 | 2025-08-26 | 2026-11-06 |   6762.54        |   6685.66        |   7107.43        |   9474.83        |    421.77        |    7740.09        |
| PANELA                  | MERCADO_ABIERTO                  | KG           | ALIM    |  156 | 2018-04-12 | 2026-11-10 |  10728.8         |   9225.55        |  14597.7         |  27707.6         |   5372.19        |   22656           |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 1            | UND          | AGUA    |  496 | 2023-03-28 | 2026-12-01 |   2111           |   1390.45        |   2245.11        |   2760           |    854.66        |    3527.1         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 2            | UND          | AGUA    |  145 | 2023-12-04 | 2026-11-30 |  11687.8         |   7201.99        |  13160.3         |  16533           |   5958.33        |   22097.8         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 3            | UND          | AGUA    |  292 | 2023-03-28 | 2026-12-01 |  19261           |  14969.4         |  20420           |  58966.2         |   5450.56        |   28595.8         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 4            | UND          | AGUA    |  357 | 2023-12-04 | 2026-12-01 |  12791           |   8701.22        |  13852           |  17285.8         |   5150.75        |   21578.1         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 5            | UND          | AGUA    |  227 | 2023-09-08 | 2026-12-01 |  23011           |  15148.7         |  23517.9         |  51591.1         |   8369.2         |   36071.7         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 6            | UND          | AGUA    |   21 | 2025-09-05 | 2026-12-01 |   7971.58        |   6707.57        |  11168.7         |  11630           |   4461.1         |   17860.3         |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 7            | UND          | AGUA    |   41 | 2025-09-12 | 2026-12-01 |  28975.6         |  11317.5         |  47620           |  98776.5         |  36302.5         |  102074           |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 8            | UND          | AGUA    |   55 | 2025-09-05 | 2026-11-30 |  10643.4         |   8798.33        |  12145.8         |  17069           |   3347.46        |   17167           |
| PAPEL_HIGIENICO         | AYS:PAPEL HIGIENICO 9            | UND          | AGUA    |   48 | 2025-09-12 | 2026-11-27 |  53720           |  11463.4         |  64648.3         |  75377.4         |  53184.9         |  144426           |
| PAPEL_HIGIENICO         | MERCADO_ABIERTO                  | UND          | AGUA    | 1774 | 2014-12-02 | 2026-12-01 |   5297.89        |   2687.54        |  29265.5         |  87950           |  26578           |   69132.5         |
| PASTILLA_POTABILIZADORA | MERCADO_ABIERTO                  | UND          | AGUA    |   19 | 2020-08-31 | 2026-11-26 |  32065.6         |  27961.5         |  36070.8         |  63010.1         |   8109.28        |   48234.7         |
| SUERO_ORAL              | MERCADO_ABIERTO                  | UND          | SALUD   |   11 | 2022-09-21 | 2026-10-29 |   2968.79        |   2568.44        |   3449.31        |   3711.99        |    880.87        |    4770.63        |
| TANQUE_AGUA             | MERCADO_ABIERTO                  | UND          | AGUA    |  195 | 2017-08-08 | 2026-11-30 | 582525           | 265949           |      1.22828e+06 |      8.07159e+06 | 962328           |       2.67177e+06 |
| TAPABOCAS               | AYS:TAPABOCAS 1                  | UND          | SALUD   |  542 | 2023-03-29 | 2025-07-07 |   8189.36        |   7404.27        |  15010           |  20837.7         |   7605.75        |   26418.6         |
| TAPABOCAS               | AYS:TAPABOCAS 2                  | UND          | SALUD   |  171 | 2023-03-31 | 2025-07-07 |  11453           |  10956.7         |  13528.1         |  43198.3         |   2571.42        |   17385.2         |
| TAPABOCAS               | AYS:TAPABOCAS DESECHABLE         | UND          | SALUD   |  578 | 2025-07-18 | 2026-12-01 |   9679.74        |   6651.61        |  10627.5         |  14381.3         |   3975.88        |   16591.3         |
| TAPABOCAS               | AYS:TAPABOCAS INDUSTRIAL         | UND          | SALUD   |   86 | 2025-08-25 | 2026-12-01 |  10084.3         |   5258.31        |  13822           |  14307.5         |   8563.69        |   26667.5         |
| TAPABOCAS               | COV:EPP-16                       | UND          | SALUD   |   27 | 2020-05-21 | 2021-11-25 |  14470.9         |  11752.2         |  27619.1         |  38216.2         |  15866.9         |   51419.5         |
| TAPABOCAS               | COV:EPP-17                       | UND          | SALUD   |   63 | 2020-04-13 | 2021-10-12 |  82983.5         |  72535.8         |  91907.3         |  95567.6         |  19371.5         |  120965           |
| TAPABOCAS               | COV:EPP-30                       | UND          | SALUD   | 1133 | 2020-04-06 | 2022-04-11 |  15529           |  12427.8         |  92546.4         | 184005           |  80118.7         |  212724           |
| TAPABOCAS               | COV:EPP-31                       | UND          | SALUD   |  227 | 2020-04-24 | 2022-04-08 |  63105.2         |  44601.3         | 153959           | 225463           | 109357           |  317995           |
| TAPABOCAS               | COV:EPP-45                       | UND          | SALUD   |  100 | 2021-05-06 | 2021-12-07 |  10815.7         |  10397.4         |  10948.7         |  14388           |    551.31        |   11775.6         |
| TAPABOCAS               | COV:EPP-46                       | UND          | SALUD   |  195 | 2021-07-14 | 2022-06-30 |  11252.5         |  10846.2         |  11915.5         |  12405.1         |   1069.23        |   13519.3         |
| TAPABOCAS               | MERCADO_ABIERTO                  | UND          | SALUD   |  734 | 2016-09-30 | 2026-12-01 |    448.47        |    282.79        |   2417.16        |  13329.9         |   2134.38        |    5618.73        |
| TAPABOCAS_N95           | COV:EPP-18                       | UND          | SALUD   |   57 | 2020-04-29 | 2022-02-07 | 523445           | 148841           | 740372           |      1.03798e+06 | 591531           |       1.62767e+06 |
| TAPABOCAS_N95           | COV:EPP-19                       | UND          | SALUD   |  142 | 2020-05-05 | 2022-03-31 |  79661.3         |  38118.8         | 173236           | 694098           | 135117           |  375912           |
| TAPABOCAS_N95           | COV:EPP-20                       | UND          | SALUD   |   28 | 2020-04-22 | 2022-03-31 |  10685           |   7159.58        |  15763.8         |  38375           |   8604.2         |   28670.1         |
| TAPABOCAS_N95           | COV:EPP-32                       | UND          | SALUD   |   99 | 2020-04-22 | 2022-04-08 | 349709           | 134359           |      1.46539e+06 |      1.56141e+06 |      1.33103e+06 |       3.46193e+06 |
| TAPABOCAS_N95           | MERCADO_ABIERTO                  | UND          | SALUD   |  364 | 2016-10-18 | 2026-12-01 |   5708.56        |   3374.08        |   9179.06        |  92422.2         |   5804.98        |   17886.5         |
| TOLDILLO                | MERCADO_ABIERTO                  | UND          | ALBER   |   76 | 2016-03-01 | 2026-09-30 |  47618.3         |  34332.7         |  97906           | 136605           |  63573.3         |  193266           |
