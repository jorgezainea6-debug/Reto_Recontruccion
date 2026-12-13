# Modelo transaccional de ESCUDO · Fase A

Las 21 tablas del dominio viven en el esquema PostgreSQL `escudo`. La tabla técnica `schema_migrations` registra la versión. El esquema `public` pertenece al modelo anterior usado por FastAPI. La [migración inicial](../database/migrations/001_initial.sql) define el detalle ejecutable y los [contratos](CONTRATOS_INTEGRACION.md) explican cómo consumirlo.

## Relaciones

```mermaid
erDiagram
    emergencias ||--o{ aportes : recibe
    actores ||--o{ aportes : financian
    actores o|--o{ usuarios : agrupan
    emergencias ||--o{ rubros : define
    emergencias ||--o{ movimientos_presupuestales : registra
    actores o|--o{ movimientos_presupuestales : intervienen
    aportes o|--o{ movimientos_presupuestales : originan
    rubros o|--o{ movimientos_presupuestales : afectan
    usuarios ||--o{ movimientos_presupuestales : documentan
    emergencias ||--o{ proveedor_emergencia : inscribe
    proveedores ||--o{ proveedor_emergencia : participan
    emergencias ||--o{ necesidades : presenta
    municipios ||--o{ necesidades : localizan
    productos ||--o{ necesidades : cuantifican
    rubros ||--o{ necesidades : clasifican
    emergencias ||--o{ solicitudes : agrupa
    proveedores ||--o{ solicitudes : atienden
    proveedor_emergencia ||--o{ solicitudes : habilita
    necesidades o|--o{ solicitudes : sustentan
    actores ||--o{ solicitudes : promueven
    usuarios ||--o{ solicitudes : registran
    municipios ||--o{ solicitudes : reciben
    rubros ||--o{ solicitudes : limitan
    productos ||--o{ solicitudes : detallan
    solicitudes ||--o| asignaciones : originan
    usuarios ||--o{ asignaciones : aprueban
    asignaciones ||--o{ facturas : respaldan
    asignaciones ||--o{ recibidos : amparan
    facturas ||--o{ recibidos : acreditan
    usuarios ||--o{ recibidos : certifican
    facturas ||--o{ pagos : justifican
    emergencias ||--o{ alertas : agrupa
    solicitudes o|--o{ alertas : generan
    facturas o|--o{ alertas : generan
    alertas ||--o{ revisiones : motivan
    usuarios ||--o{ revisiones : realizan
    emergencias o|--o{ auditoria : contextualiza
    usuarios o|--o{ auditoria : generan
    politicas {
      uuid id PK
      text codigo
      text version
    }
    outbox {
      uuid event_id PK
      uuid entidad_id
      jsonb payload
    }
```

El diagrama muestra las relaciones de negocio. Las claves compuestas del diccionario preservan el contexto. `entidad` y `entidad_id` en auditoría y outbox son referencias polimórficas. Las versiones de política y modelo son instantáneas informativas.

## Integridad

- Cada solicitud apunta a un rubro de la misma emergencia. Si tiene necesidad, también coincide en municipio, producto y rubro. El proveedor debe contar con inscripción VALIDADO al vincularse. El control de esa inscripción toma un bloqueo de lectura compartida hasta el fin de la transacción.
- Las claves de emergencia y proveedor se propagan a la asignación y la factura para impedir cruces. La factura además identifica la solicitud para validar alertas. Los recibidos enlazan factura y asignación juntas.
- Cantidades, precios, aportes, movimientos, montos aprobados y pagos son positivos. Los totales documentales deben coincidir con `round(cantidad * precio_unitario, 2)`. PostgreSQL rechaza valores financieros NaN. Todas las cantidades monetarias son COP.
- Los instantes de creación se generan en la base y las columnas `updated_at` se mantienen mediante trigger. Los campos de calendario son DATE. Las FK no borran en cascada.
- Las vistas agregan pagos confirmados por asignación antes de cruzar rubros, actores y proveedores. No hay contadores persistidos de demanda atendida, saldo ni exposición.

## Vistas de solo lectura

