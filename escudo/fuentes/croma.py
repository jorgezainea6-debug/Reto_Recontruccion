"""Cliente de la API de Croma (https://docs.usecroma.com) — fuentes de datos de Colombia.

Uso local / offline (descargas para la parte analítica, Persona 2). No se usa en la
función de Vercel. La clave va en CROMA_API_KEY (.env), nunca en el código.

Costos: endpoints "dataset" (SECOP, DANE, BanRep, TerriData…) = 1 crédito por llamada;
endpoints "live" (RUES, web search, extract…) = 10 créditos. Las respuestas en caché
(`X-Cache: HIT`) y los sondeos de jobs no cuestan.
"""

from __future__ import annotations

import logging
import os
import time
from collections.abc import Iterator
from typing import Any

import requests

BASE_URL = "https://api.croma.run"
ESTADOS_FINALES = {"completed", "failed", "canceled", "expired"}

log = logging.getLogger("croma")


class CromaError(RuntimeError):
    pass


class PresupuestoAgotado(CromaError):
    """Se alcanzó el tope de créditos fijado para esta ejecución."""


class Croma:
    def __init__(self, api_key: str | None = None, max_creditos: int = 500, timeout: int = 90):
        self.api_key = api_key or os.getenv("CROMA_API_KEY", "")
        if not self.api_key:
            raise CromaError("Falta CROMA_API_KEY en el entorno (.env)")
        self.max_creditos = max_creditos
        self.timeout = timeout
        self.llamadas = 0
        self.creditos_estimados = 0
        self.creditos_restantes: int | None = None
        self.sesion = requests.Session()
        self.sesion.headers.update({"Authorization": f"Bearer {self.api_key}"})

    # ------------------------------------------------------------------ núcleo
    def post(self, endpoint: str, cuerpo: dict[str, Any], costo: int = 1, reintentos: int = 4) -> dict:
        """POST a un endpoint de datos. Devuelve el contenido de `data`.

        Maneja 202 (job asíncrono → sondeo), 429 (Retry-After) y 5xx (reintento).
        `costo` es la estimación para el tope local (1 dataset, 10 live).
        """
        if self.creditos_estimados + costo > self.max_creditos:
            raise PresupuestoAgotado(
                f"Tope local de {self.max_creditos} créditos alcanzado ({self.creditos_estimados} usados)"
            )
        url = f"{BASE_URL}{endpoint}"
        for intento in range(reintentos + 1):
            r = self.sesion.post(url, json=cuerpo, timeout=self.timeout)
            self._leer_cabeceras(r)
            if r.status_code == 200:
                self._contabilizar(r, costo)
                return r.json()["data"]
            if r.status_code == 202:
                self._contabilizar(r, costo)
                return self._esperar_job(r.json()["job"]["status_url"])
            if r.status_code == 429 or r.status_code >= 500:
                espera = int(r.headers.get("Retry-After", 2 ** (intento + 1)))
                log.warning("Croma %s en %s; reintento en %ss", r.status_code, endpoint, espera)
                time.sleep(espera)
                continue
            raise CromaError(f"{r.status_code} {endpoint}: {r.text[:300]}")
        raise CromaError(f"Reintentos agotados en {endpoint}")

    def paginar(
        self, endpoint: str, cuerpo: dict[str, Any], por_pagina: int = 100, max_paginas: int | None = None
    ) -> Iterator[dict]:
        """Itera los `results` de un endpoint paginado (page / per_page / total_pages)."""
        pagina = 1
        while True:
            datos = self.post(endpoint, {**cuerpo, "page": pagina, "per_page": por_pagina})
            yield from datos.get("results", [])
            total_paginas = datos.get("total_pages") or 1
            log.info("%s página %s/%s (total %s)", endpoint, pagina, total_paginas, datos.get("total"))
            if pagina >= total_paginas or (max_paginas and pagina >= max_paginas):
                return
            pagina += 1

    # --------------------------------------------------------------- internos
    def _esperar_job(self, status_url: str, max_espera: int = 600) -> dict:
        inicio = time.time()
        while time.time() - inicio < max_espera:
            r = self.sesion.get(status_url, timeout=self.timeout)
            j = r.json()
            estado = j["job"]["status"]
            if estado == "completed":
                return j["data"]
            if estado in ESTADOS_FINALES:
                raise CromaError(f"Job {estado}: {j.get('error')}")
            time.sleep(int(r.headers.get("Retry-After", 3)))
        raise CromaError(f"Job sin terminar tras {max_espera}s: {status_url}")

    def _contabilizar(self, r: requests.Response, costo: int) -> None:
        self.llamadas += 1
        if r.headers.get("X-Cache") != "HIT":
            self.creditos_estimados += costo

    def _leer_cabeceras(self, r: requests.Response) -> None:
        restante = r.headers.get("X-RateLimit-Remaining")
        if restante is not None and restante.isdigit():
            self.creditos_restantes = int(restante)

    def resumen(self) -> str:
        return (
            f"llamadas={self.llamadas} créditos_usados≈{self.creditos_estimados} "
            f"créditos_restantes_cuenta={self.creditos_restantes}"
        )
