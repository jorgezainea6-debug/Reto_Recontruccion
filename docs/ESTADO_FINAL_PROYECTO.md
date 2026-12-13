# ESCUDO RECONSTRUCCIÓN · Estado final del proyecto

> Documento de entrada para todo el equipo. Resume qué se construyó, cómo funciona, qué está probado y qué falta, y enlaza a los documentos de detalle en lugar de repetirlos.
>
> Estado al **13/12/2026**, rama `integracion/escudo-final`. Incluye la unión de `parte_analitica` (Persona 2, `b4ddd99`) y el PR #1 de Persona 3. Cambios de esa unión y de las respuestas a Persona 2: [§18](#18-unión-con-persona-2-y-respuestas-p2-0213122026).

## 1. El reto y nuestra respuesta

**Reto.** Los recursos para emergencias y reconstrucción en Colombia llegan de muchas fuentes: entidades públicas, privados, ONG y cooperación. Se asignan bajo presión y con poca trazabilidad, y eso abre la puerta a sobrecostos, proveedores de riesgo, duplicidades y pagos sin entrega.

**Nuestra solución.** ESCUDO es una plataforma de **control preventivo**: no se limita a mostrar lo que ocurrió con el dinero, sino que **evita que una irregularidad avance**.

1. Cada peso queda respaldado por un aporte habilitado y respeta los topes por rubro, la reserva de contingencia y el cupo del proveedor.
2. Cada compra se evalúa **antes** de reservar dinero:
   - reglas obligatorias que bloquean;
   - modelos de Machine Learning que solo envían a revisión humana;
   - control territorial.
3. Ninguna factura se paga sin soporte, sin validación por una segunda persona y sin un recibido que respalde lo pagado.
4. Todo queda en una auditoría inalterable (los triggers impiden modificarla o borrarla) y se publica como eventos para la analítica.

## 2. Arquitectura

```
Navegador ──► Next.js 16 en Vercel (App Router, runtime Node)
               │ app/*            12 pantallas (Persona 3 + Persona 1)
               │ app/api/*        35 rutas → src/server (Persona 1): motor, documentos, pagos, auditoría
               │      │
               │      ├──► PostgreSQL (Neon development) · esquema escudo · ÚNICA fuente de verdad financiera
               │      │        └─ outbox ──► npm run sync:events ──► ClickHouse raw_eventos_outbox (pendiente)
               │      └──► HTTP (ML_API_URL, antes del bloqueo) ──► /api/py/evaluar/* (solo señales)
               └─ /api/py/* ──► FastAPI api/index.py, función Python 3.12 (Persona 2): modelos v0.2.0
                                    └─ lee data/referencia/* y config/* (sin pandas ni numpy en ejecución)
Offline (Persona 2): Croma, SECOP, TVEC, DANE e IPC → data/raw → data/processed → entrenamiento → data/referencia y ClickHouse
```

Python **nunca** asigna, cambia el presupuesto ni paga: solo devuelve señales. Las decisiones financieras se toman solo en `src/server`, dentro de transacciones de PostgreSQL.

## 3. Tecnologías

| Tecnología | Función |
|---|---|
| Next.js 16.5.1, React y TypeScript | Interfaz y API del backend (`app/api`) en un mismo despliegue |
| Tailwind CSS y Plotly.js | Estilos y gráficas (Persona 3) |
| PostgreSQL 17 / Neon | Datos transaccionales, vistas de saldo, triggers de integridad y auditoría |
| `pg`, `zod 4` y `decimal.js` | Acceso a la base, validación estricta de entradas y respuestas, y aritmética decimal exacta (nunca `Number` para dinero) |
| Vitest y `tsx` | Pruebas contra PostgreSQL local aislado y scripts |
| FastAPI y Python 3.12 | Servicio de modelos (Persona 2) |
| pandas, scikit-learn y SciPy | Solo **offline**: limpieza, entrenamiento y validación (Persona 2) |
| ClickHouse | Analítica histórica y eventos (Persona 2). Hoy **no está configurado** |
| Vercel | Despliegue de Next.js y de la función Python. Hoy **no hay despliegue** |

## 4. Modelo de datos

Hay seis migraciones en `database/migrations/`, aplicadas en **Neon development** y en las bases locales. Nunca se editan: un cambio nuevo va en la 007.

