# Adenda obligatoria · Backend (Persona 1)

Rama de trabajo: `backend/adenda`, creada desde `integracion/escudo-final` @ d8d70c3. **Solo local:** no se ha hecho push
(un push despliega un Preview en Vercel). No se ha escrito en Neon y no hay despliegues.

**Criterio de trabajo:** se reutilizó lo existente (motor, bloqueo transaccional por emergencia, almacenamiento
documental, extractor de Persona 2, outbox). Solo se agregaron los controles que faltaban.

## 1. Resumen de cambios

| Punto | Ya existía (verificado con pruebas) | Agregado en esta rama |
|---|---|---|
| 1. Motor dinámico | Aportes habilitados, retiros, asignado acumulado (incluye lo pagado, sin doble descuento), recálculo inmediato de topes, `RUBRO_EXCEDIDO`, compromisos conservados, redistribución con `SUMA_DISTINTA_100`, autorización, justificación, valores anterior y nuevo y auditoría | `DISTRIBUCION_INVALIDA`: una distribución preliminar (< 100 % o sin exactamente una reserva) se puede guardar, pero no habilita asignaciones (`evaluacion.ts`, `finalDistribution`) |
| 2. Cupo progresivo | Cupo inicial reducido y configurable (`CUPO_PORCENTAJE_INICIAL`, `CUPO_DIAS_TARDIA`, `CUPO_FACTOR_INCREMENTO`), incremento por entrega validada hasta el objetivo, auditoría `CUPO_INCREMENTADO`, P2-04 | Guarda explícita: una misma constancia (`recibido_id`) nunca incrementa dos veces. Evidencia completa en cada incremento (cantidad, precio, usuario, justificación, factor y política). Clasificación separada del proveedor en `GET /api/proveedores`. Pruebas de concurrencia e idempotencia |
| 3. Facturación inteligente | Extractor de Persona 2 sin segundo OCR, huella SHA-256, CUFE, NIT, número, fecha, correcciones, control dual, duplicidad global, límites acumulados, DIAN simulada y rotulada | Migración **007** `extracciones_factura` (evidencia inmutable). Detección de varias líneas, total del documento frente al valor registrado con homologación de impuestos, coherencia subtotal + impuestos = total, moneda, y señal estadística de sobrecosto por línea (revisión, sin bloqueo) |
| 4. Compuerta de pago | Proveedor válido, asignación vigente, factura validada, recibido validado, pago parcial por lo recibido menos lo pagado, respaldo financiero, alertas bloqueantes, rol COORDINADOR, idempotencia, `es_simulado` obligatorio | `CONCILIACION_INCONSISTENTE`. Las alertas estadísticas se informan aparte (`alertas_estadisticas`) de los motivos obligatorios. Prueba: un rubro agotado para compras nuevas no bloquea el pago de una obligación existente |
| 5. Impacto monetario | — (Persona 2 lo calcula en ClickHouse) | `GET /api/impacto`: consulta transaccional por obligación única |
| 6. Protección de datos | Roles, control dual, soportes por actor, huellas de usuario (P2-08) | El NIT del proveedor que viajaba anidado en los eventos de solicitud sale como `nit_huella` (HMAC con sal). Revisión en §5 |
| 7. Endpoints | Todas las rutas pedidas existen | Solo `GET /api/impacto`. Los demás cambios agregan campos y no rompen el frontend |

## 2. Contratos nuevos o ampliados (para Persona 3)

### `GET /api/impacto?emergencia_id=…` (COORDINADOR, REVISOR, AUDITOR; ACTOR recibe 403)

Lectura con la instantánea REPEATABLE READ de solo lectura que usan todos los GET.

