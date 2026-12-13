"""Modelo 1 — Sobrecostos: entrenar, validar, analizar Cali por periodos y versionar.

    python -m scripts.entrenar_sobrecostos --version v0.1.0
    python -m scripts.entrenar_sobrecostos --version v0.1.0 --sobrescribir --publicar

Pasos
  1. Validación temporal: entrena con compras < 2025 y evalúa ≥ 2025 (cobertura del intervalo
     P05–P95, pérdida pinball, error de la mediana, tasa de alerta).
  2. Estudio Cali (escudo/datos/alcance.py): referencias SIN las compras de Cali de los años de
     estudio (ninguna compra se compara contra sí misma) → alertas, exceso estimado por periodo.
  3. Prueba de detección: se inflan precios reales de Cali ×1,3 / ×1,5 / ×2 / ×3 y se mide qué
     fracción detecta cada método (×1,0 = tasa de alerta base).
  4. Equidad: tasa de alerta PYME vs. no PYME.
  5. Modelo final con todos los datos → modelos_entrenados/sobrecostos-precios/<version>/
Salidas: data/processed/limpio/sobrecostos_cali.parquet, data/referencia/referencias_sobrecostos.csv,
         docs/modelo1_sobrecostos.md
"""

from __future__ import annotations

import argparse
import json
from datetime import date

import numpy as np
import pandas as pd

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.datos.alcance import ANIOS, COD_DANE, COD_DEPARTAMENTO, MUNICIPIO, PERIODOS, periodo_de
from escudo.datos.productos import POR_CODIGO
from escudo.modelos.modelo_sobrecostos import (
    CUANTILES,
    MIN_FILAS_GB,
    ModeloSobrecostos,
    filas_validas,
    pinball,
)
from escudo.modelos.registro import FichaModelo, guardar_modelo, publicar_modelo, sha256_archivo

NOMBRE = "sobrecostos-precios"
LIMPIO = DIR_DATOS_PROC / "limpio"
PRECIOS = LIMPIO / "precios_tvec.parquet"
CORTE_VALIDACION = pd.Timestamp("2025-01-01")
FACTORES = [1.0, 1.2, 1.5, 2.0]          # escenarios de la guía: +20 %, +50 %, +100 %


def r(x: float, d: int = 4) -> float | None:
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)


# ------------------------------------------------------------------------------ métricas
def metricas_gb(ev: pd.DataFrame) -> dict:
    if "gb_p50" not in ev:
        return {}
    y = np.log(ev["precio_base_real"].to_numpy())
    m = {f"pinball_log_q{int(a * 100):02d}": r(pinball(y, np.log(ev[f"gb_p{int(a * 100):02d}"]), a))
         for a in CUANTILES}
    m["cobertura_intervalo_90"] = r(((ev["precio_base_real"] >= ev["gb_p05"]) & (ev["precio_base_real"] <= ev["gb_p95"])).mean())
    m["error_mediano_p50_pct"] = r((ev["precio_base_real"] / ev["gb_p50"] - 1).abs().median() * 100, 2)
    return m


def metricas_validacion(ev: pd.DataFrame) -> dict:
    con_ref = ev["nivel_referencia"].notna()
    estados = ev["estado"].value_counts(normalize=True)
    return {
        "n": int(len(ev)),
        "pct_con_referencia": r(con_ref.mean() * 100, 2),
        **{f"pct_{e.lower()}": r(estados.get(e, 0.0) * 100, 2)
           for e in ("NORMAL", "ATENCION", "RIESGO_ALTO", "CRITICO", "EVIDENCIA_INSUFICIENTE")},
        "tasa_alerta_iqr": r(ev.loc[con_ref, "alerta_iqr"].mean()),
        "tasa_alerta_gb": r(ev["alerta_gb"].mean()),
        "tasa_consenso": r(ev.loc[con_ref, "consenso"].mean()),
        "pct_bajo_limite_iqr": r((ev.loc[con_ref, "precio_base_real"] <= ev.loc[con_ref, "limite_iqr"]).mean()),
        **metricas_gb(ev),
    }


