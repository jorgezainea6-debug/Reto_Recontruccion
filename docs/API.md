# API de ESCUDO · Fases B, C y D

Rutas App Router con runtime Node.js, en el mismo origen que el frontend. Las fórmulas y reglas están en [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md).

## Convenciones

- Éxito: `{ "ok": true, "data": … }`. Error: `{ "ok": false, "error": { "code", "message", "details"? } }`. `GET /api/health` conserva su formato de la Fase A.
- Todas las respuestas llevan `Cache-Control: private, no-store`. No caches saldos en el cliente: vuelve a pedir `presupuesto` y `rubros` después de cada escritura.
- Los GET reciben parámetros por query string. Los POST requieren `Content-Type: application/json`, cuerpo de 64 KB como máximo y mismo origen (si se envía `Origin`).
- Los esquemas Zod son estrictos: un campo desconocido devuelve 422.
- Dinero: cadena con 2 decimales (`"15000000.00"`). Cantidades, precios unitarios y porcentajes: cadena con hasta 4 decimales. Fechas DATE: `"AAAA-MM-DD"`.
- Toda escritura requiere `clave_idempotencia` (8 a 128 caracteres `[A-Za-z0-9_.:-]`) y `justificacion` (3 a 1500 caracteres). Para reintentar, usa la misma clave.
- La identidad (usuario, rol, actor) sale exclusivamente de la cookie de sesión.
- **Paginación.** Los listados (`GET` de emergencias, actores, aportes, asignaciones y auditoría) aceptan `limite` (entero de 1 a 500, por defecto 100) y `desplazamiento` (entero ≥ 0, por defecto 0). El orden es estable. Si una página devuelve exactamente `limite` filas, pide la siguiente con `desplazamiento += limite`. Un valor fuera de rango responde `422 ENTRADA_INVALIDA`. `presupuesto` y `rubros` no se paginan.

### Códigos HTTP

| HTTP | Uso |
|---|---|
| 200 | Operación ejecutada. Incluye evaluaciones con `estado: "BLOQUEADA"`. |
| 400 | `JSON_INVALIDO`, `JSON_REQUERIDO` |
| 401 | `SESION_INVALIDA`, `CREDENCIAL_INVALIDA` |
| 403 | `ACCESO_DENEGADO`, `CONTROL_DUAL`, `ACTOR_NO_AUTORIZADO`, `ORIGEN_INVALIDO`, `DESTINO_NO_AUTORIZADO`, `DEMO_DESACTIVADA` |
| 404 | `EMERGENCIA_NO_ENCONTRADA`, `APORTE_NO_ENCONTRADO`, `ASIGNACION_NO_ENCONTRADA`, `RELACION_INVALIDA` (emergencia inexistente). Fase C: `FACTURA_NO_ENCONTRADA`, `RECIBIDO_NO_ENCONTRADO`, `DOCUMENTO_NO_ENCONTRADO`, `ALERTA_NO_ENCONTRADA`, `PROVEEDOR_NO_ENCONTRADO` |
| 409 | Conflictos de negocio: `RESERVA_RECHAZADA`, `CLAVE_REUTILIZADA`, `CONFLICTO_CONCURRENCIA`, `CONFLICTO_INTEGRIDAD`, `TRANSICION_INVALIDA`, `SOPORTE_REQUERIDO`, `RETIRO_INVALIDO`, `RETIRO_COMPROMETE_OBLIGACIONES`, `PORCENTAJE_EXCESIVO`, `PISO_MINIMO`, `PRESUPUESTO_INSUFICIENTE`, `SIMULACION_DESACTUALIZADA`, `REASIGNACION_INVALIDA`, `SIN_CAMBIOS`, `CANCELACION_INVALIDA`, `OBLIGACION_DOCUMENTAL`, `RESPALDO_INCONSISTENTE`, `EMERGENCIA_INACTIVA`. Fase C: `FACTURA_BLOQUEADA`, `FACTURA_DUPLICADA`, `FACTURA_NO_VALIDABLE`, `RECIBIDO_BLOQUEADO`, `RECIBIDO_DUPLICADO`, `RECIBIDO_NO_VALIDABLE`, `PAGO_BLOQUEADO`, `APROBACION_INVALIDADA`, `ALERTA_CERRADA`, `PROVEEDOR_NO_VALIDABLE`, `PROVEEDOR_YA_INSCRITO`, `PROVEEDOR_NO_DEMO`, `DOCUMENTO_ALTERADO` |
| 422 | `ENTRADA_INVALIDA` (con `details.campos`), `CONJUNTO_INVALIDO`, `RESTRICCION_FINANCIACION`, `SOPORTE_INVALIDO` |
| 503 | `SERVICIO_NO_DISPONIBLE`, `MIGRACION_PENDIENTE`, `SESION_NO_CONFIGURADA`, `DEMO_NO_CONFIGURADA` |

Los errores no exponen SQL, trazas ni datos internos.

