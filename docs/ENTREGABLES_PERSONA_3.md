# Entregables para Persona 3 · Frontend, visualizaciones, territorial y equidad

> Estado al 13/12/2026, sobre la rama `integracion/escudo-final` (ya incluye tu PR #1, vía la unión con `parte_analitica`). Escrito por Persona 1. Todo lo descrito aquí se **probó en local**: las 12 páginas responden 200 y el build termina sin errores. **No hay Preview en Vercel todavía.** Contexto general: [ESTADO_FINAL_PROYECTO.md](ESTADO_FINAL_PROYECTO.md).
>
> No hace falta reconstruir nada: las pantallas ya están conectadas al backend real. Lo que te pedimos es **revisar, pulir y validar**.

## 1. Backend disponible

Hay 35 rutas en `app/api/*`; están documentadas en [API.md](API.md). Las más útiles para tus vistas:

| Ruta | Método | Para qué | Roles |
|---|---|---|---|
| `/api/sesion` | POST, GET, DELETE | Iniciar sesión, ver quién está conectado y cerrar sesión | Todos |
| `/api/emergencias` | GET | Elegir la emergencia activa | Todos |
| `/api/dashboard?emergencia_id=` | GET | Presupuesto, rubros, ejecución documental, solicitudes, alertas, eventos del outbox y cobertura de necesidades | COORDINADOR, REVISOR, AUDITOR |
| `/api/necesidades?emergencia_id=&municipio_id=&estado=` | GET | Necesidades con estado `SIN_COBERTURA`, `PARCIAL`, `CUBIERTA` o `SOBRECOBERTURA` | Ver [API.md](API.md) |
| `/api/equidad?emergencia_id=&agrupar=tamano\|departamento\|municipio` | GET | Indicadores por grupo, con una fila por solicitud única | COORDINADOR, REVISOR, AUDITOR |
| `/api/catalogos` | GET | Productos, rubros y municipios para formularios y filtros | Ver [API.md](API.md) |
| `/api/presupuesto`, `/api/rubros` | GET | Presupuesto y rubros | Ver [API.md](API.md) |
| `/api/alertas`, `/api/auditoria`, `/api/revisiones` | GET | Alertas, auditoría y revisiones | Ver [API.md](API.md) |

**Cómo llamarlas desde el frontend.** Usa [lib/escudo.ts](../lib/escudo.ts):

- `api(ruta, cuerpo?)`, `useConsulta(ruta)` y `useOperacion()`;
- los formateadores `cop()`, `numero()` y `fecha()`;
- `soporte(archivo)` para adjuntar soportes.

**Reglas de uso:**

- **Dinero:** los montos llegan como **strings decimales**. Usa `cop()` para mostrarlos y no hagas aritmética con `Number`. `valor()` existe solo para alimentar gráficas.
- **Sesión:** cookie `httpOnly` y `sameSite=strict` con ruta `/api`. La identidad y el rol **salen siempre de la sesión**; nunca envíes `usuario_id` ni `rol` desde el cliente.
- **Roles:** hay cuatro: `ACTOR`, `COORDINADOR`, `REVISOR` y `AUDITOR`. Las credenciales demo se configuran en `DEMO_CREDENTIALS`, que **no está en el repositorio**: pídelas por un canal privado.
- **Errores:** `ApiError` trae un código y un mensaje en español. Una respuesta 403 significa que el rol no tiene permiso; muéstralo, no lo ocultes.

## 2. Cómo se integró tu trabajo

Tu rama es `frontend` @ `5a41ee8`, pasando por `integracion/backend-frontend` @ `4dd872c`. La autoría consta en el commit `8b21b1c`.

| Tipo | Archivos |
|---|---|
| **Se conservan** | `components/ui.tsx`, `components/Grafico.tsx` (Plotly; `SERIES` y `ESTADOS`), `app/globals.css`, `lib/tipos.ts`, `scripts/cargar_dane_divipola.py`, `data/referencia/municipios_dane.csv` |
| **Adaptados por Persona 1** (conectados al backend real) | `components/Sidebar.tsx`, `app/layout.tsx`, `app/page.tsx` (inicio), `app/territorial/page.tsx`, y las páginas `actores`, `rubros`, `asignaciones`, `facturas`, `proveedores`, `revisiones`, `auditoria` e `ingresar` |
| **Nuevos de Persona 1** | `lib/escudo.ts`, `components/Sesion.tsx`, `components/Operacion.tsx`, `components/Evaluacion.tsx` |
| **De Persona 2** (no tocar) | `app/laboratorio`, `app/demo`, `components/Laboratorio*.tsx`, `Sobrecosto.tsx`, `Proveedor.tsx`, `GraficoPrecio.tsx`, `lib/api.ts` |
| **Obsoletos, ya retirados en tu PR #1** | `lib/services/api-backend.ts` (tiene los 4 warnings de lint), `lib/services/api-ml.ts`, `lib/demo.ts` (solo lo usa `api-ml.ts`) |

**Pantallas conectadas:**

- `/` y `/ingresar`;
- `/asignaciones`, `/facturas` y `/revisiones`;
- `/actores`, `/rubros`, `/proveedores` y `/auditoria`;
- `/territorial`;
- `/laboratorio` y `/demo`, de Persona 2.

## 3. Indicadores y datos

- **Cobertura.** `/api/necesidades` y el bloque de cobertura de `/api/dashboard` comparan la cantidad requerida con la asignada en cada necesidad.
- **Equidad.** `/api/equidad` devuelve, por grupo:
  - el tamaño de la muestra y `muestra_pequena` (n < 30);
  - la decisión inicial y la final;
  - las tasas de bloqueo presupuestal y de revisión estadística;
  - las aprobaciones humanas, las asignaciones y la mediana de minutos de revisión.
  - También reporta el origen de los modelos y cuántas solicitudes son sintéticas.
- **Advertencia obligatoria en pantalla:** las diferencias entre grupos son **descriptivas, no prueban discriminación**. Las muestras son pequeñas y los datos son sintéticos.
- **Datos sintéticos.** Los municipios `D0001`–`D0008`, los proveedores `DEMO-P-*` y las emergencias demo son sintéticos y **no son datos del DANE**. El CSV del DANE sí es real, pero el seed no está homologado con él.

## 4. Actividades pendientes

| ID | Actividad | Archivos | Endpoints | Resultado esperado | Criterio de aceptación | Prioridad |
|---|---|---|---|---|---|---|
| P3-01 | Revisar la experiencia de uso de las pantallas reescritas: textos, orden, estados vacíos y errores | `app/*/page.tsx`, `components/Sesion.tsx`, `Operacion.tsx`, `Evaluacion.tsx` | Todos los de la tabla 1 | Lista de ajustes, o un PR hacia `integracion/escudo-final` | Recorrido completo con los 4 roles sin errores de consola. No se pierde la advertencia de «percentil no es probabilidad de fraude» ni la de equidad | P0 · **hecho**: recorrido con los 4 roles en las 12 páginas, 0 errores; arreglo de roles en `/asignaciones` (PR #3, integrado). Pendientes menores: decimales en `/rubros` y orden de `/proveedores` |
| P3-02 | Habilitar Vercel sobre el repositorio (tu cuenta, `jorgezainea6-debug`, es la dueña) | — | — | Instalar la app de Vercel en GitHub para este repo, **o** confirmar que Persona 1 despliegue por CLI sin conectar Git | Decisión escrita. Nada se despliega sin la autorización de Persona 1 | P0 |
| P3-03 | Acceso del jurado al Preview | Configuración de Vercel | — | Shareable Link o cuenta invitada. **No desactivar Deployment Protection** | El jurado abre el Preview sin credenciales de Vercel | P0 (después del Preview) |
| P3-04 | Retirar los archivos obsoletos y los 4 warnings de lint | `lib/services/api-backend.ts`, `lib/services/api-ml.ts`, `lib/demo.ts` | — | PR que los elimina, o la justificación para conservarlos | `npm run lint` termina con 0 warnings, y `npm run build` y `npm run test` pasan | P1 · **hecho en el PR #1** (incluido en la integración; lint con 0 warnings) |
| P3-05 | Validar en el Preview (sin escrituras) | — | `/api/sesion`, `/api/dashboard`, `/api/equidad`, `/api/necesidades` | Las 12 páginas cargan en el Preview | Capturas o una lista de chequeo con cada página y rol; sin errores 500 | P0 (después del Preview) |
| P3-06 | Mapa o vista territorial con el DANE real | `app/territorial/page.tsx`, `data/referencia/municipios_dane.csv` | `/api/necesidades`, `/api/equidad?agrupar=municipio` | Mostrar los municipios reales cuando haya homologación; mientras tanto, rotular los `D000x` como sintéticos | Ningún municipio sintético aparece como si fuera del DANE | P1 · **hecho** (PR #2, integrado): mapa con referencia DANE CNPV 2018; municipios demo marcados como sintéticos |
| P3-07 | Visualizaciones de equidad | `app/territorial/page.tsx`, `components/Grafico.tsx` | `/api/equidad` | Gráficas por tamaño y por departamento que muestren el tamaño de la muestra | Los grupos con `muestra_pequena` quedan marcados | P1 · **hecho** (PR #2, integrado): gráfica de equidad con advertencia de lectura descriptiva |
| P3-08 | Accesibilidad básica: contraste, foco y etiquetas | `app/globals.css`, `components/ui.tsx` | — | Ajustes de estilo | Revisión con Lighthouse o axe sin errores críticos | P2 |
| P3-09 | Homologar `D0001`–`D0008` con códigos DIVIPOLA | `database/seed.ts` (de Persona 1), CSV del DANE | — | Propuesta de tabla de equivalencias. Persona 1 la implementa en una migración 007 o en el seed | Acordado entre los dos | P2 |

## 5. Antes del despliegue final

Valida, en local o en el Preview:

1. Inicio de sesión con cada rol y cierre de sesión.
2. Inicio: tablero, aviso operativo del outbox y emergencias.
3. Territorial: cobertura y equidad, con sus advertencias visibles.
4. Que `/laboratorio` y `/demo` sigan funcionando.
5. `npm run lint`, `npm run build` y `npm run test`. Para `npm run test` necesitas el PostgreSQL de pruebas en el puerto 5433 (ver [HISTORIAL_BACKEND.md](HISTORIAL_BACKEND.md)).

**Para la verificación en Vercel:**

- no escribas en Neon desde el Preview;
- la demostración con escritura requiere la autorización de Persona 1.
