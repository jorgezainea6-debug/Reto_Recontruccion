# Guía para el equipo · Fases A y B del backend

**Para quién:** Persona 2 (datos, ClickHouse y modelos) y Persona 3 (frontend).
**Rama:** `Backper1`.
**Fecha:** 12 de diciembre de 2026.

Esta guía resume lo que se construyó y se ejecutó en el backend durante las fases A y B, y explica desde dónde puede continuar cada persona. Los detalles están en los documentos enlazados.

## 1. En una frase

Ya existe un **backend transaccional en TypeScript** sobre PostgreSQL (esquema `escudo`, en Neon). Calcula el presupuesto y los topes por rubro, registra aportes, evalúa y reserva compras de forma segura ante la concurrencia, cancela asignaciones y deja auditoría y eventos de cada operación. Se consume desde Next.js en `/api/*`.

## 2. Importante: hoy conviven dos backends

| | Backend nuevo (fases A y B) | Backend anterior (FastAPI) |
|---|---|---|
| Lenguaje | TypeScript, rutas de Next.js | Python, `api/index.py` y `escudo/` |
| Rutas | `/api/presupuesto`, `/api/rubros`, `/api/asignaciones`… | `/api/py/*` |
| Base de datos | Esquema **`escudo`** en Neon (rama development) | Esquema `public` (`sql/postgres/`) |
| Motor presupuestal | [src/server/services/](../src/server/services/) | `escudo/presupuesto/motor.py` |
| Estado | **Fuente oficial** de saldos, reservas y auditoría | Se conserva intacto. Hoy aloja los modelos de Persona 2 y las páginas actuales. |

Las dos bases **no se sincronizan**. Un saldo que aparece en `/api/py/...` no es el saldo oficial. Las tablas antiguas de FastAPI no se modificaron.

## 3. Qué se creó

### Fase A: modelo de datos

| Elemento | Dónde | Para qué |
|---|---|---|
| Migración 001 | [database/migrations/001_initial.sql](../database/migrations/001_initial.sql) | 21 tablas del esquema `escudo`, vistas de saldo, triggers de integridad y auditoría protegida contra modificaciones |
| Escenario demo | [database/demo.ts](../database/demo.ts), [demo-ids.ts](../database/demo-ids.ts) | Emergencia `ESCUDO-DEMO-001` con 215 registros sintéticos (216 con el usuario auditor de la migración 003). UUID reproducibles con `demoId("entidad", n)`. |
| Seed y verificación | [database/seed.ts](../database/seed.ts), [verify.ts](../database/verify.ts) | Carga idempotente y comprobación del cuadre inicial |
| Scripts | [scripts/](../scripts/) | `migrate`, `check-db`, `verify-seed`, `setup-demo` y la protección del destino en `db.ts` |
| Conexiones | [src/server/db/](../src/server/db/) | Pool PostgreSQL, cliente ClickHouse opcional y health check |
| Health | `GET /api/health` | Estado de PostgreSQL y ClickHouse |
| Documentación | [MODELO_DATOS.md](MODELO_DATOS.md), [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md) | Diccionario de datos, preparación del entorno y formatos de intercambio |

### Fase B: motor presupuestal

| Elemento | Dónde | Para qué |
|---|---|---|
| Migración 003 | [database/migrations/003_demo_auditor.sql](../database/migrations/003_demo_auditor.sql) | Usuario sintético con rol AUDITOR (solo lectura) |
| Migración 002 | [database/migrations/002_budget_engine.sql](../database/migrations/002_budget_engine.sql) | Retiros de aportes, idempotencia (`operaciones`), intentos bloqueados, vínculo aporte-asignación y vista `v_financiacion` |
| Servicios | [src/server/services/](../src/server/services/) | emergencias, actores, aportes, presupuesto, rubros, financiacion, evaluacion, asignaciones, auditoria, outbox, operacion y base |
| HTTP y sesión | [src/server/http.ts](../src/server/http.ts), [session.ts](../src/server/session.ts) | Formato `{ok, data}` y `{ok, error}`, validación Zod y cookie firmada |
| Endpoints | [app/api/](../app/api/) | 17 rutas: sesión, emergencias, actores, aportes, presupuesto, rubros, asignaciones y auditoría |
| Pruebas | [tests/](../tests/) | 76 pruebas, entre ellas cuadre, bloqueos, concurrencia, idempotencia, cancelaciones y seguridad |
| Documentación | [API.md](API.md), [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) | Contratos con ejemplos reales, fórmulas, reglas y limitaciones |

