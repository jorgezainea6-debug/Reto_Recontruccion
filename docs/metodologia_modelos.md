# Metodología de los modelos — ESCUDO RECONSTRUCCIÓN

Resumen para jurados y equipo. Detalle y tablas completas: [modelo1_sobrecostos.md](modelo1_sobrecostos.md),
[modelo2_proveedores.md](modelo2_proveedores.md), [fuentes_datos.md](fuentes_datos.md) y
[calidad_datos.md](calidad_datos.md). Umbrales configurables en [config/policies.json](../config/policies.json).

> **Principio:** los modelos no deciden ni bloquean. Emiten **señales** («merece revisión») con su explicación
> escrita. El motor las traduce a *aviso* o *revisión humana*; solo las reglas obligatorias (presupuesto, tope,
> documentos, duplicado) bloquean. Una anomalía **no** es evidencia de fraude.

## Alcance y escala

- **Foco:** Santiago de Cali (DANE 76001) en 2010–2011 (ola invernal), 2020–2022 (COVID-19, La Niña, paro
  nacional) y 2026.
- **Datos analizados:**
  - 21.989 contratos SECOP (7.139 de Cali en los años de estudio).
  - 41.740 compras por ítem de la Tienda Virtual del Estado (TVEC), en 27 productos de emergencia.
  - 12.764 proveedores y 1.574 sanciones.
  - 1.122 municipios (DANE) e IPC mensual (BanRep / DANE).
- **Datos simulados:** ninguno en el análisis. RUES es **real** para una muestra de 40 proveedores (vía Croma); el
  resto se marca «no consultado». Las verificaciones simuladas solo existen en la demo de la app y van rotuladas.

## Modelo 1 — Sobrecostos (`evaluar_precio`) · `sobrecostos-precios v0.2.0`

| | |
|---|---|
| **Fuente** | TVEC compras por ítem (precio, cantidad, unidad) + órdenes (entidad, ciudad); IPC BanRep |
| **Unidad de análisis** | Precio por unidad base (litro, kilo, unidad o ítem de catálogo) en pesos constantes de nov-2026 |
| **Comparables** | Producto normalizado × ítem de catálogo de acuerdo marco o mercado abierto × unidad. Registros sin presentación comparable quedan fuera |
| **Referencia** | Mediana, Q1, Q3, P95, IQR. Jerárquica: municipio → departamento → nacional, con **≥ 30 observaciones** |
| **Extensión (P1)** | Gradient Boosting con pérdida cuantílica (P05/P50/P95) condicionado en fecha, cantidad, región y presentación |

**Estados** (umbrales en `config/policies.json`):

| Estado | Regla | Efecto en el motor |
|---|---|---|
| NORMAL | Dentro del rango esperado | Ninguno |
| ATENCION | Precio > P95 del Gradient Boosting | Aviso |
| RIESGO_ALTO | Precio > Q3 + 1,5 × IQR | Revisión |
| CRITICO | Además ≥ 3 × la mediana | Revisión |
| EVIDENCIA_INSUFICIENTE | < 30 comparables, producto fuera de catálogo o sin presentación | Revisión, sin bloquear |

**Validación** (entrena < 2025, prueba 2025–2026):

- **Validación sintética** (precios inflados; **no es desempeño real**):

  | Escenario | Marcada (≥ ATENCIÓN) | A revisión (≥ RIESGO ALTO) |
  |---|---|---|
  | Precio observado | 13 % | 9 % |
  | +20 % | 29 % | 14 % |
  | +50 % | 49 % | 28 % |
  | +100 % | 61 % | 50 % |

- **Calidad del Gradient Boosting:** el intervalo P05–P95 cubre el 82 % de los precios reales (meta 90 %); el error
  mediano del P50 es del 49 %.
- **Elección de la regla ATENCIÓN:** se compararon 5 reglas. Las basadas solo en «X % sobre la mediana» marcaban
  el 41–55 % de las compras normales, por la alta dispersión dentro de cada grupo (no es deriva temporal: con
  ventanas de 2–3 años no mejora). El P95 del Gradient Boosting discrimina mejor.
- **Equidad:** la razón de alertas PYME / no PYME es 1,08 a nivel nacional. En Cali, las PYME no recibieron alertas.

**Resultados en Cali:**
- **2020–2022:** de 411 compras, 52 quedan en ATENCIÓN, 7 en RIESGO ALTO, 19 en CRÍTICO y 16 en EVIDENCIA
  INSUFICIENTE.
- **2026:** de 92 compras, 1 queda en CRÍTICO.
- **2010–2011:** sin precios unitarios (TVEC empezó en 2013).

## Modelo 2 — Proveedores atípicos (`evaluar_proveedor`) · `anomalias-proveedores v0.2.0`

| | |
|---|---|
| **Fuente** | SECOP I/II: contratos de emergencia (Croma) + contratos de Cali (datos.gov.co); registro SECOP II; RUES (muestra) |
| **Variables por NIT** | Con **fecha de corte** (solo contratos firmados hasta esa fecha, sin fuga temporal): nº de contratos; valor total, mediano y máximo (log, pesos constantes); entidades; categorías UNSPSC; HHI por entidad; participación del contrato mayor; crecimiento (valor de los últimos 12 meses / total); antigüedad observable; % de contratación directa |
| **Método** | StandardScaler + Isolation Forest (300 árboles) → score → **percentil** frente a proveedores del mismo segmento (PYME con PYME) |
| **Explicación** | Las 3 variables más extremas en la dirección de riesgo, en lenguaje claro |

