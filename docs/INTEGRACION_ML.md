# Integración de los modelos de Persona 2 · Fase C

Este documento describe cómo el motor transaccional (Persona 1) consume los modelos de sobrecostos y de anomalías de proveedores de la rama `parte_analitica`. Esa rama solo se inspeccionó: no se fusionó.

## Contrato de origen

Fuente: `docs/integracion.md` y `config/policies.json` (versión `2026-12-12`) de `parte_analitica`.

| Función Python | Endpoint | Estados |
|---|---|---|
| `evaluar_precio(producto, cantidad, region, precio_unitario, unidad_medida)` | `POST /api/py/evaluar/precio` | `NORMAL`, `ATENCION`, `RIESGO_ALTO`, `CRITICO`, `EVIDENCIA_INSUFICIENTE` |
| `evaluar_proveedor(nit, fecha_corte)` | `GET /api/py/evaluar/proveedor/{nit}` | `BAJO`, `MEDIO`, `ALTO`, `HISTORIAL_INSUFICIENTE` |

Cada respuesta trae `efecto_motor` (`NINGUNO`, `AVISO` o `REVISION`) y `version_modelo`, por ejemplo `sobrecostos-precios v0.2.0`. **Los modelos nunca bloquean.** Solo bloquean las reglas obligatorias de presupuesto, inhabilidad, financiación y documentos.

## Adaptador

El adaptador está en `src/server/integrations/ml.ts` y entrega una forma estable al motor.

**Precio:** `estado` (`NORMAL`, `ATIPICO`, `INSUFICIENTE` o `NO_DISPONIBLE`), `producto_id`, `precio_ofertado`, `precio_referencia`, `limite_superior`, `desviacion_pct`, `observaciones`, `modelo`, `version`, `fecha_corte`, `origen`, `senales`, `efecto` y `explicacion`.

**Proveedor:** `proveedor_id`, `nit`, `estado`, `score_anomalia`, `percentil_anomalia`, `senales`, `modelo`, `version`, `fecha_evaluacion`, `origen`, `efecto` y `explicacion`.

| Persona 2 | Adaptador | Efecto en el motor |
|---|---|---|
| NORMAL / BAJO | `NORMAL` | NINGUNO |
| ATENCION / MEDIO | `ATIPICO` | AVISO: queda en `hallazgos`, sin revisión |
| RIESGO_ALTO, CRITICO / ALTO | `ATIPICO` | REVISION |
| EVIDENCIA_INSUFICIENTE | `INSUFICIENTE` | REVISION |
| HISTORIAL_INSUFICIENTE | `INSUFICIENTE` | REVISION. `policies.json` sugiere AVISO; el motor lo sube a revisión por decisión de Persona 1 en la Fase D (sin evidencia nunca equivale a NORMAL). El efecto sugerido queda en `detalle.efecto_sugerido` |
| Error, tiempo agotado, respuesta inválida o sin configuración | `NO_DISPONIBLE` | REVISION (`MODELO_NO_DISPONIBLE`) |

**Nunca se devuelve `NORMAL` por defecto.** Los valores numéricos del modelo se conservan como texto informativo y no intervienen en cálculos financieros.

### Origen

| `origen` | Cuándo |
|---|---|
| `REAL` | `ML_API_URL` está configurada y el servicio de Persona 2 respondió con un contrato válido |
| `SIMULADO` | Sin `ML_API_URL`, con `DEMO_MODE=true` y productos o proveedores del seed. Versión `fixture-demo-v1`. **No proviene del modelo entrenado.** |
| `NO_EVALUADO` | Cualquier otro caso |

Fixtures de precio (por unidad, en COP): agua 1.400 con límite 1.750; colchonetas 47.500 con límite 60.000; botiquines 65.000 con límite 82.000; kits alimentarios 40.000 con límite 52.000; transporte 400.000 con límite 520.000. El arroz tiene 4 observaciones y por eso queda en `INSUFICIENTE`.

Los fixtures de proveedor salen del perfil sintético del seed:

| Perfil | Proveedores | Resultado |
|---|---|---|
| `TRAYECTORIA` | 1–10 | NORMAL |
| `RECIENTE` | 11–14 | INSUFICIENTE, con efecto AVISO |
| `ATIPICO_SINTETICO` | 15–17 | ATIPICO, con efecto REVISION |

### Fuera de los bloqueos

`POST /api/asignaciones`, `POST /api/asignaciones/evaluar` y `POST /api/proveedores/validar` llaman a los modelos en `prepare`, **antes** de abrir la transacción. El tiempo máximo es `ML_TIMEOUT_MS` (4 s por defecto). Ya dentro del bloqueo, el motor comprueba que la huella de los datos evaluados (`producto`, `proveedor`, `municipio`, `cantidad` y `precio`) coincida con la solicitud. Si no coincide, genera la alerta `MODELO_NO_DISPONIBLE` con el motivo `EVIDENCIA_NO_COINCIDE` y la solicitud pasa a revisión. Python nunca reserva dinero.

## Decisión integrada (C5)

Orden: presupuesto y relaciones (las 15 comprobaciones de la Fase B, sin cambios) → modelos → territorio → decisión → revisión humana → reserva transaccional con revalidación.

