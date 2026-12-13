"""Pruebas del contrato de integración (guía Persona 2): normal, sobrecosto, evidencia insuficiente,
NIT desconocido, entradas inválidas, contrato completo y compatibilidad con Vercel."""

import subprocess
import sys

import pandas as pd
import pytest

from escudo.config import DIR_DATOS_PROC
from escudo.modelos.evaluacion import ESTADOS_PRECIO, NIVELES_PROVEEDOR, evaluar_precio, evaluar_proveedor

CLAVES_PRECIO = {"estado", "precio_ofertado", "precio_referencia", "intervalo_esperado", "diferencia_pct",
                 "diferencia_economica", "n_observaciones", "explicacion", "limitaciones", "version_modelo"}
CLAVES_PROVEEDOR = {"nit", "n_contratos", "valor_total", "antiguedad_dias", "anomaly_score", "percentil", "nivel",
                    "variables_atipicas", "explicacion", "advertencias", "version_modelo"}


def precio_mediana(producto, cantidad, region="76001"):
    """Precio facturado que equivale a la mediana de referencia (para escenarios controlados)."""
    r = evaluar_precio(producto, cantidad, region, 1000)
    return r["precio_referencia"] / (r["precio_ofertado"] / 1000)


# ------------------------------------------------------------------ evaluar_precio
def test_precio_normal_contrato_completo():
    r = evaluar_precio("ARROZ BLANCO 500 GR", 100, "76001", precio_mediana("ARROZ BLANCO 500 GR", 100))
    assert CLAVES_PRECIO <= set(r) and r["estado"] == "NORMAL" and r["efecto_motor"] == "NINGUNO"
    assert r["n_observaciones"] >= 30 and len(r["intervalo_esperado"]) == 2 and r["explicacion"]


def test_sobrecosto_mas_50_sale_marcado():
    p = precio_mediana("COLCHONETA SENCILLA", 450)
    assert evaluar_precio("COLCHONETA SENCILLA", 450, "76001", p * 1.5)["estado"] == "ATENCION"
    r = evaluar_precio("COLCHONETA SENCILLA", 450, "76001", p * 2.0)
    assert r["estado"] in {"RIESGO_ALTO", "CRITICO"} and r["efecto_motor"] == "REVISION"
    assert r["diferencia_pct"] == pytest.approx(100, abs=1) and r["diferencia_economica"] > 0


def test_critico():
    p = precio_mediana("ARROZ BLANCO 500 GR", 100)
    assert evaluar_precio("ARROZ BLANCO 500 GR", 100, "76001", p * 4)["estado"] == "CRITICO"


def test_evidencia_insuficiente_va_a_revision_sin_bloquear():
    for r in (evaluar_precio("KIT ALIMENTARIO FAMILIAR", 200, "76001", 180000),   # < 30 comparables
              evaluar_precio("SERVICIO DE TRANSPORTE", 1, None, 1e6),              # fuera de catálogo
              evaluar_precio("ARROZ BLANCO", 10, "76001", 3000)):                   # sin presentación
        assert r["estado"] == "EVIDENCIA_INSUFICIENTE" and r["efecto_motor"] == "REVISION"
        assert "no bloquea" in r["explicacion"]


@pytest.mark.parametrize("args", [("", 1, None, 100), ("ARROZ 500 GR", 0, None, 100), ("ARROZ 500 GR", 1, None, -5),
                                  ("ARROZ 500 GR", 1, "Cali", 100), ("ARROZ 500 GR", "x", None, 100)])
def test_precio_entradas_invalidas(args):
    with pytest.raises(ValueError):
        evaluar_precio(*args)


def test_estados_validos_y_nunca_bloqueado():
    r = evaluar_precio("ARROZ BLANCO 500 GR", 100, "76001", 999999)
    assert r["estado"] in ESTADOS_PRECIO and r["efecto_motor"] in {"NINGUNO", "AVISO", "REVISION"}


# ------------------------------------------------------------------ evaluar_proveedor
@pytest.fixture(scope="module")
def resultados():
    # Prueba de DATOS (no unitaria): necesita la salida offline de scripts.entrenar_modelos, generada desde SECOP
    # vía Croma. Contiene NIT y nombres reales, por eso no se versiona (data/processed/ está en .gitignore).
    ruta = DIR_DATOS_PROC / "limpio" / "resultados_proveedores.parquet"
    if not ruta.exists():
        pytest.skip("Falta data/processed/limpio/resultados_proveedores.parquet: ejecutar el pipeline offline "
                    "de Persona 2 (descargar_todo -> preprocess -> entrenar_modelos).")
    return pd.read_parquet(ruta)


@pytest.mark.parametrize("nivel", ["BAJO", "ALTO", "HISTORIAL_INSUFICIENTE"])
def test_proveedor_niveles_y_contrato(resultados, nivel):
    nit = resultados.loc[resultados["nivel"] == nivel, "nit_proveedor"].iloc[0]
    r = evaluar_proveedor(nit)
    assert CLAVES_PROVEEDOR <= set(r) and r["nivel"] == nivel and r["explicacion"]
    if nivel == "ALTO":
        assert r["efecto_motor"] == "REVISION" and r["variables_atipicas"] and r["percentil"] >= 0.95
    if nivel == "HISTORIAL_INSUFICIENTE":
        assert r["anomaly_score"] is None and r["percentil"] is None     # no se inventa score


