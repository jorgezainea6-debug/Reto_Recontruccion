# Cierre de Persona 1 · Backend, PostgreSQL, motor presupuestal, facturación y gobernanza

> Balance al 13/12/2026, sobre `integracion/escudo-final` (incluye la unión con Persona 2 y el PR #1 de Persona 3). Distingue lo **probado en local** de lo **verificado en Neon** y de lo **verificado en Vercel** (nada todavía). El contexto general está en [ESTADO_FINAL_PROYECTO.md](ESTADO_FINAL_PROYECTO.md).

## Responsabilidades iniciales

Según la división del equipo (README) y las fases A–D, Persona 1 respondía por:

1. PostgreSQL: modelo relacional, migraciones y datos demo.
2. El motor presupuestal: aportes, topes, rubros, contingencia, reservas e idempotencia.
3. La facturación y los pagos: facturas, recibidos, pagos simulados y conciliación.
4. La gobernanza: sesión, roles, auditoría, trazabilidad y outbox.
5. Las pantallas de actores, rubros, asignaciones y facturas.
6. La integración de los modelos de Persona 2 en el motor de decisiones.
7. La integración final de las tres ramas, la preparación del despliegue y la documentación.

## Clasificación

**Leyenda**

- **Completada y probada:** probada con pruebas automáticas y en la demostración local. En Neon se verificó cuando se indica.
- **Pendiente de validación externa:** implementada, pero depende de un servicio que no hemos podido verificar (Vercel o ClickHouse).
- **Parcial**, **Pendiente** y **Depende de otro integrante**.

| # | Actividad | Estado | Evidencia o comentario |
|---|---|---|---|
| 1 | Modelo relacional (25 tablas y 6 vistas) y migraciones 001–006 | Completada y probada | Vitest; aplicadas y verificadas en Neon development |
| 2 | Seed demo reproducible y scripts seguros `db:*` | Completada y probada | `db:verify` íntegro en Neon development |
| 3 | Motor presupuestal: topes dinámicos, contingencia, reasignación con versión y restricciones de financiación | Completada y probada | `budget*.test.ts`, [MOTOR_PRESUPUESTAL.md](MOTOR_PRESUPUESTAL.md) |
| 4 | Reservas transaccionales, concurrencia e idempotencia | Completada y probada | `concurrency.test.ts` con conexiones reales |
| 5 | Ciclo de aportes: registro, verificación, habilitación, rechazo, retiro y reactivación | Completada y probada | `budget-postgres`, `fase-c-p1` |
| 6 | Facturas con soporte, DIAN simulada (catálogo y serie `SIM-` firmada) y control dual | Completada y probada | `documental-postgres` (23 casos, incluido el 11b) |
| 7 | Recibidos parciales, pagos simulados y conciliación | Completada y probada | Demo 24/24 |
| 8 | Sesión, 4 roles y autorización en el servidor | Completada y probada | `backend.test.ts`, `postgres.test.ts`; lectura en Neon |
| 9 | Auditoría inalterable y outbox | Completada y probada | Triggers y pruebas; 40 eventos por demo |
| 10 | Motor de decisiones con los modelos: bloqueo frente a revisión frente a aviso | Completada y probada **en local con modelos REAL** | `motor-postgres`; demo 24/24 |
| 11 | Revisión humana con control dual y huella de datos | Completada y probada | `motor-postgres`, demo |
| 12 | Proveedores: inscripción, inscripción tardía, validación y cupos | Completada y probada | Demo (DEMO-P-1 y DEMO-P-15) |
| 13 | Necesidades, cobertura y equidad por solicitud única | Completada y probada, **con datos sintéticos** | `fase-d-postgres` |
| 14 | API de 35 rutas | Completada y probada en local. Lecturas de la Fase C verificadas en Neon | [API.md](API.md) |
| 15 | Pantallas conectadas: actores, rubros, asignaciones, facturas, revisiones, auditoría, proveedores, territorial, inicio e ingreso | Completada y probada en local (200 y build) | Persona 3 debe revisar la experiencia de uso |
| 16 | Integración de las tres ramas | Completada | Commits `8b21b1c` y `1dc4b27`; [INTEGRACION_FINAL.md](INTEGRACION_FINAL.md) |
| 17 | Demostración reproducible | Completada y probada (local) | 24/24 dos veces; [GUIA_DEMO.md](GUIA_DEMO.md) |
| 18 | Consumidor `sync:events` hacia ClickHouse | Pendiente de validación externa | Probado con dobles de prueba; sin credenciales de ClickHouse |
| 19 | Modelos REAL desde Vercel | Pendiente de validación externa | Probado con Python 3.12 en local; sin Preview |
| 20 | Despliegue Preview en Vercel | **Pendiente** | Requiere autorización, iniciar sesión en Vercel y decidir el acceso del jurado |
| 21 | PR de `integracion/escudo-final` hacia `main` | **Pendiente** | Requiere autorización |
| 22 | Cancelar asignaciones que ya tienen facturas o pagos | Parcial | Se puede cancelar lo no comprometido; falta el ajuste documental |
| 23 | Tope por demanda pendiente de cada necesidad | Parcial | Hoy la sobrecobertura solo envía a revisión |
| 24 | Identidad real y roles SQL de mínimo privilegio | Pendiente (P2) | Fuera del alcance del MVP |
| 25 | Confirmación de la tabla `raw_eventos_outbox` y de la regla de historial insuficiente | Completada y probada (P2-02 confirmada; P2-04 implementada como `motor-integrado-v2`) | [ENTREGABLES_PERSONA_2.md](ENTREGABLES_PERSONA_2.md) |
| 26 | Credenciales de ClickHouse | Depende de Persona 2 | — |
| 27 | Conexión de Vercel con el repositorio (cuenta dueña: `jorgezainea6-debug`) | Depende de Persona 3 | Alternativa: desplegar con la CLI sin conectar Git |
| 28 | Revisión visual y de uso de las pantallas que reescribimos | Depende de Persona 3 |
| 29 | Unión con Persona 2 (cupo progresivo, extractor, lector de eventos) y PR #1 de Persona 3 | Completada y probada en local | Vitest 142/142, pytest 105 + 8 omitidas, demo 24/24 |
| 30 | P2-08: identificadores de usuario con huella HMAC en `sync:events` | Implementada; validación externa pendiente | Falta ClickHouse y la sal |
| 31 | Pantalla de corrección de facturas con evidencia de extracción | Completada y probada en local | Prueba 11c y extractor real con la factura XML de ejemplo |
| 32 | Rol de solo lectura en Neon para Persona 2 | Depende de Persona 2 y de tu autorización | Falta el SQL | [ENTREGABLES_PERSONA_3.md](ENTREGABLES_PERSONA_3.md) |

## Qué nos falta

**Lo que podemos resolver solos** (con tu autorización):

1. Desplegar el Preview con la CLI de Vercel desde un worktree limpio, después de iniciar sesión en Vercel.
2. Verificar en el Preview, solo con lecturas, las pantallas, la sesión, los roles, la reescritura de `/api/py` y los modelos.
3. Si se autoriza escribir en Neon development, correr la demostración con una emergencia **independiente**.
4. Abrir el PR hacia `main` cuando el Preview esté verificado.
5. Opcional (P1): el ajuste documental de las cancelaciones y el tope por demanda pendiente.

**Lo que requiere a nuestros compañeros:**

| Necesitamos | De | Para |
|---|---|---|
| URL, usuario y contraseña de ClickHouse, más la confirmación de `raw_eventos_outbox` | Persona 2 | Probar `sync:events` de verdad |
| Aceptar o proponer una alternativa a «historial insuficiente → REVISION» | Persona 2 | Política de riesgo definitiva |
| El parquet `resultados_proveedores.parquet`, por un canal privado, o su regeneración | Persona 2 | Las 5 pruebas de datos |
| Revisar las pantallas reescritas y decidir sobre los archivos obsoletos | Persona 3 | Calidad de la presentación |
| Acceso de Vercel al repositorio (app de GitHub en la cuenta dueña) o confirmar el despliegue por CLI | Persona 3 | Preview conectado a la rama |

## Qué **no** afirmamos

- No hay despliegue en Vercel ni conexión a ClickHouse.
- No hay integración real con la DIAN, con RUES (en el backend) ni con bancos.
- Los indicadores de equidad no prueban discriminación.
- Lo probado en local no está verificado en producción, y producción no se tocó.
