# Modelo 1 · Detección de sobrecostos — Santiago de Cali (`v0.1.0`)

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
| `pct_con_referencia` | 84.98 | 95.02 |
| `tasa_alerta_iqr` | 0.1931 | 0.131 |
| `tasa_alerta_gb` | 0.0992 | 0.083 |
| `tasa_consenso` | 0.0453 | 0.0393 |
| `pct_bajo_limite_iqr` | 0.8069 | 0.869 |
| `pinball_log_q05` | 0.0728 | 0.0767 |
| `pinball_log_q50` | 0.3007 | 0.2954 |
| `pinball_log_q95` | 0.0714 | 0.0889 |
| `cobertura_intervalo_90` | 0.8239 | 0.8382 |
| `error_mediano_p50_pct` | 48.72 | 43.67 |

## Prueba de detección (precios reales de Cali inflados artificialmente)
Factor 1,0 = precios observados (tasa de alerta base). Los demás miden la capacidad de detectar sobrecostos de
ese tamaño.

|   factor |   n |   deteccion_iqr |   deteccion_gb |   deteccion_consenso |
|---------:|----:|----------------:|---------------:|---------------------:|
|        1 | 489 |               0 |              0 |                    0 |
|        1 | 489 |               0 |              0 |                    0 |
|        2 | 489 |               0 |              1 |                    0 |
|        2 | 489 |               0 |              1 |                    0 |
|        3 | 489 |               1 |              1 |                    0 |

## Resultados en Cali por periodo
Las referencias excluyen las compras de Cali de los años de estudio (sin autocomparación).

| periodo                           |   compras |   con_referencia |   alertas_iqr |   alertas_gb |   consenso |   valor_compras_cop |   exceso_estimado_cop |   pct_alerta_iqr |
|:----------------------------------|----------:|-----------------:|--------------:|-------------:|-----------:|--------------------:|----------------------:|-----------------:|
| 2010-2011 (sin precios unitarios) |         0 |              — |           — |          — |        — |                 — |                   — |              — |
| 2020-2022                         |       411 |              397 |            34 |           61 |          8 |       8,217,023,226 |            63,673,725 |                9 |
| 2026                              |        92 |               92 |             5 |            0 |          0 |         229,942,980 |             6,313,571 |                5 |

**Nivel de referencia usado:**

| periodo   |   departamento |   municipio |   nacional |   sin referencia |
|:----------|---------------:|------------:|-----------:|-----------------:|
| 2020-2022 |            176 |         170 |         51 |               14 |
| 2026      |              0 |          60 |         32 |                0 |

