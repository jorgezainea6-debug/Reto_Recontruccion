# 🛡️ ESCUDO RECONSTRUCCIÓN

> **Estado final del proyecto:** [ESTADO_FINAL_PROYECTO.md](docs/ESTADO_FINAL_PROYECTO.md) · [plan de entrega](docs/PLAN_ENTREGA_FINAL.md) · [cierre de Persona 1](docs/CIERRE_PERSONA_1.md) · [entregables de Persona 2](docs/ENTREGABLES_PERSONA_2.md) · [entregables de Persona 3](docs/ENTREGABLES_PERSONA_3.md).
>
> **Fase D · integración final:** [estado y procedencia](docs/INTEGRACION_FINAL.md) · [guía de demostración](docs/GUIA_DEMO.md) · [despliegue en Vercel](docs/DESPLIEGUE_VERCEL.md) · [API](docs/API.md). Estado de cierre: integración publicada en la rama `integracion/escudo-final` (sin merge a `main`), Vitest 134/134, build correcto, modelos v0.2.0 REAL en local, ClickHouse **no configurado** y **sin despliegue**. La plataforma integrada usa Next.js (`src/server`, `/api/*`) como única fuente de decisiones financieras. FastAPI (`/api/py/*`) solo aporta señales de los modelos. Las secciones de FastAPI y Docker más abajo describen el modelo anterior y no son el camino de despliegue de la Fase D.
>
> **Unión de las tres ramas + adenda de Persona 2** (rama `parte_analitica`): integración de la Fase D, limpieza de
> Persona 3, cupo progresivo, extractor de facturas e impacto monetario. Verificado en local:
> - Vitest 139/139, pytest 112/112, typecheck, lint y build;
> - **20/20 criterios** de aceptación por HTTP con modelos REAL.
>
> Detalle en [acuerdo_integracion.md §10](docs/acuerdo_integracion.md).
>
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
  fuentes/croma.py         # Cliente API Croma (descargas offline)
  territorial/             # Índices de prioridad / equidad
sql/postgres/              # 001_schema.sql (tablas + vistas de saldo), 002_seed.sql (demo)
sql/clickhouse/            # 001_schema.sql
scripts/                   # init_*, descargar_croma, cargar_dane, cargar_clickhouse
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
| **2** | Conectar ClickHouse y conseguir SECOP/TVEC | Datos históricos disponibles para los modelos | `sql/clickhouse/`, `escudo/db/clickhouse.py`, `escudo/fuentes/`, `scripts/descargar_croma.py`, `escudo/modelos/`, `notebooks/`, página laboratorio |
| **3** | Crear la interfaz Next.js y obtener información municipal DANE | Plataforma navegable y base territorial | `app/`, `components/`, `lib/`, `scripts/cargar_dane.py`, `escudo/api/rutas/territorial.py`, páginas inicio y territorial |

Flujo para un módulo nuevo: endpoint en `escudo/api/rutas/*.py` → tipo en `lib/tipos.ts` →
página en `app/<modulo>/page.tsx` con `useApi(...)`.

## Parte analítica (Persona 2): reproducir en 4 comandos

```bash
pip install -r requirements-dev.txt && cp .env.example .env    # completar CROMA_API_KEY
python -m scripts.descargar_todo                                # data/raw/ (≈300 créditos Croma + datos.gov.co gratis)
python -m scripts.preprocess && python -m scripts.entrenar_modelos --version v0.2.0 --sobrescribir
pytest && python -m scripts.cargar_clickhouse --recrear         # pruebas + ClickHouse (opcional; Plan B: Parquet)
```

- Funciones de integración: `evaluar_precio(...)` y `evaluar_proveedor(...)` en
  [escudo/modelos/evaluacion.py](escudo/modelos/evaluacion.py) — contrato y ejemplos en
  [docs/integracion.md](docs/integracion.md); umbrales en [config/policies.json](config/policies.json).
- Metodología, métricas y limitaciones: [docs/metodologia_modelos.md](docs/metodologia_modelos.md).
- Los modelos **nunca bloquean**: emiten señales que el motor traduce a aviso o revisión humana.
- `processed/` se regenera solo desde `raw/`; `data/referencia/` contiene las tablas pequeñas que usa la API.
- **Demo y video:** `python -m scripts.agregados_persona3 && python -m scripts.graficas_video` → página `/demo`,
  imágenes en `docs/video/` y cifras en [docs/impacto.md](docs/impacto.md).
