# Guía de demostración · ciclo completo

Recorrido: aporte → asignación → factura → recibido → pago simulado → auditoría → impacto. Usa una emergencia **nueva y aislada**: no modifica `ESCUDO-DEMO-001` ni Neon.

## Preparación local

Requisitos:

- PostgreSQL local en el puerto 5433 con `escudo_dev` migrada y sembrada.
- `.env.local` con `SESSION_SECRET` y `DEMO_CREDENTIALS`.
- El entorno virtual de Python con `requirements-dev.txt`.

```powershell
# 1. Modelos reales de Persona 2 (FastAPI). Sin base: POSTGRES_PORT=9 evita conectar al 5432.
$env:POSTGRES_HOST='127.0.0.1'; $env:POSTGRES_PORT='9'
python -m uvicorn api.index:app --port 8001 --host 127.0.0.1

# 2. Next.js contra escudo_dev y los modelos reales (otra terminal)
$env:DATABASE_URL='<url local de escudo_dev>'; $env:DATABASE_URL_UNPOOLED=$env:DATABASE_URL
$env:DEMO_MODE='true'; $env:ML_API_URL='http://127.0.0.1:8001/api/py'; $env:ML_TIMEOUT_MS='8000'
npx next dev -p 3100

# 3. Flujo completo (otra terminal)
$env:DEMO_DATABASE_URL='<url local de escudo_dev>'; $env:DEMO_MODE='true'
npx tsx --conditions=react-server scripts/demo-flujo.ts
```

El script se niega a ejecutarse en estos casos:

- el servidor no es `localhost`;
- la base no es `escudo_dev` local;
- falta la credencial de algún usuario demo.

No imprime secretos.

Sin `ML_API_URL`, los modelos aparecen como `SIMULADO`, y solo para los productos y proveedores del seed. Si el servicio falla o tarda, aparecen como `NO_EVALUADO` con efecto `REVISION`, nunca como `NORMAL`.

## Resultado real (13/12/2026, emergencia `DEMO-D9-20261213125116`)

Los modelos se ejecutaron con origen **REAL**: `anomalias-proveedores` y el modelo de sobrecostos v0.2.0, con política 2026-12-12.

| # | Paso | Resultado obtenido |
|---|---|---|
| 1 | Emergencia aislada y rubros | AGUA 2 %, ALBERGUE 40 %, OTROS 53 % y RESERVA 5 % (automático) |
| 2 | Aportes 450 M + 550 M, verificados y habilitados | Total 1.000.000.000,00; Agua disponible 20.000.000,00 |
| 3 | Inscripción y validación de DEMO-P-1 | VALIDADO. Modelo 2 REAL: BAJO → NORMAL, percentil 0,35 %. Cupo 150 M (inscripción tardía, política del 50 %) |
| 4 | Inscripción y validación de DEMO-P-15 | VALIDADO. Modelo 2 REAL: ALTO → ATIPICO, percentil 99,67 %, efecto REVISION, con señales explicadas |
| 5 | Evaluación previa de 15 M de agua (10.000 × 1.500) | ELEGIBLE. Precio REAL NORMAL y proveedor REAL NORMAL |
| 6 | Reserva de 15 M | Asignación creada |
| 7 | Saldo del rubro Agua | 5.000.000,00 |
| 8 | Compra de 10 M de agua sobre un saldo de 5 M | 409 BLOQUEADA: `RUBRO_INSUFICIENTE` |
| 9 | Colchonetas a 520.000 | 409 REVISION. Modelo 1 REAL: ATIPICO, efecto REVISION. No se descuenta dinero |
| 10 | DEMO-P-15 a precio normal (100 × 47.500) | 409 REVISION. Modelo 2 REAL: ATIPICO, efecto REVISION |
| 11 | El REVISOR aprueba la alerta del proveedor atípico | Solicitud → ASIGNADA (4,75 M). Control dual: quien la creó no puede revisarla |
| 12 | Factura FE-1007 (15 M), registrada por el ACTOR | PENDIENTE. CUFE del catálogo sintético; la DIAN es SIMULADA |
| 13 | Validación de la factura por el COORDINADOR | APROBADA |
| 14 | La misma factura, otra vez | 409 `FACTURA_DUPLICADA` (además `CANTIDAD_EXCEDIDA` y `MONTO_EXCEDIDO`) |
| 15 | Recibido parcial 8.000/10.000 | Registrado por el ACTOR y VALIDADO por el COORDINADOR |
| 16 | Evaluación de un pago de 15 M | BLOQUEADO: `MONTO_EXCEDE_DISPONIBLE` (lo recibido vale 12 M) |
| 17 | Pago de 15 M | 409 `PAGO_BLOQUEADO`. No mueve dinero |
| 18 | Pago simulado de 10 M | CONFIRMADO (simulado; no hay pasarela real) |
| 19 | Cuadre | Habilitado 1.000 M; asignado 19,75 M (15 M + 4,75 M aprobados en revisión); pagado 10 M; comprometido 9,75 M; Agua 5 M |
| 20 | Identidades en PostgreSQL | total − asignado = saldo (980,25 M) → `true`; asignado − pagado = comprometido → `true` |
| 21 | Auditoría | 40 registros: `APORTE_*`, `PROVEEDOR_*`, `MODELO_EVALUADO`, `SOLICITUD_*`, `REVISION_APROBADA`, `FACTURA_*`, `RECIBIDO_*`, `PAGO_*` |
| 22 | Outbox hacia ClickHouse | 40 eventos de 20 tipos, todos `PENDIENTE`. ClickHouse no está configurado y **no se envió nada** |
| 23 | Cobertura | D0001 Agua embotellada: PARCIAL, 10.000 de 40.000 (25 %) |
| 24 | Equidad por tamaño de proveedor | MEDIANA: n = 4, tasa de asignación 50 %, muestra pequeña. Es descriptiva y no prueba discriminación |

Sobre el paso 19: el script esperaba al principio 15 M asignados y marcó el paso como no conforme. La diferencia corresponde a los 4,75 M que aprobó el revisor en el paso 11, que es el comportamiento correcto. Se corrigió la expectativa del script y el cuadre se verificó directamente en `v_presupuesto_emergencia`.

## Repetición

La duplicidad de facturas es global (NIT + número, CUFE y huella del archivo), y el catálogo DIAN sintético tiene dos facturas de 15 M del proveedor DEMO-P-1: FE-1001 y FE-1007. En la `escudo_dev` actual las dos ya están usadas. Para repetir la demostración completa hay que recrear la base **local** de demostración, y solo con autorización. El script se detiene en el paso 12 con un mensaje claro y no inventa facturas.

Las ejecuciones incompletas durante el ajuste del script dejaron otras cuatro emergencias `DEMO-D9-*` en `escudo_dev`. No afectan a `ESCUDO-DEMO-001`.

## En la interfaz

1. Ingresa en `/ingresar` como COORDINADOR y elige la emergencia `DEMO-D9-…` en el menú lateral.
2. `/` muestra el centro de control.
3. `/asignaciones` permite evaluar y reservar. Muestra el semáforo, los motivos y las tarjetas de los modelos con su origen.
4. `/revisiones` es para el REVISOR.
5. `/facturas` tiene las pestañas de facturas, recibidos, pagos y conciliación.
6. `/auditoria` y `/territorial` muestran la auditoría, la cobertura y la equidad.
7. `/laboratorio` y `/demo` son de Persona 2 y consultan la API Python en solo lectura.
