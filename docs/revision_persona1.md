# Revisión para Persona 1: cambios en el motor y el simulador

La rama `parte_analitica` toca dos archivos de Persona 1. Esta guía resume qué cambió y qué revisar antes de unir a
`main`. Tiempo estimado: 15–20 minutos.

## 1. `escudo/presupuesto/motor.py`

| Antes | Ahora |
|---|---|
| `alerta_sobrecosto: bool` (manual) | Se mantiene, solo como señal manual |
| `score_anomalia_proveedor` + umbral | Se mantiene para uso manual; los modelos usan `senales` |
| — | **Nuevo:** `SenalModelo(origen, estado, efecto, explicacion, version_modelo)` |
| — | **Nuevo:** `ContextoAsignacion.senales: list[SenalModelo]` |
| `ResultadoEvaluacion(decision, bloqueos, alertas)` | **Nuevo campo** `avisos` (informativos, no cambian la decisión) |
| Umbral de anomalía 0,7 | 0,95 (el score del Modelo 2 es un percentil) |

**Reglas que se mantienen** (cubiertas por pruebas en `tests/test_motor.py`):

- Las restricciones presupuestales **siempre** bloquean, y ninguna señal de modelo las anula.
- `SenalModelo` solo acepta los efectos `NINGUNO`, `AVISO` y `REVISION`. Un efecto `BLOQUEO` lanza `ValueError`.
- `REVISION` lleva la decisión a amarillo; `AVISO` solo se lista en `avisos`.

## 2. `escudo/api/rutas/presupuesto.py` (`POST /api/py/asignaciones/simular`)

- **Campos opcionales nuevos:** `producto`, `unidad_medida`, `cod_dane` y `nit_proveedor`. Con ellos el simulador
  llama `evaluar_precio` / `evaluar_proveedor` y convierte la respuesta en `SenalModelo`.
- **Respuesta:** agrega `avisos`, `precio` (respuesta de `evaluar_precio`) y `proveedor` (respuesta de
  `evaluar_proveedor`). Se quitó el campo `sobrecosto`.
- **Errores:** las entradas inválidas responden 422.

## 3. Qué hacer al programar la asignación real (POST que guarda en PostgreSQL)

```python
from escudo.modelos.evaluacion import evaluar_precio, evaluar_proveedor, politicas
p = evaluar_precio(producto, cantidad, cod_dane, precio_unitario, unidad_medida)
q = evaluar_proveedor(nit_proveedor)
senales = [SenalModelo("precio", p["estado"], p["efecto_motor"], p["explicacion"], p["version_modelo"]),
           SenalModelo("proveedor", q["nivel"], q["efecto_motor"], q["explicacion"], q["version_modelo"])]
```

Guarda en `asignaciones.motivos` (JSONB) las señales completas. Para cada señal, registra en `auditoria`:

- `modelo` y `version_modelo` (vienen en `version_modelo`, p. ej. `sobrecostos-precios v0.2.0`);
- `politica = politicas()["version"]`;
- `resultado_revision` cuando una persona resuelva la revisión.

## 4. Lista de verificación

- [ ] `pytest tests/test_motor.py tests/test_api.py` pasa.
- [ ] La tabla de traducción de `config/policies.json → motor` es aceptable para la entidad: ATENCION y MEDIO son
      aviso; RIESGO_ALTO, CRITICO, EVIDENCIA_INSUFICIENTE y ALTO son revisión.
- [ ] HISTORIAL_INSUFICIENTE del proveedor es *aviso* y la decisión queda en la validación documental. ¿De acuerdo?
- [ ] En el simulador (`/asignaciones`) prueba: un precio normal, uno inflado, el kit alimentario (evidencia
      insuficiente) y un NIT desconocido.
