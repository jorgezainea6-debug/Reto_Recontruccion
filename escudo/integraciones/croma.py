"""Cliente mínimo para la API de Croma, sin exponer la clave al navegador."""

from __future__ import annotations

import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from escudo.config import CROMA_API_KEY


API_BASE = "https://api.croma.run"


class CromaAPIError(Exception):
    def __init__(self, message: str, *, status_code: int = 503, request_id: str | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.request_id = request_id


def consultar_rues_por_nit(nit: str) -> tuple[dict[str, Any], dict[str, str | None]]:
    """Consulta una inscripción en RUES. Una consulta live consume 10 créditos."""
    if not CROMA_API_KEY:
        raise CromaAPIError("Falta configurar CROMA_API_KEY en el archivo .env.")

    cuerpo = json.dumps({"document_number": nit}).encode("utf-8")
    solicitud = Request(
        f"{API_BASE}/co/rues/entity-by-nit/v1",
        data=cuerpo,
        headers={
            "Authorization": f"Bearer {CROMA_API_KEY}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )

    try:
        with urlopen(solicitud, timeout=30) as respuesta:
            respuesta_body = json.loads(respuesta.read().decode("utf-8"))
            headers = {
                "request_id": respuesta.headers.get("X-Request-Id"),
                "creditos_restantes": respuesta.headers.get("X-RateLimit-Remaining"),
            }
    except HTTPError as exc:
        request_id = exc.headers.get("X-Request-Id") if exc.headers else None
        try:
            error_body = json.loads(exc.read().decode("utf-8"))
            error = error_body.get("error", {})
            codigo = error.get("code", "error_api")
            mensaje = error.get("message", "Croma rechazó la consulta.")
        except (json.JSONDecodeError, UnicodeDecodeError):
            codigo, mensaje = "error_api", "Croma rechazó la consulta."

        if exc.code == 401:
            mensaje = "Croma no aceptó la clave. Rota y revisa CROMA_API_KEY en .env."
            estado = 503
        elif exc.code == 402:
            mensaje = "La organización agotó los créditos de Croma para este periodo."
            estado = 402
        elif exc.code == 403:
            mensaje = "La organización no tiene acceso a la fuente RUES en Croma."
            estado = 503
        elif exc.code == 429:
            mensaje = "Croma alcanzó su límite horario; intenta más tarde."
            estado = 429
        elif exc.code >= 500:
            mensaje = "La fuente RUES no está disponible ahora; intenta más tarde."
            estado = 502
        else:
            mensaje = f"Croma ({codigo}): {mensaje}"
            estado = 502
        raise CromaAPIError(mensaje, status_code=estado, request_id=request_id) from exc
    except (URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise CromaAPIError("No se pudo completar la consulta con Croma.") from exc

    data = respuesta_body.get("data") if isinstance(respuesta_body, dict) else None
    if not isinstance(data, dict):
        raise CromaAPIError("Croma devolvió una respuesta con formato inesperado.", status_code=502)
    return data, headers
