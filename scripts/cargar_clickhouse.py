"""Carga en ClickHouse las tablas limpias de la ingeniería de datos (Persona 2).

Requiere CLICKHOUSE_* en .env (Cloud o el ClickHouse local de docker compose).

    python -m scripts.init_clickhouse                   # crea las tablas
    python -m scripts.cargar_clickhouse                 # reemplaza el contenido de cada tabla
    python -m scripts.cargar_clickhouse --dry-run       # solo transforma y muestra conteos

Cada DataFrame se adapta a los tipos reales de la tabla (DESCRIBE): String vacío en lugar
de nulo, booleanos → UInt8, fechas → date. La carga es idempotente (TRUNCATE + INSERT).
"""

from __future__ import annotations

import argparse
import re

import numpy as np
import pandas as pd

from escudo.config import DIR_DATOS_PROC, RAIZ

LIMPIO = DIR_DATOS_PROC / "limpio"
REF = RAIZ / "data" / "referencia"


def _municipios() -> pd.DataFrame:
    m = pd.read_csv(REF / "municipios_dane.csv", dtype={"cod_dane": str, "cod_departamento": str})
    return pd.DataFrame({
        "cod_dane": m["cod_dane"].str.zfill(5), "nombre": m["nombre"],
        "cod_departamento": m["cod_departamento"].str.zfill(2), "departamento": m["departamento"],
        "latitud": m["latitud"], "longitud": m["longitud"], "poblacion_2018": m["poblacion_2018"],
        "ipm": m["ipm"], "ipm_urbano": m["ipm_urbano"], "ipm_rural": m["ipm_rural"],
        "detalle": m.apply(lambda r: r.dropna().to_json(force_ascii=False), axis=1),
    })


def _ipc() -> pd.DataFrame:
    return pd.read_csv(REF / "ipc_banrep.csv")[["periodo", "ipc_total", "ipc_alimentos"]]


ORIGENES = {
    "precios_historicos": lambda: pd.read_parquet(LIMPIO / "precios_tvec.parquet"),
    "referencia_precios": lambda: pd.read_parquet(LIMPIO / "referencia_precios.parquet"),
    "contratos_proveedor": lambda: pd.read_parquet(LIMPIO / "contratos_secop.parquet"),
    "sanciones_proveedor": lambda: pd.read_parquet(LIMPIO / "sanciones_secop.parquet"),
    "proveedores": lambda: pd.read_parquet(LIMPIO / "proveedores.parquet"),
    "municipios_dane": _municipios,
    "ipc": _ipc,
}


def adaptar(df: pd.DataFrame, columnas: list[tuple[str, str]]) -> pd.DataFrame:
    """Ajusta el DataFrame a las columnas y tipos de la tabla destino."""
    out = {}
    for nombre, tipo in columnas:
        if nombre == "cargado_en" or nombre not in df.columns and "DEFAULT" in tipo:
            continue
        s = df[nombre] if nombre in df.columns else pd.Series([None] * len(df))
        nullable = tipo.startswith("Nullable(")
        base = re.sub(r"^(Nullable|LowCardinality)\((.*)\)$", r"\2", tipo)
        base = re.sub(r"^(Nullable|LowCardinality)\((.*)\)$", r"\2", base)
        if base == "Date":
            v = pd.to_datetime(s, errors="coerce").dt.date
            out[nombre] = v.where(pd.notna(v), None) if nullable else v
        elif base.startswith(("UInt", "Int")):
            v = s.map(lambda x: None if x is None or (isinstance(x, float) and np.isnan(x)) or x is pd.NA else int(bool(x)) if isinstance(x, (bool, np.bool_)) else int(x))
            out[nombre] = v if nullable else v.fillna(0).astype(int)
        elif base.startswith("Float"):
            v = pd.to_numeric(s, errors="coerce")
            out[nombre] = v.astype(object).where(v.notna(), None) if nullable else v.fillna(0.0)
        else:  # String / FixedString
            out[nombre] = s.astype(object).where(pd.notna(s), "").astype(str)
    return pd.DataFrame(out)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()
    cliente = None
    if not a.dry_run:
        from escudo.db.clickhouse import get_client
        cliente = get_client()
    for tabla, fn in ORIGENES.items():
        try:
            df = fn()
        except FileNotFoundError as e:
            print(f"· {tabla}: falta {e.filename} (ejecuta scripts.ingenieria_datos)")
            continue
        if a.dry_run:
            print(f"· {tabla}: {len(df):,} filas (dry-run)")
            continue
        cols = [(r[0], r[1]) for r in cliente.query(f"DESCRIBE TABLE escudo.{tabla}").result_rows]
        datos = adaptar(df, cols)
        cliente.command(f"TRUNCATE TABLE escudo.{tabla}")
        cliente.insert_df(f"escudo.{tabla}", datos)
        total = cliente.query(f"SELECT count() FROM escudo.{tabla}").result_rows[0][0]
        print(f"✔ escudo.{tabla}: {total:,} filas")


if __name__ == "__main__":
    main()
