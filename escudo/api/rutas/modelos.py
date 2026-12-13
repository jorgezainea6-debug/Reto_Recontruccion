"""Modelos 1 y 2: funciones del contrato de integración y datos para el Laboratorio."""

from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

import base64
import binascii

from escudo.documentos.facturas import FacturaInvalida, extraer_factura
from escudo.modelos.evaluacion import RAIZ, evaluar_precio, evaluar_proveedor, proveedor_ejemplo
from escudo.modelos.sobrecostos_runtime import resumen

router = APIRouter(tags=["modelos"])


class PrecioOfertado(BaseModel):
    producto: str = Field(min_length=3, description="Descripción con presentación, p. ej. 'ARROZ BLANCO 500 GR'")
    codigo_producto: str | None = Field(default=None, description="escudo.productos.codigo (homologado en config/)")
    codigo_catalogo: str | None = None
    contenido_unidad_base: float | None = Field(default=None, gt=0)
    cantidad: float = Field(gt=0)
    region: str | None = Field(default="76001", pattern=r"^(\d{2}|\d{5}|D\d{4})$",
                               description="Código DANE (2 o 5 dígitos) o municipio demo D0001")
    precio_unitario: float = Field(gt=0)
    unidad_medida: str = "Unidad"
    fecha: date | None = None
    incluir_distribucion: bool = False


@router.post("/evaluar/precio")
def api_evaluar_precio(p: PrecioOfertado) -> dict:
    try:
        return evaluar_precio(p.producto, p.cantidad, p.region, p.precio_unitario, p.unidad_medida, p.fecha,
                              p.incluir_distribucion, p.codigo_producto, p.codigo_catalogo, p.contenido_unidad_base)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.get("/evaluar/proveedor-ejemplo/{nivel}")
def api_proveedor_ejemplo(nivel: str) -> dict:
    """Caso anonimizado para la demo y el video."""
    try:
        return proveedor_ejemplo(nivel.upper())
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


@router.get("/impacto")
def impacto() -> dict:
    ruta = RAIZ / "data" / "referencia" / "impacto.json"
    if not ruta.exists():
        raise HTTPException(404, "Sin resumen de impacto: ejecutar scripts.agregados_persona3")
    return json.loads(ruta.read_text(encoding="utf-8"))


@router.get("/laboratorio/proveedores")
def laboratorio_proveedores() -> dict:
    ruta = RAIZ / "data" / "referencia" / "modelo2_resumen.json"
    if not ruta.exists():
        raise HTTPException(404, "Modelo 2 sin resumen: ejecutar scripts.entrenar_proveedores")
    return json.loads(ruta.read_text(encoding="utf-8"))


class SoporteFactura(BaseModel):
    """Mismo objeto `soporte` del backend (POST /api/facturas), más contexto opcional para comparar."""
    nombre_archivo: str = Field(min_length=1, max_length=250)
    tipo_mime: str = Field(pattern=r"^(application/pdf|application/xml|image/png|image/jpeg)$")
    contenido_base64: str = Field(max_length=2_900_000)
    region: str | None = Field(default=None, pattern=r"^(\d{2}|\d{5}|D\d{4})$")
    esperado: dict | None = Field(default=None, description="nit_proveedor, cantidad, precio_unitario, monto_autorizado, producto, codigo_producto")


@router.post("/facturas/extraer")
def api_extraer_factura(s: SoporteFactura) -> dict:
    """Extrae CUFE, NIT, número, fecha, líneas, impuestos y total con confianza por campo. No guarda el archivo."""
    try:
        contenido = base64.b64decode(s.contenido_base64, validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(422, "contenido_base64 inválido") from e
    try:
        return extraer_factura(s.nombre_archivo, s.tipo_mime, contenido, s.region, s.esperado)
    except FacturaInvalida as e:
        raise HTTPException(422, str(e)) from e
