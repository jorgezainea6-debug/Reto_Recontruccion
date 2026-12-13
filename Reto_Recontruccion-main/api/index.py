"""Punto de entrada de la función Python en Vercel (y de uvicorn en local)."""

import sys
from pathlib import Path

# Permite importar el paquete `escudo/` desde la raíz del repositorio.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from escudo.api.app import app  # noqa: E402

__all__ = ["app"]
