"""Utilidades compartidas por los routers de la API."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from fastapi import HTTPException

from escudo.db import postgres

PREFIJO = "/api/py"


def pg(sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Consulta PostgreSQL; si la BD no responde devuelve 503 en vez de 500."""
    try:
        filas = postgres.consultar(sql, params)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail=f"PostgreSQL no disponible: {type(exc).__name__}",
        ) from exc
    # Lectura para visualización: Decimal -> float (JSON numérico). Los cálculos
    # monetarios se hacen en PostgreSQL / motor con Decimal, nunca en el frontend.
    return [{k: float(v) if isinstance(v, Decimal) else v for k, v in f.items()} for f in filas]
