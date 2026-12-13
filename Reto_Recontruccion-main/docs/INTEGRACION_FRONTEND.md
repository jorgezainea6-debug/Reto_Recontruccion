# Integración de la interfaz ESCUDO

La interfaz se implementa con Next.js 16, React y TypeScript, según la arquitectura existente del equipo. Los módulos consumen FastAPI mediante el prefijo local `/api/py`; `next.config.ts` reescribe las solicitudes hacia `API_LOCAL_URL` o, por defecto, `http://127.0.0.1:8001`.

## Rutas existentes

| Método | Ruta | Uso en la interfaz |
|---|---|---|
| GET | `/api/py/resumen` | KPIs, rubros y conteo de decisiones del dashboard |
| GET | `/api/py/rubros` | Topes, asignaciones y saldos |
| GET | `/api/py/actores` | Saldos por actor |
| GET | `/api/py/proveedores` | Cupos y verificación almacenada |
| GET | `/api/py/auditoria` | Registro de operaciones disponible |
| GET | `/api/py/municipios` | DIVIPOLA, población, afectación e índices disponibles |
| POST | `/api/py/asignaciones/simular` | Evalúa un escenario; no persiste ni aprueba |
| POST | `/api/py/proveedores/{nit}/rues` | Consulta RUES bajo demanda con Croma; puede consumir créditos |

## Datos de demostración

`lib/demo.ts` centraliza filas y cifras de muestra. `useApi(ruta, fallback)` utiliza el endpoint real y entrega el fallback solo mientras carga o si la solicitud falla. `FuenteDatos` etiqueta el estado de la fuente y muestra el detalle de conexión. Cada gráfico demo se rotula; nunca se mezcla la muestra con una respuesta exitosa de la API.

Los valores demo no sirven para tomar decisiones, aprobar pagos ni validar proveedores. Los formularios que aún no tienen endpoint generan una vista previa local y declaran que no enviaron ni guardaron datos. La evaluación de asignaciones usa la ruta de simulación disponible y se identifica como no persistida.

## Contratos pendientes

Estos contratos requieren confirmación y entrega de Persona 1 o Persona 2. La interfaz no inventa rutas de escritura:

- Persona 1: alta de actores, aportes y retiros; ajuste de rubros; creación y aprobación de asignaciones; facturas, CUFE, soportes, recibido y pagos; estados anterior/nuevo completos en auditoría.
- Persona 2: series SECOP/TVEC, precios de referencia, scores de anomalía, resultados/calibración de modelos e indicadores territoriales calculados.
- Persona 3: cargar DANE/DIVIPOLA, mantener el contrato municipal territorial e integrar los datos en las páginas.

`lib/services/api-backend.ts` contiene los adaptadores de lectura ya disponibles y lanza `IntegracionPendienteError` cuando se invoca una escritura que todavía no tiene endpoint confirmado. `lib/services/api-ml.ts` ofrece cálculos de interfaz explícitamente sintéticos; no reemplaza los modelos de Persona 2.

## Desarrollo y revisión

```powershell
npm ci
npm.cmd run dev:web
```

Para levantar el backend local, activa `.venv` y ejecuta `python -m uvicorn api.index:app --reload --port 8001`. Las lecturas reales requieren PostgreSQL configurado. El simulador `/asignaciones/simular` no necesita consultar la base.

Comprobaciones disponibles en este repositorio:

```powershell
npm.cmd run lint
npx.cmd tsc --noEmit
npm.cmd run build
.\.venv\Scripts\python.exe -m pytest
```