- Revisión de los cambios en el motor: [docs/revision_persona1.md](docs/revision_persona1.md).
- **Integración con el backend (Persona 1):** [docs/acuerdo_integracion.md](docs/acuerdo_integracion.md).
  - El backend consume su outbox y lo escribe en ClickHouse `raw_eventos_outbox`.
  - `python -m scripts.consumir_outbox [--bucle 60]` lo copia minimizado y recalcula cobertura, equidad e
    impacto monetario. Requiere `OUTBOX_DATABASE_URL`, que puede ser de solo lectura.
- **Facturas:** `POST /api/py/facturas/extraer` lee XML UBL DIAN, PDF o imagen y devuelve campos con confianza,
  validaciones y comparación de precios ([escudo/documentos/facturas.py](escudo/documentos/facturas.py)).
- **Criterios de aceptación (adenda §7):**
  `python -m scripts.aceptacion --base http://localhost:3100 --credenciales <.env.local del backend>` ejecuta los 20
  criterios por HTTP contra el backend → [docs/aceptacion.md](docs/aceptacion.md) (20/20).
- **Preview de Vercel (P2-03):** `python -m scripts.probar_preview --base https://<preview>` valida los modelos y
  el extractor en el despliegue y mide el arranque en frío (límite 8 s).

## Documentación (entregables de la adenda)

| Documento | Contenido |
|---|---|
| [docs/arquitectura.md](docs/arquitectura.md) | Componentes, flujo de asignación, compuerta de pago, eventos y decisiones |
| [docs/clickhouse.md](docs/clickhouse.md) | ClickHouse Cloud: usuarios, conexión de cada persona, flujo de datos y consultas para tableros (credenciales por privado) |
| [docs/diccionario_datos.md](docs/diccionario_datos.md) | Todas las tablas de ClickHouse con su clase de dato, generado por `python -m scripts.diccionario_datos` |
| [docs/metodologia_modelos.md](docs/metodologia_modelos.md) | Modelos 1 y 2, métricas, evaluación en el flujo real, extractor de facturas y limitaciones |
| [docs/impacto_monetario.md](docs/impacto_monetario.md) | Embudo del gasto, observado, retenido, bloqueado y ahorro solo con evidencia |
| [docs/proteccion_datos.md](docs/proteccion_datos.md) | Ley 1581: datos tratados, minimización, seguridad, retención y pendientes |
| [docs/aceptacion.md](docs/aceptacion.md) | Resultado de los 20 criterios contra la API real |
| [docs/difusion.md](docs/difusion.md) | Guion del video de 60–90 s y publicaciones para LinkedIn y X |
| [docs/acuerdo_integracion.md](docs/acuerdo_integracion.md) | Contrato con el backend y estado de cada punto de la adenda |

## Fuentes vía Croma (detalle)

[Croma](https://docs.usecroma.com) da acceso tipado a fuentes públicas de Colombia (SECOP, DANE, BanRep,
TerriData, RUES…). Cliente: [escudo/fuentes/croma.py](escudo/fuentes/croma.py). Clave en `.env` → `CROMA_API_KEY`
(clave de organización; **nunca** subirla al repo).

| Comando | Fuente (endpoint Croma) | Salida | Créditos aprox. |
|---|---|---|---|
| `python -m scripts.descargar_croma territorial` | DANE censo 2018 + IPM municipal (`/co/dane/*`) | `data/referencia/municipios_dane.csv` (versionado) | ~66 |
| `python -m scripts.descargar_croma ipc` | BanRep IPC total y alimentos (`/co/banrep/series`) | `data/referencia/ipc_banrep.csv` (versionado) | 2 |
| `python -m scripts.descargar_croma secop` | Contratos SECOP I/II de emergencia (`/co/secop/contracts-search`) | `data/raw/croma/secop_contratos_emergencia.jsonl` | ≤ tope |
| `python -m scripts.descargar_croma sanciones` | Multas y sanciones SECOP (`/co/secop/sanctions-search`) | `data/raw/croma/secop_sanciones.jsonl` | ≤ tope |

- Endpoints *dataset* = **1 crédito** por página; *live* (RUES, web search…) = 10. Cada ejecución tiene tope
  `--max-creditos` (por defecto 500). La cuenta tiene 20.000 créditos/mes: **no repetir descargas sin necesidad**.
- Las búsquedas de Croma devuelven máx. 1.000 filas: el script parte por departamento / año.
- Después de descargar:
  - `python -m scripts.cargar_dane` → municipios reales en PostgreSQL (conserva marcas de datos sintéticos).
  - `python -m scripts.cargar_clickhouse --recrear` → tablas `raw_*`, `processed_*` y `results_*`
    (`--dry-run` para probar sin credenciales).
