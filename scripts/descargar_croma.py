"""Descarga de fuentes de Colombia vía Croma (Persona 2 · parte analítica).

Uso:
    python -m scripts.descargar_croma territorial        # DANE censo + IPM municipal  (~6 créditos)
    python -m scripts.descargar_croma ipc                # BanRep IPC mensual          (~2 créditos)
    python -m scripts.descargar_croma secop              # Contratos SECOP de emergencia (≤ tope)
    python -m scripts.descargar_croma sanciones          # Multas y sanciones SECOP    (≤ tope)
    python -m scripts.descargar_croma todo --max-creditos 1500

Salidas:
    data/raw/croma/*.jsonl          respuesta cruda (no versionada)
    data/referencia/*.csv           tablas pequeñas de referencia (SÍ versionadas)
    data/processed/*.csv            tablas grandes procesadas (no versionadas → cargar a ClickHouse)
"""

from __future__ import annotations

import argparse
import json
import logging
from datetime import date
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.fuentes.croma import Croma, PresupuestoAgotado

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("descarga")

DIR_RAW = DIR_DATOS_RAW / "croma"
DIR_REF = RAIZ / "data" / "referencia"

# Búsquedas de texto completo sobre SECOP (objeto/descripción) ligadas a atención de emergencias.
CONSULTAS_SECOP = [
    "ayuda humanitaria",
    "kit alimentario",
    "kit de aseo",
    "agua potable carrotanque",
    "atención de emergencia",
    "calamidad pública",
    "urgencia manifiesta",
    "albergue temporal",
    "frazadas colchonetas",
    "mercados damnificados",
]
ANIO_INICIAL = 2019
PAGINAS_POR_ANIO = 5          # 5 × 100 = hasta 500 contratos por (consulta, año)
# Las búsquedas de Croma devuelven como máximo 1.000 filas: se consulta por departamento.
DEPARTAMENTOS = ["05", "08", "11", "13", "15", "17", "18", "19", "20", "23", "25", "27", "41", "44",
                 "47", "50", "52", "54", "63", "66", "68", "70", "73", "76", "81", "85", "86", "88",
                 "91", "94", "95", "97", "99"]
SERIES_IPC = {"15000": "ipc_total", "17252": "ipc_alimentos"}

COLUMNAS_CONTRATOS = [
    "id", "platform", "contract_id", "process_id", "entity", "entity_nit", "entity_department",
    "entity_city", "entity_sector", "entity_order", "provider", "provider_document",
    "provider_document_type", "provider_department", "provider_city", "provider_is_sme",
    "provider_size", "provider_is_group", "legal_rep_name", "legal_rep_document", "object",
    "unspsc_code", "contract_type", "modality", "modality_justification", "status", "location",
    "value", "additions_value", "value_with_additions", "invoiced_value", "paid_value",
    "sign_date", "start_date", "end_date", "year", "duration_days", "added_days", "url",
]


def _guardar_jsonl(nombre: str, filas: list[dict]) -> Path:
    DIR_RAW.mkdir(parents=True, exist_ok=True)
    ruta = DIR_RAW / f"{nombre}.jsonl"
    with ruta.open("w", encoding="utf-8") as f:
        for fila in filas:
            f.write(json.dumps(fila, ensure_ascii=False) + "\n")
    log.info("→ %s (%s filas)", ruta.relative_to(RAIZ), len(filas))
    return ruta


def _guardar_csv(df: pd.DataFrame, ruta: Path) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(ruta, index=False, encoding="utf-8")
    log.info("→ %s (%s filas)", ruta.relative_to(RAIZ), len(df))


# --------------------------------------------------------------------------- territorial
def territorial(c: Croma) -> None:
    censo, ipm = [], []
    for dpto in DEPARTAMENTOS:
        censo += c.paginar("/co/dane/census-municipalities/v1", {"territory_code": dpto}, por_pagina=500)
        ipm += c.paginar("/co/dane/municipal-ipm/v1", {"territory_code": dpto}, por_pagina=500)
    # Quitar duplicados por código DIVIPOLA
    censo = list({r["territory_code"]: r for r in censo}.values())
    ipm = list({r["territory_code"]: r for r in ipm}.values())
    _guardar_jsonl("dane_censo_municipios", censo)
    _guardar_jsonl("dane_ipm_municipal", ipm)

    df_censo = pd.DataFrame(
        {
            "cod_dane": r["territory_code"],
            "nombre": r["territory_name"],
            "cod_departamento": r["department_code"],
            "departamento": r["department_name"],
            "latitud": r.get("latitude"),
            "longitud": r.get("longitude"),
            "area_km2": r.get("area_km2"),
            "poblacion_2018": (r.get("population") or {}).get("total"),
            "hogares": r.get("households"),
            "viviendas_sin_agua": (r.get("services") or {}).get("no_water"),
            "viviendas_sin_alcantarillado": (r.get("services") or {}).get("no_sewerage"),
            "viviendas_sin_energia": (r.get("services") or {}).get("no_electricity"),
        }
        for r in censo
    )
    privaciones = {}
    for r in ipm:
        fila = {"cod_dane": r["territory_code"], "ipm": r.get("ipm"),
                "ipm_urbano": r.get("ipm_urban"), "ipm_rural": r.get("ipm_rural")}
        for p in r.get("deprivations") or []:
            fila[f"priv_{p['indicator_code']}"] = p.get("total")
        privaciones[r["territory_code"]] = fila
    df = df_censo.merge(pd.DataFrame(privaciones.values()), on="cod_dane", how="left")
    df["fuente"] = "DANE CNPV 2018 (vía Croma)"
    _guardar_csv(df.sort_values("cod_dane"), DIR_REF / "municipios_dane.csv")