def prueba_inyeccion(modelo: ModeloSobrecostos, base: pd.DataFrame) -> list[dict]:
    filas = []
    for f in FACTORES:
        x = base.copy()
        x["precio_base_real"] *= f
        x["precio_base"] *= f
        ev = modelo.evaluar(x)
        con_ref = ev["nivel_referencia"].notna()
        filas.append({"factor": f, "escenario": "precio observado" if f == 1 else f"+{round((f - 1) * 100)} %",
                      "validacion": "sintética", "n": int(con_ref.sum()),
                      "marcada": r(ev.loc[con_ref, "marcada"].mean(), 3),
                      "revision": r(ev.loc[con_ref, "efecto_motor"].eq("REVISION").mean(), 3),
                      "deteccion_iqr": r(ev.loc[con_ref, "alerta_iqr"].mean(), 3),
                      "deteccion_gb": r(ev.loc[con_ref, "alerta_gb"].mean(), 3),
                      "pct_evidencia_insuficiente": r((~con_ref).mean(), 3)})
    return filas


def sensibilidad_atencion(modelo: ModeloSobrecostos, prueba: pd.DataFrame) -> list[dict]:
    """Compara reglas de ATENCION: % de compras marcadas con precio observado vs. inflado (validación sintética)."""
    import copy

    from escudo.modelos.evaluacion import politicas
    filas = []
    for pct, gb in [(30, True), (50, True), (100, True), (None, True), (30, False)]:
        pol = copy.deepcopy(politicas())
        pol["precio"]["atencion_diferencia_pct"], pol["precio"]["atencion_usa_gradient_boosting"] = pct, gb
        nombre = " o ".join(([f"mediana + {pct} %"] if pct is not None else []) + (["P95 Gradient Boosting"] if gb else []))
        fila = {"regla_atencion": nombre}
        for f in FACTORES:
            x = prueba.copy()
            x["precio_base_real"] *= f
            x["precio_base"] *= f
            ev = modelo.evaluar(x, pol)
            c = ev["nivel_referencia"].notna()
            fila["observado" if f == 1 else f"+{round((f - 1) * 100)} %"] = r(ev.loc[c, "marcada"].mean(), 3)
        filas.append(fila)
    return filas


def equidad(ev: pd.DataFrame, proveedores: pd.DataFrame) -> dict:
    pyme = proveedores.set_index("nit_proveedor")["es_pyme"].combine_first(
        proveedores.set_index("nit_proveedor")["es_pyme_secop"])
    e = ev.assign(es_pyme=ev["nit_proveedor"].map(pyme))
    e = e[e["nivel_referencia"].notna()]
    t_p, t_n = e.loc[e["es_pyme"] == True, "alerta_iqr"].mean(), e.loc[e["es_pyme"] == False, "alerta_iqr"].mean()  # noqa: E712
    return {"n_pyme": int((e["es_pyme"] == True).sum()), "n_no_pyme": int((e["es_pyme"] == False).sum()),  # noqa: E712
            "n_sin_dato": int(e["es_pyme"].isna().sum()), "tasa_alerta_pyme": r(t_p), "tasa_alerta_no_pyme": r(t_n),
            "ratio_alerta_pyme_vs_no_pyme": r(t_p / t_n, 3) if t_n and pd.notna(t_p) else None}


