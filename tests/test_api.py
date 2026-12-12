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


def test_api_evaluar_precio_y_proveedor():
    r = cliente.post("/api/py/evaluar/precio", json={"producto": "ARROZ BLANCO 500 GR", "cantidad": 100,
                                                    "precio_unitario": 20000, "region": "76001"})
    assert r.status_code == 200 and r.json()["estado"] == "CRITICO"
    assert cliente.post("/api/py/evaluar/precio", json={"producto": "AR", "cantidad": 1, "precio_unitario": 1}).status_code == 422
    p = cliente.get("/api/py/evaluar/proveedor/900999999")
    assert p.status_code == 200 and p.json()["nivel"] == "HISTORIAL_INSUFICIENTE"
    assert cliente.get("/api/py/evaluar/proveedor/12").status_code == 422


def test_simular_con_modelos_nunca_bloquean():
    holgado = {**BASE, "saldo_global": 1e9, "saldo_rubro": 1e8, "saldo_actor": 1e8, "cupo_disponible_proveedor": 1e8}
    caro = cliente.post("/api/py/asignaciones/simular",
                        json={**holgado, "producto": "ARROZ BLANCO 500 GR", "precio_unitario": 20000}).json()
    assert caro["decision"] == "REVISION" and any("Modelo 1" in a for a in caro["alertas"])
    normal = cliente.post("/api/py/asignaciones/simular",
                          json={**holgado, "producto": "ARROZ BLANCO 500 GR", "precio_unitario": 2200}).json()
    assert normal["decision"] == "ELEGIBLE" and normal["precio"]["estado"] == "NORMAL"
    sin_historial = cliente.post("/api/py/asignaciones/simular", json={**holgado, "nit_proveedor": "900999999"}).json()
    assert sin_historial["decision"] == "ELEGIBLE" and sin_historial["avisos"]       # aviso, no revisión


def test_laboratorio():
    assert cliente.get("/api/py/laboratorio/sobrecostos").json()["version"]
    assert cliente.get("/api/py/laboratorio/proveedores").json()["version"]


def test_api_demo():
    assert cliente.get("/api/py/impacto").json()["escala"]["contratos_analizados"] > 0
    e = cliente.get("/api/py/evaluar/proveedor-ejemplo/alto").json()
    assert e["nivel"] == "ALTO" and e["nit"].startswith("anonimizado-")
    r = cliente.post("/api/py/evaluar/precio", json={"producto": "COLCHONETA SENCILLA", "cantidad": 450,
                                                    "precio_unitario": 520000, "incluir_distribucion": True}).json()
    assert r["distribucion_referencia"]["valores"]
