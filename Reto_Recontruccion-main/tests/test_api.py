from fastapi.testclient import TestClient

from escudo.api.app import app

cliente = TestClient(app)

BASE = {
    "cantidad": 100,
    "precio_unitario": 1000,
    "saldo_global": 1_000_000,
    "saldo_rubro": 500_000,
    "saldo_actor": 500_000,
    "cupo_disponible_proveedor": 500_000,
    "verificacion_proveedor_oficial": True,
}


def test_salud():
    r = cliente.get("/api/py/salud")
    assert r.status_code == 200
    assert r.json()["estado"] == "ok"


def test_simular_elegible():
    r = cliente.post("/api/py/asignaciones/simular", json=BASE)
    assert r.status_code == 200
    assert r.json()["decision"] == "ELEGIBLE"


def test_simular_bloqueada_por_rubro():
    r = cliente.post("/api/py/asignaciones/simular", json={**BASE, "saldo_rubro": 10})
    assert r.json()["decision"] == "BLOQUEADA"
    assert any("rubro" in b for b in r.json()["bloqueos"])


def test_simular_valida_entrada():
    r = cliente.post("/api/py/asignaciones/simular", json={**BASE, "cantidad": -1})
    assert r.status_code == 422
