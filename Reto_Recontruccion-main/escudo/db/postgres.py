"""Conexión a PostgreSQL — fuente OFICIAL de saldos y transacciones (Persona 1).

Sin pandas a propósito: este módulo corre dentro de la función serverless de
Vercel, donde el tamaño del paquete está limitado. Para notebooks usar
`consultar_df`, que importa pandas solo cuando se llama.
"""

from __future__ import annotations

import json
from contextlib import contextmanager
from functools import lru_cache
from typing import Any, Iterator

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.pool import NullPool

from escudo.config import EN_VERCEL, POSTGRES


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    if EN_VERCEL:
        # Serverless: sin pool propio; usar la cadena "pooled" de Neon/Supabase.
        # prepare_threshold=None evita prepared statements, incompatibles con pgbouncer.
        return create_engine(
            POSTGRES.url, poolclass=NullPool, future=True, connect_args={"prepare_threshold": None}
        )
    return create_engine(POSTGRES.url, pool_pre_ping=True, future=True)


@contextmanager
def transaccion() -> Iterator[Connection]:
    """Bloque transaccional: commit al salir, rollback si hay excepción.

    Para operaciones monetarias usar siempre este contexto y bloquear las
    filas involucradas (SELECT ... FOR UPDATE) antes de validar saldos.
    """
    with get_engine().begin() as conn:
        yield conn


def consultar(sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    with get_engine().connect() as conn:
        return [dict(r) for r in conn.execute(text(sql), params or {}).mappings().all()]


def consultar_df(sql: str, params: dict[str, Any] | None = None):
    import pandas as pd  # solo entorno local / notebooks

    return pd.DataFrame(consultar(sql, params))


def disponible() -> bool:
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


def registrar_auditoria(
    conn: Connection,
    *,
    usuario: str,
    operacion: str,
    entidad: str,
    entidad_id: str | int | None = None,
    estado_anterior: dict | None = None,
    estado_nuevo: dict | None = None,
    justificacion: str | None = None,
    modelo: str | None = None,
    version_modelo: str | None = None,
    politica: str | None = None,
    resultado_revision: str | None = None,
) -> None:
    """Inserta un registro en la auditoría dentro de la MISMA transacción de la operación."""
    conn.execute(
        text(
            """
            INSERT INTO auditoria (usuario, operacion, entidad, entidad_id, estado_anterior,
                                   estado_nuevo, justificacion, modelo, version_modelo,
                                   politica, resultado_revision)
            VALUES (:usuario, :operacion, :entidad, :entidad_id, CAST(:ea AS JSONB),
                    CAST(:en AS JSONB), :justificacion, :modelo, :version_modelo,
                    :politica, :resultado_revision)
            """
        ),
        {
            "usuario": usuario,
            "operacion": operacion,
            "entidad": entidad,
            "entidad_id": None if entidad_id is None else str(entidad_id),
            "ea": json.dumps(estado_anterior, default=str) if estado_anterior else None,
            "en": json.dumps(estado_nuevo, default=str) if estado_nuevo else None,
            "justificacion": justificacion,
            "modelo": modelo,
            "version_modelo": version_modelo,
            "politica": politica,
            "resultado_revision": resultado_revision,
        },
    )