# ------------------------------------------------------------------------------ contexto 2010-2011
def contexto_contratos_cali() -> pd.DataFrame:
    """Contratos de emergencia de entidades de Cali por periodo (SECOP), solo contexto."""
    d = DIR_DATOS_RAW / "cali"
    partes = []
    if (f := d / "secop_ii_cali.csv").exists():
        s2 = pd.read_csv(f, dtype=str)
        partes.append(pd.DataFrame({"fuente": "SECOP II", "anio": pd.to_datetime(s2["fecha_de_firma"], errors="coerce").dt.year,
                                    "valor": pd.to_numeric(s2["valor_del_contrato"], errors="coerce")}))
    if (f := d / "secop_i_cali.csv").exists():
        s1 = pd.read_csv(f, dtype=str)
        partes.append(pd.DataFrame({"fuente": "SECOP I", "anio": pd.to_numeric(s1["anno_firma_contrato"], errors="coerce"),
                                    "valor": pd.to_numeric(s1["cuantia_contrato"], errors="coerce")}))
    if (f := d / "secop_croma_2010_2011_cali.csv").exists():
        c = pd.read_csv(f, dtype=str)
        if len(c):
            partes.append(pd.DataFrame({"fuente": "SECOP I (Croma)", "anio": pd.to_numeric(c["year"], errors="coerce"),
                                        "valor": pd.to_numeric(c["value"], errors="coerce")}))
    if not partes:
        return pd.DataFrame()
    t = pd.concat(partes)
    t["periodo"] = t["anio"].map(periodo_de)
    t = t[t["periodo"].notna()]
    return t.groupby(["periodo", "fuente"]).agg(contratos=("valor", "size"), valor_cop=("valor", "sum")).reset_index()


# ------------------------------------------------------------------------------ reporte
def md_pct(df: pd.DataFrame, columnas: list[str]) -> pd.DataFrame:
    d = df.copy()
    for c in columnas:
        if c in d:
            d[c] = d[c].map(lambda v: "—" if v is None or pd.isna(v) else f"{v * 100:.1f} %")
    return d


def md_tabla(df: pd.DataFrame) -> str:
    if not len(df):
        return "_Sin datos_"
    return df.to_markdown(index=False, floatfmt=",.0f").replace(" nan ", " — ")


