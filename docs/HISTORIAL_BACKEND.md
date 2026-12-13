# Historial del backend · Fases A, B, C y D

Registro cronológico de lo que se construyó, se ejecutó y se verificó en el backend transaccional (Persona 1). Sirve para saber en qué estado quedó cada base de datos y qué comprobaciones respaldan cada entrega. Para empezar a trabajar lee primero la [guía del equipo](GUIA_EQUIPO_FASES_A_B.md).

## Resumen del estado actual

| Elemento | Estado |
|---|---|
| Ramas | `Backper1` (rama oficial de Persona 1, Fases A–C) y `integracion/escudo-final` (Fase D e integración de las tres personas), ambas publicadas en GitHub. `main` sin cambios. |
| Migraciones | 001 a 006 en Neon **development** (004–006 aplicadas el 13/12/2026 con autorización) y en las bases locales |
| Producción de Neon | Sin cambios |
| Pruebas | Vitest 142/142 y pytest 105 pasadas + 8 omitidas (parquet y ClickHouse local), contra PostgreSQL local aislado (`escudo_test`, puerto 5433) |
| `typecheck`, `lint` y `build` | Sin errores (lint: 4 advertencias en un archivo obsoleto de Persona 3) |
| Vercel | Sin despliegue. Python 3.12 fijado y verificado en local ([DESPLIEGUE_VERCEL.md](DESPLIEGUE_VERCEL.md)) |
| Estado consolidado | [ESTADO_FINAL_PROYECTO.md](ESTADO_FINAL_PROYECTO.md) y [CIERRE_PERSONA_1.md](CIERRE_PERSONA_1.md) |
| ClickHouse | No conectado (`NOT_CONFIGURED`). El motor funciona sin él; `npm run sync:events` queda listo para cuando se configure. |
| Cuadre de la emergencia demo | 1.000 M de presupuesto, 720 M asignados, 280 M de saldo global y 230 M disponibles para operar |

## Commits

| Commit | Fecha | Contenido |
|---|---|---|
| `cb722eb` | 12/12/2026 | Fases A y B: modelo PostgreSQL, seed demo, motor presupuestal, 17 rutas, 72 pruebas y documentación |
| `819cfc3` | 12/12/2026 | [Guía del equipo](GUIA_EQUIPO_FASES_A_B.md) |
| `ae54845` | 13/12/2026 | Cierre de las Fases A y B: usuario AUDITOR, paginación, cierre de sesión y modelo de datos completo |

## Fase A: modelo de datos

**Qué se creó**
- Migración [001_initial.sql](../database/migrations/001_initial.sql): 21 tablas del esquema `escudo`, vistas de saldo, triggers de integridad y auditoría protegida contra UPDATE, DELETE y TRUNCATE.
- Escenario demo `ESCUDO-DEMO-001` con 215 registros sintéticos y UUID reproducibles ([demo.ts](../database/demo.ts) y [demo-ids.ts](../database/demo-ids.ts)).
- Scripts `db:check`, `db:migrate`, `db:seed` y `db:verify`, que rechazan cualquier destino distinto de la rama development o de una base local de prueba ([scripts/db.ts](../scripts/db.ts)).
- `GET /api/health`.

**Qué se ejecutó**
- Migración 001 y seed en Neon development.
- 29 pruebas automatizadas.

## Fase B: motor presupuestal

**Qué se creó**
- Migración [002_budget_engine.sql](../database/migrations/002_budget_engine.sql):
  - Retiros de aportes (`monto_retirado`) y responsables de cada paso.
  - Tablas `operaciones` (idempotencia), `intentos_bloqueados` y `asignacion_aportes` (qué aporte respalda cada asignación).
  - Vista `v_financiacion`.
  - Vínculo de las 5 asignaciones demo con su aporte.
- Servicios en [src/server/services/](../src/server/services/):
  - Emergencias, actores y aportes.
  - Presupuesto y topes dinámicos.
  - Contingencia y reasignación de porcentajes.
  - Restricciones de financiación.
  - Evaluación preventiva y reservas transaccionales.
  - Cancelaciones.
  - Auditoría y outbox.
