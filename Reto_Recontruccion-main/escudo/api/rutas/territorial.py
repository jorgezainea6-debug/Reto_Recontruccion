"""Módulo 8 — Impacto territorial y equidad (Persona 3)."""

from fastapi import APIRouter

from escudo.api.comun import pg

router = APIRouter(tags=["territorial"])


@router.get("/municipios")
def municipios() -> list[dict]:
    return pg(
        """
        SELECT m.cod_dane, m.nombre, m.departamento, m.poblacion, m.personas_afectadas,
               m.indice_vulnerabilidad, m.indice_prioridad, m.latitud, m.longitud,
               m.fuente, m.es_sintetico,
               COALESCE(SUM(a.valor_total) FILTER (WHERE a.estado IN ('APROBADA','RETENIDA','PAGADA')), 0)
                 AS asignado
        FROM municipios m LEFT JOIN asignaciones a ON a.cod_municipio = m.cod_dane
        GROUP BY m.cod_dane
        ORDER BY m.personas_afectadas DESC NULLS LAST
        """
    )