```json
{
  "emergencia_id": "…", "moneda": "COP", "fuente": "POSTGRESQL_TRANSACCIONAL", "unidad_conteo": "OBLIGACION_UNICA",
  "asignado":  { "vigente": {"valor":"15000000.00","n":1}, "con_proveedor_validado": {…}, "en_rubro_aprobado": {…} },
  "facturado": { "validado": {…}, "respaldado_por_recibido_validado": {…} },
  "pagado":    { "total": {…}, "con_controles_cumplidos": {…}, "simulado": true },
  "control":   { "observado": {…}, "retenido": {…}, "bloqueado": {…} },
  "ahorro_efectivo": { "valor": "3000000.00", "n": 1, "criterio": "…",
                       "detalle": [{ "tipo": "PAGO_EN_EXCESO_EVITADO", "valor": "3000000.00", "evidencia_id": "…" }] },
  "recuperado": { "valor": null, "n": 0, "estado": "NO_DISPONIBLE", "motivo": "…" }
}
```

| Indicador | Fórmula (PostgreSQL) | Unidad de conteo |
|---|---|---|
| `asignado.vigente` | Σ (aprobado − cancelado) de asignaciones no canceladas | asignación |
| `con_proveedor_validado` | Ídem, con proveedor VALIDADO y sin inhabilidad hoy | asignación |
| `en_rubro_aprobado` | Ídem, en un rubro activo distinto de la reserva | asignación |
| `facturado.validado` | Σ facturas VALIDADAS | factura |
| `respaldado_por_recibido_validado` | Σ min(factura, recibido validado × precio) por factura validada | factura |
| `pagado.total` / `con_controles_cumplidos` | Σ pagos CONFIRMADOS / solo los que pasaron la compuerta (tienen su cálculo de disponible) | asignación |
| `control.observado` | Solicitudes ASIGNADAS con un aviso (efecto AVISO, riesgo MEDIO o hallazgo sin revisión obligatoria) | solicitud |
| `control.retenido` | Solicitudes en REVISION + saldo por pagar de facturas con alerta bloqueante abierta | solicitud o factura |
| `control.bloqueado` | Compras bloqueadas o rechazadas (una vez por compra aunque se reintente), facturas bloqueadas (una vez por huella) y pagos bloqueados (mayor monto por factura) | obligación |
| `ahorro_efectivo` | Solo con evidencia (criterio de Persona 2): doble facturación evitada, pago en exceso evitado y sobreprecio evitado sobre el **límite** del modelo | evidencia |
| `recuperado` | `null` / NO_DISPONIBLE: no existe un proceso de recuperación | — |

**Bloqueado no es ahorro.** Una operación con varias alertas cuenta una vez. Asignado, facturado y pagado no se mezclan.

### Cambios aditivos en rutas existentes

| Ruta | Cambio |
|---|---|
| `POST /api/asignaciones`, `/evaluar` | Nuevo motivo `DISTRIBUCION_INVALIDA` |
| `GET /api/proveedores` | `clasificacion: { categorias: [NUEVO_EN_EMERGENCIA, HISTORIAL_INSUFICIENTE, ANOMALIA_ESTADISTICA, VALIDACION_DOCUMENTAL_PENDIENTE, DOCUMENTALMENTE_INVALIDO, INHABILIDAD_CONFIRMADA], puede_operar }`, además de `cupo_reducido`, `cupo_objetivo`, `motivos_cupo_reducido` e `incrementos_cupo` (lista en orden: `recibido_id`, `factura_id`, `cantidad_recibida`, `valor_entregado`, `cupo_anterior`, `cupo_nuevo`, `cupo_objetivo`, `fecha`, `politica`; sin usuario ni justificación, que quedan en la auditoría) |
| `POST /api/recibidos/validar` | `cupo` agrega `cantidad_recibida`, `precio_unitario`, `factor_incremento`, `usuario_id` y `justificacion` |
| `POST /api/facturas` | `senales_estadisticas`; nuevas observaciones `FACTURA_MULTILINEA`, `TOTAL_EXTRAIDO_DISTINTO`, `TOTALES_INCONSISTENTES` y `MONEDA_DISTINTA` (estado REVISION). Con `ML_API_URL` configurada, el servidor extrae siempre el soporte; `extraccion_asistida` sigue indicando si el usuario partió de la extracción |
| `POST /api/pagos/evaluar`, `/api/pagos` | `alertas_estadisticas` (separadas de `motivos`), `aviso` de pago simulado y nuevo motivo `CONCILIACION_INCONSISTENTE` |