### Compras con mayor exceso estimado (alerta IQR)
| fecha      | entidad                                                        | proveedor                                  | producto             | grupo_comparacion   |   precio_unitario |   cantidad | nivel_referencia   | sobre_mediana   |   exceso_estimado_cop |
|:-----------|:---------------------------------------------------------------|:-------------------------------------------|:---------------------|:--------------------|------------------:|-----------:|:-------------------|:----------------|----------------------:|
| 2020-07-31 | VALLE DEL CAUCA - ALCALDÍA DE SANTIAGO DE CALI                 | COLOMBIANA DE COMERCIO S.A Y/O ALKOSTO S.A | Colchoneta           | MERCADO_ABIERTO     |           184,450 |        450 | municipio          | 89 %            |            26,392,721 |
| 2020-08-11 | CORPORACION AUTONOMA REGIONAL DEL VALLE DEL CAUCA              | H3S S.A.S.                                 | Respirador N95       | COV:EPP-19          |           293,939 |        250 | nacional           | 503 %           |             9,551,604 |
| 2021-09-02 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Botiquín             | MERCADO_ABIERTO     |           817,259 |         20 | municipio          | 401 %           |             9,425,626 |
| 2026-05-13 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | Sumimas S.A.S.                             | Botiquín             | MERCADO_ABIERTO     |           748,034 |         22 | municipio          | 217 %           |             5,464,881 |
| 2020-08-02 | INPEC - DIRECCION REGIONAL OCCIDENTE                           | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Tapabocas quirúrgico | MERCADO_ABIERTO     |             4,362 |      2,417 | municipio          | 616 %           |             3,114,300 |
| 2021-11-03 | CONTRALORIA GENERAL DE LA REPUBLICA - GERENCIA VALLE DEL CAUCA | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Botiquín             | MERCADO_ABIERTO     |           779,695 |          6 | municipio          | 375 %           |             2,591,739 |
| 2022-12-06 | PERSONERIA MUNICIPAL DE SANTIAGO DE CALI                       | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Guantes desechables  | MERCADO_ABIERTO     |           105,315 |         50 | municipio          | 380 %           |             2,276,531 |
| 2020-07-03 | INSTITUTO COLOMBIANO DE BIENESTAR FAMILIAR REGIONAL VALLE      | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Alcohol antiséptico  | MERCADO_ABIERTO     |             2,100 |      3,302 | municipio          | 93 %            |             1,142,835 |
| 2020-04-06 | POLICIA METROPOLITANA SANTIAGO DE CALI                         | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Botiquín             | MERCADO_ABIERTO     |           441,698 |          9 | municipio          | 182 %           |               984,291 |
| 2021-11-02 | BIBLIOTECA DEPARTAMENTAL JORGE GARCES BORRERO                  | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Respirador N95       | MERCADO_ABIERTO     |           446,600 |          4 | municipio          | 186 %           |               953,759 |
| 2021-07-23 | INSTITUTO COLOMBIANO DE BIENESTAR FAMILIAR REGIONAL VALLE      | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Alcohol antiséptico  | MERCADO_ABIERTO     |             2,300 |      1,995 | municipio          | 103 %           |               950,476 |
| 2022-02-05 | VALLE DEL CAUCA-CONTRALORIA GENERAL DE SANTIAGO DE CALI        | PANAMERICANA LIBRERÍA Y PAPELERÍA S.A.     | Alcohol antiséptico  | MERCADO_ABIERTO     |             4,439 |        300 | municipio          | 272 %           |               754,704 |

## Interpretación
- **IQR (alerta oficial):** conservador. En Cali alerta 8% de las compras observadas, pero solo detecta
  30% de los sobrecostos del 100 % (×2): los grupos comparables son heterogéneos y el IQR resulta amplio.
- **Gradient Boosting (P95):** más sensible (48% de detección con +30 % y 67% con ×2) a costa de
  una tasa base de 12%. Recomendado como señal complementaria y para priorizar revisión.
- **Consenso** (ambos métodos) = alertas de mayor confianza para la revisión humana.

## Contexto contractual de emergencia en Cali (SECOP)
| periodo   | fuente          |   contratos |       valor_cop |
|:----------|:----------------|------------:|----------------:|
| 2010-2011 | SECOP I (Croma) |          56 |  16,315,151,777 |
| 2020-2022 | SECOP I         |        1806 | 177,953,510,558 |
| 2020-2022 | SECOP II        |        3857 | 468,079,518,626 |
| 2026      | SECOP I         |           8 |   7,775,906,100 |
| 2026      | SECOP II        |        1311 | 141,144,025,341 |

## Equidad (tasa de alerta IQR por tamaño de proveedor)
- Validación nacional: {"n_pyme": 1540, "n_no_pyme": 876, "n_sin_dato": 9162, "tasa_alerta_pyme": 0.1318, "tasa_alerta_no_pyme": 0.1142, "ratio_alerta_pyme_vs_no_pyme": 1.155}
- Cali periodos de estudio: {"n_pyme": 25, "n_no_pyme": 192, "n_sin_dato": 272, "tasa_alerta_pyme": 0.0, "tasa_alerta_no_pyme": 0.1562, "ratio_alerta_pyme_vs_no_pyme": 0.0}

## Limitaciones
- Sin precios unitarios para 2010–2011 (TVEC no existía; SECOP no trae cantidades).
- Cali tiene pocas compras por producto: la mayoría de referencias vienen del Valle o del nivel nacional.
- Los productos se identifican por texto (TVEC no trae UNSPSC por ítem); hay grupos heterogéneos
  (p. ej. guantes en mercado abierto, `COV:EPP-30`) donde cajas y unidades se mezclan.
- Un precio alto no prueba irregularidad: puede deberse a urgencia, logística, calidad o tamaño de la compra.
- 2020–2021 (pandemia) tuvo precios atípicos en todo el país: el límite nacional absorbe parte de esa alza.
