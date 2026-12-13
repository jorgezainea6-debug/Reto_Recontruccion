# Modelo 1 · Detección de sobrecostos — Santiago de Cali (`v0.2.0`)

_Generado por `python -m scripts.entrenar_sobrecostos` el 2026-12-12._

## Alcance del estudio
- **2010-2011** — Ola invernal / fenómeno de La Niña 2010–2011
- **2020-2022** — Pandemia COVID-19, La Niña 2020–2022 y paro nacional 2021
- **2026** — Periodo actual

**Precios unitarios:** TVEC (Tienda Virtual del Estado) por ítem. TVEC empezó en 2013, así que **2010–2011 no
tiene precios unitarios** y no puede evaluarse con este modelo; para esos años solo hay contexto contractual (SECOP).

## Método
1. Precio por unidad base (L, KG, UND o unidad de catálogo) en **pesos constantes** (IPC).
2. Grupos comparables: producto × ítem de catálogo / mercado abierto × unidad.
3. **IQR jerárquico:** referencia de Cali si hay ≥ 8 compras comparables; si no, Valle del Cauca; si no, nacional.
   Alerta si precio > Q3 + 1,5 × IQR.
4. **Extensión Gradient Boosting cuantílico** (P05/P50/P95, HistGradientBoostingRegressor) entrenado con
   34,447 compras de todo el país (umbral de suficiencia: 5,000). Alerta si precio > P95.
5. Decisión: la alerta oficial es la IQR (explicable). GB es complementaria; *consenso* = ambas.
   Una alerta solo lleva la asignación a **REVISION**; nunca bloquea.

## Validación temporal (entrena < 2025, evalúa ≥ 2025)
| Métrica | Nacional | Cali |
|---|---|---|
| `n` | 13624 | 241 |
| `pct_con_referencia` | 69.44 | 86.31 |
| `pct_normal` | 60.17 | 74.27 |
| `pct_atencion` | 3.24 | 5.81 |
| `pct_riesgo_alto` | 2.28 | 1.24 |
| `pct_critico` | 3.74 | 4.98 |
| `pct_evidencia_insuficiente` | 30.56 | 13.69 |
| `tasa_alerta_iqr` | 0.0867 | 0.0721 |
| `tasa_alerta_gb` | 0.0992 | 0.083 |
| `tasa_consenso` | 0.039 | 0.024 |
| `pct_bajo_limite_iqr` | 0.9133 | 0.9279 |
| `pinball_log_q05` | 0.0728 | 0.0767 |
| `pinball_log_q50` | 0.3007 | 0.2954 |
| `pinball_log_q95` | 0.0714 | 0.0889 |
| `cobertura_intervalo_90` | 0.8239 | 0.8382 |
| `error_mediano_p50_pct` | 48.72 | 43.67 |

## Validación sintética de detección (entrena < 2025, prueba 2025–2026 con precios inflados)
**Rotulado: validación sintética.** Mide qué fracción de compras con sobrecosto simulado recibe una señal; no es
una medida de desempeño sobre casos reales. «marcada» = ATENCIÓN o más; «revision» = RIESGO ALTO o CRÍTICO.

| escenario        | validacion   |    n | marcada   | revision   | deteccion_iqr   | deteccion_gb   | pct_evidencia_insuficiente   |
|:-----------------|:-------------|-----:|:----------|:-----------|:----------------|:---------------|:-----------------------------|
| precio observado | sintética    | 9460 | 13.3 %    | 8.7 %      | 8.7 %           | 8.6 %          | 30.6 %                       |
| +20 %            | sintética    | 9460 | 29.0 %    | 13.6 %     | 13.6 %          | 23.4 %         | 30.6 %                       |
| +50 %            | sintética    | 9460 | 48.5 %    | 27.5 %     | 27.5 %          | 41.7 %         | 30.6 %                       |
| +100 %           | sintética    | 9460 | 61.4 %    | 49.5 %     | 49.5 %          | 53.8 %         | 30.6 %                       |

### Sensibilidad de la regla ATENCIÓN (validación sintética, % de compras marcadas)
Se elige la regla con menos falsas marcas sobre precios observados y mejor aumento al inflar el precio.

