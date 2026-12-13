# Integración final de ESCUDO · Fase D

Rama de trabajo: `integracion/escudo-final`, creada desde `Backper1` @ `023358a` (Fase C).

Estado al 13/12/2026: **sin commit**. Los cambios están en el árbol de trabajo y en el índice. El merge de `origin/parte_analitica` está abierto con `--no-commit`. No se hizo push, merge a `main` ni despliegue.

## 1. Procedencia

### Persona 1 · Backend, base `Backper1`

Se conservan intactos:

- `src/server/**`
- las rutas `app/api/**`
- las migraciones `database/migrations/001`–`006`
- las 126 pruebas de Vitest anteriores
- `package.json`

### Persona 2 · Analítica, `origin/parte_analitica` @ `673cd38`

Comparte historia con `main`, así que se incorporó con `git merge --no-commit --no-ff`. Aporta 84 archivos:

| Área | Archivos |
|---|---|
| API de modelos | `escudo/api/rutas/modelos.py`, `escudo/api/app.py`, `escudo/api/rutas/{presupuesto,proveedores}.py` |
| Modelos | `escudo/modelos/*`: Modelo 1 de sobrecostos (IQR por unidad comparable) y Modelo 2 (Isolation Forest precalculado) |
| Datos | `escudo/datos/*`, `escudo/fuentes/*` |
| Referencias de ejecución | `data/referencia/*` (5,7 MB): `proveedores_evaluados.csv`, `sobrecostos_gb_p95.csv`, `distribuciones_precios.json`, etc. |
| Configuración | `config/policies.json`, `config/homologacion_productos.json`, `config/proveedores_demo.json` |
| Pantallas | `app/laboratorio`, `app/demo`, `components/{Sobrecosto,Proveedor,GraficoPrecio,LaboratorioProveedores,LaboratorioSobrecostos}.tsx` |
| ClickHouse analítico | `sql/clickhouse/001_schema.sql` (tablas `raw_*`, `processed_*`, `results_*`) |
| Scripts y pruebas | `scripts/*` (descargas, cargas, entrenamiento offline), `tests/*.py` |
| Documentos | `docs/{integracion,acuerdo_integracion,revision_persona1,metodologia_modelos,modelo1_sobrecostos,modelo2_proveedores,calidad_datos,fuentes_datos,impacto}.md`, `docs/video/*` |

Los CSV y JSON grandes de `data/referencia` se mantienen porque la API los lee en ejecución. No se trajeron `data/raw`, `data/processed`, entornos virtuales, archivos `.env` ni modelos entrenados.

### Persona 3 · Frontend

Persona 3 publicó dos ramas:

- `origin/frontend` @ `5a41ee8`: el proyecto vive en la subcarpeta `Reto_Recontruccion-main/` y tiene historia propia.
- `integracion/backend-frontend` @ `4dd872c`: los mismos 22 archivos ya movidos a la raíz sobre `Backper1@819cfc3`.

Se aplicó el diff `819cfc3..integracion/backend-frontend` como parche de 3 vías. Así no se crea un proyecto Next anidado ni se unen historias no relacionadas.

| Se reutiliza sin cambios | Se modificó o reescribió en la Fase D |
|---|---|
| `components/ui.tsx`, `components/Grafico.tsx`, `app/globals.css`, `lib/tipos.ts`, `escudo/integraciones/croma.py`, `escudo/config.py` (driver `pg8000`) | `components/Sidebar.tsx` (roles, sesión y emergencia), `app/layout.tsx`, `app/page.tsx` y las pantallas de `actores`, `asignaciones`, `proveedores`, `rubros` y `territorial`, ahora conectadas a la API real |

`lib/demo.ts`, `lib/services/api-backend.ts` y `lib/services/api-ml.ts` ya no se importan desde ninguna página. Se dejan sin borrar por ser código de Persona 3 y se consideran **obsoletos**.

Si se autoriza el commit, se propone registrar `4dd872c` como padre adicional del merge para conservar la autoría de Persona 3 en la historia.

### Conflictos resueltos

| Archivo | Resolución |
|---|---|
| `.env.example` | Se unieron ambos lados: Persona 2 (Croma, Hugging Face, Socrata) y Persona 3 (`POSTGRES_DRIVER=pg8000`). Se dejó un único `CROMA_API_KEY`. |
| `scripts/cargar_dane.py` | Queda la versión de Persona 2. La de Persona 3 pasa a `scripts/cargar_dane_divipola.py`. |
| `app/asignaciones/page.tsx` | Se reescribió sobre la API real con evaluación, reserva y cancelación. |
| `requirements-dev.txt` | Se unieron ambos lados: `pg8000` y `openpyxl`. |

## 2. Código nuevo de la Fase D

### Backend

- **`src/server/integrations/ml.ts`**: contrato v0.2.0 de Persona 2.
  - Valida las respuestas con zod: un efecto `BLOQUEO` o un campo faltante da `RESPUESTA_INVALIDA`.
  - Aplica un timeout `ML_TIMEOUT_MS` y no usa caché.
  - Envía la cabecera `x-vercel-protection-bypass` si existe `VERCEL_AUTOMATION_BYPASS_SECRET`.
  - Envía `codigo_producto`.
  - Ante cualquier fallo devuelve `NO_EVALUADO` con efecto `REVISION`, nunca `NORMAL`.
