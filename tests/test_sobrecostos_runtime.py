import subprocess
import sys

from escudo.modelos.sobrecostos_runtime import evaluar_compra


def test_runtime_no_importa_librerias_pesadas():
    codigo = ("import sys, escudo.modelos.sobrecostos_runtime as m; "
              "m.evaluar_compra('ARROZ BLANCO 500 GR', 'Unidad', 10, 2500, '76001'); "
              "assert not {'pandas', 'numpy', 'sklearn'} & set(sys.modules), sorted(sys.modules)")
    subprocess.run([sys.executable, "-c", codigo], check=True)


def test_precio_normal_y_atipico():
    normal = evaluar_compra("ARROZ BLANCO 500 GR", "Unidad", 100, 2200, "76001")
    caro = evaluar_compra("ARROZ BLANCO 500 GR", "Unidad", 100, 20000, "76001")
    assert normal["evaluable"] and not normal["alerta_iqr"]
    assert caro["alerta_iqr"] and caro["sobrecosto_vs_mediana_pct"] > 100
    assert caro["nivel_referencia"] in {"municipio", "departamento", "nacional"}


def test_no_evaluables():
    assert evaluar_compra("SERVICIO DE CONSULTORIA", "Unidad", 1, 1000)["evaluable"] is False
    sin_peso = evaluar_compra("ARROZ BLANCO", "Unidad", 1, 1000)
    assert sin_peso["evaluable"] is False and "presentación" in sin_peso["motivo"]