| Vista en escudo | Grano | Cálculo |
|---|---|---|
| `v_ejecucion_asignaciones` | Asignación | Aprobado menos cancelado, pago agregado. Auxiliar de las otras vistas. |
| `v_presupuesto_emergencia` | Emergencia | Habilitado menos asignado da saldo global. Se resta el saldo de las reservas activas para obtener disponible operativo. |
| `v_presupuesto_rubros` | Emergencia y rubro | Tope redondeado a dos decimales según el porcentaje del presupuesto. Saldo igual a tope menos asignado. |
| `v_saldo_actores` | Emergencia y actor con aportes o asignaciones | Habilitado menos asignado, incluido el actor con uso y sin fondos. |
| `v_cupo_proveedores` | Inscripción | Cupo menos asignado neto. El pago no libera exposición en esta versión. |

El comprometido pendiente es asignado neto menos pagos confirmados. Una asignación cerrada conserva el valor ejecutado. La reserva inicial equivale al 5 % y su saldo disminuye si se usa.

## Reglas para la fase transaccional posterior

1. Verificar permisos, actor del usuario, vigencias y transiciones de estado. Revalidar la inscripción y el cupo al aprobar, incluso si la solicitud es anterior a un cambio documental.
2. Serializar aprobaciones y cancelaciones concurrentes por emergencia, actor, rubro, proveedor y necesidad. Comprobar fondos habilitados, destinos restringidos, pisos, reserva, suma de porcentajes, redondeos y demanda pendiente.
3. Conciliar las sumas de facturas, recibidos y pagos por documento y asignación. Impedir sobrepago, sobrefacturación, doble asignación económica o entregas superiores a lo aprobado. La verificación de esta fase detecta desviaciones del escenario inicial. No implementa el motor que autoriza escrituras.
4. Comprobar homologación territorial, correspondencia del soporte real con su hash, autenticidad documental y resultados externos. Conservar identidad de política y modelo.
5. Agrupar operación, movimiento, auditoría y evento en una transacción. Garantizar idempotencia de reintentos y del consumidor. Definir roles SQL de mínimo privilegio antes de producción.

## Diccionario de datos

PK identifica la clave primaria, FK la referencia y UNIQUE las combinaciones únicas. Solo admiten nulos los campos marcados como opcionales. Los UUID por defecto son aleatorios, salvo las claves reproducibles de la demo.

### `schema_migrations`

Historial del migrador. El nombre y el SHA-256 del archivo se registran en la misma transacción que el DDL.

| Tipo | Columnas |
|---|---|
| `TEXT` | `name`, `checksum` |
| `TIMESTAMPTZ` | `applied_at` |

- `PK (name)`

### `emergencias`

Una fila por evento. El código identifica el caso en integraciones. Estados ACTIVA y CERRADA.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` |
| `TEXT` | `codigo`, `nombre`, `tipo`, `descripcion`, `estado` |
| `DATE` | `fecha_inicio` |
| `BOOLEAN` | `es_demo` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `PK (id)`
- `UNIQUE (codigo)`

### `actores`

Entidad financiadora con NIT no vacío. Tipos PUBLICO, PRIVADO, ONG y COOPERACION. Estados ACTIVO e INACTIVO.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` |
| `TEXT` | `nit`, `nombre`, `tipo`, `departamento`, `municipio`, `estado` |
| `BOOLEAN` | `es_demo` |
| `TIMESTAMPTZ` | `created_at` |

- `PK (id)`
- `UNIQUE (nit)`

### `usuarios`

Identidad operativa para trazabilidad. Roles COORDINADOR, ACTOR, REVISOR y AUDITOR. Un usuario transversal puede carecer de actor. No hay credenciales de acceso.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `actor_id` (opcional) |
| `TEXT` | `nombre`, `correo`, `rol` |
| `BOOLEAN` | `activo`, `es_demo` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (actor_id) → actores(id)`
- `PK (id)`
- `UNIQUE (correo)`

### `aportes`

Financiación en COP por actor y evento. Estados PROMETIDO, VERIFICADO, HABILITADO, RETIRADO y RECHAZADO. Solo HABILITADO aporta al presupuesto.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `actor_id` |
| `NUMERIC(20,2)` | `monto` |
| `TEXT` | `moneda`, `estado`, `fuente`, `referencia_soporte` |
| `JSONB` | `restricciones_financiacion` |
| `DATE` | `fecha` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (actor_id) → actores(id)`
- `FK (emergencia_id) → emergencias(id)`
- `PK (id)`
- `UNIQUE (emergencia_id, actor_id, id)`

