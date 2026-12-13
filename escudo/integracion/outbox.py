"""Eventos del outbox del backend (Persona 1) → tabla analítica minimizada en ClickHouse.

Quién consume la cola: el backend. `npm run sync:events` (src/server/sync/outbox.ts) toma los eventos de
`escudo.outbox` con lease_token/lease_hasta, los marca y los escribe en ClickHouse `raw_eventos_outbox`
(capa raw: el evento tal cual, payload completo; tabla configurable con CLICKHOUSE_TABLA_EVENTOS). Un segundo
consumidor sobre la misma cola competiría con el suyo, por eso este módulo NO lee ni marca `escudo.outbox`:
lee `raw_eventos_outbox` y produce `processed_eventos_outbox`, minimizada.

Garantías:
  - Idempotencia: se copian solo los event_id que aún no están en processed_eventos_outbox, y esa tabla también es
    ReplacingMergeTree por event_id; repetir una pasada no duplica.
  - Minimización (Ley 1581): `usuario_id` → huella SHA-256; se descartan campos sensibles (soportes, credenciales,
    justificaciones, contacto) aunque eventos futuros los incluyan. Los tableros y los indicadores leen solo
    processed_eventos_outbox; `raw_eventos_outbox` queda como tabla técnica de acceso restringido.
  - Un evento malformado no detiene la pasada: se cuenta como error y se reintenta en la siguiente.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

log = logging.getLogger("outbox")

TABLA_MINIMIZADA = "processed_eventos_outbox"
SQL_OUTBOX = Path(__file__).resolve().parent.parent.parent / "sql" / "clickhouse" / "002_outbox.sql"
COLUMNAS_RAW = ["event_id", "tipo_evento", "entidad", "entidad_id", "emergencia_id", "correlation_id",
                "usuario_huella", "es_demo", "version_payload", "creado_en", "payload"]
_SENSIBLE = re.compile(r"soporte|credencial|password|contrasena|secret|token|correo|email|telefono|celular|"
                       r"direccion|justificacion|documento_identidad|cedula|beneficiario", re.I)


def huella(valor: str | None) -> str:
    return hashlib.sha256(f"escudo-outbox:{valor}".encode()).hexdigest() if valor else ""


def minimizar(payload: dict[str, Any]) -> dict[str, Any]:
    """Quita campos sensibles (en cualquier nivel) y reemplaza identificadores de personas por huellas."""
    def limpiar(v):
        if isinstance(v, dict):
            out = {}
            for k, x in v.items():
                if _SENSIBLE.search(k):
                    continue
                if k in ("usuario_id", "usuario_aprobador_id", "usuario_receptor_id"):
                    out[k.replace("_id", "_huella")] = huella(x)
                elif k == "nit" and isinstance(x, str):
                    out["nit_huella"] = huella(x)
                else:
                    out[k] = limpiar(x)
            return out
        if isinstance(v, list):
            return [limpiar(x) for x in v]
        return v
    return limpiar(payload)


def fila_evento(event_id, tipo_evento, entidad, entidad_id, payload, created_at) -> list:
    """Fila para processed_eventos_outbox (mismo orden que COLUMNAS_RAW)."""
    p = payload if isinstance(payload, dict) else json.loads(payload)
    creado = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
    return [uuid.UUID(str(event_id)), tipo_evento, entidad, str(entidad_id), str(p.get("emergencia_id") or ""),
            str(p.get("correlation_id") or ""), p.get("usuario_huella") or huella(p.get("usuario_id")), int(bool(p.get("es_demo"))),
            int(p.get("version") or 0), creado.astimezone(timezone.utc),
            json.dumps(minimizar(p), ensure_ascii=False, sort_keys=True, default=str)]


@dataclass
class Resultado:
    copiados: int = 0
    errores: int = 0
    lotes: int = 0
    tipos: dict[str, int] = field(default_factory=dict)


class LectorEventosOutbox:
    """Copia minimizada de `{bd}.raw_eventos_outbox` (sink del backend) a `{bd}.processed_eventos_outbox`."""

    def __init__(self, clickhouse, bd_ch: str = "escudo", lote: int = 1000, tabla_origen: str | None = None):
        tabla_origen = tabla_origen or os.getenv("CLICKHOUSE_TABLA_EVENTOS") or "raw_eventos_outbox"
        if not re.fullmatch(r"[a-z_][a-z0-9_]*", bd_ch) or not re.fullmatch(r"[a-z_][a-z0-9_]*", tabla_origen):
            raise ValueError("Nombre de base o tabla inválido")
        self.ch, self.bd, self.lote, self.origen = clickhouse, bd_ch, lote, f"{bd_ch}.{tabla_origen}"
        self.destino = f"{bd_ch}.{TABLA_MINIMIZADA}"

    def asegurar_tablas(self) -> None:
        self.ch.command(f"CREATE DATABASE IF NOT EXISTS {self.bd}")
        self.ch.command(_sin_comentarios(SQL_OUTBOX.read_text(encoding="utf-8")).format(bd=self.bd))

    def origen_existe(self) -> bool:
        bd, tabla = self.origen.split(".")
        return bool(self.ch.command(f"EXISTS TABLE {bd}.{tabla}"))

    def pendientes(self, limite: int) -> list[tuple]:
        return self.ch.query(
            f"""SELECT event_id, tipo_evento, entidad, entidad_id, payload, creado_en
                FROM {self.origen} FINAL
                WHERE event_id NOT IN (SELECT event_id FROM {self.destino})
                ORDER BY creado_en, event_id
                LIMIT {int(limite)}""").result_rows

    def copiar(self, max_lotes: int = 1000) -> Resultado:
        self.asegurar_tablas()
        r = Resultado()
        if not self.origen_existe():
            log.warning("%s no existe todavía: el backend aún no ha corrido `npm run sync:events`", self.origen)
            return r
        vistos: set = set()
        for _ in range(max_lotes):
            filas = [f for f in self.pendientes(self.lote) if f[0] not in vistos]
            if not filas:
                break
            buenas = []
            for f in filas:
                vistos.add(f[0])
                try:
                    buenas.append(fila_evento(*f))
                    r.tipos[f[1]] = r.tipos.get(f[1], 0) + 1
                except Exception as e:                       # evento malformado: no frena la pasada
                    r.errores += 1
                    log.warning("evento %s no transformable: %s: %s", f[0], type(e).__name__, e)
            if buenas:
                self.ch.insert(self.destino, buenas, column_names=COLUMNAS_RAW)
            r.lotes += 1
            r.copiados += len(buenas)
            if len(filas) < self.lote:
                break
        return r

    def estado(self) -> dict[str, int]:
        self.asegurar_tablas()
        copiados = int(self.ch.command(f"SELECT count() FROM {self.destino} FINAL"))
        if not self.origen_existe():
            return {"eventos_backend": 0, "eventos_minimizados": copiados, "pendientes": 0}
        origen = int(self.ch.command(f"SELECT count() FROM {self.origen} FINAL"))
        pendientes = int(self.ch.command(f"SELECT count() FROM {self.origen} FINAL WHERE event_id NOT IN "
                                         f"(SELECT event_id FROM {self.destino})"))
        return {"eventos_backend": origen, "eventos_minimizados": copiados, "pendientes": pendientes}


def _sin_comentarios(sql: str) -> str:
    return "\n".join(l for l in sql.splitlines() if not l.strip().startswith("--")).strip()


def ahora() -> datetime:
    return datetime.now(timezone.utc)