| regla_atencion                          | observado   | +20 %   | +50 %   | +100 %   |
|:----------------------------------------|:------------|:--------|:--------|:---------|
| mediana + 30 % o P95 Gradient Boosting  | 54.6 %      | 65.3 %  | 77.9 %  | 85.6 %   |
| mediana + 50 % o P95 Gradient Boosting  | 41.4 %      | 57.4 %  | 70.3 %  | 81.9 %   |
| mediana + 100 % o P95 Gradient Boosting | 27.4 %      | 39.8 %  | 59.9 %  | 73.4 %   |
| P95 Gradient Boosting                   | 13.3 %      | 29.0 %  | 48.5 %  | 61.4 %   |
| mediana + 30 %                          | 54.5 %      | 65.1 %  | 77.7 %  | 85.3 %   |

## Resultados en Cali por periodo
Las referencias excluyen las compras de Cali de los años de estudio (sin autocomparación).

| periodo                           |   compras |   con_referencia |   atencion |   riesgo_alto |   critico |   evidencia_insuficiente |   alertas_iqr |   alertas_gb |   consenso |   valor_compras_cop |   exceso_estimado_cop |   pct_alerta_iqr |
|:----------------------------------|----------:|-----------------:|-----------:|--------------:|----------:|-------------------------:|--------------:|-------------:|-----------:|--------------------:|----------------------:|-----------------:|
| 2010-2011 (sin precios unitarios) |         0 |              — |        — |           — |       — |                      — |           — |          — |        — |                 — |                   — |              — |
| 2020-2022                         |       411 |              395 |         52 |             7 |        19 |                       16 |            26 |           61 |          7 |       8,217,023,226 |            32,133,734 |                7 |
| 2026                              |        92 |               92 |          0 |             0 |         1 |                        0 |             1 |            0 |          0 |         229,942,980 |             4,512,900 |                1 |

**Nivel de referencia usado:**

| periodo   |   departamento |   municipio |   nacional |   sin referencia |
|:----------|---------------:|------------:|-----------:|-----------------:|
| 2020-2022 |             56 |         114 |        225 |               16 |
| 2026      |             15 |          36 |         41 |                0 |

### Compras con mayor exceso estimado (alerta IQR)
| fecha      | entidad                                                        | proveedor                              | producto             | grupo_comparacion   |   precio_unitario |   cantidad | nivel_referencia   | sobre_mediana   |   exceso_estimado_cop |
|:-----------|:---------------------------------------------------------------|:---------------------------------------|:---------------------|:--------------------|------------------:|-----------:|:-------------------|:----------------|----------------------:|
| 2020-08-11 | CORPORACION AUTONOMA REGIONAL DEL VALLE DEL CAUCA              | H3S S.A.S.                             | Respirador N95       | COV:EPP-19          |           293,939 |        250 | nacional           | 503 %           |             9,551,604 |
| 2021-09-02 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Botiquín             | MERCADO_ABIERTO     |           817,259 |         20 | departamento       | 435 %           |             8,826,338 |
| 2026-05-13 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | Sumimas S.A.S.                         | Botiquín             | MERCADO_ABIERTO     |           748,034 |         22 | departamento       | 239 %           |             4,512,900 |
| 2020-08-02 | INPEC - DIRECCION REGIONAL OCCIDENTE                           | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Tapabocas quirúrgico | MERCADO_ABIERTO     |             4,362 |      2,417 | departamento       | 1400 %          |             2,908,657 |
| 2021-11-03 | CONTRALORIA GENERAL DE LA REPUBLICA - GERENCIA VALLE DEL CAUCA | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Botiquín             | MERCADO_ABIERTO     |           779,695 |          6 | departamento       | 408 %           |             2,411,038 |
| 2022-12-06 | PERSONERIA MUNICIPAL DE SANTIAGO DE CALI                       | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Guantes desechables  | MERCADO_ABIERTO     |           105,315 |         50 | municipio          | 380 %           |             2,276,531 |
| 2020-04-06 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Botiquín             | MERCADO_ABIERTO     |           441,698 |          9 | departamento       | 201 %           |               725,248 |
| 2022-06-10 | INPEC - DIRECCION REGIONAL OCCIDENTE                           | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Guantes desechables  | MERCADO_ABIERTO     |            69,800 |         52 | municipio          | 236 %           |               686,575 |
| 2021-06-11 | VALLE DEL CAUCA-UNIDAD DE RENTAS                               | Éxito SA (Almacenes Éxito SA)          | Guantes desechables  | MERCADO_ABIERTO     |            78,100 |         25 | municipio          | 312 %           |               662,461 |
| 2022-02-05 | VALLE DEL CAUCA-CONTRALORIA GENERAL DE SANTIAGO DE CALI        | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A. | Alcohol antiséptico  | MERCADO_ABIERTO     |             4,439 |        300 | departamento       | 265 %           |               654,374 |
| 2020-05-20 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | Tensoactivos SG SAS                    | Alcohol antiséptico  | COV:PA-2            |            28,000 |        107 | nacional           | 119 %           |               589,404 |
| 2021-06-11 | VALLE DEL CAUCA-UNIDAD DE RENTAS                               | Éxito SA (Almacenes Éxito SA)          | Guantes desechables  | MERCADO_ABIERTO     |            68,900 |         25 | municipio          | 263 %           |               432,461 |

