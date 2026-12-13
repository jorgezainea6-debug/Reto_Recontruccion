# Motor presupuestal de ESCUDO · Fase B

Este documento describe cómo se calculan los saldos, cómo se protegen frente a la concurrencia y qué controles quedan pendientes. Los endpoints se describen en [API.md](API.md). El modelo de tablas de la Fase A está en [MODELO_DATOS.md](MODELO_DATOS.md).

## Fuente de verdad

Los saldos **no se almacenan**. Se derivan en cada consulta de las vistas de PostgreSQL, de modo que no pueden desincronizarse.

| Vista | Qué calcula |
|---|---|
| `escudo.v_financiacion` (nueva en 002) | Neto de cada aporte (`monto - monto_retirado` si está HABILITADO, 0 en otro caso) y lo comprometido con ese aporte por asignaciones vigentes |
| `escudo.v_presupuesto_rubros` | Tope, asignado, pagado, saldo firmado, déficit y estado por rubro |
| `escudo.v_presupuesto_emergencia` | Agregados de la emergencia |
| `escudo.v_saldo_actores` | Habilitado, asignado y saldo por actor y emergencia |
| `escudo.v_cupo_proveedores` | Cupo autorizado menos asignado por proveedor y emergencia (Fase A, sin cambios) |

[presupuesto.ts](../src/server/services/presupuesto.ts) relee las vistas y repite el cálculo con `decimal.js`. Las pruebas comprueban que ambas versiones coinciden.

## Fórmulas

```
B                      = Σ (monto - monto_retirado) de aportes HABILITADOS
tope(r)                = trunc₂(B × porcentaje_maximo(r) / 100)           (0 si el rubro está inactivo)
asignado_acumulado(r)  = Σ (monto_aprobado - monto_cancelado) de sus asignaciones
pagado(r)              = Σ pagos confirmados
comprometido_pendiente = asignado_acumulado - pagado
saldo(r)               = tope(r) - asignado_acumulado(r)                   (con signo)
deficit(r)             = max(0, -saldo(r))
```

Los pagos **siguen dentro** del asignado acumulado. Pagar no libera ni descuenta un segundo monto.

### Estados de rubro

| Estado | Condición |
|---|---|
| ABIERTO | saldo > 0 |
| LLENO | saldo = 0 |
| EXCEDIDO | saldo < 0 |
| RESERVADO | rubro de contingencia (`es_reserva`). No es operativo. |
| INACTIVO | `activo = false`. Tope 0. |

`disponible(r)` vale `saldo(r)` solo si el estado es ABIERTO y 0 en cualquier otro caso. Nunca es negativo.

### Agregados de la emergencia

```
saldo_global          = B - Σ asignado_acumulado
reserva_contingencia  = max(0, saldo del rubro de reserva)
saldo_no_distribuido  = max(0, B - Σ topes)          (incluye el residuo de truncar topes)
saldo_operativo_neto  = saldo_global - reserva_contingencia - saldo_no_distribuido   (con signo)
disponible_operativo  = max(0, min(saldo_operativo_neto, saldo_global, Σ disponible de rubros ABIERTOS))
deficit_global        = max(0, -saldo_global)
deficit_por_rubro     = Σ deficit(r)
```

Los déficits de un rubro no se compensan con saldos positivos de otros: `deficit_por_rubro` se reporta por separado y un rubro EXCEDIDO bloquea sus propias compras aunque el total global sea positivo.

### Cuadre del escenario inicial (COP)

| Concepto | Valor |
|---|---:|
| presupuesto_total (B) | 1.000.000.000,00 |
| asignado_acumulado | 720.000.000,00 |
| pagado | 600.000.000,00 |
| comprometido_pendiente | 120.000.000,00 |
| saldo_global | 280.000.000,00 |
| reserva_contingencia | 50.000.000,00 |
| saldo_no_distribuido | 0,00 |
| saldo_operativo_neto | 230.000.000,00 |
| disponible_operativo | 230.000.000,00 |

## Unidades y redondeo

