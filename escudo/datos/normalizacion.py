"""Estandarización de NIT, fechas, montos, texto, UNSPSC y modalidades (ingeniería de datos).

Funciones puras y vectorizables con pandas. Usadas por scripts/ingenieria_datos.py.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date

import numpy as np
import pandas as pd

# Valores que las fuentes usan como "vacío"
CENTINELAS_NULOS = {
    "", "NO DEFINIDO", "NO APLICA", "NO PROVISTO", "N/A", "NA", "NULL", "NONE", "NAN", "SIN DESCRIPCION",
    "NO REGISTRA", "NO REPORTADO", "-", "0",
}

# ---------------------------------------------------------------------------- texto
_MOJIBAKE = re.compile(r"[ÃÂ][\x80-\xBF¡-¿]|Ã|Â")


def reparar_texto(s: object) -> str | None:
    """Corrige texto UTF-8 mal decodificado como Latin-1 ('DÃ­a' → 'Día')."""
    if s is None or (isinstance(s, float) and np.isnan(s)):
        return None
    s = str(s)
    # 'Í' (C3 8D) y 'Ý' pierden su segundo byte en la fuente → 'Ã\ufffd': no es reversible, se infiere 'Í'
    s = s.replace("Ã\ufffd", "Í").replace("Ã\x8d", "Í")
    if _MOJIBAKE.search(s):
        try:
            s = s.encode("latin-1").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    return s


def texto_clave(s: object) -> str:
    """Clave de comparación: sin tildes, MAYÚSCULAS, sin puntuación, espacios simples."""
    s = reparar_texto(s) or ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).upper()
    s = re.sub(r"[^A-Z0-9.,/ ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def es_nulo(s: object) -> bool:
    if s is None or (isinstance(s, float) and np.isnan(s)):
        return True
    return texto_clave(s).rstrip(".") in CENTINELAS_NULOS


def limpiar_centinelas(serie: pd.Series) -> pd.Series:
    """Convierte 'No definido', 'No Aplica', '' … en NaN."""
    return serie.where(~serie.map(es_nulo), np.nan)


# ---------------------------------------------------------------------------- NIT
_PESOS_DV = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]


def calcular_dv(nit: str) -> int:
    """Dígito de verificación DIAN (módulo 11)."""
    total = sum(int(d) * _PESOS_DV[i] for i, d in enumerate(reversed(nit)))
    r = total % 11
    return r if r in (0, 1) else 11 - r


def normalizar_nit(valor: object) -> tuple[str | None, str | None]:
    """Devuelve (documento_base, dv) o (None, None) si no es un documento válido.

    - Quita puntos, guiones, espacios y prefijos.
    - Si trae 10 dígitos y el último es el DV correcto de los 9 primeros, lo separa.
    - Rechaza centinelas, documentos de < 5 o > 15 dígitos y secuencias de ceros.
    """
    if es_nulo(valor):
        return None, None
    texto = str(valor).strip()
    m = re.fullmatch(r"\D*(\d[\d.\s]*)[-\s]+(\d)\D*", texto)   # '900.123.456-7'
    if m:
        base, dv = re.sub(r"\D", "", m.group(1)), m.group(2)
        if 5 <= len(base) <= 15 and int(base) > 0 and str(calcular_dv(base)) == dv:
            return base.lstrip("0") or None, dv
    digitos = re.sub(r"\D", "", texto)
    if not (5 <= len(digitos) <= 15) or int(digitos) == 0:
        return None, None
    digitos = digitos.lstrip("0")
    if len(digitos) == 10 and digitos[0] in "89" and str(calcular_dv(digitos[:9])) == digitos[9]:
        return digitos[:9], digitos[9]           # NIT de persona jurídica con DV pegado
    return digitos, None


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