### Reglas monetarias de la factura (adenda 3)

El precio aprobado de la asignación es el **valor final por unidad**, porque eso es lo que compromete el presupuesto.
El valor registrado (cantidad × precio) se compara con el **total a pagar** del documento, nunca con el subtotal antes
de impuestos. La evidencia guarda ambos precios unitarios: el final y el anterior a impuestos (`homologacion`). La
tolerancia es de 1 peso por redondeo, igual que el extractor. La unidad del documento (`unitCode`) se guarda como
evidencia; la cantidad se registra en la unidad del catálogo de la asignación (ver pendientes).

## 3. Migración 007

`database/migrations/007_extraccion_facturas.sql` crea la tabla `escudo.extracciones_factura`:

- **Contenido:** lo extraído (campos con confianza y fuente, todas las líneas, comparación de precios), lo registrado,
  las correcciones, los controles, el usuario y la fecha.
- **Vínculos:** `factura_id` único, documento y huella.
- **Inmutabilidad:** un disparador impide UPDATE, DELETE y TRUNCATE.

**Dónde está aplicada:** solo en las bases locales `escudo_test` y `escudo_dev` (puerto 5433). **No** se ha aplicado
en Neon: requiere autorización.

El rol de solo lectura `escudo_analitica` **no** tiene acceso a la tabla. Es intencional: contiene NIT y valores del
documento.

## 4. Matriz de los 20 criterios

Pruebas ejecutadas el 2026-12-13 sobre `backend/adenda`:
- Vitest 154/154 (PostgreSQL real `escudo_test`, 5433).
- pytest 105 aprobadas y 8 omitidas.
- Demo HTTP 24/24 sobre `escudo_dev`.

El informe de caja negra de Persona 2 (`docs/aceptacion.md`, 20/20) se generó antes de esta rama. Su nueva corrida
local sobre `escudo_dev` cumplió los criterios 1–4 y 10–12, y se detuvo en el 9 por el estado acumulado de la base:
al rubro AGUA de la emergencia semilla le quedan 1,5 M y el criterio pide 15 M (`RUBRO_INSUFICIENTE`). Por eso
quedan sin ejecutar 13–20 en esa corrida. No es una regresión: el motivo no es el control nuevo. Requiere una base
recién sembrada.

