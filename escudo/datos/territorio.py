"""Homologación de departamentos y municipios a códigos DIVIPOLA (DANE).

Base: data/referencia/municipios_dane.csv (1.122 municipios, vía Croma).
"""

from __future__ import annotations

import re
from functools import lru_cache

import pandas as pd

from escudo.config import RAIZ
from escudo.datos.normalizacion import es_nulo, texto_clave

ARCHIVO = RAIZ / "data" / "referencia" / "municipios_dane.csv"

# Variantes de nombre de departamento que usan SECOP / TVEC
ALIAS_DEPARTAMENTO = {
    "BOGOTA": "11", "BOGOTA D.C": "11", "BOGOTA D.C.": "11", "BOGOTA DC": "11", "DISTRITO CAPITAL": "11",
    "DISTRITO CAPITAL DE BOGOTA": "11", "SANTAFE DE BOGOTA": "11", "SANTA FE DE BOGOTA": "11",
    "SAN ANDRES": "88", "SAN ANDRES PROVIDENCIA Y SANTA CATALINA": "88",
    "ARCHIPIELAGO DE SAN ANDRES PROVIDENCIA Y SANTA CATALINA": "88",
    "ARCHIPIELAGO DE SAN ANDRES, PROVIDENCIA Y SANTA CATALINA": "88",
    "SAN ANDRES, PROVIDENCIA Y SANTA CATALINA": "88", "VALLE": "76", "NORTE SANTANDER": "54",
    "GUAJIRA": "44",
}

# Variantes de municipio frecuentes → código DIVIPOLA
ALIAS_MUNICIPIO = {
    "BOGOTA": "11001", "BOGOTA D.C": "11001", "BOGOTA D.C.": "11001", "BOGOTA DC": "11001",
    "SANTA FE DE BOGOTA": "11001", "DISTRITO CAPITAL": "11001",
    "CARTAGENA": "13001", "CARTAGENA DE INDIAS": "13001", "CUCUTA": "54001", "TUMACO": "52835",
    "SANTA MARTA": "47001", "BUENAVENTURA": "76109", "MOMPOS": "13468", "MOMPOX": "13468",
    "CALI": "76001", "SANTIAGO DE CALI": "76001", "TOLU": "70820", "SAN ANDRES": "88001",
    "BARRANCABERMEJA": "68081", "PROVIDENCIA": "88564",
}


def _clave_municipio(s: object) -> str:
    k = texto_clave(s)
    k = re.sub(r"\(.*?\)", "", k)
    k = re.sub(r",? D\.?C\.?$| DISTRITO.*$", "", k)
    return re.sub(r"[.,]", "", k).strip()


class Homologador:
    def __init__(self, municipios: pd.DataFrame | None = None):
        m = municipios if municipios is not None else pd.read_csv(
            ARCHIVO, dtype={"cod_dane": str, "cod_departamento": str}
        )
        m["cod_dane"] = m["cod_dane"].str.zfill(5)
        m["cod_departamento"] = m["cod_departamento"].str.zfill(2)
        self.nombre_mpio = dict(zip(m["cod_dane"], m["nombre"]))
        self.nombre_dpto = dict(zip(m["cod_departamento"], m["departamento"]))
        self.dptos: dict[str, str] = {texto_clave(n).replace(",", ""): c for c, n in self.nombre_dpto.items()}
        self.dptos.update({k.replace(",", ""): v for k, v in ALIAS_DEPARTAMENTO.items()})
        self.por_dpto: dict[tuple[str, str], str] = {}
        self.por_nombre: dict[str, list[str]] = {}
        for c, d, n in zip(m["cod_dane"], m["cod_departamento"], m["nombre"]):
            k = _clave_municipio(n)
            self.por_dpto[(d, k)] = c
            self.por_nombre.setdefault(k, []).append(c)

    def departamento(self, nombre: object) -> str | None:
        if es_nulo(nombre):
            return None
        k = texto_clave(nombre).replace(",", "").rstrip(".")
        if k in self.dptos:
            return self.dptos[k]
        if re.fullmatch(r"\d{1,2}", k):
            return k.zfill(2)
        return next((c for n, c in self.dptos.items() if k.startswith(n) or n.startswith(k)), None)

    def municipio(self, nombre: object, departamento: object = None) -> str | None:
        """Código DIVIPOLA de 5 dígitos, o None si no se puede determinar sin ambigüedad."""
        if es_nulo(nombre):
            return None
        k = _clave_municipio(nombre)
        if re.fullmatch(r"\d{5}", k):
            return k
        dpto = self.departamento(departamento)
        if dpto and (dpto, k) in self.por_dpto:
            return self.por_dpto[(dpto, k)]
        if k in ALIAS_MUNICIPIO and (not dpto or ALIAS_MUNICIPIO[k][:2] == dpto):
            return ALIAS_MUNICIPIO[k]
        candidatos = self.por_nombre.get(k, [])
        if dpto:
            candidatos = [c for c in candidatos if c[:2] == dpto]
            if not candidatos:  # coincidencia parcial dentro del departamento ('SAN JOSE DE CUCUTA' ~ 'CUCUTA')
                candidatos = [c for (d, n), c in self.por_dpto.items() if d == dpto and (k in n or n in k) and len(min(k, n, key=len)) >= 4]
        return candidatos[0] if len(candidatos) == 1 else None

    def desde_ubicacion(self, texto: object) -> str | None:
        """SECOP 'location': 'Colombia, Valle del Cauca , Dagua' → '76233'."""
        if es_nulo(texto):
            return None
        partes = [p.strip() for p in str(texto).split(",") if p.strip()]
        if partes and texto_clave(partes[0]) == "COLOMBIA":
            partes = partes[1:]
        if len(partes) >= 2:
            return self.municipio(partes[-1], partes[-2])
        return None


@lru_cache(maxsize=1)
def homologador() -> Homologador:
    return Homologador()
