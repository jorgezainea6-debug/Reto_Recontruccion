import json

import pytest
from sklearn.ensemble import IsolationForest

from escudo.modelos import registro
from escudo.modelos.registro import FichaModelo, cargar_modelo, guardar_modelo, model_card


def ficha(**kw):
    base = dict(nombre="modelo-prueba", version="v0.1.0", titulo="Prueba", descripcion="d",
                tarea="anomaly-detection", metodologia="m", variables=["a", "b"],
                metricas={"auc": 0.7}, equidad={"ratio": 1.1}, limitaciones=["l1"])
    base.update(kw)
    return FichaModelo(**base)


def test_version_y_nombre_validos():
    with pytest.raises(ValueError):
        ficha(version="1.0")
    with pytest.raises(ValueError):
        ficha(nombre="Modelo Malo")


def test_guardar_y_cargar_local(tmp_path, monkeypatch):
    monkeypatch.setattr(registro, "DIR_MODELOS", tmp_path)
    modelo = IsolationForest(random_state=0).fit([[0, 1], [1, 0], [0, 0], [5, 5]])
    carpeta = guardar_modelo(modelo, ficha())
    assert {p.name for p in carpeta.iterdir()} == {"model.joblib", "metadata.json", "README.md"}
    meta = json.loads((carpeta / "metadata.json").read_text())
    assert meta["version"] == "v0.1.0" and "scikit-learn" in meta["entorno"]

    cargado, f = cargar_modelo("modelo-prueba", "v0.1.0", local=True)
    assert f.metricas == {"auc": 0.7}
    assert (cargado.predict([[0, 1]]) == modelo.predict([[0, 1]])).all()


def test_no_sobrescribe_version(tmp_path, monkeypatch):
    monkeypatch.setattr(registro, "DIR_MODELOS", tmp_path)
    guardar_modelo({"x": 1}, ficha())
    with pytest.raises(FileExistsError):
        guardar_modelo({"x": 2}, ficha())


def test_model_card_contiene_secciones():
    card = model_card(ficha())
    for seccion in ("## Uso previsto", "## Métricas", "## Equidad", "## Limitaciones", "v0.1.0"):
        assert seccion in card