| Resultado | Condición | ¿Consume presupuesto? |
|---|---|---|
| `BLOQUEADA` | Falla alguna regla obligatoria. Con bloqueo no se crean alertas estadísticas. | No |
| `REVISION` | Hay algún hallazgo con `requiere_revision`, o falta `autorizar_demo` | No |
| `ELEGIBLE` → `ASIGNADA` | Sin hallazgos que exijan revisión y con `autorizar_demo` | Sí, en la misma transacción |

Alertas por hallazgo:

| Alerta | Origen |
|---|---|
| `SOBRECOSTO_DETECTADO` | Precio `ATIPICO` |
| `PROVEEDOR_ATIPICO` | Proveedor `ATIPICO` |
| `EVIDENCIA_INSUFICIENTE` | Precio o proveedor `INSUFICIENTE` |
| `MODELO_NO_DISPONIBLE` | Modelo `NO_DISPONIBLE` |
| `POSIBLE_DUPLICIDAD_TERRITORIAL` | La asignación vigente más lo solicitado supera `cantidad_necesaria`. Solo se evalúa si la solicitud trae `necesidad_id`. |

La solicitud guarda en `resultado_evaluacion` las señales, los `hallazgos`, `resultado_inicial`, `huella_datos`, `version_modelo` y `version_politica` (`motor-integrado-v2` desde el 13/12/2026: historial insuficiente dentro del cupo progresivo → AVISO, P2-04; antes `motor-integrado-v1`). El evento `MODELO_EVALUADO` publica el resultado.

## Revisión humana

`POST /api/revisiones` admite tres decisiones sobre una alerta: `APROBAR`, `RECHAZAR` o `SOLICITAR_ACLARACION`. Pueden decidir REVISOR o COORDINADOR.

- **Control dual:** nadie revisa una solicitud que creó, y un ACTOR no revisa.
- **Mismos datos:** la aprobación vale solo para la `huella_datos` evaluada. Si la solicitud cambió, la respuesta es `409 APROBACION_INVALIDADA` y la solicitud debe evaluarse de nuevo. Las alertas heredadas del seed no tienen huella, así que se rechazan igual.
- **Una decisión final por alerta**, garantizada por el índice único `revisiones_decision_final`.
- **Varias alertas:** cada una se decide por separado. Solo la última aprobación dispara la reserva.
- **Revalidación:** con la emergencia bloqueada se vuelven a ejecutar todas las reglas estrictas: presupuesto, rubro, cupo, inhabilidad y financiación. La aprobación no puede saltárselas. Si fallan, la solicitud queda BLOQUEADA, se crea la alerta `PRESUPUESTO` y la respuesta es `409 RESERVA_RECHAZADA`.
- **Eventos:** `REVISION_APROBADA`, `REVISION_RECHAZADA`, `REVISION_REGISTRADA`, `SOLICITUD_EN_REVISION` y `MODELO_EVALUADO`.

## Proveedores (C4.1)

- **RUES simulado** (`src/server/integrations/rues.ts`): catálogo ficticio. `DEMO-P-1..20` y `DEMO-N-1..5` están activos, `DEMO-N-6` está cancelado y `DEMO-N-7` y `DEMO-P-20` están inhabilitados. Cualquier otro NIT da `NO_ENCONTRADA_SIMULADA`. Siempre `oficial: false`.
- **Validación:** exige RUT y beneficiarios finales verificados por el revisor y matrícula activa simulada. El que inscribe no puede validar.
- **Inscripción tardía:** si pasan más de 15 días desde el inicio de la emergencia, el cupo se reduce al 50 % del solicitado (redondeo hacia abajo).
- **Atípicos:** un proveedor con señal atípica no se bloquea. Queda una alerta y sus solicitudes pasan por revisión.

## Para Persona 2

1. Desplegar el servicio Python con `/api/py/evaluar/precio` y `/api/py/evaluar/proveedor/{nit}` y entregar su URL base, que se configura como `ML_API_URL` en Vercel.
2. Los NIT demo (`DEMO-P-n`) no existen en SECOP. Persona 2 agregó `config/proveedores_demo.json`: cada NIT tiene un perfil, y el perfil recibe el resultado **anonimizado** de un único proveedor real con el mismo nivel (`proveedor_ejemplo`). Todos los DEMO del mismo nivel reciben el mismo caso. No es historial propio del proveedor ficticio y la respuesta lo declara en `advertencias`.
3. Los municipios demo (`D0001`…) no son DANE. El adaptador envía `region` con el código demo; el modelo lo acepta (`D\d{4}`) y usa la referencia nacional.
4. El producto se envía como `producto` (nombre), `codigo_producto` (`DEMO-PROD-n`) y `unidad_medida`. La homologación está en `config/homologacion_productos.json` (Persona 2).
5. Respuestas con un estado desconocido o sin `efecto_motor` válido se tratan como `NO_DISPONIBLE`.

## Limitaciones

- En esta entrega la integración real **no está conectada**: no hay URL del servicio de Persona 2. El adaptador REAL se probó con respuestas simuladas que siguen exactamente su contrato (prueba «C4: adaptador REAL»). La demo usa fixtures `SIMULADO`.
- No se entrenaron modelos nuevos ni se leyó ClickHouse.
