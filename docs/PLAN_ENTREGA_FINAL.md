# Plan de entrega final · ESCUDO RECONSTRUCCIÓN

> Estado al 13/12/2026. Rama de integración: `integracion/escudo-final`. `main` **no** ha cambiado. No hay despliegue en Vercel. Detalle por persona:
>
> - Persona 1: [CIERRE_PERSONA_1.md](CIERRE_PERSONA_1.md)
> - Persona 2: [ENTREGABLES_PERSONA_2.md](ENTREGABLES_PERSONA_2.md)
> - Persona 3: [ENTREGABLES_PERSONA_3.md](ENTREGABLES_PERSONA_3.md)

**Prioridades**

- **P0:** indispensable para que funcione y para la presentación.
- **P1:** importante.
- **P2:** opcional o trabajo futuro.

**Equipo:** P1 = Persona 1 (backend), P2 = Persona 2 (modelos, datos y ClickHouse), P3 = Persona 3 (frontend).

## A. Antes del Preview en Vercel

| # | Actividad | Responsable | Apoyo | Dependencias | Estado | Prioridad | Entregable | Criterio de aceptación |
|---|---|---|---|---|---|---|---|---|
| A1 | Integración de las tres ramas con pruebas | P1 | P2, P3 | — | Completada | P0 | `integracion/escudo-final` | Vitest 142/142, pytest 105 pasadas y 8 omitidas, build OK, demo 24/24 tras la unión con Persona 2 (todo en local) |
| A2 | Documentación de cierre | P1 | — | A1 | Completada | P0 | `docs/*` | Sin contradicciones ni secretos |
| A3 | Decidir cómo se conecta Vercel: Git (app instalada por la cuenta dueña) o CLI | P3 | P1 | — | Pendiente | P0 | Decisión escrita | Acordada por P1 y P3 |
| A4 | Iniciar sesión en Vercel y autorizar la creación del proyecto Preview | Usuario (P1) | — | A3 | Pendiente de autorización | P0 | Proyecto creado con el framework **Next.js** | Proyecto creado sin dominio de producción |
| A5 | Variables del Preview: `DATABASE_URL` y `DATABASE_URL_UNPOOLED` de Neon development, `SESSION_SECRET`, `DEMO_CREDENTIALS`, `ML_API_URL=mismo-despliegue` | P1 | — | A4 | Pendiente | P0 | Variables cargadas solo en Preview | Ninguna variable privada con prefijo `NEXT_PUBLIC`. Sin `DIAN_SIM_SECRET` salvo que se autorice |
| A6 | Revisión de la experiencia de uso de las pantallas | P3 | P1 | — | Pendiente | P0 | Lista de ajustes o PR | Recorrido con los 4 roles sin errores |

## B. Verificación del Preview (después de A)

| # | Actividad | Responsable | Apoyo | Dependencias | Estado | Prioridad | Entregable | Criterio de aceptación |
|---|---|---|---|---|---|---|---|---|
| B1 | Desplegar el Preview | P1 | P3 | A3–A5 | Pendiente | P0 | URL del Preview | Build OK en Vercel, sin migraciones durante el build |
| B2 | Prueba solo de lectura: páginas, sesión y roles | P1 | P3 | B1 | Pendiente | P0 | Lista de chequeo | 12 páginas en 200. Una ruta prohibida para el rol devuelve 403 |
| B3 | Modelos en Vercel: `/api/py/salud`, precio y proveedor | P2 | P1 | B1 | Pendiente | P0 | Evidencia de las respuestas | 200, sin errores de importación; el arranque en frío cabe en `ML_TIMEOUT_MS` |
| B4 | Acceso del jurado | P3 | P1 | B1 | Pendiente | P0 | Shareable Link | Funciona sin desactivar Deployment Protection |
| B5 | Demo con escritura en Neon development, con una emergencia independiente | P1 | — | B2 y **autorización explícita** | Completada: 24/24 en Neon development y 41 eventos en ClickHouse | P1 | Informe | No se modifica la emergencia inicial del equipo |
| B6 | PR de `integracion/escudo-final` hacia `main` | P1 | P2, P3 | B2–B4 y autorización | Pendiente | P0 | PR revisado | Aprobado por el equipo; **sin merge** hasta que haya autorización |

## C. En paralelo

