# 🛡️ ESCUDO RECONSTRUCCIÓN

> **¿Llegas nuevo al backend?** Empieza por la [guía del equipo de las fases A y B](docs/GUIA_EQUIPO_FASES_A_B.md) y sigue con la [guía de la Fase C](docs/GUIA_EQUIPO_FASE_C.md). El [historial del backend](docs/HISTORIAL_BACKEND.md) registra qué se hizo, ejecutó y verificó en cada entrega.
>
> **Backend de las fases A y B en TypeScript** · Consulta la [configuración de Neon y los contratos de integración](docs/CONTRATOS_INTEGRACION.md) y el [modelo relacional](docs/MODELO_DATOS.md).
> Los comandos `npm run db:*` usan el esquema `escudo` y `.env.local`. Las instrucciones de FastAPI y Docker de este README corresponden al modelo anterior en `public`.

Plataforma GovTech de **control preventivo** para la gestión, protección, distribución y trazabilidad
de recursos destinados a emergencias y reconstrucción en Colombia.

> No solo mostrar lo que ocurrió con los recursos: **prevenir irregularidades antes de que ocurran.**

## Arquitectura (despliegue en Vercel)

```
Navegador ──► Next.js (Vercel)  ──/api/py/*──►  FastAPI (función Python en Vercel)
                                                   │                 │
                                          PostgreSQL (Neon)    ClickHouse Cloud
                                          saldos y transacciones   históricos y analítica
```

| Capa | Tecnología | Rol |
|---|---|---|
| Frontend | **Next.js 16** (App Router, TypeScript, Tailwind) + **Plotly.js** | 9 módulos navegables |
| API | **FastAPI** en `api/index.py` (función Python de Vercel) | Reutiliza el paquete `escudo/` |
| Transaccional | **PostgreSQL** (local: Docker · producción: Neon/Supabase) | Fuente **oficial** de saldos, asignaciones, pagos y auditoría |
| Analítica | **ClickHouse Cloud** | Históricos SECOP II/TVEC, IPC, resultados de modelos |
| Ciencia de datos | Pandas, NumPy, scikit-learn, SciPy, joblib | Se ejecuta **offline** (notebooks/scripts) |

**Reglas por limitaciones de Vercel**
- La función Python tiene límite de tamaño: `requirements.txt` solo lleva lo que usa la API
  (FastAPI, SQLAlchemy, psycopg, clickhouse-connect). **Nada de pandas/scikit-learn ahí.**
- Los modelos se entrenan fuera de Vercel (`requirements-dev.txt`) y la API consume **scores precalculados**
  (p. ej. `proveedores.score_anomalia`, `escudo.resultados_modelos`).
- Las peticiones a funciones tienen límite de cuerpo (~4,5 MB): para facturas usar hash en el navegador o Vercel Blob.
- ClickHouse **no** reemplaza las transacciones presupuestales de PostgreSQL.

## Estructura

```
app/                       # Next.js: una carpeta por módulo (page.tsx)
components/                # Sidebar, UI (KPI, tabla, badges), Grafico (Plotly)
lib/                       # api.ts (fetch a /api/py), tipos.ts
api/index.py               # Entrada FastAPI para Vercel / uvicorn
escudo/
  api/                     # app.py + rutas/ (presupuesto, proveedores, territorial, auditoria)
  db/postgres.py           # Engine, transacciones, auditoría
  db/clickhouse.py         # Cliente ClickHouse Cloud
  presupuesto/motor.py     # Topes, saldos, estados y decisión ELEGIBLE/REVISION/BLOQUEADA
  modelos/sobrecostos.py   # Modelo 1 (IQR, sin numpy para correr en Vercel)
  territorial/             # Índices de prioridad / equidad
sql/postgres/              # 001_schema.sql (tablas + vistas de saldo), 002_seed.sql (demo)
sql/clickhouse/            # 001_schema.sql
scripts/                   # init_postgres, init_clickhouse, cargar_secop, cargar_dane
tests/                     # pytest (motor + API)
vercel.json, .vercelignore # Configuración de despliegue
```

## Desarrollo local

Requisitos: Node 20+, Python 3.10+, Docker.

```bash
# 1. Dependencias
npm install
python3 -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env

# 2. Base de datos local (aplica sql/postgres/*.sql al crear el volumen)
docker compose up -d
#   Si el puerto 5432 está ocupado: POSTGRES_PORT=5433 en .env

# 3. Levantar todo (con el venv ACTIVADO)
npm run dev        # Next.js en :3000 + FastAPI en :8001
```

- App: http://localhost:3000 · Documentación API: http://localhost:3000/api/py/docs
- Por separado: `npm run dev:web` y `npm run dev:api`.
- Pruebas: `pytest` · Lint/tipos: `npm run lint` y `npm run build`.
- Cambios en `sql/postgres/*.sql`: `docker compose down -v && docker compose up -d`.

## Despliegue en Vercel

1. Importar el repo en Vercel (framework detectado: **Next.js**; `api/index.py` se despliega como función Python).
2. **Storage → Neon (Postgres)** desde el Marketplace de Vercel y conectarlo al proyecto
   → crea `DATABASE_URL`. Usar la cadena **pooled**.
3. Ejecutar el esquema en Neon una vez (desde local):
   `DATABASE_URL="postgresql://..." python -m scripts.init_postgres`
4. Variables de entorno en Vercel: `DATABASE_URL`, `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`,
   `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE`.
5. Cada push a `main` despliega producción; cada PR genera un *preview deployment*.

## División del equipo (primera tarea)

| Persona | Primera tarea | Resultado necesario | Dónde trabajar |
|---|---|---|---|
| **1** | Configurar PostgreSQL y definir las tablas | Motor presupuestal listo para programar | `sql/postgres/`, `escudo/db/postgres.py`, `escudo/presupuesto/`, `escudo/api/rutas/presupuesto.py`, páginas actores, rubros, asignaciones, facturas |
| **2** | Conectar ClickHouse y conseguir SECOP/TVEC | Datos históricos disponibles para los modelos | `sql/clickhouse/`, `escudo/db/clickhouse.py`, `scripts/cargar_secop.py`, `escudo/modelos/`, `notebooks/`, página laboratorio |
| **3** | Crear la interfaz Next.js y obtener información municipal DANE | Plataforma navegable y base territorial | `app/`, `components/`, `lib/`, `scripts/cargar_dane.py`, `escudo/api/rutas/territorial.py`, páginas inicio y territorial |

Flujo para un módulo nuevo: endpoint en `escudo/api/rutas/*.py` → tipo en `lib/tipos.ts` →
página en `app/<modulo>/page.tsx` con `useApi(...)`.

## Reglas de trabajo

- **Ramas**: `p1/<tema>`, `p2/<tema>`, `p3/<tema>` → Pull Request a `main`. No hacer push directo a `main`.
- **Nunca** subir `.env`, credenciales ni datos crudos.
- Cambios al esquema SQL: avisar al equipo (afecta a todos).
- Reglas de negocio no negociables:
  - Las restricciones presupuestales **bloquean**; ningún modelo de ML puede anularlas.
  - Los modelos solo elevan a **REVISION**; las operaciones retenidas requieren revisión humana.
  - Toda operación monetaria va en una transacción con su registro de **auditoría**.
  - Datos sintéticos y verificaciones simuladas se **marcan siempre** como tales.
- Asignaciones **vigentes** (consumen saldo): `APROBADA`, `RETENIDA`, `PAGADA`.
