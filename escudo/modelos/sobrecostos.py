"""Modelo 1 — Detección de sobrecostos (línea base IQR).

Metodología: precios unitarios homologados y ajustados por IPC →
mediana, Q1, Q3, P95, IQR → límite superior = Q3 + 1.5 × IQR.
La extensión con Gradient Boosting cuantílico va en otro módulo.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass

NOMBRE_MODELO = "sobrecostos_iqr"
VERSION_MODELO = "0.1.0"
MIN_OBSERVACIONES = 8


@dataclass(frozen=True)
class ReferenciaPrecio:
    n: int
    mediana: float
    q1: float
    q3: float
    p95: float
    iqr: float
    limite_superior: float


def _cuantil(ordenados: list[float], q: float) -> float:
    """Interpolación lineal (equivalente al método por defecto de NumPy/Pandas)."""
    pos = (len(ordenados) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    return ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (pos - lo)


def referencia_precios(precios: Iterable[float | None]) -> ReferenciaPrecio | None:
    """Calcula la referencia estadística. None si no hay suficientes datos comparables.

    Implementado sin NumPy/Pandas para poder ejecutarse en la función de Vercel.
    """
    x = sorted(float(p) for p in precios if p is not None and not math.isnan(float(p)) and float(p) > 0)
    if len(x) < MIN_OBSERVACIONES:
        return None
    q1, mediana, q3, p95 = (_cuantil(x, q) for q in (0.25, 0.5, 0.75, 0.95))
    iqr = q3 - q1
    return ReferenciaPrecio(
        n=len(x), mediana=mediana, q1=q1, q3=q3, p95=p95, iqr=iqr, limite_superior=q3 + 1.5 * iqr
    )


def comparar_con_referencia(precio_ofertado: float, ref: ReferenciaPrecio | None) -> dict:
    """Devuelve la alerta y el detalle para auditoría / ClickHouse."""
    if ref is None:
        return {"alerta": False, "motivo": "Sin referencia suficiente", "modelo": NOMBRE_MODELO,
                "version": VERSION_MODELO}
    sobre_mediana = (precio_ofertado / ref.mediana - 1) if ref.mediana else None
    return {
        "alerta": precio_ofertado > ref.limite_superior,
        "precio_ofertado": precio_ofertado,
        "limite_superior": ref.limite_superior,
        "mediana": ref.mediana,
        "sobrecosto_vs_mediana": sobre_mediana,
        "n_comparables": ref.n,
        "modelo": NOMBRE_MODELO,
        "version": VERSION_MODELO,
    }
