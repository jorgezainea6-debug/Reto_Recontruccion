"""Módulos 1, 2, 3 y 5 — Centro de control, actores, rubros y asignaciones (Persona 1)."""

from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from escudo.api.comun import pg
from escudo.presupuesto.motor import ContextoAsignacion, EstadoRubro, evaluar_asignacion

router = APIRouter(tags=["presupuesto"])

ESTADOS_VIGENTES = "('APROBADA','RETENIDA','PAGADA')"


@router.get("/resumen")
def resumen() -> dict:
    kpis = pg(
        f"""
        SELECT
          (SELECT presupuesto_total FROM v_presupuesto_total) AS presupuesto_total,
          (SELECT COALESCE(SUM(valor_total),0) FROM asignaciones WHERE estado IN {ESTADOS_VIGENTES}) AS asignado,
          (SELECT COALESCE(SUM(valor),0) FROM pagos WHERE estado = 'PAGADO') AS pagado,
          (SELECT COUNT(*) FROM actores WHERE activo) AS actores,
          (SELECT COUNT(*) FROM proveedores WHERE activo) AS proveedores,
          (SELECT COUNT(*) FROM asignaciones WHERE estado = 'RETENIDA') AS retenidas,
          (SELECT COUNT(*) FROM asignaciones WHERE decision IN ('REVISION','BLOQUEADA')
                                             AND estado IN ('PROPUESTA','RETENIDA')) AS alertas
        """
    )[0]
    kpis["disponible"] = kpis["presupuesto_total"] - kpis["asignado"]
    return {
        "kpis": kpis,
        "rubros": pg("SELECT nombre, tope, asignado, saldo, estado FROM v_rubros_estado ORDER BY id"),
        "decisiones": pg("SELECT decision, COUNT(*) AS n FROM asignaciones GROUP BY decision"),
    }


@router.get("/rubros")
def rubros() -> list[dict]:
    return pg("SELECT * FROM v_rubros_estado ORDER BY id")


@router.get("/actores")
def actores() -> list[dict]:
    return pg("SELECT * FROM v_saldo_actor ORDER BY actor_id")


class SimulacionAsignacion(BaseModel):
    cantidad: Decimal = Field(gt=0)
    precio_unitario: Decimal = Field(gt=0)
    saldo_global: Decimal
    saldo_rubro: Decimal
    estado_rubro: EstadoRubro = EstadoRubro.ABIERTO
    saldo_actor: Decimal
    cupo_disponible_proveedor: Decimal
    documentos_validos: bool = True
    verificacion_proveedor_oficial: bool = False
    alerta_sobrecosto: bool = False
    score_anomalia_proveedor: float | None = Field(default=None, ge=0, le=1)


@router.post("/asignaciones/simular")
def simular_asignacion(s: SimulacionAsignacion) -> dict:
    """Evalúa una asignación con saldos dados (no persiste nada)."""
    valor = s.cantidad * s.precio_unitario
    r = evaluar_asignacion(
        ContextoAsignacion(
            valor_total=valor,
            saldo_global=s.saldo_global,
            saldo_rubro=s.saldo_rubro,
            estado_rubro=s.estado_rubro,
            saldo_actor=s.saldo_actor,
            cupo_disponible_proveedor=s.cupo_disponible_proveedor,
            documentos_validos=s.documentos_validos,
            verificacion_proveedor_oficial=s.verificacion_proveedor_oficial,
            alerta_sobrecosto=s.alerta_sobrecosto,
            score_anomalia_proveedor=s.score_anomalia_proveedor,
        )
    )
    return {"valor_total": float(valor), "decision": r.decision.value, "bloqueos": r.bloqueos, "alertas": r.alertas}
