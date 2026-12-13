"""Alcance del estudio: Santiago de Cali en periodos de emergencia.

Un solo lugar para el foco territorial y temporal; lo usan las descargas, la ingeniería
de datos, los modelos y los reportes.
"""

from __future__ import annotations

COD_DANE = "76001"
COD_DEPARTAMENTO = "76"
MUNICIPIO = "Santiago de Cali"

PERIODOS: dict[str, dict] = {
    "2010-2011": {"anios": [2010, 2011], "contexto": "Ola invernal / fenómeno de La Niña 2010–2011"},
    "2020-2022": {"anios": [2020, 2021, 2022],
                  "contexto": "Pandemia COVID-19, La Niña 2020–2022 y paro nacional 2021"},
    "2026": {"anios": [2026], "contexto": "Periodo actual"},
}
ANIOS = sorted(a for p in PERIODOS.values() for a in p["anios"])


def periodo_de(anio: int | float | None) -> str | None:
    if anio is None or anio != anio:          # NaN
        return None
    return next((k for k, p in PERIODOS.items() if int(anio) in p["anios"]), None)