### `rubros`

Porcentaje máximo de 0 a 100 y piso monetario no negativo en COP. `activo` indica vigencia de la configuración. `es_reserva` separa el fondo de contingencia.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id` |
| `TEXT` | `codigo`, `nombre` |
| `NUMERIC(7,4)` | `porcentaje_maximo` |
| `NUMERIC(20,2)` | `piso_minimo` |
| `BOOLEAN` | `es_reserva`, `activo` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id) → emergencias(id)`
- `PK (id)`
- `UNIQUE (emergencia_id, codigo)`
- `UNIQUE (emergencia_id, id)`

### `movimientos_presupuestales`

Bitácora de movimientos con monto positivo. Si se indica aporte, también se exige su actor. La demo incluye APORTE_HABILITADO y ASIGNACION. Los saldos se derivan de las operaciones.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `actor_id` (opcional), `aporte_id` (opcional), `rubro_id` (opcional), `usuario_id` |
| `TEXT` | `tipo`, `justificacion` |
| `NUMERIC(20,2)` | `monto` |
| `JSONB` | `valor_anterior` (opcional), `valor_nuevo` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (actor_id) → actores(id)`
- `FK (emergencia_id, actor_id, aporte_id) → aportes(emergencia_id, actor_id, id)`
- `FK (emergencia_id) → emergencias(id)`
- `FK (emergencia_id, rubro_id) → rubros(emergencia_id, id)`
- `FK (usuario_id) → usuarios(id)`
- `PK (id)`

### `proveedores`

Catálogo de proveedores con NIT no vacío. Los proveedores ficticios carecen de código CIIU homologado.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` |
| `TEXT` | `nit`, `razon_social`, `codigo_ciiu` (opcional), `actividad_economica`, `departamento`, `municipio`, `tamano` |
| `DATE` | `fecha_constitucion` |
| `BOOLEAN` | `es_demo` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `PK (id)`
- `UNIQUE (nit)`

### `proveedor_emergencia`

Una inscripción y un cupo no negativo por emergencia y proveedor. Estados PENDIENTE, VALIDADO e INHABILITADO. VALIDADO exige existencia legal, RUT y beneficiarios verificados, sin inhabilidad. El origen es SIMULADA o DOCUMENTAL.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `proveedor_id`, `emergencia_id` |
| `DATE` | `fecha_inscripcion` |
| `TEXT` | `estado_validacion`, `origen_validacion` |
| `BOOLEAN` | `existencia_legal`, `rut_validado`, `inhabilidad_confirmada`, `beneficiarios_finales_verificados` |
| `NUMERIC(20,2)` | `cupo_autorizado` |
| `JSONB` | `evidencia_validacion` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id) → emergencias(id)`
- `FK (proveedor_id) → proveedores(id)`
- `PK (id)`
- `UNIQUE (emergencia_id, proveedor_id)`

### `productos`

Catálogo de bienes y servicios con unidad explícita. El UNSPSC queda nulo hasta su homologación.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` |
| `TEXT` | `codigo`, `nombre`, `descripcion`, `unspsc` (opcional), `unidad_medida` |
| `BOOLEAN` | `activo` |
| `TIMESTAMPTZ` | `created_at` |

- `PK (id)`
- `UNIQUE (codigo)`

### `municipios`

El código oficial se representa con cinco dígitos. Solo las filas demo admiten D y cuatro dígitos. Población no negativa e IPM entre 0 y 100 si constan.

| Tipo | Columnas |
|---|---|
| `VARCHAR(5)` | `codigo_divipola` |
| `TEXT` | `nombre`, `departamento`, `fuente` |
| `INTEGER` | `poblacion` (opcional) |
| `NUMERIC(7,4)` | `ipm` (opcional) |
| `SMALLINT` | `anio_referencia` (opcional) |
| `BOOLEAN` | `es_demo` |

- `PK (codigo_divipola)`

### `necesidades`