## Sesión

`POST /api/sesion` con `{ "credencial": "…" }` devuelve el usuario (`id`, `rol`, `actor_id`) y crea la cookie `escudo_demo`: HttpOnly, SameSite=Strict, `path=/api`, válida 1 hora y firmada con `SESSION_SECRET`.

`DELETE /api/sesion` cierra la sesión: borra la cookie y responde `{ "ok": true, "data": { "sesion": "CERRADA" } }`. No exige una sesión vigente, así que repetirlo no falla. Una petición de otro origen recibe 403. La firma no tiene lista de revocación: una copia de la cookie obtenida antes de cerrar sigue siendo válida hasta que vence, a la hora.

Cada entorno privado necesita `SESSION_SECRET`, `DEMO_MODE=true` y `DEMO_CREDENTIALS`, un mapa JSON de UUID de usuario demo a credencial aleatoria individual. Para generarlo o completarlo ejecuta `npx tsx scripts/setup-demo.ts`. Si el mapa ya existe, conserva cada valor y solo agrega los usuarios demo que falten. No imprime credenciales. Entrega por canal seguro solo la credencial necesaria, nunca el mapa ni el secreto. No guardes credenciales en el bundle, en URLs ni en el almacenamiento del navegador.

| Usuario demo | UUID | Rol |
|---|---|---|
| Usuario DEMO 1 a 5 | `demoId("usuario", 0..4)` | ACTOR (actores 1 a 5) |
| Usuario DEMO 6 | `9334359a-b695-5256-aab2-d6825c7afdf3` | COORDINADOR |
| Usuario DEMO 7 | `296096df-24c8-523e-852e-ede9e17670e2` | REVISOR |
| Usuario DEMO 8 | `9b05a923-daeb-51d7-9022-caae91162f78` | AUDITOR (solo lectura; migración 003) |

## Endpoints

| Método y ruta | Roles | Entrada | `data` |
|---|---|---|---|
| GET /api/emergencias | Todos (ACTOR: solo donde tiene aportes) | `limite?`, `desplazamiento?` | Emergencias demo |
| POST /api/emergencias | COORDINADOR | `codigo, nombre, tipo, descripcion, fecha_inicio` | Emergencia y rubro `reserva` al 5 % |
| GET /api/actores | Todos (ACTOR: solo el suyo) | `limite?`, `desplazamiento?` | `id, nombre, tipo, departamento, municipio, estado` |
| POST /api/actores | COORDINADOR | `nit, nombre, tipo (PUBLICO\|PRIVADO\|ONG\|COOPERACION), departamento, municipio` | Actor ACTIVO |
| GET /api/aportes | COORDINADOR, AUDITOR, ACTOR (solo propios) | `emergencia_id`, `limite?`, `desplazamiento?` | Aportes con `neto` y `comprometido` |
| POST /api/aportes | COORDINADOR | `emergencia_id, actor_id, monto, fuente, referencia_soporte, fecha, moneda? ("COP"), restricciones_financiacion?` | Aporte PROMETIDO |
| POST /api/aportes/verificar | COORDINADOR | `emergencia_id, aporte_id` | Aporte VERIFICADO |
| POST /api/aportes/habilitar | COORDINADOR | `emergencia_id, aporte_id` | Aporte HABILITADO; recalcula topes |
| POST /api/aportes/rechazar | COORDINADOR | `emergencia_id, aporte_id` | Aporte RECHAZADO |
| POST /api/aportes/retirar | COORDINADOR | `emergencia_id, aporte_id, tipo (VOLUNTARIO\|INEVITABLE), monto, soporte_retiro` | `{ aporte, presupuesto }` |
| GET /api/presupuesto | Todos (ACTOR: si participa) | `emergencia_id` | Agregados de la emergencia |
| GET /api/rubros | Todos (ACTOR: si participa) | `emergencia_id` | Rubros con tope, saldo firmado, déficit y estado |
| POST /api/rubros | COORDINADOR | `emergencia_id, codigo, nombre, porcentaje_maximo, piso_minimo? (COP)` | Rubro proyectado |
| POST /api/rubros/simular | COORDINADOR | `emergencia_id, porcentajes:[{rubro_id, porcentaje_maximo}]` (todos los rubros activos) | `{ version, porcentaje_total, valida, restricciones, rubros }`. Sin escrituras. |
| POST /api/rubros/reasignar | COORDINADOR | Lo mismo que simular, más `version` | Presupuesto y rubros nuevos |
| GET /api/asignaciones | Todos (ACTOR: propias; REVISOR: con alertas) | `emergencia_id`, `limite?`, `desplazamiento?` | Asignaciones con su solicitud |
| POST /api/asignaciones/evaluar | COORDINADOR, ACTOR (financiación propia) | Ver abajo, sin clave ni justificación | Evaluación. No reserva. |
| POST /api/asignaciones | COORDINADOR, ACTOR (financiación propia) | Ver abajo | Asignación o `409 RESERVA_RECHAZADA` |
| POST /api/asignaciones/cancelar | COORDINADOR | `emergencia_id, asignacion_id, monto?` | `{ asignacion, liberado, presupuesto }` |
| GET /api/auditoria | `tipo=auditoria\|movimientos`: COORDINADOR, AUDITOR. `tipo=observadas`: además REVISOR | `emergencia_id, tipo?, limite?, desplazamiento?` | Registros, del más reciente al más antiguo |

