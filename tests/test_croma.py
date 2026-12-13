"""Pruebas del cliente Croma con respuestas simuladas (no gastan créditos)."""

import pytest

from escudo.fuentes.croma import Croma, CromaError, PresupuestoAgotado


class Resp:
    def __init__(self, status, cuerpo, headers=None):
        self.status_code, self._cuerpo, self.headers, self.text = status, cuerpo, headers or {}, str(cuerpo)

    def json(self):
        return self._cuerpo


def cliente(monkeypatch, respuestas_post, respuestas_get=(), **kw):
    c = Croma(api_key="croma_test_x", **kw)
    posts, gets = list(respuestas_post), list(respuestas_get)
    monkeypatch.setattr(c.sesion, "post", lambda *a, **k: posts.pop(0))
    monkeypatch.setattr(c.sesion, "get", lambda *a, **k: gets.pop(0))
    monkeypatch.setattr("escudo.fuentes.croma.time.sleep", lambda s: None)
    return c


def test_post_200_devuelve_data(monkeypatch):
    c = cliente(monkeypatch, [Resp(200, {"data": {"x": 1}}, {"X-RateLimit-Remaining": "99"})])
    assert c.post("/co/x/v1", {}) == {"x": 1}
    assert c.creditos_estimados == 1 and c.creditos_restantes == 99


def test_cache_hit_no_cuenta_creditos(monkeypatch):
    c = cliente(monkeypatch, [Resp(200, {"data": {}}, {"X-Cache": "HIT"})])
    c.post("/co/x/v1", {})
    assert c.creditos_estimados == 0


def test_job_asincrono(monkeypatch):
    job = {"job": {"status": "queued", "status_url": "https://api.croma.run/jobs/1"}}
    c = cliente(
        monkeypatch,
        [Resp(202, job)],
        [Resp(200, {"job": {"status": "running"}}), Resp(200, {"job": {"status": "completed"}, "data": {"ok": True}})],
    )
    assert c.post("/co/x/v1", {}) == {"ok": True}


def test_reintenta_429(monkeypatch):
    c = cliente(monkeypatch, [Resp(429, {}, {"Retry-After": "1"}), Resp(200, {"data": {"ok": 1}})])
    assert c.post("/co/x/v1", {}) == {"ok": 1}


def test_error_4xx(monkeypatch):
    c = cliente(monkeypatch, [Resp(400, {"error": {"code": "invalid_param"}})])
    with pytest.raises(CromaError):
        c.post("/co/x/v1", {})


def test_tope_de_creditos(monkeypatch):
    c = cliente(monkeypatch, [Resp(200, {"data": {}})] * 3, max_creditos=2)
    c.post("/a", {})
    c.post("/a", {})
    with pytest.raises(PresupuestoAgotado):
        c.post("/a", {})


def test_paginar(monkeypatch):
    paginas = [
        Resp(200, {"data": {"results": [1, 2], "total_pages": 2}}),
        Resp(200, {"data": {"results": [3], "total_pages": 2}}),
    ]
    c = cliente(monkeypatch, paginas)
    assert list(c.paginar("/a", {}, por_pagina=2)) == [1, 2, 3]


def test_sin_clave(monkeypatch):
    monkeypatch.delenv("CROMA_API_KEY", raising=False)
    with pytest.raises(CromaError):
        Croma(api_key="")
