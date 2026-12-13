# Acuerdo de integración · Persona 1 (backend) ↔ Persona 2 (datos y ML)

**Estado (2026-12-13):** integrado. La Fase C de `Backper1` (`023358a`) ya llama a los modelos por `ML_API_URL`
y tiene su propio consumidor de outbox. Con el parche `p2/cupo-progresivo` la prueba de aceptación da **20/20**
([aceptacion.md](aceptacion.md)). Lo nuevo está en las secciones 6 (eventos), 9 (adenda) y 8 (pendientes).

## 1. Disponible hoy (rama `parte_analitica`)

| Recurso | Dónde | Estado |
|---|---|---|
| `evaluar_precio` (Modelo 1: IQR + Gradient Boosting cuantílico) | `POST /api/py/evaluar/precio` | ✅ Probado con los 10 productos del seed |
| `evaluar_proveedor` (Modelo 2: Isolation Forest) | `GET /api/py/evaluar/proveedor/{nit}?fecha_corte=` | ✅ Probado con `DEMO-P-1…20` |
| Umbrales y traducción estado → efecto (`NINGUNO`, `AVISO`, `REVISION`) | `config/policies.json` | ✅ Versión `2026-12-12` |
| Homologación del catálogo `DEMO-PROD-1…10` | `config/homologacion_productos.json` | ✅ Propuesta (confirmar sección 8) |
| ClickHouse: 9 `raw_*`, 7 `processed_*`, 6 `results_*` | `python -m scripts.cargar_clickhouse --recrear` | ✅ Local; Cloud pendiente de credenciales |
| Contrato y ejemplos reales | [integracion.md](integracion.md) | ✅ |
| Lector de eventos e indicadores | `python -m scripts.consumir_outbox` | ✅ Lee `raw_eventos_outbox` del backend; ya **no** toca la cola (sección 6) |
| Extractor de facturas | `POST /api/py/facturas/extraer` | ✅ XML UBL DIAN, PDF con texto e imagen; confianza por campo (sección 9) |
| Impacto monetario y ahorro con evidencia | `results_impacto_monetario`, `results_ahorro_evidencia` | ✅ [impacto_monetario.md](impacto_monetario.md) |
| Prueba de los 20 criterios | `python -m scripts.aceptacion` | ✅ 20/20 contra `Backper1` + `p2/cupo-progresivo` |

Las funciones responden en milisegundos, sin base de datos: leen tablas precalculadas en `data/referencia/`.

## 2. Hallazgos al probar con el seed de `Backper1` (ya corregidos en `parte_analitica`)

| Hallazgo | Antes | Ahora |
|---|---|---|
| Municipios `D0001`–`D0008` | Error 422 | Se aceptan; se usa la referencia nacional con una limitación explícita |
| Nombres en plural («Kits de aseo», «Cobijas») | Fuera de catálogo | Se envía `codigo_producto` (p. ej. `DEMO-PROD-3`) y se homologa por tabla, sin depender del texto |
| «Arroz» con `unidad_medida = kg` | Sin presentación | Reconoce la unidad explícita (kg o litro) |
| NIT `DEMO-P-n` | Error 422 | Responde según el perfil del seed. `ATIPICO_SINTETICO` (P-15 a P-17) → ALTO; `RECIENTE`, `PENDIENTE` e `INHABILIDAD_SIMULADA` → HISTORIAL_INSUFICIENTE; `TRAYECTORIA` → BAJO. Usa el resultado **anonimizado** de un proveedor real con el mismo nivel y lo declara en `advertencias` |

**Precios del seed poco realistas.** Las referencias públicas no se parecen a los precios de la demo:

| Producto | Precio del seed | Referencia pública |
|---|---|---|
| Colchoneta | $47.500 | Rango $165.573 – $472.831 |
| Carpa | $50.000 | Desde $2,27 M |
| Botiquín | $65.000 | Desde $122.859 |

Para que la demo sea creíble conviene usar precios dentro de rango y crear un caso inflado a propósito, por ejemplo una
colchoneta a $520.000, que sale `RIESGO_ALTO`.

