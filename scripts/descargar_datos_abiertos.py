"""Descarga desde datos.gov.co (API Socrata, gratuita) las fuentes que Croma no cubre.

    python -m scripts.descargar_datos_abiertos tvec          # TVEC ítems (productos del catálogo) + órdenes
    python -m scripts.descargar_datos_abiertos proveedores   # SECOP II proveedores registrados (NIT de los contratos)
    python -m scripts.descargar_datos_abiertos todo

Datasets:
  3hdv-smhz  TVEC - Compras por item              (precio, cantidad, unidad por ítem)
  rgxm-mmea  TVEC - Consolidado (órdenes)         (entidad, proveedor, departamento, ciudad)
  qmzu-gj57  SECOP II - Proveedores Registrados   (fecha de registro, PYME, tipo de empresa, ubicación)

Minimización de datos personales: NO se descargan teléfonos, correos, direcciones ni
datos de contacto de representantes legales, ni el nombre del solicitante de la orden.
Opcional: SOCRATA_APP_TOKEN en .env para evitar límites de velocidad.
"""

from __future__ import annotations

import argparse
import logging
import os
import time

import pandas as pd
import requests
from dotenv import load_dotenv

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.datos.normalizacion import normalizar_nit
from escudo.datos.productos import CATALOGO

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("datos_abiertos")

BASE = "https://www.datos.gov.co/resource"
DIR_TVEC = DIR_DATOS_RAW / "tvec"
DIR_SECOP = DIR_DATOS_RAW / "secop"
LOTE = 50_000

COLUMNAS_ORDENES = [
    "identificador_de_la_orden", "a_o", "fecha", "entidad", "nit_entidad", "id_entidad", "rama_de_la_entidad",
    "orden_de_la_entidad", "sector_de_la_entidad", "proveedor", "nit_proveedor", "actividad_economica_proveedor",
    "estado", "agregacion", "ciudad", "departamento", "total", "destinacion_gasto", "origen_recursos",
]
COLUMNAS_PROVEEDORES = [
    "codigo", "nombre", "nit", "es_entidad", "es_grupo", "esta_activa", "fecha_creacion",
    "codigo_categoria_principal", "descripcion_categoria_principal", "departamento", "municipio",
    "ubicacion", "tipo_empresa", "espyme", "tama_o_entidad",
]
# Variantes con tilde: el LIKE de Socrata distingue acentos
_TILDES = {"JABON": "JABÓN", "FRIJOL": "FRÍJOL", "ATUN": "ATÚN", "AZUCAR": "AZÚCAR", "BOTIQUIN": "BOTIQUÍN",
           "REHIDRATACION": "REHIDRATACIÓN", "PAPEL HIGIENICO": "PAPEL HIGIÉNICO"}
_EXTRA = ["FRAZADA", "MOSQUITERO", "MASCARILLA", "TABLETA", "CUBREBOCAS", "POTABILIZ"]


def _sesion() -> requests.Session:
    s = requests.Session()
    if token := os.getenv("SOCRATA_APP_TOKEN"):
        s.headers["X-App-Token"] = token
    return s


def _consulta(s: requests.Session, dataset: str, params: dict, reintentos: int = 4) -> list[dict]:
    for intento in range(reintentos + 1):
        r = s.get(f"{BASE}/{dataset}.json", params=params, timeout=180)
        if r.status_code == 200:
            return r.json()
        log.warning("Socrata %s (%s); reintento %s", r.status_code, r.text[:120], intento + 1)
        time.sleep(2 ** (intento + 1))
    raise RuntimeError(f"Fallo descargando {dataset}: {r.status_code}")


def _paginado(s: requests.Session, dataset: str, params: dict) -> pd.DataFrame:
    filas, offset = [], 0
    while True:
        lote = _consulta(s, dataset, {**params, "$limit": LOTE, "$offset": offset, "$order": ":id"})
        filas += lote
        log.info("%s: %s filas", dataset, len(filas))
        if len(lote) < LOTE:
            return pd.DataFrame(filas)
        offset += LOTE


def _en_lotes(s: requests.Session, dataset: str, campo: str, valores: list[str], select: list[str],
              tam: int = 300) -> pd.DataFrame:
    filas = []
    for i in range(0, len(valores), tam):
        lista = ",".join(f"'{v}'" for v in valores[i:i + tam])
        filas += _consulta(s, dataset, {"$select": ",".join(select), "$where": f"{campo} in ({lista})",
                                        "$limit": LOTE})
        if (i // tam) % 10 == 0:
            log.info("%s: lote %s/%s · %s filas", dataset, i // tam + 1, -(-len(valores) // tam), len(filas))
    return pd.DataFrame(filas)


def tvec(s: requests.Session) -> None:
    palabras = sorted({p.palabra_busqueda for p in CATALOGO if p.palabra_busqueda} | set(_EXTRA))
    palabras += [_TILDES[p] for p in palabras if p in _TILDES]
    where = " OR ".join(f"upper(item) like '%{p}%'" for p in palabras)
    items = _paginado(s, "3hdv-smhz", {"$where": where})
    DIR_TVEC.mkdir(parents=True, exist_ok=True)
    items.to_csv(DIR_TVEC / "tvec_items.csv", index=False)
    log.info("→ tvec_items.csv (%s filas, %s palabras de búsqueda)", len(items), len(palabras))

    ordenes_id = sorted(items["orden_de_compra"].dropna().astype(str).unique())
    ordenes = _en_lotes(s, "rgxm-mmea", "identificador_de_la_orden", ordenes_id, COLUMNAS_ORDENES)
    ordenes.to_csv(DIR_TVEC / "tvec_ordenes.csv", index=False)
    log.info("→ tvec_ordenes.csv (%s órdenes de %s solicitadas)", len(ordenes), len(ordenes_id))


def proveedores(s: requests.Session) -> None:
    from scripts.ingenieria_datos import contratos_crudos     # nacional (Croma) + Cali (datos abiertos)
    contratos = contratos_crudos()
    bases = {normalizar_nit(v)[0] for v in contratos["provider_document"].dropna()} - {None}
    # SECOP II registra el NIT a veces con DV pegado: se consultan ambas formas
    from escudo.datos.normalizacion import calcular_dv
    variantes = sorted(bases | {b + str(calcular_dv(b)) for b in bases if len(b) == 9 and b[0] in "89"})
    df = _en_lotes(s, "qmzu-gj57", "nit", variantes, COLUMNAS_PROVEEDORES)
    DIR_SECOP.mkdir(parents=True, exist_ok=True)
    df.to_csv(DIR_SECOP / "proveedores_registrados.csv", index=False)
    log.info("→ proveedores_registrados.csv (%s filas para %s documentos)", len(df), len(bases))


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("tarea", choices=["tvec", "proveedores", "todo"])
    a = p.parse_args()
    s = _sesion()
    if a.tarea in ("tvec", "todo"):
        tvec(s)
    if a.tarea in ("proveedores", "todo"):
        proveedores(s)


if __name__ == "__main__":
    main()
