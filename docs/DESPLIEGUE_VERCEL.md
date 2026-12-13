# Despliegue en Vercel · preparación (Fase D8)

> Nada de esto se ha ejecutado. El despliegue, las variables en Vercel, los cron jobs y los servicios de pago requieren autorización explícita.

## Qué se despliega

| Pieza | Cómo | Observaciones |
|---|---|---|
| Next.js (App Router, runtime Node) | Build estándar `next build` | 12 páginas estáticas y 35 rutas `/api/*` dinámicas. El build **no** ejecuta migraciones ni se conecta a la base. |
| FastAPI de modelos | Función Python `api/index.py` (`vercel.json`: `maxDuration` 30) | Solo necesita `requirements.txt`, sin pandas ni sklearn. Se verificó que `/evaluar/precio` y `/evaluar/proveedor` responden aunque se bloqueen pandas, numpy y sklearn. Lee `data/referencia/*` (5,7 MB) y `config/*`. |
| Documentos (facturas y soportes) | PostgreSQL `bytea` | Sin sistema de archivos ni Blob. Cuerpo máximo de 3 MB por petición, por debajo del límite de unos 4,5 MB de Vercel. |
| Consumidor del outbox | **No se despliega** | `npm run sync:events` procesa lotes finitos (`SYNC_LOTE` × `SYNC_MAX_LOTES`) y termina. No debe correr como proceso infinito dentro de una función. Un cron de Vercel o un worker externo requieren autorización. |

`.vercelignore` excluye `data/raw`, `data/processed`, `notebooks`, `tests`, `scripts`, `sql` y los entornos virtuales. El código de ejecución de Next no importa nada de `scripts/`. Sí importa `database/demo-ids.ts`, que se sube.

## Migraciones

Se aplican **a mano y solo con autorización**, contra la cadena **directa** (`DATABASE_URL_UNPOOLED`):

```bash
npm run db:check     # objetivo y versión, solo lectura
npm run db:migrate   # aplica la siguiente versión disponible (007, …). Nunca se editan 001–006.
npm run db:verify    # integridad del escenario
```

La rama `development` de Neon (`br-tiny-sky-bd3vdvav`) ya tiene las migraciones 001 a 006. No hay ninguna migración nueva en la Fase D.

## Variables de entorno (nombres reales)

| Variable | Dónde | Necesaria | Uso |
|---|---|---|---|
| `DATABASE_URL` | Next | Sí | Cadena con *pooler* de Neon para las peticiones |
| `DATABASE_URL_UNPOOLED` | Next, scripts | Sí | Conexión directa: migraciones, `db:*` y `sync:events` |
| `SESSION_SECRET` | Next | Sí | Firma HMAC de la cookie. Mínimo 32 caracteres, distinto por entorno |
| `DEMO_MODE` | Next | Sí (`true`) | Habilita el acceso demo y las excepciones demo |
| `DEMO_CREDENTIALS` | Next | Sí | Mapa JSON de UUID → credencial. Se genera con `scripts/setup-demo.ts` y nunca se publica |
| `ML_API_URL` | Next | Para modelos REAL | URL absoluta que incluye `/api/py`, p. ej. `https://<dominio-del-preview>/api/py`. Si falta, los modelos son SIMULADO (solo demo) o NO_EVALUADO |
| `ML_TIMEOUT_MS` | Next | No (4000) | Tiempo máximo por llamada al modelo |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Next | Si hay Deployment Protection | Se envía como `x-vercel-protection-bypass` en la llamada servidor a servidor hacia `/api/py` |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | `sync:events` | Para enviar eventos | Hoy **vacías** salvo la base. ClickHouse no está configurado |
| `SYNC_LOTE`, `SYNC_MAX_LOTES` | `sync:events` | No | Tamaño y número de lotes por ejecución |
| `APP_CURRENCY` | Next | No | `COP` |
| `BLOB_READ_WRITE_TOKEN` | — | No | No se usa: los documentos van en PostgreSQL |
| `API_LOCAL_URL` | `next dev` | No | Destino local de `/api/py` (por defecto `http://127.0.0.1:8001`) |
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DRIVER` | Python | No para los modelos | Rutas antiguas de FastAPI sobre `public`. Los modelos no las usan |
| `CLICKHOUSE_HOST`, `CLICKHOUSE_PORT`, `CLICKHOUSE_SECURE` | Python | No | ClickHouse analítico de Persona 2 (cargas offline) |
| `CROMA_API_KEY`, `HF_TOKEN`, `HF_NAMESPACE`, `HF_PRIVADO`, `SOCRATA_APP_TOKEN` | Scripts offline | No | Descargas y versionado de modelos. Nunca con prefijo `NEXT_PUBLIC_` |

Ninguna variable lleva el prefijo `NEXT_PUBLIC_`: el navegador no recibe secretos.

## Preview propuesto

1. Proyecto de Vercel conectado al repositorio. Rama de Preview: `integracion/escudo-final`.
2. Variables **solo para Preview**:
   - `DATABASE_URL` y `DATABASE_URL_UNPOOLED` de la rama `development` de Neon, nunca de producción;
   - `SESSION_SECRET` y `DEMO_CREDENTIALS` propios del Preview;
   - `DEMO_MODE=true`;
   - `ML_API_URL` con el alias estable de la rama más `/api/py`.
3. Si Deployment Protection está activa, configurar `VERCEL_AUTOMATION_BYPASS_SECRET`. Vercel lo genera al activar «Protection Bypass for Automation».
4. Probar:
   - `GET /api/health`;
   - el ingreso;
   - `/asignaciones` con una evaluación, que es de solo lectura sobre el presupuesto pero escribe auditoría.

   **No** ejecutar el flujo de escritura D9 contra Neon `development`: modifica el escenario compartido.
5. Pendiente de verificar en el Preview: la reescritura de producción de `/api/py/:path*` hacia `/api/`, definida por Persona 2, que dirige las peticiones a la función Python cuando coexiste con las rutas `/api/*` de Next. Localmente solo se probó con `next dev` y uvicorn.

## Riesgos conocidos

- La llamada de Next a `/api/py` pasa por HTTP público. En producción convendría apuntar `ML_API_URL` a un despliegue dedicado de la API Python.
- Arranque en frío de la función Python: la primera llamada carga los CSV de referencia. El *timeout* lo absorbe y el resultado sería `NO_EVALUADO` → `REVISION`, nunca `NORMAL`.
- Sin ClickHouse, el outbox crece en estado `PENDIENTE`. El envío es *at-least-once* con deduplicación por `event_id` (`ReplacingMergeTree`). No existe garantía *exactly-once*.