Todas las escrituras de la tabla requieren además `clave_idempotencia` y `justificacion`, salvo `evaluar`. Una evaluación no admite reintentos idempotentes y cada llamada queda auditada como evaluación nueva.

### Entrada de evaluación y reserva

```json
{
  "emergencia_id": "dd1d192d-8c35-5ca5-b2cd-25115aa9711c",
  "actor_id": "7d0008ba-a810-5c14-b928-099607e43a9a",
  "proveedor_id": "b40c82ff-42d2-5e75-a4e1-740b11650b5d",
  "rubro_id": "12b02cf1-cb83-57c1-bb60-c800865f1f1e",
  "producto_id": "eac99915-19a6-5e6f-a7e4-7b51ad3d6af4",
  "municipio_id": "D0001",
  "necesidad_id": null,
  "cantidad": "10000",
  "precio_unitario": "1500",
  "autorizar_demo": true,
  "clave_idempotencia": "reserva-7c1f…",
  "justificacion": "Compra de agua potable para D0001"
}
```

`monto_total` se calcula en el servidor. Si se envía, la petición se rechaza con 422. `autorizar_demo` solo tiene efecto con `DEMO_MODE=true` (consulta [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md#evaluación-preventiva)).

## Respuestas reales

Las capturas siguientes vienen de `next start` contra una base PostgreSQL local con el seed (`escudo_dev`), con sesión de COORDINADOR.

### GET /api/presupuesto → 200

```json
{
  "ok": true,
  "data": {
    "emergencia_id": "dd1d192d-8c35-5ca5-b2cd-25115aa9711c",
    "codigo": "ESCUDO-DEMO-001",
    "moneda": "COP",
    "presupuesto_total": "1000000000.00",
    "asignado_acumulado": "720000000.00",
    "pagado": "600000000.00",
    "comprometido_pendiente": "120000000.00",
    "saldo_global": "280000000.00",
    "saldo_operativo_neto": "230000000.00",
    "disponible_operativo": "230000000.00",
    "reserva_contingencia": "50000000.00",
    "deficit_global": "0.00",
    "deficit_por_rubro": "0.00",
    "saldo_no_distribuido": "0.00"
  }
}
```

### GET /api/rubros → 200 (agua y reserva)

```json
[
  {
    "rubro_id": "12b02cf1-cb83-57c1-bb60-c800865f1f1e", "codigo": "AGUA", "nombre": "Agua y saneamiento",
    "es_reserva": false, "activo": true, "porcentaje_maximo": "30.0000", "piso_minimo": "0.00",
    "asignado_acumulado": "280000000.00", "pagado": "280000000.00", "tope": "300000000.00",
    "comprometido_pendiente": "0.00", "saldo": "20000000.00", "deficit": "0.00",
    "disponible": "20000000.00", "estado": "ABIERTO"
  },
  {
    "rubro_id": "c1739d37-a809-50cc-b01f-debecd039603", "codigo": "RESERVA", "nombre": "Reserva de contingencia",
    "es_reserva": true, "activo": true, "porcentaje_maximo": "5.0000", "piso_minimo": "0.00",
    "asignado_acumulado": "0.00", "pagado": "0.00", "tope": "50000000.00",
    "comprometido_pendiente": "0.00", "saldo": "50000000.00", "deficit": "0.00",
    "disponible": "0.00", "estado": "RESERVADO"
  }
]
```

Para el frontend: muestra `saldo` con signo, `deficit` aparte, `disponible` como capacidad del rubro y `disponible_operativo` como límite global. Que un rubro tenga saldo positivo no autoriza por sí solo una reserva.

### POST /api/asignaciones/evaluar (25 M en agua) → 200

```json
{
  "ok": true,
  "data": {
    "estado": "BLOQUEADA", "resultado_presupuestal": "BLOQUEADA",
    "controles_estadisticos": "NO_EVALUADOS", "riesgo_integral": "NO_EVALUADO",
    "excepcion_demo": false, "motivos": ["RUBRO_INSUFICIENTE"],
    "monto_total": "25000000.00", "limite_efectivo": "20000000.00",
    "disponible_operativo": "230000000.00", "saldo_rubro": "20000000.00",
    "saldo_actor": "170000000.00", "saldo_financiable": "170000000.00", "cupo_proveedor": "110000000.00"
  }
}
```

### POST /api/asignaciones (15 M en agua) → 200

```json
{
  "ok": true,
  "data": {
    "solicitud_id": "7b915dd3-9c34-41d2-9e4f-b031ee56f5e2",
    "actor_id": "7d0008ba-a810-5c14-b928-099607e43a9a",
    "proveedor_id": "b40c82ff-42d2-5e75-a4e1-740b11650b5d",
    "rubro_id": "12b02cf1-cb83-57c1-bb60-c800865f1f1e",
    "producto_id": "eac99915-19a6-5e6f-a7e4-7b51ad3d6af4",
    "municipio_id": "D0001", "necesidad_id": null,
    "cantidad": "10000.0000", "precio_unitario": "1500.0000", "moneda": "COP",
    "estado": "ASIGNADA", "resultado_presupuestal": "CUMPLE",
    "controles_estadisticos": "NO_EVALUADOS", "riesgo_integral": "NO_EVALUADO",
    "excepcion_demo": true, "motivos": [],
    "monto_total": "15000000.00", "limite_efectivo": "20000000.00",
    "disponible_operativo": "230000000.00", "saldo_rubro": "20000000.00",
    "saldo_actor": "170000000.00", "saldo_financiable": "170000000.00", "cupo_proveedor": "20000000.00",
    "asignacion_id": "ff80ff70-b74b-44b2-9287-7d56c6a69b13",
    "respaldos": [{ "aporte_id": "e44a33eb-4830-521e-b479-fab8b8366af3", "monto": "15000000.00" }]
  }
}
```

Después de esta reserva, agua queda con `asignado_acumulado` 295 M, `saldo` y `disponible` 5 M, y `comprometido_pendiente` 15 M. Un reintento con la misma clave y los mismos datos devuelve la misma `asignacion_id`.

### Misma clave con otros datos → 409

```json
{ "ok": false, "error": { "code": "CLAVE_REUTILIZADA", "message": "La clave ya identifica otra operación." } }
```

### POST /api/asignaciones (25 M sobre 5 M de saldo) → 409

```json
{
  "ok": false,
  "error": {
    "code": "RESERVA_RECHAZADA",
    "message": "La solicitud no reservó recursos.",
    "details": {
      "estado": "BLOQUEADA", "resultado_presupuestal": "BLOQUEADA",
      "controles_estadisticos": "NO_EVALUADOS", "riesgo_integral": "NO_EVALUADO",
      "excepcion_demo": false, "motivos": ["RUBRO_INSUFICIENTE"],
      "monto_total": "25000000.00", "limite_efectivo": "5000000.00",
      "disponible_operativo": "215000000.00", "saldo_rubro": "5000000.00",
      "saldo_actor": "155000000.00", "saldo_financiable": "155000000.00", "cupo_proveedor": "110000000.00",
      "reserva_rechazada": true,
      "solicitud_id": "0ca2bebf-743d-4299-93fb-01a140524bc8",
      "operacion_id": "43360a80-9c64-4af9-8843-959b99c6f667"
    }
  }
}
```

La solicitud bloqueada, su alerta, la auditoría y el outbox quedan confirmados antes de responder. Una compra contra la reserva devuelve el mismo error con el motivo `RUBRO_CONTINGENCIA`.

### POST /api/asignaciones/cancelar → 200

```json
{
  "ok": true,
  "data": {
    "asignacion": {
      "id": "ff80ff70-b74b-44b2-9287-7d56c6a69b13",
      "monto_aprobado": "15000000.00", "monto_cancelado": "15000000.00", "estado": "CANCELADA",
      "fecha_aprobacion": "2026-12-12"
    },
    "liberado": "15000000.00",
    "presupuesto": { "saldo_global": "280000000.00", "disponible_operativo": "230000000.00" }
  }
}
```

El objeto se abrevió. Una segunda cancelación devuelve `409 CANCELACION_INVALIDA`.

### Seguridad

| Caso | Respuesta |
|---|---|
| Escritura sin cookie | `401 SESION_INVALIDA` |
| ACTOR llama a `/api/rubros/simular` | `403 ACCESO_DENEGADO` |
| ACTOR evalúa con `actor_id` de otro actor | `403 ACTOR_NO_AUTORIZADO` |

### POST /api/rubros/simular (agua 31 %, albergue 24 %) → 200, extracto

```json
{
  "valida": true, "restricciones": [],
  "agua": {
    "porcentaje_anterior": "30.0000", "porcentaje_propuesto": "31.0000",
    "tope_anterior": "300000000.00", "tope_nuevo": "310000000.00",
    "asignado_vigente": "280000000.00", "saldo_resultante": "30000000.00",
    "deficit": "0.00", "estado_resultante": "ABIERTO", "restricciones": []
  }
}
```

Para confirmar, envía a `/api/rubros/reasignar` los mismos `porcentajes` junto con la `version` devuelta.

## Ejemplo de consumo

```ts
async function consultar(credencial: string, emergenciaId: string) {
  const login = await fetch("/api/sesion", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credencial }), credentials: "same-origin",
  });
  if (!login.ok) throw new Error("Acceso no autorizado");
  return Promise.all(["presupuesto", "rubros"].map(async recurso => {
    const r = await fetch(`/api/${recurso}?emergencia_id=${emergenciaId}`, { cache: "no-store" });
    const body = await r.json();
    if (!body.ok) throw new Error(body.error.code);
    return body.data;
  }));
}
```

## Fase C: control documental, modelos y revisión

Reglas en [CONTROL_DOCUMENTAL.md](CONTROL_DOCUMENTAL.md) e [INTEGRACION_ML.md](INTEGRACION_ML.md). Requiere las migraciones 004, 005 y 006.

| Método y ruta | Roles | Entrada | `data` |
|---|---|---|---|
| GET /api/proveedores | Todos (ACTOR: si participa) | `emergencia_id, limite?, desplazamiento?` | Inscripciones con cupo, RUES simulado y señal del modelo |
| POST /api/proveedores | COORDINADOR | `emergencia_id, nit, razon_social, fecha_constitucion, actividad_economica, departamento, municipio, tamano (MICRO\|PEQUENA\|MEDIANA\|GRANDE), cupo_solicitado` | `{ inscripcion (PENDIENTE), proveedor_id }` |
| POST /api/proveedores/validar | REVISOR, COORDINADOR (no quien inscribió) | `emergencia_id, proveedor_id, rut_validado, beneficiarios_finales_verificados, cupo_autorizado` | `{ inscripcion, rues, modelo, cupo_reducido }` |
| GET /api/facturas | Todos (ACTOR: propias) | `emergencia_id, asignacion_id?, limite?, desplazamiento?` | Facturas sin binario, con `soporte` |
| POST /api/facturas | ACTOR propietario, COORDINADOR | `emergencia_id, asignacion_id, nit_emisor, numero, cufe (96 hex), producto_id, cantidad, precio_unitario, fecha_factura, soporte`, opcional `extraccion_asistida` (booleano) | `{ factura, estado (PENDIENTE_VALIDACION\|REVISION), observaciones, validacion_dian, extraccion }` o 409. Con `extraccion_asistida`, el servidor reextrae el soporte con `/api/py/facturas/extraer` y guarda en la auditoría la extracción y las `correcciones` (`CORREGIDO`/`DIGITADO`); `extraccion.estado`: `EXTRAIDA`, `NO_DISPONIBLE` o `NO_CORRESPONDE`. Nunca bloquea |
| POST /api/facturas/evaluar | ACTOR, COORDINADOR | Lo mismo, sin clave ni justificación | Vista previa: `estado (REGISTRABLE\|REVISION\|BLOQUEADA\|DUPLICADA)`. No escribe. |
| POST /api/facturas/validar | REVISOR, COORDINADOR (no quien registró) | `emergencia_id, factura_id, decision (APROBAR\|RECHAZAR)` | `{ factura }` o `409 FACTURA_NO_VALIDABLE` |
| GET /api/recibidos | Todos (ACTOR: propios) | `emergencia_id, asignacion_id?, factura_id?, limite?, desplazamiento?` | Constancias |
| POST /api/recibidos | ACTOR propietario, COORDINADOR | `emergencia_id, factura_id, numero_constancia, cantidad_recibida, fecha_recibido, municipio_id, producto_id, responsable, soporte` | `{ recibido, estado, alcance }` o 409 |
| POST /api/recibidos/validar | REVISOR, COORDINADOR (no quien registró) | `emergencia_id, recibido_id, decision` | `{ recibido, alcance }` |
| GET /api/conciliacion | Todos (ACTOR: propias) | `emergencia_id, asignacion_id?, limite?, desplazamiento?` | Una fila por asignación (campos abajo) |
| GET /api/pagos | Todos (ACTOR: propios) | `emergencia_id, asignacion_id?, factura_id?, limite?, desplazamiento?` | Pagos simulados |
| POST /api/pagos | COORDINADOR | `emergencia_id, factura_id, monto` | `{ pago, conciliacion }` o `409 PAGO_BLOQUEADO` |
| POST /api/pagos/evaluar | COORDINADOR, REVISOR, AUDITOR | `emergencia_id, factura_id, monto` | `{ estado (HABILITADO\|BLOQUEADO), motivos, calculo }`. No escribe. |
| GET /api/documentos/{id} | COORDINADOR, REVISOR, AUDITOR, ACTOR dueño | — | Archivo adjunto con cabecera `X-Documento-Sha256` |
| GET /api/alertas | Todos (ACTOR: de sus solicitudes) | `emergencia_id, estado?, tipo?, solicitud_id?, limite?, desplazamiento?` | Alertas con `requiere_revision`, `bloquea_pago`, `detalle` |
| GET /api/revisiones | COORDINADOR, REVISOR, AUDITOR | `emergencia_id, alerta_id?, solicitud_id?, limite?, desplazamiento?` | `alerta_id, solicitud_id, usuario_revisor, decision, justificacion, evidencia_evaluada, fecha, version_politica, version_modelo` |
| POST /api/revisiones | REVISOR, COORDINADOR (no quien creó la solicitud) | `emergencia_id, alerta_id, decision (APROBAR\|RECHAZAR\|SOLICITAR_ACLARACION)` | Revisión; con la última aprobación, la asignación o `409 RESERVA_RECHAZADA` |
| GET /api/necesidades | Todos | `emergencia_id, municipio_id?, producto_id?, rubro_id?, estado? (SIN_COBERTURA\|PARCIAL\|CUBIERTA\|SOBRECOBERTURA), limite?, desplazamiento?` | Cobertura por necesidad (campos abajo) |
| GET /api/dashboard | COORDINADOR, REVISOR, AUDITOR | `emergencia_id` | `presupuesto, rubros, ejecucion_documental, solicitudes, alertas, cola_revision, necesidades, outbox` |
| POST /api/aportes/reactivar | COORDINADOR | `emergencia_id, aporte_id, referencia_soporte` (distinta de la anterior) | Aporte en `PROMETIDO` con `reactivaciones` + 1, o `409 TRANSICION_INVALIDA` / `SOPORTE_REQUERIDO` |

Todas las escrituras requieren `clave_idempotencia` y `justificacion`.

- **`soporte`:** `{ "nombre_archivo", "tipo_mime" (application/pdf | image/png | image/jpeg | application/xml), "contenido_base64" }`, con 2 MB como máximo. Solo los POST de facturas y recibidos aceptan cuerpos de hasta 3 MB.
- **Bloqueos documentales:** responden 409 con el código del bloqueo y `details: { estado: "BLOQUEADA", motivos, operacion_id }`. La evidencia ya está confirmada.
- **`POST /api/asignaciones` y `/evaluar`:** mantienen la entrada de la Fase B. La respuesta suma `resultado_inicial`, `hallazgos`, `modelos`, `territorial`, `huella_datos`, `version_modelo` y `version_politica`. `controles_estadisticos` toma los valores `EVALUADOS` (REAL), `SIMULADOS` (fixtures) o `NO_DISPONIBLES`. `riesgo_integral` toma `BAJO`, `AVISO` o `REVISION`.

Motivos de bloqueo de factura: `ASIGNACION_NO_VIGENTE`, `PROVEEDOR_NO_AUTORIZADO`, `NIT_EMISOR_DISTINTO`, `PRODUCTO_DISTINTO`, `FECHA_INVALIDA`, `MONTO_INVALIDO`, `CANTIDAD_EXCEDIDA`, `MONTO_EXCEDIDO`, `DIAN_NO_ENCONTRADA`, `DIAN_DATOS_INCONSISTENTES` y `FACTURA_DUPLICADA`. Observaciones que dejan la factura en revisión: `PRECIO_DIFERENTE` y `DIAN_NO_DISPONIBLE`.

Motivos de recibido: `RECIBIDO_DUPLICADO`, `FACTURA_NO_ACTIVA`, `ASIGNACION_NO_VIGENTE`, `PRODUCTO_DISTINTO`, `MUNICIPIO_DISTINTO`, `FECHA_INVALIDA`, `CANTIDAD_EXCEDE_FACTURA` y `CANTIDAD_EXCEDE_AUTORIZADA`.

Motivos de pago: `FACTURA_NO_VALIDADA`, `ASIGNACION_NO_VIGENTE`, `SIN_RECIBIDO_VALIDADO`, `PROVEEDOR_NO_AUTORIZADO`, `ALERTA_BLOQUEANTE`, `FINANCIACION_SIN_RESPALDO` y `MONTO_EXCEDE_DISPONIBLE`.

**Necesidades (C7):** cada fila trae `necesidad_id`, `periodo`, `municipio`, `rubro`, `producto`, `unidad`, `urgencia`, `cantidad_necesaria`, `cantidad_asignada_vigente` (proporcional a lo no cancelado), `cantidad_recibida_validada`, `brecha_asignacion`, `brecha_entrega`, `cobertura` y `cobertura_entrega` (porcentajes con dos decimales), `estado` y `alerta`. `alerta` vale `REVISION_SOBRECOBERTURA`, `BRECHA_URGENTE` (sin cobertura y urgencia ≥ 4) o `null`. Una solicitud que causaría sobrecobertura no se bloquea: va a revisión (`POSIBLE_DUPLICIDAD_TERRITORIAL`) y no cuenta como cobertura hasta aprobarse.

**Tablero (C7):** `ejecucion_documental` agrega primero por factura y después suma, así que varios recibidos o pagos de una misma factura no se cuentan dos veces. Trae `facturas`, `monto_facturado`, `monto_facturado_validado`, `monto_recibido_validado`, `monto_pagado`, `monto_disponible_por_factura` y `pagos_simulados: true`. `presupuesto` sale de las mismas vistas que `GET /api/presupuesto`.

**Reactivación (C8):** solo para aportes `RECHAZADO` o `RETIRADO`. El aporte vuelve a `PROMETIDO` con `monto_retirado = 0`, sin verificador ni habilitador. No suma fondos hasta pasar otra vez por `verificar` y `habilitar`. La auditoría y los movimientos anteriores se conservan.

Respuestas reales en `escudo_dev`:

```text
200 GET /api/necesidades (actor)                {"CUBIERTA":5,"SIN_COBERTURA":35}
200 GET /api/dashboard (coordinador)            facturas 6, facturado 735 M, recibido validado 692 M, pagado 610 M, disponible 82 M
403 GET /api/dashboard (actor)                  ACCESO_DENEGADO
200 POST /api/aportes/reactivar (coordinador)   {"estado":"PROMETIDO","reactivaciones":1}; el reintento con la misma clave devuelve el mismo aporte
409 POST /api/aportes/reactivar (ya PROMETIDO)  TRANSICION_INVALIDA
409 POST /api/aportes/habilitar sin verificar   TRANSICION_INVALIDA
```

### Respuestas reales (`escudo_dev`, 13/12/2026)

`POST /api/facturas` (FE-1001, 10.000 botellas a 1.500) → 200:

```json
{ "estado": "PENDIENTE_VALIDACION", "observaciones": [],
  "factura": { "monto_total": "15000000.00", "estado": "PENDIENTE", "nit_emisor": "DEMOP1",
    "soporte": "SOPORTE_CON_HUELLA", "hash_sha256": "916a417e23d3…" },
  "validacion_dian": { "resultado": "VALIDADA_SIMULADA", "origen": "SIMULADA", "oficial": false, "diferencias": [] } }
```

El mismo CUFE con otro número → `409 FACTURA_DUPLICADA`, con `details.motivos: ["FACTURA_DUPLICADA", …]` y sin el identificador de la factura original.

`POST /api/pagos` por 15.000.000, con 8.000 botellas validadas → `409 PAGO_BLOQUEADO` (`MONTO_EXCEDE_DISPONIBLE`). Por 10.000.000 → 200. Después, `GET /api/conciliacion`:

```json
{ "estado_conciliacion": "PENDIENTE_PAGO", "monto_asignado_vigente": "15000000.00",
  "monto_facturado_validado": "15000000.00", "monto_recibido_validado": "12000000.00",
  "monto_pagado": "10000000.00", "monto_habilitado_pago": "2000000.00", "saldo_por_pagar": "5000000.00",
  "cantidad_autorizada": "10000.0000", "cantidad_recibida_validada": "8000.0000", "respaldo_suficiente": true }
```

Cada fila de conciliación incluye además `cantidad_facturada`, `cantidad_facturada_validada`, `cantidad_recibida`, `monto_facturado`, `saldo_por_facturar`, `saldo_por_entregar`, `facturas: [{ factura_id, facturado_validado, recibido_valorizado, pagado, disponible_pago }]` y `alertas`.

`POST /api/asignaciones` con 1.000 botellas a 2.000 → `409 RESERVA_RECHAZADA`, con `details.estado: "REVISION"`, `hallazgos: ["SOBRECOSTO_DETECTADO"]` y `modelos.precio: { estado: "ATIPICO", origen: "SIMULADO", precio_referencia: "1400.0000", limite_superior: "1750.0000" }`. Cuando el REVISOR la aprueba con `POST /api/revisiones`, la respuesta es 200 con `estado: "ASIGNADA"`.

## Fase D: sesión, catálogos, equidad y modelos reales

| Método y ruta | Roles | Entrada | `data` |
|---|---|---|---|
| GET /api/sesion | Cualquier sesión válida | Ninguna | `{ id, rol, actor_id, actor }` del usuario de la cookie. Sin sesión → 401 `SESION_INVALIDA` |
| GET /api/catalogos | Todos (ACTOR: si participa) | `emergencia_id` | `{ productos: [{ id, codigo, nombre, descripcion, unspsc, unidad_medida }], municipios: [{ codigo_divipola, nombre, departamento, poblacion, ipm, fuente, anio_referencia, es_demo }] }`. Solo productos activos y municipios con necesidades en la emergencia |
| GET /api/equidad | COORDINADOR, REVISOR, AUDITOR | `emergencia_id, agrupar? (tamano\|departamento\|municipio; por defecto tamano)` | `{ agrupacion, solicitudes, sinteticas, origen_modelos, grupos: [...], advertencias }` |

Cada elemento de `grupos` tiene:

- `grupo`, `muestra` y `muestra_pequena` (`n < 30`);
- `decision_inicial` y `decision_final`, como conteos;
- `bloqueo_presupuestal`, `revision_estadistica`, `aprobacion_humana` y `asignadas`;
- las tasas `tasa_bloqueo_presupuestal`, `tasa_revision_estadistica` y `tasa_asignacion`, como texto decimal con una cifra;
- `revisiones_resueltas` y `mediana_minutos_revision`.

Se cuenta una fila por solicitud única. Las advertencias recuerdan que los datos son sintéticos y que una diferencia entre tasas **no** demuestra discriminación.

### Señales de los modelos (`ML_API_URL`)

`evaluar`, `asignaciones` y `proveedores/validar` consultan los modelos de Persona 2 **antes** de abrir la transacción, sin bloqueos de base. Contrato v0.2.0:

- `POST {ML_API_URL}/evaluar/precio` con `{ producto, codigo_producto, unidad_medida, cantidad, precio_unitario, region }`;
- `GET {ML_API_URL}/evaluar/proveedor/{nit}`.

Las respuestas se validan con zod. Python nunca asigna, cambia presupuesto ni paga: solo devuelve señales. En Vercel, `ML_API_URL=mismo-despliegue` usa `https://$VERCEL_URL/api/py`. La cabecera `x-vercel-protection-bypass` solo se envía a hosts del propio proyecto.

La evidencia insuficiente, de precio o de historial del proveedor, **siempre** envía a REVISION. El efecto que sugirió el modelo queda en `detalle.efecto_sugerido` de la alerta.

### DIAN simulada: serie firmada `SIM-`

Además del catálogo fijo (`FE-1001`…), con `DEMO_MODE=true` y `DIAN_SIM_SECRET` (mínimo 32 caracteres, solo en el servidor) se reconocen las facturas con número `SIM-…` cuyo `cufe` sea `HMAC-SHA384(DIAN_SIM_SECRET, "escudo-dian-sim-v1|NIT|NUMERO|fecha|total")` en hexadecimal mayúscula. NIT y número van normalizados y el total lleva dos decimales. La validación devuelve `catalogo: "sintetico-firmado-v1"` y `oficial: false`. Cualquier otro CUFE da `DIAN_NO_ENCONTRADA`.

| Campo en `modelos.precio` / `modelos.proveedor` | Valores |
|---|---|
| `origen` | `REAL` (servicio Python), `SIMULADO` (fixture del seed, sin `ML_API_URL`) o `NO_EVALUADO` (falta el servicio, se agotó el tiempo, hubo un error HTTP o la respuesta no es válida) |
| `estado` | `NORMAL`, `ATIPICO`, `INSUFICIENTE` o `NO_DISPONIBLE`. Nunca es `NORMAL` cuando el modelo falla |
| `efecto` | `NINGUNO`, `AVISO` o `REVISION`. Los modelos nunca bloquean: `BLOQUEADA` solo proviene de restricciones obligatorias (presupuesto, cupo o validación) |
| Precio | `precio_referencia`, `limite_superior`, `desviacion_pct`, `precio_comparable`, `unidad_comparacion`, `nivel_referencia`, `observaciones`, `politica`, `advertencias` |
| Proveedor | `score_anomalia`, `percentil_anomalia`, `senales` (nivel y variables atípicas), `explicacion`, `fecha_evaluacion`, `politica`, `advertencias` |

Respuestas reales del 13/12/2026, con el FastAPI local y la emergencia `DEMO-D9`:

- Agua a 10.000 × 1.500 con DEMO-P-1: `ELEGIBLE`; precio `REAL/NORMAL/NINGUNO`, proveedor `REAL/NORMAL/NINGUNO`.
- Colchonetas a 520.000: `409 RESERVA_RECHAZADA`, `details.estado: "REVISION"`, precio `REAL/ATIPICO/REVISION`.
- DEMO-P-15: `409`, `REVISION`, proveedor `REAL/ATIPICO/REVISION`, percentil 0,9967, con señales como «96% de su valor en un solo contrato».

El recorrido completo está en [GUIA_DEMO.md](GUIA_DEMO.md).

## Adenda (rama `backend/adenda`, solo local)

Detalle completo, matriz de los 20 criterios y pendientes: [ADENDA_BACKEND.md](ADENDA_BACKEND.md).

- **Nuevo:** `GET /api/impacto?emergencia_id=` (COORDINADOR, REVISOR, AUDITOR). Indicadores monetarios por
  obligación única: asignado, facturado y pagado separados; observado, retenido y bloqueado; ahorro solo con
  evidencia; recuperado `NO_DISPONIBLE`.
- **Aditivo:** motivo `DISTRIBUCION_INVALIDA` en asignaciones; `clasificacion` en `GET /api/proveedores`;
  `senales_estadisticas` y observaciones `FACTURA_MULTILINEA`, `TOTAL_EXTRAIDO_DISTINTO`, `TOTALES_INCONSISTENTES` y
  `MONEDA_DISTINTA` en `POST /api/facturas`; `alertas_estadisticas` y motivo `CONCILIACION_INCONSISTENTE` en pagos.