- Moneda única: COP. PostgreSQL usa `NUMERIC(20,2)` para dinero. TypeScript usa `decimal.js` con 64 dígitos de precisión. No se usa `Number` ni `parseFloat` en decisiones financieras.
- JSON: dinero como cadena con 2 decimales (`"15000000.00"`). Porcentajes, cantidades y precios unitarios con 4 decimales (`"30.0000"`).
- **Topes**: se truncan a centavos hacia abajo (`ROUND_DOWN` / `trunc(…, 2)`). El residuo queda en `saldo_no_distribuido`, que no habilita compras.
- **Monto de una solicitud**: `cantidad × precio_unitario`, calculado en el backend y redondeado a centavos con `ROUND_HALF_UP`. El frontend no envía el total.
- **Pisos mínimos** (`rubros.piso_minimo`): son **valores en COP**, no porcentajes, según `NUMERIC(20,2)` en 001. Un cambio de porcentajes no puede bajar el tope de un rubro por debajo de su piso.

## Contingencia

- Toda emergencia nueva se crea con el rubro `RESERVA` al 5 % (`es_reserva = true`).
- Ninguna solicitud puede imputarse a la reserva (`RUBRO_CONTINGENCIA`).
- Para usar esos recursos, el coordinador reasigna porcentajes de la reserva a un rubro operativo mediante `/api/rubros/simular` y `/api/rubros/reasignar`.
- Σ porcentajes = 100 % exactamente (adenda de Persona 2: si suma menos, `SUMA_DISTINTA_100`; si suma más, `PORCENTAJE_EXCESIVO`) y debe existir exactamente un rubro de reserva activo. No se puede aumentar la reserva por encima del saldo global.
- Mientras una emergencia nueva no tiene rubros operativos, todo el presupuesto queda en `saldo_no_distribuido` y `disponible_operativo = 0`.

## Aportes

```
PROMETIDO ──verificar──► VERIFICADO ──habilitar──► HABILITADO ──retiro total──► RETIRADO
    │                        │                          └──retiro parcial──► HABILITADO (monto_retirado += x)
    └──rechazar──────────────┴──► RECHAZADO
```

- Solo HABILITADO suma a B. Registrar o verificar no cambia los topes.
- Para verificar se requiere `referencia_soporte`. Para habilitar se requiere además `verificado_por`.
- RECHAZADO y RETIRADO son estados finales: el sistema no ofrece una transición de reactivación.
- El monto original nunca se sobrescribe. Los retiros acumulan `monto_retirado` (columna nueva en 002, con `CHECK 0 ≤ monto_retirado ≤ monto`). Cada cambio deja un movimiento con valor anterior y nuevo.
- Cada habilitación o retiro recalcula y audita los topes (`TOPES_MODIFICADOS`) en la misma transacción.

### Retiros

| Tipo | Regla |
|---|---|
| `VOLUNTARIO` | Se rechaza (`RETIRO_COMPROMETE_OBLIGACIONES`) si crea o agrava cualquier déficit: global, de rubro, de piso, de destino restringido, de actor o de aporte. Revierte toda la transacción. |
| `INEVITABLE` | El coordinador lo registra con soporte y justificación aunque cree déficits. No se borran asignaciones. Se abren alertas `ALTA` (`DEFICIT_GLOBAL`, `RUBRO_EXCEDIDO`, `PISO_INCUMPLIDO`, `DESTINO_INSUFICIENTE`, `DEFICIT_ACTOR`, `DEFICIT_APORTE`) y se congelan las nuevas reservas afectadas. |

Ejemplo comprobado por las pruebas: reducir B a 800 M deja agua con tope 240 M frente a 280 M asignados (EXCEDIDO por 40 M) y logística con tope 40 M y 40 M asignados (LLENO).

## Reasignación de porcentajes

1. `simular` recibe el conjunto **completo** de rubros activos de la emergencia, sin duplicados ni rubros ajenos. Devuelve por rubro el porcentaje anterior y el propuesto, el tope anterior y el nuevo, el asignado vigente, el saldo resultante, el déficit, el estado resultante y las restricciones incumplidas. También devuelve una `version` (SHA-256 del estado leído). No escribe nada.
2. `reasignar` recibe la misma propuesta y la `version`. Bajo el bloqueo de la emergencia recalcula la simulación. Si cambió algo desde la simulación responde `SIMULACION_DESACTUALIZADA`. Si la propuesta incumple restricciones responde `REASIGNACION_INVALIDA` con el detalle.