def test_nit_desconocido():
    r = evaluar_proveedor("900.999.999-1")
    assert r["nivel"] == "HISTORIAL_INSUFICIENTE" and "desconocido" in " ".join(r["advertencias"])


def test_fecha_corte_sin_fuga(resultados):
    fila = resultados[resultados["nivel"] == "ALTO"].sort_values("primer_contrato").iloc[0]
    r = evaluar_proveedor(fila["nit_proveedor"], "2023-06-30")
    assert r["fecha_corte"] == "2023-06-30" and r["n_contratos"] <= fila["n_contratos"]


@pytest.mark.parametrize("nit,fecha", [("12", None), ("abc", None), ("811016391", "30/06/2023")])
def test_proveedor_entradas_invalidas(nit, fecha):
    with pytest.raises(ValueError):
        evaluar_proveedor(nit, fecha)


def test_niveles_validos(resultados):
    assert set(resultados["nivel"]) <= set(NIVELES_PROVEEDOR)


# ------------------------------------------------------------------ Vercel
def test_funciones_no_importan_librerias_pesadas():
    codigo = ("import sys; from escudo.modelos.evaluacion import evaluar_precio, evaluar_proveedor; "
              "evaluar_precio('ARROZ BLANCO 500 GR', 10, '76001', 2500); evaluar_proveedor('811016391'); "
              "assert not {'pandas', 'numpy', 'sklearn'} & set(sys.modules), sorted(sys.modules)")
    subprocess.run([sys.executable, "-c", codigo], check=True)


# ------------------------------------------------------------------ punto 5: demo, video y agregados
def test_distribucion_para_graficar():
    r = evaluar_precio("COLCHONETA SENCILLA", 450, "76001", 520000, incluir_distribucion=True)
    d = r["distribucion_referencia"]
    assert len(d["valores"]) == len(d["percentiles"]) == 51 and d["valores"] == sorted(d["valores"])
    assert r["veces_mediana"] == pytest.approx(r["precio_ofertado"] / r["precio_referencia"], rel=0.01)


def test_proveedor_ejemplo_anonimizado():
    from escudo.modelos.evaluacion import proveedor_ejemplo
    e = proveedor_ejemplo("ALTO")
    assert e["nit"].startswith("anonimizado-") and e["nivel"] == "ALTO"
    textos = " ".join([e["explicacion"], *(v["texto"] for v in e["variables_atipicas"])])
    import re
    assert not re.search(r"\$\d{1,3}(?:\.\d{3}){2,}", textos)          # sin montos exactos reidentificables
    with pytest.raises(ValueError):
        proveedor_ejemplo("MUY_ALTO")


def test_artefactos_agregados():
    import json

    from escudo.config import RAIZ
    ref = RAIZ / "data" / "referencia"
    impacto = json.loads((ref / "impacto.json").read_text(encoding="utf-8"))
    assert impacto["escala"]["contratos_analizados"] > 0 and impacto["cali"]["compras_evaluadas"] > 0
    ind = pd.read_csv(ref / "indicadores_region.csv", dtype={"cod_departamento": str})
    assert ind["cod_departamento"].str.len().eq(2).all() and len(ind) == 33


# ------------------------------------------------------------------ integración con el backend de Persona 1
def test_catalogo_persona1_homologado():
    from escudo.modelos.evaluacion import homologacion_productos
    for codigo, h in homologacion_productos().items():
        r = evaluar_precio(h["nombre"], 100, "D0001", 50000, h["unidad_medida"], codigo_producto=codigo)
        assert r["estado"] in ESTADOS_PRECIO
        assert "Municipio de demostración" in " ".join(r["limitaciones"])
    assert evaluar_precio("Kits de aseo", 100, "76001", 50000, "kit", codigo_producto="DEMO-PROD-3")["producto_normalizado"] == "KIT_ASEO"
    assert evaluar_precio("Producto nuevo", 1, None, 1, codigo_producto="NO-EXISTE")["estado"] == "EVIDENCIA_INSUFICIENTE"
    with pytest.raises(ValueError):
        evaluar_precio("Arroz", 1, None, 1, codigo_catalogo="INVENTADO", contenido_unidad_base=1)


def test_unidad_de_medida_explicita():
    assert evaluar_precio("Arroz", 100, "76001", 4500, "kg")["estado"] != "EVIDENCIA_INSUFICIENTE"


def test_nits_demo_persona1():
    assert evaluar_proveedor("DEMO-P-16")["nivel"] == "ALTO"          # ATIPICO_SINTETICO
    assert evaluar_proveedor("DEMO-P-12")["nivel"] == "HISTORIAL_INSUFICIENTE"
    r = evaluar_proveedor("DEMO-P-3")
    assert r["nivel"] == "BAJO" and "ANONIMIZADO" in r["advertencias"][0] and r["nit"] == "DEMO-P-3"
