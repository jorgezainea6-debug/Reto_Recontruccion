# Acuerdo de integración · Persona 1 (backend) ↔ Persona 2 (datos y ML)

**Estado:** propuesta de Persona 2 para cerrar con Persona 1. Marca ✅ o comenta cada punto de la sección 8.
Se basa en la rama `Backper1` (`docs/CONTRATOS_INTEGRACION.md`, `src/server/services/evaluacion.ts`, migraciones
001–002) y en la rama `parte_analitica`.

## 1. Disponible hoy (rama `parte_analitica`)

| Recurso | Dónde | Estado |
|---|---|---|
| `evaluar_precio` (Modelo 1: IQR + Gradient Boosting cuantílico) | `POST /api/py/evaluar/precio` | ✅ Probado con los 10 productos del seed |
| `evaluar_proveedor` (Modelo 2: Isolation Forest) | `GET /api/py/evaluar/proveedor/{nit}?fecha_corte=` | ✅ Probado con `DEMO-P-1…20` |
| Umbrales y traducción estado → efecto (`NINGUNO`, `AVISO`, `REVISION`) | `config/policies.json` | ✅ Versión `2026-12-12` |
| Homologación del catálogo `DEMO-PROD-1…10` | `config/homologacion_productos.json` | ✅ Propuesta (confirmar sección 8) |
| ClickHouse: 9 `raw_*`, 7 `processed_*`, 6 `results_*` | `python -m scripts.cargar_clickhouse --recrear` | ✅ Local; Cloud pendiente de credenciales |
| Contrato y ejemplos reales | [integracion.md](integracion.md) | ✅ |
| Consumidor de outbox | `python -m scripts.consumir_outbox` | ✅ Probado con eventos reales del backend (sección 6) |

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
| `raw_*` | `raw_secop_contratos`, `raw_secop_sanciones`, `raw_secop_cali`, `raw_tvec_items`, `raw_tvec_ordenes`, `raw_proveedores_registro`, `raw_rues`, `raw_dane_municipios`, `raw_ipc`, **`raw_eventos_outbox`** (nueva, sección 6) |
| `processed_*` | `processed_precios`, `processed_referencia_precios`, `processed_contratos`, `processed_sanciones`, `processed_proveedores`, `processed_municipios`, `processed_ipc`; del backend: **`processed_solicitudes`**, **`processed_asignaciones`**, **`processed_recibidos`**, **`processed_necesidades`**, **`processed_dim_proveedores`**, **`processed_dim_municipios`**, **`processed_dim_productos`**, **`processed_dim_rubros`** |
| `results_*` | `results_precios_cali`, `results_proveedores`, `results_metricas`, `results_indicadores_region`, `results_distribucion_precios`, `results_impacto`; nuevas: **`results_cobertura`**, **`results_equidad`** |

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

## 6. Consumidor de outbox (implementado por Persona 2)

**Estado:** implementado y probado con **eventos reales de `Backper1`**. Se levantó la rama en una base local
`escudo_dev` con sus propios `db:migrate`, `db:seed` y `db:verify`; los conteos coincidieron. Con su API se generaron
13 eventos de 9 tipos: evaluaciones, asignaciones, reserva rechazada, cancelación parcial y aportes.

- **Resultado:** 13/13 procesados con `intentos = 1`. Una reentrega simulada de 5 eventos dejó 13 filas con `FINAL`.
- **Pruebas** (`tests/test_outbox.py`): 3 consumidores en paralelo procesan 1.000 eventos sin duplicar; con ClickHouse
  caído los eventos pasan a ERROR, se reintentan hasta `--max-intentos` y luego se recuperan.

```bash
python -m scripts.consumir_outbox              # una pasada: drena la cola y recalcula indicadores
python -m scripts.consumir_outbox --bucle 60   # cada 60 s
python -m scripts.consumir_outbox --estado     # PENDIENTE / PROCESADO / ERROR / ERROR_AGOTADO
```

Requiere `OUTBOX_DATABASE_URL`: la URL **directa** de su base. Pide un rol con `SELECT` en el esquema `escudo` y
`UPDATE` solo en `escudo.outbox`.

**Cómo funciona:**

1. En PostgreSQL: `SELECT … FROM escudo.outbox WHERE estado IN ('PENDIENTE','ERROR') AND intentos < 5 ORDER BY created_at LIMIT 500 FOR UPDATE SKIP LOCKED`.
2. Inserta en ClickHouse `raw_eventos_outbox`, una tabla `ReplacingMergeTree` con `ORDER BY event_id`. Si un evento
   llega dos veces, se colapsa. Las consultas usan `FINAL` o `argMax`.
3. Si el insert fue exitoso: `estado = 'PROCESADO'` y `processed_at = now()`, en la misma transacción del paso 1.
   Si falló: `intentos + 1`, `ultimo_error` y `estado = 'ERROR'`.
4. La entrega es *al menos una vez* y la deduplicación por `event_id` la hace idempotente.
5. Se descartan del payload analítico credenciales, soportes y datos personales; `usuario_id` se guarda con huella.
6. Se filtra `es_demo` en todo informe real o entrenamiento.

