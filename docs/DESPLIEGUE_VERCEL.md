# Despliegue en Vercel · preparación del Preview

> **Estado al 13/12/2026:** las ramas `Backper1` e `integracion/escudo-final` están publicadas en GitHub.
>
> **Vercel (actualización):**
>
> - Persona 3 conectó el repositorio a Vercel; el proyecto se llama `reto-recontruccion`.
> - Vercel desplegó en producción `main` (`67c6276`, la plantilla base, sin el backend integrado). Por eso `/api/health` responde 404 en la URL de producción.
> - `integracion/escudo-final` no tenía despliegue porque se publicó antes de la conexión; este commit dispara su Preview.
> - El Preview necesita variables **solo de Preview** (sección «Variables de entorno»). Sin ellas compila, pero las rutas con base de datos fallan en ejecución.
> - Producción no se modifica desde esta rama.
>
> La creación del proyecto, las variables, el despliegue, los cron jobs y los servicios de pago requieren autorización explícita: el push ya se hizo con autorización. Las migraciones se aplican a mano y nunca durante el build.

## Qué se despliega

| Pieza | Cómo | Verificado en local |
|---|---|---|
| Next.js 16.5.1 (App Router, runtime Node) | `next build` estándar | Build correcto: 12 páginas y 35 rutas `/api/*` dinámicas. El build no ejecuta migraciones ni se conecta a la base. |
| API de modelos (FastAPI) | Función Python `api/index.py`. En `vercel.json`: `maxDuration` 30 y `excludeFiles` para `.next`, `node_modules`, `public`, `app`, `components` y `lib` | Las rutas `/api/py/evaluar/*` responden con pandas, numpy y sklearn bloqueados. Solo necesitan `requirements.txt`. Leen `data/referencia/*` (5,7 MB) y `config/*`. |
| Rutas `/api/py/*` | Reescritura en `next.config.ts`: en desarrollo van a uvicorn (`API_LOCAL_URL`) y en Vercel a `/api/` (la función Python), según el patrón Next.js + FastAPI | Solo en desarrollo. **La reescritura de producción debe verificarse en el Preview.** |
| Documentos (facturas y soportes) | PostgreSQL `bytea`, sin sistema de archivos ni Blob | Cuerpo máximo de 3 MB por petición, por debajo del límite de unos 4,5 MB de Vercel |
| Sesiones | Cookie HttpOnly firmada con HMAC (`SESSION_SECRET`), `SameSite=Strict`, `Secure` en https y 1 hora de validez | Sí |
| Consumidor del outbox | **No se despliega.** `npm run sync:events` procesa lotes finitos y termina | Solo con dobles de prueba |

**Versión de Python.** Vercel admite Python 3.12 (la predeterminada), 3.13 y 3.14; **no admite 3.11**.

- El repositorio fija **3.12** en `.python-version` (commit `81cb984`).
- En local se verificó con Python 3.12 y solo `requirements.txt`: salud 200, precio, proveedor y 422 ante una entrada inválida.
- Falta confirmar la versión en el registro del build del Preview.

`.vercelignore` excluye `data/raw`, `data/processed`, `notebooks`, `tests`, `scripts`, `sql` y los entornos virtuales. El código de ejecución de Next no importa nada de `scripts/`; `database/demo-ids.ts` sí se sube.

## Neon

- El Preview usa **solo** la rama `development` (`br-tiny-sky-bd3vdvav`), que ya tiene las migraciones 001–006. Hay que mantenerla separada de producción.
- `DATABASE_URL` lleva la cadena **pooled** (`-pooler`) para las peticiones. `DATABASE_URL_UNPOOLED`, la directa, se usa solo para `db:*` y `sync:events` desde una máquina autorizada.
- Ninguna migración nueva en la Fase D. Si alguna vez hiciera falta, se aplicaría a mano con `npm run db:check`, `db:migrate` y `db:verify`, y solo con autorización.
- El Preview **no** debe usarse para la demostración de escritura (`scripts/demo-flujo.ts`): ese script solo admite `escudo_dev` local y además modificaría el escenario compartido.

## ¿Hace falta `VERCEL_AUTOMATION_BYPASS_SECRET`?

El backend (una función de Next) llama a los modelos por HTTP en `ML_API_URL`, una petición que hace el servidor y que no lleva la cookie del usuario.

- **Con Deployment Protection activa para Preview** (Vercel Authentication es la opción por defecto en proyectos nuevos), esa llamada recibiría 401 o 403. El resultado sería `NO_EVALUADO` y la solicitud iría a REVISION: nunca se aprueba por error, pero no habría señales reales. En ese caso **sí hace falta** activar *Protection Bypass for Automation*. Vercel expone ese valor como `VERCEL_AUTOMATION_BYPASS_SECRET`, y debe comprobarse en el panel que aparece en las variables del Preview.
- **Sin protección**, no hace falta. No hay que desactivar la protección para resolverlo.
- El código envía la cabecera `x-vercel-protection-bypass` **solo** si el destino es `https://` y su host es `VERCEL_URL`, `VERCEL_BRANCH_URL` o `VERCEL_PROJECT_PRODUCTION_URL` (`ownVercelHost`). Así el secreto nunca viaja a un `ML_API_URL` externo.
- El secreto no se registra en logs, no tiene prefijo `NEXT_PUBLIC_` y no llega al navegador.

## Variables de entorno (nombres reales del código)

