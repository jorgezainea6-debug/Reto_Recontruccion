"""Modelos 1 y 2: funciones del contrato de integración y datos para el Laboratorio."""

from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from escudo.modelos.evaluacion import RAIZ, evaluar_precio, evaluar_proveedor
from escudo.modelos.sobrecostos_runtime import resumen

router = APIRouter(tags=["modelos"])


class PrecioOfertado(BaseModel):
    producto: str = Field(min_length=3, description="Descripción con presentación, p. ej. 'ARROZ BLANCO 500 GR'")
    cantidad: float = Field(gt=0)
    region: str | None = Field(default="76001", pattern=r"^(\d{2}|\d{5})$", description="Código DANE (2 o 5 dígitos)")
    precio_unitario: float = Field(gt=0)
    unidad_medida: str = "Unidad"
    fecha: date | None = None


@router.post("/evaluar/precio")
def api_evaluar_precio(p: PrecioOfertado) -> dict:
    try:
        return evaluar_precio(p.producto, p.cantidad, p.region, p.precio_unitario, p.unidad_medida, p.fecha)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.get("/evaluar/proveedor/{nit}")
def api_evaluar_proveedor(nit: str, fecha_corte: date | None = Query(default=None)) -> dict:
    try:
        return evaluar_proveedor(nit, fecha_corte)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.get("/laboratorio/sobrecostos")
def laboratorio_sobrecostos() -> dict:
    datos = resumen()
    if not datos:
        raise HTTPException(404, "Modelo 1 sin resumen: ejecutar scripts.entrenar_sobrecostos")
    return datos


@router.get("/laboratorio/proveedores")
def laboratorio_proveedores() -> dict:
    ruta = RAIZ / "data" / "referencia" / "modelo2_resumen.json"
    if not ruta.exists():
        raise HTTPException(404, "Modelo 2 sin resumen: ejecutar scripts.entrenar_proveedores")
    return json.loads(ruta.read_text(encoding="utf-8"))
