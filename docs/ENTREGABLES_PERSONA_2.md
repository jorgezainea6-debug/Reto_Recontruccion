# Entregables para Persona 2 · Modelos, ingeniería de datos y ClickHouse

> Estado al 13/12/2026, sobre la rama `integracion/escudo-final` (ya incluye tu `parte_analitica` @ `b4ddd99`). Escrito por Persona 1. Todo lo descrito aquí se **probó en local**: nada está desplegado en Vercel y nada se ha enviado a ClickHouse. Contexto general: [ESTADO_FINAL_PROYECTO.md](ESTADO_FINAL_PROYECTO.md).

## 1. Qué construimos alrededor de tus modelos

- **El backend transaccional en Next.js y PostgreSQL** es la única autoridad financiera:
  - presupuesto, asignaciones, facturas, recibidos y pagos simulados;
  - revisiones, auditoría y outbox.
- **El motor de decisiones** (`src/server/services/motor.ts`) llama a tus modelos y convierte cada señal en una decisión: `NORMAL`, `AVISO`, `REVISION` o `BLOQUEADA`, según la política versionada.
- **El cliente de modelos** (`src/server/integrations/ml.ts`):
  - aplica un timeout (`ML_TIMEOUT_MS`, 4000 ms por defecto);
  - valida la respuesta con zod;
  - si el servicio no responde, marca el resultado como `NO_DISPONIBLE` y lo envía a revisión. Nunca devuelve `NORMAL` sin evidencia.
- **El outbox:**
  - cada operación genera un evento en la tabla `outbox` de PostgreSQL;
  - `npm run sync:events` (`scripts/sync-events.ts` y `src/server/sync/sinks.ts`) lo envía a ClickHouse con entrega al menos una vez;
  - la deduplicación es por `event_id`, con ReplacingMergeTree. No es exactly-once.

## 2. Cómo se incorporaron tus modelos

| Tu componente | Cómo se usa |
|---|---|
| `escudo/modelos/sobrecostos*.py` y `modelo_sobrecostos.py` | `POST /api/py/evaluar/precio`. El motor lo llama en cada solicitud de compra |
| `escudo/modelos/proveedores.py` | `GET /api/py/evaluar/proveedor/{nit}` y `/evaluar/proveedor-ejemplo/{nivel}` |
| `escudo/modelos/registro.py` y `evaluacion.py` | Versiones de modelo que se registran en el evento `MODELO_EVALUADO` |
| `escudo/api/app.py` y `api/index.py` | Función Python de Vercel. Next la expone en `/api/py/*` mediante reescritura |
| `/laboratorio`, `LaboratorioSobrecostos.tsx`, `LaboratorioProveedores.tsx`, `/demo` | Se conservan sin cambios funcionales |
| `data/referencia/*` (precios agregados, sin identificadores) | Versionado. Lo usa el modelo de precios en tiempo de ejecución |

**Archivos de tu rama integrados** (`parte_analitica` @ `673cd38`): `escudo/`, `api/index.py`, `scripts/*.py`, `sql/clickhouse/001_schema.sql`, `tests/*.py`, `config/homologacion_productos.json`, `data/referencia/`, y los documentos `docs/modelo*.md`, `metodologia_modelos.md`, `impacto.md`, `calidad_datos.md`, `fuentes_datos.md` y `acuerdo_integracion.md`.

## 3. Adaptaciones que hicimos

1. **`config/proveedores_demo.json`:**
   - asocia los NIT de los proveedores demo de PostgreSQL con un perfil anonimizado de un proveedor real, mediante `proveedor_ejemplo(nivel)`;
   - la pantalla lo muestra como «Perfil anonimizado de un proveedor real: no es historial propio».
2. **Mapeo de niveles.** `NORMAL` y `BAJO` → NORMAL. `ATENCION`, `MEDIO`, `RIESGO_ALTO`, `CRITICO` y `ALTO` → ATÍPICO. Sin datos suficientes → INSUFICIENTE. Error o timeout → NO_DISPONIBLE.
3. **Reglas de decisión:**
   - `RIESGO_ALTO`, `CRITICO`, proveedor `ALTO`, evidencia o historial insuficiente y modelo no disponible → **REVISION**;
   - `ATENCION` y `MEDIO` → **AVISO**.
   - Tu servicio devuelve `AVISO` para `HISTORIAL_INSUFICIENTE`, pero **nuestro motor lo envía a REVISION** por política. Pendiente de tu confirmación (actividad P2-04).
