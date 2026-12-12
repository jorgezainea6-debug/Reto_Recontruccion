"""Modelo 1 en tiempo de ejecución (Python puro, apto para la función de Vercel).

Usa los artefactos precalculados por `scripts.entrenar_sobrecostos` en data/referencia/:
  - referencias_sobrecostos.csv   IQR jerárquico (municipio → departamento → nacional)
  - sobrecostos_gb_p95.csv        P50/P95 del Gradient Boosting por grupo × departamento × cantidad
  - ipc_banrep.csv                IPC para llevar el precio a pesos constantes
  - modelo1_resumen.json          versión y métricas

La función pública de evaluación es `escudo.modelos.evaluacion.evaluar_precio`.
"""

from __future__ import annotations

import csv
import json
import math
from datetime import date
from functools import lru_cache
from pathlib import Path


DIR_REF = Path(__file__).resolve().parent.parent.parent / "data" / "referencia"


# ---------------------------------------------------------------------------- carga perezosa
@lru_cache(maxsize=1)
def _referencias() -> dict[tuple, dict]:
    with (DIR_REF / "referencias_sobrecostos.csv").open(encoding="utf-8") as f:
        return {(r["nivel"], r["territorio"].zfill(2) if r["nivel"] == "departamento" else r["territorio"],
                 r["producto"], r["grupo_comparacion"], r["unidad"]):
                {k: float(r[k]) for k in ("n", "mediana", "q1", "q3", "p95", "iqr", "limite_superior")}
                for r in csv.DictReader(f)}


@lru_cache(maxsize=1)
def _gb() -> dict[tuple, list[tuple[float, float, float]]]:
    ruta = DIR_REF / "sobrecostos_gb_p95.csv"
    tabla: dict[tuple, list] = {}
    if not ruta.exists():
        return tabla
    with ruta.open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            dpto = r["cod_departamento"] if r["cod_departamento"] == "*" else r["cod_departamento"].zfill(2)
            k = (r["producto_normalizado"], r["grupo_comparacion"], r["unidad_comparacion"], dpto,
                 int(r["es_municipio_foco"]))
            tabla.setdefault(k, []).append((float(r["cantidad"]), float(r["gb_p50"]), float(r["gb_p95"])))
    return tabla


@lru_cache(maxsize=1)
def _ipc() -> tuple[dict[str, dict[str, float]], str]:
    with (DIR_REF / "ipc_banrep.csv").open(encoding="utf-8") as f:
        filas = {r["periodo"][:7]: {"ipc_total": float(r["ipc_total"]), "ipc_alimentos": float(r["ipc_alimentos"])}
                 for r in csv.DictReader(f)}
    return filas, max(filas)


@lru_cache(maxsize=1)
def resumen() -> dict:
    ruta = DIR_REF / "modelo1_resumen.json"
    return json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {}


# ---------------------------------------------------------------------------- piezas
def factor_ipc(fecha: date, rubro: str) -> float:
    ipc, base = _ipc()
    serie = "ipc_alimentos" if rubro == "ALIM" else "ipc_total"
    mes = min(fecha.strftime("%Y-%m"), base)
    mes = mes if mes in ipc else min(ipc)
    return ipc[base][serie] / ipc[mes][serie]


def referencia(producto: str, grupo: str, unidad: str, region: str | None,
               min_n: int = 0) -> tuple[str | None, dict | None, int]:
    """Referencia más local con al menos `min_n` compras (municipio → departamento → nacional).

    `region` = código DANE de municipio (5 dígitos) o departamento (2). Devuelve (nivel, ref, n_max) donde
    n_max es el mayor número de compras comparables disponible en cualquier nivel (para explicar la falta).
    """
    refs = _referencias()
    mpio = region if region and len(region) == 5 else None
    dpto = region[:2] if region else None
    n_max = 0
    for nivel, territorio in (("municipio", mpio), ("departamento", dpto), ("nacional", "CO")):
        if territorio and (r := refs.get((nivel, territorio, producto, grupo, unidad))):
            n_max = max(n_max, int(r["n"]))
            if r["n"] >= min_n:
                return nivel, r, n_max
    return None, None, n_max


def cuantiles_gb(producto: str, grupo: str, unidad: str, region: str | None, cantidad: float,
                 municipio_foco: str = "76001") -> tuple[float, float] | None:
    tabla = _gb()
    dpto = region[:2] if region else None
    foco = int(bool(region) and region == municipio_foco)
    for k in ((producto, grupo, unidad, dpto, foco), (producto, grupo, unidad, dpto, 0), (producto, grupo, unidad, "*", 0)):
        if filas := tabla.get(k):
            objetivo = math.log1p(max(cantidad, 0))
            _, p50, p95 = min(filas, key=lambda x: abs(math.log1p(x[0]) - objetivo))
            return p50, p95
    return None


@lru_cache(maxsize=1)
def _distribuciones() -> dict:
    ruta = DIR_REF / "distribuciones_precios.json"
    return json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {"percentiles": [], "grupos": {}}


def distribucion(nivel: str, region: str | None, producto: str, grupo: str, unidad: str) -> dict | None:
    """Percentiles (0..100) de los precios comparables de la referencia usada (para graficar)."""
    territorio = {"municipio": region, "departamento": region[:2] if region else None, "nacional": "CO"}[nivel]
    d = _distribuciones()
    valores = d["grupos"].get("|".join([nivel, str(territorio), producto, grupo, unidad]))
    return {"percentiles": d["percentiles"], "valores": valores} if valores else None
