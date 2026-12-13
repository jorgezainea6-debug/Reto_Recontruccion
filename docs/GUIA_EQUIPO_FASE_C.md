# Guía del equipo · Fase C

Punto de partida para trabajar con el control documental, los modelos y la revisión humana. Las Fases A y B están en [GUIA_EQUIPO_FASES_A_B.md](GUIA_EQUIPO_FASES_A_B.md).

## Qué se agregó

| Bloque | Qué hace | Detalle |
|---|---|---|
| C1 Facturas | Registro con soporte, duplicidades globales, DIAN simulada y validación con control dual | [CONTROL_DOCUMENTAL.md](CONTROL_DOCUMENTAL.md) |
| C2 Recibidos | Entregas parciales y totales con constancia única y control dual | Ídem |
| C3 Conciliación y pagos | Disponible por factura y pagos simulados que no alteran lo asignado | Ídem |
| C4 Modelos | Adaptador del contrato de Persona 2 (REAL, SIMULADO o NO_EVALUADO), fuera de los bloqueos | [INTEGRACION_ML.md](INTEGRACION_ML.md) |
| C4.1 Proveedores | Inscripción, RUES simulado y cupo reducido por inscripción tardía | Ídem |
| C5 Revisión | Alertas por hallazgo, revisión humana y revalidación antes de reservar | Ídem |
| C6 Outbox → ClickHouse | `npm run sync:events` con arriendos, reintentos y deduplicación por `event_id` | [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#consumidor-hacia-clickhouse-c6) |
| C7 Necesidades y tablero | `GET /api/necesidades` (cobertura y brechas) y `GET /api/dashboard` (sin doble conteo) | [API.md](API.md#fase-c-control-documental-modelos-y-revisión) |
| C8 Reactivación | `POST /api/aportes/reactivar`: RECHAZADO o RETIRADO → PROMETIDO con soporte nuevo | Ídem |

## Preparar el entorno

1. Ejecuta `npm install`.
2. Aplica las migraciones sobre tu base **local**: `npm run db:migrate`. Exporta antes `DATABASE_URL` y `DATABASE_URL_UNPOOLED` apuntando a `escudo_dev` o `escudo_test`.
   - Neon development ya tiene las migraciones 001 a 006 (13/12/2026). Úsala solo para leer: las escrituras de prueba van a `escudo_dev` o `escudo_test`.
3. Opcional: define `ML_API_URL` con la URL del servicio Python de Persona 2. Sin ella, la demo usa fixtures etiquetados `SIMULADO`.

## Para frontend (Persona 3)

Flujo de pantallas sugerido, con las rutas de [API.md](API.md#fase-c-control-documental-modelos-y-revisión):

1. **Facturas:** formulario con archivo. Lee el archivo como base64 en el navegador (`FileReader`) y envía `soporte: { nombre_archivo, tipo_mime, contenido_base64 }` (2 MB como máximo).
   - Antes de enviar, llama a `POST /api/facturas/evaluar` para mostrar el resultado previo.
   - Ante un 409, muestra `error.code` y `error.details.motivos`.
2. **Bandeja de validación** (REVISOR): `GET /api/facturas` y `GET /api/recibidos` filtrando las pendientes; botones Aprobar y Rechazar.
   - Quien registró no puede validar: verás `403 CONTROL_DUAL`.
3. **Conciliación:** `GET /api/conciliacion` da una fila por asignación con barras facturado / recibido / pagado y el `monto_habilitado_pago`.
4. **Pagos** (COORDINADOR): `POST /api/pagos/evaluar` para calcular y `POST /api/pagos` para registrar. Indica siempre que el pago es **simulado**.
5. **Alertas y revisiones:** `GET /api/alertas?estado=ABIERTA` y `POST /api/revisiones`.
   - Muestra `modelos.precio` (referencia, límite, desviación) y `modelos.proveedor`, con su `origen`.
   - Si el origen es `SIMULADO`, añade la etiqueta «fixture demo».
6. **Tablero y necesidades:** `GET /api/dashboard` para la vista general y `GET /api/necesidades?estado=SIN_COBERTURA` para el mapa de brechas. Resalta `alerta: BRECHA_URGENTE`.
7. **Aportes rechazados o retirados** (COORDINADOR): botón «Reactivar» que pide un soporte nuevo; después el aporte vuelve al flujo verificar → habilitar.
8. **Descarga de soportes:** enlace a `/api/documentos/{id}`. El navegador envía la cookie; no copies el archivo en el almacenamiento local.

Reglas:

- Montos y cantidades llegan como cadenas: no los conviertas a `number` para operar.
- Vuelve a consultar `presupuesto`, `rubros` y `conciliacion` después de cada escritura.
- Usa una `clave_idempotencia` nueva por intento de usuario y la misma para los reintentos de red.

## Para Persona 2

Lee la sección «Para Persona 2» de [INTEGRACION_ML.md](INTEGRACION_ML.md).

- Lo esencial: publicar el servicio con `/evaluar/precio` y `/evaluar/proveedor/{nit}` y entregar la URL base.
- El motor traduce `efecto_motor`, nunca bloquea por un modelo y trata cualquier respuesta inválida como `NO_DISPONIBLE`, lo que lleva a revisión.
- Para analítica, consume los eventos de [CONTRATOS_INTEGRACION.md](CONTRATOS_INTEGRACION.md#eventos-outbox-fase-c) y deduplica por `event_id`. Cuando ClickHouse esté configurado, `npm run sync:events` llena `raw_eventos_outbox`.

## Usuarios para la demo

| Paso | Usuario |
|---|---|
| Reservar, facturar y registrar recibidos | ACTOR 1 (`demoId("usuario", 0)`) |
| Validar facturas y recibidos, revisar alertas | REVISOR (usuario 7) |
| Pagar, inscribir proveedores | COORDINADOR (usuario 6) |
| Consultar todo sin escribir | AUDITOR (usuario 8) |

## Pruebas

`npm run test` ejecuta 126 pruebas contra `escudo_test` local:

| Grupo | Pruebas |
|---|---:|
| Fases A y B | 76 (tres aserciones ajustadas al nuevo resultado del motor) |
| `documental-postgres` | 22 (C1–C3, con rollback por caso) |
| `documental-concurrency` | 9 (carreras reales y reversión) |
| `motor-postgres` | 11 (C4, C4.1 y C5) |
| `fase-c-p1-postgres` | 8 (C6 reintentos, arriendos y consumidores concurrentes; C7 cobertura y tablero sin doble conteo; C8 reactivación) |

La forma de ejecutarlas está en la guía de las Fases A y B.
