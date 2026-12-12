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


def test_evaluar_sobrecosto():
    r = cliente.post("/api/py/sobrecostos/evaluar", json={"producto": "ARROZ BLANCO 500 GR", "cantidad": 100,
                                                         "precio_unitario": 20000, "cod_dane": "76001"})
    assert r.status_code == 200 and r.json()["alerta_iqr"] is True


def test_simular_con_producto_aplica_politica_c():
    holgado = {**BASE, "saldo_global": 1e9, "saldo_rubro": 1e8, "saldo_actor": 1e8, "cupo_disponible_proveedor": 1e8}
    caro = cliente.post("/api/py/asignaciones/simular",
                        json={**holgado, "producto": "ARROZ BLANCO 500 GR", "precio_unitario": 20000}).json()
    assert caro["decision"] == "REVISION" and any("IQR" in a for a in caro["alertas"])
    normal = cliente.post("/api/py/asignaciones/simular",
                          json={**holgado, "producto": "ARROZ BLANCO 500 GR", "precio_unitario": 2200}).json()
    assert normal["decision"] == "ELEGIBLE" and normal["sobrecosto"]["evaluable"]


def test_laboratorio_sobrecostos():
    r = cliente.get("/api/py/laboratorio/sobrecostos")
    assert r.status_code == 200 and r.json()["version"] and r.json()["inyeccion"]
