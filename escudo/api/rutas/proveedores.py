"""Módulo 4 — Proveedores (Persona 1 + Persona 2)."""

from fastapi import APIRouter

from escudo.api.comun import pg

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
