"""Tablas agregadas para Persona 3 y resumen de impacto (Bloques 5 y 7 de la guía).

    python -m scripts.agregados_persona3

Salidas (data/referencia/, versionadas y usadas por la API/Laboratorio/demo):
  distribuciones_precios.json   percentiles 0..100 (paso 2) de cada referencia de precio → gráfica con banda
  indicadores_region.csv        por departamento: contratos, proveedores, riesgo de proveedores, señales de precio
                                fuera de muestra (modelo entrenado < 2025 evaluando 2025–2026), población e IPM
  impacto.json                  cifras de escala e impacto para el video y el Centro de Control
y docs/impacto.md.
"""

from __future__ import annotations

import json
from datetime import date

import numpy as np
import pandas as pd

from escudo.config import DIR_DATOS_PROC, RAIZ
from escudo.datos.alcance import ANIOS, COD_DANE, MUNICIPIO
from escudo.modelos.modelo_sobrecostos import LLAVE, NIVELES, ModeloSobrecostos, filas_validas

LIMPIO = DIR_DATOS_PROC / "limpio"
REF = RAIZ / "data" / "referencia"
PERCENTILES = list(range(0, 101, 2))
MIN_OBS_DISTRIBUCION = 8


def distribuciones(validas: pd.DataFrame) -> dict[str, list[float]]:
    """Mismos grupos y niveles que las referencias del Modelo 1 (escudo/modelos/modelo_sobrecostos.py)."""
    out = {}
    for nivel, col in NIVELES:
        for clave, g in validas.groupby(LLAVE + ([col] if col else [])):
            if len(g) < MIN_OBS_DISTRIBUCION:
                continue
            territorio = clave[-1] if col else "CO"
            q = np.percentile(g["precio_base_real"], PERCENTILES)
            out["|".join([nivel, str(territorio), *map(str, clave[:3])])] = [round(float(x), 2) for x in q]
    return out


def indicadores_region(contratos, provs, precios_validas, municipios) -> pd.DataFrame:
    c = contratos[contratos["cod_departamento"].notna() & ~contratos["posible_duplicado"].astype(bool)].copy()
    nivel = provs.set_index("nit_proveedor")["nivel"]
    c["nivel_proveedor"] = c["nit_proveedor"].map(nivel)
    g = c.groupby("cod_departamento")
    base = pd.DataFrame({
        "contratos_emergencia": g.size(),
        "valor_real_cop": g["valor_real"].sum().round(0),
        "proveedores": g["nit_proveedor"].nunique(),
        "pct_contratos_proveedor_alto": (g["nivel_proveedor"].apply(lambda s: (s == "ALTO").mean()) * 100).round(2),
        "valor_real_proveedor_alto_cop": c[c["nivel_proveedor"] == "ALTO"].groupby("cod_departamento")["valor_real"].sum().round(0),
    })
    # Señales de precio fuera de muestra: entrena < 2025, evalúa compras 2025–2026
    tr = precios_validas[precios_validas["fecha"] < "2025-01-01"]
    te = precios_validas[precios_validas["fecha"] >= "2025-01-01"]
    ev = ModeloSobrecostos.entrenar(tr, "fuera-de-muestra").evaluar(te)
    ev = ev[ev["cod_departamento"].notna()]
    con_ref = ev[ev["nivel_referencia"].notna()]
    gp = ev.groupby("cod_departamento")
    precios = pd.DataFrame({
        "compras_tvec_2025_2026": gp.size(),
        "pct_precio_marcado": (con_ref.groupby("cod_departamento")["marcada"].mean() * 100).round(1),
        "pct_precio_revision": (con_ref.groupby("cod_departamento")["efecto_motor"].apply(lambda s: (s == "REVISION").mean()) * 100).round(1),
        "exceso_estimado_cop": gp["exceso_estimado_cop"].sum().round(0),
    })
    m = municipios.assign(cod_departamento=municipios["cod_departamento"].str.zfill(2))
    terr = m.groupby("cod_departamento").apply(lambda d: pd.Series({
        "departamento": d["departamento"].iloc[0],
        "poblacion_2018": int(d["poblacion_2018"].sum()),
        "ipm_ponderado": round(float(np.average(d["ipm"], weights=d["poblacion_2018"])), 1),
    }), include_groups=False)
    out = terr.join(base, how="left").join(precios, how="left").reset_index()
    return out.sort_values("contratos_emergencia", ascending=False, na_position="last")


