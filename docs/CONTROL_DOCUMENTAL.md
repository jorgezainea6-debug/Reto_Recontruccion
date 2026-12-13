# Control documental · Fase C

Este documento explica cómo ESCUDO controla facturas, constancias de recibido, conciliación y pagos simulados. Los endpoints se detallan en [API.md](API.md) y las tablas en [MODELO_DATOS.md](MODELO_DATOS.md).

> Todo es demostrativo. La DIAN y el RUES se simulan con catálogos ficticios; ninguna respuesta equivale a una validación oficial. Los pagos son simulados: no se mueve dinero.

## Ciclo completo

```
Asignación VIGENTE
  └─ Factura (ACTOR propietario o COORDINADOR) ─► PENDIENTE ─► VALIDADA (REVISOR/COORDINADOR, otro usuario)
       └─ Recibido parcial o total (ACTOR o COORDINADOR) ─► PENDIENTE ─► VALIDADO (otro usuario)
            └─ Pago simulado (COORDINADOR) ≤ disponible de esa factura
```

Toda escritura pasa por el mismo protocolo que la Fase B, sobre una sola conexión:

1. Se abre `BEGIN` y se bloquea la emergencia (`SELECT … FOR UPDATE`).
2. Se registra la operación idempotente.
3. Se vuelven a consultar los datos.
4. Se validan las reglas.
5. Se escribe el registro.
6. Se escriben la auditoría y el evento outbox.
7. Se confirma con `COMMIT`.

Dentro del bloqueo no se hacen llamadas externas. Un bloqueo de negocio deja tres evidencias: una fila en `intentos_bloqueados`, una alerta y un registro de auditoría con su evento. Después del commit la API responde `409`. Reintentar con la misma `clave_idempotencia` devuelve la misma respuesta.

## Soportes

| Regla | Implementación |
|---|---|
| Almacenamiento | Tabla `documentos` (columna `bytea`). No hay almacenamiento de objetos configurado y Vercel no tiene disco persistente. |
| Tamaño | De 1 byte a 2 MB. Se envía en base64 dentro del JSON; los endpoints con soporte aceptan cuerpos de hasta 3 MB. |
| Tipos | PDF, PNG, JPEG y XML. Se comprueban los bytes reales del archivo (*magic bytes*) contra el tipo declarado. |
| XML | Nunca se interpreta. Se rechaza si declara `<!DOCTYPE` o `<!ENTITY`. |
| Huella | SHA-256 calculado en el servidor sobre los bytes reales (`node:crypto`). Es única en todo el sistema. |
| Acceso | `GET /api/documentos/{id}` lo descargan COORDINADOR, REVISOR, AUDITOR y el ACTOR dueño de la asignación. A otro actor se le responde 404, sin revelar que el documento existe. |
| Descarga | Se sirve como adjunto, con `nosniff`, CSP `sandbox` y sin caché. El XML se entrega como `application/octet-stream`. La huella se verifica en cada lectura. |
| Auditoría y eventos | Solo guardan los metadatos (nombre, tipo, tamaño y hash), nunca los bytes. |
| Seed heredado | Las 5 facturas y 4 recibidos del seed no tienen binario. Aparecen como `soporte: "LEGADO_DEMO_SIN_BINARIO"` y no pueden revalidarse. |

## Facturas

Para registrar una factura se comprueba lo siguiente:

- La sesión tiene permiso: ACTOR dueño de la asignación o COORDINADOR.
- La asignación está VIGENTE o PARCIALMENTE_CANCELADA.
- El proveedor está VALIDADO y no está inhabilitado.
- El NIT emisor normalizado coincide con el NIT del proveedor.
- El producto coincide con el de la solicitud.
- La fecha está entre el inicio de la emergencia y hoy.
- Tiene soporte.
- El total lo calcula el servidor: `round(cantidad × precio_unitario, 2)`, con redondeo HALF_UP.
- El acumulado de facturas PENDIENTE y VALIDADA, contando la nueva, no supera la cantidad autorizada ni `monto_aprobado − monto_cancelado`.

Si el **precio** facturado difiere del aprobado, la factura se registra en `REVISION` con la alerta `FACTURA_PRECIO_DIFERENTE` (`bloquea_pago`). No puede validarse y no habilita pagos. Se mantiene el precio aprobado.

### Duplicidades

Se revisan tres criterios, en todas las emergencias y para todos los actores:

| Criterio | Detección previa | Protección definitiva |
|---|---|---|
| CUFE (96 hex, en mayúsculas) | `facturas.cufe` | `UNIQUE (cufe)` (001) |
| NIT emisor + número normalizado (sin espacios ni guiones, en mayúsculas) | `facturas` | `facturas_emisor_numero` (004) y `facturas_numero` por proveedor (001) |
| Hash del archivo | `facturas` y `documentos` | `UNIQUE (hash_sha256)` en ambas tablas |

- **Duplicado:** la respuesta es `409 FACTURA_DUPLICADA` y **no** incluye el identificador ni los datos de la factura original. La alerta interna (visible para COORDINADOR, REVISOR y AUDITOR) guarda `criterios` y `facturas_coincidentes`.
- **Reintento idempotente:** si se repiten la misma clave y los mismos datos, se devuelve la misma factura. Si se repite la clave con otros datos, la respuesta es `409 CLAVE_REUTILIZADA`.
- **Carrera entre emergencias:** dos emergencias distintas no comparten bloqueo. La inserción se hace dentro de un `SAVEPOINT`. Si otra transacción confirmó el mismo documento entre la consulta previa y la inserción, el error `23505` se convierte en evidencia con `criterios: ["CONCURRENTE"]` y no se pierde la transacción. Lo cubre la prueba 25.

### DIAN simulada

`src/server/integrations/dian.ts` contiene un catálogo fijo de facturas ficticias. Su CUFE se deriva con SHA-384 de los campos y de una clave sintética.

| Resultado | Cuándo | Efecto |
|---|---|---|
| `VALIDADA_SIMULADA` | El CUFE está en el catálogo y coinciden NIT, número, fecha y total | Permite validar |
| `NO_ENCONTRADA_SIMULADA` | El CUFE no está en el catálogo | Bloquea: `DIAN_NO_ENCONTRADA` |
| `DATOS_INCONSISTENTES` | El CUFE existe pero algún dato difiere (`diferencias`) | Bloquea |
| `NO_DISPONIBLE` | Fixture de servicio caído (`FE-1008`) o emergencia no demo | Se registra en REVISION (`FACTURA_DIAN_NO_DISPONIBLE`) y no se puede validar |

Todas las respuestas llevan `origen: "SIMULADA"` y `oficial: false`. No se consulta ni se hace scraping de la DIAN.

| Fixture | NIT | Total COP | Uso |
|---|---|---:|---|
| FE-1001 | DEMO-P-1 | 15.000.000 | Demo HTTP: 10.000 botellas a 1.500 |
| FE-1002 / FE-1003 | DEMO-P-1 | 6.000.000 / 9.000.000 | Facturación parcial |
| FE-1004 | DEMO-P-1 | 16.000.000 | Excede la asignación |
| FE-1005 / FE-1006 | DEMO-P-1 | 1.500.000 / 1.600.000 | Exceso de cantidad / precio distinto |
| FE-1007 | DEMO-P-1 | 15.000.000 | Segundo documento válido |
| FE-1008 | DEMO-P-1 | 7.500.000 | Servicio no disponible |
| FE-2001 | DEMO-P-2 | 4.750.000 | Proveedor 2 |

## Recibidos

- Pertenecen a una factura PENDIENTE o VALIDADA y heredan su asignación.
- El producto y el municipio deben coincidir con la solicitud. La fecha debe estar en rango.
- La suma de recibidos no rechazados no supera la cantidad facturada ni la autorizada. Se admiten entregas parciales.
- La constancia no se reutiliza: el número normalizado es único (004) y el hash del archivo también.
- **Control dual:** quien registra la constancia no puede validarla (`CONTROL_DUAL`, además del `CHECK` en la tabla).
- La validación es **documental**. No equivale a una inspección física, y la respuesta lo indica en `alcance`.

## Conciliación

`GET /api/conciliacion` agrega cada tabla por separado (facturas, recibidos por factura, pagos por factura y respaldo de aportes) para no multiplicar filas.

Para cada factura:

```
recibido_valorizado = round(min(recibido_validado, cantidad_factura) × precio_factura, 2), tope monto_total
facturado_validado  = monto_total si la factura está VALIDADA; si no, 0
disponible_pago     = max(0, min(facturado_validado, recibido_valorizado) − pagado_confirmado)
```

Las entregas de una factura nunca respaldan pagos de otra. Para cada asignación:

```
monto_habilitado_pago = min(Σ disponible_pago, asignado_vigente − pagado)
```