- Sesión demo con cookie HttpOnly firmada y cuatro roles: COORDINADOR, ACTOR, REVISOR y AUDITOR.
- 17 rutas en [app/api/](../app/api/).
- Documentos [API.md](API.md), [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) y la sección de eventos outbox en [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#eventos-outbox-fase-b).

**Qué se ejecutó (12/12/2026)**
- Se creó una instancia PostgreSQL 17 local y aislada (puerto 5433) con las bases `escudo_test`, para pruebas, y `escudo_dev`, para demostración. Las pruebas de escritura nunca usan Neon.
- Resultados: 72/72 pruebas, incluidas las de concurrencia con conexiones independientes. Ejemplo: dos compras simultáneas de 15 M contra 20 M de saldo produjeron una asignación y un bloqueo, con saldo final de 5 M.
- Se capturaron respuestas HTTP reales contra `escudo_dev` para la documentación.
- Corrección: las columnas DATE se devolvían como fecha con zona horaria y aparecían corridas. Ahora salen como `AAAA-MM-DD` ([postgres.ts](../src/server/db/postgres.ts)).
- Migración 002 aplicada en Neon development después de pasar las pruebas. `db:verify`: cuadre intacto.
- Commit `cb722eb`, fast-forward de `feature/backend-control` a `Backper1` y publicación en GitHub.

## Cierre de las Fases A y B (13/12/2026)

La revisión contra la especificación mostró cuatro huecos menores, que se cerraron en el commit `ae54845`:

| Hueco | Solución | Archivos |
|---|---|---|
| El diccionario de datos no describía la migración 002 | [MODELO_DATOS.md](MODELO_DATOS.md) cubre las Fases A y B: tablas nuevas, columnas, vistas redefinidas y qué reglas quedan pendientes | `docs/MODELO_DATOS.md` |
| No había usuario demo con rol AUDITOR | Migración [003_demo_auditor.sql](../database/migrations/003_demo_auditor.sql) con "Usuario DEMO 8" (`9b05a923-daeb-51d7-9022-caae91162f78`). El seed ahora crea 8 usuarios. | `database/migrations/003_demo_auditor.sql`, `database/demo.ts` |
| Los listados devolvían todas las filas sin límite | `limite` (1 a 500, 100 por defecto) y `desplazamiento` en emergencias, actores, aportes, asignaciones y auditoría | `src/server/services/*.ts`, `app/api/*/route.ts` |
| No había forma de cerrar sesión | `DELETE /api/sesion`, idempotente y con control de origen | `src/server/http.ts`, `app/api/sesion/route.ts` |

Además, `scripts/setup-demo.ts` ahora completa el mapa `DEMO_CREDENTIALS` agregando solo los usuarios que falten, sin alterar ni imprimir las credenciales existentes.

**Verificación**
- 76/76 pruebas: las 72 anteriores y 4 nuevas.
  - El auditor consulta todo su alcance y ninguna de sus 9 escrituras pasa (403, sin registrar operaciones).
  - La paginación no repite filas.
  - Los límites inválidos se rechazan.
  - El cierre de sesión borra la cookie.
- Migración 003 probada en dos escenarios:
  - En una base ya poblada agrega el auditor.
  - En una base vacía no hace nada y el seed crea los 8 usuarios.
  - Una segunda ejecución no aplica nada.
- Prueba HTTP local:
  - El auditor recibe 200 en las consultas y 403 al intentar escribir.
  - `limite=0` y `limite=501` responden 422.
  - Tras cerrar sesión, la siguiente consulta responde 401.
- Migración 003 aplicada en Neon development: 8 usuarios, 3 migraciones y cuadre intacto. Una prueba de solo lectura contra Neon (inicio de sesión como auditor, presupuesto, auditoría paginada y cierre de sesión) funcionó.
- `typecheck`, `lint` y `build` sin errores.

## Unión con la rama `frontend` (Persona 3), primer intento (histórico)

La rama `frontend` no comparte historia con las demás y guarda el proyecto dentro de `Reto_Recontruccion-main/`. Se preparó una unión en la rama local `integracion/backend-frontend` (commit `4dd872c`):

- Se copiaron los 22 archivos de Persona 3 a sus rutas en la raíz, idénticos a los originales: 5 nuevos y 17 modificados, sin borrados. `.env.example` combina las variables de ambos lados.
- Se corrigieron tres errores de compilación que ya venían en su rama, sin cambiar el comportamiento: una llave faltante en `app/page.tsx`, una condición nula en `app/territorial/page.tsx` y un uso de `.length` sobre un objeto en `app/asignaciones/page.tsx`.
- Verificación: 72/72 pruebas del backend, 16/16 de Python, `typecheck`, `lint` y `build`.

Esa rama quedó como antecedente. La unión definitiva se hizo en la Fase D, en `integracion/escudo-final` (commit `8b21b1c`), que aplica los mismos archivos sobre la Fase C.

## Fase C: control documental, modelos, revisión, outbox, necesidades y reactivación (13/12/2026)

Trabajo hecho en `Backper1`.

- **Migración 004** `004_document_control.sql`: soportes en `documentos`, columnas documentales, unicidades y control dual.
- **Migración 005** `005_review_engine.sql`: revisiones vinculadas a la solicitud y a la huella de datos.
- **Migración 006** `006_outbox_consumer.sql`: arriendos del consumidor del outbox y contador de reactivaciones de aportes.
- **Servicios nuevos:**
  - `documentos`, `documental`, `facturas`, `recibidos`, `conciliacion` y `pagos`.
  - `motor`, `proveedores` y `revisiones`.
  - Integraciones `dian`, `rues` y `ml`, todas simuladas o adaptadas y etiquetadas.
- **Rutas nuevas (16):** `facturas` (y `/evaluar`, `/validar`), `recibidos` (y `/validar`), `conciliacion`, `pagos` (y `/evaluar`), `documentos/[id]`, `proveedores` (y `/validar`), `alertas`, `revisiones`, `necesidades`, `dashboard` y `aportes/reactivar`.
- **C6:** consumidor `npm run sync:events` (`src/server/sync/`) con arriendos `SKIP LOCKED`, reintentos con espera y tabla `eventos_outbox` en ClickHouse deduplicada por `event_id`.
- **C7:** cobertura por necesidad (asignada vigente y recibida validada) y tablero agregado por factura.
- **C8:** reactivación de aportes RECHAZADO o RETIRADO a PROMETIDO, con soporte nuevo y nueva verificación.
- **Rutas actualizadas:** `asignaciones` y `asignaciones/evaluar`, que ahora consultan los modelos antes del bloqueo sin cambiar su entrada.
- **Capa HTTP:**
  - Cuerpos de 3 MB solo en los endpoints con soporte.
  - Bloqueos documentales como 409 después del commit.
  - Gancho `prepare` previo a la transacción.
  - Descarga privada de documentos.
- **Eventos:** todos los eventos llevan `fecha` y hay 18 tipos nuevos.
- **Pruebas:** 50 nuevas. En la Fase B se ajustaron tres aserciones: `controles_estadisticos` pasa de `NO_EVALUADOS` a `SIMULADOS` y cada reserva emite un evento más, `MODELO_EVALUADO`.
- **Verificación:**
  - 126/126 pruebas; `typecheck`, `lint` y `build` sin errores.
  - Demo HTTP completa en `escudo_dev`, pasos 1–16, más necesidades, tablero y reactivación (ver [API.md](API.md)).
  - `sync:events` en `escudo_dev` con destino de archivo local: 27 eventos procesados; la segunda ejecución no reenvió nada. Sin ClickHouse configurado termina con error y no modifica el outbox.
  - `db:verify` en `escudo_test` antes de las pruebas de la Fase C: «Integridad verificada».
- **Pendiente:**
  - Conexión real con el servicio de Persona 2 (falta la URL).
  - Configurar ClickHouse y ejecutar `sync:events` contra Neon development.

## Migraciones 004–006 en Neon development (13/12/2026)

Aplicadas con autorización expresa, solo en la rama development (`escudo`, esquema `escudo`), desde el commit `023358a` de `Backper1`.

- **Comprobaciones previas (solo lectura):**
  - Conexión directa, sin pooler, a la rama development.
  - 001–003 registradas.
  - Ningún dato existente viola las restricciones nuevas: 0 pagos no simulados, 0 constancias duplicadas, 0 decisiones finales repetidas. Las 2 revisiones existentes son `SOLICITAR_ACLARACION`, un valor admitido.
  - Las migraciones solo agregan tablas, columnas con valor por defecto o anulables, restricciones e índices.
- **`npm run db:migrate`:** «Migraciones aplicadas: 3. Total: 6», en una sola transacción. Las seis quedaron registradas con checksums iguales a los archivos.
- **`db:verify` antes y después:** «Integridad verificada» y el mismo cuadre: 1.000 M de presupuesto, 720 M asignados, 600 M pagados, 120 M comprometidos, 280 M de saldo global, 50 M de reserva y 230 M disponibles. Los conteos no cambiaron (auditoría 22, outbox 0).
- **Rutas de la Fase C contra Neon, solo consultas:** proveedores, facturas (legado sin binario), recibidos, conciliación, pagos, alertas, revisiones, necesidades y tablero responden 200. El tablero da 403 a un actor; un documento inexistente da 404; `pagos/evaluar` (de solo lectura) responde 200. `asignaciones/evaluar` no se llamó, porque deja registro de auditoría.
- **Después:** 126/126 pruebas en `escudo_test`, y `typecheck`, `lint` y `build` sin errores.

## Fase D: integración final (13/12/2026)

Rama `integracion/escudo-final`, creada desde `023358a`. Incorpora la analítica de Persona 2 (`origin/parte_analitica`, con merge `--no-commit`) y el frontend de Persona 3 (parche de `819cfc3..integracion/backend-frontend`). La procedencia de cada archivo y los conflictos están en [INTEGRACION_FINAL.md](INTEGRACION_FINAL.md).

- **Backend:**
  - `ml.ts` sigue el contrato v0.2.0, valida con zod y aplica un timeout. Envía `codigo_producto` y `x-vercel-protection-bypass` si está configurado. Ante un fallo responde `NO_EVALUADO` → `REVISION`.
  - Rutas nuevas `GET /api/sesion`, `/api/catalogos` y `/api/equidad`.
  - Ninguna migración nueva: 001–006 sin cambios.
- **Frontend:** todas las pantallas de gestión consumen `/api` con sesión real. `/ingresar` y `/revisiones` son nuevas y `/facturas` quedó completa.
- **Pruebas:** Vitest 131/131 (126 anteriores + 5 nuevas). `typecheck` y `build` correctos. `lint` con 0 errores y 4 advertencias de Persona 3. `pytest`: 83 aprobadas y 5 errores por un parquet offline que no está versionado.
- **Demostración D9** en `escudo_dev` con los modelos **REAL** del FastAPI local. Los resultados están en [GUIA_DEMO.md](GUIA_DEMO.md). Las identidades contables se verificaron en PostgreSQL.
- **Neon:** sin escrituras en la Fase D. **ClickHouse:** no configurado; los 40 eventos de la demo quedan `PENDIENTE`.

### Cierre técnico (13/12/2026)

- **Commits (publicados en GitHub el 13/12/2026, sin force y sin merge a `main`):**
  - `8b21b1c`: integración. Merge de `parte_analitica` con el frontend aplicado como parche; `4dd872c` no se añadió como padre.
  - `9cbbc6e` en `Backper1`: documentos de Neon.
  - `1dc4b27`: merge de `Backper1` en la integración.
  - `92d7668`: cierre técnico de la Fase D.
  - `81cb984`: Python 3.12 fijado para la función `api/index.py` (Vercel no admite 3.11).
- **Demostración reproducible:**
  - Serie DIAN sintética **firmada** (`SIM-`, HMAC-SHA384 con `DIAN_SIM_SECRET`, solo con `DEMO_MODE`).
  - Sin relajar la unicidad ni borrar facturas.
  - 24/24 en dos ejecuciones seguidas, con modelos REAL.
  - Copia de `escudo_dev` antes de cualquier cambio.
- **Motor:** el historial o la evidencia insuficiente siempre va a REVISION; antes podía quedar en AVISO. La prueba 36 se actualizó a esa regla.
- **ClickHouse:** la tabla de ingesta pasa a `raw_eventos_outbox` (configurable). `sync:events` emite un aviso operativo si falla y conserva los eventos.
- **Vercel:**
  - `ML_API_URL=mismo-despliegue`.
  - El secreto de bypass solo viaja a hosts del propio proyecto.
- **Interfaz:**
  - El percentil de anomalía se aclara como «no es probabilidad de fraude».
  - Se marcan los perfiles anonimizados.
  - El centro de control muestra el aviso operativo del outbox.
- **Pruebas:**
  - Vitest 134/134.
  - pytest 83 aprobadas y 5 omitidas, contra 127.0.0.1:5433; son pruebas de datos que esperan el parquet offline de Persona 2.
  - Typecheck y build correctos; lint con 0 errores.

## Unión con Persona 2 y respuestas P2 (13/12/2026)

- `6e836be` y `6adaf98`: estado de Vercel y arreglo del build (seed y verify no se suben).
- Merge de `parte_analitica` (`b4ddd99`, incluye el PR #1 de Persona 3) sin conflictos.
- P2-04 (política `motor-integrado-v2`), P2-08 (huellas HMAC con sal en `sync:events`) y la extracción asistida de facturas con evidencia en la auditoría. Detalle en [ESTADO_FINAL_PROYECTO.md §18](ESTADO_FINAL_PROYECTO.md).
- Verificación local: Vitest 142/142 dos veces, pytest 105 + 8 omitidas, typecheck y lint sin errores ni advertencias, demo HTTP 24/24 con modelos REAL y extractor probado con la factura XML de ejemplo.

## Neon development y ClickHouse Cloud, con autorización (13/12/2026)

- **Rol `escudo_analitica`** (SQL de Persona 2, con la base `escudo` en lugar de `neondb`). Solo `SELECT` sobre 14 tablas y vistas, sesiones de solo lectura y `statement_timeout` de 60 s. Se probó conectando con el propio rol: lee lo permitido y rechaza usuarios, auditoría, outbox, documentos, escrituras y DDL. Su URL quedó en el `.env.local` de Persona 1 para entregarla por privado.
- **Demostración en Neon development:** 24/24 por HTTP con modelos REAL, en la emergencia `DEMO-D9-20261213161134` (id `251d107e-17bd-419f-b61e-568fa6e8e60a`). El script solo acepta Neon con `DEMO_PERMITIR_NEON_DEVELOPMENT=si` y verifica la rama antes de escribir.
- **`sync:events` → ClickHouse Cloud:** los 41 eventos pendientes eran todos de esa emergencia (ningún evento histórico). Resultado: 41 procesados en un intento, 41 únicos en `raw_eventos_outbox`, 21 tipos de evento, 0 identificadores de usuario en claro y 41 con huella HMAC hecha con la sal oficial.

## Bases de datos

| Base | Uso | Migraciones | Escrituras de prueba |
|---|---|---|---|
| Neon `escudo`, rama development | Integración compartida del equipo | 001 a 006 | Solo con autorización (13/12/2026): el rol de solo lectura `escudo_analitica` y una demostración en una emergencia propia, emergencia `DEMO-D9-20261213161134` (id `251d107e-17bd-419f-b61e-568fa6e8e60a`). La emergencia inicial del equipo no se tocó. |
| Neon, rama de producción | — | Sin cambios | No |
| Local `escudo_test` (puerto 5433) | Pruebas automatizadas | 001 a 006 | Sí. Cada caso se revierte; las pruebas de concurrencia crean emergencias de prueba propias. |
| Local `escudo_dev` (puerto 5433) | Demostración HTTP | 001 a 006. Contiene las operaciones de las demos de las Fases C y D (siete emergencias `DEMO-D9-*`, cuatro de ellas incompletas por ejecuciones fallidas durante el ajuste del script). | Sí. Base desechable. |

## Pendientes para las fases siguientes

- Ajuste documental para cancelar asignaciones que ya tienen facturas o pagos.
- Tope por demanda pendiente de cada necesidad dentro del motor (hoy la sobrecobertura solo envía a revisión).
- Pruebas de las pantallas de frontend sobre las rutas de la Fase C.
- Roles SQL de mínimo privilegio y un proveedor de identidad real antes de producción.

## Adenda obligatoria (13/12/2026, rama local `backend/adenda`)

**Cambios en el código:**
- Distribución final al 100 % obligatoria para operar.
- Guarda de idempotencia y evidencia del cupo progresivo; clasificación de proveedores.
- Migración 007 con la evidencia de extracción inmutable.
- Controles de varias líneas, totales, moneda y señal estadística.
- Compuerta de pago con alertas estadísticas separadas.
- `GET /api/impacto`.
- NIT seudonimizado en eventos.

**Pruebas:** 12 nuevas en Vitest (154 en total), incluidas 2 de concurrencia.

**Bases:** migración aplicada solo en `escudo_test` y `escudo_dev`. Sin cambios en Neon. Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).
