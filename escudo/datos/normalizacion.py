"""Estandarización de NIT, fechas, montos, texto, UNSPSC y modalidades (ingeniería de datos).

Funciones puras y vectorizables con pandas. Usadas por scripts/ingenieria_datos.py.
"""

from __future__ import annotations

import re
from datetime import date

import numpy as np
import pandas as pd

from escudo.datos.texto import CENTINELAS_NULOS, es_nulo, reparar_texto, texto_clave  # noqa: F401


def limpiar_centinelas(serie: pd.Series) -> pd.Series:
    """Convierte 'No definido', 'No Aplica', '' … en NaN."""
    return serie.where(~serie.map(es_nulo), np.nan)


# ---------------------------------------------------------------------------- NIT
from escudo.datos.identificadores import calcular_dv, normalizar_nit  # noqa: E402,F401


def serie_nit(serie: pd.Series) -> pd.Series:
    return serie.map(lambda v: normalizar_nit(v)[0])


# ---------------------------------------------------------------------------- fechas y montos
FECHA_MIN = pd.Timestamp("2000-01-01")


def a_fecha(serie: pd.Series, fecha_max: date | None = None) -> pd.Series:
    """Parsea fechas ISO/dd-mm-aaaa; fuera de [2000-01-01, hoy] → NaT."""
    s = limpiar_centinelas(serie.astype("string"))
    f = pd.to_datetime(s, errors="coerce", utc=True, format="mixed", dayfirst=False)
    f = f.dt.tz_convert(None).dt.normalize()
    tope = pd.Timestamp(fecha_max or date.today())
    return f.where((f >= FECHA_MIN) & (f <= tope))


def a_monto(serie: pd.Series) -> pd.Series:
    """Convierte montos en COP a float. Acepta '1.234.567,89', '$ 1,234,567.89', '1234567'."""
    def uno(v: object) -> float:
        if es_nulo(v) and str(v).strip() != "0":
            return np.nan
        if isinstance(v, (int, float, np.number)):
            return float(v)
        t = re.sub(r"[^\d.,-]", "", str(v))
        if not t:
            return np.nan
        if "," in t and "." in t:                     # el último separador es el decimal
            t = t.replace(".", "").replace(",", ".") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
        elif "," in t:
            t = t.replace(",", ".") if len(t.split(",")[-1]) in (1, 2) else t.replace(",", "")
        elif t.count(".") > 1 or (t.count(".") == 1 and len(t.split(".")[-1]) == 3):
            t = t.replace(".", "")                    # separador de miles
        try:
            return float(t)
        except ValueError:
            return np.nan

    return serie.map(uno).astype(float)


# ---------------------------------------------------------------------------- UNSPSC
def parsear_unspsc(codigo: object) -> dict[str, str | None]:
    """'V1.80111623' → segmento 80, familia 8011, clase 801116, producto 80111623."""
    d = re.sub(r"\D", "", str(codigo or ""))
    if codigo and str(codigo).upper().startswith("V1."):
        d = re.sub(r"\D", "", str(codigo)[3:])
    if len(d) < 2:
        return {"unspsc_segmento": None, "unspsc_familia": None, "unspsc_clase": None, "unspsc_producto": None}
    d = d[:8]
    return {
        "unspsc_segmento": d[:2],
        "unspsc_familia": d[:4] if len(d) >= 4 else None,
        "unspsc_clase": d[:6] if len(d) >= 6 else None,
        "unspsc_producto": d if len(d) == 8 else None,
    }


# ---------------------------------------------------------------------------- modalidad
_MODALIDADES = [
    ("CONTRATACION_DIRECTA", r"DIRECTA"),
    ("MINIMA_CUANTIA", r"MINIMA CUANTIA"),
    ("LICITACION_PUBLICA", r"LICITACION"),
    ("SELECCION_ABREVIADA", r"SELECCION ABREVIADA|SUBASTA"),
    ("CONCURSO_MERITOS", r"CONCURSO DE MERITOS|CONCURSO MERITOS"),
    ("REGIMEN_ESPECIAL", r"REGIMEN ESPECIAL|ESPECIAL"),
    ("ACUERDO_MARCO_TVEC", r"ACUERDO MARCO|GRANDES SUPERFICIES|AGREGACION|TIENDA VIRTUAL"),
    ("ASOCIACION_PUBLICO_PRIVADA", r"PUBLICO PRIVADA|APP"),
]


def homologar_modalidad(valor: object) -> str | None:
    if es_nulo(valor):
        return None
    k = texto_clave(valor)
    for canon, patron in _MODALIDADES:
        if re.search(patron, k):
            return canon
    return "OTRA"
