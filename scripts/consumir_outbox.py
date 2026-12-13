"""Eventos del backend (Persona 1) → ClickHouse minimizado, más indicadores de cobertura, equidad e impacto.

La cola `escudo.outbox` la consume el backend (`npm run sync:events`, con lease) y la escribe en ClickHouse
`raw_eventos_outbox`. Este script NO toca la cola: copia esos eventos minimizados a `processed_eventos_outbox` y recalcula
los indicadores con una foto de SOLO LECTURA de PostgreSQL.

    python -m scripts.consumir_outbox                 # una pasada: copia eventos nuevos y recalcula indicadores
    python -m scripts.consumir_outbox --bucle 60      # cada 60 s (Ctrl+C para salir)
    python -m scripts.consumir_outbox --estado        # eventos del backend vs. minimizados

Variables (.env):
  OUTBOX_DATABASE_URL   URL de la base del backend; basta un rol de SOLO LECTURA (SELECT en el esquema `escudo`).
  CLICKHOUSE_*          la misma base de ClickHouse donde el backend escribe `raw_eventos_outbox`
                        (CLICKHOUSE_TABLA_EVENTOS si la cambiaron).

Tablas en ClickHouse:
  raw_eventos_outbox                         (la escribe el backend) evento tal cual; acceso restringido
  processed_eventos_outbox                   eventos minimizados (ReplacingMergeTree por event_id)
  processed_solicitudes                      decisiones de solicitudes desde eventos (incluye bloqueadas)
  processed_necesidades / _asignaciones / _recibidos   foto actual de PostgreSQL
  processed_dim_proveedores / _municipios / _productos / _rubros   dimensiones (NIT solo como huella)
  results_cobertura / results_equidad        indicadores
  results_impacto_monetario                  embudo del gasto, observado / retenido / bloqueado / ahorrado (COP)
  results_ahorro_evidencia                   una fila por ahorro, con su cálculo y los IDs de evidencia
"""

from __future__ import annotations

import argparse
import logging
import os
import time

import pandas as pd
from dotenv import load_dotenv

from escudo.config import RAIZ
from escudo.integracion import indicadores as ind
from escudo.integracion.outbox import LectorEventosOutbox, ahora
from scripts.cargar_clickhouse import ddl, preparar

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("consumir_outbox")


def reemplazar_tabla(ch, bd: str, tabla: str, df: pd.DataFrame, orden: list[str]) -> int:
    """Refresco completo (las fotos son pequeñas). Se llena una tabla nueva y se intercambia de forma atómica:
    quien consulta nunca ve la tabla vacía y los cambios de columnas se aplican solos."""
    datos, tipos = preparar(df.assign(calculado_en=ahora().replace(tzinfo=None)))
    nueva = f"{tabla}__nueva"
    ch.command(f"DROP TABLE IF EXISTS {bd}.{nueva}")
    ch.command(ddl(nueva, tipos, orden, f"consumir_outbox · {len(datos)} filas").replace("escudo.", f"{bd}.", 1))
    if len(datos):
        ch.insert_df(f"{bd}.{nueva}", datos)
    if ch.command(f"EXISTS TABLE {bd}.{tabla}"):
        ch.command(f"EXCHANGE TABLES {bd}.{nueva} AND {bd}.{tabla}")
        ch.command(f"DROP TABLE {bd}.{nueva}")
    else:
        ch.command(f"RENAME TABLE {bd}.{nueva} TO {bd}.{tabla}")
    return len(datos)


def recalcular(ch, bd: str, pg_url: str, esquema: str) -> dict[str, int]:
    foto = ind.enriquecer_dimensiones(ind.leer_foto(pg_url, esquema))
    eventos = ch.query_df(f"SELECT event_id, tipo_evento, entidad, es_demo, creado_en, payload "
                          f"FROM {bd}.processed_eventos_outbox FINAL")
    solicitudes = ind.solicitudes_desde_eventos(eventos)
    cob = ind.cobertura(foto)
    eq = ind.equidad(foto, cob, solicitudes)
    ahorro = ind.ahorro_con_evidencia(foto)
    impacto = ind.impacto_monetario(foto, ahorro)
    tablas = {
        "processed_solicitudes": (solicitudes, ["solicitud_id", "event_id"]),
        "processed_solicitudes_estado": (foto["solicitudes"].drop(columns=["motivos"]), ["emergencia_id", "solicitud_id"]),
        "processed_necesidades": (foto["necesidades"], ["emergencia_id", "necesidad_id"]),
        "processed_asignaciones": (foto["asignaciones"], ["emergencia_id", "asignacion_id"]),
        "processed_recibidos": (foto["recibidos"], ["asignacion_id", "recibido_id"]),
        "processed_dim_proveedores": (foto["proveedores"], ["proveedor_id"]),
        "processed_dim_municipios": (foto["municipios"], ["municipio_id"]),
        "processed_dim_productos": (foto["productos"], ["producto_id"]),
        "processed_dim_rubros": (foto["rubros"], ["emergencia_id", "rubro_id"]),
        "results_cobertura": (cob, ["emergencia_id", "municipio_id", "necesidad_id"]),
        "results_equidad": (eq, ["emergencia_id", "dimension", "grupo", "indicador"]),
        "results_impacto_monetario": (impacto, ["emergencia_id", "dimension", "grupo", "indicador"]),
        "results_ahorro_evidencia": (ahorro, ["emergencia_id", "tipo_ahorro", "entidad_id"]),
    }
    return {t: reemplazar_tabla(ch, bd, t, df, orden) for t, (df, orden) in tablas.items()}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pg-url", default=os.getenv("OUTBOX_DATABASE_URL"))
    p.add_argument("--esquema", default="escudo")
    p.add_argument("--bd-clickhouse", default=os.getenv("CLICKHOUSE_DATABASE", "escudo"))
    p.add_argument("--lote", type=int, default=1000)
    p.add_argument("--bucle", type=int, default=0, help="Segundos entre pasadas (0 = una sola pasada)")
    p.add_argument("--sin-indicadores", action="store_true")
    p.add_argument("--estado", action="store_true", help="Solo mostrar eventos del backend vs. minimizados")
    a = p.parse_args()

    from escudo.db.clickhouse import get_client
    ch = get_client()
    lector = LectorEventosOutbox(ch, a.bd_clickhouse, a.lote)
    if a.estado:
        print(lector.estado())
        return
    if not a.sin_indicadores and not a.pg_url:
        raise SystemExit("Falta OUTBOX_DATABASE_URL (base del backend, solo lectura) en .env o --pg-url")
    while True:
        r = lector.copiar()
        log.info("eventos: %s copiados, %s errores en %s lotes · tipos %s · %s",
                 r.copiados, r.errores, r.lotes, r.tipos, lector.estado())
        if not a.sin_indicadores:
            log.info("indicadores: %s", recalcular(ch, a.bd_clickhouse, a.pg_url, a.esquema))
        if not a.bucle:
            break
        time.sleep(a.bucle)


if __name__ == "__main__":
    main()