## 3. Nombres definitivos de ClickHouse (base `escudo`)

Convención: `snake_case` en español con prefijo de capa. Estos nombres quedan **congelados** desde que lo aceptes.

| Capa | Tablas |
|---|---|
| `raw_*` | `raw_secop_contratos`, `raw_secop_sanciones`, `raw_secop_cali`, `raw_tvec_items`, `raw_tvec_ordenes`, `raw_proveedores_registro`, `raw_rues`, `raw_dane_municipios`, `raw_ipc`; del backend: **`raw_eventos_outbox`** (la escribe `npm run sync:events` con el DDL de `database/clickhouse/raw_eventos_outbox.sql`; payload completo, acceso restringido) |
| `processed_*` | `processed_precios`, `processed_referencia_precios`, `processed_contratos`, `processed_sanciones`, `processed_proveedores`, `processed_municipios`, `processed_ipc`; del backend: **`processed_eventos_outbox`** (eventos minimizados), **`processed_solicitudes`**, **`processed_solicitudes_estado`**, **`processed_asignaciones`**, **`processed_recibidos`**, **`processed_necesidades`**, **`processed_dim_proveedores`**, **`processed_dim_municipios`**, **`processed_dim_productos`**, **`processed_dim_rubros`** |
| `results_*` | `results_precios_cali`, `results_proveedores`, `results_metricas`, `results_indicadores_region`, `results_distribucion_precios`, `results_impacto`; nuevas: **`results_cobertura`**, **`results_equidad`**, **`results_impacto_monetario`**, **`results_ahorro_evidencia`** |

Diccionario completo, generado desde el esquema: [diccionario_datos.md](diccionario_datos.md).

El backend **no** consulta ClickHouse en el flujo transaccional (sección 5). ClickHouse alimenta el Laboratorio, los
indicadores y el análisis posterior.

## 4. Campos de resultado y versiones de los modelos

Contrato completo y ejemplos reales: [integracion.md](integracion.md). Resumen:

| | `evaluar_precio` | `evaluar_proveedor` |
|---|---|---|
| Señal | `estado`: NORMAL · ATENCION · RIESGO_ALTO · CRITICO · EVIDENCIA_INSUFICIENTE | `nivel`: BAJO · MEDIO · ALTO · HISTORIAL_INSUFICIENTE |
| Efecto | `efecto_motor`: NINGUNO · AVISO · REVISION (**nunca** BLOQUEO) | `efecto_motor`: igual |
| Evidencia | `precio_ofertado`, `precio_referencia`, `intervalo_esperado`, `diferencia_pct`, `diferencia_economica`, `n_observaciones`, `nivel_referencia` | `anomaly_score`, `percentil`, `n_contratos`, `valor_total`, `antiguedad_dias`, `variables_atipicas[]` |
| Texto | `explicacion`, `limitaciones[]` | `explicacion`, `advertencias[]` |
| Trazabilidad | `version_modelo`, `politica` | `version_modelo`, `politica`, `fecha_corte` |

**Versiones para la integración (congeladas):**
- `sobrecostos-precios v0.2.0`
- `anomalias-proveedores v0.2.0`
- política `2026-12-12`

Cualquier cambio sube la versión (por ejemplo a `v0.3.0`) y se avisa antes. Para el video se publica `v1.0.0` junto con
la etiqueta de GitHub.

**Mapeo propuesto a su modelo de datos:**

| Su campo | Valor |
|---|---|
| `controles_estadisticos` | `EVALUADOS` si respondieron ambos modelos · `PARCIALES` si respondió uno · `NO_DISPONIBLES` por error o timeout · `NO_EVALUADOS` (como hoy) |
| `riesgo_integral` | El máximo de las dos señales: BAJO (NORMAL/BAJO), MEDIO (ATENCION, EVIDENCIA_INSUFICIENTE, MEDIO, HISTORIAL_INSUFICIENTE), ALTO (RIESGO_ALTO, CRITICO, ALTO) |
| `estado` de la solicitud | Si `resultado_presupuestal = CUMPLE` y alguna señal tiene `efecto_motor = REVISION` → `REVISION`, **aunque** venga `autorizar_demo` |
| `alertas` | Una fila por señal con efecto ≠ NINGUNO. `tipo` = `PRECIO_<estado>` o `PROVEEDOR_<nivel>`. `severidad`: AVISO→BAJA, REVISION→MEDIA, CRITICO/ALTO→ALTA. `evidencia` = respuesta completa. `version_modelo` y `version_politica` vienen en la respuesta |
| `politicas` | Registrar `codigo = MODELOS_ML`, `version = 2026-12-12` y `parametros` = contenido de `config/policies.json` |