def main() -> None:
    precios = pd.read_parquet(LIMPIO / "precios_tvec.parquet")
    precios["fecha"] = pd.to_datetime(precios["fecha"])
    validas = filas_validas(precios)
    contratos = pd.read_parquet(LIMPIO / "contratos_secop.parquet")
    provs = pd.read_parquet(LIMPIO / "resultados_proveedores.parquet")
    cali = pd.read_parquet(LIMPIO / "sobrecostos_cali.parquet")
    municipios = pd.read_csv(REF / "municipios_dane.csv", dtype={"cod_dane": str, "cod_departamento": str})
    m1 = json.loads((REF / "modelo1_resumen.json").read_text(encoding="utf-8"))
    m2 = json.loads((REF / "modelo2_resumen.json").read_text(encoding="utf-8"))

    dist = distribuciones(validas)
    (REF / "distribuciones_precios.json").write_text(json.dumps({"percentiles": PERCENTILES, "grupos": dist}), encoding="utf-8")
    ind = indicadores_region(contratos, provs, validas, municipios)
    ind.to_csv(REF / "indicadores_region.csv", index=False)

    # ---------------------------------------------------------------- impacto
    revision = cali["estado"].isin(["RIESGO_ALTO", "CRITICO"])
    alto = set(provs.loc[provs["nivel"] == "ALTO", "nit_proveedor"])
    c_ok = contratos[~contratos["posible_duplicado"].astype(bool)]
    poblacion_cali = int(municipios.loc[municipios["cod_dane"] == COD_DANE, "poblacion_2018"].iloc[0])
    impacto = {
        "generado": str(date.today()),
        "escala": {
            "contratos_analizados": int(len(contratos)),
            "contratos_cali_periodos_estudio": int(contratos["en_alcance_cali"].sum()),
            "valor_contratos_cop_constantes": round(float(c_ok["valor_real"].sum()), 0),
            "proveedores_evaluados": int(len(provs)),
            "proveedores_con_historial": int((provs["nivel"] != "HISTORIAL_INSUFICIENTE").sum()),
            "compras_tvec_analizadas": int(len(precios)),
            "compras_tvec_comparables": int(len(validas)),
            "productos_emergencia": int(precios["producto_normalizado"].nunique()),
            "referencias_de_precio": int(m1["referencias"]),
            "municipios_base_territorial": int(len(municipios)),
        },
        "cali": {
            "municipio": MUNICIPIO, "poblacion_2018": poblacion_cali, "anios_estudio": ANIOS,
            "compras_evaluadas": int(len(cali)), "estados": cali["estado"].value_counts().to_dict(),
            "a_revision": int(revision.sum()),
            "valor_compras_cop": round(float((cali["precio_unitario"] * cali["cantidad"]).sum()), 0),
            "exceso_estimado_cop": round(float(cali.loc[revision, "exceso_estimado_cop"].sum()), 0),
        },
        "precios_fuera_de_muestra_2025_2026": {
            "compras": int(ind["compras_tvec_2025_2026"].sum()),
            "exceso_estimado_cop": round(float(ind["exceso_estimado_cop"].sum()), 0),
            "pct_marcadas": m1["inyeccion"][0]["marcada"], "pct_a_revision": m1["inyeccion"][0]["revision"],
        },
        "proveedores": {
            "niveles": m2["niveles"],
            "contratos_con_proveedor_alto": int(c_ok["nit_proveedor"].isin(alto).sum()),
            "valor_con_proveedor_alto_cop": round(float(c_ok.loc[c_ok["nit_proveedor"].isin(alto), "valor_real"].sum()), 0),
            "ratio_equidad_pyme": m2["equidad"]["calibrado_por_segmento"]["ratio_alto_pyme_vs_no_pyme"],
        },
        "nota": ("Cifras de la muestra analizada (contratos de emergencia por palabras clave + contratos de Cali, compras "
                 "TVEC de 27 productos). 'Exceso estimado' = pesos por encima del límite IQR en compras que van a "
                 "revisión; es una señal para revisar, no un sobrecosto comprobado."),
    }
    (REF / "impacto.json").write_text(json.dumps(impacto, ensure_ascii=False, indent=1), encoding="utf-8")

    def num(v, d=0):
        """Formato colombiano: miles con punto, decimales con coma."""
        if v is None or (isinstance(v, float) and np.isnan(v)):
            return "—"
        return f"{v:,.{d}f}".replace(",", "§").replace(".", ",").replace("§", ".")

    def cop(v):
        return "$" + num(v)

    tabla = ind.head(10).copy()
    for col in tabla.columns:
        if col in ("cod_departamento", "departamento"):
            continue
        dec = 1 if col.startswith(("pct_", "ipm")) else 0
        tabla[col] = tabla[col].map(lambda v, d=dec: num(v, d))
    e, c, f, p = impacto["escala"], impacto["cali"], impacto["precios_fuera_de_muestra_2025_2026"], impacto["proveedores"]
    md = f"""# Impacto y escala — ESCUDO RECONSTRUCCIÓN

_Generado por `python -m scripts.agregados_persona3` el {impacto['generado']}._ {impacto['nota']}

## Escala del análisis
| Indicador | Valor |
|---|---|
| Contratos de emergencia analizados (SECOP I/II) | {num(e['contratos_analizados'])} |
| … de Cali en los periodos de estudio | {num(e['contratos_cali_periodos_estudio'])} |
| Valor de los contratos (pesos constantes) | {cop(e['valor_contratos_cop_constantes'])} |
| Proveedores evaluados (con historial suficiente) | {num(e['proveedores_evaluados'])} ({num(e['proveedores_con_historial'])}) |
| Compras por ítem TVEC analizadas (comparables) | {num(e['compras_tvec_analizadas'])} ({num(e['compras_tvec_comparables'])}) |
| Productos de emergencia · referencias de precio | {e['productos_emergencia']} · {num(e['referencias_de_precio'])} |
| Municipios en la base territorial | {num(e['municipios_base_territorial'])} |

## {c['municipio']} ({num(c['poblacion_2018'])} habitantes, censo 2018)
- Compras evaluadas con precio unitario: **{c['compras_evaluadas']}** · a revisión: **{c['a_revision']}** · estados: {json.dumps(c['estados'], ensure_ascii=False)}
- Valor de esas compras: {cop(c['valor_compras_cop'])} · **exceso estimado sobre el límite: {cop(c['exceso_estimado_cop'])}**

## Precios a nivel nacional, fuera de muestra (modelo < 2025 evaluando 2025–2026)
- {num(f['compras'])} compras · {num(f['pct_marcadas'] * 100, 1)} % marcadas · {num(f['pct_a_revision'] * 100, 1)} % a revisión · exceso estimado {cop(f['exceso_estimado_cop'])}

## Proveedores
- Niveles: {json.dumps(p['niveles'], ensure_ascii=False)}
- Contratos con proveedores de nivel ALTO: {num(p['contratos_con_proveedor_alto'])} por {cop(p['valor_con_proveedor_alto_cop'])}
- Equidad (razón de nivel ALTO PYME / no PYME): {num(p["ratio_equidad_pyme"], 2)}

## Indicadores por departamento (top 10 por contratos)
{tabla.to_markdown(index=False, disable_numparse=True)}
"""
    (RAIZ / "docs" / "impacto.md").write_text(md, encoding="utf-8")
    print(json.dumps(impacto, ensure_ascii=False, indent=1)[:2500])
    print(f"→ distribuciones: {len(dist)} grupos · indicadores: {len(ind)} departamentos · docs/impacto.md")


if __name__ == "__main__":
    main()