El monto habilitado vale 0 si la asignación no está vigente, si hay alertas con `bloquea_pago` abiertas, si el proveedor dejó de estar habilitado o si falta respaldo financiero. Falta respaldo cuando no hay vínculos en `asignacion_aportes`, cuando el respaldo es menor que lo asignado o cuando algún aporte vinculado tiene `comprometido > neto`; esto último ocurre tras un retiro inevitable.

`estado_conciliacion` toma uno de estos valores: `CANCELADA`, `INCONSISTENTE`, `SIN_RESPALDO`, `PAGADA`, `CON_ALERTAS`, `PENDIENTE_PAGO`, `PENDIENTE_ENTREGA`, `PENDIENTE_VALIDACION` o `PENDIENTE_FACTURA`.

## Pagos simulados

Antes de registrar un pago se comprueba:

- La factura está VALIDADA.
- La asignación está vigente.
- Hay recibido validado.
- El monto es positivo y no supera el disponible.
- No hay alertas que bloqueen el pago.
- El proveedor está habilitado.
- El respaldo financiero es suficiente.
- La sesión tiene rol COORDINADOR.
- La clave es idempotente.

El pago se inserta `CONFIRMADO` con `es_simulado = true`; la restricción `pagos_simulados` lo garantiza. **No** cambia lo asignado ni el saldo del rubro ni el disponible para nuevas asignaciones. Solo aumenta `pagado` y reduce el comprometido pendiente. No hay anticipos.

## Concurrencia comprobada (PostgreSQL 17 local)

| Prueba | Resultado |
|---|---|
| 24 · Dos facturas de 6.000 sobre 10.000 autorizadas | `["PENDIENTE","FACTURA_BLOQUEADA"]`. Queda facturado 6.000. |
| 25 · Mismo CUFE en dos emergencias a la vez | Una se registra y la otra es `FACTURA_DUPLICADA` con criterio `CONCURRENTE` (vía `SAVEPOINT`). Queda una sola fila con ese CUFE. |
| 26 · Dos recibidos de 6.000 sobre una factura de 10.000 | `["PENDIENTE","RECIBIDO_BLOQUEADO"]` |
| 27 · Dos pagos de 10 M sobre 15 M disponibles | `["CONFIRMADO","PAGO_BLOQUEADO"]`. Pagado: 10 M. |
| 28 · Cancelación antes que factura | `["CONFIRMADA","FACTURA_BLOQUEADA"]`. Asignación CANCELADA, sin facturas. |
| 28 · Factura antes que cancelación | `["PENDIENTE","OBLIGACION_DOCUMENTAL"]`. Asignación VIGENTE. |
| 29 · Retiro inevitable antes que pago | `["CONFIRMADA","PAGO_BLOQUEADO"]` con `FINANCIACION_SIN_RESPALDO` |
| 29 · Pago antes que retiro | `["CONFIRMADO","CONFIRMADA"]` |
| 30 · Error SQL antes del COMMIT | 0 operaciones, pagos, movimientos, auditoría o eventos |

## Limitaciones

- La DIAN, el RUES y los pagos son simulaciones. Notas crédito, anticipos, OCR, facturación compartida y transferencias reales están fuera del alcance.
- Los binarios en PostgreSQL sirven para la demo. Para producción conviene almacenamiento privado de objetos con URL firmada.
- Las pruebas de concurrencia confirman datos en `escudo_test`. Por eso usan un doble de prueba de la DIAN que acepta CUFE con prefijo `7E57`; está documentado en el archivo de pruebas.

## Adenda: facturación inteligente y compuerta de pago

- **Extracción:** con `ML_API_URL` configurada, el servidor extrae siempre el soporte, sin segundo OCR, y guarda la
  evidencia inmutable en `extracciones_factura`. La extracción no valida la factura: sigue el control dual.
- **Valor final:** el valor registrado (cantidad × precio aprobado, valor final por unidad) se compara con el total a
  pagar del documento, no con el subtotal.
- **Varias líneas:** una factura de varias líneas queda en REVISION con alerta que impide pagar (`FACTURA_MULTILINEA`).
- **Señal estadística:** el sobrecosto por línea (Modelo 1) crea una alerta que **no** bloquea el pago ni sustituye
  los controles obligatorios.
- **Pago:** se agregaron `CONCILIACION_INCONSISTENTE` y `alertas_estadisticas`, informadas aparte de los motivos.
  Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).