def escribir_reporte(version, val, val_cali, inyeccion, eq_nal, eq_cali, por_periodo, niveles, top, contexto,
                     n_entr, ruta, sens_atencion=()) -> None:
    periodos_md = "\n".join(f"- **{k}** — {v['contexto']}" for k, v in PERIODOS.items())
    inj = {f["factor"]: f for f in inyeccion}
    pol_min = __import__("escudo.modelos.evaluacion", fromlist=["politicas"]).politicas()["precio"]["min_observaciones"]
    base_m, base_r = inj[1.0]["marcada"], inj[1.0]["revision"]
    m20, m50, m100 = inj[1.2]["marcada"], inj[1.5]["marcada"], inj[2.0]["marcada"]
    r50, r100 = inj[1.5]["revision"], inj[2.0]["revision"]
    texto = f"""# Modelo 1 · Detección de sobrecostos — {MUNICIPIO} (`{version}`)

_Generado por `python -m scripts.entrenar_sobrecostos` el {date.today()}._

## Alcance del estudio
{periodos_md}

**Precios unitarios:** TVEC (Tienda Virtual del Estado) por ítem. TVEC empezó en 2013, así que **2010–2011 no
tiene precios unitarios** y no puede evaluarse con este modelo; para esos años solo hay contexto contractual (SECOP).

## Método
1. Precio por unidad base (L, KG, UND o unidad de catálogo) en **pesos constantes** (IPC).
2. Grupos comparables: producto × ítem de catálogo / mercado abierto × unidad.
3. **IQR jerárquico:** referencia de Cali si hay ≥ 8 compras comparables; si no, Valle del Cauca; si no, nacional.
   Alerta si precio > Q3 + 1,5 × IQR.
4. **Extensión Gradient Boosting cuantílico** (P05/P50/P95, HistGradientBoostingRegressor) entrenado con
   {n_entr:,} compras de todo el país (umbral de suficiencia: {MIN_FILAS_GB:,}). Alerta si precio > P95.
5. Decisión: la alerta oficial es la IQR (explicable). GB es complementaria; *consenso* = ambas.
   Una alerta solo lleva la asignación a **REVISION**; nunca bloquea.

## Validación temporal (entrena < 2025, evalúa ≥ 2025)
| Métrica | Nacional | Cali |
|---|---|---|
""" + "\n".join(f"| `{k}` | {val.get(k)} | {val_cali.get(k)} |" for k in val) + f"""

## Validación sintética de detección (entrena < 2025, prueba 2025–2026 con precios inflados)
**Rotulado: validación sintética.** Mide qué fracción de compras con sobrecosto simulado recibe una señal; no es
una medida de desempeño sobre casos reales. «marcada» = ATENCIÓN o más; «revision» = RIESGO ALTO o CRÍTICO.

{md_tabla(md_pct(pd.DataFrame(inyeccion).drop(columns=["factor"]), ["marcada", "revision", "deteccion_iqr", "deteccion_gb", "pct_evidencia_insuficiente"]))}

### Sensibilidad de la regla ATENCIÓN (validación sintética, % de compras marcadas)
Se elige la regla con menos falsas marcas sobre precios observados y mejor aumento al inflar el precio.

{md_tabla(md_pct(pd.DataFrame(sens_atencion), [c for c in pd.DataFrame(sens_atencion).columns if c != "regla_atencion"]))}

## Resultados en Cali por periodo
Las referencias excluyen las compras de Cali de los años de estudio (sin autocomparación).

{md_tabla(por_periodo)}

**Nivel de referencia usado:**

{md_tabla(niveles)}

### Compras con mayor exceso estimado (alerta IQR)
{md_tabla(top)}

## Interpretación
- **Validación sintética** (precios de 2025–2026 inflados artificialmente; NO es desempeño real): con +20 % se marca
  (≥ ATENCIÓN) el {m20:.0%} de las compras, con +50 % el {m50:.0%} y con +100 % el {m100:.0%}. Sin inflar, el
  {base_m:.0%} de las compras observadas ya queda marcada y el {base_r:.0%} va a revisión.
- **Revisión obligatoria** (RIESGO ALTO o CRÍTICO, límite IQR): {r50:.0%} con +50 % y {r100:.0%} con +100 %. El IQR es
  conservador porque los grupos comparables son heterogéneos; ATENCIÓN (P95 del Gradient Boosting, que considera
  fecha, cantidad y región) compensa como aviso sin cargar la revisión humana.
- **Dispersión dentro de los grupos comparables:** la mitad de las compras normales queda más de 30 % sobre la
  mediana de su grupo (marca, calidad, volumen y lugar varían). No es deriva temporal: con referencias de 2–3 años
  la tasa de marcas falsas no baja. Por eso ATENCIÓN usa el P95 del Gradient Boosting, que condiciona en el contexto.
- **Criterio de la guía «+50 % sale marcada»:** se cumple en la validación sintética para el {m50:.0%} de las compras;
  sobre la mediana se marca, por ejemplo, la colchoneta (ATENCIÓN con +50 %, RIESGO ALTO con +100 %).
- **EVIDENCIA INSUFICIENTE** (< {pol_min} compras comparables): va a revisión sin bloquear.

## Contexto contractual de emergencia en Cali (SECOP)
{md_tabla(contexto)}

## Equidad (tasa de alerta IQR por tamaño de proveedor)
- Validación nacional: {json.dumps(eq_nal, ensure_ascii=False)}
- Cali periodos de estudio: {json.dumps(eq_cali, ensure_ascii=False)}

## Limitaciones
- Sin precios unitarios para 2010–2011 (TVEC no existía; SECOP no trae cantidades).
- Cali tiene pocas compras por producto: la mayoría de referencias vienen del Valle o del nivel nacional.
- Los productos se identifican por texto (TVEC no trae UNSPSC por ítem); hay grupos heterogéneos
  (p. ej. guantes en mercado abierto, `COV:EPP-30`) donde cajas y unidades se mezclan.
- Un precio alto no prueba irregularidad: puede deberse a urgencia, logística, calidad o tamaño de la compra.
- 2020–2021 (pandemia) tuvo precios atípicos en todo el país: el límite nacional absorbe parte de esa alza.
"""
    ruta.write_text(texto, encoding="utf-8")


# ------------------------------------------------------------------------------ artefactos para la API
CANTIDADES_GB = [1, 10, 100, 1_000, 10_000]


