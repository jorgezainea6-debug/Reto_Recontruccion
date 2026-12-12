"""Entrena, valida y exporta los dos modelos (Bloques 3 y 4 de la guía).

    python -m scripts.entrenar_modelos --version v0.2.0 [--sobrescribir] [--publicar]
"""

from __future__ import annotations

import argparse
import subprocess
import sys


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--version", required=True)
    p.add_argument("--sobrescribir", action="store_true")
    p.add_argument("--publicar", action="store_true")
    a = p.parse_args()
    extra = [x for x, ok in (("--sobrescribir", a.sobrescribir), ("--publicar", a.publicar)) if ok]
    for script in ("scripts.entrenar_sobrecostos", "scripts.entrenar_proveedores"):
        print(f"\n=== {script} {a.version}", flush=True)
        subprocess.run([sys.executable, "-m", script, "--version", a.version, *extra], check=True)


if __name__ == "__main__":
    main()