| # | Criterio | Funcionalidad | Archivo responsable | Endpoint | Prueba ejecutada | Resultado | Evidencia | Pendiente | Responsable |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Registrar y validar proveedor | Inscripción, RUES simulado, control dual | `services/proveedores.ts` | `/api/proveedores`, `/validar` | motor-postgres «C4.1» | ✅ | Vitest + aceptación P2 (criterio 1 en esta rama) | — | P1 |
| 2 | Proveedor nuevo en la emergencia | Inscripción abierta durante la emergencia | `proveedores.ts` | `/api/proveedores` | cupo-progresivo «adenda 2»; adenda «misma entrega…» | ✅ | Clasificación `NUEVO_EN_EMERGENCIA`, sin alerta de fraude | — | P1 |
| 3 | Cupo inicial reducido | `quotaPolicy` configurable | `proveedores.ts` | `/api/proveedores/validar` | cupo-progresivo «sin historial…» | ✅ | 20 M → 10 M; motivos | — | P1/P2 |
| 4 | Incremento tras entrega validada | `raiseQuota`, guarda por recibido | `recibidos.ts` | `/api/recibidos/validar` | cupo-progresivo; adenda «la misma entrega…»; concurrencia «adenda 2» ×2 | ✅ | 10 M → 10,9 M; doble validación: un solo incremento; dos concurrentes: 20 → 26 → 32 M | — | P1 |
| 5 | Rubros con porcentajes y topes | Topes por porcentaje y piso | `rubros.ts`, `presupuesto.ts` | `/api/rubros` | budget «registra emergencia…», «15–18» | ✅ | Vistas = servicio | — | P1 |
| 6 | Aumentar presupuesto y recalcular | Aporte habilitado | `aportes.ts` | `/api/aportes/*` | budget «8–9» | ✅ | `presupuesto_total` recalculado al habilitar (1.000 M) | — | P1 |
| 7 | Reducir y detectar excedidos | Retiro inevitable, `RUBRO_EXCEDIDO`, compromisos conservados | `aportes.ts`, `evaluacion.ts` | `/api/aportes/retirar` | budget «10–12,14», «13» | ✅ | Déficit, alertas, congelación | — | P1 |
| 8 | Redistribuir con auditoría | Simular y confirmar; exactamente 100 %; distribución final obligatoria | `rubros.ts`, `evaluacion.ts` | `/api/rubros/simular`, `/reasignar` | budget «15–18»; cupo-progresivo «adenda 1»; adenda «distribución preliminar…» | ✅ | `SUMA_DISTINTA_100`, `DISTRIBUCION_INVALIDA`, `TOPES_MODIFICADOS` con valor anterior y nuevo | — | P1 |
| 9 | Asignación válida | Reserva transaccional | `asignaciones.ts` | `/api/asignaciones` | budget «20–21»; concurrencia «32» (doble asignación) | ✅ | Una sola fuente y una sola asignación con la misma clave | Aceptación P2: base recién sembrada | P1 |
| 10 | Bloqueo por falta de cupo | `CUPO_PROVEEDOR_INSUFICIENTE` | `evaluacion.ts` | `/api/asignaciones` | budget «23–28» | ✅ | Bloqueo con evidencia | — | P1 |
| 11 | Sobrecosto antes de asignar | Modelo 1 → revisión | `motor.ts`, `integrations/ml.ts` | `/api/asignaciones/evaluar` | motor «33 y 37», «C4» | ✅ | Revisión sin consumir presupuesto | — | P1/P2 |
| 12 | Proveedor atípico a revisión | Modelo 2 → revisión | `motor.ts` | `/api/asignaciones` | motor «34», «35», «36» | ✅ | Nunca NORMAL sin evidencia | — | P1/P2 |
| 13 | Registrar factura | Soporte, huella, extracción y evidencia inmutable | `facturas.ts`, migración 007 | `/api/facturas`, `/validar` | documental «1», «11c»; adenda «varias líneas…», «señal estadística…» y controles puros | ✅ | `extracciones_factura` con lo original, lo corregido, el usuario y la fecha | Persona 2: moneda en el extractor | P1/P2 |
| 14 | Duplicada entre actores | CUFE, emisor + número y huella, globales | `facturas.ts` | `/api/facturas` | documental «7», «8–9», «10»; concurrencia «25» | ✅ | 409 sin revelar la original | — | P1 |
| 15 | Facturado frente a asignado | Límites acumulados, total homologado | `facturas.ts`, `conciliacion.ts` | `/api/facturas/evaluar`, `/api/conciliacion` | documental «2», «3», «6»; concurrencia «24» | ✅ | `MONTO_EXCEDIDO`, `CANTIDAD_EXCEDIDA`, `TOTAL_EXTRAIDO_DISTINTO` | — | P1 |
| 16 | Constancia de recibido | Soporte y control dual | `recibidos.ts` | `/api/recibidos`, `/validar` | documental «13», «14», «15–16», «17»; concurrencia «26» | ✅ | Validación documental, no inspección física | — | P1 |
| 17 | No pagar lo no recibido | Disponible = recibido validado − pagado | `pagos.ts`, `conciliacion.ts` | `/api/pagos/evaluar`, `/api/pagos` | documental «20–21», «19» | ✅ | `SIN_RECIBIDO_VALIDADO`, `MONTO_EXCEDE_DISPONIBLE` | — | P1 |
| 18 | Pago simulado solo si todo cumple | Compuerta obligatoria | `pagos.ts` | `/api/pagos` | documental «18», «22», «23»; concurrencia «27», «29», «30»; adenda «proveedor inhabilitado…», «rubro agotado…» | ✅ | `es_simulado=true`; sin transferencias reales | — | P1 |
| 19 | Cuadre por rubro | Vistas y servicio | `presupuesto.ts`, `necesidades.ts` | `/api/presupuesto`, `/api/rubros`, `/api/dashboard` | budget «1–7»; fase-c-p1 «43»; adenda «indicadores…» | ✅ | Sin doble conteo | — | P1 |
| 20 | Auditoría completa | Auditoría inmutable, AUDITOR de solo lectura | `auditoria.ts` | `/api/auditoria` | budget «43–44», «AUDITOR» | ✅ | Escritura del AUDITOR → 403 | — | P1 |