4. **Etiqueta del score de proveedores.** Se muestra como «Percentil de anomalía», con la nota de que **no es una probabilidad de fraude**.
5. **`ML_API_URL=mismo-despliegue`.** En Vercel, Next llama a `https://$VERCEL_URL/api/py`, la misma versión desplegada. Solo envía el encabezado de bypass a hosts propios de Vercel.
6. **`tests/test_evaluacion.py`.**
   - Antes: sin el parquet, la fixture `resultados` fallaba con un error.
   - Ahora: hace `pytest.skip` con un motivo explícito. No se eliminó ninguna prueba.
7. **Python 3.12** fijado en `.python-version`, porque Vercel no admite 3.11.
8. **El simulador presupuestal en Python** (`/api/py/asignaciones/simular`, `escudo/presupuesto/motor.py`) se conserva, pero **no es autoridad financiera**.

## 4. Comunicación entre servicios

```
Navegador → Next.js (/api/*) ──► PostgreSQL (Neon). Transacciones, auditoría y outbox.
                 │
                 ├─► /api/py/* (FastAPI, misma URL en Vercel) → tus modelos. Datos versionados, solo lectura.
                 │
npm run sync:events ─► outbox PENDIENTE → ClickHouse (tabla raw_eventos_outbox) → PROCESADO
```

**Contratos.** Detalle en [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md) y [INTEGRACION_ML.md](INTEGRACION_ML.md).

- **Precio:** `POST /api/py/evaluar/precio` con `{producto, cantidad, precio_unitario, region?, unidad_medida?, fecha?, codigo_producto?}`. Responde con:
  - `estado`, `precio_referencia`, `intervalo_esperado`, `diferencia_pct`, `n_observaciones`;
  - `explicacion`, `efecto_motor` y la versión del modelo.
- **Proveedor:** `GET /api/py/evaluar/proveedor/{nit}`. Responde con `nivel`, `percentil`, `n_contratos`, `advertencias`, `efecto_motor` y `version_modelo`.
- **Evento ClickHouse.** Columnas de [database/clickhouse/raw_eventos_outbox.sql](../database/clickhouse/raw_eventos_outbox.sql):
  - `event_id`, `tipo_evento`, `entidad`, `entidad_id`;
  - `emergencia_id`, `payload` (JSON en texto);
  - `creado_en`, `recibido_en`.
  - Motor `ReplacingMergeTree(recibido_en)`, `ORDER BY event_id`.

**Eventos que emitimos.** Son los tipos de acción de la auditoría; en la demo aparecieron 20 tipos distintos:

- `EMERGENCIA_REGISTRADA`, `ACTOR_REGISTRADO`;
- `APORTE_*`, `TOPES_MODIFICADOS`, `DEFICIT_*`;
- `SOLICITUD_EVALUADA`, `SOLICITUD_BLOQUEADA`, `SOLICITUD_EN_REVISION`, `SOLICITUD_RETENIDA`, `MODELO_EVALUADO`;
- `ASIGNACION_CREADA` y `ASIGNACION_CANCELADA`;
- `PROVEEDOR_INSCRITO` y `PROVEEDOR_VALIDADO`;
- `FACTURA_REGISTRADA`, `FACTURA_VALIDADA`, `FACTURA_RECHAZADA`, `FACTURA_DUPLICADA_DETECTADA`;
- `RECIBIDO_*`, `PAGO_SIMULADO` y `PAGO_BLOQUEADO`;
- `REVISION_REGISTRADA`, `REVISION_APROBADA` y `REVISION_RECHAZADA`.

**Diferencias con lo que pediste en [acuerdo_integracion.md](acuerdo_integracion.md).** No implementados:

