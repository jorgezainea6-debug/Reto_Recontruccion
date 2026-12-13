# Modelo 2 · Proveedores con comportamiento atípico (`v0.2.0`)

_Generado por `python -m scripts.entrenar_proveedores` el 2026-12-12. Fecha de corte de los datos: 2026-12-09._

## Método
- Variables por NIT **con fecha de corte** (solo contratos firmados hasta esa fecha): `n_contratos`, `log_valor_total`, `log_valor_mediano`, `log_valor_maximo`, `n_entidades`, `n_categorias`, `hhi_entidades`, `share_max_contrato`, `prop_valor_ultimo_anio`, `log_antiguedad_dias`, `prop_directa`.
- Isolation Forest (300 árboles, `max_samples=auto`) sobre variables
  estandarizadas; el score se convierte a **percentil** frente a 1,875 proveedores de referencia.
- Niveles: ALTO ≥ P95, MEDIO ≥ P80, BAJO el resto;
  **HISTORIAL_INSUFICIENTE** si hay menos de 3 contratos (no se inventa score).
- Explicación: las 3 variables más extremas en la dirección de riesgo, en lenguaje claro.
- La condición de PYME **no** es variable del modelo; se usa solo para medir equidad.

## Resultado (12,447 proveedores)
{"HISTORIAL_INSUFICIENTE": 10572, "BAJO": 1500, "MEDIO": 281, "ALTO": 94}

**Ejemplos:**
- **BAJO** (4 contratos): Score de anomalía en el percentil 0% frente a 1.050 proveedores no PYME de referencia. Comportamiento contractual dentro de lo habitual.
- **ALTO** (42 contratos): Score de anomalía en el percentil 99% frente a 1.050 proveedores no PYME de referencia. Rasgos más inusuales: valor contratado total de $228.086.716.577, mayor que el 99% de los proveedores; 42 contratos, más que el 99% de los proveedores; vende en 10 categorías UNSPSC distintas. Merece revisión; no es evidencia de irregularidad.
- **HISTORIAL_INSUFICIENTE** (1 contratos): Solo 1 contrato(s) observado(s) hasta 2026-12-09: no se calcula score (mínimo 3). La decisión queda en la validación documental.

## Validación con sanciones (proxy, sin fuga temporal)
Corte 2024-01-01: de 1,289 proveedores con historial suficiente, 3 tienen
alguna sanción SECOP y 0 fueron sancionados después del corte. **No hay casos suficientes
para medir desempeño con sanciones**; no se reporta lift ni AUC.

## Validación sintética (rotulada: NO es desempeño real)
Proveedores reales con nivel BAJO a los que se les inyecta un perfil de riesgo típico; se mide qué fracción pasa a
MEDIO o ALTO.

| escenario                                  | validacion   |   n |   medio_o_alto |   alto |
|:-------------------------------------------|:-------------|----:|---------------:|-------:|
| sin modificar (proveedores BAJO)           | sintética    | 400 |          0     |  0     |
| empresa nueva con un contrato grande       | sintética    | 400 |          0.993 |  0.362 |
| todo su valor en una entidad y un contrato | sintética    | 400 |          0.22  |  0.003 |
| crecimiento súbito (×5 en 12 meses)        | sintética    | 400 |          0.552 |  0.072 |

## Prueba de sensibilidad (corte 2024-01-01)
`contamination` no cambia el score (solo el umbral interno de IsolationForest, que aquí no se usa: los niveles salen del
percentil), por eso su Spearman es 1. Se elige la configuración base si el ranking es estable.

|   n_estimators | max_samples   | contamination   |   spearman_vs_base |   jaccard_top5_vs_base |   n_alto |   ratio_alto_pyme_global |
|---------------:|:--------------|:----------------|-------------------:|-----------------------:|---------:|-------------------------:|
|            300 | auto          | auto            |             1      |                  1     |       64 |                    2.234 |
|            100 | 128           | auto            |             0.9894 |                  0.829 |       64 |                    2.739 |
|            100 | 128           | 0.05            |             0.9894 |                  0.829 |       64 |                    2.739 |
|            100 | 128           | 0.1             |             0.9894 |                  0.829 |       64 |                    2.739 |
|            100 | 256           | auto            |             0.9959 |                  0.803 |       64 |                    1.96  |
|            100 | 256           | 0.05            |             0.9959 |                  0.803 |       64 |                    1.96  |
|            100 | 256           | 0.1             |             0.9959 |                  0.803 |       64 |                    1.96  |
|            100 | auto          | auto            |             0.9959 |                  0.803 |       64 |                    1.96  |
|            100 | auto          | 0.05            |             0.9959 |                  0.803 |       64 |                    1.96  |
|            100 | auto          | 0.1             |             0.9959 |                  0.803 |       64 |                    1.96  |
|            300 | 128           | auto            |             0.9943 |                  0.829 |       64 |                    2.87  |
|            300 | 128           | 0.05            |             0.9943 |                  0.829 |       64 |                    2.87  |
|            300 | 128           | 0.1             |             0.9943 |                  0.829 |       64 |                    2.87  |
|            300 | 256           | auto            |             1      |                  1     |       64 |                    2.234 |
|            300 | 256           | 0.05            |             1      |                  1     |       64 |                    2.234 |
|            300 | 256           | 0.1             |             1      |                  1     |       64 |                    2.234 |
|            300 | auto          | 0.05            |             1      |                  1     |       64 |                    2.234 |
|            300 | auto          | 0.1             |             1      |                  1     |       64 |                    2.234 |
|            500 | 128           | auto            |             0.9957 |                  0.829 |       64 |                    2.492 |
|            500 | 128           | 0.05            |             0.9957 |                  0.829 |       64 |                    2.492 |
|            500 | 128           | 0.1             |             0.9957 |                  0.829 |       64 |                    2.492 |
|            500 | 256           | auto            |             0.9988 |                  0.91  |       64 |                    2.092 |
|            500 | 256           | 0.05            |             0.9988 |                  0.91  |       64 |                    2.092 |
|            500 | 256           | 0.1             |             0.9988 |                  0.91  |       64 |                    2.092 |
|            500 | auto          | auto            |             0.9988 |                  0.91  |       64 |                    2.092 |
|            500 | auto          | 0.05            |             0.9988 |                  0.91  |       64 |                    2.092 |
|            500 | auto          | 0.1             |             0.9988 |                  0.91  |       64 |                    2.092 |

## Equidad
Sin calibrar, el modelo asignaba nivel ALTO a las PYME con más frecuencia (razón
1.971). Medida: el percentil se calibra **dentro de cada segmento** (PYME con PYME,
no PYME con no PYME; segmentos con referencia: {"NO_PYME": 1050, "PYME": 724, "SIN_DATO": 101}). La condición de
PYME no entra al modelo. Razón calibrada: **0.985**.

- Sin calibrar: {"n_pyme": 724, "n_no_pyme": 1050, "n_sin_dato": 101, "tasa_alto_pyme": 0.0732, "tasa_alto_no_pyme": 0.0371, "ratio_alto_pyme_vs_no_pyme": 1.971}
- Calibrado: {"n_pyme": 724, "n_no_pyme": 1050, "n_sin_dato": 101, "tasa_alto_pyme": 0.0497, "tasa_alto_no_pyme": 0.0505, "ratio_alto_pyme_vs_no_pyme": 0.985}

## Limitaciones
- Sin etiquetas de irregularidad; las sanciones son un proxy débil y escaso.
- Muestra de contratos de emergencia + Cali, no el universo SECOP de cada proveedor.
- ALTO = merece revisión; nunca evidencia de fraude.