| Variable | Usada por | Preview | Notas |
|---|---|---|---|
| `DATABASE_URL` | Next | **Obligatoria** | Neon development con *pooler* |
| `DATABASE_URL_UNPOOLED` | scripts `db:*` y `sync:events` | Opcional en Vercel | Conexión directa; solo para operaciones manuales |
| `SESSION_SECRET` | Next | **Obligatoria** | Mínimo 32 caracteres; distinta por entorno |
| `DEMO_MODE` | Next | **Obligatoria** (`true`) | Habilita el acceso demo y la serie DIAN firmada |
| `DEMO_CREDENTIALS` | Next | **Obligatoria** | Mapa JSON de UUID → credencial (`scripts/setup-demo.ts`). Nunca se publica |
| `ML_API_URL` | Next | Recomendada | `mismo-despliegue` → `https://$VERCEL_URL/api/py`: la misma versión de código que Next, sin URL fija. Se puede usar una URL absoluta si la API Python se despliega aparte |
| `ML_TIMEOUT_MS` | Next | Opcional (4000) | Puede subirse a 8000 para absorber el arranque en frío de la función Python |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Next | Si hay protección | Ver la sección anterior |
| `DIAN_SIM_SECRET` | Next | Opcional | Mínimo 32 caracteres. Sin ella solo se reconoce el catálogo DIAN fijo |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | `sync:events` | No | ClickHouse **no está configurado**. `CLICKHOUSE_DATABASE` vale `escudo` por defecto |
| `CLICKHOUSE_TABLA_EVENTOS` | `sync:events` | No | `raw_eventos_outbox` por defecto |
| `SYNC_LOTE`, `SYNC_MAX_LOTES` | `sync:events` | No | Lotes finitos |
| `APP_CURRENCY` | Next | Opcional | `COP` |
| `API_LOCAL_URL` | `next dev` | No | Solo en desarrollo |
| `POSTGRES_*`, `CLICKHOUSE_HOST`, `CLICKHOUSE_PORT`, `CLICKHOUSE_SECURE` | Python (rutas antiguas y cargas offline) | No | Los modelos no las usan. Si faltan, `/api/py/salud` informa `postgres: false` |
| `CROMA_API_KEY`, `HF_TOKEN`, `HF_NAMESPACE`, `HF_PRIVADO`, `SOCRATA_APP_TOKEN` | Scripts offline | **No** | No se suben a Vercel |
| `BLOB_READ_WRITE_TOKEN` | — | No | No se usa |

Ninguna variable lleva el prefijo `NEXT_PUBLIC_`: el navegador no recibe secretos.

## Procedimiento 1: publicar la rama (hecho el 13/12/2026)

```bash
git switch integracion/escudo-final
git status                                   # árbol limpio
git log --oneline -5                         # commits del cierre técnico
git push -u origin integracion/escudo-final  # crea la rama remota; sin --force
git push origin Backper1                     # sube 9cbbc6e (documentos de Neon)
```

`main` no se toca. Un merge a `main` se hace después, con PR y revisión.

## Procedimiento 2: Preview en Vercel (requiere autorización)

1. Crear el proyecto. Hay dos formas:
   - **Git:** el repositorio pertenece a la cuenta de Persona 3, que debe instalar la app de Vercel en GitHub.
   - **CLI:** `vercel deploy` sin `--prod`, desde un worktree limpio de la rama.

   En ambos casos, **fijar el Framework Preset en Next.js**: un preset de Python tendría prioridad sobre las funciones de `/api`. La función `api/index.py` se detecta sola.
2. Configurar las variables **solo para Preview**: las obligatorias de la tabla, más `ML_API_URL=mismo-despliegue` y `ML_TIMEOUT_MS=8000`.
   - No poner valores de producción.
   - Si se quiere la serie `SIM-`, añadir `DIAN_SIM_SECRET`.
3. Para el acceso del jurado, usar un *Shareable Link* o invitar una cuenta. **No desactivar Deployment Protection.**
   Si Deployment Protection está activa, activar *Protection Bypass for Automation* y comprobar que `VERCEL_AUTOMATION_BYPASS_SECRET` llega al entorno.
4. Desplegar la rama `integracion/escudo-final`, ya sea con el push o con `vercel deploy` sin `--prod`.
5. Verificar **solo con lecturas**:
   - `GET /api/health`;
   - `GET /api/py/salud` y `GET /api/py/evaluar/proveedor/DEMO-P-1`, para comprobar la función Python y la reescritura;
   - el ingreso en `/ingresar` y las pantallas `/`, `/proveedores` y `/territorial`.
6. `POST /api/asignaciones/evaluar` escribe auditoría en Neon development. Usarlo solo si se autoriza escribir en la base compartida.
7. No ejecutar `sync:events`, migraciones ni la demostración de escritura contra el Preview.

## Riesgos conocidos

- Hay que verificar en el Preview la reescritura `/api/py/:path*` → `/api/` y su convivencia con las rutas `/api/*` de Next.
- Arranque en frío de Python: la primera llamada carga los CSV. Si supera `ML_TIMEOUT_MS`, el resultado es `NO_EVALUADO` → REVISION, nunca `NORMAL`.
- Sin ClickHouse, el outbox crece en `PENDIENTE`. El envío será *at-least-once* con deduplicación por `event_id`. No existe garantía *exactly-once*.
- La llamada de Next a Python sale a la red pública del propio despliegue. En producción convendría una API Python dedicada o una llamada interna.
