"""Modelo 1 — Sobrecostos: evaluación de precios y datos para el Laboratorio."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from escudo.modelos.sobrecostos_runtime import evaluar_compra, resumen

router = APIRouter(tags=["sobrecostos"])


class PrecioOfertado(BaseModel):
    producto: str = Field(min_length=3, description="Descripción del producto, p. ej. 'ARROZ BLANCO 500 GR'")
    unidad_medida: str = "Unidad"
    cantidad: float = Field(gt=0)
    precio_unitario: float = Field(gt=0)
    cod_dane: str | None = Field(default="76001", pattern=r"^\d{5}$")
    fecha: date | None = None


@router.post("/sobrecostos/evaluar")
def evaluar(p: PrecioOfertado) -> dict:
    return evaluar_compra(p.producto, p.unidad_medida, p.cantidad, p.precio_unitario, p.cod_dane, p.fecha)


@router.get("/laboratorio/sobrecostos")
def laboratorio_sobrecostos() -> dict:
    datos = resumen()
    if not datos:
        raise HTTPException(404, "Modelo 1 sin resumen: ejecutar scripts.entrenar_sobrecostos")
    return datos