## 5. Protección de datos (Ley 1581 de 2012): revisión

| Control | Quién lo provee | Estado y evidencia |
|---|---|---|
| Acceso por rol y por actor | Nosotras | `authorize` en cada servicio; el ACTOR solo ve lo suyo (documental «31», budget «41–42»); `/api/impacto` niega al ACTOR |
| Permisos por emergencia | Nosotras | Cada consulta filtra por `emergencia_id`; el modo demo no opera emergencias reales (budget «47») |
| Minimización en eventos analíticos | Nosotras | Usuarios → `*_huella` (P2-08). **Nuevo:** NIT → `nit_huella`. Antes de esta rama, 79 de 348 eventos locales llevaban el NIT anidado en la señal del Modelo 2. Sin bytes de documentos ni justificaciones de texto en el incremento de cupo |
| Protección de documentos | Nosotras | Bytes en `documentos` (PostgreSQL), acceso por rol y actor, huella única, solo metadatos en la auditoría |
| Cifrado en tránsito | Proveedores y nosotras | Vercel sirve HTTPS. El cliente exige `sslmode=require` o `verify-full` hacia Neon (`db/postgres.ts`). Cookie `secure` y `httpOnly` fuera de localhost (`http.ts`). ClickHouse Cloud por HTTPS |
| Cifrado en reposo | Proveedores | **No verificado por nosotras.** Neon y ClickHouse Cloud lo declaran en su documentación, pero no hay evidencia en este repositorio. No se cifra a nivel de columna |
| Auditoría | Nosotras | Tabla `auditoria` y evidencia de extracción con disparador de solo anexar |
| Separación público / privado | Nosotras y Persona 2 | Rol `escudo_analitica` sin acceso a usuarios, auditoría, outbox, documentos ni `extracciones_factura` |
| Consentimiento, finalidad y base legal | Entidad operadora | No implementado en el MVP: requiere la política de tratamiento de la entidad |
| Retención y supresión | Entidad operadora | Propuesta en `docs/proteccion_datos.md` §3. No hay borrado automático |

**Limitaciones del MVP:**
- Los soportes viven en PostgreSQL y no en almacenamiento de objetos.
- No hay cifrado por columna.
- No hay gestión de consentimientos ni flujo de derechos de titulares.
- La DIAN y el RUES son simulados.
- **No** se declara cumplimiento legal integral.

## 6. Pendientes y dependencias

| Quién | Qué |
|---|---|
| Usuaria (autorización) | Push de `backend/adenda` (despliega un Preview), aplicar la migración 007 en Neon development, merge a `integracion/escudo-final` y después a `main` |
| Persona 2 | Extraer `DocumentCurrencyCode` como `moneda` en `/facturas/extraer` (el backend ya lo valida si llega). Tabla de homologación de unidades UBL (`unitCode`) frente a la unidad del catálogo. Revisar en `indicadores.py`: `valor_bloqueado_cop` suma todos los `intentos_bloqueados`, incluidos los reintentos, y el filtro `SEVERO` usa `precio_estado`, que en la evaluación guardada vale `ATIPICO` (`RIESGO_ALTO` y `CRITICO` están en `senales`). El backend cuenta por obligación única: alinear fórmulas. Aceptar `nit_huella` del backend en `minimizar` |
| Persona 3 | Consumir `GET /api/impacto` (contrato en §2). Mostrar `clasificacion` del proveedor, `senales_estadisticas` de la factura y `alertas_estadisticas` del pago, separadas de los motivos obligatorios. Mostrar «recuperado: no disponible» |
| Equipo | Repetir la aceptación de Persona 2 sobre una base recién sembrada |
