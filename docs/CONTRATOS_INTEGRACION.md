# Integración de ESCUDO · Fase A

## Qué usar

| Consumidor | Fuente | Contrato |
|---|---|---|
| Backend transaccional | PostgreSQL, esquema `escudo` | [Modelo, estados, restricciones y diagrama](MODELO_DATOS.md). Las operaciones vigentes determinan el presupuesto. |
| Ingeniería de datos | ClickHouse | Históricos de SECOP y TVEC, referencias de precios y resultados de modelos. Intercambio por identificadores estables y eventos futuros de outbox. |
| Frontend | Backend de Next.js | En esta fase solo está disponible `GET /api/health`. Las vistas definen el formato de las próximas consultas del backend. |

El frontend y FastAPI existentes mantienen `/api/py/*` y el modelo anterior de `sql/postgres` en `public`. Sus estados y saldos son independientes. Los scripts de esta fase usan `database/migrations` y **no sincronizan** las dos bases lógicas. Para probar el nuevo modelo usa los comandos npm de este documento. Evita ejecutar `scripts.init_postgres` sobre Neon para esta fase.

## Preparar el entorno

1. Usa la versión de Node del equipo compatible con Next.js y Vitest 4. Se probó con Node 24 y npm 11. Instala con `npm ci`.
2. En la raíz, copia `.env.example` a `.env.local` únicamente si falta. El archivo local es privado y debe quedar fuera de Git. Si ya existe, conserva los valores configurados. Los scripts usan dotenv sin sobrescribir variables del proceso.
3. Abre [development en Neon](https://console.neon.tech/app/projects/young-firefly-66224335/branches/br-tiny-sky-bd3vdvav/databases) en la organización `org-tiny-mountain-48082976` y el proyecto `young-firefly-66224335`. Usa la base `escudo` de la rama `br-tiny-sky-bd3vdvav` (PostgreSQL 18, plan gratuito, AWS Ohio). Se creó con la opción de copiar solo el esquema. La rama predeterminada `br-empty-wave-bdgty9q1` es producción y está excluida de las escrituras de la Fase A.
4. En **Connect**, selecciona esa rama, el mismo compute, la base `escudo` y el rol autorizado. Con **Connection pooling** activado copia la URL privada a `DATABASE_URL`. Desactívalo y copia la URL directa a `DATABASE_URL_UNPOOLED`. Conserva todos los parámetros TLS. El host de la primera incluye `-pooler` y el segundo es directo. [Ayuda de Neon](https://neon.com/faqs).
5. Si falta `SESSION_SECRET`, genera 32 bytes aleatorios hexadecimales directamente en el archivo. Este comando solo completa una línea vacía en una plantilla ya creada y no imprime el valor.

```sh
node -e "const fs=require('node:fs'),p='.env.local',s=fs.readFileSync(p,'utf8');if(/^SESSION_SECRET=$/m.test(s))fs.writeFileSync(p,s.replace(/^SESSION_SECRET=$/m,'SESSION_SECRET='+require('node:crypto').randomBytes(32).toString('hex')))"
```

6. Mantén `DEMO_MODE=true`, `APP_CURRENCY=COP` y `CLICKHOUSE_DATABASE=escudo`. Deja vacíos `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` y `BLOB_READ_WRITE_TOKEN` hasta recibirlos por un canal seguro. Los valores privados nunca usan `NEXT_PUBLIC_`. El equipo Python utiliza por separado `.env`, `CLICKHOUSE_HOST`, `CLICKHOUSE_PORT` y `CLICKHOUSE_SECURE`.

Ejecuta cada comando solo si el anterior terminó con éxito.

```sh
npm run db:check
npm run db:migrate
npm run db:seed
npm run db:verify
npm run typecheck
npm run test
npm run build
```

- `db:check` prueba la conexión de aplicación y comprueba el destino directo para desarrollo. ClickHouse es opcional. Un estado `UNAVAILABLE` en el destino directo también puede indicar una rama no autorizada.
- `db:migrate` y `db:seed` validan la conexión directa y la identidad del servidor antes de escribir. Se exige el ID de rama de desarrollo mediante `current_setting('neon.branch_id', true)` en Neon. Si el servidor no informa la identidad esperada, se cancela la operación. El migrador toma un bloqueo transaccional, compara el historial por nombre y SHA-256 con saltos LF, y aplica solo archivos nuevos en orden. Para cambios posteriores agrega una nueva migración numerada.
- El seed requiere `DEMO_MODE=true`. Crea la demo completa en una transacción. Si reconoce el ID y el código de la emergencia ya poblada, conserva todas sus filas, incluidos estados modificados. Una colisión de claves aborta la transacción. El seed no repara ni reinicia datos.
- `db:verify` usa la URL de aplicación con una transacción de solo lectura y una instantánea consistente. Muestra conteos del esquema completo y valida el escenario inicial por emergencia. Los cambios operativos posteriores pueden alterar las cifras esperadas. No se ejecutan migraciones en el build.

### Pruebas aisladas

Para una prueba local usa una base nueva PostgreSQL 16+ llamada `escudo_test` en loopback. También se admite `escudo_dev` para desarrollo local. Configura ambas URLs del proceso para apuntar a la misma base local, sin cambiar el archivo de Neon. En PowerShell, si ya definiste la URL directa local en el proceso, puedes usar lo siguiente.

```powershell
$env:DATABASE_URL = $env:DATABASE_URL_UNPOOLED
$env:TEST_DATABASE_URL = $env:DATABASE_URL_UNPOOLED
$env:DEMO_MODE = 'true'
npm run db:check
npm run db:migrate
npm run db:seed
npm run test
npm run db:verify
```

El entorno de pruebas acepta escrituras únicamente en `escudo_test` local, con rollback después de cada caso. Sin `TEST_DATABASE_URL` Vitest omite las pruebas de integración y ejecuta las unitarias. Cierra la terminal de prueba al terminar para descartar las variables del proceso.

## Identificadores y formatos

| Concepto | Regla de intercambio |
|---|---|
| Emergencia | UUID `emergencia_id`. Código de ejemplo `ESCUDO-DEMO-001`. Los UUID v5 de [demo-ids.ts](../database/demo-ids.ts) permiten reproducir referencias. |
| Actor y proveedor | `actor_id` y `proveedor_id` son UUID distintos. NIT viaja como texto. El cupo se consulta por emergencia y proveedor. Los NIT con prefijo DEMO son ficticios. |
| Producto | `producto_id` UUID, `codigo` interno, `unidad_medida` explícita y `unspsc` textual opcional. Mantén los ceros iniciales. Compara precios solo tras homologar unidad y producto. |
| Territorio | `municipio_id` referencia `municipios.codigo_divipola` como texto de cinco caracteres. `D0001` a `D0008` son ficticios. Deben homologarse con DIVIPOLA oficial antes de cruzar con DANE. Población, IPM y año están en null. |
| Demanda | Una fila por emergencia, municipio, rubro, producto e intervalo inclusivo. Cantidades necesarias y recibidas en unidad de producto. Urgencia 5 es la mayor. Los indicadores del ejemplo son sintéticos. |
| Dinero | COP. Serializar valores NUMERIC en JSON como cadenas decimales, sin separadores de miles. Dos decimales para dinero y cuatro para cantidad, precio y porcentaje. Usar Decimal o NUMERIC para cálculos. |
| Tiempo | DATE en formato AAAA-MM-DD. TIMESTAMPTZ en ISO 8601 con zona. Para visualización territorial usar America/Bogota. |
| Trazabilidad | UUID por entidad, `correlation_id` por flujo y `event_id` único por entrega lógica. `clave_idempotencia` es única por emergencia. Conservarla al reintentar. |

## Para ingeniería de datos

PostgreSQL es la fuente de verdad de aportes, asignaciones, entregas, pagos, alertas y revisiones. ClickHouse guarda históricos, referencias y resultados analíticos. Los resultados no modifican saldos directamente.

- Para precios, asociar producto homologado, unidad, territorio, período, moneda, tamaño de muestra, cuartiles, IQR, fuente y versión del cálculo. Si faltan referencias, devolver ausencia explícita.
- Para señales de proveedor, asociar proveedor, ventana observada, puntaje, versión de modelo, fecha y evidencia. Distinguir un resultado ausente de una puntuación cero. Estas son pautas para el intercambio posterior, sin tablas analíticas nuevas.
- El catálogo sintético contiene diez perfiles con trayectoria, cuatro recientes, tres atípicos simulados, dos pendientes y uno inhabilitado simulado. `origen_validacion=SIMULADA` identifica el ejercicio documental, `evidencia_validacion.perfil` describe el escenario y `resultado_ml` es null. No hay inferencias de ML ni consultas reales a DIAN.
- Las operaciones heredan la marca de la emergencia por sus FK. Los pagos incluyen `es_simulado`. Filtra las demos antes de cualquier informe o entrenamiento real. El fixture [cufe-duplicado.json](../database/fixtures/cufe-duplicado.json) se reserva para pruebas.
- El seed deja el outbox vacío. A partir de la Fase B, cada operación del motor publica eventos `PENDIENTE` (consulta [Eventos outbox](#eventos-outbox-fase-b)). El futuro consumidor deberá deduplicar por `event_id`. Comparte únicamente campos necesarios y excluye credenciales, soportes y datos personales del payload analítico.

## Para frontend

`GET /api/health` usa Node.js y responde con `Cache-Control: no-store`. El objeto tiene siempre las mismas claves. Con PostgreSQL operativo y ClickHouse pendiente devuelve HTTP 200.

```json
{ "ok": true, "postgres": "CONNECTED", "clickhouse": "NOT_CONFIGURED" }
```

Ambos servicios admiten `CONNECTED`, `NOT_CONFIGURED` y `UNAVAILABLE`. Si PostgreSQL no responde o falta su configuración, el estado HTTP es 503 y `ok` es falso. El fallo de ClickHouse afecta solamente a la información analítica.

A partir de la Fase B, el frontend consume `GET /api/presupuesto` y `GET /api/rubros` con sesión. Consulta [API.md](API.md) para los contratos, ejemplos reales y códigos de error.

El backend puede consumir las siguientes consultas con `$1` igual al UUID de la emergencia. La aplicación web no recibe acceso a las bases de datos.

```sql
SELECT presupuesto_total, asignado_acumulado, pagado, comprometido_pendiente,
       saldo_global, reserva, disponible_operativo
FROM escudo.v_presupuesto_emergencia WHERE emergencia_id = $1;

SELECT codigo, nombre, porcentaje_maximo, tope, asignado_acumulado, saldo, es_reserva
FROM escudo.v_presupuesto_rubros WHERE emergencia_id = $1 ORDER BY codigo;
```

Para actores y proveedores usa `escudo.v_saldo_actores` y `escudo.v_cupo_proveedores`. Al calcular cobertura, agrega primero recibidos validados por asignación y demanda para evitar multiplicar resultados por factura o pago. Separa la reserva del disponible operativo. Muestra una identificación visible de demostración.

## Eventos outbox (Fase B)

Cada registro de auditoría produce una fila en `escudo.outbox` en la misma transacción. Si la operación se revierte, el evento también.

| Columna | Valor |
|---|---|
| `event_id` | UUID único. Clave de deduplicación. |
| `tipo_evento` | Igual a `auditoria.accion` |
| `entidad`, `entidad_id` | Tabla y UUID afectados. Para intentos que no pudieron guardarse como solicitud: `intentos_bloqueados` |
| `estado` | `PENDIENTE`. El consumidor lo pasará a `PROCESADO` o `ERROR`, con `intentos`, `ultimo_error` y `processed_at`. |
| `payload` | JSON con `version: 1`, `emergencia_id`, `correlation_id`, `usuario_id`, `es_demo: true` y los campos del evento |

Tipos emitidos: `EMERGENCIA_REGISTRADA`, `ACTOR_REGISTRADO`, `RUBRO_CREADO` (solo en movimientos), `APORTE_REGISTRADO`, `APORTE_VERIFICADO`, `APORTE_HABILITADO`, `APORTE_RECHAZADO`, `APORTE_RETIRADO`, `TOPES_MODIFICADOS`, `RUBRO_EXCEDIDO`, `DEFICIT_GLOBAL`, `PISO_INCUMPLIDO`, `DESTINO_INSUFICIENTE`, `DEFICIT_ACTOR`, `DEFICIT_APORTE`, `DEFICIT_RESUELTO`, `SOLICITUD_EVALUADA`, `SOLICITUD_BLOQUEADA`, `SOLICITUD_RETENIDA`, `ASIGNACION_CREADA` y `ASIGNACION_CANCELADA`.

Payload de `SOLICITUD_EVALUADA`, `SOLICITUD_BLOQUEADA` y `ASIGNACION_CREADA`. Este es un evento real de `escudo_dev`:

```json
{
  "version": 1, "es_demo": true,
  "emergencia_id": "dd1d192d-8c35-5ca5-b2cd-25115aa9711c",
  "correlation_id": "43360a80-9c64-4af9-8843-959b99c6f667",
  "usuario_id": "9334359a-b695-5256-aab2-d6825c7afdf3",
  "solicitud_id": "0ca2bebf-743d-4299-93fb-01a140524bc8",
  "actor_id": "…", "proveedor_id": "…", "rubro_id": "…", "producto_id": "…",
  "municipio_id": "D0001", "necesidad_id": null,
  "cantidad": "10000.0000", "precio_unitario": "2500.0000", "monto_total": "25000000.00", "moneda": "COP",
  "estado": "BLOQUEADA", "resultado_presupuestal": "BLOQUEADA", "motivos": ["RUBRO_INSUFICIENTE"],
  "controles_estadisticos": "NO_EVALUADOS", "riesgo_integral": "NO_EVALUADO", "excepcion_demo": false,
  "limite_efectivo": "5000000.00", "disponible_operativo": "215000000.00", "saldo_rubro": "5000000.00",
  "saldo_actor": "155000000.00", "saldo_financiable": "155000000.00", "cupo_proveedor": "110000000.00"
}
```

Cuando `SOLICITUD_EVALUADA` proviene de `POST /api/asignaciones/evaluar` (evaluación sin reserva), `entidad` es `operaciones`, `entidad_id` es el `correlation_id`, no hay `solicitud_id` y se incluye `autorizar_demo`. `ASIGNACION_CREADA` añade `asignacion_id`, `estado: "ASIGNADA"` y `respaldos: [{ aporte_id, monto }]`. `ASIGNACION_CANCELADA` lleva `asignacion_id, solicitud_id, monto, estado, rubro_id, actor_id, proveedor_id, moneda`.

Para la integración con ClickHouse:

- `producto_id`, `municipio_id`, `precio_unitario` y `proveedor_id` alcanzan para cruzar con cuantiles e IQR de precios y con las señales de proveedor.
- Los campos `controles_estadisticos` y `riesgo_integral` siempre traen `NO_EVALUADO(S)`. Persona 2 deberá definir cómo devolver el resultado sin modificar saldos. Se propone un endpoint o una tabla de resultados que el motor lea **antes** de tomar el bloqueo de la emergencia.
- Nunca llames a ClickHouse dentro de una transacción con bloqueo financiero.

## Referencia inicial en millones de COP

| Rubro | Porcentaje | Tope | Asignado | Saldo | Pagado |
|---|---:|---:|---:|---:|---:|
| Agua y saneamiento | 30 % | 300 | 280 | 20 | 280 |
| Albergue | 25 % | 250 | 190 | 60 | 190 |
| Salud | 20 % | 200 | 130 | 70 | 130 |
| Alimentación | 15 % | 150 | 80 | 70 | 0 |
| Logística | 5 % | 50 | 40 | 10 | 0 |
| Reserva | 5 % | 50 | 0 | 50 | 0 |
| **Total** | **100 %** | **1.000** | **720** | **280** | **600** |

Quedan 120 millones comprometidos pendientes de pago y 230 millones disponibles para operación. Las cinco asignaciones cubren necesidades distintas en D0001 a D0005, una por rubro operativo. Hay cinco facturas validadas, cuatro entregas completas y tres pagos completos simulados.

## Conteos del escenario inicial

Estos son los conteos comprobados con `npm run db:verify` tras la primera carga en Neon. La última fila incluye la tabla técnica del migrador.

| Tabla | Filas | Tabla | Filas |
|---|---:|---|---:|
| emergencias | 1 | solicitudes | 30 |
| actores | 5 | asignaciones | 5 |
| usuarios | 7 (8 con la migración 003) | facturas | 5 |
| aportes | 5 | recibidos | 4 |
| rubros | 6 | pagos | 3 |
| movimientos_presupuestales | 10 | alertas | 10 |
| proveedores | 20 | revisiones | 2 |
| proveedor_emergencia | 20 | politicas | 2 |
| productos | 10 | auditoria | 22 |
| municipios | 8 | outbox | 0 |
| necesidades | 40 | schema_migrations | 1 (3 tras la Fase B) |

La migración 002 añade las tablas `operaciones`, `intentos_bloqueados` y `asignacion_aportes` (5 filas que vinculan las asignaciones demo con su aporte), y la vista `v_financiacion`. La migración 003 agrega el usuario sintético `Usuario DEMO 8` con rol AUDITOR.
