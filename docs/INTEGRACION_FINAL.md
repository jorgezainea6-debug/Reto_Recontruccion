# Integración final de ESCUDO · Fase D

Rama de trabajo: `integracion/escudo-final`, creada desde `Backper1` @ `023358a` (Fase C).

Commits del 13/12/2026, publicados en GitHub sin force:

| Commit | Contenido |
|---|---|
| `8b21b1c` | Merge de `origin/parte_analitica` (padres `023358a` y `673cd38`), con el frontend aplicado como parche |
| `9cbbc6e` (en `Backper1`) | Documentos de Neon development |
| `1dc4b27` | Merge de `Backper1` en la integración. `Backper1` queda como ancestro |
| `92d7668` | Cierre técnico: serie DIAN firmada, reglas de revisión, tabla de ingesta y ajustes para Vercel |
| `81cb984` | Python 3.12 fijado (`.python-version`) para la función de Vercel |
| `6e836be`, `6adaf98` | Estado de Vercel y arreglo del build (seed y verify fuera de la subida) |
| merge de `parte_analitica` | Unión con Persona 2 (`b4ddd99`), incluido el PR #1 de Persona 3 |
| (este cierre) | Documentación final: [ESTADO_FINAL_PROYECTO.md](ESTADO_FINAL_PROYECTO.md), [CIERRE_PERSONA_1.md](CIERRE_PERSONA_1.md), [ENTREGABLES_PERSONA_2.md](ENTREGABLES_PERSONA_2.md), [ENTREGABLES_PERSONA_3.md](ENTREGABLES_PERSONA_3.md), [PLAN_ENTREGA_FINAL.md](PLAN_ENTREGA_FINAL.md) |

Se hizo push de `Backper1` y `integracion/escudo-final`. No se hizo merge a `main` ni despliegue en Vercel.

## 0. Estado por pieza

| Pieza | Implementado | Probado localmente | Conectado a servicio externo | Desplegado | Pendiente |
|---|---|---|---|---|---|
| Backend Next.js (`/api/*`, 35 rutas) | Sí | Sí: Vitest 134/134 y demostración por HTTP 24/24, dos veces | Neon development: solo lectura en la Fase D | No | Preview en Vercel |
| PostgreSQL (migraciones 001–006) | Sí | Sí (`escudo_test`, `escudo_dev`) | Neon development: 001–006 aplicadas y verificadas | Neon development (no producción) | Nada en la Fase D |
| Frontend (12 páginas) | Sí | Sí: 200 en `next dev` y build correcto | A través de `/api` | No | Preview |
| Modelos v0.2.0 (FastAPI `/api/py`) | Sí (Persona 2) | Sí: uvicorn local, origen REAL | No | No | Función Python en el Preview |
| Serie DIAN sintética firmada | Sí | Sí (prueba 11b y demostración) | No aplica: es una **simulación**, sin integración con la DIAN | No | `DIAN_SIM_SECRET` en el Preview |
| Outbox y consumidor (`sync:events`) | Sí | Sí, con dobles de prueba (arriendos, reintentos, deduplicación) | **No**: ClickHouse no configurado | No | Credenciales y prueba real autorizada |
| Indicadores de equidad y cobertura | Sí | Sí | No | No | Validar con datos reales |
| Datos de proveedores reales (parquet) | Persona 2, offline | No: 5 pruebas omitidas | No | No | Pipeline offline de Persona 2 |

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

`lib/demo.ts`, `lib/services/api-backend.ts` y `lib/services/api-ml.ts` ya no se importaban desde ninguna página. Persona 3 los retiró en la rama `p3/limpieza-servicios` (actividad P3-04), lo que elimina las 4 advertencias de lint.

**`4dd872c` no se añadió como padre.** Se verificó que representa fielmente el frontend de Persona 3: es el merge de `Backper1@819cfc3` con `origin/frontend@5a41ee8` (autor Jorge Zainea), con la subcarpeta movida a la raíz y solo tres correcciones de compilación de una línea. Aun así, añadirlo exigía editar `MERGE_HEAD` a mano e incorporaba una raíz de historia no relacionada y la base de la Fase B. La autoría queda registrada en el mensaje de `8b21b1c` con `Co-authored-by` y en este documento. Las ramas de Persona 3 se conservan intactas.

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
| ClickHouse | **No configurado** (`NOT_CONFIGURED`): `CLICKHOUSE_URL`, `CLICKHOUSE_USER` y `CLICKHOUSE_PASSWORD` están vacías. Los eventos quedan `PENDIENTE` en `escudo.outbox`. No se envió ni se reenvió ningún evento. |
| FastAPI en Vercel | No desplegado, porque requiere autorización. |

## 4. Decisiones pendientes con Persona 2 (sección 8 de `acuerdo_integracion.md`)

