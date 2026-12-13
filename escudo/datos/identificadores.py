"""NIT / documentos de identificación en Python puro (apto para Vercel)."""

from __future__ import annotations

import hashlib
import re

from escudo.datos.texto import es_nulo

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


def huella_nit(nit_base: str) -> str:
    """SHA-256 del documento normalizado: las tablas publicadas no exponen NIT ni cédulas en claro."""
    return hashlib.sha256(f"escudo:{nit_base}".encode()).hexdigest()
