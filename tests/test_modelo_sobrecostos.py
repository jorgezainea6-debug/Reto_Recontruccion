import numpy as np
import pandas as pd

from escudo.datos.alcance import ANIOS, periodo_de
from escudo.modelos.modelo_sobrecostos import ModeloSobrecostos


def datos(n_cali=10, n_valle=10, n_nal=40, precio=1000.0, semilla=0):
    rng = np.random.default_rng(semilla)
    filas = []
    for cod, n in (("76001", n_cali), ("76111", n_valle), ("05001", n_nal)):
        for _ in range(n):
            p = precio * rng.uniform(0.9, 1.1)
            filas.append({"producto_normalizado": "ARROZ", "grupo_comparacion": "MERCADO_ABIERTO",
                          "unidad_comparacion": "KG", "rubro": "ALIM", "regla_presentacion": "peso",
                          "cod_dane": cod, "cod_departamento": cod[:2], "fecha": pd.Timestamp("2024-05-01"),
                          "cantidad": 10.0, "factor_conversion": 1.0, "precio_unitario": p, "precio_base": p,
                          "precio_base_real": p, "valido_para_referencia": True, "posible_error_unidad": False,
                          "nit_proveedor": "900000001"})
    return pd.DataFrame(filas)


def test_referencia_jerarquica():
    m = ModeloSobrecostos.entrenar(datos(), "v0.0.1", con_gb=False)
    assert m.referencia("ARROZ", "MERCADO_ABIERTO", "KG", "76001", "76")[0] == "municipio"
    m2 = ModeloSobrecostos.entrenar(datos(n_cali=3), "v0.0.1", con_gb=False)      # Cali < min_obs
    assert m2.referencia("ARROZ", "MERCADO_ABIERTO", "KG", "76001", "76")[0] == "departamento"
    m3 = ModeloSobrecostos.entrenar(datos(n_cali=3, n_valle=0), "v0.0.1", con_gb=False)
    assert m3.referencia("ARROZ", "MERCADO_ABIERTO", "KG", "76001", "76")[0] == "nacional"
    assert m3.referencia("FRIJOL", "MERCADO_ABIERTO", "KG", "76001", "76") == (None, None)


def test_alerta_y_exceso():
    m = ModeloSobrecostos.entrenar(datos(), "v0.0.1", con_gb=False)
    prueba = datos(n_cali=2, n_valle=0, n_nal=0)
    prueba.loc[1, ["precio_base_real", "precio_base", "precio_unitario"]] = 5000.0
    ev = m.evaluar(prueba)
    assert list(ev["alerta_iqr"]) == [False, True]
    assert ev.loc[1, "exceso_estimado_cop"] > 0 and ev.loc[0, "exceso_estimado_cop"] == 0
    assert not ev["alerta_gb"].any()                      # sin GB entrenado


def test_gb_requiere_datos_suficientes():
    assert ModeloSobrecostos.entrenar(datos(), "v0.0.1", con_gb=True).gb == {}


def test_alcance():
    assert ANIOS == [2010, 2011, 2020, 2021, 2022, 2026]
    assert periodo_de(2021) == "2020-2022" and periodo_de(2015) is None
