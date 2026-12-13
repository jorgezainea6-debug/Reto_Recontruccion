"""Consumidor del outbox. Las pruebas con base de datos se omiten si no existe OUTBOX_TEST_DATABASE_URL
(PostgreSQL local; se crea y borra un esquema temporal con la misma tabla outbox del backend)."""

import json
import os
import threading
import uuid
from datetime import datetime, timezone

import pytest

from escudo.integracion.outbox import COLUMNAS_RAW, ConsumidorOutbox, fila_evento, huella, minimizar

URL = os.getenv("OUTBOX_TEST_DATABASE_URL")
ESQUEMA = "outbox_prueba"
DDL = f"""
CREATE SCHEMA IF NOT EXISTS {ESQUEMA};
CREATE TABLE {ESQUEMA}.outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_evento text NOT NULL, entidad text NOT NULL, entidad_id uuid NOT NULL, payload jsonb NOT NULL,
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PROCESADO','ERROR')),
  intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0), ultimo_error text,
  created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
  CHECK ((estado = 'PROCESADO') = (processed_at IS NOT NULL)));
"""


# ------------------------------------------------------------------ unitarias
def test_minimizar_quita_sensibles_y_huella_usuarios():
    p = minimizar({"usuario_id": "u-1", "referencia_soporte": "S", "justificacion": "texto", "monto": "10.00",
                   "presupuesto": {"correo": "x@y", "saldo": "1"}, "respaldos": [{"nit": "900123456", "monto": "2"}]})
    assert "usuario_id" not in p and p["usuario_huella"] == huella("u-1")
    assert "referencia_soporte" not in p and "justificacion" not in p and "correo" not in p["presupuesto"]
    assert p["respaldos"][0]["nit_huella"] == huella("900123456") and p["monto"] == "10.00"


def test_fila_evento():
    eid = uuid.uuid4()
    f = fila_evento(eid, "ASIGNACION_CREADA", "asignaciones", uuid.uuid4(),
                    {"version": 1, "es_demo": True, "emergencia_id": "e", "correlation_id": "c", "usuario_id": "u"},
                    datetime(2026, 12, 12, 10, 0))
    d = dict(zip(COLUMNAS_RAW, f))
    assert d["event_id"] == eid and d["es_demo"] == 1 and d["version_payload"] == 1
    assert d["creado_en"].tzinfo == timezone.utc and "usuario_id" not in json.loads(d["payload"])


def test_nombres_validados():
    with pytest.raises(ValueError):
        ConsumidorOutbox("postgresql://x", None, esquema_pg="escudo; DROP TABLE x")


# ------------------------------------------------------------------ con PostgreSQL
class ClickHouseFalso:
    def __init__(self, falla=False):
        self.filas, self.falla, self.lock = [], falla, threading.Lock()

    def command(self, *_):
        pass

    def insert(self, tabla, filas, column_names):
        if self.falla:
            raise ConnectionError("ClickHouse no disponible")
        with self.lock:
            self.filas += filas


@pytest.fixture
def pg():
    if not URL:
        pytest.skip("OUTBOX_TEST_DATABASE_URL no configurada")
    import psycopg
    with psycopg.connect(URL, autocommit=True) as c:
        c.execute(f"DROP SCHEMA IF EXISTS {ESQUEMA} CASCADE")
        c.execute(DDL)
    yield URL
    with psycopg.connect(URL, autocommit=True) as c:
        c.execute(f"DROP SCHEMA IF EXISTS {ESQUEMA} CASCADE")


def sembrar(url, n):
    import psycopg
    with psycopg.connect(url, autocommit=True) as c:
        c.execute(f"""INSERT INTO {ESQUEMA}.outbox (tipo_evento, entidad, entidad_id, payload)
                      SELECT 'SOLICITUD_EVALUADA', 'operaciones', gen_random_uuid(),
                             jsonb_build_object('version', 1, 'es_demo', true, 'usuario_id', 'u', 'i', g)
                      FROM generate_series(1, %s) g""", (n,))


def estados(url):
    import psycopg
    with psycopg.connect(url) as c:
        return dict(c.execute(f"SELECT estado || ':' || intentos, count(*) FROM {ESQUEMA}.outbox GROUP BY 1").fetchall())


def test_procesa_y_marca(pg):
    sembrar(pg, 120)
    ch = ClickHouseFalso()
    r = ConsumidorOutbox(pg, ch, ESQUEMA, lote=50).drenar()
    assert r.procesados == 120 and r.errores == 0 and r.lotes == 3
    assert estados(pg) == {"PROCESADO:1": 120} and len(ch.filas) == 120


def test_clickhouse_caido_reintenta_hasta_el_limite(pg):
    sembrar(pg, 10)
    c = ConsumidorOutbox(pg, ClickHouseFalso(falla=True), ESQUEMA, max_intentos=2)
    assert c.drenar().errores == 10 and estados(pg) == {"ERROR:1": 10}
    c.drenar()
    assert estados(pg) == {"ERROR:2": 10} and c.estado_cola() == {"ERROR_AGOTADO": 10}
    assert c.drenar().errores == 0                                  # agotados: ya no se toman
    ok = ConsumidorOutbox(pg, ClickHouseFalso(), ESQUEMA, max_intentos=5)   # se recupera al subir el límite
    assert ok.drenar().procesados == 10 and estados(pg) == {"PROCESADO:3": 10}


def test_dos_consumidores_concurrentes_sin_duplicar(pg):
    sembrar(pg, 1000)
    ch = ClickHouseFalso()
    hilos = [threading.Thread(target=ConsumidorOutbox(pg, ch, ESQUEMA, lote=40).drenar) for _ in range(3)]
    [h.start() for h in hilos]
    [h.join() for h in hilos]
    ids = [f[0] for f in ch.filas]
    assert len(ids) == 1000 and len(set(ids)) == 1000             # cada evento una sola vez
    assert estados(pg) == {"PROCESADO:1": 1000}