## 4. Qué se ejecutó y dónde

| Acción | Dónde | Resultado |
|---|---|---|
| Migración 001 y seed | Neon, rama **development**, base `escudo` | 21 tablas y 215 registros demo |
| Migración 002 | Neon, rama **development** | Aplicada el 12/12/2026 después de pasar todas las pruebas |
| Migración 003 | Neon, rama **development** | Aplicada el 13/12/2026: 8 usuarios demo, cuadre intacto |
| `db:verify` (solo lectura) | Neon development | Cuadre inicial intacto: "Integridad verificada" |
| 76 pruebas | PostgreSQL **local aislado** (`escudo_test`) | 76/76. Las pruebas de escritura nunca usan Neon. |
| Demostración HTTP real | PostgreSQL local (`escudo_dev`) | Respuestas JSON documentadas en [API.md](API.md) |
| `typecheck`, `lint` y `build` | Local | Sin errores |
| Producción de Neon | — | **No se tocó** |
| ClickHouse | — | No conectado (`NOT_CONFIGURED`). El motor funciona sin él. |

### Cuadre del escenario inicial (COP)

| Rubro | % | Tope | Asignado | Saldo | Pagado | Estado |
|---|---:|---:|---:|---:|---:|---|
| Agua y saneamiento | 30 | 300 M | 280 M | 20 M | 280 M | ABIERTO |
| Albergue | 25 | 250 M | 190 M | 60 M | 190 M | ABIERTO |
| Salud | 20 | 200 M | 130 M | 70 M | 130 M | ABIERTO |
| Alimentación | 15 | 150 M | 80 M | 70 M | 0 | ABIERTO |
| Logística | 5 | 50 M | 40 M | 10 M | 0 | ABIERTO |
| Reserva | 5 | 50 M | 0 | 50 M | 0 | RESERVADO |
| **Total** | 100 | **1.000 M** | **720 M** | **280 M** | **600 M** | |

Disponible para operar: **230 M** (280 M de saldo menos 50 M de reserva). Comprometido pendiente de pago: 120 M.

## 5. Cómo ponerlo en marcha

Requisitos: Node 20 o superior (se probó con Node 24) y acceso a la rama development de Neon. **Pide a Persona 1 por un canal privado** las dos URLs de conexión. No las compartas en el chat del equipo ni en el repositorio.

```bash
git fetch origin
git switch Backper1
npm ci
cp .env.example .env.local        # solo si no tienes uno
```

En `.env.local`:

1. Pega `DATABASE_URL` (la URL con `-pooler`) y `DATABASE_URL_UNPOOLED` (la URL directa).
2. Genera tu propio `SESSION_SECRET`. El comando está en el paso 5 de [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#preparar-el-entorno).
3. Deja `DEMO_MODE=true`.
4. Genera **tus propias** credenciales demo:
   ```bash
   npx tsx scripts/setup-demo.ts
   ```
   El script escribe en tu `.env.local` un mapa `DEMO_CREDENTIALS` con una credencial aleatoria para cada uno de los 8 usuarios demo. Si ya tenías un mapa, conserva tus credenciales y solo agrega las que falten. Esas credenciales solo sirven en tu servidor local. No hace falta pedirle las de nadie.

Comprueba la conexión. Estos dos comandos **no escriben**:

```bash
npm run db:check     # postgres: CONNECTED, clickhouse: NOT_CONFIGURED
npm run db:verify    # "Integridad verificada"
```

**No ejecutes `db:migrate` ni `db:seed`** sobre Neon: la base ya está migrada y cargada.

Arranca solo el frontend y la API TypeScript con:

```bash
npm run dev:web      # http://localhost:3000
```

`npm run dev` levanta además FastAPI y necesita el entorno Python del README.

### Iniciar sesión

| Rol | Usuario demo | UUID |
|---|---|---|
| COORDINADOR | Usuario DEMO 6 | `9334359a-b695-5256-aab2-d6825c7afdf3` |
| ACTOR | Usuarios DEMO 1 a 5 | `demoId("usuario", 0)` a `demoId("usuario", 4)` |
| REVISOR | Usuario DEMO 7 | `296096df-24c8-523e-852e-ede9e17670e2` |
| AUDITOR (solo lectura) | Usuario DEMO 8 | `9b05a923-daeb-51d7-9022-caae91162f78` |

Abre tu `.env.local`, toma de `DEMO_CREDENTIALS` el valor asociado al UUID del rol que quieras y envíalo a `POST /api/sesion` como `{"credencial": "…"}`. La respuesta crea una cookie HttpOnly válida por una hora. Para cerrar sesión usa `DELETE /api/sesion`. El navegador nunca envía el usuario ni el rol: el servidor los obtiene de la cookie.

UUID de la emergencia demo: `dd1d192d-8c35-5ca5-b2cd-25115aa9711c`.

### Cuidado al escribir en Neon development

La rama development es **compartida**. Una reserva o un aporte creados desde tu entorno cambian los saldos que ven todos. Para consultar no hay problema. Si quieres experimentar con escrituras (reservas, retiros, reasignaciones), avisa primero al equipo o usa una base local (sección 8).

## 6. Para Persona 3 (frontend)

### Qué consumir

| Necesidad de la pantalla | Endpoint |
|---|---|
| Tarjetas de presupuesto global | `GET /api/presupuesto?emergencia_id=…` |
| Tabla o barras de rubros | `GET /api/rubros?emergencia_id=…` |
| Lista de asignaciones | `GET /api/asignaciones?emergencia_id=…` |
| Simulador "¿puedo comprar esto?" | `POST /api/asignaciones/evaluar` (no reserva nada) |
| Confirmar una compra | `POST /api/asignaciones` |
| Simulador de topes | `POST /api/rubros/simular` (solo COORDINADOR) |
| Historial | `GET /api/auditoria?emergencia_id=…&tipo=auditoria\|movimientos\|observadas` |

Los contratos completos, los permisos y las respuestas reales están en [API.md](API.md).

### Diferencias con el `useApi` actual

[lib/api.ts](../lib/api.ts) apunta a `/api/py` (FastAPI) y lee los errores en `detail`. La API nueva es distinta:

- Ruta base `/api` (sin `/py`).
- Éxito: `{ "ok": true, "data": … }`. Error: `{ "ok": false, "error": { "code", "message", "details" } }`.
- Necesita la cookie de sesión. Usa `fetch` del mismo origen con `credentials: "same-origin"`.
- Pide siempre los datos con `cache: "no-store"` y vuelve a consultar presupuesto y rubros después de cada escritura.
- Los listados (asignaciones, aportes, auditoría…) devuelven como máximo 100 filas por defecto. Usa `limite` (hasta 500) y `desplazamiento` para paginar.
- Para cerrar sesión llama a `DELETE /api/sesion`.

Lo más simple es crear un helper aparte, por ejemplo `useBackend`, sin cambiar `useApi`, porque otras páginas siguen usando FastAPI.

### Cómo mostrar los datos

- Los montos llegan como **cadenas** (`"20000000.00"`). Para mostrarlos con formato, usa `Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" })`. No uses esos valores para calcular decisiones en el navegador.
- `saldo` tiene signo: un valor negativo indica déficit. Muestra `deficit` por separado.
- Colores sugeridos para `estado`: ABIERTO verde, LLENO gris, EXCEDIDO rojo y RESERVADO azul o neutro (la reserva no se puede gastar directamente).
- `disponible` es la capacidad del rubro y `disponible_operativo` es el límite global. El monto que se puede comprar en realidad es el `limite_efectivo` que devuelve la evaluación.
- En una evaluación, `estado` puede ser `ELEGIBLE`, `REVISION` o `BLOQUEADA`, y `motivos` trae **todos** los códigos de rechazo. El significado de cada código está en [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md#evaluación-preventiva).
- Siempre viene `controles_estadisticos: "NO_EVALUADOS"`. **No muestres "precio normal" ni "proveedor confiable"**: los modelos todavía no están conectados a este motor.
- Una reserva rechazada responde **HTTP 409** con `error.code = "RESERVA_RECHAZADA"` y la decisión completa en `error.details`.
- Para enviar una reserva genera una `clave_idempotencia` (por ejemplo, `crypto.randomUUID()`) y **reutiliza la misma** si reintentas tras un error de red. Así no se crea una compra duplicada.

## 7. Para Persona 2 (datos y modelos)

### Cómo encajan los modelos

Tus funciones `evaluar_precio` y `evaluar_proveedor` (rama `parte_analitica`) siguen la misma regla que el motor nuevo: **un modelo nunca bloquea; solo puede elevar una operación a REVISION**. Las restricciones presupuestales siempre bloquean. Encajan bien.

Sin embargo, tu integración actual (ver `docs/revision_persona1.md` en tu rama) se conecta al **motor Python anterior** y a `/api/py/asignaciones/simular`. El motor oficial es ahora el de TypeScript. Propuesta para la Fase C, abierta a discusión:

1. El motor TypeScript llama a tus endpoints `/api/py/evaluar/precio` y `/api/py/evaluar/proveedor` **antes** de bloquear la emergencia. Nunca debe hacerlo durante la transacción.
2. Traduce `efecto_motor` (`NINGUNO`, `AVISO` o `REVISION`) a los campos `controles_estadisticos` y `riesgo_integral`, y guarda la `version_modelo` y la política en auditoría y outbox.
3. Si tu servicio no responde, el resultado queda `NO_EVALUADO` y la operación pasa a REVISION. Nunca se interpreta como "normal".

### Identificadores que hay que homologar

| Motor (esquema `escudo`) | Lo que esperan tus funciones | Brecha |
|---|---|---|
| `producto_id` (UUID) más `productos.codigo` y `unidad_medida` | Descripción con presentación ("ARROZ BLANCO 500 GR") | Falta una tabla o un campo de equivalencia con tus referencias |
| `municipio_id` = `D0001`… `D0008` (ficticios) | Código DANE de 5 o 2 dígitos | Los municipios demo no son DANE. Hay que mapearlos o usar `region=None`. |
| `proveedor_id` (UUID), con NIT `DEMO-…` ficticio | NIT real | Los proveedores demo devolverán `HISTORIAL_INSUFICIENTE` |

Necesitamos acordar este mapeo antes de conectar los modelos.

### Eventos outbox

Cada operación deja eventos en `escudo.outbox` con estado `PENDIENTE`, cada uno con `event_id` único y un `correlation_id`. Los tipos y un payload real están en [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#eventos-outbox-fase-b). Los más útiles para analítica son `SOLICITUD_EVALUADA`, `SOLICITUD_BLOQUEADA`, `ASIGNACION_CREADA` y `ASIGNACION_CANCELADA`.

Si construyes el consumidor hacia ClickHouse:
- Deduplica por `event_id`.
- Actualiza `estado`, `intentos` y `processed_at`.
- No copies datos personales ni soportes.
- Excluye o marca los eventos con `es_demo: true` en cualquier análisis real.

## 8. Pruebas y base local

Las pruebas de escritura **solo** se ejecutan contra una base local llamada `escudo_test` (o `escudo_dev`) en `localhost`. El código rechaza cualquier otro destino.

```powershell
# PowerShell, desde la ruta con C: mayúscula (ver la nota abajo)
Set-Location C:\ruta\al\repo
$env:DATABASE_URL = "postgresql://usuario:clave@localhost:5432/escudo_test"
$env:DATABASE_URL_UNPOOLED = $env:DATABASE_URL
$env:TEST_DATABASE_URL = $env:DATABASE_URL
$env:DEMO_MODE = "true"
npm run db:migrate; npm run db:seed; npm run test
```

- Sin `TEST_DATABASE_URL` se ejecutan solo las 20 pruebas unitarias. Las 52 de integración se omiten.
- Se usó **PostgreSQL 16 o superior instalado de forma nativa**. El contenedor Docker del README crea otra base (`escudo`, modelo anterior) y, como el servidor corre dentro del contenedor, la verificación de conexión local puede rechazarlo.
- **Windows y VS Code:** si Vitest muestra "failed to find the current suite" o un error de `server-only`, la terminal abrió la ruta como `c:\` en minúscula. Ejecuta los comandos desde `C:\…`.

## 9. Reglas para seguir trabajando

- **No edites** las migraciones `001`, `002` ni `003`: ya están aplicadas. Cualquier cambio de esquema va en una migración nueva (`004_…`), y hay que avisar a Persona 1.
- No ejecutes migraciones ni seed sobre la rama de producción de Neon.
- No subas `.env.local`, credenciales, URLs de conexión ni `DEMO_CREDENTIALS`.
- El dinero se calcula con `NUMERIC` en PostgreSQL y con `decimal.js` en TypeScript, nunca con `Number` o `float`.
- Toda operación que mueva dinero va en una transacción con bloqueo de la emergencia, auditoría y outbox. No hay atajos por SQL directo.
- Los datos demo están marcados (`es_demo`) y deben mostrarse como tales.

## 10. Limitaciones actuales

- Los modelos de precio y proveedor **no están conectados** al motor nuevo. Fuera del modo demo, una compra válida queda en REVISION sin reservar recursos.
- No se puede cancelar una asignación con facturas, recibidos o pagos vigentes, porque todavía no existe el ajuste documental.
- Las restricciones de financiación solo admiten rubro y municipio.
- La autenticación es de demostración: credenciales por usuario sintético, sin un proveedor de identidad real.
- Todavía no existe el consumidor del outbox.
- Las páginas actuales del frontend siguen leyendo FastAPI.

## 11. Qué sigue

| Fase | Responsable | Contenido propuesto |
|---|---|---|
| C | Persona 1, con Persona 2 | Facturación, recibidos y pagos con el mismo bloqueo; ajuste documental; conexión de los modelos (sección 7) |
| D y E | Equipo | Según el plan del reto |
| En paralelo | Persona 3 | Migrar las pantallas de presupuesto, rubros y asignaciones a `/api/*` |
| En paralelo | Persona 2 | Mapeo de identificadores y consumidor del outbox |

## 12. Índice de documentos

| Documento | Contenido |
|---|---|
| [API.md](API.md) | Endpoints, permisos, errores y respuestas reales |
| [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) | Fórmulas, estados, redondeo, contingencia, concurrencia, idempotencia y cancelaciones |
| [MODELO_DATOS.md](MODELO_DATOS.md) | Tablas, relaciones y diccionario de datos |
| [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md) | Preparación del entorno, formatos, outbox y conteos iniciales |
| [HISTORIAL_BACKEND.md](HISTORIAL_BACKEND.md) | Qué se hizo, ejecutó y verificó en cada entrega, y el estado de cada base de datos |

Si tienes dudas sobre el backend o necesitas las URLs de conexión, escríbele a Persona 1.