def tabla_gb_p95(modelo: ModeloSobrecostos, validas: pd.DataFrame) -> pd.DataFrame:
    """P95/P50 del GB precalculados a la fecha de corte por grupo × departamento × cantidad.

    La API de Vercel no carga scikit-learn: consulta esta tabla (cantidad más cercana en escala log).
    `cod_departamento='*'` = mediana entre departamentos (respaldo cuando no hay fila del departamento).
    """
    if not modelo.gb:
        return pd.DataFrame()
    grupos = (validas.groupby(["producto_normalizado", "grupo_comparacion", "unidad_comparacion"])
              .agg(rubro=("rubro", "first"), regla_presentacion=("regla_presentacion", lambda x: x.mode().iat[0]))
              .reset_index())
    dptos = sorted(validas["cod_departamento"].dropna().unique())
    corte = pd.Timestamp(modelo.fecha_corte)
    filas = []
    for _, g in grupos.iterrows():
        for d in dptos:
            for foco in ([0, 1] if d == COD_DEPARTAMENTO else [0]):
                for q in CANTIDADES_GB:
                    filas.append({**g.to_dict(), "cod_departamento": d, "es_municipio_foco": foco,
                                  "cod_dane": COD_DANE if foco else "", "cantidad": q, "fecha": corte})
    grid = pd.DataFrame(filas)
    from escudo.modelos.modelo_sobrecostos import variables_gb
    x = variables_gb(grid, COD_DANE)
    grid["gb_p50"] = np.exp(modelo.gb[0.5].predict(x)).round(2)
    grid["gb_p95"] = np.exp(modelo.gb[0.95].predict(x)).round(2)
    llave = ["producto_normalizado", "grupo_comparacion", "unidad_comparacion", "cantidad"]
    respaldo = grid.groupby(llave)[["gb_p50", "gb_p95"]].median().reset_index().assign(cod_departamento="*", es_municipio_foco=0)
    cols = llave + ["cod_departamento", "es_municipio_foco", "gb_p50", "gb_p95"]
    return pd.concat([grid[cols], respaldo[cols]], ignore_index=True)


def _registros(df: pd.DataFrame) -> list[dict]:
    """DataFrame → lista JSON-segura (NaN → None, fechas → texto)."""
    return json.loads(df.to_json(orient="records", date_format="iso", force_ascii=False))