- `NECESIDAD_REGISTRADA` y `NECESIDAD_ACTUALIZADA`;
- `ALERTA_CREADA` y `ALERTA_CERRADA` como eventos (las alertas existen en la tabla `alertas` y en `/api/alertas`);
- `REVISION_RESUELTA`. Emitimos `REVISION_APROBADA` y `REVISION_RECHAZADA`;
- `PAGO_REGISTRADO`. Emitimos `PAGO_SIMULADO`;
- `senales_modelos` dentro de `SOLICITUD_EVALUADA`. Las señales van en un evento aparte, `MODELO_EVALUADO`;
- `usuario_id` anonimizado con hash en el payload. Hoy viaja el UUID interno del usuario de la demo.

## 5. Problemas encontrados

| Problema | Estado |
|---|---|
| ClickHouse nunca se configuró en nuestro entorno | Los eventos quedan `PENDIENTE`. No afirmamos que haya conexión |
| El nombre de la tabla de eventos no estaba acordado | Se usa `raw_eventos_outbox`, configurable con `CLICKHOUSE_TABLA_EVENTOS`. Falta tu confirmación |
| `sync-events` usa `CLICKHOUSE_URL` (HTTP); tus scripts usan `CLICKHOUSE_HOST`, `CLICKHOUSE_PORT` y `CLICKHOUSE_SECURE` | Ambas variables están en `.env.example`; hay que llenar las dos formas |
| Falta `data/processed/limpio/resultados_proveedores.parquet` (contiene NIT y nombres reales; no se debe versionar) | 5 pruebas pytest se omiten (`skip`) con su motivo |
| Historial insuficiente: 10 572 de 12 447 proveedores reales ([impacto.md](impacto.md)) | Con nuestra regla, la mayoría de los proveedores nuevos iría a revisión. Falta tu decisión |
| La función Python no se ha probado en Vercel | Probada en local con Python 3.12 y solo `requirements.txt` |

## 6. Actividades pendientes

**Estado tras tu respuesta (13/12/2026):**

| ID | Estado |
|---|---|
| P2-01 | **Cerrada**: credenciales recibidas por privado; ping correcto, usuario `escudo_backend` con solo `SELECT, INSERT, CREATE TABLE` sobre `raw_eventos_outbox`, y `sync:events` arranca contra Neon development (0 eventos pendientes, nada enviado). Falta: que tus 45 eventos de prueba, enviados antes de P2-08 con `usuario_id` en claro, se borren de `raw_eventos_outbox` |
| P2-02 | **Cerrada**: `raw_eventos_outbox` es la tabla del backend con su DDL; tu copia es `processed_eventos_outbox` |
| Sincronización con la sal oficial | **Hecha**: 41 eventos de la demo de Neon development en `raw_eventos_outbox`, todos con huella y sin usuario en claro. Ya puedes borrar tus 43 eventos de prueba (los que no son de la emergencia `251d107e-17bd-419f-b61e-568fa6e8e60a`) y regenerar `processed_eventos_outbox` |
| P2-03 | Herramienta lista (`python -m scripts.probar_preview --base <url>`); falta correrla contra el Preview |
| P2-04 | **Cerrada**: implementada tu propuesta como `motor-integrado-v2` (AVISO dentro del cupo progresivo; si no, REVISION o bloqueo), con pruebas |
| P2-05 | **Cerrada**: mapeo confirmado |
| P2-06 | Pendiente (5 pruebas omitidas en nuestro equipo) |
| P2-07 | Abierta, P2 |
| P2-08 | **Cerrada**: huellas HMAC-SHA256 con la sal `EVENTOS_SAL_USUARIOS` en `sync:events` para todo identificador de usuario; sin sal no se envía. Tu lector usa esa huella |
| P2-09 | **Cerrada**: «Servicios de transporte» queda en EVIDENCIA_INSUFICIENTE (sin precios TVEC comparables), documentado |
| Pantalla de corrección de facturas | **Hecha**: `/facturas` → «Extraer datos del soporte»; el servidor guarda la extracción y las correcciones en la auditoría |
| Rol de solo lectura en Neon | **Hecho**: `escudo_analitica` en Neon development (base `escudo`), probado. La URL directa se entrega por privado |

