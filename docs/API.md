# API de ESCUDO · Fase B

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
| 403 | `ACCESO_DENEGADO`, `ACTOR_NO_AUTORIZADO`, `ORIGEN_INVALIDO`, `DESTINO_NO_AUTORIZADO`, `DEMO_DESACTIVADA` |
| 404 | `EMERGENCIA_NO_ENCONTRADA`, `APORTE_NO_ENCONTRADO`, `ASIGNACION_NO_ENCONTRADA`, `RELACION_INVALIDA` (emergencia inexistente) |
| 409 | Conflictos de negocio: `RESERVA_RECHAZADA`, `CLAVE_REUTILIZADA`, `CONFLICTO_CONCURRENCIA`, `CONFLICTO_INTEGRIDAD`, `TRANSICION_INVALIDA`, `SOPORTE_REQUERIDO`, `RETIRO_INVALIDO`, `RETIRO_COMPROMETE_OBLIGACIONES`, `PORCENTAJE_EXCESIVO`, `PISO_MINIMO`, `PRESUPUESTO_INSUFICIENTE`, `SIMULACION_DESACTUALIZADA`, `REASIGNACION_INVALIDA`, `SIN_CAMBIOS`, `CANCELACION_INVALIDA`, `OBLIGACION_DOCUMENTAL`, `RESPALDO_INCONSISTENTE`, `EMERGENCIA_INACTIVA` |
| 422 | `ENTRADA_INVALIDA` (con `details.campos`), `CONJUNTO_INVALIDO`, `RESTRICCION_FINANCIACION` |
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