- **`src/server/services/catalogos.ts`** y las rutas:
  - `GET /api/sesion`: usuario de la sesión.
  - `GET /api/catalogos`: productos y municipios con necesidades.
  - `GET /api/equidad`: indicadores por grupo, una fila por solicitud.
- **`scripts/demo-flujo.ts`**: demostración reproducible por HTTP, que solo admite `escudo_dev` local (ver [GUIA_DEMO.md](GUIA_DEMO.md)).

### Frontend

- `lib/escudo.ts`: cliente `/api` del mismo origen. La clave de idempotencia se reutiliza ante un fallo de red. El dinero se maneja como texto decimal.
- `components/Sesion.tsx`: contexto de sesión, emergencia elegida, `puede(roles)` y `ConSesion`.
- `components/Operacion.tsx`: semáforo, motivos, errores y mensajes como «No se descontó dinero».
- `components/Evaluacion.tsx`: muestra la decisión del motor con las tarjetas de los dos modelos.
- Pantallas nuevas: `app/ingresar`, `app/revisiones`. `app/facturas` ya no es un marcador: tiene conciliación, facturas, recibidos y pagos.

La autorización siempre se aplica en el servidor. Ocultar un botón en la interfaz es solo comodidad.

## 3. Estado de las piezas

| Pieza | Estado verificado |
|---|---|
| PostgreSQL Neon `development` (`br-tiny-sky-bd3vdvav`) | 6 migraciones con checksum correcto. `db:verify` íntegro: 1000/720/280, pagado 600, comprometido 120. Sin escrituras en la Fase D. |
| PostgreSQL local (puerto 5433) | `escudo_test` para las pruebas y `escudo_dev` para la demostración. |
| Modelos (FastAPI local, `127.0.0.1:8001`) | **REAL**: v0.2.0, fecha de corte 2026-12-09, política 2026-12-12. Responden aunque se bloqueen pandas, numpy y sklearn. |
| ClickHouse | **No configurado**: faltan `CLICKHOUSE_URL`, `CLICKHOUSE_USER` y `CLICKHOUSE_PASSWORD`. Los eventos quedan `PENDIENTE` en `escudo.outbox`. No se enviaron eventos. |
| FastAPI en Vercel | No desplegado, porque requiere autorización. |

## 4. Decisiones pendientes con Persona 2 (sección 8 de `acuerdo_integracion.md`)

| Punto | Estado en esta integración |
|---|---|
| Variable de la URL analítica | Se usa `ML_API_URL`, la base que incluye `/api/py`. `ANALITICA_URL` no se lee. |
| Analítica caída: ¿`AVISO` o `REVISION`? | Se usa `REVISION` porque es más conservador. Requiere acuerdo. |
| Llamada HTTP antes del bloqueo | Implementada: `prepareModels` se ejecuta fuera de la transacción. |
| Mapeo de estados | `NORMAL` y `BAJO` → `NORMAL`. `ATENCION`, `RIESGO_ALTO`, `CRITICO`, `MEDIO` y `ALTO` → `ATIPICO`. Las dos variantes de evidencia o historial insuficiente → `INSUFICIENTE`. |
| Nombres en ClickHouse | **Sin congelar.** El backend escribe en `eventos_outbox` (`database/clickhouse/eventos_outbox.sql`) y Persona 2 propuso `raw_eventos_outbox`. No se renombró nada. |
| Precios del seed, presentaciones y municipios reales | Pendientes. No se modificó el seed compartido. |

## 5. Pruebas (13/12/2026)

| Prueba | Resultado |
|---|---|
| `npx vitest run` (desde `C:\`, con `escudo_test`) | **131/131**: las 126 anteriores, 1 de D4 y 4 de la Fase D. |
| `pytest` (con `POSTGRES_HOST=127.0.0.1`, `POSTGRES_PORT=9`) | 83 aprobadas y 5 errores. Los 5 están en `tests/test_evaluacion.py` y fallan porque falta `data/processed/limpio/resultados_proveedores.parquet`, una salida offline no versionada. |
| `npm run typecheck` | Sin errores. |
| `npm run lint` | 0 errores y 4 advertencias, en `lib/services/api-backend.ts` (obsoleto, de Persona 3). |
| `npm run build` | Correcto: 12 páginas estáticas y 35 rutas API dinámicas. No accede a la base durante la compilación. |
| Páginas en `next dev` | Las 12 responden 200. |
| Flujo D9 | Ver [GUIA_DEMO.md](GUIA_DEMO.md). |

Una advertencia sobre la primera ejecución de `pytest` en la Fase D: se lanzó sin los ajustes de entorno y se detuvo de inmediato. Pudo intentar un `SELECT 1` contra `localhost:5432` desde `/api/py/salud`. No escribe datos.

## 6. Limitaciones

- DIAN y RUES son **simulados**: no existe integración oficial.
- El catálogo de facturas sintéticas es finito y la duplicidad es global. Por eso la demostración completa solo puede repetirse dos veces por base (FE-1001 y FE-1007).
- Los NIT `DEMO-P-n` reciben el resultado **anonimizado** de un proveedor real con el mismo perfil. Lo indica `advertencias`.
- Los indicadores de equidad son descriptivos. Con menos de 30 solicitudes por grupo se marcan como muestra pequeña. No demuestran discriminación.
- Los municipios `D0001`–`D0008` son sintéticos y no son datos del DANE.
