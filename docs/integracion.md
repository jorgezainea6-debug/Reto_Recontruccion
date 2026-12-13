# Integración de los modelos (contrato Persona 1 · Persona 2 · Persona 3)

Las dos funciones son la única interfaz de los modelos. El frontend y el motor consumen funciones o endpoints,
nunca la base de datos directamente. Corren en Python puro, así que funcionan en la función de Vercel y en local.

## 1. `evaluar_precio(producto, cantidad, region, precio_unitario, unidad_medida="Unidad", fecha=None)`

```python
from escudo.modelos.evaluacion import evaluar_precio

evaluar_precio("COLCHONETA SENCILLA", 450, "76001", 520_000)
```

```json
{
  "estado": "RIESGO_ALTO",
  "precio_ofertado": 520000.0,
  "precio_referencia": 246930.63,
  "intervalo_esperado": [
    167348.43,
    472831.21
  ],
  "diferencia_pct": 110.6,
  "diferencia_economica": 122881217.0,
  "n_observaciones": 94,
  "nivel_referencia": "departamento",
  "explicacion": "Precio ofertado $520.000 por unidad: +111 % frente a la mediana ($246.931) de 94 compras comparables del mismo departamento; supera el límite Q3 + 1,5 × IQR ($472.831).",
  "version_modelo": "sobrecostos-precios v0.2.0",
  "efecto_motor": "REVISION",
  "limitaciones": [
    "Criterio analítico, no límite legal: un precio alto puede de…",
    "…"
  ]
}
```

_Salida real de la versión v0.2.0 (NIT anonimizado en el documento)._

- **producto:** descripción con su presentación («ARROZ BLANCO 500 GR», «AGUA POTABLE BOTELLA 600 ML PACA X 24»).
  Sin presentación el precio no es comparable y el resultado es `EVIDENCIA_INSUFICIENTE`.
- **region:** código DANE de municipio (5 dígitos) o departamento (2), o `None` para usar la referencia nacional.
- **estado:** `NORMAL | ATENCION | RIESGO_ALTO | CRITICO | EVIDENCIA_INSUFICIENTE`.
- **Valores monetarios:** `precio_ofertado`, `precio_referencia` e `intervalo_esperado` van **por unidad de
  comparación y en pesos constantes**. `diferencia_economica` es la diferencia frente a la mediana para **toda la
  compra**, en pesos corrientes.
- **Errores:** las entradas inválidas lanzan `ValueError`; la API responde 422.

## 2. `evaluar_proveedor(nit, fecha_corte=None)`

```python
from escudo.modelos.evaluacion import evaluar_proveedor

evaluar_proveedor("900.123.456-7")
evaluar_proveedor("900123456", "2023-06-30")   # recalcula sin información posterior (solo en entorno local)
```

```json
{
  "nit": "900XXXXXX",
  "n_contratos": 25,
  "valor_total": 3839810444.0,
  "antiguedad_dias": 3886,
  "anomaly_score": 0.68986,
  "percentil": 0.9979,
  "nivel": "ALTO",
  "variables_atipicas": [
    {
      "variable": "n_entidades",
      "percentil_riesgo": 0.999,
      "texto": "contrata con 18 entidades distintas"
    },
    {
      "variable": "n_contratos",
      "percentil_riesgo": 0.997,
      "texto": "25 contratos, más que el 99% de los proveedores"
    },
    {
      "variable": "n_categorias",
      "percentil_riesgo": 0.992,
      "texto": "vende en 8 categorías UNSPSC distintas"
    }
  ],
  "explicacion": "Score de anomalía en el percentil 99% frente a 724 proveedores PYME de referencia. Rasgos más inusuales: contrata con 18 entidades distintas; 25 contratos, más que el 99% de los proveedores; vende en 8 categorías UNSPSC distintas. Merece revisión; no es evidencia de irregularidad.",
  "advertencias": [
    "Historial observado en contratos de emergencia (SECOP) y de Cali: no es el historial completo del proveedor.",
    "RUES no consultado: la verificación legal queda en la validación documental."
  ],
  "version_modelo": "anomalias-proveedores v0.2.0",
  "fecha_corte": "2026-12-09",
  "efecto_motor": "REVISION"
}
```

_Salida real de la versión v0.2.0 (NIT anonimizado en el documento)._