**Eventos para los indicadores:**

| Indicador | Ya existen | Solicitud de eventos nuevos (payload mínimo) |
|---|---|---|
| Cobertura = recibido validado / necesidad, por municipio, producto y periodo | `ASIGNACION_CREADA`, `ASIGNACION_CANCELADA` | `NECESIDAD_REGISTRADA` y `NECESIDAD_ACTUALIZADA` (`necesidad_id, municipio_id, rubro_id, producto_id, periodo_inicio, periodo_fin, cantidad_necesaria, urgencia, nivel_afectacion`) · `RECIBIDO_REGISTRADO` y `RECIBIDO_VALIDADO` (`recibido_id, asignacion_id, necesidad_id, cantidad_recibida, validado`) |
| Equidad: asignado por habitante frente a vulnerabilidad; tasa de alertas y bloqueos por tamaño de proveedor y por municipio | `SOLICITUD_EVALUADA`, `SOLICITUD_BLOQUEADA`, `SOLICITUD_RETENIDA`, `ASIGNACION_CREADA` | Agregar a `SOLICITUD_EVALUADA` el campo `senales_modelos: [{origen, estado, efecto, version_modelo}]` · `ALERTA_CREADA` y `ALERTA_CERRADA` (`alerta_id, solicitud_id, tipo, severidad`) · `REVISION_RESUELTA` (`solicitud_id, resultado, tiempo_resolucion_min`) |
| Control de pagos | — | `FACTURA_REGISTRADA` (`factura_id, asignacion_id, monto, cufe_duplicado`) · `PAGO_REGISTRADO` (`pago_id, asignacion_id, monto, es_simulado`) |

**Lo que ya calcula el consumidor** (`results_cobertura`, `results_equidad`):

- **Cobertura:** el estado actual se lee directamente de PostgreSQL (necesidades, asignaciones, recibidos), en
  solo lectura y con una instantánea consistente. Por eso **ya funciona con su seed**, sin esperar eventos nuevos.
  Sigue su regla: primero suma los recibidos VALIDADOS por asignación y después por necesidad; las cancelaciones
  parciales reducen la cantidad asignada.
- **Equidad** (formato largo `dimension, grupo, indicador, valor, n`):
  - por municipio: cobertura media, cobertura ponderada por urgencia, necesidades urgentes sin asignar, asignado
    vigente y % de solicitudes bloqueadas;
  - por tamaño de proveedor y por nivel del Modelo 2: asignado y % de bloqueadas;
  - globales: dispersión de cobertura entre municipios, brecha máxima–mínima, correlación urgencia–cobertura.
  - Con códigos DIVIPOLA reales agrega asignado por habitante e IPM del DANE.
- **Hallazgo con su seed:** el proveedor `DEMO-P-16` (perfil `ATIPICO_SINTETICO`, Modelo 2 = ALTO) recibió una
  asignación sin revisión porque el motor aún no llama a los modelos. Es justo el caso que resuelve la integración
  de la sección 5.

Los eventos nuevos de la tabla anterior siguen siendo útiles: dan el **historial** (cuándo se cubrió cada necesidad)
y `REVISION_RESUELTA` da la etiqueta para medir la precisión de los modelos.

`REVISION_RESUELTA` es clave a futuro: es la **única etiqueta real** («la revisión confirmó o descartó») para medir la
precisión de los modelos. El tamaño del proveedor y la población del municipio no tienen que viajar en el evento: el
consumidor sincroniza a diario `proveedores (id, huella NIT, tamano)` y `municipios`.

## 7. Plan de unión de ramas

- `Backper1` y `parte_analitica` solo comparten `.env.example`, `.gitignore` y `README.md`: conflictos menores.
- **Orden propuesto:** primero `Backper1` → `main`, después `parte_analitica` → `main`. Los conflictos los resuelve
  Persona 2.
- Tras la unión, **el backend TS es la fuente de verdad transaccional**. En Python quedan solo los modelos y la
  analítica. El simulador `POST /api/py/asignaciones/simular` y `sql/postgres/` (esquema `public`) quedan como
  laboratorio y se marcan como obsoletos para no confundirlos con el motor real.

## 8. Decisiones para cerrar (Persona 1)

- [ ] Nombres de ClickHouse de la sección 3 (congelar).
- [ ] Mapeo a `controles_estadisticos`, `riesgo_integral`, `estado` y `alertas` de la sección 4.
- [ ] Si la analítica no responde: ¿`AVISO` (propuesta) o `REVISION`?
- [ ] Integración por HTTP antes del bloqueo (sección 5) y la variable `ANALITICA_URL`.
- [ ] Presentaciones de la homologación: botella de agua de 600 ml; carpas familiares o tipo kiosco.
- [ ] Ajustar los precios del seed a rangos realistas y crear un caso inflado a propósito.
- [ ] Eventos nuevos de la sección 6 y el campo `senales_modelos` en `SOLICITUD_EVALUADA`.
- [ ] Opcional: homologar `D0001`–`D0008` con municipios reales de Cali y el Valle para usar referencias locales.
- [ ] Orden de unión de ramas (sección 7).