- **Limitación conocida**: SECOP no trae cantidad ni precio unitario por ítem. Para el Modelo 1 (sobrecostos) hace
  falta TVEC "compras por ítem" (datos.gov.co), que Croma no ofrece. Los contratos SECOP alimentan el Modelo 2
  (anomalías de proveedores) y las sanciones son una señal de riesgo.

## Alcance del estudio

**Santiago de Cali (DANE 76001)** en tres periodos de emergencia, definidos en
[escudo/datos/alcance.py](escudo/datos/alcance.py): 2010–2011 (ola invernal / La Niña), 2020–2022 (COVID-19,
La Niña, paro nacional) y 2026 (actual). Contratos de Cali: `python -m scripts.descargar_cali`.
Modelo 1: `python -m scripts.entrenar_sobrecostos --version vX.Y.Z` (ver [reporte](docs/modelo1_sobrecostos.md)).

**Modelo 1 en la plataforma (política C):** la alerta **IQR** lleva la asignación a REVISIÓN obligatoria; el
**Gradient Boosting** solo genera un *aviso* informativo que no cambia la decisión. La API (Vercel) no carga
scikit-learn: usa tablas precalculadas en `data/referencia/` (`referencias_sobrecostos.csv`,
`sobrecostos_gb_p95.csv`, `modelo1_resumen.json`) mediante
[escudo/modelos/sobrecostos_runtime.py](escudo/modelos/sobrecostos_runtime.py), que se regeneran al reentrenar.
Endpoints: `POST /api/py/sobrecostos/evaluar`, `POST /api/py/asignaciones/simular` (campo `producto`) y
`GET /api/py/laboratorio/sobrecostos`.

## Ingeniería de datos (Persona 2)

Fuentes, viabilidad y créditos: [docs/fuentes_datos.md](docs/fuentes_datos.md) ·
Calidad antes/después (generado): [docs/calidad_datos.md](docs/calidad_datos.md)

```bash
python -m scripts.descargar_datos_abiertos todo   # TVEC + registro SECOP II (datos.gov.co, gratis)
python -m scripts.enriquecer_rues --n 40          # RUES real para una muestra (10 créditos/NIT)
python -m scripts.ingenieria_datos                # calidad + limpieza + homologación + IPC → data/processed/limpio/
docker compose --profile analitica up -d clickhouse   # ClickHouse local (opcional, para probar)
python -m scripts.cargar_clickhouse --recrear   # raw_* · processed_* · results_*
```

Librería de estandarización en [escudo/datos/](escudo/datos/): NIT con dígito de verificación, fechas,
montos, UNSPSC, modalidades, texto con tildes rotas, DIVIPOLA y catálogo de productos con presentaciones.

## Versionado de modelos (Hugging Face Hub)

Registro: [escudo/modelos/registro.py](escudo/modelos/registro.py). Un repo de HF por modelo
(`<HF_NAMESPACE>/escudo-<nombre>`); cada versión es un commit con tag `vX.Y.Z` que contiene
`model.joblib`, `metadata.json` (métricas, datos con sha256, entorno, commit de git) y `README.md` (model card).

| Modelo | Repo | Versión |
|---|---|---|
| Modelo 1 · Sobrecostos (`evaluar_precio`) | `escudo-sobrecostos-precios` | v0.2.0 — [reporte](docs/modelo1_sobrecostos.md) |
| Modelo 2 · Proveedores atípicos (`evaluar_proveedor`) | `escudo-anomalias-proveedores` | v0.2.0 — [reporte](docs/modelo2_proveedores.md) |

Flujo para una nueva versión:

```bash
hf auth login                      # una vez por persona (token con permiso de escritura)
git commit ...                     # 1. el código del modelo SIEMPRE commiteado antes de entrenar
python -m scripts.entrenar_modelos --version v0.3.0               # 2. entrenar ambos y revisar métricas
python -m scripts.entrenar_modelos --version v0.3.0 --sobrescribir --publicar   # 3. publicar
```

```python
from escudo.modelos.registro import cargar_modelo
modelo, ficha = cargar_modelo("anomalias-proveedores", version="v0.1.0")   # o "latest"
```

- Las versiones publicadas son **inmutables**: para cambiar algo se publica una versión nueva.
- La API de Vercel **no** carga modelos: se publican los scores (p. ej. `proveedores.score_anomalia`)
  y la versión usada se registra en `auditoria.version_modelo`.
- `joblib` usa pickle: cargar solo modelos de los repos del equipo.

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

## Adenda obligatoria

Estado, contratos nuevos (`GET /api/impacto`), migración 007 y matriz de los 20 criterios:
[docs/ADENDA_BACKEND.md](docs/ADENDA_BACKEND.md).
