"""Descarga todas las fuentes a data/raw/ (Bloque 1 de la guía).

    python -m scripts.descargar_todo [--max-creditos 1500] [--con-rues 40]

Croma (requiere CROMA_API_KEY): DANE territorial, IPC, SECOP emergencia, sanciones (≈ 300 créditos).
datos.gov.co (gratis): TVEC ítems y órdenes, contratos de Cali, registro de proveedores SECOP II.
RUES real es opcional (10 créditos por NIT) y se ejecuta después de entrenar: --con-rues N.
"""

from __future__ import annotations

import argparse
import subprocess
import sys


def correr(*args: str) -> None:
    print(f"\n=== python -m {' '.join(args)}", flush=True)
    subprocess.run([sys.executable, "-m", *args], check=True)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--max-creditos", default="1500")
    p.add_argument("--con-rues", type=int, default=0, help="Consultar RUES real para N proveedores (10 créditos c/u)")
    a = p.parse_args()
    correr("scripts.descargar_croma", "todo", "--max-creditos", a.max_creditos)
    correr("scripts.descargar_datos_abiertos", "tvec")
    correr("scripts.descargar_cali")
    correr("scripts.descargar_datos_abiertos", "proveedores")
    if a.con_rues:
        correr("scripts.enriquecer_rues", "--n", str(a.con_rues))


if __name__ == "__main__":
    main()