- **nivel:** `BAJO | MEDIO | ALTO | HISTORIAL_INSUFICIENTE`. Un NIT sin contratos en la muestra devuelve
  `HISTORIAL_INSUFICIENTE`, sin score.
- **Sin `fecha_corte`,** o con una fecha posterior a la de los datos, usa la tabla precalculada
  `data/referencia/proveedores_evaluados.csv`. En esa tabla el NIT está guardado como huella SHA-256 y no hay
  nombres. Es seudonimización, no anonimización: quien conoce un NIT puede consultarlo (es el uso previsto) y los
  datos de origen son públicos en SECOP.
- **Con una `fecha_corte` anterior** recalcula variables, población de referencia y modelo solo con datos hasta
  esa fecha. Requiere pandas y scikit-learn: en Vercel responde 422 con el motivo.

## 3. Traducción al motor (Persona 1)

En `config/policies.json → motor`, cada estado o nivel se traduce a `NINGUNO`, `AVISO` o `REVISION`. **Nunca a
BLOQUEO**: `SenalModelo` rechaza cualquier otro efecto.

| Modelo | NINGUNO | AVISO (informativo) | REVISION (amarillo) |
|---|---|---|---|
| Precio | NORMAL | ATENCION | RIESGO_ALTO, CRITICO, EVIDENCIA_INSUFICIENTE |
| Proveedor | BAJO | MEDIO, HISTORIAL_INSUFICIENTE | ALTO |

```python
from escudo.presupuesto.motor import ContextoAsignacion, SenalModelo, evaluar_asignacion

p = evaluar_precio(...)
q = evaluar_proveedor(...)
senales = [SenalModelo("precio", p["estado"], p["efecto_motor"], p["explicacion"], p["version_modelo"]),
           SenalModelo("proveedor", q["nivel"], q["efecto_motor"], q["explicacion"], q["version_modelo"])]
resultado = evaluar_asignacion(ContextoAsignacion(..., senales=senales))   # decision, bloqueos, alertas, avisos
```

Al guardar una asignación, registra en `auditoria` los campos `modelo` y `version_modelo` (vienen en cada
respuesta) y la política (`politica` en evaluar_precio, `config/policies.json → version`).

## 4. API (Vercel o local)

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/py/evaluar/precio` | Cuerpo: `{producto, cantidad, region, precio_unitario, unidad_medida?, fecha?}` |
| GET | `/api/py/evaluar/proveedor/{nit}?fecha_corte=AAAA-MM-DD` | Evaluación del proveedor |
| POST | `/api/py/asignaciones/simular` | Motor completo; campos opcionales `producto` y `nit_proveedor` |
| GET | `/api/py/laboratorio/sobrecostos` · `/api/py/laboratorio/proveedores` | Métricas y tablas para el Laboratorio |

Documentación interactiva: `/api/py/docs`.

## 5. Demo y video

- `evaluar_precio(..., incluir_distribucion=True)` agrega `distribucion_referencia` (percentiles 0..100 de las
  compras comparables) para dibujar la banda.
- `proveedor_ejemplo(nivel)` / `GET /api/py/evaluar/proveedor-ejemplo/{nivel}` devuelve un caso **anonimizado**
  (sin NIT y con montos redondeados) para mostrar en público.
- `GET /api/py/impacto` entrega las cifras de escala e impacto (`data/referencia/impacto.json`).
- Página `/demo` e imágenes `docs/video/*.png`. Se regeneran con `python -m scripts.agregados_persona3 && python -m scripts.graficas_video`.

## 6. Tablas para Persona 3 (ClickHouse o Parquet)

| Capa | Tablas |
|---|---|
| `raw_*` | Registros originales: SECOP, TVEC, Cali, RUES, DANE, IPC |
| `processed_*` | `precios`, `referencia_precios`, `contratos`, `sanciones`, `proveedores`, `municipios`, `ipc` |
| `results_*` | `precios_cali` (estado por compra), `proveedores` (nivel, percentil, explicación), `metricas` (validación, sensibilidad, equidad), `indicadores_region` (por departamento), `distribucion_precios` (percentiles por referencia), `impacto` |

Se cargan con `python -m scripts.cargar_clickhouse --recrear`, y el esquema queda en `sql/clickhouse/001_schema.sql`.
**Plan B:** los mismos datos están en `data/processed/limpio/*.parquet` y `data/referencia/`.
