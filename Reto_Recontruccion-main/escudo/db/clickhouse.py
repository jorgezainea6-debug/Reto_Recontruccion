"""Conexión a ClickHouse Cloud — históricos y analítica (Persona 2).

No usar para saldos ni transacciones presupuestales: esa fuente es PostgreSQL.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from escudo.config import CLICKHOUSE


@lru_cache(maxsize=1)
def get_client():
    import clickhouse_connect

    if not CLICKHOUSE.host:
        raise RuntimeError("CLICKHOUSE_HOST no está configurado")
    return clickhouse_connect.get_client(
        host=CLICKHOUSE.host,
        port=CLICKHOUSE.port,
        username=CLICKHOUSE.user,
        password=CLICKHOUSE.password,
        database=CLICKHOUSE.database,
        secure=CLICKHOUSE.secure,
    )


def consultar(sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Filas como diccionarios (apto para la API en Vercel, sin pandas)."""
    return list(get_client().query(sql, parameters=params or {}).named_results())


def consultar_df(sql: str, params: dict[str, Any] | None = None):
    """DataFrame (solo local / notebooks: requiere pandas)."""
    return get_client().query_df(sql, parameters=params or {})


def insertar_df(tabla: str, df) -> None:
    get_client().insert_df(tabla, df)


def disponible() -> bool:
    if not CLICKHOUSE.host:
        return False
    try:
        return bool(get_client().ping())
    except Exception:
        return False