Restricciones evaluadas: `PORCENTAJE_EXCESIVO`, `SUMA_DISTINTA_100`, `RESERVA_INVALIDA`, `RESERVA_SIN_COBERTURA`, `PISO_MINIMO`, `RESTRICCION_FINANCIACION` (el tope no puede quedar por debajo de los fondos destinados a ese rubro), `DEFICIT_AGRAVADO` y `DEFICIT_SIN_MEJORA`. Los porcentajes negativos o mayores que 100 se rechazan en la validación de entrada (422).

Una reasignación ordinaria no puede crear ni empeorar déficits. Si ya existen déficits, la propuesta debe mejorar al menos uno, sin agravar los demás. La regularización puede ser parcial: las alertas cubiertas se cierran (`DEFICIT_RESUELTO`) y las restantes siguen abiertas con el déficit actualizado.

## Restricciones de financiación

`aportes.restricciones_financiacion` (JSONB) acepta solo este formato:

```json
{}                                               // libre destinación
{ "es_demo": true }                              // libre destinación (marca del seed)
{ "rubro_id": "<uuid de un rubro operativo de la emergencia>" }
{ "municipio_id": "D0001" }                      // DIVIPOLA de 5 dígitos o código demo
{ "rubro_id": "<uuid>", "municipio_id": "D0001" }
```

Si llega cualquier otra clave, el registro se rechaza con `422 RESTRICCION_FINANCIACION`. Un aporte histórico con una restricción no reconocida **no** se trata como libre: se excluye del saldo financiable.

Trazabilidad: la tabla nueva `escudo.asignacion_aportes` registra qué aporte respalda cada asignación (`monto`, `liberado`). El motor consume primero los aportes más restringidos compatibles con el destino y después los libres, ordenados por fecha. Lo comprometido de cada aporte se descuenta en `v_financiacion`, así que el mismo recurso no se usa dos veces. La migración 002 vinculó las cinco asignaciones demo con su único aporte habilitado por actor.

Congelamiento: si algún aporte del actor tiene comprometido > neto (por un retiro inevitable), o lo comprometido no concilia con `v_saldo_actores`, el saldo financiable del actor es 0 y la evaluación devuelve `RESTRICCION_FINANCIACION` hasta regularizar.

## Evaluación preventiva

`límite_efectivo = min(disponible_operativo, disponible del rubro, saldo financiable del actor, cupo del proveedor)`

Se devuelven **todos** los motivos que apliquen:

| Código | Causa |
|---|---|
| EMERGENCIA_INACTIVA | La emergencia no está ACTIVA |
| ACTOR_NO_AUTORIZADO | Actor inexistente, inactivo, sin aportes en la emergencia o distinto del de la sesión |
| MONTO_INVALIDO | Cantidad o precio ≤ 0, o monto fuera de rango |
| RELACION_INVALIDA | Rubro, producto, municipio, necesidad o inscripción del proveedor incompatibles o de otra emergencia |
| RUBRO_CONTINGENCIA | Rubro de reserva |
| RUBRO_EXCEDIDO | El rubro ya tiene saldo negativo |
| RUBRO_INSUFICIENTE | Monto > disponible del rubro |
| PRESUPUESTO_GLOBAL_INSUFICIENTE | Monto > disponible_operativo |
| SALDO_ACTOR_INSUFICIENTE | Monto > saldo del actor en la emergencia |
| PROVEEDOR_NO_VALIDADO | Validación, existencia legal, RUT o beneficiarios finales incompletos |
| PROVEEDOR_INHABILITADO | Inhabilidad confirmada |
| CUPO_PROVEEDOR_INSUFICIENTE | Monto > cupo disponible en `proveedor_emergencia` |
| RESTRICCION_FINANCIACION | Fondos restringidos a otro destino o actor congelado |

Resultado:

| `estado` | Significado | ¿Reserva? |
|---|---|---|
| BLOQUEADA | Hay al menos un motivo | No |
| REVISION | Cumple la Fase B, pero los controles estadísticos están pendientes y no hay excepción demo | No (se retiene con alerta `CONTROLES_PENDIENTES`) |
| ELEGIBLE | Cumple la Fase B, `DEMO_MODE=true` y se envió `autorizar_demo: true` | Sí, en `POST /api/asignaciones` |

Toda respuesta incluye `controles_estadisticos: "NO_EVALUADOS"` y `riesgo_integral: "NO_EVALUADO"`. Un resultado `CUMPLE` significa solo que la solicitud pasa los controles presupuestales y documentales de la Fase B. **No** significa que el precio sea normal ni que el proveedor esté libre de anomalías.

## Concurrencia

Toda escritura pasa por `write()` en [operacion.ts](../src/server/services/operacion.ts):

```
BEGIN (READ COMMITTED)
SET LOCAL lock_timeout = '4s'; SET LOCAL statement_timeout = '12s'
SELECT … FROM escudo.emergencias WHERE id = $1 FOR UPDATE   ← bloqueo común
registro de idempotencia (escudo.operaciones)
relectura de saldos y estados dentro de la transacción
validación → inserciones/actualizaciones → auditoría → outbox
COMMIT
```

- Aportes, rubros, reasignaciones, reservas y cancelaciones toman el **mismo** bloqueo de la emergencia, así que se serializan entre sí aunque vengan de instancias Vercel distintas. No se usan mutex en memoria.
- Bloqueos secundarios siempre en orden: emergencia, después la fila afectada (`aportes` o `asignaciones`/`solicitudes`), después `asignacion_aportes` ordenado por `aporte_id`.
- No se llama a ClickHouse ni a ninguna API externa mientras se mantiene el bloqueo.
- Un `lock_timeout`, un deadlock o una falla de serialización (`55P03`, `40P01`, `40001`) se devuelve como `409 CONFLICTO_CONCURRENCIA`. El cliente debe reintentar **con la misma clave**.
- Cualquier error técnico revierte la transacción completa: asignación, respaldos, auditoría, movimientos y outbox.

Evidencia (prueba 31, dos conexiones independientes, 15 M cada una contra 20 M de saldo en agua): `outcomes: ["ASIGNADA","BLOQUEADA"]`, saldo final `5000000.00`, una sola asignación nueva. Las pruebas 33 a 35 cubren los dos órdenes de reasignación contra reserva y de retiro contra reserva.

## Idempotencia

- `escudo.operaciones` (nueva en 002) guarda `(emergencia_id, clave)` con `UNIQUE NULLS NOT DISTINCT`, una huella SHA-256 de `[usuario, tipo de operación, entrada normalizada]` y la respuesta confirmada.
- Misma clave con la misma huella: se devuelve la respuesta original sin volver a ejecutar.
- Misma clave con otra entrada u otro usuario: `409 CLAVE_REUTILIZADA`.
- Aplica a emergencias, actores, aportes y sus transiciones, retiros, rubros, reasignaciones, reservas y cancelaciones.
- Además, `solicitudes` tiene `UNIQUE (emergencia_id, clave_idempotencia)` y `asignaciones.solicitud_id` es `UNIQUE`: una solicitud tiene como máximo una asignación.
- Un reintento de una solicitud BLOQUEADA devuelve el mismo bloqueo. Para volver a intentar hace falta una clave nueva, que produce una evaluación nueva.

## Decisiones bloqueadas

Si una regla de negocio bloquea una reserva, la transacción **se confirma** con la evidencia y sin asignación:

- La solicitud queda en `escudo.solicitudes` con `estado = BLOQUEADA` (o `REVISION`) y `resultado_evaluacion`.
- Si la entrada no se puede guardar como solicitud (por ejemplo, un proveedor no inscrito, que viola una FK o el trigger de 001), queda en `escudo.intentos_bloqueados` (tabla nueva en 002).
- Se crea una alerta `PRESUPUESTO` (o `CONTROLES_PENDIENTES`), los registros de auditoría `SOLICITUD_EVALUADA` y `SOLICITUD_BLOQUEADA` (o `SOLICITUD_RETENIDA`) y sus eventos outbox.
- Después de confirmar, la API responde `409 RESERVA_RECHAZADA` con la decisión en `details`.