| # | Actividad | Responsable | Apoyo | Dependencias | Estado | Prioridad | Entregable | Criterio de aceptación |
|---|---|---|---|---|---|---|---|---|
| C1 | Credenciales de ClickHouse por un canal privado | P2 | P1 | — | Completada (ping y permisos verificados) | P1 (P0 si la demo lo muestra) | Credenciales | `npm run sync:events` termina con código 0 y los eventos quedan en `PROCESADO` |
| C2 | Confirmar la tabla `raw_eventos_outbox` | P2 | P1 | — | Completada | P1 | Confirmación o PR | Las columnas aceptadas coinciden con el DDL |
| C3 | Política de historial insuficiente (P2-04: AVISO dentro del cupo progresivo) | P2 | P1 | — | Completada | P1 | Decisión | Si cambia, nueva versión de política con pruebas |
| C4 | Revisar el mapeo de niveles de riesgo | P2 | P1 | — | Completada | P1 | Confirmación | Todos los niveles quedan mapeados |
| C5 | Parquet de proveedores (entrega privada o regeneración) | P2 | — | — | Pendiente | P1 | Archivo local, no versionado | pytest con 88 pasadas y 0 omitidas |
| C6 | Archivos obsoletos y 4 warnings de lint | P3 | — | — | Completada (PR #1) | P1 | PR | Lint con 0 warnings |
| C7 | Visualizaciones de equidad y territorial con sus advertencias | P3 | P1 | — | Completada (PR #2) | P1 | PR | Las muestras pequeñas quedan marcadas |
| C8 | Video y guion de la demo | Todos | — | B1 | Pendiente | P0 | Video | Se basa en [GUIA_DEMO.md](GUIA_DEMO.md) |

| C9 | Rol de solo lectura en Neon para el lector de Persona 2 | P2 | P1 | SQL de Persona 2 y autorización | Completada (`escudo_analitica` creado y probado) | P1 | SQL revisado y aplicado | Solo `SELECT` en el esquema `escudo`, solo en development |
| C10 | Sal `EVENTOS_SAL_USUARIOS` para `sync:events` | P1 | P2 | C1 | Completada (solo en `.env.local`) | P1 | Variable por canal privado | 32+ caracteres; nunca en el repo ni en Vercel |

## D. Trabajo futuro

| # | Actividad | Responsable | Apoyo | Dependencias | Estado | Prioridad | Entregable | Criterio de aceptación |
|---|---|---|---|---|---|---|---|---|
| D1 | Identidad real (OIDC) y roles SQL de mínimo privilegio | P1 | — | — | Pendiente | P2 | Diseño | — |
| D2 | Integraciones reales con la DIAN, RUES y los bancos | P1 | P2 | Convenios | Pendiente | P2 | — | — |
| D3 | Eventos faltantes del acuerdo y `usuario_id` anonimizado con hash | P1 | P2 | C2 | Parcial: `usuario_id` con huella HMAC hecho; eventos faltantes abiertos | P2 | PR | Pruebas por evento |
| D4 | Homologar los municipios sintéticos con DIVIPOLA | P3 | P1 | — | Pendiente | P2 | Tabla de equivalencias | Migración 007 |
| D5 | Ajuste documental al cancelar asignaciones con facturas, y tope por demanda pendiente | P1 | — | — | Parcial | P2 | PR | Pruebas |
| D6 | Encadenar la auditoría con hash | P1 | — | — | Pendiente | P2 | Migración 007 | Se detecta cualquier alteración |
| D7 | Dominio de producción | Equipo | — | B6 | Pendiente | P2 | — | Solo con autorización |

## Mensajes para el equipo (WhatsApp)

**Para Persona 2:**

> Hola. Ya quedó integrado todo en la rama `integracion/escudo-final`: tus modelos funcionan desde el motor de Next, con las pruebas en verde y la demo completa en local. El detalle está en `docs/ENTREGABLES_PERSONA_2.md`. Necesito cuatro cosas:
>
> 1. Las credenciales de ClickHouse **por un canal privado**, con permiso para crear tablas e insertar en `escudo`.
> 2. Que confirmes la tabla `raw_eventos_outbox` (el DDL está en `database/clickhouse/`).
> 3. Tu opinión sobre la regla «historial insuficiente → REVISION»: afecta al 85 % de los proveedores.
> 4. Si me puedes pasar el parquet `resultados_proveedores.parquet` por un canal privado, o si lo regeneramos. Sin él se omiten 5 pruebas.
>
> Cuando tengamos el Preview en Vercel te pido que valides `/api/py`. ¡Gracias!

**Para Persona 3:**

> Hola. Ya quedó integrado el frontend con el backend real en `integracion/escudo-final`: todas las pantallas están conectadas y el build pasa. No hay que rehacer nada. Los detalles están en `docs/ENTREGABLES_PERSONA_3.md`. Te pido:
>
> 1. Revisar la experiencia de uso de las pantallas con los 4 roles. Las credenciales te las paso por privado.
> 2. Como el repo está en tu cuenta, decidir si instalamos la app de Vercel en GitHub o si despliego por CLI.
> 3. Retirar los archivos obsoletos de `lib/services` (ahí están los 4 warnings de lint).
> 4. Cuando esté el Preview, revisar las páginas y configurar un Shareable Link para el jurado.
>
> Todavía no hemos desplegado ni hecho merge a `main`.
