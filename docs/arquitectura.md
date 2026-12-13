# Arquitectura — ESCUDO RECONSTRUCCIÓN

**Principio:** primero los controles obligatorios. Todo bloqueo lo produce una regla explícita y verificable. Los
modelos estadísticos solo **avisan** o **envían a revisión humana**. Toda alerta y todo bloqueo guardan su motivo,
su evidencia y su traza.

## 1. Componentes

```
                    Navegador (roles: COORDINADOR · ACTOR · REVISOR · AUDITOR)
                                   │ sesión firmada (HMAC)
                                   ▼
        ┌──────────────── Next.js en Vercel (backend TS de Persona 1) ────────────────┐
        │ /api/* → services: rubros · aportes · asignaciones · proveedores · facturas │
        │          recibidos · pagos · conciliación · revisiones · auditoría           │
        │ motor presupuestal (topes al 100 %, saldos, cupos, compuerta de pago)       │
        └───────┬──────────────────────────────┬──────────────────────────────┬───────┘
                │ SQL (transacciones,           │ HTTP ML_API_URL              │ outbox (misma transacción)
                │ bloqueo de filas)             ▼                              ▼
                ▼                    FastAPI /api/py (Persona 2)     npm run sync:events (lease)
        PostgreSQL (Neon)            · POST /evaluar/precio (Modelo 1)          │
        FUENTE OFICIAL:              · GET  /evaluar/proveedor/{nit} (Modelo 2) ▼
        saldos, asignaciones,        · POST /facturas/extraer          ClickHouse raw_eventos_outbox
        facturas, pagos,             · GET  /laboratorio/*                      │
        auditoría, outbox            lee tablas precalculadas                   │ scripts.consumir_outbox
                │                    (data/referencia, sin BD)                  ▼ (minimiza: Ley 1581)
                │ foto SOLO LECTURA                                    ClickHouse processed_eventos_outbox
                └──────────────────────────────────────────────────────►  processed_* · results_*
                                                                       (cobertura, equidad, impacto
                                                                        monetario, ahorro con evidencia)
                                                                                │
        Offline (Persona 2): Croma · datos.gov.co → ingeniería de datos →       ▼
        entrenamiento → Hugging Face Hub (versiones) → data/referencia/   Tableros y Laboratorio (Persona 3)
```

| Componente | Tecnología | Responsable | Rol |
|---|---|---|---|
| Frontend y backend transaccional | Next.js 16 (App Router, TypeScript) en Vercel | Persona 1 y 3 | Pantallas, API con sesión, motor presupuestal, control documental |
| Base transaccional | PostgreSQL (Neon; local Docker) | Persona 1 | **Única fuente oficial** de dinero, cupos, documentos y auditoría |
| API analítica | FastAPI en `api/index.py`, función Python de Vercel | Persona 2 | Modelos 1 y 2, extractor de facturas, Laboratorio. Sin base de datos: responde en milisegundos |
| Analítica | ClickHouse (Cloud; local `docker compose --profile analitica`) | Persona 2 | Históricos, resultados de modelos, indicadores. **Nunca** decide una transacción |
| Versionado de modelos | Hugging Face Hub (repos privados, tags `v0.1.0`, `v0.2.0`) | Persona 2 | Reproducibilidad: artefacto, métricas y tarjeta del modelo |

## 2. Flujo de una asignación (criterios 9 a 12)

1. El ACTOR pide asignar *cantidad × precio* de un producto, para un municipio y un rubro, con un proveedor.
2. El backend llama a `ML_API_URL`:
   - `evaluar_precio` devuelve NORMAL, ATENCION, RIESGO_ALTO, CRITICO o EVIDENCIA_INSUFICIENTE;
   - `evaluar_proveedor` devuelve BAJO, MEDIO, ALTO o HISTORIAL_INSUFICIENTE.
   Cada respuesta trae `efecto_motor` (NINGUNO, AVISO o REVISION), `version_modelo` y `politica`. Si la API no
   responde, el motor aplica REVISION (`origen = NO_EVALUADO`).
3. Dentro de una transacción con bloqueo de filas, el motor verifica:
   - saldo del rubro (topes que suman exactamente 100 %);
   - saldo del actor;
   - cupo del proveedor;
   - cobertura territorial.
4. El motor decide:
   - **BLOQUEADA** si una regla falla, por ejemplo `CUPO_PROVEEDOR_INSUFICIENTE` o `RUBRO_EXCEDIDO`;
   - **REVISION** si hay una señal de los modelos, con una alerta que exige decisión humana justificada;
   - **ASIGNADA** en otro caso.
5. La decisión, la evidencia, la auditoría y el evento de outbox se guardan en la misma transacción.

## 3. Compuerta de pago (criterios 13 a 18)

`factura → recibido → pago`. Cada eslabón tiene control dual: quien registra no valida.

- **Factura.**
  - El extractor (`POST /api/py/facturas/extraer`) lee XML UBL DIAN, PDF con texto o imagen.
  - Entrega CUFE, NIT, número, fecha, líneas, impuestos y total con confianza por campo.
  - Compara contra la asignación y contra precios SECOP/TVEC.
  - El backend registra el archivo con su SHA-256 y bloquea duplicados globales (CUFE, hash o número+NIT).
- **Recibido.** Cantidad validada, que puede ser parcial. Cada entrega validada **sube el cupo** del proveedor nuevo.
- **Pago simulado** (`services/pagos.ts`). Procede solo si se cumplen todas estas condiciones:
  - la factura está VALIDADA;
  - la asignación está vigente;
  - hay recibido validado;
  - el proveedor está autorizado y sin inhabilidad;
  - no hay alerta con `bloquea_pago`;
  - la financiación tiene respaldo;
  - `monto ≤ min(disponible de la factura, saldo por pagar de la asignación)`, donde el disponible de la factura sale
    de lo recibido y valorizado.

  Si falla alguna, el pago se rechaza con su motivo y el cálculo queda en `intentos_bloqueados`.

## 4. Analítica y eventos

- **Cola.** La cola `escudo.outbox` la consume **un solo** proceso, el del backend (`npm run sync:events`, con lease).
  Escribe `raw_eventos_outbox` en ClickHouse.
- **Copia minimizada.** `python -m scripts.consumir_outbox --bucle 60`:
  1. copia esos eventos minimizados a `processed_eventos_outbox` (idempotente por `event_id`);
  2. toma una foto de solo lectura de PostgreSQL;
  3. recalcula `results_cobertura`, `results_equidad`, `results_impacto_monetario` y `results_ahorro_evidencia`.
- **Refresco atómico.** Cada tabla se reemplaza con `EXCHANGE TABLES`: un tablero nunca ve una tabla a medio cargar.

## 5. Decisiones y límites conocidos

| Decisión | Motivo |
|---|---|
| Los modelos no bloquean | Un falso positivo no debe dejar sin ayuda a un territorio. El bloqueo es para reglas verificables. |
| Cupo reducido y progresivo para proveedores nuevos | La falta de historial no es fraude y no se excluye a proveedores locales (adenda §2). |
| La API analítica no consulta bases | Cabe en la función de Vercel y responde rápido; los modelos se reentrenan offline. |
| ClickHouse no participa en transacciones | Su consistencia es eventual; el dinero se controla en PostgreSQL. |
| DIAN y RUES simulados | No hay acceso oficial en el reto; se declara en cada respuesta (`oficial: false`). |
| Imágenes de factura sin OCR | Se reciben y se guardan con su hash, pero exigen digitación manual (confianza 0). |