| Punto | Estado en esta integración |
|---|---|
| Variable de la URL analítica | Se usa `ML_API_URL`, la base que incluye `/api/py`. `ANALITICA_URL` no se lee. |
| Analítica caída: ¿`AVISO` o `REVISION`? | **REVISION** (decisión de Persona 1). |
| `HISTORIAL_INSUFICIENTE` (en `revision_persona1.md` se proponía aviso) | **REVISION** (decisión de Persona 1, Fase D). El motor no respeta en este caso el AVISO de `policies.json`. |
| `ATENCION` y `MEDIO` | Siguen como **AVISO**: según la política de Persona 2 no son sobrecosto (`RIESGO_ALTO`/`CRITICO`) ni proveedor atípico (`ALTO`), que van a REVISION. |
| Llamada HTTP antes del bloqueo | Implementada: `prepareModels` se ejecuta fuera de la transacción. |
| Mapeo de estados | `NORMAL` y `BAJO` → `NORMAL`. `ATENCION`, `RIESGO_ALTO`, `CRITICO`, `MEDIO` y `ALTO` → `ATIPICO`. Las dos variantes de evidencia o historial insuficiente → `INSUFICIENTE`. |
| Nombres en ClickHouse | Se adoptó **`raw_eventos_outbox`** (`database/clickhouse/raw_eventos_outbox.sql`), configurable con `CLICKHOUSE_TABLA_EVENTOS`. Hay un único consumidor (TypeScript). Falta la confirmación de Persona 2. |
| Precios del seed, presentaciones y municipios reales | Pendientes. No se modificó el seed compartido. |

## 5. Reglas de decisión vigentes (cierre técnico)

| Situación | Resultado |
|---|---|
| Restricción financiera o documental obligatoria incumplida (presupuesto, rubro, cupo, validación, duplicado) | **BLOQUEADA**, sin descontar dinero |
| Sobrecosto (`RIESGO_ALTO` o `CRITICO`) | REVISION |
| Proveedor atípico (`ALTO`) | REVISION |
| Evidencia de precio o historial del proveedor insuficiente | REVISION |
| Modelo requerido no disponible (error, tiempo agotado, respuesta inválida o sin configuración) | REVISION (`MODELO_NO_DISPONIBLE`), con origen `NO_EVALUADO` |
| Fallo de ClickHouse que impide una evaluación requerida | El servicio Python responde con error, el resultado es `NO_EVALUADO` y la solicitud va a REVISION. Hoy los modelos leen `data/referencia`, no ClickHouse |
| Fallo de ClickHouse solo al sincronizar eventos | **Aviso operativo**: `sync:events` deja los eventos en `ERROR` para reintento, y el centro de control muestra el aviso. Las asignaciones confirmadas no se revierten |
| `ATENCION` (precio) o `MEDIO` (proveedor) | AVISO, visible en `hallazgos` |

Nunca se devuelve `NORMAL` sin evidencia. El percentil de anomalía se presenta como una comparación con el segmento del proveedor, **no** como una probabilidad de fraude. La interfaz lo indica de forma explícita.

## 6. Modelos y datos de demostración

| Elemento | Naturaleza |
|---|---|
| Ejecución de `evaluar_precio` y `evaluar_proveedor` (v0.2.0, política 2026-12-12) | **Algoritmo real** de Persona 2, ejecutado en el FastAPI local |
| Referencias de precio (`sobrecostos_gb_p95.csv`, `distribuciones_precios.json`) y `proveedores_evaluados.csv` | Derivados de **datos históricos reales** (SECOP y TVEC, con corte 2026-12-09). Los NIT están seudonimizados con SHA-256 |
| Proveedores `DEMO-P-1` a `DEMO-P-20`, actores, emergencias y municipios `D0001`–`D0008` | **Sintéticos** (seed de Persona 1) |
| Resultado del Modelo 2 para un `DEMO-P-n` | **Anonimizado**. Ver la asociación más abajo |
| Señales sin `ML_API_URL` | **Fixtures simulados** (`fixture-demo-v1`), con origen `SIMULADO` |
| Facturas `FE-*` y `SIM-*`, y RUES | **Simulaciones**. No existe integración con la DIAN ni con RUES |

Cómo se asocia un `DEMO-P-n` a un resultado real:

1. `config/proveedores_demo.json` asigna un perfil a cada NIT y un nivel a cada perfil. Por ejemplo, `ATIPICO_SINTETICO` → `ALTO`.
2. `proveedor_ejemplo(nivel)` elige **un solo** proveedor real de `proveedores_evaluados.csv` según una regla determinista:
   - **BAJO:** el de menor percentil entre los que tienen al menos 5 contratos.
   - **ALTO:** el de mayor percentil entre los que muestran antigüedad corta o concentración en un contrato.
   - **Historial insuficiente:** respuesta sin score.
3. Todos los DEMO del mismo nivel reciben el mismo caso, con montos redondeados y sin NIT.

