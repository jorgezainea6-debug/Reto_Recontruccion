"""Modelo 1 en tiempo de ejecución (Python puro, apto para la función de Vercel).

Usa los artefactos precalculados por `scripts.entrenar_sobrecostos` en data/referencia/:
  - referencias_sobrecostos.csv   IQR jerárquico (municipio → departamento → nacional)
  - sobrecostos_gb_p95.csv        P50/P95 del Gradient Boosting por grupo × departamento × cantidad
  - ipc_banrep.csv                IPC para llevar el precio a pesos constantes
  - modelo1_resumen.json          versión y métricas

Política C: alerta IQR → REVISION obligatoria; Gradient Boosting → aviso informativo.
"""

from __future__ import annotations

import csv
import json
import math
from datetime import date
from functools import lru_cache
from pathlib import Path

from escudo.datos.productos import POR_CODIGO, clasificar, factor_presentacion, variante_catalogo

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


def referencia(producto: str, grupo: str, unidad: str, cod_dane: str | None) -> tuple[str | None, dict | None]:
    refs = _referencias()
    dpto = cod_dane[:2] if cod_dane else None
    for nivel, territorio in (("municipio", cod_dane), ("departamento", dpto), ("nacional", "CO")):
        if territorio and (r := refs.get((nivel, territorio, producto, grupo, unidad))):
            return nivel, r
    return None, None


def cuantiles_gb(producto: str, grupo: str, unidad: str, cod_dane: str | None, cantidad: float,
                 municipio_foco: str = "76001") -> tuple[float, float] | None:
    tabla = _gb()
    dpto = cod_dane[:2] if cod_dane else None
    foco = int(bool(cod_dane) and cod_dane == municipio_foco)
    for k in ((producto, grupo, unidad, dpto, foco), (producto, grupo, unidad, dpto, 0), (producto, grupo, unidad, "*", 0)):
        if filas := tabla.get(k):
            objetivo = math.log1p(max(cantidad, 0))
            _, p50, p95 = min(filas, key=lambda x: abs(math.log1p(x[0]) - objetivo))
            return p50, p95
    return None


# ---------------------------------------------------------------------------- evaluación
def evaluar_compra(descripcion: str, unidad_medida: str, cantidad: float, precio_unitario: float,
                   cod_dane: str | None = None, fecha: date | None = None) -> dict:
    """Evalúa un precio ofertado. Devuelve un dict serializable (incluye motivo si no es evaluable)."""
    fecha = fecha or date.today()
    meta = resumen()
    base = {"modelo": meta.get("modelo", "sobrecostos-precios"), "version": meta.get("version"),
            "evaluable": False, "alerta_iqr": False, "aviso_gb": False}
    producto = clasificar(descripcion)
    if not producto:
        return {**base, "motivo": "Producto fuera del catálogo de emergencia (no hay compras comparables)"}
    p = POR_CODIGO[producto]
    factor, regla = factor_presentacion(descripcion, unidad_medida, p.unidad_base)
    variante = variante_catalogo(descripcion)
    grupo = variante or "MERCADO_ABIERTO"
    unidad = "UND_CATALOGO" if regla == "acuerdo_marco_xN" and p.unidad_base in ("L", "KG") else p.unidad_base
    info = {**base, "producto": producto, "producto_nombre": p.nombre, "rubro": p.rubro,
            "grupo_comparacion": grupo, "unidad_comparacion": unidad, "regla_presentacion": regla}
    if not factor or precio_unitario <= 0 or cantidad <= 0:
        return {**info, "motivo": f"No se pudo determinar la presentación ({regla}); indique volumen/peso o paquete"}

    precio_base = precio_unitario / factor
    precio_real = precio_base * factor_ipc(fecha, p.rubro)
    nivel, ref = referencia(producto, grupo, unidad, cod_dane)
    if not ref:
        return {**info, "precio_base": round(precio_base, 2), "precio_base_real": round(precio_real, 2),
                "motivo": "Sin compras comparables suficientes (≥ 8) para este grupo"}
    alerta = precio_real > ref["limite_superior"]
    gb = cuantiles_gb(producto, grupo, unidad, cod_dane, cantidad * factor)
    aviso = bool(gb and precio_real > gb[1])
    return {
        **info, "evaluable": True,
        "factor_conversion": factor, "precio_base": round(precio_base, 2), "precio_base_real": round(precio_real, 2),
        "nivel_referencia": nivel, "n_referencia": int(ref["n"]), "mediana_ref": round(ref["mediana"], 2),
        "q3_ref": round(ref["q3"], 2), "limite_iqr": round(ref["limite_superior"], 2),
        "sobrecosto_vs_mediana_pct": round((precio_real / ref["mediana"] - 1) * 100, 1),
        "alerta_iqr": alerta,
        "gb_p50": round(gb[0], 2) if gb else None, "gb_p95": round(gb[1], 2) if gb else None,
        "aviso_gb": aviso and not alerta,
    }
