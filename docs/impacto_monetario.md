# Impacto monetario — indicadores de control (adenda §5)

Código: `escudo/integracion/indicadores.py` (`impacto_monetario`, `ahorro_con_evidencia`) · Pruebas:
`tests/test_impacto_monetario.py` · Tablas: ClickHouse `results_impacto_monetario` y `results_ahorro_evidencia`,
recalculadas por `python -m scripts.consumir_outbox`.

**Regla:** un valor solo se reporta si sale de registros de PostgreSQL identificables. El ahorro **no** se estima
con promedios ni con lo que «habría pasado»: cada peso tiene una fila con su cálculo y los IDs de su evidencia.

## 1. Embudo del gasto con controles

Para cada emergencia hay un desglose global, otro por municipio y otro por rubro.

| Indicador | Definición |
|---|---|
| `asignado_vigente_cop` | Σ (monto aprobado − monto cancelado) |
| `gasto_proveedor_validado_cop` | Asignado con un proveedor VALIDADO en la emergencia |
| `gasto_rubro_aprobado_cop` | Asignado en un rubro activo del plan aprobado |
| `gasto_rubro_excedido_cop` | Asignado en rubros que hoy figuran EXCEDIDOS (señal para revisar el plan) |
| `facturado_validado_cop` | Σ facturas VALIDADAS |
| `recibido_validado_cop` | Σ cantidad recibida VALIDADA × precio de su factura |
| `pagado_cop` (`pagado_simulado_cop`) | Σ pagos CONFIRMADOS (de ellos, simulados) |
| `gasto_trazable_completo_cop` | Por asignación con proveedor validado y rubro activo: `min(asignado, facturado validado, recibido valorizado, pagado)` |
| `pct_pagado_trazable` | Trazable / pagado × 100. Debe ser 100 %: un pago sin cadena completa es un hallazgo |

## 2. Valores observados, retenidos, bloqueados y ahorrados

| Indicador | Qué cuenta | Qué **no** cuenta |
|---|---|---|
| `valor_observado_cop` | Solicitudes ASIGNADAS con un aviso (efecto AVISO o riesgo MEDIO): siguen adelante, pero vigiladas | — |
| `valor_retenido_cop` | Solicitudes en REVISION + facturas PENDIENTES con alerta abierta | Lo ya decidido |
| `valor_retenido_sobreprecio_cop` | Parte retenida sobre el límite superior del Modelo 1 | **No** es ahorro: aún no hay decisión |
| `valor_bloqueado_cop` | Solicitudes BLOQUEADAS o RECHAZADAS + facturas y pagos rechazados por el motor (`intentos_bloqueados`) | — |
| `valor_ahorrado_cop` | Σ `results_ahorro_evidencia` | Todo lo que no tenga evidencia |

### Ahorro con evidencia: tres tipos y criterio conservador

| Tipo | Condición | Valor | Evidencia guardada |
|---|---|---|---|
| `SOBREPRECIO_EVITADO` | Solicitud BLOQUEADA o RECHAZADA con precio RIESGO_ALTO o CRITICO en el Modelo 1 | (precio ofertado − **límite superior** del rango esperado) × cantidad. Se usa el límite, no la mediana: es una cota inferior | `solicitud_id`, alertas, precio, límite, observaciones comparables, versión del modelo |
| `DOBLE_FACTURACION_EVITADA` | Factura rechazada por `FACTURA_DUPLICADA` | Cantidad × precio de la factura rechazada, una vez por huella del documento aunque se reintente | `intento_id`, huella, `facturas_coincidentes` |
| `PAGO_EN_EXCESO_EVITADO` | Pago rechazado por `MONTO_EXCEDE_DISPONIBLE` | Monto − disponible para pago; el mayor por factura, sin sumar reintentos | `intento_id`, `factura_id`, cálculo del disponible |

## 3. Resultado con la base de la prueba de aceptación (datos de demostración)

Base `escudo_dev` del backend después de ejecutar los 20 criterios (`docs/aceptacion.md`), 2026-12-13. **Son
datos sintéticos** (`es_demo`) y no son un resultado real.

| Indicador | COP | n |
|---|---:|---:|
| Asignado vigente | 741.100.000 | 8 |
| … con proveedor validado / en rubro activo | 741.100.000 | 8 |
| … en rubros hoy excedidos (por el retiro del criterio 7) | 296.500.000 | 3 |
| Facturado validado | 739.600.000 | 7 |
| Recibido validado (valorizado) | 696.600.000 | 6 |
| Pagado (simulado) | 610.000.000 | 4 |
| Gasto con trazabilidad completa | 610.000.000 (100 % de lo pagado) | 4 |
| Observado | 4.600.000 | 1 |
| Retenido en revisión | 36.100.000 | 6 |
| Bloqueado | 76.800.000 | 8 |
| **Ahorrado con evidencia** | **4.500.000** | 2 |
| … doble facturación evitada (criterio 14) | 1.500.000 | 1 |
| … pago en exceso evitado (criterio 17: $15 M pedidos, $12 M disponibles) | 3.000.000 | 1 |

En esta base no hay sobreprecio evitado. La colchoneta a $520.000 del criterio 11 se evaluó **sin reserva**, así que
no quedó como solicitud. En `tests/test_impacto_monetario.py` está el caso: 100 unidades a $5.000 con límite $2.000
dan $300.000 de ahorro.

## 4. Lectura para tableros (Persona 3)

```sql
SELECT dimension, grupo, indicador, valor_cop, n, definicion
FROM escudo.results_impacto_monetario
WHERE emergencia_id = {emergencia:String} AND dimension IN ('global', 'ahorro');

SELECT tipo_ahorro, valor_cop, calculo, evidencia
FROM escudo.results_ahorro_evidencia
WHERE emergencia_id = {emergencia:String};
```

Las brechas territoriales y la cobertura están en `results_equidad` y `results_cobertura`
(ver [acuerdo_integracion.md](acuerdo_integracion.md) §6).