| Migración | Contenido |
|---|---|
| 001 `initial` | 21 tablas del esquema `escudo`, vistas de saldo, triggers de integridad, y auditoría protegida contra UPDATE, DELETE y TRUNCATE |
| 002 `budget_engine` | `operaciones` (idempotencia), `intentos_bloqueados`, `asignacion_aportes`, retiros y `v_financiacion` |
| 003 `demo_auditor` | Usuario demo con rol AUDITOR |
| 004 `document_control` | `documentos` (soportes binarios), columnas documentales, unicidades y control dual |
| 005 `review_engine` | Revisiones ligadas a la solicitud y a la huella de datos evaluada |
| 006 `outbox_consumer` | Arriendos del consumidor del outbox y reactivación de aportes |

En total son 25 tablas y 6 vistas de saldo: `v_presupuesto_emergencia`, `v_presupuesto_rubros`, `v_saldo_actores`, `v_cupo_proveedores`, `v_ejecucion_asignaciones` y `v_financiacion`. El diccionario completo está en [MODELO_DATOS.md](MODELO_DATOS.md).

## 5. Fuentes de información: reales y sintéticas

| Información | Naturaleza | Dónde |
|---|---|---|
| Contratos SECOP II de emergencia y de Cali, sanciones SECOP, ítems y órdenes TVEC | **Real**. Descarga offline de Persona 2 (Croma y datos.gov.co) | [fuentes_datos.md](fuentes_datos.md) |
| IPC (BanRep), censo DANE e IPM municipal | **Real** (offline) | `data/referencia/ipc_banrep.csv`, `municipios_dane.csv` |
| Referencias de precio y evaluación de proveedores | **Derivadas de datos reales**, con los NIT seudonimizados (SHA-256) | `data/referencia/*.csv` y `*.json` |
| RUES en la analítica de Persona 2 | **Real, solo una muestra** (40 consultas) | [fuentes_datos.md](fuentes_datos.md) |
| Emergencia `ESCUDO-DEMO-001`, actores, usuarios, aportes, proveedores `DEMO-P-n`, municipios `D0001`–`D0008` y necesidades | **Sintéticos** (seed de Persona 1, UUID reproducibles) | `database/demo.ts` |
| Validación RUES en el backend | **Simulada** | `src/server/integrations/rues.ts` |
| DIAN: catálogo `FE-*` y serie firmada `SIM-*` | **Simulada**. No existe integración con la DIAN | `src/server/integrations/dian.ts` |
| Pagos | **Simulados**. No hay pasarela ni banco | `src/server/services/pagos.ts` |
| Resultado del Modelo 2 para un `DEMO-P-n` | **Anonimizado**: el caso de un proveedor real con el mismo nivel; no es historial propio | [INTEGRACION_FINAL.md §6](INTEGRACION_FINAL.md) |

## 6. Funcionalidad por fase

| Fase | Qué aporta | Detalle |
|---|---|---|
| **A** | Modelo relacional, seed demo, scripts seguros `db:*` que solo aceptan Neon development o una base local, y `/api/health` | [GUIA_EQUIPO_FASES_A_B.md](GUIA_EQUIPO_FASES_A_B.md) |
| **B** | Motor presupuestal transaccional: aportes y su ciclo de vida, topes dinámicos, reserva de contingencia, reasignación con versión, restricciones de financiación, evaluación preventiva, reservas con bloqueo, cancelaciones, idempotencia, sesión y 4 roles | [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) |
| **C** | Control documental (facturas, recibidos, soportes y control dual), pagos simulados, conciliación, motor de decisión con modelos, revisión humana, proveedores con RUES simulado, necesidades y cobertura, tablero, outbox con consumidor y reactivación de aportes | [CONTROL_DOCUMENTAL.md](CONTROL_DOCUMENTAL.md), [INTEGRACION_ML.md](INTEGRACION_ML.md) |
| **D** | Integración de las tres ramas, modelos REAL por HTTP, todas las pantallas conectadas, sesión, catálogos, equidad, demostración reproducible con facturas firmadas y preparación para Vercel | [INTEGRACION_FINAL.md](INTEGRACION_FINAL.md) |

## 7. Motor presupuestal y motor de decisiones

**Fuente de verdad.** Todos los saldos se calculan en las vistas de PostgreSQL. La interfaz nunca envía montos totales, roles ni usuarios; el servidor los deriva.

**Reglas presupuestales.** El detalle está en [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md).
- El tope de cada rubro es su porcentaje sobre el presupuesto habilitado.
- La reserva de contingencia (5 %) no se asigna directamente.
- Una compra no puede superar ninguno de estos límites:
  - el disponible del rubro;
  - el disponible operativo global;
  - el saldo financiable del actor;
  - el cupo del proveedor.