| ID | Actividad | Entregable | Archivos | Criterio de aceptación | Prioridad |
|---|---|---|---|---|---|
| P2-01 | Credenciales y base de ClickHouse | Pasar `CLICKHOUSE_URL`, usuario y contraseña **por un canal privado**, nunca en el repo ni por el chat del grupo. El usuario debe tener permiso de `CREATE TABLE` e `INSERT` en `escudo` | `.env.example`, `src/server/sync/sinks.ts` | `npm run sync:events` devuelve código 0 y los eventos pasan a `PROCESADO` | P0 para la demo con ClickHouse; P1 si la demo va sin él |
| P2-02 | Confirmar la tabla `raw_eventos_outbox` y sus columnas | Mensaje o PR que acepte o ajuste el DDL | `database/clickhouse/raw_eventos_outbox.sql` | `SELECT count() FROM escudo.raw_eventos_outbox FINAL` coincide con los eventos `PROCESADO` | P1 |
| P2-03 | Validar los modelos dentro del Preview de Vercel (cuando exista) | Prueba de `/api/py/salud`, `/api/py/evaluar/precio` y `/api/py/evaluar/proveedor/{nit}` | `api/index.py`, `requirements.txt`, `vercel.json`, `.python-version` | Respuestas 200 sin errores de importación. El arranque en frío cabe en `ML_TIMEOUT_MS` (si no, proponer un valor) | P0 (después del Preview) |
| P2-04 | Decidir la política de historial insuficiente | Aceptar «→ REVISION» o proponer una regla (por ejemplo, aviso por debajo de un monto) | `config/policies.json`, `src/server/services/motor.ts` | Decisión escrita. Si cambia la regla, Persona 1 la implementa como nueva versión de política con pruebas | P1 |
| P2-05 | Revisar los niveles de riesgo y su mapeo | Confirmar la tabla de la sección 3.2 | `docs/INTEGRACION_ML.md` | Sin niveles sin mapear. `ATENCION` y `MEDIO` quedan como aviso | P1 |
| P2-06 | Parquet de resultados de proveedores | Opción a: entregarlo por un canal privado para las pruebas locales. Opción b: regenerarlo con `python -m scripts.entrenar_modelos --version v0.2.0 --sobrescribir` (unos 300 créditos de Croma) | `scripts/entrenar_proveedores.py`, `tests/test_evaluacion.py` | `pytest` termina con 88 pruebas pasadas y 0 omitidas. **El parquet nunca se versiona** | P1 |
| P2-07 | Eventos faltantes de tu acuerdo | Decidir si se necesitan para el tablero. Si sí, Persona 1 los agrega | `src/server/services/*`, `docs/acuerdo_integracion.md` | Lista acordada. Cada evento nuevo debe tener una prueba | P2 |
| P2-08 | Anonimizar `usuario_id` en el payload | Acordar el algoritmo (hash con sal secreta) | `src/server/sync/sinks.ts` | Ningún evento en ClickHouse contiene el UUID en claro | P2 |
| P2-09 | Homologar los precios del seed | Confirmar que los productos del seed demo (agua, colchonetas, transporte, …) existen en `config/homologacion_productos.json` | `config/homologacion_productos.json` | El producto «transporte» deja de dar `EVIDENCIA_INSUFICIENTE` o se documenta por qué | P2 |
| P2-10 | Tableros o consultas en ClickHouse sobre los eventos | Consultas de ejemplo para el video o la presentación | `sql/clickhouse/` | Consultas que funcionan sobre datos reales sincronizados | P2 |

## 7. Cómo verificarlo

Sin credenciales, en local:

```bash
python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
# PostgreSQL de pruebas en 127.0.0.1:5433 (nunca el 5432)
pytest -q                      # hoy en nuestro equipo: 105 pasadas y 8 omitidas (parquet y ClickHouse local)
uvicorn escudo.api.app:app --port 8000
curl -X POST localhost:8000/api/py/evaluar/precio -H "content-type: application/json" \
  -d '{"producto":"AGUA POTABLE BOLSA 6 L","cantidad":100,"precio_unitario":2500}'
```

Con ClickHouse, después de P2-01:

```bash
npm run sync:events            # código 0; los eventos pasan a PROCESADO
# ClickHouse: SELECT tipo_evento, count() FROM escudo.raw_eventos_outbox FINAL GROUP BY 1
```

**Qué necesitamos de ti:**

1. Las credenciales de ClickHouse por un canal privado.
2. Tu confirmación de P2-02, P2-04 y P2-05.
3. Tu decisión sobre el parquet (P2-06).