# ------------------------------------------------------------------------------ main
def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--version", required=True)
    p.add_argument("--publicar", action="store_true")
    p.add_argument("--sobrescribir", action="store_true")
    a = p.parse_args()

    precios = pd.read_parquet(PRECIOS)
    precios["fecha"] = pd.to_datetime(precios["fecha"])
    proveedores = pd.read_parquet(LIMPIO / "proveedores.parquet")
    validas = filas_validas(precios)
    if len(validas) < MIN_FILAS_GB:
        print(f"⚠ Solo {len(validas)} filas válidas (< {MIN_FILAS_GB}): GB no se entrenará")

    # 1. Validación temporal
    tr, te = validas[validas["fecha"] < CORTE_VALIDACION], validas[validas["fecha"] >= CORTE_VALIDACION]
    m_val = ModeloSobrecostos.entrenar(tr, a.version, COD_DANE, COD_DEPARTAMENTO)
    ev_val = m_val.evaluar(te)
    val = metricas_validacion(ev_val)
    val_cali = metricas_validacion(ev_val[ev_val["cod_dane"] == COD_DANE])
    eq_nal = equidad(ev_val, proveedores)

    # 2. Estudio Cali sin autocomparación
    anio = validas["fecha"].dt.year
    es_estudio = (validas["cod_dane"] == COD_DANE) & anio.isin(ANIOS)
    m_est = ModeloSobrecostos.entrenar(validas[~es_estudio], a.version, COD_DANE, COD_DEPARTAMENTO)
    cali = m_est.evaluar(validas[es_estudio])
    cali["periodo"] = cali["fecha"].dt.year.map(periodo_de)
    cali["valor_compra_cop"] = cali["precio_unitario"] * cali["cantidad"]
    eq_cali = equidad(cali, proveedores)
    inyeccion = prueba_inyeccion(m_val, te)                                  # guía: separado por tiempo
    inyeccion_cali = prueba_inyeccion(m_est, validas[es_estudio])
    sens_atencion = sensibilidad_atencion(m_val, te)

    por_periodo = cali.groupby("periodo").agg(
        compras=("alerta_iqr", "size"), con_referencia=("nivel_referencia", lambda s: int(s.notna().sum())),
        atencion=("estado", lambda s: int((s == "ATENCION").sum())),
        riesgo_alto=("estado", lambda s: int((s == "RIESGO_ALTO").sum())),
        critico=("estado", lambda s: int((s == "CRITICO").sum())),
        evidencia_insuficiente=("estado", lambda s: int((s == "EVIDENCIA_INSUFICIENTE").sum())),
        alertas_iqr=("alerta_iqr", "sum"), alertas_gb=("alerta_gb", "sum"), consenso=("consenso", "sum"),
        valor_compras_cop=("valor_compra_cop", "sum"), exceso_estimado_cop=("exceso_estimado_cop", "sum"),
    ).reset_index()
    por_periodo["pct_alerta_iqr"] = (por_periodo["alertas_iqr"] / por_periodo["con_referencia"] * 100).round(1)
    for periodo in PERIODOS:
        if periodo not in set(por_periodo["periodo"]):
            por_periodo.loc[len(por_periodo)] = {"periodo": periodo, "compras": 0}
    por_periodo = por_periodo.sort_values("periodo")
    por_periodo.loc[por_periodo["compras"] == 0, "periodo"] += " (sin precios unitarios)"
    niveles = (cali.assign(nivel=cali["nivel_referencia"].fillna("sin referencia"))
               .groupby(["periodo", "nivel"]).size().unstack(fill_value=0).reset_index())
    top = (cali[cali["alerta_iqr"]].sort_values("exceso_estimado_cop", ascending=False).head(12)
           .assign(producto=lambda d: d["producto_normalizado"].map(lambda x: POR_CODIGO[x].nombre),
                   fecha=lambda d: d["fecha"].dt.date,
                   sobre_mediana=lambda d: d["sobrecosto_vs_mediana_pct"].round(0).astype(int).astype(str) + " %")
           [["fecha", "entidad", "proveedor", "producto", "grupo_comparacion", "precio_unitario",
             "cantidad", "nivel_referencia", "sobre_mediana", "exceso_estimado_cop"]])
    contexto = contexto_contratos_cali()

    # 3. Modelo final (todos los datos) + referencias exportables
    m_final = ModeloSobrecostos.entrenar(validas, a.version, COD_DANE, COD_DEPARTAMENTO)
    refs = m_final.tabla_referencias()
    refs.to_csv(RAIZ / "data" / "referencia" / "referencias_sobrecostos.csv", index=False)
    cali.to_parquet(LIMPIO / "sobrecostos_cali.parquet", index=False)
    gb_tabla = tabla_gb_p95(m_final, validas)
    gb_tabla.to_csv(RAIZ / "data" / "referencia" / "sobrecostos_gb_p95.csv", index=False)
    resumen = {
        "modelo": NOMBRE, "version": a.version, "generado": str(date.today()), "fecha_corte_datos": m_final.fecha_corte,
        "politica": "C: alerta IQR → REVISION obligatoria; Gradient Boosting → aviso informativo",
        "municipio_foco": {"cod_dane": COD_DANE, "nombre": MUNICIPIO},
        "periodos": PERIODOS, "n_entrenamiento": m_final.n_entrenamiento, "referencias": len(m_final.referencias),
        "validacion": {"nacional": val, "cali": val_cali}, "inyeccion": inyeccion, "inyeccion_cali": inyeccion_cali, "sensibilidad_atencion": sens_atencion,
        "politica_umbrales": __import__("escudo.modelos.evaluacion", fromlist=["politicas"]).politicas()["precio"],
        "por_periodo": _registros(por_periodo), "niveles": _registros(niveles), "top": _registros(top),
        "contexto": _registros(contexto), "equidad": {"nacional": eq_nal, "cali": eq_cali},
    }
    (RAIZ / "data" / "referencia" / "modelo1_resumen.json").write_text(
        json.dumps(resumen, ensure_ascii=False, indent=1, default=str), encoding="utf-8")

    ficha = FichaModelo(
        nombre=NOMBRE, version=a.version,
        titulo=f"Sobrecostos en compras de emergencia — foco {MUNICIPIO}",
        descripcion=("Detecta precios unitarios atípicos frente a compras públicas comparables (TVEC), con "
                     "referencia jerárquica Cali → Valle → nacional y extensión de Gradient Boosting cuantílico."),
        tarea="quantile-regression",
        metodologia=("IQR jerárquico sobre precio real por unidad base (límite = Q3 + 1,5×IQR) + "
                     "HistGradientBoostingRegressor con pérdida cuantílica (0,05/0,50/0,95) sobre log(precio real). "
                     "Alerta oficial = IQR; GB complementaria. Validación temporal (<2025 / ≥2025), estudio Cali "
                     "sin autocomparación y prueba de detección con precios inflados."),
        variables=["producto_normalizado", "grupo_comparacion", "unidad_comparacion", "rubro", "cod_departamento",
                   "regla_presentacion", "anio_decimal", "log_cantidad", "es_municipio_foco"],
        metricas={**{f"val_{k}": v for k, v in val.items()}, **{f"cali_val_{k}": v for k, v in val_cali.items()},
                  **{f"sintetica_marcada_x{f['factor']}": f["marcada"] for f in inyeccion},
                  **{f"sintetica_revision_x{f['factor']}": f["revision"] for f in inyeccion},
                  "referencias": len(m_final.referencias), "n_entrenamiento": m_final.n_entrenamiento},
        parametros={"min_obs_referencia": m_final.min_obs, "niveles": ["municipio", "departamento", "nacional"],
                    "municipio_foco": COD_DANE, "cuantiles_gb": list(CUANTILES), "corte_validacion": str(CORTE_VALIDACION.date()),
                    "periodos_estudio": {k: v["anios"] for k, v in PERIODOS.items()}, "fecha_corte_datos": m_final.fecha_corte},
        datos=[{"nombre": PRECIOS.name, "fuente": "TVEC datos.gov.co (3hdv-smhz + rgxm-mmea), IPC BanRep",
                "filas": len(validas), "sha256": sha256_archivo(PRECIOS)}],
        equidad={**{f"nacional_{k}": v for k, v in eq_nal.items()}, **{f"cali_{k}": v for k, v in eq_cali.items()}},
        limitaciones=[
            "2010–2011 sin precios unitarios (TVEC inicia en 2013): no evaluable con este modelo.",
            "Pocas compras de Cali por producto: muchas referencias provienen del Valle o del nivel nacional.",
            "Productos identificados por reglas de texto; algunos grupos mezclan cajas y unidades.",
            "Un precio alto no es prueba de irregularidad; la alerta solo prioriza revisión humana.",
        ],
    )
    carpeta = guardar_modelo(m_final, ficha, sobrescribir=a.sobrescribir)
    escribir_reporte(a.version, val, val_cali, inyeccion, eq_nal, eq_cali, por_periodo, niveles, top, contexto,
                     m_final.n_entrenamiento, RAIZ / "docs" / "modelo1_sobrecostos.md", sens_atencion)

    print("Validación nacional:", val)
    print("Validación Cali:", val_cali)
    print("Inyección:", inyeccion)
    print(por_periodo.to_string(index=False))
    print("Equidad nacional:", eq_nal, "\nEquidad Cali:", eq_cali)
    print(f"✔ Modelo en {carpeta} · referencias: {len(m_final.referencias)} · reporte: docs/modelo1_sobrecostos.md")
    if a.publicar:
        print("✔ Publicado:", publicar_modelo(NOMBRE, a.version))


if __name__ == "__main__":
    main()
