import pandas as pd
import pytest

from escudo.datos.normalizacion import (
    a_fecha,
    a_monto,
    calcular_dv,
    homologar_modalidad,
    normalizar_nit,
    parsear_unspsc,
    reparar_texto,
    texto_clave,
)
from escudo.datos.productos import clasificar, factor_presentacion
from escudo.datos.territorio import Homologador


# ---------------------------------------------------------------- NIT
def test_dv_conocido():
    assert calcular_dv("811016391") == 7          # Corporación Ayuda Humanitaria (RUES)
    assert calcular_dv("900373913") == 4


@pytest.mark.parametrize("entrada,esperado", [
    ("811.016.391-7", ("811016391", "7")),
    ("8110163917", ("811016391", "7")),
    ("811016391", ("811016391", None)),
    ("1001093457", ("1001093457", None)),         # cédula de 10 dígitos: no se recorta
    ("No definido", (None, None)),
    ("000000", (None, None)),
    ("123", (None, None)),
])
def test_normalizar_nit(entrada, esperado):
    assert normalizar_nit(entrada) == esperado


# ---------------------------------------------------------------- texto, fechas, montos
def test_reparar_mojibake():
    assert reparar_texto("DÃ­a") == "Día"
    assert reparar_texto("ALCALDÃ\ufffdA DE SANTIAGO DE CALI") == "ALCALDÍA DE SANTIAGO DE CALI"
    assert texto_clave("  Bogotá,  D.C. ") == "BOGOTA, D.C."


def test_fechas_fuera_de_rango_son_nulas():
    f = a_fecha(pd.Series(["2023-12-18T00:00:00.000", "1900-01-01", "No definido", "2999-01-01"]))
    assert f.iloc[0] == pd.Timestamp("2023-12-18") and f.iloc[1:].isna().all()


def test_montos():
    m = a_monto(pd.Series(["1.234.567,89", "$ 1,234,567.89", "5027900", "No definido", "-5"]))
    assert m.iloc[0] == pytest.approx(1234567.89) and m.iloc[1] == pytest.approx(1234567.89)
    assert m.iloc[2] == 5027900 and pd.isna(m.iloc[3])


def test_unspsc_y_modalidad():
    assert parsear_unspsc("V1.80111623")["unspsc_familia"] == "8011"
    assert homologar_modalidad("Contratación Directa (Ley 1150 de 2007)") == "CONTRATACION_DIRECTA"
    assert homologar_modalidad("Contratación Mínima Cuantía") == "MINIMA_CUANTIA"


# ---------------------------------------------------------------- territorio
@pytest.fixture(scope="module")
def h():
    return Homologador()


def test_homologar_municipios(h):
    assert h.municipio("Dagua", "Valle del Cauca") == "76233"
    assert h.municipio("Bogotá D.C.", "Distrito Capital de Bogotá") == "11001"
    assert h.municipio("cartagena", "Bolívar") == "13001"
    assert h.municipio("Tumaco", "Nariño") == "52835"
    assert h.desde_ubicacion("Colombia,  Valle del Cauca ,  Dagua") == "76233"
    assert h.municipio("No definido") is None


# ---------------------------------------------------------------- productos
@pytest.mark.parametrize("desc,codigo", [
    ("AGUA POTABLE BOTELLA 600 ML", "AGUA_POTABLE"),
    ("AGUACATE HASS", None),
    ("ACEITE VEGETAL DE GIRASOL 3000 ML", "ACEITE_COCINA"),
    ("ACEITE PARA MOTOR SAE 40", None),
    ("gsf01- XX001906 CARPA TIPO KIOSCO 6 X 6 MTS", "CARPA"),
    ("COLCHONETA PARA GIMNASIA", None),
    ("RESPIRADOR N95 3M", "TAPABOCAS_N95"),
    ("GUANTES DE NITRILO TALLA M CAJA X 100", "GUANTES"),
])
def test_clasificar(desc, codigo):
    assert clasificar(desc) == codigo


def test_presentaciones():
    assert factor_presentacion("AGUA POTABLE BOTELLA 600 ML PACA X 24 UND", "Unidad", "L")[0] == pytest.approx(14.4)
    assert factor_presentacion("ARROZ BLANCO 500 GR", "Unidad", "KG")[0] == pytest.approx(0.5)
    assert factor_presentacion("ARROZ BLANCO LIBRA", "Unidad", "KG")[0] is None
    assert factor_presentacion("PANELA 2 LB", "Unidad", "KG")[0] == pytest.approx(1.0)
    assert factor_presentacion("GUANTES NITRILO", "Caja x 100", "UND")[0] == 100
    assert factor_presentacion("CARPA 6 X 6 MTS", "Unidad", "UND")[0] == 1    # 6 X 6 no es paquete
    assert factor_presentacion("SERVICIO", "Mes", "UND")[0] is None


def test_acuerdo_marco_y_exclusiones():
    from escudo.datos.productos import variante_catalogo
    d = "ays05--Z17 - Agua potable 4 (Compra)  - 479"
    assert clasificar(d) == "AGUA_POTABLE"
    assert factor_presentacion(d, "Unidad", "L") == (479.0, "acuerdo_marco_xN")
    assert variante_catalogo(d) == "AYS:AGUA POTABLE 4"
    assert variante_catalogo("cov01-EPP-30 - TAPABOCAS DESECHABLES") == "COV:EPP-30"
    assert clasificar("rpa04-S8 PO D 137 : Arroz con Leche.") is None
    assert clasificar("mcf01 - . Adaptador macho 1 1/4 pvc agua potable alta presion") is None
    assert factor_presentacion("GSF01-GUANTE NITRILO AZUL CAL.8 T.L CJX50 PAR", "Unidad", "UND")[0] == 50
    assert factor_presentacion("INACTIVE GUANTE NITRILO PROTEXION CJX100U TM", "Unidad", "UND")[0] == 100
