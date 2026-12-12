"""Carga en ClickHouse Cloud los datos descargados vía Croma (Persona 2).

Requiere CLICKHOUSE_* en .env y haber creado las tablas:
    python -m scripts.init_clickhouse
    python -m scripts.cargar_clickhouse            # carga todo lo disponible
    python -m scripts.cargar_clickhouse --dry-run  # solo transforma y muestra conteos
"""

from __future__ import annotations

import argparse
import json

import pandas as pd

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ

REF = RAIZ / "data" / "referencia"


def _fecha(serie: pd.Series) -> pd.Series:
    return pd.to_datetime(serie, errors="coerce", utc=True).dt.tz_localize(None).dt.date


def _texto(serie: pd.Series) -> pd.Series:
    return serie.fillna("").astype(str)


def _num(serie: pd.Series) -> pd.Series:
    return pd.to_numeric(serie, errors="coerce").fillna(0.0).astype(float)


def _entero(serie: pd.Series) -> pd.Series:
    return pd.to_numeric(serie, errors="coerce").astype("Int32")


def contratos() -> pd.DataFrame | None:
    ruta = DIR_DATOS_PROC / "secop_contratos_emergencia.csv"
    if not ruta.exists():
        return None
    c = pd.read_csv(ruta, dtype=str)
    pyme = c["provider_is_sme"].str.lower().map({"true": 1, "false": 0})
    return pd.DataFrame({
        "fuente": c["platform"].str.upper().fillna(""),
        "id_contrato": _texto(c["id"]),
        "id_proceso": _texto(c["process_id"]),
        "nit_proveedor": _texto(c["provider_document"]),
        "proveedor": _texto(c["provider"]),
        "tipo_doc_proveedor": _texto(c["provider_document_type"]),
        "proveedor_es_pyme": pyme.astype("UInt8"),
        "proveedor_tamano": _texto(c["provider_size"]),
        "doc_representante": _texto(c["legal_rep_document"]),
        "entidad": _texto(c["entity"]),
        "entidad_nit": _texto(c["entity_nit"]),
        "entidad_orden": _texto(c["entity_order"]),
        "sector": _texto(c["entity_sector"]),
        "departamento": _texto(c["entity_department"]),
        "municipio": _texto(c["entity_city"]),
        "objeto": _texto(c["object"]),
        "codigo_unspsc": _texto(c["unspsc_code"]),
        "tipo_contrato": _texto(c["contract_type"]),
        "modalidad": _texto(c["modality"]),
        "justificacion_modalidad": _texto(c["modality_justification"]),
        "estado": _texto(c["status"]),
        "fecha_firma": _fecha(c["sign_date"]),
        "fecha_inicio": _fecha(c["start_date"]),
        "fecha_fin": _fecha(c["end_date"]),
        "duracion_dias": _entero(c["duration_days"]),
        "dias_adicionados": _entero(c["added_days"]),
        "valor": _num(c["value"]),
        "valor_adiciones": _num(c["additions_value"]),
        "valor_total": _num(c["value_with_additions"]),
        "valor_pagado": _num(c["paid_value"]),
        "consultas": c["consultas"].fillna("").str.split("|"),
        "url": _texto(c["url"]),
    })


def sanciones() -> pd.DataFrame | None:
    ruta = DIR_DATOS_RAW / "croma" / "secop_sanciones.jsonl"
    if not ruta.exists():
        return None
    s = pd.DataFrame(json.loads(l) for l in ruta.open(encoding="utf-8"))
    return pd.DataFrame({
        "id": _texto(s["id"]),
        "nit_proveedor": _texto(s["provider_document"]),
        "proveedor": _texto(s["provider"]),
        "entidad": _texto(s["entity"]),
        "entidad_nit": _texto(s["entity_nit"]),
        "municipio": _texto(s["municipality"]),
        "resolucion": _texto(s["resolution_number"]),
        "numero_contrato": _texto(s["contract_number"]),
        "valor": _num(s["value"]),
        "fecha_publicacion": _fecha(s["published_date"]),
        "fecha_firmeza": _fecha(s["final_date"]),
        "anio": pd.to_numeric(s["year"], errors="coerce").astype("UInt16"),
        "url": _texto(s["url"]),
    })


def ipc() -> pd.DataFrame | None:
    ruta = REF / "ipc_banrep.csv"
    if not ruta.exists():
        return None
    d = pd.read_csv(ruta)
    return pd.DataFrame({
        "periodo": _fecha(d["periodo"]),
        "ipc_total": d["ipc_total"].astype(float),
        "ipc_alimentos": d["ipc_alimentos"].astype(float),
    })


def municipios() -> pd.DataFrame | None:
    ruta = REF / "municipios_dane.csv"
    if not ruta.exists():
        return None
    m = pd.read_csv(ruta, dtype={"cod_dane": str, "cod_departamento": str})
    detalle = m.apply(lambda r: r.dropna().to_json(force_ascii=False), axis=1)
    return pd.DataFrame({
        "cod_dane": m["cod_dane"].str.zfill(5),
        "nombre": m["nombre"],
        "cod_departamento": m["cod_departamento"].str.zfill(2),
        "departamento": m["departamento"],
        "latitud": m["latitud"],
        "longitud": m["longitud"],
        "poblacion_2018": pd.to_numeric(m["poblacion_2018"], errors="coerce").astype("UInt32"),
        "ipm": m["ipm"],
        "ipm_urbano": m["ipm_urbano"],
        "ipm_rural": m["ipm_rural"],
        "detalle": detalle,
    })


TABLAS = {
    "contratos_proveedor": contratos,
    "sanciones_proveedor": sanciones,
    "ipc": ipc,
    "municipios_dane": municipios,
}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true", help="No inserta; solo muestra conteos")
    args = p.parse_args()
    if not args.dry_run:
        from escudo.db.clickhouse import insertar_df
    for tabla, fn in TABLAS.items():
        df = fn()
        if df is None:
            print(f"· {tabla}: sin archivo de origen (ejecuta scripts.descargar_croma)")
            continue
        if args.dry_run:
            print(f"· {tabla}: {len(df)} filas, {len(df.columns)} columnas (dry-run)")
        else:
            insertar_df(tabla, df)
            print(f"✔ {tabla}: {len(df)} filas insertadas")


if __name__ == "__main__":
    main()
