"""Consumidor del outbox transaccional (backend de Persona 1) → ClickHouse.

Garantías:
  - Lotes con `FOR UPDATE SKIP LOCKED`: varios consumidores pueden correr a la vez sin tomar el mismo evento.
  - Entrega «al menos una vez»: el evento se marca PROCESADO solo después de insertarlo en ClickHouse,
    en la misma transacción que lo bloqueó. Si algo falla antes del commit, el evento se reintenta.
  - Idempotencia: raw_eventos_outbox es ReplacingMergeTree ORDER BY event_id → una reentrega no duplica.
  - Errores: el evento queda en ERROR con `intentos` y `ultimo_error`; se reintenta hasta `max_intentos`.
  - Minimización: `usuario_id` → huella SHA-256; se descartan campos sensibles (soportes, credenciales,
    justificaciones, datos de contacto) aunque eventos futuros los incluyan.
  - Nunca toca tablas financieras: solo lee y actualiza filas de `outbox`.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

log = logging.getLogger("outbox")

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
    """Fila para raw_eventos_outbox (mismo orden que COLUMNAS_RAW)."""
    p = payload if isinstance(payload, dict) else json.loads(payload)
    creado = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
    return [uuid.UUID(str(event_id)), tipo_evento, entidad, str(entidad_id), str(p.get("emergencia_id") or ""),
            str(p.get("correlation_id") or ""), huella(p.get("usuario_id")), int(bool(p.get("es_demo"))),
            int(p.get("version") or 0), creado.astimezone(timezone.utc),
            json.dumps(minimizar(p), ensure_ascii=False, sort_keys=True, default=str)]


@dataclass
class Resultado:
    procesados: int = 0
    errores: int = 0
    lotes: int = 0
    tipos: dict[str, int] = field(default_factory=dict)


class ConsumidorOutbox:
    def __init__(self, pg_url: str, clickhouse, esquema_pg: str = "escudo", bd_ch: str = "escudo",
                 lote: int = 500, max_intentos: int = 5):
        if not re.fullmatch(r"[a-z_][a-z0-9_]*", esquema_pg) or not re.fullmatch(r"[a-z_][a-z0-9_]*", bd_ch):
            raise ValueError("Nombre de esquema o base inválido")
        self.pg_url, self.ch, self.esquema, self.bd = pg_url, clickhouse, esquema_pg, bd_ch
        self.lote, self.max_intentos = lote, max_intentos

    def asegurar_tablas(self) -> None:
        self.ch.command(f"CREATE DATABASE IF NOT EXISTS {self.bd}")
        self.ch.command(_sin_comentarios(SQL_OUTBOX.read_text(encoding="utf-8")).format(bd=self.bd))

    def procesar_lote(self) -> tuple[int, int, dict[str, int]]:
        """Procesa un lote. Devuelve (procesados, errores, conteo por tipo)."""
        import psycopg

        t = f"{self.esquema}.outbox"
        with psycopg.connect(self.pg_url, autocommit=False) as conn:
            with conn.transaction():
                conn.execute("SET LOCAL lock_timeout = '5s'")
                filas = conn.execute(
                    f"""SELECT event_id, tipo_evento, entidad, entidad_id, payload, created_at
                        FROM {t}
                        WHERE estado IN ('PENDIENTE', 'ERROR') AND intentos < %s
                        ORDER BY created_at
                        LIMIT %s
                        FOR UPDATE SKIP LOCKED""", (self.max_intentos, self.lote)).fetchall()
                if not filas:
                    return 0, 0, {}
                buenas, malas, tipos = [], [], {}
                for f in filas:
                    try:
                        buenas.append((f[0], fila_evento(*f)))
                        tipos[f[1]] = tipos.get(f[1], 0) + 1
                    except Exception as e:                      # evento malformado: no frena el lote
                        malas.append((f[0], f"transformacion: {type(e).__name__}: {e}"[:500]))
                if buenas:
                    try:
                        self.ch.insert(f"{self.bd}.raw_eventos_outbox", [b[1] for b in buenas], column_names=COLUMNAS_RAW)
                    except Exception as e:                      # ClickHouse caído: todo el lote a ERROR
                        malas += [(b[0], f"clickhouse: {type(e).__name__}: {str(e)[:300]}") for b in buenas]
                        buenas = []
                if buenas:
                    conn.execute(f"""UPDATE {t} SET estado = 'PROCESADO', processed_at = now(),
                                     intentos = intentos + 1, ultimo_error = NULL
                                     WHERE event_id = ANY(%s)""", ([b[0] for b in buenas],))
                for event_id, error in malas:
                    conn.execute(f"""UPDATE {t} SET estado = 'ERROR', intentos = intentos + 1, ultimo_error = %s
                                     WHERE event_id = %s""", (error, event_id))
        return len(buenas), len(malas), tipos

    def drenar(self, max_lotes: int = 1000) -> Resultado:
        """Procesa lotes hasta vaciar la cola (o max_lotes)."""
        self.asegurar_tablas()
        r = Resultado()
        for _ in range(max_lotes):
            ok, err, tipos = self.procesar_lote()
            if ok == 0 and err == 0:
                break
            r.lotes += 1
            r.procesados += ok
            r.errores += err
            for k, v in tipos.items():
                r.tipos[k] = r.tipos.get(k, 0) + v
            if ok == 0:          # solo errores: no insistir en este ciclo (se reintenta en el siguiente)
                break
        return r

    def estado_cola(self) -> dict[str, int]:
        import psycopg

        with psycopg.connect(self.pg_url) as conn:
            filas = conn.execute(f"""SELECT estado, (intentos >= %s) AS agotado, count(*)
                                     FROM {self.esquema}.outbox GROUP BY 1, 2""", (self.max_intentos,)).fetchall()
        out: dict[str, int] = {}
        for estado, agotado, n in filas:
            clave = "ERROR_AGOTADO" if estado == "ERROR" and agotado else estado
            out[clave] = out.get(clave, 0) + n
        return out


def _sin_comentarios(sql: str) -> str:
    return "\n".join(l for l in sql.splitlines() if not l.strip().startswith("--")).strip()


def ahora() -> datetime:
    return datetime.now(timezone.utc)
