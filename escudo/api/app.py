"""API FastAPI de ESCUDO RECONSTRUCCIÓN.

Se despliega en Vercel como función Python (api/index.py) y en local con:
    uvicorn api.index:app --reload --port 8001
Todas las rutas viven bajo /api/py (Next.js reescribe /api/py/* hacia aquí).
"""

from __future__ import annotations

from fastapi import FastAPI

from escudo import __version__
from escudo.api.comun import PREFIJO
from escudo.api.rutas import auditoria, presupuesto, proveedores, sobrecostos, territorial
from escudo.db import clickhouse, postgres

app = FastAPI(
    title="Escudo Reconstrucción API",
    version=__version__,
    docs_url=f"{PREFIJO}/docs",
    openapi_url=f"{PREFIJO}/openapi.json",
)


@app.get(f"{PREFIJO}/salud", tags=["sistema"])
def salud() -> dict:
    return {
        "estado": "ok",
        "version": __version__,
        "postgres": postgres.disponible(),
        "clickhouse": clickhouse.disponible(),
    }


for modulo in (presupuesto, proveedores, sobrecostos, territorial, auditoria):
    app.include_router(modulo.router, prefix=PREFIJO)