Nuestras cifras son analíticas: viajan como números JSON y **no** se usan para saldos. Si las guardan, convertirlas a
Decimal o NUMERIC.

## 5. Consulta desde Next.js

> **Implementado por Persona 1 en la Fase C** (`src/server/integrations/ml.ts`) con la variable `ML_API_URL`. Si la
> analítica no responde, el motor manda a **REVISION** con `origen = NO_EVALUADO`. Es una decisión más estricta que
> nuestra propuesta de AVISO, y la apoyamos. El código de abajo queda como referencia histórica.

Se recomienda que el **backend TS llame por HTTP a los endpoints Python, antes del bloqueo financiero**, como propone su
documento. Ventajas: hay una sola implementación de los modelos, no se duplica lógica y no se consulta ClickHouse en la
transacción.

```ts
// src/server/services/modelos.ts (propuesta)
const BASE = process.env.ANALITICA_URL ?? "http://127.0.0.1:8001";   // en Vercel: URL del mismo despliegue
const TIMEOUT_MS = 2500;

export async function senalesModelos(p: { cantidad: string; precio_unitario: string; municipio_id: string },
                                     producto: { codigo: string; nombre: string; unidad_medida: string },
                                     proveedor: { nit: string }) {
  const pedir = (ruta: string, init?: RequestInit) =>
    fetch(`${BASE}/api/py${ruta}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
  const [precio, prov] = await Promise.allSettled([
    pedir("/evaluar/precio", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ producto: producto.nombre, codigo_producto: producto.codigo,
        unidad_medida: producto.unidad_medida, cantidad: Number(p.cantidad),
        precio_unitario: Number(p.precio_unitario), region: p.municipio_id }) }),
    pedir(`/evaluar/proveedor/${encodeURIComponent(proveedor.nit)}`),
  ]);
  return { precio: precio.status === "fulfilled" ? precio.value : null,
           proveedor: prov.status === "fulfilled" ? prov.value : null };   // null → NO_DISPONIBLES, nunca bloquea
}
```

**Notas del despliegue:**
- **Local:** `npm run dev:api` levanta FastAPI en el puerto 8001.
- **Vercel:** `ANALITICA_URL` = dominio de producción. Si el *preview* tiene **Deployment Protection**, la llamada
  servidor a servidor necesita el encabezado `x-vercel-protection-bypass`.
- **Si la analítica no responde:** se propone `AVISO` con `controles_estadisticos = NO_DISPONIBLES` (sección 8).
- **Lectura desde el frontend** (fichas, Laboratorio, demo): puede llamar `/api/py/*` directamente porque es solo
  lectura, o a través de endpoints suyos, por ejemplo `GET /api/proveedores/{id}/riesgo` y
  `GET /api/productos/{id}/precio-referencia`, que resuelven el UUID a NIT o código y llaman a Python. Les recomiendo
  la segunda opción para no exponer NIT en el navegador.

## 6. Eventos del backend → analítica

**P2-02 confirmado.** La tabla de aterrizaje se llama `raw_eventos_outbox`, con su DDL tal cual. Nuestra copia
minimizada se llama `processed_eventos_outbox`, para que ambos procesos no escriban la misma tabla con esquemas
distintos.

**Cambio de la Fase C.** Persona 1 implementó su consumidor (`src/server/sync/outbox.ts`, `npm run sync:events`):
toma `escudo.outbox` con `lease_token`/`lease_hasta`, marca los eventos y los escribe en ClickHouse `raw_eventos_outbox`.
Dos consumidores sobre la misma cola compiten: el nuestro marcaba PROCESADO y el suyo nunca los vería. Por eso **el
nuestro dejó de leer la cola**:

```
escudo.outbox ──(backend, npm run sync:events)──► CH raw_eventos_outbox ──(scripts.consumir_outbox)──► CH processed_eventos_outbox
                                                     payload completo                                  minimizado (Ley 1581)
PostgreSQL (foto SOLO LECTURA) ─────────────────────────────────────────────────────────────────► processed_* · results_*
```

```bash
npm run sync:events                                # backend: drena la cola → raw_eventos_outbox
python -m scripts.consumir_outbox --bucle 60       # copia minimizada + indicadores cada 60 s
python -m scripts.consumir_outbox --estado         # eventos del backend vs. minimizados y pendientes
```

- **`OUTBOX_DATABASE_URL`:** rol de **solo lectura** `escudo_analitica`, con `SELECT` solo sobre las 14 tablas y
  vistas que usa la analítica (sin `usuarios`, `documentos`, `auditoria` ni `outbox`). Plantilla probada:
  [sql/neon/001_rol_analitica.sql](../sql/neon/001_rol_analitica.sql).
- **ClickHouse compartido:** ambos procesos usan la misma base. Local:
  `CLICKHOUSE_URL=http://localhost:8123`, usuario `default`, contraseña `escudo_local`, base `escudo`.
- **Idempotencia:** solo se copian los `event_id` que aún no están en `processed_eventos_outbox`, que además es
  `ReplacingMergeTree` por `event_id`. Un evento malformado no detiene la pasada.
- **Refresco atómico:** las tablas `processed_*` y `results_*` se recargan con `EXCHANGE TABLES`.
- **Probado de punta a punta** sobre las ramas unidas. Los números exactos están en la sección 10.
- **Pruebas:** `tests/test_outbox.py` usa ClickHouse local con el DDL de su `database/clickhouse/raw_eventos_outbox.sql`.

**Pedido a Persona 1:** su sink guarda el payload completo, con `usuario_id`, aunque su guía de las fases A y B dice
«no copies datos personales». Dos opciones:

- aplicar la misma minimización en `src/server/sync/sinks.ts` (función de referencia:
  `escudo/integracion/outbox.py::minimizar`);
- o dejar `raw_eventos_outbox` con `TTL creado_en + INTERVAL 90 DAY` y acceso solo para el rol técnico.

Ver [proteccion_datos.md](proteccion_datos.md).

**Eventos que ya emite la Fase C** (vistos en `raw_eventos_outbox` tras la prueba de aceptación):

- **Presupuesto:** `APORTE_*`, `TOPES_MODIFICADOS`, `RUBRO_EXCEDIDO`.
- **Solicitudes y asignaciones:** `SOLICITUD_EVALUADA`, `SOLICITUD_EN_REVISION`, `SOLICITUD_BLOQUEADA`,
  `MODELO_EVALUADO`, `ASIGNACION_CREADA`, `ASIGNACION_CANCELADA`.
- **Proveedores:** `PROVEEDOR_INSCRITO`, `PROVEEDOR_VALIDADO`, `CUPO_INCREMENTADO`.
- **Documentos y pagos:** `FACTURA_REGISTRADA`, `FACTURA_VALIDADA`, `FACTURA_RECHAZADA`,
  `FACTURA_DUPLICADA_DETECTADA`, `RECIBIDO_REGISTRADO`, `RECIBIDO_VALIDADO`, `PAGO_SIMULADO`, `PAGO_BLOQUEADO`.
- **Revisiones:** `REVISION_REGISTRADA`, `REVISION_APROBADA`, `REVISION_RECHAZADA`.

Con estos eventos ya no falta ninguno de los que se pidieron en la versión anterior de este documento.

**Lo que calcula `scripts.consumir_outbox`:**

- **Cobertura** (`results_cobertura`).
  - Se calcula sobre la foto de solo lectura de PostgreSQL.
  - Primero suma los recibidos VALIDADOS por asignación y después por necesidad.
  - Las cancelaciones parciales reducen la cantidad asignada.
- **Equidad** (`results_equidad`, en formato largo `dimension, grupo, indicador, valor, n`).
  - Por municipio: cobertura media, cobertura ponderada por urgencia, urgentes sin asignar, asignado vigente y % de
    solicitudes bloqueadas.
  - Por tamaño de proveedor y por nivel del Modelo 2: asignado y % de bloqueadas.
  - Globales: dispersión entre municipios, brecha máxima–mínima y correlación urgencia–cobertura.
  - Con códigos DIVIPOLA reales agrega asignado por habitante e IPM del DANE.
- **Impacto monetario** (`results_impacto_monetario`, `results_ahorro_evidencia`). Ver
  [impacto_monetario.md](impacto_monetario.md).
- **Etiqueta futura.** `REVISION_APROBADA` y `REVISION_RECHAZADA` son la **única etiqueta real** para medir la
  precisión de las alertas de los modelos por versión.

## 7. Unión de las ramas (hecha el 2026-12-13 en `parte_analitica`)

Detalle y verificación en la sección 10. El backend TS es la **fuente de verdad transaccional**. En Python quedan
los modelos, el extractor y la analítica. El simulador `POST /api/py/asignaciones/simular` y `sql/postgres/` (esquema
`public`) quedan como laboratorio, no como motor.

## 8. Decisiones para cerrar (Persona 1)

- [x] Nombre de la tabla de eventos: `raw_eventos_outbox` (su DDL) → `processed_eventos_outbox` (nuestra, minimizada). P2-02.
- [ ] Congelar los demás nombres de ClickHouse de la sección 3.
- [x] Mapeo a `controles_estadisticos`, `riesgo_integral`, `estado` y `alertas` (Fase C).
- [x] Si la analítica no responde: `REVISION` con `origen = NO_EVALUADO` (Fase C).
- [x] Integración por HTTP antes del bloqueo, con la variable `ML_API_URL` (Fase C).
- [x] Unir `p2/cupo-progresivo` (sección 10). Falta que Persona 1 revise el resultado.
- [x] Sin `usuario_id` en claro en `raw_eventos_outbox`: huella HMAC con sal `EVENTOS_SAL_USUARIOS` (P2-08, Persona 1).
- [ ] UI y backend: mostrar los campos extraídos de la factura para corrección y guardar extracción y correcciones
  como evidencia (sección 9).
- [ ] Configurar `ML_API_URL` en Vercel.
- [ ] Presentaciones de la homologación: botella de agua de 600 ml; carpas familiares o tipo kiosco.
- [ ] Ajustar los precios del seed a rangos realistas y crear un caso inflado a propósito.
- [ ] Eventos nuevos de la sección 6 y el campo `senales_modelos` en `SOLICITUD_EVALUADA`.
- [ ] Opcional: homologar `D0001`–`D0008` con municipios reales de Cali y el Valle para usar referencias locales.
- [ ] Orden de unión de ramas (sección 7).

## 9. Adenda obligatoria: qué cubre cada parte

| Adenda | Dónde | Estado |
|---|---|---|
| §1 Redistribución al 100 %, autorizada, justificada y auditada | Backend `services/rubros.ts`. El parche `p2/cupo-progresivo` agrega `SUMA_DISTINTA_100`: antes solo se rechazaba más de 100 % | ✅ con el parche |
| §2 Proveedores tardíos o sin historial | Parche `p2/cupo-progresivo`, detallado abajo | ✅ con el parche |
| §3 Facturación inteligente | Extractor `POST /api/py/facturas/extraer` (Persona 2) + registro, hash, duplicados y DIAN simulada (backend) | ✅; falta la pantalla de corrección |
| §4 Compuerta de pago | Backend `services/pagos.ts` | ✅ criterios 17 y 18 |
| §5 Impacto monetario | `escudo/integracion/indicadores.py` → `results_impacto_monetario` y `results_ahorro_evidencia` | ✅ [impacto_monetario.md](impacto_monetario.md) |
| §6 Protección de datos | Minimización en `raw_*` y en eventos, huellas de NIT y de usuario | ✅ [proteccion_datos.md](proteccion_datos.md) |
| §7 Los 20 criterios con pruebas automáticas | `scripts/aceptacion.py` (HTTP, caja negra) + pruebas de ambos repositorios | ✅ 20/20 |
| §8 Entregables | [arquitectura.md](arquitectura.md), [diccionario_datos.md](diccionario_datos.md), [metodologia_modelos.md](metodologia_modelos.md), [difusion.md](difusion.md) | ✅ documentos; el video y la publicación están por grabar y publicar |

**Rama `p2/cupo-progresivo`** (commit `a60d5c3`, sobre `Backper1`, sin abrir PR). Propuesta para que Persona 1 la
revise y la una:

- **Cupo inicial reducido** (`services/proveedores.ts`).
  - Se aplica a dos casos:
    - inscripción tardía (más de `CUPO_DIAS_TARDIA` días, por defecto 15);
    - Modelo 2 con `HISTORIAL_INSUFICIENTE`.
  - Valor: `CUPO_PORCENTAJE_INICIAL` % del cupo autorizado (por defecto 50).
  - La evidencia guarda `motivos_cupo_reducido`, `cupo_objetivo` y `politica_cupo`.
  - **No** crea una alerta de fraude.
- **Incremento por entrega validada** (`services/recibidos.ts`).
  - Al validar un recibido, el cupo sube por el valor entregado (`× CUPO_FACTOR_INCREMENTO`) sin pasar del objetivo.
  - Ocurre en la misma transacción, con bloqueo de `proveedor_emergencia`.
  - Queda en la auditoría `CUPO_INCREMENTADO` y emite el evento de outbox correspondiente.
- **Rubros.** La suma debe ser exactamente 100 %. Para crear un rubro nuevo:
  1. se crea con 0 %;
  2. se redistribuye hacia él desde otros rubros.
- **Fixtures DIAN** `FE-3101` y `FE-3201` para los proveedores nuevos `DEMO-N-1` y `DEMO-N-2`.
- **Pruebas:** `tests/cupo-progresivo-postgres.test.ts` (5). Su suite completa queda en 131/131 con `ML_API_URL=`
  vacío.

## 10. Unión de las tres ramas y verificación (2026-12-13)

**Qué se unió en `parte_analitica`:**

| Orden | Rama | Aporta | Conflictos |
|---|---|---|---|
| 1 | `origin/p3/limpieza-servicios` (`e8b10c1`) | Persona 3 sobre `integracion/escudo-final`: Fase D de Persona 1, `Backper1` hasta `9cbbc6e`, frontend conectado a `/api` con sesión y nuestra rama hasta `673cd38` | Ninguno de texto. Ambos lados tocaron solo `.env.example` y `README.md` |
| 2 | `p2/cupo-progresivo` (`a60d5c3`) | Cupo inicial reducido y progresivo, redistribución al 100 %, fixtures DIAN `FE-3101`/`FE-3201` | Ninguno. Revisado a mano: `dian.ts` conserva la serie firmada `SIM-` de la Fase D junto a los fixtures nuevos |

**No se unió `origin/frontend` (`59f36eb`).** Es posterior a la integración, pero:
- sus páginas leen datos de muestra (`lib/demo.ts`) y el simulador Python;
- vive en la subcarpeta `Reto_Recontruccion-main/`, con historia propia;
- Persona 3 retiró esos adaptadores después, en `e8b10c1`, sobre la integración.

Unirla reemplazaría pantallas conectadas al backend real por pantallas de muestra. Si Persona 3 quiere conservar
algo de ese commit (textos o gráficos de `territorial`, `auditoria`, `laboratorio`), debe portarlo sobre las páginas
actuales.

**Incoherencia corregida en la unión: dos tablas con el mismo nombre.** La Fase D hacía que `npm run sync:events`
escribiera `raw_eventos_outbox` con su esquema (payload completo). Nuestro lector escribía una tabla con el mismo
nombre pero con otro esquema (minimizado). En una base nueva, la que se creara primero rompía al otro proceso. Ahora:
- `raw_eventos_outbox` es la tabla de aterrizaje del backend, con su DDL (`database/clickhouse/raw_eventos_outbox.sql`)
  y configurable con `CLICKHOUSE_TABLA_EVENTOS`;
- `processed_eventos_outbox` es nuestra copia minimizada, de la que leen indicadores y tableros;
- `tests/test_outbox.py` usa **su** archivo DDL, así que si cambia, la prueba lo detecta.

**Verificación sobre la rama unida** (PostgreSQL local recreado desde cero con sus migraciones 001–006 y su semilla):

| Chequeo | Resultado |
|---|---|
| `npm run typecheck` · `npm run lint` | Sin errores |
| `npm test` (Vitest, `escudo_test`) | **139/139**: 134 de la Fase D + 5 del cupo progresivo |
| `pytest` | **112/112**, sin omisiones porque el parquet existe en local; sin él se omiten 5, como documentó Persona 1 |
| `npm run build` | Correcto |
| `python -m scripts.aceptacion` (HTTP, modelos REAL v0.2.0) | **20/20** ([aceptacion.md](aceptacion.md)) |
| `npm run sync:events` → `scripts.consumir_outbox` | Todos los eventos copiados. Con P2-08, ni la tabla raw ni la procesada tienen `usuario_id` (43/43 con `usuario_huella`). Se generaron 132 indicadores de impacto y 2 ahorros con evidencia |

**Regla del motor para proveedores sin historial (P2-04, implementada por Persona 1 en `motor-integrado-v2`).**
Si el proveedor se validó con cupo reducido por `HISTORIAL_INSUFICIENTE` y la compra cumple las reglas
presupuestales, incluido el cupo, el historial insuficiente queda como **aviso** (`HISTORIAL_INSUFICIENTE_EN_CUPO`) y
la asignación sigue. En cualquier otro caso va a revisión humana. Por eso el criterio 4 asigna directo y el cupo sube
de $10 M a $14,6 M tras la entrega. Antes de `v2` pasaba por revisión, y la prueba de aceptación cubre ambos caminos.

**Respuestas a `docs/ENTREGABLES_PERSONA_2.md`:**

| ID | Respuesta |
|---|---|
| P2-02 | Confirmado `raw_eventos_outbox` con su DDL. Nuestra copia minimizada es `processed_eventos_outbox` |
| P2-04 | **Hecho** (`motor-integrado-v2`). Historial insuficiente dentro del cupo progresivo → AVISO; en otro caso, REVISION. Persona 1 lo implementó con pruebas. Criterio 4: asignación directa |
| P2-05 | Mapeo confirmado: ATENCION y MEDIO → AVISO; RIESGO_ALTO, CRITICO, ALTO y EVIDENCIA_INSUFICIENTE → REVISION (`config/policies.json`) |
| P2-08 | **Hecho.** El sink reemplaza los identificadores de usuario por `usuario_huella` = HMAC-SHA256 con la sal `EVENTOS_SAL_USUARIOS` (32 caracteres o más; sin sal no envía). Verificado: 0 `usuario_id` en raw y en processed. Nuestro lector conserva esa huella |
| P2-01 | **Hecho.** ClickHouse Cloud configurado y cargado, con los usuarios `escudo_carga`, `escudo_backend` y `escudo_lectura` ([clickhouse.md](clickhouse.md)). El host y las contraseñas se entregan por privado |
| P2-10 | **Hecho.** Consultas para tableros y video en [clickhouse.md](clickhouse.md), probadas en Cloud con `escudo_lectura` |
| P2-09 | «Servicios de transporte» no tiene precios unitarios comparables en TVEC: siempre EVIDENCIA_INSUFICIENTE (documentado en `config/homologacion_productos.json`) |
| P2-03 | Listo para ejecutar cuando exista el Preview: `python -m scripts.probar_preview --base https://<preview>` prueba `/api/py/salud`, `/evaluar/precio` y `/facturas/extraer`, exige JSON (no la página HTML) y mide el arranque en frío contra 8 s. Validado en local |
| P2-06 | Sigue abierto. P2-06: el parquet contiene NIT y nombres reales y no se versiona; se regenera con `python -m scripts.entrenar_modelos` |