La respuesta lo declara en `advertencias`, y la interfaz marca «Perfil anonimizado de un proveedor real: no es historial propio». No es el historial contractual del proveedor ficticio.

## 7. Pruebas (cierre técnico, 13/12/2026)

| Prueba | Resultado |
|---|---|
| `npm run test` (Vitest desde `C:\`, con `escudo_test`) | **134/134**: las 131 anteriores más 3 nuevas (serie DIAN firmada, tabla de ingesta y helpers de Vercel). La prueba 36 se actualizó a la regla nueva: historial insuficiente → REVISION. |
| `pytest` (comprobado antes: `127.0.0.1:5433/escudo_test`, sin `DATABASE_URL` ni `.env`) | **83 aprobadas y 5 omitidas.** Las 5 omitidas son pruebas de **datos** que dependen de `data/processed/limpio/resultados_proveedores.parquet` (ver la sección 8). |
| `npm run typecheck` | Sin errores. |
| `npm run lint` | 0 errores y 4 advertencias, en `lib/services/api-backend.ts` (obsoleto, de Persona 3). |
| `npm run build` | Correcto: 12 páginas y 35 rutas API. No accede a la base durante la compilación. |
| Páginas en `next dev` | Las 12 responden 200. |
| Demostración con modelos REAL | **24/24 en dos ejecuciones seguidas** con facturas `SIM-` distintas. Ver [GUIA_DEMO.md](GUIA_DEMO.md). |

Una advertencia de la Fase D: la primera ejecución de `pytest` se lanzó sin los ajustes de entorno y se detuvo de inmediato. Pudo intentar un `SELECT 1` contra `localhost:5432`. Desde entonces la configuración se comprueba antes de cada ejecución.

## 8. El parquet que falta

| Pregunta | Respuesta |
|---|---|
| Archivo | `resultados_proveedores.parquet` |
| Ruta esperada | `data/processed/limpio/` |
| Script que lo genera | `python -m scripts.entrenar_modelos --version v0.2.0 --sobrescribir`, que usa `scripts/entrenar_proveedores.py`, línea `res.to_parquet(...)` |
| Entradas | `contratos_secop.parquet`, `sanciones_secop.parquet` y `proveedores.parquet` (de `python -m scripts.preprocess`), que se generan desde `data/raw` (`python -m scripts.descargar_todo`) |
| Fuente original | SECOP II y TVEC (datos.gov.co, a través de **Croma**, unos 300 créditos con `CROMA_API_KEY`) |
| Dependencias | pandas, numpy, scikit-learn, scipy y pyarrow (`requirements-dev.txt`) |
| Tamaño | Desconocido aquí: el archivo no existe en este equipo. La versión publicable seudonimizada (`data/referencia/proveedores_evaluados.csv`) ocupa 3,6 MB y tiene 12.447 filas |
| ¿Versionar? | **No.** Contiene NIT y nombres reales, y `data/processed/*` está en `.gitignore`. Persona 2 debe entregarlo por un canal privado o el equipo lo regenera, lo que gasta créditos de Croma y requiere autorización |
| Pruebas afectadas | `test_proveedor_niveles_y_contrato` (×3), `test_fecha_corte_sin_fuga` y `test_niveles_validos`. Son pruebas de **datos**: el fixture las **omite** con el motivo explícito cuando falta el archivo. No se borró ninguna prueba ni se creó un archivo ficticio |

## 9. Limitaciones

- DIAN y RUES son **simulados**: no existe integración oficial. La serie `SIM-` solo se reconoce con `DIAN_SIM_SECRET` (del lado del servidor) y con `DEMO_MODE=true`.
- Con la regla nueva de historial insuficiente → REVISION, la mayoría de los proveedores reales irá a revisión humana. En el corte actual, 10.572 de 12.447 tienen menos de 3 contratos (`docs/impacto.md`). Es un riesgo de **carga operativa** y de **equidad** para proveedores nuevos o pequeños.
- Los NIT `DEMO-P-n` reciben el resultado anonimizado de un proveedor real (ver la sección 6).
- Los indicadores de equidad son descriptivos. Con menos de 30 solicitudes por grupo se marcan como muestra pequeña y no demuestran discriminación.
- Los municipios `D0001`–`D0008` son sintéticos y no son datos del DANE.
- `escudo_dev` conserva siete emergencias `DEMO-D9-*`, cuatro de ellas incompletas por los ajustes del script. Hay copia de seguridad: `%LOCALAPPDATA%\escudo-pgtest\respaldos\escudo_dev_20261213_080629.dump`.

## Adenda (rama `backend/adenda`, local)

- **Pruebas:** Vitest 154/154, pytest 105 aprobadas y 8 omitidas, demo HTTP local 24/24.
- **Migración 007:** solo en las bases locales.
- **Sin publicar:** sin push, sin Neon y sin despliegue.

Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).
