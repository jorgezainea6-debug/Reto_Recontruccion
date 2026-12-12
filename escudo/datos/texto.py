"""Normalización de texto en Python puro (sin pandas/numpy): apta para la función de Vercel."""

from __future__ import annotations

import math
import re
import unicodedata

# Valores que las fuentes usan como "vacío"
CENTINELAS_NULOS = {
    "", "NO DEFINIDO", "NO APLICA", "NO PROVISTO", "N/A", "NA", "NULL", "NONE", "NAN", "SIN DESCRIPCION",
    "NO REGISTRA", "NO REPORTADO", "-", "0",
}
_MOJIBAKE = re.compile(r"[ÃÂ][\x80-\xBF¡-¿]|Ã|Â")


def _es_nan(s: object) -> bool:
    return isinstance(s, float) and math.isnan(s)


def reparar_texto(s: object) -> str | None:
    """Corrige texto UTF-8 mal decodificado como Latin-1 ('DÃ­a' → 'Día')."""
    if s is None or _es_nan(s):
        return None
    s = str(s)
    # 'Í' (C3 8D) pierde su segundo byte en la fuente → 'Ã�': no es reversible, se infiere 'Í'
    s = s.replace("Ã�", "Í").replace("Ã\x8d", "Í")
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
    if s is None or _es_nan(s):
        return True
    return texto_clave(s).rstrip(".") in CENTINELAS_NULOS
