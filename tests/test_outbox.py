"""Lector de eventos del backend (raw_eventos_outbox → processed_eventos_outbox minimizado).

Las pruebas con ClickHouse usan el servidor local (docker compose --profile analitica) y una base temporal;
se omiten si no responde. Variables: CLICKHOUSE_TEST_HOST/PORT/USER/PASSWORD (por defecto localhost:8123,
default, escudo_local). Nunca usa las credenciales reales (CLICKHOUSE_*)."""

import json
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from escudo.config import RAIZ
from escudo.integracion.outbox import COLUMNAS_RAW, LectorEventosOutbox, fila_evento, huella, minimizar

BD = "outbox_prueba"
ORIGEN = "raw_eventos_outbox"
# El DDL REAL del backend (el mismo que usa src/server/sync/sinks.ts): si cambia, estas pruebas lo detectan.
_DDL = (RAIZ / "database" / "clickhouse" / "raw_eventos_outbox.sql").read_text(encoding="utf-8")
DDL_BACKEND = "\n".join(l for l in _DDL.splitlines() if not l.startswith("--")).replace("{tabla}", f"{BD}.{ORIGEN}")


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


def test_fila_evento_respeta_huella_con_sal_del_backend():
    # P2-08: el sink del backend ya envía usuario_huella (HMAC con sal); el lector la conserva tal cual.
    h = "a" * 64
    f = fila_evento(uuid.uuid4(), "ASIGNACION_CREADA", "asignaciones", uuid.uuid4(),
                    {"version": 1, "emergencia_id": "e", "usuario_huella": h}, datetime(2026, 12, 12, 10, 0))
    d = dict(zip(COLUMNAS_RAW, f))
    assert d["usuario_huella"] == h and json.loads(d["payload"])["usuario_huella"] == h


def test_origen_configurable_como_el_backend(monkeypatch):
    monkeypatch.setenv("CLICKHOUSE_TABLA_EVENTOS", "eventos_demo")
    assert LectorEventosOutbox(None, "escudo").origen == "escudo.eventos_demo"
    monkeypatch.delenv("CLICKHOUSE_TABLA_EVENTOS")
    lector = LectorEventosOutbox(None, "escudo")
    assert (lector.origen, lector.destino) == ("escudo.raw_eventos_outbox", "escudo.processed_eventos_outbox")


def test_nombres_validados():
    with pytest.raises(ValueError):
        LectorEventosOutbox(None, bd_ch="escudo; DROP TABLE x")
    with pytest.raises(ValueError):
        LectorEventosOutbox(None, tabla_origen="x UNION SELECT 1")


# ------------------------------------------------------------------ con ClickHouse local
@pytest.fixture
def ch():
    clickhouse_connect = pytest.importorskip("clickhouse_connect")
    try:
        c = clickhouse_connect.get_client(
            host=os.getenv("CLICKHOUSE_TEST_HOST", "localhost"), port=int(os.getenv("CLICKHOUSE_TEST_PORT", "8123")),
            username=os.getenv("CLICKHOUSE_TEST_USER", "default"),
            password=os.getenv("CLICKHOUSE_TEST_PASSWORD", "escudo_local"))  # nunca credenciales reales
        c.command("SELECT 1")
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"ClickHouse local no disponible: {e}")
    c.command(f"DROP DATABASE IF EXISTS {BD}")
    c.command(f"CREATE DATABASE {BD}")
    c.command(DDL_BACKEND)
    yield c
    c.command(f"DROP DATABASE IF EXISTS {BD}")


def evento(i: int, payload: dict | str | None = None) -> list:
    t0 = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    p = payload if payload is not None else {"version": 1, "es_demo": True, "emergencia_id": str(uuid.UUID(int=1)),
                                             "usuario_id": f"usuario-{i}", "justificacion": "texto libre",
                                             "monto_total": "1000.00"}
    return [uuid.UUID(int=1000 + i), "SOLICITUD_EVALUADA", "solicitudes", uuid.UUID(int=2000 + i), uuid.UUID(int=1),
            p if isinstance(p, str) else json.dumps(p), t0 + timedelta(seconds=i)]


def insertar(ch, filas):
    ch.insert(f"{BD}.{ORIGEN}", filas,
              column_names=["event_id", "tipo_evento", "entidad", "entidad_id", "emergencia_id", "payload", "creado_en"])


def test_sin_tabla_del_backend_no_falla(ch):
    ch.command(f"DROP TABLE {BD}.{ORIGEN}")
    lector = LectorEventosOutbox(ch, BD)
    assert lector.copiar().copiados == 0
    assert lector.estado() == {"eventos_backend": 0, "eventos_minimizados": 0, "pendientes": 0}


def test_copia_minimizada_e_idempotente(ch):
    insertar(ch, [evento(i) for i in range(25)])
    insertar(ch, [evento(3), evento(4)])                       # el backend reentrega (al menos una vez)
    lector = LectorEventosOutbox(ch, BD, lote=10)
    r = lector.copiar()
    assert (r.copiados, r.errores, r.tipos) == (25, 0, {"SOLICITUD_EVALUADA": 25}) and r.lotes == 3
    assert lector.copiar().copiados == 0                       # segunda pasada: nada nuevo
    assert lector.estado() == {"eventos_backend": 25, "eventos_minimizados": 25, "pendientes": 0}
    filas = ch.query(f"SELECT usuario_huella, payload FROM {BD}.processed_eventos_outbox FINAL").result_rows
    assert len(filas) == 25
    for usuario_huella, payload in filas:
        p = json.loads(payload)
        assert "usuario_id" not in p and "justificacion" not in p and len(usuario_huella) == 64
    insertar(ch, [evento(30)])                                 # llega un evento nuevo
    assert lector.copiar().copiados == 1


def test_evento_malformado_no_detiene_la_pasada(ch):
    insertar(ch, [evento(0), evento(1, payload="{no es json"), evento(2)])
    r = LectorEventosOutbox(ch, BD).copiar()
    assert (r.copiados, r.errores) == (2, 1)