## Interpretación
- **Validación sintética** (precios de 2025–2026 inflados artificialmente; NO es desempeño real): con +20 % se marca
  (≥ ATENCIÓN) el 29% de las compras, con +50 % el 48% y con +100 % el 61%. Sin inflar, el
  13% de las compras observadas ya queda marcada y el 9% va a revisión.
- **Revisión obligatoria** (RIESGO ALTO o CRÍTICO, límite IQR): 28% con +50 % y 50% con +100 %. El IQR es
  conservador porque los grupos comparables son heterogéneos; ATENCIÓN (P95 del Gradient Boosting, que considera
  fecha, cantidad y región) compensa como aviso sin cargar la revisión humana.
- **Dispersión dentro de los grupos comparables:** la mitad de las compras normales queda más de 30 % sobre la
  mediana de su grupo (marca, calidad, volumen y lugar varían). No es deriva temporal: con referencias de 2–3 años
  la tasa de marcas falsas no baja. Por eso ATENCIÓN usa el P95 del Gradient Boosting, que condiciona en el contexto.
- **Criterio de la guía «+50 % sale marcada»:** se cumple en la validación sintética para el 48% de las compras;
  sobre la mediana se marca, por ejemplo, la colchoneta (ATENCIÓN con +50 %, RIESGO ALTO con +100 %).
- **EVIDENCIA INSUFICIENTE** (< 30 compras comparables): va a revisión sin bloquear.

## Contexto contractual de emergencia en Cali (SECOP)
| periodo   | fuente          |   contratos |       valor_cop |
|:----------|:----------------|------------:|----------------:|
| 2010-2011 | SECOP I (Croma) |          56 |  16,315,151,777 |
| 2020-2022 | SECOP I         |        1806 | 177,953,510,558 |
| 2020-2022 | SECOP II        |        3857 | 468,079,518,626 |
| 2026      | SECOP I         |           8 |   7,775,906,100 |
| 2026      | SECOP II        |        1311 | 141,144,025,341 |

## Equidad (tasa de alerta IQR por tamaño de proveedor)
- Validación nacional: {"n_pyme": 1562, "n_no_pyme": 874, "n_sin_dato": 7024, "tasa_alerta_pyme": 0.1165, "tasa_alerta_no_pyme": 0.1076, "ratio_alerta_pyme_vs_no_pyme": 1.083}
- Cali periodos de estudio: {"n_pyme": 31, "n_no_pyme": 192, "n_sin_dato": 264, "tasa_alerta_pyme": 0.0, "tasa_alerta_no_pyme": 0.1198, "ratio_alerta_pyme_vs_no_pyme": 0.0}

## Limitaciones
- Sin precios unitarios para 2010–2011 (TVEC no existía; SECOP no trae cantidades).
- Cali tiene pocas compras por producto: la mayoría de referencias vienen del Valle o del nivel nacional.
- Los productos se identifican por texto (TVEC no trae UNSPSC por ítem); hay grupos heterogéneos
  (p. ej. guantes en mercado abierto, `COV:EPP-30`) donde cajas y unidades se mezclan.
- Un precio alto no prueba irregularidad: puede deberse a urgencia, logística, calidad o tamaño de la compra.
- 2020–2021 (pandemia) tuvo precios atípicos en todo el país: el límite nacional absorbe parte de esa alza.
