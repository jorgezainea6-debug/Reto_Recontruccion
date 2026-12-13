"""Consumidor del outbox del backend (Persona 1) → ClickHouse, más indicadores de cobertura y equidad.

    python -m scripts.consumir_outbox                 # una pasada: drena la cola y recalcula indicadores
    python -m scripts.consumir_outbox --bucle 60      # cada 60 s (Ctrl+C para salir)
    python -m scripts.consumir_outbox --estado        # solo muestra el estado de la cola

Variables (.env):
  OUTBOX_DATABASE_URL   URL DIRECTA (sin -pooler) de la base del backend; el rol necesita SELECT en el esquema
                        `escudo` y UPDATE en `escudo.outbox`.
  CLICKHOUSE_*          destino analítico (Cloud o el local de docker compose --profile analitica).

Tablas en ClickHouse:
  raw_eventos_outbox                         eventos minimizados (ReplacingMergeTree por event_id)
  processed_solicitudes                      decisiones de solicitudes desde eventos (incluye bloqueadas)
  processed_necesidades / _asignaciones / _recibidos   foto actual de PostgreSQL
  processed_dim_proveedores / _municipios / _productos / _rubros   dimensiones (NIT solo como huella)
  results_cobertura / results_equidad        indicadores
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
from escudo.integracion.outbox import ConsumidorOutbox, ahora
from scripts.cargar_clickhouse import ddl, preparar

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("consumir_outbox")


def reemplazar_tabla(ch, bd: str, tabla: str, df: pd.DataFrame, orden: list[str]) -> int:
    """Refresco completo (las fotos son pequeñas): CREATE IF NOT EXISTS + TRUNCATE + INSERT."""
    datos, tipos = preparar(df.assign(calculado_en=ahora().replace(tzinfo=None)))
    ch.command(ddl(tabla, tipos, orden, f"consumir_outbox · {len(datos)} filas").replace("escudo.", f"{bd}.", 1))
    ch.command(f"TRUNCATE TABLE {bd}.{tabla}")
    if len(datos):
        ch.insert_df(f"{bd}.{tabla}", datos)
    return len(datos)


def recalcular(consumidor: ConsumidorOutbox) -> dict[str, int]:
    ch, bd = consumidor.ch, consumidor.bd
    foto = ind.enriquecer_dimensiones(ind.leer_foto(consumidor.pg_url, consumidor.esquema))
    eventos = ch.query_df(f"SELECT event_id, tipo_evento, entidad, es_demo, creado_en, payload "
                          f"FROM {bd}.raw_eventos_outbox FINAL")
    solicitudes = ind.solicitudes_desde_eventos(eventos)
    cob = ind.cobertura(foto)
    eq = ind.equidad(foto, cob, solicitudes)
    tablas = {
        "processed_solicitudes": (solicitudes, ["solicitud_id", "event_id"]),
        "processed_necesidades": (foto["necesidades"], ["emergencia_id", "necesidad_id"]),
        "processed_asignaciones": (foto["asignaciones"], ["emergencia_id", "asignacion_id"]),
        "processed_recibidos": (foto["recibidos"], ["asignacion_id", "recibido_id"]),
        "processed_dim_proveedores": (foto["proveedores"], ["proveedor_id"]),
        "processed_dim_municipios": (foto["municipios"], ["municipio_id"]),
        "processed_dim_productos": (foto["productos"], ["producto_id"]),
        "processed_dim_rubros": (foto["rubros"], ["emergencia_id", "rubro_id"]),
        "results_cobertura": (cob, ["emergencia_id", "municipio_id", "necesidad_id"]),
        "results_equidad": (eq, ["emergencia_id", "dimension", "grupo", "indicador"]),
    }
    return {t: reemplazar_tabla(ch, bd, t, df, orden) for t, (df, orden) in tablas.items()}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pg-url", default=os.getenv("OUTBOX_DATABASE_URL"))
    p.add_argument("--esquema", default="escudo")
    p.add_argument("--bd-clickhouse", default="escudo")
    p.add_argument("--lote", type=int, default=500)
    p.add_argument("--max-intentos", type=int, default=5)
    p.add_argument("--bucle", type=int, default=0, help="Segundos entre pasadas (0 = una sola pasada)")
    p.add_argument("--sin-indicadores", action="store_true")
    p.add_argument("--estado", action="store_true", help="Solo mostrar el estado de la cola")
    a = p.parse_args()
    if not a.pg_url:
        raise SystemExit("Falta OUTBOX_DATABASE_URL (URL directa de la base del backend) en .env o --pg-url")

    from escudo.db.clickhouse import get_client
    consumidor = ConsumidorOutbox(a.pg_url, get_client(), a.esquema, a.bd_clickhouse, a.lote, a.max_intentos)
    if a.estado:
        print(consumidor.estado_cola())
        return
    while True:
        r = consumidor.drenar()
        log.info("outbox: %s procesados, %s errores en %s lotes · tipos %s · cola %s",
                 r.procesados, r.errores, r.lotes, r.tipos, consumidor.estado_cola())
        if not a.sin_indicadores:
            log.info("indicadores: %s", recalcular(consumidor))
        if not a.bucle:
            break
        time.sleep(a.bucle)


if __name__ == "__main__":
    main()
