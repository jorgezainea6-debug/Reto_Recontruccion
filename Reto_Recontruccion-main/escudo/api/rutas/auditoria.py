"""Módulo 9 — Auditoría y gobernanza."""

from fastapi import APIRouter, Query

from escudo.api.comun import pg

router = APIRouter(tags=["auditoria"])


@router.get("/auditoria")
def auditoria(limite: int = Query(200, ge=1, le=1000)) -> list[dict]:
    return pg("SELECT * FROM auditoria ORDER BY fecha DESC LIMIT :limite", {"limite": limite})