# --------------------------------------------------------------------------------- ipc
def ipc(c: Croma) -> None:
    frames = []
    for codigo, nombre in SERIES_IPC.items():
        d = c.post("/co/banrep/series/v1", {"series_code": codigo, "from_date": "2010-01-01"})
        _guardar_jsonl(f"banrep_{nombre}", d.get("observations", []))
        s = pd.DataFrame(d.get("observations", []))
        if s.empty:
            log.warning("Serie %s vacía", codigo)
            continue
        frames.append(s.rename(columns={"date": "fecha", "value": nombre}).set_index("fecha"))
    df = pd.concat(frames, axis=1).reset_index()
    # periodo = primer día del mes (llave para deflactar precios)
    df["periodo"] = pd.to_datetime(df["fecha"]).dt.to_period("M").dt.to_timestamp().dt.date
    df = df[["periodo", *SERIES_IPC.values()]].sort_values("periodo")
    df["fuente"] = "BanRep (vía Croma), base dic/2018=100"
    _guardar_csv(df, DIR_REF / "ipc_banrep.csv")


# ------------------------------------------------------------------------------- secop
def secop(c: Croma) -> None:
    contratos: dict[str, dict] = {}
    anios = range(ANIO_INICIAL, date.today().year + 1)
    try:
        for consulta in CONSULTAS_SECOP:
            for anio in anios:
                for r in c.paginar(
                    "/co/secop/contracts-search/v1",
                    {"query": consulta, "year": anio},
                    por_pagina=100,
                    max_paginas=PAGINAS_POR_ANIO,
                ):
                    r.setdefault("consultas", [])
                    previo = contratos.get(r["id"])
                    if previo:
                        previo["consultas"].append(consulta)
                    else:
                        r["consultas"] = [consulta]
                        contratos[r["id"]] = r
            log.info("Consulta '%s' lista · contratos únicos: %s · %s", consulta, len(contratos), c.resumen())
    except PresupuestoAgotado as e:
        log.warning("%s — se guarda lo descargado", e)

    filas = list(contratos.values())
    _guardar_jsonl("secop_contratos_emergencia", filas)
    df = pd.DataFrame(filas)
    df = df[[col for col in COLUMNAS_CONTRATOS if col in df.columns] + ["consultas"]]
    df["consultas"] = df["consultas"].map(lambda x: "|".join(x))
    log.info("contratos: %s columnas (la limpieza la hace scripts.ingenieria_datos)", df.shape[1])


# --------------------------------------------------------------------------- sanciones
def sanciones(c: Croma) -> None:
    filas: dict[str, dict] = {}
    try:
        for anio in range(2010, date.today().year + 1):
            for r in c.paginar("/co/secop/sanctions-search/v1", {"year": anio}, por_pagina=100):
                filas[r.get("id") or json.dumps(r, sort_keys=True)] = r
    except PresupuestoAgotado as e:
        log.warning("%s — se guarda lo descargado", e)
    datos = list(filas.values())
    _guardar_jsonl("secop_sanciones", datos)
    # la limpieza la hace scripts.ingenieria_datos desde el jsonl crudo


TAREAS = {"territorial": territorial, "ipc": ipc, "secop": secop, "sanciones": sanciones}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("tarea", choices=[*TAREAS, "todo"])
    p.add_argument("--max-creditos", type=int, default=500, help="Tope de créditos para esta ejecución")
    args = p.parse_args()

    c = Croma(max_creditos=args.max_creditos)
    for nombre in TAREAS if args.tarea == "todo" else [args.tarea]:
        log.info("=== %s ===", nombre)
        try:
            TAREAS[nombre](c)
        except PresupuestoAgotado as e:
            log.warning("%s: %s", nombre, e)
            break
    log.info("FIN · %s", c.resumen())


if __name__ == "__main__":
    main()