Demanda territorial durante un intervalo inclusivo, con fin igual o posterior al inicio. Afectación en escala 0–100 y urgencia de 1 a 5. La combinación territorial y temporal es única.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `rubro_id`, `producto_id` |
| `VARCHAR(5)` | `municipio_id` |
| `DATE` | `periodo_inicio`, `periodo_fin` |
| `NUMERIC(18,4)` | `cantidad_necesaria` |
| `NUMERIC(7,4)` | `nivel_afectacion` |
| `SMALLINT` | `urgencia` |
| `TEXT` | `fuente` |
| `BOOLEAN` | `es_demo` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id) → emergencias(id)`
- `FK (emergencia_id, rubro_id) → rubros(emergencia_id, id)`
- `FK (municipio_id) → municipios(codigo_divipola)`
- `FK (producto_id) → productos(id)`
- `PK (id)`
- `UNIQUE (emergencia_id, municipio_id, rubro_id, producto_id, id)`
- `UNIQUE (emergencia_id, municipio_id, rubro_id, producto_id, periodo_inicio, periodo_fin)`

### `solicitudes`

Petición de gasto. Estados PENDIENTE, REVISION, BLOQUEADA, ELEGIBLE, ASIGNADA, RECHAZADA y CANCELADA. La clave de idempotencia es obligatoria y única dentro de la emergencia.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `actor_id`, `proveedor_id`, `rubro_id`, `producto_id`, `necesidad_id` (opcional), `usuario_id` |
| `TEXT` | `codigo`, `estado`, `justificacion`, `clave_idempotencia` |
| `VARCHAR(5)` | `municipio_id` |
| `NUMERIC(18,4)` | `cantidad` |
| `NUMERIC(20,4)` | `precio_unitario` |
| `NUMERIC(20,2)` | `monto_total` |
| `JSONB` | `resultado_evaluacion` |
| `BOOLEAN` | `es_demo` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (actor_id) → actores(id)`
- `FK (emergencia_id) → emergencias(id)`
- `FK (emergencia_id, municipio_id, rubro_id, producto_id, necesidad_id) → necesidades(emergencia_id, municipio_id, rubro_id, producto_id, id)`
- `FK (emergencia_id, proveedor_id) → proveedor_emergencia(emergencia_id, proveedor_id)`
- `FK (emergencia_id, rubro_id) → rubros(emergencia_id, id)`
- `FK (municipio_id) → municipios(codigo_divipola)`
- `FK (producto_id) → productos(id)`
- `FK (usuario_id) → usuarios(id)`
- `PK (id)`
- `UNIQUE (codigo)`
- `UNIQUE (emergencia_id, clave_idempotencia)`
- `UNIQUE (emergencia_id, id)`
- `UNIQUE (emergencia_id, id, proveedor_id)`

### `asignaciones`

Aprobación única por solicitud. Estados VIGENTE, PARCIALMENTE_CANCELADA, CANCELADA y CERRADA. La cancelación empieza en cero y nunca supera lo aprobado. La cancelación total exige CANCELADA, la parcial deja un valor positivo y VIGENTE no admite cancelaciones.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `solicitud_id`, `emergencia_id`, `proveedor_id`, `usuario_aprobador_id` |
| `NUMERIC(20,2)` | `monto_aprobado`, `monto_cancelado` |
| `TEXT` | `estado` |
| `DATE` | `fecha_aprobacion` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id, solicitud_id, proveedor_id) → solicitudes(emergencia_id, id, proveedor_id)`
- `FK (usuario_aprobador_id) → usuarios(id)`
- `PK (id)`
- `UNIQUE (emergencia_id, solicitud_id, proveedor_id, id)`
- `UNIQUE (solicitud_id)`

### `facturas`

Documento de cobro. Estados PENDIENTE, VALIDADA, RECHAZADA y ANULADA. Índice único por proveedor y número en mayúsculas sin espacios ni guiones. CUFE opcional, en mayúsculas y sin espacios exteriores. SHA-256 de 64 dígitos hexadecimales en minúsculas, único global.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `asignacion_id`, `emergencia_id`, `solicitud_id`, `proveedor_id` |
| `TEXT` | `numero`, `cufe` (opcional), `hash_sha256`, `estado`, `referencia_soporte` |
| `DATE` | `fecha_factura` |
| `NUMERIC(18,4)` | `cantidad` |
| `NUMERIC(20,4)` | `precio_unitario` |
| `NUMERIC(20,2)` | `monto_total` |
| `JSONB` | `validacion_dian` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id, solicitud_id, proveedor_id, asignacion_id) → asignaciones(emergencia_id, solicitud_id, proveedor_id, id)`
- `PK (id)`
- `UNIQUE (asignacion_id, id)`
- `UNIQUE (cufe)`
- `UNIQUE (emergencia_id, id)`
- `UNIQUE (hash_sha256)`
- `UNIQUE (solicitud_id, id)`