- Las reservas usan bloqueos y transacciones; dos compras simultáneas nunca superan el saldo, y eso está probado con concurrencia real.
- Cada escritura exige `clave_idempotencia` y `justificacion`. Repetir la misma clave devuelve la misma respuesta; usarla con otros datos da 409.

**Decisión integrada** (orden fijo):

| Situación | Resultado |
|---|---|
| Restricción obligatoria incumplida: presupuesto, rubro, actor, cupo, validación del proveedor o relación inválida | **BLOQUEADA**. No se descuenta dinero y queda en `intentos_bloqueados` |
| Sobrecosto (`RIESGO_ALTO`, `CRITICO`) | REVISION |
| Proveedor atípico (`ALTO`) | REVISION |
| Evidencia de precio insuficiente | REVISION: falta de evidencia ≠ NORMAL |
| Historial del proveedor insuficiente | REVISION, **salvo** (P2-04, política `motor-integrado-v2`) que el proveedor se haya validado con cupo reducido por esa causa y la compra cumpla todas las reglas presupuestales: entonces AVISO (`HISTORIAL_INSUFICIENTE_EN_CUPO`) |
| Modelo no disponible: error, tiempo agotado, respuesta inválida o sin configuración | REVISION (`NO_EVALUADO`). Nunca NORMAL |
| Posible duplicidad territorial (sobrecobertura de una necesidad) | REVISION |
| `ATENCION` (precio) o `MEDIO` (proveedor) | AVISO visible, sin retener (política de Persona 2) |
| Todo conforme | ELEGIBLE → ASIGNADA. En demo requiere `autorizar_demo` |

Para la revisión humana: un REVISOR o COORDINADOR aprueba o rechaza. Nadie revisa su propia solicitud. La aprobación solo vale para la **huella** exacta de los datos evaluados.

## 8. Proveedores, asignaciones, facturas, recibidos y pagos

- **Proveedores.** Inscripción por emergencia, con política de inscripción tardía (cupo del 50 %). La validación usa RUES simulado y la señal del Modelo 2, y fija el cupo autorizado.
- **Asignaciones.** Primero `evaluar` (sin reservar) y después `asignaciones` (reserva). Se pueden cancelar total o parcialmente y el dinero liberado vuelve al rubro.
- **Facturas.** Llevan soporte PDF, PNG, JPEG o XML de hasta 2 MB, guardado en PostgreSQL con huella SHA-256, y CUFE.
  - Se rechazan los duplicados por CUFE, por huella del archivo y por NIT + número.
  - Se valida la DIAN simulada.
  - Se controla que no se exceda la cantidad ni el monto asignado.
  - La validación la hace una persona distinta de quien la registró.
- **Recibidos.** Llevan una constancia única, se permiten parciales y necesitan validación dual.
- **Pagos simulados.** Solo hasta el valor de lo **recibido validado**, menos lo ya pagado. Un exceso devuelve `PAGO_BLOQUEADO`.
- **Conciliación.** Por asignación, cuadra lo asignado, facturado, recibido y pagado.

## 9. Seguridad, permisos, auditoría y trazabilidad

- **Sesión.** Cookie `escudo_demo` HttpOnly, `SameSite=Strict`, firmada con HMAC (`SESSION_SECRET`), válida 1 hora, `Secure` en https.
  - La identidad sale **solo** de la sesión.
  - Se rechazan las peticiones de otro origen.
- **Roles.** La autorización siempre se aplica en el servidor; ocultar botones es solo comodidad.

  | Rol | Puede |
  |---|---|
  | COORDINADOR | Gestionar todo |
  | ACTOR | Usar solo su propia financiación |
  | REVISOR | Revisar alertas y validar |
  | AUDITOR | Leer todo; nunca escribe |

- **Lecturas.** Las consultas GET corren en transacciones `READ ONLY`.
- **Auditoría.** Protegida contra UPDATE, DELETE y TRUNCATE por triggers. No es una cadena de hashes. Cada operación deja usuario, acción, entidad, valores anterior y nuevo, justificación y `correlation_id`. El evento del outbox añade el resultado y las versiones de la política y del modelo.
- **Outbox.** Cada evento auditado se publica en `escudo.outbox`, con entrega *at-least-once* y deduplicación por `event_id`. **No** hay *exactly-once*.
- **Secretos.** Ninguna variable lleva `NEXT_PUBLIC_`, y los secretos nunca se imprimen. El bypass de Vercel solo viaja a hosts del propio proyecto.