**Niveles:**

| Nivel | Regla | Efecto en el motor |
|---|---|---|
| BAJO | Percentil < 80 | Ninguno |
| MEDIO | Percentil ≥ 80 | Aviso |
| ALTO | Percentil ≥ 95 | Revisión |
| HISTORIAL_INSUFICIENTE | Menos de 3 contratos (no se inventa score) | Aviso; decide la validación documental |

**Validación y equidad:**

- **Con sanciones no se puede validar:** de 1.289 proveedores con historial al corte de 2024, solo 3 tienen alguna
  sanción y ninguno fue sancionado después. Se declara en lugar de reportar una métrica engañosa.
- **Validación sintética** (no es desempeño real): perfiles de riesgo inyectados en proveedores de nivel BAJO.
  - Empresa nueva con un contrato grande: 99 % pasa a MEDIO o ALTO.
  - Crecimiento súbito: 55 %.
  - Todo su valor en una entidad: 22 %. Es esperable, porque la mayoría de proveedores de emergencia trabaja con una
    sola entidad.
- **Sensibilidad:** se probaron 27 configuraciones (`n_estimators`, `max_samples`, `contamination`). El ranking es
  estable (Spearman ≥ 0,989; coincidencia del top 5 % ≥ 0,80). `contamination` no afecta el score.
- **Equidad:** sin calibrar, las PYME recibían nivel ALTO 1,97 veces más que las no PYME. Con el percentil calibrado
  por segmento la razón es **0,99**. La condición de PYME no entra al modelo.

## Evaluación dentro del flujo real (integración con el backend)

Además de las métricas offline, los dos modelos se probaron **en el motor del backend** (rama `Backper1` con el
parche `p2/cupo-progresivo`) con `scripts/aceptacion.py`, una prueba de caja negra por HTTP con la sesión de cada rol.
Resultado: **20/20 criterios** ([aceptacion.md](aceptacion.md)).

| Criterio | Entrada | Respuesta del modelo (`origen = REAL`, v0.2.0) | Efecto en el motor |
|---|---|---|---|
| 11 · sobrecosto | Colchoneta a $520.000 | RIESGO_ALTO (el backend lo rotula ATIPICO): +126 % sobre la mediana ($230.134) de 1.172 compras comparables; límite $465.127 | REVISION con alerta `SOBRECOSTO_DETECTADO` |
| 12 · proveedor atípico | `DEMO-P-16` (perfil atípico) | ALTO (rotulado ATIPICO), percentil 0,9967 | REVISION con alerta `PROVEEDOR_ATIPICO` |
| 2 y 3 · proveedor nuevo | `DEMO-N-1` sin historial | HISTORIAL_INSUFICIENTE (el modelo propone AVISO) | **No** se excluye: cupo inicial reducido al 50 %, que crece con entregas validadas. Con `motor-integrado-v2` (P2-04) queda como **aviso** y la asignación sigue, porque el riesgo ya lo acota el cupo reducido ([acuerdo_integracion.md](acuerdo_integracion.md) §10) |
| 9 · asignación válida | Agua 10.000 × $1.500 | NORMAL | ASIGNADA |

Si la API de modelos no responde, el backend marca `origen = NO_EVALUADO` y manda a REVISION: nunca aprueba sin
evaluar.

**Medición futura de precisión.** La etiqueta real es la decisión humana de cada revisión (APROBAR o RECHAZAR en
`escudo.revisiones`). Con ella se podrá medir la precisión de las alertas por versión. Hoy no hay suficientes
revisiones reales para reportarla.

## Extractor de facturas (reglas, no aprendizaje automático)

`escudo/documentos/facturas.py` · `POST /api/py/facturas/extraer` · pruebas: `tests/test_facturas_extraccion.py`.

| Formato | Método | Confianza por campo |
|---|---|---|
| XML UBL DIAN (`Invoice` o `AttachedDocument`) | Lectura estructurada; rechaza `DOCTYPE`/`ENTITY` | 0,95–0,99 |
| PDF con texto | Expresiones regulares: CUFE de 96 hex, NIT con dígito de verificación, totales y líneas cantidad × precio | 0,5–0,9 |
| PDF escaneado o imagen | Sin OCR: se guarda con su hash y se exige digitación | 0 |

Validaciones:

- Consistencia aritmética de la factura: suma de líneas, cantidad × precio y subtotal + impuestos.
- Comparación contra la asignación: NIT del proveedor, cantidad, precio aprobado y total autorizado.
- Evaluación de cada línea con el Modelo 1 (precio frente a SECOP/TVEC).

Los campos con confianza menor que 0,8 se marcan para **corrección manual**. La validación DIAN no se consulta y se
declara así.

## Limitaciones generales

1. Sin etiquetas de irregularidad: ningún modelo es un clasificador de fraude, y las métricas sintéticas están
   rotuladas como tales.
2. SECOP es una muestra por palabras clave de emergencia más los contratos de Cali, no el universo de contratos.
3. Productos identificados por reglas de texto (TVEC no trae UNSPSC por ítem); hay grupos heterogéneos.
4. Un 31 % de las compras nacionales de prueba no llega a 30 comparables y va a revisión por evidencia
   insuficiente; en Cali, el 14 %.
5. 2010–2011 solo tiene contexto contractual: no hay precios unitarios para evaluar.
6. Las cifras del flujo real provienen de datos de demostración; muestran que la integración funciona, no la
   precisión en producción.
