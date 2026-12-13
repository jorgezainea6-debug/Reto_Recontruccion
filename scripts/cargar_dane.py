"""Carga la base municipal DANE (data/referencia/municipios_dane.csv) en PostgreSQL.municipios.

Fuente: DANE CNPV 2018 + IPM municipal, descargados vía Croma
(`python -m scripts.descargar_croma territorial`).

- indice_vulnerabilidad = IPM municipal / 100 (0..1).
- Filas nuevas: es_sintetico = FALSE, personas_afectadas = 0.
- Filas existentes: se actualizan los datos oficiales y se CONSERVA es_sintetico y
  personas_afectadas (las afectaciones de la demo siguen siendo sintéticas).

Uso:  python -m scripts.cargar_dane
"""

from __future__ import annotations

import pandas as pd
from sqlalchemy import text

from escudo.config import RAIZ
from escudo.db.postgres import transaccion

ARCHIVO = RAIZ / "data" / "referencia" / "municipios_dane.csv"
CONECTORES = {"De", "Del", "La", "Las", "Los", "El", "Y", "E"}


def nombre_propio(s: str) -> str:
    palabras = str(s).title().split()
    return " ".join(p.lower() if i and p in CONECTORES else p for i, p in enumerate(palabras))


def main() -> None:
    df = pd.read_csv(ARCHIVO, dtype={"cod_dane": str, "cod_departamento": str})
    df = df.astype(object).where(df.notna(), None)
    filas = [
        {
            "cod_dane": r["cod_dane"].zfill(5),
            "nombre": nombre_propio(r["nombre"]),
            "departamento": r["departamento"],
            "cod_departamento": r["cod_departamento"].zfill(2),
            "poblacion": int(r["poblacion_2018"]) if r["poblacion_2018"] is not None else None,
            "indice_vulnerabilidad": round(float(r["ipm"]) / 100, 4) if r["ipm"] is not None else None,
            "latitud": r["latitud"],
            "longitud": r["longitud"],
            "fuente": r["fuente"],
        }
        for _, r in df.iterrows()
    ]
    with transaccion() as conn:
        conn.execute(
            text(
                """
                INSERT INTO municipios (cod_dane, nombre, departamento, cod_departamento, poblacion,
                                        indice_vulnerabilidad, latitud, longitud, fuente, es_sintetico)
                VALUES (:cod_dane, :nombre, :departamento, :cod_departamento, :poblacion,
                        :indice_vulnerabilidad, :latitud, :longitud, :fuente, FALSE)
                ON CONFLICT (cod_dane) DO UPDATE SET
                    nombre = EXCLUDED.nombre,
                    departamento = EXCLUDED.departamento,
                    cod_departamento = EXCLUDED.cod_departamento,
                    poblacion = EXCLUDED.poblacion,
                    indice_vulnerabilidad = EXCLUDED.indice_vulnerabilidad,
                    latitud = EXCLUDED.latitud,
                    longitud = EXCLUDED.longitud,
                    fuente = EXCLUDED.fuente
                """
            ),
            filas,
        )
        total = conn.execute(text("SELECT COUNT(*) FROM municipios")).scalar()
    print(f"Municipios cargados/actualizados: {len(filas)} · total en BD: {total}")


if __name__ == "__main__":
    main()