## 10. Integraciones

| Integración | Estado |
|---|---|
| Frontend ↔ API | Todas las pantallas de gestión consumen `/api` con sesión real ([ENTREGABLES_PERSONA_3.md](ENTREGABLES_PERSONA_3.md)) |
| Next.js ↔ modelos | HTTP en `ML_API_URL` antes del bloqueo, con validación zod y timeout. **REAL en local** ([ENTREGABLES_PERSONA_2.md](ENTREGABLES_PERSONA_2.md)) |
| PostgreSQL ↔ ClickHouse | `sync:events` hacia `raw_eventos_outbox`. **Sin credenciales** ([CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md)) |
| Endpoints | 35 rutas con parámetros y respuestas reales en [API.md](API.md) |

## 11. Pruebas y resultados reales

| Prueba | Último resultado | Dónde |
|---|---|---|
| Vitest (PostgreSQL local `escudo_test`, rollback por caso y concurrencia real) | **142/142** en dos ejecuciones seguidas (134 nuestras + 5 del cupo progresivo de Persona 2 + 3 nuevas: P2-04, P2-08 y extracción asistida) | `tests/*.test.ts` |
| pytest (Persona 2, contra `127.0.0.1:5433`) | **105 aprobadas y 8 omitidas**, todas con motivo: 5 esperan el parquet offline y 3 un ClickHouse local. Persona 2 reporta 112/112 en su equipo, que tiene ambos | `tests/*.py` |
| `typecheck` / `lint` / `build` | Sin errores / 0 errores y 0 advertencias (PR #1 retiró los archivos obsoletos) / correcto, también simulando la subida a Vercel sin los archivos de `.vercelignore` | — |
| Modelos con Python 3.12 y solo `requirements.txt` | Normal, sobrecosto, evidencia insuficiente, proveedores BAJO, ALTO e historial insuficiente, y entrada inválida (422): correctos | [DESPLIEGUE_VERCEL.md](DESPLIEGUE_VERCEL.md) |
| Demostración integral por HTTP con modelos REAL (local, `escudo_dev`) | **24/24** en dos ejecuciones seguidas antes de la unión y **24/24** otra vez después de ella | [GUIA_DEMO.md](GUIA_DEMO.md) |
| Neon development | 6 migraciones e integridad verificada (1.000 / 720 / 600 / 120 / 280 M) en solo lectura | [HISTORIAL_BACKEND.md](HISTORIAL_BACKEND.md) |
| Vercel | **Sin desplegar y sin verificar** | — |
| ClickHouse | **Sin conexión y sin verificar** | — |

## 12. Errores encontrados y soluciones

| Problema | Solución |
|---|---|
| Las fechas DATE salían corridas por la zona horaria | Se devuelven como `AAAA-MM-DD` (`src/server/db/postgres.ts`) |
| La rama `frontend` tenía historia no relacionada y el proyecto en una subcarpeta | Se aplicó como parche de 3 vías en la raíz y se registró la autoría en el commit `8b21b1c`. No se unieron historias a ciegas |
| La rama de Persona 3 traía 3 errores de compilación | Se corrigieron sin cambiar el comportamiento: una llave, una condición nula y `.length` sobre un objeto |
| Conflictos al unir las ramas (`.env.example`, `cargar_dane.py`, asignaciones, requisitos) | Se unieron los dos lados o se renombraron. Detalle en [INTEGRACION_FINAL.md](INTEGRACION_FINAL.md) |
| El catálogo DIAN fijo solo tiene dos facturas de 15 M, así que la demo no era repetible | Serie `SIM-` con CUFE firmado por HMAC (`DIAN_SIM_SECRET`). No se relajó la unicidad |
| El historial insuficiente quedaba solo como aviso | Pasó a REVISION; luego, con el cupo progresivo de Persona 2, AVISO solo dentro del cupo reducido (P2-04) |
| Vercel no podía compilar: `database/seed.ts` y `verify.ts` importan `scripts/`, que `.vercelignore` excluye | Esos dos archivos tampoco se suben (`6adaf98`). Build reproducido sin los archivos ignorados |
| El secreto de bypass de Vercel podía viajar a cualquier `ML_API_URL` | Se envía solo a hosts del propio proyecto (`ownVercelHost`) |
| Vercel no admite Python 3.11 | Se fijó `.python-version` = 3.12 y se verificó |
| pytest podía conectarse al PostgreSQL original (5432), porque `escudo/config.py` usa `localhost:5432` por defecto | Antes de cada ejecución se verifica el destino (127.0.0.1:5433). Una primera ejecución alcanzó a intentar un `SELECT 1` y se detuvo |
| Las 5 pruebas Python fallaban sin el parquet de datos reales | Se omiten con el motivo explícito. No se borraron ni se crearon datos ficticios |
| La equidad no contaba los bloqueos del seed y usaba una columna inexistente (`fecha`) | Cuenta la decisión inicial BLOQUEADA y usa `created_at` |
| La interfaz tenía `setState` dentro de efectos (lint) | Estado derivado e inicialización diferida |
| El script de demo esperaba 15 M asignados en lugar de 19,75 M | Se corrigió la expectativa: los 4,75 M aprobados en revisión también se asignan |
| La migración en Neon fue bloqueada por la política de permisos | No se evadió. Se aplicó solo con autorización expresa |

## 13. Decisiones técnicas

- **Next.js como única API financiera.** El motor Python antiguo (`escudo/presupuesto/motor.py`, `/api/py/asignaciones/simular`) queda como simulador heredado y no decide nada.
- **Modelos por HTTP antes del bloqueo** (opción B). Las transacciones no esperan a la red, y un fallo nunca aprueba.
- **REVISION, no AVISO, cuando falta evidencia o el servicio no responde.** Es la opción conservadora.
- **Soportes en PostgreSQL (`bytea`).** Sin dependencias de sistema de archivos ni de Blob en Vercel.
- **Sin migraciones en el build.** Se aplican a mano, con verificación previa y posterior.
- **Pruebas de escritura solo en local** (`escudo_test` y `escudo_dev`). Neon development se usa solo para lecturas o con autorización.
- **Tabla de ingesta `raw_eventos_outbox`.** Sigue la convención `raw_` de Persona 2, es configurable y tiene un único consumidor.

## 14. Limitaciones actuales

- No hay despliegue en Vercel, y la reescritura `/api/py` en producción no está verificada.
- ClickHouse no está configurado, así que no hay eventos en analítica.
- DIAN, RUES y pagos son simulados. La identidad es demo: no hay proveedor de identidad real ni roles SQL de mínimo privilegio.
- 10.572 de 12.447 proveedores reales no tienen historial suficiente. Con P2-04 se validan con cupo reducido y compran con aviso dentro de ese cupo; fuera de él, revisión o bloqueo. La carga de revisión depende de cuántos superen su cupo.
- Equidad y cobertura se calculan sobre datos sintéticos. Las diferencias entre grupos **no** demuestran discriminación.
- Falta el ajuste documental para cancelar asignaciones que ya tienen facturas o pagos, y el tope por demanda pendiente de cada necesidad.

## 15. Ejecutar, probar y desplegar

```powershell
# Dependencias
npm install
py -3.12 -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt

# Base local aislada (PostgreSQL 17 en el puerto 5433; nunca el 5432 original)
#   TEST_DATABASE_URL en .env.test.local → escudo_test; escudo_dev para la demo

# Pruebas (en Windows, desde la ruta con C mayúscula)
Set-Location C:\Users\<usuario>\Reto_Recontruccion
$env:TEST_DATABASE_URL = ((Get-Content .env.test.local) -replace '^TEST_DATABASE_URL=',''); $env:DEMO_MODE='true'
npm run test; npm run typecheck; npm run lint; npm run build

# Modelos y aplicación local
$env:POSTGRES_HOST='127.0.0.1'; $env:POSTGRES_PORT='5433'   # nunca el 5432
python -m uvicorn api.index:app --port 8001
$env:ML_API_URL='http://127.0.0.1:8001/api/py'; npx next dev -p 3100
```

- Demostración completa: [GUIA_DEMO.md](GUIA_DEMO.md).
- Despliegue: [DESPLIEGUE_VERCEL.md](DESPLIEGUE_VERCEL.md).
- Migraciones: `npm run db:check`, `db:migrate` y `db:verify`, solo con autorización.

## 16. GitHub y ramas (13/12/2026)

Repositorio: `jorgezainea6-debug/Reto_Recontruccion`.

| Rama | Commit | Estado |
|---|---|---|
| `integracion/escudo-final` | `81cb984` | Publicada. Plataforma integrada de las fases A–D, más este cierre |
| `Backper1` | `9cbbc6e` | Publicada. Rama oficial de Persona 1, hasta la Fase C más los documentos de Neon. Es ancestro de la integración |
| `main` | `67c6276` | **Sin cambios.** El merge va por PR y requiere autorización |
| `parte_analitica` | `673cd38` | Persona 2. Integrada como padre del merge `8b21b1c` |
| `frontend` / `integracion/backend-frontend` | `5a41ee8` / `4dd872c` | Persona 3. Integradas como parche, intactas |
| `feature/backend-control` | `cb722eb` | Histórica (fases A y B). Se conserva |

## 17. Mapa de documentos

| Necesito… | Documento |
|---|---|
| Entender el proyecto (este documento) | `ESTADO_FINAL_PROYECTO.md` |
| El balance de Persona 1 | [CIERRE_PERSONA_1.md](CIERRE_PERSONA_1.md) |
| Las tareas de Persona 2 o Persona 3 | [ENTREGABLES_PERSONA_2.md](ENTREGABLES_PERSONA_2.md), [ENTREGABLES_PERSONA_3.md](ENTREGABLES_PERSONA_3.md) |
| El plan de cierre y los mensajes al equipo | [PLAN_ENTREGA_FINAL.md](PLAN_ENTREGA_FINAL.md) |
| Las tablas y columnas | [MODELO_DATOS.md](MODELO_DATOS.md) |
| Las fórmulas del motor | [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) |
| Facturas, recibidos y pagos | [CONTROL_DOCUMENTAL.md](CONTROL_DOCUMENTAL.md) |
| Los endpoints | [API.md](API.md) |
| Modelos e integración | [INTEGRACION_ML.md](INTEGRACION_ML.md), [integracion.md](integracion.md), [metodologia_modelos.md](metodologia_modelos.md) |
| Eventos, ClickHouse y entorno | [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md) |
| La procedencia de la integración | [INTEGRACION_FINAL.md](INTEGRACION_FINAL.md) |
| La demo / el despliegue | [GUIA_DEMO.md](GUIA_DEMO.md) / [DESPLIEGUE_VERCEL.md](DESPLIEGUE_VERCEL.md) |
| La cronología del backend | [HISTORIAL_BACKEND.md](HISTORIAL_BACKEND.md) |

## 18. Unión con Persona 2 y respuestas P2 (13/12/2026)

- **Unión.** `parte_analitica` (`b4ddd99`) se unió en `integracion/escudo-final` sin conflictos. Trae el PR #1 de Persona 3 (P3-04, archivos obsoletos retirados), el cupo progresivo, la redistribución exacta al 100 % (`SUMA_DISTINTA_100`), el extractor de facturas, el lector de eventos (`processed_eventos_outbox`) y documentos de impacto y protección de datos. La configuración de Vercel no cambió.
- **Cupo progresivo (Persona 2).** Un proveedor con inscripción tardía o sin historial se valida con cupo reducido (50 % por defecto) y cada entrega validada lo sube hasta el cupo objetivo, con evento `CUPO_INCREMENTADO` auditado.
- **P2-04 (Persona 1).** Política `motor-integrado-v2`: el historial insuficiente es AVISO solo si el proveedor se validó con cupo reducido por esa causa y la compra cumple las reglas presupuestales, incluido su cupo. La evidencia de precio insuficiente, el modelo no disponible y los demás casos siguen en REVISION.
- **P2-08 (Persona 1).** `sync:events` reemplaza cada identificador de usuario del evento (`usuario_*`, `*_por`) por una huella HMAC-SHA256 con la sal `EVENTOS_SAL_USUARIOS`. Sin esa sal no envía nada a ClickHouse. El lector de Persona 2 conserva esa huella.
- **Extracción asistida de facturas (Persona 1, sobre el extractor de Persona 2).** En `/facturas`, el botón «Extraer datos del soporte» llama a `/api/py/facturas/extraer`, llena el formulario y marca los campos de baja confianza. Al registrar, el **servidor** vuelve a extraer el mismo archivo (huella verificada), compara y guarda en la auditoría y el outbox la extracción y las correcciones (`CORREGIDO` o `DIGITADO`). Es evidencia, nunca bloquea. Sin OCR para imágenes.
- **Pendiente de Persona 2:** credenciales de ClickHouse y el SQL del rol de solo lectura en Neon (requiere autorización antes de aplicarlo).