### `recibidos`

Constancia de entrega total o parcial de una factura. Estados PENDIENTE, VALIDADO y RECHAZADO. Requiere la misma asignación de la factura.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `asignacion_id`, `factura_id`, `usuario_receptor_id` |
| `TEXT` | `numero_constancia`, `referencia_soporte`, `estado` |
| `NUMERIC(18,4)` | `cantidad_recibida` |
| `DATE` | `fecha_recibido` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (asignacion_id, factura_id) → facturas(asignacion_id, id)`
- `FK (usuario_receptor_id) → usuarios(id)`
- `PK (id)`
- `UNIQUE (numero_constancia)`

### `pagos`

Desembolso en COP asociado a factura. Estados PENDIENTE, CONFIRMADO y RECHAZADO. La vista suma los confirmados. La demo siempre usa `es_simulado=true`.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `factura_id` |
| `NUMERIC(20,2)` | `monto` |
| `TEXT` | `moneda`, `estado`, `referencia` |
| `DATE` | `fecha_pago` |
| `BOOLEAN` | `es_simulado` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (factura_id) → facturas(id)`
- `PK (id)`
- `UNIQUE (referencia)`

### `alertas`

Observación por emergencia, opcionalmente vinculada a una solicitud o factura. Severidad BAJA, MEDIA o ALTA. Estados ABIERTA, EN_REVISION y CERRADA. Si hay ambos documentos tienen que corresponder entre sí.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `solicitud_id` (opcional), `factura_id` (opcional) |
| `TEXT` | `tipo`, `severidad`, `estado`, `descripcion`, `version_modelo` (opcional), `version_politica` (opcional) |
| `JSONB` | `evidencia` |
| `TIMESTAMPTZ` | `created_at`, `updated_at` |

- `FK (emergencia_id, factura_id) → facturas(emergencia_id, id)`
- `FK (emergencia_id) → emergencias(id)`
- `FK (emergencia_id, solicitud_id) → solicitudes(emergencia_id, id)`
- `FK (solicitud_id, factura_id) → facturas(solicitud_id, id)`
- `PK (id)`

### `revisiones`

Intervención de una persona revisora sobre una alerta. La decisión y su justificación se conservan como texto.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `alerta_id`, `usuario_revisor_id` |
| `TEXT` | `decision`, `justificacion` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (alerta_id) → alertas(id)`
- `FK (usuario_revisor_id) → usuarios(id)`
- `PK (id)`

### `politicas`

Catálogo de reglas versionadas. La vigencia termina en o después de su inicio, o permanece abierta. Las políticas demo no tienen efecto normativo.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` |
| `TEXT` | `codigo`, `version`, `nombre`, `descripcion`, `fundamento` |
| `JSONB` | `parametros` |
| `DATE` | `vigente_desde`, `vigente_hasta` (opcional) |
| `BOOLEAN` | `activa` |
| `TIMESTAMPTZ` | `created_at` |

- `PK (id)`
- `UNIQUE (codigo, version)`

### `auditoria`

Registro de cambios de solo anexado. La correlación agrupa los pasos de una operación. Un trigger impide modificaciones y borrados. El rol de aplicación debe carecer de privilegios de propietario.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id` (opcional), `usuario_id` (opcional), `entidad_id`, `correlation_id` |
| `TEXT` | `accion`, `entidad`, `justificacion` |
| `JSONB` | `valor_anterior` (opcional), `valor_nuevo` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (emergencia_id) → emergencias(id)`
- `FK (usuario_id) → usuarios(id)`
- `PK (id)`

### `outbox`

Eventos para entrega posterior. Estados PENDIENTE, PROCESADO y ERROR. Intentos no negativos. Solo PROCESADO tiene fecha de procesamiento. La fase A no publica eventos.

| Tipo | Columnas |
|---|---|
| `UUID` | `event_id`, `entidad_id` |
| `TEXT` | `tipo_evento`, `entidad`, `estado`, `ultimo_error` (opcional) |
| `JSONB` | `payload` |
| `INTEGER` | `intentos` |
| `TIMESTAMPTZ` | `created_at`, `processed_at` (opcional) |

- `PK (event_id)`
