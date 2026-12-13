"""Carga ClickHouse con las tres capas de la guía (Persona 2):

  raw_*        registros originales (JSON por fila) — trazabilidad; SIN datos de personas naturales
               (representantes, supervisores, ordenadores, contacto, banca: escudo/datos/privacidad.py)
  processed_*  tablas limpias y variables (data/processed/limpio, data/referencia)
  results_*    salidas de los modelos: evaluaciones, scores, alertas y métricas

    python -m scripts.cargar_clickhouse --recrear       # borra y crea las tablas, luego carga
    python -m scripts.cargar_clickhouse                 # recarga (TRUNCATE + INSERT, idempotente)
    python -m scripts.cargar_clickhouse --dry-run       # solo arma los DataFrames y regenera el SQL

El esquema se deriva de los datos y se documenta en sql/clickhouse/001_schema.sql (regenerado).
Requiere CLICKHOUSE_* en .env (ClickHouse Cloud o el local de docker compose --profile analitica).
Plan B de la guía: si ClickHouse no está disponible, las mismas tablas existen en Parquet y las
funciones evaluar_precio / evaluar_proveedor no dependen de la base.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pandas as pd

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.datos.privacidad import es_personal, minimizar_json, minimizar_registro

LIMPIO = DIR_DATOS_PROC / "limpio"
REF = RAIZ / "data" / "referencia"
SQL = RAIZ / "sql" / "clickhouse" / "001_schema.sql"
BD = "escudo"
LEGADO = ["precios_historicos", "referencia_precios", "ipc", "contratos_proveedor", "sanciones_proveedor",
          "proveedores", "municipios_dane", "resultados_modelos"]


# ------------------------------------------------------------------------------ raw
def _raw_jsonl(*rutas: Path, clave: str | None = "id") -> pd.DataFrame:
    filas = []
    for ruta in rutas:
        if not ruta.exists():
            continue
        for linea in ruta.open(encoding="utf-8"):
            r = json.loads(linea)
            ident = str(r.get(clave)) if clave and r.get(clave) is not None else hashlib.sha1(linea.encode()).hexdigest()
            filas.append({"id_registro": ident, "archivo": ruta.name,
                          "registro": json.dumps(minimizar_registro(r), ensure_ascii=False)})
    return pd.DataFrame(filas, columns=["id_registro", "archivo", "registro"])


def _raw_csv(*rutas: Path) -> pd.DataFrame:
    partes = []
    for ruta in rutas:
        if not ruta.exists():
            continue
        d = pd.read_csv(ruta, dtype=str)
        d = d[[c for c in d.columns if not es_personal(c)]]
        registros = d.apply(lambda r: r.dropna().to_json(force_ascii=False), axis=1)
        partes.append(pd.DataFrame({"id_registro": registros.map(lambda s: hashlib.sha1(s.encode()).hexdigest()),
                                    "archivo": ruta.name, "registro": registros}))
    return pd.concat(partes, ignore_index=True) if partes else pd.DataFrame(columns=["id_registro", "archivo", "registro"])


def _raw_rues() -> pd.DataFrame:
    filas = [{"id_registro": f.stem, "archivo": f.name, "registro": minimizar_json(f.read_text(encoding="utf-8"))}
             for f in sorted((DIR_DATOS_RAW / "croma" / "rues").glob("*.json"))]
    return pd.DataFrame(filas, columns=["id_registro", "archivo", "registro"])


C = DIR_DATOS_RAW / "croma"
RAW: dict[str, Callable[[], pd.DataFrame]] = {
    "raw_secop_contratos": lambda: _raw_jsonl(C / "secop_contratos_emergencia.jsonl"),
    "raw_secop_sanciones": lambda: _raw_jsonl(C / "secop_sanciones.jsonl"),
    "raw_secop_cali": lambda: _raw_csv(*(DIR_DATOS_RAW / "cali").glob("*.csv")),
    "raw_tvec_items": lambda: _raw_csv(DIR_DATOS_RAW / "tvec" / "tvec_items.csv"),
    "raw_tvec_ordenes": lambda: _raw_csv(DIR_DATOS_RAW / "tvec" / "tvec_ordenes.csv"),
    "raw_proveedores_registro": lambda: _raw_csv(DIR_DATOS_RAW / "secop" / "proveedores_registrados.csv"),
    "raw_rues": _raw_rues,
    "raw_dane_municipios": lambda: _raw_jsonl(C / "dane_censo_municipios.jsonl", C / "dane_ipm_municipal.jsonl",
                                              clave="territory_code"),
    "raw_ipc": lambda: _raw_jsonl(C / "banrep_ipc_total.jsonl", C / "banrep_ipc_alimentos.jsonl", clave="date"),
}


# ------------------------------------------------------------------------------ processed / results
def _metricas() -> pd.DataFrame:
    """Aplana los resúmenes de los modelos a (modelo, version, ambito, metrica, valor)."""
    filas = []

    def recorrer(modelo, version, ambito, obj):
        if isinstance(obj, dict):
            for k, v in obj.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    filas.append({"modelo": modelo, "version": version, "ambito": ambito, "metrica": k, "valor": float(v)})
                elif isinstance(v, dict):
                    recorrer(modelo, version, f"{ambito}.{k}" if ambito else k, v)

    for archivo in ("modelo1_resumen.json", "modelo2_resumen.json"):
        if not (REF / archivo).exists():
            continue
        d = json.loads((REF / archivo).read_text(encoding="utf-8"))
        recorrer(d["modelo"], d["version"], "", {k: v for k, v in d.items() if k in ("validacion", "equidad", "niveles",
                                                                                  "validacion_temporal", "n_entrenamiento",
                                                                                  "referencias", "n_referencia")})
        for clave in ("inyeccion", "inyeccion_cali", "validacion_sintetica", "sensibilidad", "sensibilidad_atencion"):
            for fila in d.get(clave, []):
                etiqueta = " ".join(f"{k}={v}" for k, v in fila.items() if isinstance(v, str) or k == "factor")
                recorrer(d["modelo"], d["version"], f"{clave}[{etiqueta}]", fila)
    return pd.DataFrame(filas)


def _distribucion_precios() -> pd.DataFrame:
    d = json.loads((REF / "distribuciones_precios.json").read_text(encoding="utf-8"))
    filas = []
    for clave, valores in d["grupos"].items():
        nivel, territorio, producto, grupo, unidad = clave.split("|")
        filas += [{"nivel": nivel, "territorio": territorio, "producto": producto, "grupo_comparacion": grupo,
                   "unidad": unidad, "percentil": float(p), "precio_real": v} for p, v in zip(d["percentiles"], valores)]
    return pd.DataFrame(filas)


def _impacto() -> pd.DataFrame:
    d = json.loads((REF / "impacto.json").read_text(encoding="utf-8"))
    filas = []
    for seccion, valores in d.items():
        if isinstance(valores, dict):
            for k, v in valores.items():
                if isinstance(v, dict):
                    filas += [{"seccion": seccion, "indicador": f"{k}.{kk}", "valor": float(vv)} for kk, vv in v.items()
                              if isinstance(vv, (int, float))]
                elif isinstance(v, (int, float)):
                    filas.append({"seccion": seccion, "indicador": k, "valor": float(v)})
    return pd.DataFrame(filas)


def _municipios() -> pd.DataFrame:
    return pd.read_csv(REF / "municipios_dane.csv", dtype={"cod_dane": str, "cod_departamento": str})


PROCESSED: dict[str, tuple[Callable[[], pd.DataFrame], list[str]]] = {
    "processed_precios": (lambda: pd.read_parquet(LIMPIO / "precios_tvec.parquet"), ["producto_normalizado", "grupo_comparacion"]),
    "processed_referencia_precios": (lambda: pd.read_csv(REF / "referencias_sobrecostos.csv", dtype={"territorio": str}),
                                     ["nivel", "producto", "grupo_comparacion"]),
    "processed_contratos": (lambda: pd.read_parquet(LIMPIO / "contratos_secop.parquet"), ["nit_proveedor", "id_contrato"]),
    "processed_sanciones": (lambda: pd.read_parquet(LIMPIO / "sanciones_secop.parquet"), ["nit_proveedor", "id"]),
    "processed_proveedores": (lambda: pd.read_parquet(LIMPIO / "proveedores.parquet"), ["nit_proveedor"]),
    "processed_municipios": (_municipios, ["cod_dane"]),
    "processed_ipc": (lambda: pd.read_csv(REF / "ipc_banrep.csv"), []),
}
RESULTS: dict[str, tuple[Callable[[], pd.DataFrame], list[str]]] = {
    "results_precios_cali": (lambda: pd.read_parquet(LIMPIO / "sobrecostos_cali.parquet"), ["estado", "producto_normalizado"]),
    "results_proveedores": (lambda: pd.read_parquet(LIMPIO / "resultados_proveedores.parquet"), ["nivel", "nit_proveedor"]),
    "results_metricas": (_metricas, ["modelo", "version", "ambito", "metrica"]),
    "results_indicadores_region": (lambda: pd.read_csv(REF / "indicadores_region.csv", dtype={"cod_departamento": str}),
                                   ["cod_departamento"]),
    "results_distribucion_precios": (_distribucion_precios, ["producto", "grupo_comparacion", "nivel", "territorio"]),
    "results_impacto": (_impacto, ["seccion", "indicador"]),
}


# ------------------------------------------------------------------------------ tipos
def _tipo(s: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(s):
        return "UInt8"
    if pd.api.types.is_integer_dtype(s):
        return "Nullable(Int64)"
    if pd.api.types.is_float_dtype(s):
        return "Nullable(Float64)"
    if pd.api.types.is_datetime64_any_dtype(s):
        t = s.dropna()
        return "Nullable(Date32)" if (t.dt.normalize() == t).all() else "Nullable(DateTime64(3))"
    muestra = s.dropna()
    if len(muestra) and muestra.map(lambda x: isinstance(x, (bool, np.bool_))).all():
        return "Nullable(UInt8)"
    if len(muestra) and muestra.map(lambda x: isinstance(x, dt.date) and not isinstance(x, dt.datetime)).all():
        return "Nullable(Date32)"
    return "String"


def preparar(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, str]]:
    tipos, out = {}, {}
    for c in df.columns:
        s = df[c]
        if s.dtype == object and s.dropna().map(lambda x: isinstance(x, (list, dict, np.ndarray))).any():
            s = s.map(lambda x: json.dumps(x.tolist() if isinstance(x, np.ndarray) else x, ensure_ascii=False, default=str)
                      if x is not None and not (isinstance(x, float) and np.isnan(x)) else None)
        t = _tipo(s)
        tipos[c] = t
        if t == "String":
            out[c] = s.astype(object).where(pd.notna(s), "").astype(str)
        elif t in ("UInt8", "Nullable(UInt8)"):
            out[c] = s.map(lambda x: None if x is None or (isinstance(x, float) and np.isnan(x)) or x is pd.NA else int(bool(x)))
            if t == "UInt8":
                out[c] = out[c].fillna(0).astype(int)
        elif t == "Nullable(Int64)":
            out[c] = s.astype(object).where(pd.notna(s), None)
        elif t == "Nullable(Float64)":
            out[c] = s.astype(float).astype(object).where(pd.notna(s), None)
        elif t == "Nullable(Date32)":
            v = pd.to_datetime(s, errors="coerce").dt.date
            out[c] = v.astype(object).where(pd.notna(v), None)
        else:
            out[c] = pd.to_datetime(s, errors="coerce").astype(object).where(pd.notna(s), None)
    return pd.DataFrame(out), tipos


def ddl(tabla: str, tipos: dict[str, str], orden: list[str], comentario: str) -> str:
    cols = ",\n".join(f"    `{c}` {t}" for c, t in tipos.items())
    llave = [c for c in orden if tipos.get(c) == "String"]
    return (f"-- {comentario}\nCREATE TABLE IF NOT EXISTS {BD}.{tabla}\n(\n{cols},\n    `cargado_en` DateTime DEFAULT now()\n)\n"
            f"ENGINE = MergeTree\nORDER BY ({', '.join(f'`{c}`' for c in llave)})" if llave else
            f"-- {comentario}\nCREATE TABLE IF NOT EXISTS {BD}.{tabla}\n(\n{cols},\n    `cargado_en` DateTime DEFAULT now()\n)\n"
            f"ENGINE = MergeTree\nORDER BY tuple()")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--recrear", action="store_true", help="DROP + CREATE de las tablas gestionadas (y las de nombre antiguo)")
    a = p.parse_args()
    cliente = None
    if not a.dry_run:
        from escudo.db.clickhouse import get_client
        cliente = get_client()
        cliente.command(f"CREATE DATABASE IF NOT EXISTS {BD}")
        if a.recrear:
            for t in [*RAW, *PROCESSED, *RESULTS, *LEGADO]:
                cliente.command(f"DROP TABLE IF EXISTS {BD}.{t}")

    sentencias = [f"-- Generado por python -m scripts.cargar_clickhouse el {dt.date.today()}. No editar a mano.\n"
                  f"CREATE DATABASE IF NOT EXISTS {BD};"]
    capas = [("raw", {k: (f, ["id_registro"]) for k, f in RAW.items()}), ("processed", PROCESSED), ("results", RESULTS)]
    for capa, tablas in capas:
        for tabla, (fn, orden) in tablas.items():
            try:
                df = fn()
            except FileNotFoundError as e:
                print(f"· {tabla}: falta {Path(e.filename).name} (ejecuta el pipeline)")
                continue
            datos, tipos = preparar(df)
            sentencia = ddl(tabla, tipos, orden, f"{capa}: {len(datos):,} filas al generar".replace(",", "."))
            sentencias.append(sentencia + ";")
            if a.dry_run:
                print(f"· {tabla}: {len(datos):,} filas, {len(tipos)} columnas (dry-run)")
                continue
            cliente.command(sentencia)
            cliente.command(f"TRUNCATE TABLE {BD}.{tabla}")
            if len(datos):
                cliente.insert_df(f"{BD}.{tabla}", datos)
            total = cliente.query(f"SELECT count() FROM {BD}.{tabla}").result_rows[0][0]
            print(f"✔ {BD}.{tabla}: {total:,} filas")
    SQL.write_text("\n\n".join(sentencias) + "\n", encoding="utf-8")
    print(f"→ {SQL.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
