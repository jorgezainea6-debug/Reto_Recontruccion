"""Módulo 4 — Proveedores (Persona 1 + Persona 2)."""

import re
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from escudo.api.comun import pg
from escudo.integraciones.croma import CromaAPIError, consultar_rues_por_nit

router = APIRouter(tags=["proveedores"])


@router.get("/proveedores")
def proveedores() -> list[dict]:
    return pg(
        """
        SELECT p.id, p.nit, p.razon_social, p.tamano, p.verificacion_estado, p.verificacion_fuente,
               p.score_anomalia, c.cupo_maximo, c.cupo_usado, c.cupo_disponible
        FROM proveedores p JOIN v_cupo_proveedor c ON c.proveedor_id = p.id
        ORDER BY p.razon_social
        """
    )


@router.post("/proveedores/{nit}/rues")
def consultar_proveedor_rues(nit: str) -> dict:
    """Consulta bajo demanda la matrícula RUES de un proveedor por su NIT.

    La consulta no cambia el estado persistido del proveedor: el resultado RUES
    es evidencia para revisión humana, no una decisión automática de elegibilidad.
    """
    nit_limpio = re.sub(r"\D", "", nit)
    if not 4 <= len(nit_limpio) <= 15:
        raise HTTPException(status_code=422, detail="El NIT debe tener entre 4 y 15 dígitos.")

    try:
        respuesta, metadatos = consultar_rues_por_nit(nit_limpio)
    except CromaAPIError as exc:
        detalle = {"mensaje": str(exc)}
        if exc.request_id:
            detalle["request_id"] = exc.request_id
        raise HTTPException(status_code=exc.status_code, detail=detalle) from exc

    entidad = respuesta.get("entity")
    if not isinstance(entidad, dict):
        entidad = None

    return {
        "fuente": "RUES via Croma",
        "consultado_en": datetime.now(timezone.utc).isoformat(),
        "encontrado": bool(respuesta.get("found")) and entidad is not None,
        "nit": nit_limpio,
        "entidad": (
            {
                "razon_social": entidad.get("name"),
                "estado_matricula": entidad.get("registration_status"),
                "categoria": entidad.get("registration_category"),
                "tipo_sociedad": entidad.get("legal_organization"),
                "camara": entidad.get("chamber_name"),
                "numero_matricula": entidad.get("registration_number"),
                "ultima_renovacion_anio": entidad.get("last_renewed_year"),
                "actividad_principal": entidad.get("primary_activity"),
            }
            if entidad
            else None
        ),
        "request_id": metadatos.get("request_id"),
        "creditos_restantes": metadatos.get("creditos_restantes"),
    }
