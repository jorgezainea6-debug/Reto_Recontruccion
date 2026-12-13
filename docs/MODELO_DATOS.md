# Modelo transaccional de ESCUDO · Fases A, B y C

Las 21 tablas del dominio de la Fase A y las 3 tablas de soporte del motor de la Fase B viven en el esquema PostgreSQL `escudo`. La tabla técnica `schema_migrations` registra la versión. Los cambios de la Fase B se resumen en [Cambios de la Fase B](#cambios-de-la-fase-b-migraciones-002-y-003). El esquema `public` pertenece al modelo anterior usado por FastAPI. La [migración inicial](../database/migrations/001_initial.sql) define el detalle ejecutable y los [contratos](CONTRATOS_INTEGRACION.md) explican cómo consumirlo.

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
| `v_financiacion` (002) | Aporte | Neto (`monto - monto_retirado` si está HABILITADO, 0 en otro caso) y comprometido por asignaciones vigentes. Base de las demás vistas desde la 002. |
| `v_presupuesto_emergencia` | Emergencia | Habilitado neto de retiros menos asignado da saldo global. Desde la 002 agrega saldo operativo neto, reserva, déficit global, déficit por rubro y saldo no distribuido. |
| `v_presupuesto_rubros` | Emergencia y rubro | Tope truncado a dos decimales según el porcentaje del presupuesto neto. Saldo firmado igual a tope menos asignado. Desde la 002 agrega `deficit` y `estado` (ABIERTO, LLENO, EXCEDIDO, RESERVADO, INACTIVO). |
| `v_saldo_actores` | Emergencia y actor con aportes o asignaciones | Habilitado neto de retiros menos asignado, incluido el actor con uso y sin fondos. |
| `v_cupo_proveedores` | Inscripción | Cupo menos asignado neto. El pago no libera exposición en esta versión. |

El comprometido pendiente es asignado neto menos pagos confirmados. Una asignación cerrada conserva el valor ejecutado. La reserva inicial equivale al 5 % y su saldo disminuye si se usa.

## Reglas para la fase transaccional posterior

1. Verificar permisos, actor del usuario, vigencias y transiciones de estado. Revalidar la inscripción y el cupo al aprobar, incluso si la solicitud es anterior a un cambio documental.
2. Serializar aprobaciones y cancelaciones concurrentes por emergencia, actor, rubro, proveedor y necesidad. Comprobar fondos habilitados, destinos restringidos, pisos, reserva, suma de porcentajes, redondeos y demanda pendiente.
3. Conciliar las sumas de facturas, recibidos y pagos por documento y asignación. Impedir sobrepago, sobrefacturación, doble asignación económica o entregas superiores a lo aprobado. La verificación de esta fase detecta desviaciones del escenario inicial. No implementa el motor que autoriza escrituras.
4. Comprobar homologación territorial, correspondencia del soporte real con su hash, autenticidad documental y resultados externos. Conservar identidad de política y modelo.
5. Agrupar operación, movimiento, auditoría y evento en una transacción. Garantizar idempotencia de reintentos y del consumidor. Definir roles SQL de mínimo privilegio antes de producción.

**Estado tras la Fase B.** Están implementados el punto 1, el punto 2 salvo el tope por demanda pendiente de cada necesidad, y la parte transaccional del punto 5: una transacción con bloqueo por emergencia e idempotencia de reintentos. Quedan pendientes el tope por demanda pendiente, los puntos 3 y 4 (facturación, pagos y verificación documental, previstos para la Fase C), la idempotencia del consumidor del outbox y los roles SQL de mínimo privilegio.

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
| `NUMERIC(20,2)` | `monto`, `monto_retirado` (002, `0 ≤ monto_retirado ≤ monto`) |
| `UUID` (002, opcionales) | `registrado_por`, `verificado_por`, `habilitado_por` → `usuarios(id)` |
| `TEXT` | `moneda`, `estado`, `fuente`, `referencia_soporte` |
| `JSONB` | `restricciones_financiacion` (formato en [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md#restricciones-de-financiación)) |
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

Eventos para entrega posterior. Estados PENDIENTE, PROCESADO y ERROR. Intentos no negativos. Solo PROCESADO tiene fecha de procesamiento. La Fase A no publica eventos. Desde la Fase B, cada registro de auditoría publica un evento en la misma transacción ([contrato](CONTRATOS_INTEGRACION.md#eventos-outbox-fase-b)).

| Tipo | Columnas |
|---|---|
| `UUID` | `event_id`, `entidad_id` |
| `TEXT` | `tipo_evento`, `entidad`, `estado`, `ultimo_error` (opcional) |
| `JSONB` | `payload` |
| `INTEGER` | `intentos` |
| `TIMESTAMPTZ` | `created_at`, `processed_at` (opcional) |

- `PK (event_id)`

## Cambios de la Fase B (migraciones 002 y 003)

La [migración 002](../database/migrations/002_budget_engine.sql) agrega lo necesario para el motor presupuestal sin modificar ni borrar datos de la Fase A. La [migración 003](../database/migrations/003_demo_auditor.sql) agrega un usuario sintético con rol AUDITOR. Las reglas que usan estas estructuras están en [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md).

| Migración | Cambio |
|---|---|
| 002 | Columnas `monto_retirado`, `registrado_por`, `verificado_por` y `habilitado_por` en `aportes` |
| 002 | Tablas `operaciones`, `intentos_bloqueados` y `asignacion_aportes` |
| 002 | `UNIQUE (emergencia_id, id)` en `asignaciones`, que permite la FK compuesta de `asignacion_aportes` |
| 002 | Vista nueva `v_financiacion`. Se redefinen `v_presupuesto_rubros`, `v_presupuesto_emergencia` y `v_saldo_actores` para descontar retiros |
| 002 | Vincula cada asignación demo con el único aporte habilitado de su actor (5 filas en `asignacion_aportes`) |
| 002 | Índices `movimientos_aporte`, `auditoria_emergencia` y `alertas_presupuesto` (alertas no cerradas) |
| 003 | Usuario `Usuario DEMO 8`, rol AUDITOR, UUID `9b05a923-daeb-51d7-9022-caae91162f78` (`demoId("usuario", 7)`). Solo se inserta si existe la emergencia demo. En una base vacía lo crea el seed. |

### `operaciones`

Registro de idempotencia de toda escritura del motor. La huella es el SHA-256 de usuario, tipo de operación y entrada normalizada. `respuesta` guarda el resultado confirmado que se devuelve ante un reintento con la misma clave. El ámbito nulo se usa solo para altas de actores y emergencias.

| Tipo | Columnas |
|---|---|
| `UUID` | `id` (igual al `correlation_id` de la operación), `emergencia_id` (opcional), `usuario_id` |
| `TEXT` | `clave`, `tipo`, `huella` |
| `JSONB` | `respuesta` (opcional hasta confirmar) |
| `TIMESTAMPTZ` | `created_at` |

- `FK (emergencia_id) → emergencias(id)`
- `FK (usuario_id) → usuarios(id)`
- `PK (id)`
- `UNIQUE NULLS NOT DISTINCT (emergencia_id, clave)`

### `intentos_bloqueados`

Evidencia de una reserva bloqueada que no puede guardarse como solicitud, por ejemplo un proveedor sin inscripción válida, que violaría una FK o el trigger de inscripción. Conserva la entrada y la decisión completas.

| Tipo | Columnas |
|---|---|
| `UUID` | `id`, `emergencia_id`, `usuario_id` |
| `JSONB` | `entrada`, `resultado` |
| `TIMESTAMPTZ` | `created_at` |

- `FK (id) → operaciones(id)`
- `FK (emergencia_id) → emergencias(id)`
- `FK (usuario_id) → usuarios(id)`
- `PK (id)`

### `asignacion_aportes`

Qué aporte respalda cada asignación y por cuánto. `liberado` acumula lo devuelto por cancelaciones. Lo comprometido de un aporte es la suma de `monto - liberado`, y así un mismo recurso no se usa dos veces.

| Tipo | Columnas |
|---|---|
| `UUID` | `emergencia_id`, `actor_id`, `asignacion_id`, `aporte_id` |
| `NUMERIC(20,2)` | `monto` (> 0), `liberado` (`0 ≤ liberado ≤ monto`) |

- `FK (emergencia_id, asignacion_id) → asignaciones(emergencia_id, id)`
- `FK (emergencia_id, actor_id, aporte_id) → aportes(emergencia_id, actor_id, id)`
- `PK (asignacion_id, aporte_id)`
- Índice `respaldo_aporte (aporte_id)`

## Cambios de la Fase C (migraciones 004, 005 y 006)

Ambas migraciones solo agregan tablas, columnas anulables o con valor por defecto, restricciones e índices. No modifican ni borran filas. Las filas heredadas del seed cumplen todas las restricciones nuevas.

| Migración | Contenido |
|---|---|
| `004_document_control.sql` | Tabla `documentos`. Columnas documentales en `facturas`, `recibidos`, `pagos` y `alertas`. Unicidad por emisor + número y por constancia normalizada. Control dual. Solo pagos simulados. |
| `005_review_engine.sql` | Revisiones vinculadas a la solicitud, a la evidencia y a la huella de datos. Una decisión final por alerta. |
| `006_outbox_consumer.sql` | Arriendo del consumidor en `outbox` (`lease_token`, `lease_hasta`, `consumidor`) e índice `outbox_reclamables`. Reactivación en `aportes` (`reactivado_por`, `reactivaciones ≥ 0`). |

### `documentos` (nueva)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | uuid PK | |
| `emergencia_id` | uuid FK | `UNIQUE (emergencia_id, id)` para FK compuestas |
| `actor_id` | uuid FK | Actor dueño de la asignación; controla el acceso |
| `nombre_archivo` | text | 1 a 200 caracteres |
| `tipo_mime` | text | `application/pdf`, `image/png`, `image/jpeg` o `application/xml` |
| `tamano_bytes` | integer | 1 a 2.097.152; igual a `octet_length(contenido)` |
| `hash_sha256` | text | 64 hex, **UNIQUE** global |
| `contenido` | bytea | Bytes del soporte. Nunca se copia a auditoría ni a eventos. |
| `tipo_documento` | text | `FACTURA` o `RECIBIDO` |
| `usuario_registro_id` | uuid FK | Usuario de la sesión |
| `es_demo`, `created_at` | | |

### Columnas nuevas

| Tabla | Columnas | Restricciones |
|---|---|---|
| `facturas` | `documento_id` (UNIQUE, FK compuesta con la emergencia), `nit_emisor` (normalizado `^[0-9A-Z]{3,20}$`), `producto_id`, `usuario_registro_id`, `usuario_validacion_id`, `observaciones jsonb` | `facturas_control_dual` (quien valida ≠ quien registra). Índice único `facturas_emisor_numero (nit_emisor, número normalizado)`. Se mantienen `UNIQUE (cufe)`, `UNIQUE (hash_sha256)` y `facturas_numero`. |
| `recibidos` | `documento_id` (UNIQUE), `municipio_id`, `responsable`, `usuario_validacion_id`, `fecha_validacion`, `observaciones` | `recibidos_control_dual`. Índice único `recibidos_constancia` sobre el número normalizado. |
| `pagos` | `usuario_id`, `evidencia jsonb` (cálculo del disponible) | `pagos_simulados CHECK (es_simulado)` |
| `alertas` | `bloquea_pago boolean` (por defecto false) | Índices `alertas_solicitud` y `alertas_tipo` |
| `outbox` | `lease_token uuid`, `lease_hasta timestamptz`, `consumidor text` | Índice parcial `outbox_reclamables (created_at)` para estados distintos de PROCESADO |
| `aportes` | `reactivado_por` (FK a usuarios), `reactivaciones integer` (por defecto 0) | `CHECK (reactivaciones >= 0)` |
| `revisiones` | `solicitud_id`, `evidencia_evaluada`, `huella_datos`, `version_politica`, `version_modelo` | `revisiones_decision` (APROBAR, RECHAZAR o SOLICITAR_ACLARACION). Índice único `revisiones_decision_final (alerta_id)` para APROBAR y RECHAZAR. |

Las filas heredadas tienen `documento_id` nulo y se muestran como `LEGADO_DEMO_SIN_BINARIO`.

### Estados

| Entidad | Estados usados en la Fase C |
|---|---|
| Factura | `PENDIENTE` → `VALIDADA` o `RECHAZADA`. Las bloqueadas no se insertan; quedan en `intentos_bloqueados`. |
| Recibido | `PENDIENTE` → `VALIDADO` o `RECHAZADO` |
| Pago | `CONFIRMADO` (simulado) |
| Solicitud | `BLOQUEADA`, `REVISION`, `ASIGNADA`, `RECHAZADA` (rechazo en revisión). Una solicitud aprobada pero sin saldo al revalidar pasa a `BLOQUEADA`. |
| Alerta | `ABIERTA` → `EN_REVISION` (aclaración) → `CERRADA` |
| Aporte | Además de la Fase B: `RECHAZADO` o `RETIRADO` → `PROMETIDO` (reactivación) |
| Evento outbox | `PENDIENTE` → `PROCESADO`, o `ERROR` → reintento → `PROCESADO`. Tras `maxIntentos` (8) queda en `ERROR`. |

### Estado tras la Fase C

| Base | Migraciones |
|---|---|
| `escudo_test` y `escudo_dev` (locales) | 001 a 006 |
| Neon development | 001 a 006 (004–006 aplicadas el 13/12/2026; cuadre verificado antes y después) |

## Cambios de la adenda (migración 007)

`escudo.extracciones_factura` es la evidencia de la extracción asistida, una fila por factura:
- `campos_extraidos`, `lineas_extraidas` y `comparacion_precios`: lo que leyó el extractor de Persona 2.
- `valores_registrados` y `correcciones`: lo que registró el usuario, con `usuario_id` y `created_at`.
- `controles`: observaciones y homologación de impuestos.
- `hash_sha256` y `documento_id`: vínculo con el soporte.

Un disparador la hace de solo anexar. La migración solo crea objetos nuevos. Está aplicada en `escudo_test` y
`escudo_dev` locales, **no** en Neon. Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).