## Cancelaciones

- Total o parcial (`monto` opcional). Solo sobre asignaciones `VIGENTE` o `PARCIALMENTE_CANCELADA`.
- Se rechaza con `OBLIGACION_DOCUMENTAL` si la asignación tiene facturas PENDIENTE o VALIDADA, o recibidos o pagos no rechazados. El ajuste documental queda fuera del MVP.
- Incrementa `monto_cancelado` (nunca borra filas), libera la misma cantidad en `asignacion_aportes`, pasa la asignación a `CANCELADA` o `PARCIALMENTE_CANCELADA` y la solicitud a `CANCELADA` si la cancelación es total.
- Registra movimiento, auditoría y outbox (`ASIGNACION_CANCELADA`) y reconcilia alertas. Una segunda cancelación del mismo monto devuelve `CANCELACION_INVALIDA`.

## Auditoría y outbox

- `escudo.auditoria`: `emergencia_id, usuario_id, accion, entidad, entidad_id, valor_anterior, valor_nuevo, justificacion, correlation_id, created_at`. El trigger `auditoria_inmutable` de 001 rechaza UPDATE, DELETE y TRUNCATE desde la aplicación. Es una garantía **append-only a nivel de base de datos**, no una inmutabilidad criptográfica: un propietario del esquema podría desactivar el trigger.
- `escudo.movimientos_presupuestales`: un movimiento por cambio monetario, con valor anterior y nuevo.
- `escudo.outbox`: cada registro de auditoría produce un evento con `event_id` único (UUID), `estado = 'PENDIENTE'` y el mismo `correlation_id`. Nada se sincroniza todavía con ClickHouse. El contrato de los eventos está en [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#eventos-outbox-fase-b).

## Modo demo y seguridad

- Toda escritura exige `DEMO_MODE=true`, una base autorizada (`escudo` en la rama Neon de desarrollo, o `escudo_test`/`escudo_dev` en loopback), una emergencia con `es_demo = true` y actores y proveedores sintéticos. Sobre registros no sintéticos responde `404`/`403`.
- La identidad sale de la cookie firmada HMAC-SHA256 (`escudo_demo`, HttpOnly, SameSite=Strict, 1 h). `usuario_id`, `rol` y el actor de la sesión nunca se toman del cuerpo de la petición.
- Una reserva ELEGIBLE sin modelos evaluados exige la excepción explícita `autorizar_demo: true` y queda auditada con `excepcion_demo: true` y `controles_estadisticos: "NO_EVALUADOS"`.

## Limitaciones del MVP

- Controles estadísticos (cuantiles e IQR de precios, Isolation Forest de proveedores) **no evaluados**. Fuera del modo demo toda solicitud que cumpla la Fase B queda en REVISION, sin reservar recursos.
- Sin ajuste documental: no se puede cancelar lo que tiene facturas, recibidos o pagos vigentes.
- Restricciones de financiación limitadas a rubro y municipio.
- Las asignaciones históricas con más de un aporte posible no se vinculan automáticamente (en el seed hay uno por actor).
- No hay transición de reactivación de aportes RECHAZADO o RETIRADO.
- La autenticación es una sesión de demostración con credenciales por usuario sintético. No es un proveedor de identidad productivo.
- No existe un procesador del outbox (Persona 2).

## Adenda: distribución final obligatoria y cupo progresivo

- Una configuración preliminar de rubros (suma < 100 %) se puede guardar con `POST /api/rubros`.
- Mientras los rubros activos no sumen **exactamente 100 %** con una única reserva, toda asignación se bloquea con
  `DISTRIBUCION_INVALIDA` (`finalDistribution` en `evaluacion.ts`).
- El pago de una obligación existente no exige saldo del rubro para compras nuevas. Sí exige el respaldo de la
  obligación y el resto de los controles.
- Cada constancia incrementa el cupo progresivo una sola vez: guarda por `recibido_id`, además de la transición de
  estado y del bloqueo por emergencia.
- El incremento no crea financiación ni cambia topes. Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).
