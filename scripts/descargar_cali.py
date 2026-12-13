"""Contratos de emergencia de entidades de Cali en los periodos de estudio (escudo/datos/alcance.py).

    python -m scripts.descargar_cali

Fuentes:
  - SECOP II contratos (datos.gov.co jbjy-vk9h) — gratis; 2020–2022 y 2026.
  - SECOP I procesos  (datos.gov.co f789-7hwg) — gratis; solo trae cargas desde 2018.
  - SECOP I 2010–2011 vía Croma (contracts-search, Valle del Cauca → filtro Cali) — 1 crédito/página.

Se descartan columnas con datos personales (documentos de supervisores/ordenadores, contactos).
Salida: data/raw/cali/*.csv
"""

from __future__ import annotations

import logging

import pandas as pd
from dotenv import load_dotenv

from escudo.config import DIR_DATOS_RAW, RAIZ
from escudo.datos.alcance import ANIOS
from escudo.fuentes.croma import Croma, CromaError
from scripts.descargar_datos_abiertos import _paginado, _sesion

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("cali")
DIR = DIR_DATOS_RAW / "cali"

PALABRAS = ["EMERGENCIA", "DAMNIFICAD", "AYUDA HUMANITARIA", "CALAMIDAD", "URGENCIA MANIFIESTA", "INUNDACI",
            "OLA INVERNAL", "COVID", "PANDEMIA", "DESASTRE", "ALBERGUE", "KIT ALIMENTARIO", "MERCADOS"]
PERSONALES = ("supervisor", "ordenador", "representante", "correo", "telefono", "direccion", "direcci_n", "nombre_del_rep",
              "cuenta", "banco", "sexo_replegal",
              "identificaci_n_representante", "nacionalidad_representante", "domicilio_representante",
              "genero_representante", "n_mero_de_documento", "tipo_de_documento")


def _filtro(campo: str) -> str:
    return "(" + " OR ".join(f"upper({campo}) like '%{p}%'" for p in PALABRAS) + ")"


def _sin_personales(df: pd.DataFrame) -> pd.DataFrame:
    return df[[c for c in df.columns if not any(p in c.lower() for p in PERSONALES)]]


def secop_ii(s) -> pd.DataFrame:
    anios = ",".join(str(a) for a in ANIOS if a >= 2015)
    where = (f"ciudad='Cali' AND date_extract_y(fecha_de_firma) in ({anios}) AND "
             f"({_filtro('objeto_del_contrato')} OR {_filtro('descripcion_del_proceso')})")
    return _sin_personales(_paginado(s, "jbjy-vk9h", {"$where": where}))


def secop_i(s) -> pd.DataFrame:
    anios = ",".join(f"'{a}'" for a in ANIOS)
    where = (f"municipio_entidad='Cali' AND anno_firma_contrato in ({anios}) AND "
             f"({_filtro('detalle_del_objeto_a_contratar')} OR {_filtro('objeto_a_contratar')})")
    return _sin_personales(_paginado(s, "f789-7hwg", {"$where": where}))


def secop_croma_2010_2011() -> pd.DataFrame:
    c = Croma(max_creditos=150)
    filas: dict[str, dict] = {}
    for anio in (2010, 2011):
        for q in ["emergencia", "damnificados", "ola invernal", "ayuda humanitaria", "inundación",
                  "calamidad pública", "urgencia manifiesta", "atención de desastres"]:
            try:
                for r in c.paginar("/co/secop/contracts-search/v1",
                                   {"department": "Valle del Cauca", "query": q, "year": anio}, max_paginas=5):
                    filas.setdefault(r["id"], {**r, "consulta": q})
            except CromaError as e:
                log.warning("Croma falló (%s %s): %s", anio, q, str(e)[:80])
    df = pd.DataFrame(filas.values())
    log.info("Croma 2010–2011 Valle: %s contratos · %s", len(df), c.resumen())
    if df.empty:
        return df
    cali = df["entity_city"].fillna("").str.upper().str.contains("CALI") & \
        ~df["entity_city"].fillna("").str.upper().str.contains("CALIMA|CALIFORNIA")
    return df[cali]


def main() -> None:
    DIR.mkdir(parents=True, exist_ok=True)
    s = _sesion()
    for nombre, fn in [("secop_ii_cali", lambda: secop_ii(s)), ("secop_i_cali", lambda: secop_i(s)),
                       ("secop_croma_2010_2011_cali", secop_croma_2010_2011)]:
        df = fn()
        df.to_csv(DIR / f"{nombre}.csv", index=False)
        log.info("→ %s.csv (%s filas)", nombre, len(df))


if __name__ == "__main__":
    main()
