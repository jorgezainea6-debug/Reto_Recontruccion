# ClickHouse — base analítica del proyecto

**Estado (2026-12-13):** ClickHouse Cloud configurado y cargado por Persona 2. Base `escudo`, 37 tablas
([diccionario_datos.md](diccionario_datos.md)), con los eventos de la demo y los indicadores de cobertura, equidad e
impacto monetario.

> **Las credenciales no están en este repositorio, que es público.** El host y la contraseña de tu usuario se piden
> a Persona 2 **por privado**. Nunca se pegan en el chat del grupo, en issues ni en commits.

ClickHouse **no participa en las transacciones**: la app funciona sin él, y por eso `/api/health` responde 200 con
`clickhouse: NOT_CONFIGURED`. Sirve para la analítica, los tableros, el Laboratorio y el video.

## Usuarios y qué puede hacer cada uno

| Usuario | Quién | Puede | No puede |
|---|---|---|---|
| `escudo_carga` | Persona 2 | Cargar y recalcular todo en `escudo` (`cargar_clickhouse`, `consumir_outbox`, `diccionario_datos`) | Nada fuera de `escudo` |
| `escudo_backend` | Persona 1 (`npm run sync:events`, Vercel) | Crear y escribir **solo** `raw_eventos_outbox` | Leer cualquier otra tabla |
| `escudo_lectura` | Persona 3 y tableros | Leer resultados, dimensiones y `processed_eventos_outbox` | Leer `raw_eventos_outbox` (tiene `usuario_id`) y escribir |

El SQL que crea los usuarios es [sql/clickhouse/003_usuarios.sql](../sql/clickhouse/003_usuarios.sql): una plantilla sin
contraseñas. Estos permisos se verificaron en Cloud y en local; las consultas prohibidas devuelven `ACCESS_DENIED`.

## Cómo se conecta cada uno

**Persona 1** (`.env.local` y variables de Vercel):
```
CLICKHOUSE_URL=https://<host>:8443
CLICKHOUSE_USER=escudo_backend
CLICKHOUSE_PASSWORD=<por privado>
CLICKHOUSE_DATABASE=escudo
CLICKHOUSE_TABLA_EVENTOS=raw_eventos_outbox
```

**Persona 2** (`.env`):
```
CLICKHOUSE_HOST=<host>
CLICKHOUSE_PORT=8443
CLICKHOUSE_SECURE=true
CLICKHOUSE_USER=escudo_carga
CLICKHOUSE_PASSWORD=<por privado>
CLICKHOUSE_DATABASE=escudo
```

**Persona 3** (tableros, consultas o la consola web de ClickHouse): usuario `escudo_lectura`, base `escudo`, puerto
`8443` (HTTPS).

**Eventos y datos personales (P2-08).** El backend envía cada identificador de usuario como `usuario_huella`
(HMAC-SHA256 con la sal secreta `EVENTOS_SAL_USUARIOS`); sin sal no envía nada. Verificado en Cloud: 0 `usuario_id`
en `raw_eventos_outbox` y en `processed_eventos_outbox`. Los 43 eventos actuales son de la demostración (`es_demo`).
Cuando Persona 1 sincronice desde Neon con la sal oficial, se pueden vaciar con
`TRUNCATE TABLE escudo.raw_eventos_outbox` y `TRUNCATE TABLE escudo.processed_eventos_outbox`.

**Lectura de PostgreSQL para los indicadores:** el rol `escudo_analitica`
([sql/neon/001_rol_analitica.sql](../sql/neon/001_rol_analitica.sql)) solo lee las 14 tablas que necesita.

## Flujo de datos

```
Persona 2, offline:   data/raw + data/processed ──python -m scripts.cargar_clickhouse──► raw_* · processed_* · results_*
Backend:              escudo.outbox (PostgreSQL) ──npm run sync:events──► raw_eventos_outbox            (escudo_backend)
Persona 2:            raw_eventos_outbox + foto de PostgreSQL de solo lectura
                        ──python -m scripts.consumir_outbox──► processed_eventos_outbox · results_cobertura ·
                                                               results_equidad · results_impacto_monetario ·
                                                               results_ahorro_evidencia            (escudo_carga)
Persona 3:            SELECT sobre results_* y processed_*                                  (escudo_lectura)
```

## Consultas listas para tableros y video

```sql
-- Embudo del gasto y valores observado, retenido, bloqueado y ahorrado (COP)
SELECT indicador, valor_cop, n, definicion
FROM escudo.results_impacto_monetario
WHERE dimension = 'global'
ORDER BY indicador;

-- Cada ahorro con su evidencia
SELECT tipo_ahorro, valor_cop, calculo, evidencia FROM escudo.results_ahorro_evidencia;

-- Cobertura por municipio
SELECT municipio, round(avg(cobertura_recibida), 3) AS cobertura, sum(brecha_cantidad) AS brecha
FROM escudo.results_cobertura
GROUP BY municipio
ORDER BY cobertura;

-- Eventos por tipo (sin datos personales)
SELECT tipo_evento, count() FROM escudo.processed_eventos_outbox FINAL GROUP BY 1 ORDER BY 2 DESC;

-- Cali: compras con precio a revisión (Modelo 1)
SELECT estado, count(), round(sum(exceso_estimado_cop)) FROM escudo.results_precios_cali GROUP BY estado;
```

## Operación

```bash
python -m scripts.cargar_clickhouse --recrear     # recarga histórica completa (≈ 2 min)
python -m scripts.consumir_outbox --bucle 60      # eventos nuevos + indicadores cada 60 s (durante la demo)
python -m scripts.consumir_outbox --estado        # eventos del backend vs. copiados
python -m scripts.diccionario_datos               # regenera docs/diccionario_datos.md desde el esquema
```

**Lecciones de la configuración en Cloud:**
- La SQL Console no puede dar `GRANT ALL`; se usa `GRANT CURRENT GRANTS`.
- Las contraseñas necesitan al menos un carácter especial.
- La SQL Console no necesita la contraseña de `default`: se entra con la cuenta web.
- Si se comparte o se pierde la contraseña de `default`, se restablece en **Settings** del servicio. El equipo no la
  usa: trabaja con los tres usuarios `escudo_*`.

**Alternativa local** (sin internet): `docker compose --profile analitica up -d clickhouse` levanta el mismo esquema en
`localhost:8123`. Los mismos scripts funcionan cambiando las variables `CLICKHOUSE_*`.
