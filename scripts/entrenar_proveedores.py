"""Modelo 2 — Proveedores atípicos: validar, prueba de sensibilidad, equidad, versionar y exportar.

    python -m scripts.entrenar_proveedores --version v0.2.0 [--sobrescribir] [--publicar]

  1. Validación: (a) proxy con sanciones posteriores al corte 2024-01-01 (se reporta aunque haya pocos casos);
     (b) VALIDACIÓN SINTÉTICA: proveedores reales modificados con perfiles de riesgo típicos.
  2. Prueba de sensibilidad a n_estimators, max_samples y contamination (estabilidad del ranking).
  3. Equidad: tasa de nivel ALTO en PYME vs. no PYME.
  4. Modelo final con corte = última fecha de los datos; evaluación de todos los NIT.
Salidas: modelos_entrenados/anomalias-proveedores/<v>/, data/referencia/proveedores_evaluados.csv (NIT con
huella SHA-256, sin nombres), data/referencia/modelo2_resumen.json, data/processed/limpio/resultados_proveedores.parquet,
docs/modelo2_proveedores.md
"""

from __future__ import annotations

import argparse
import json
from datetime import date

import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.metrics import roc_auc_score

from escudo.config import DIR_DATOS_PROC, RAIZ
from escudo.datos.identificadores import huella_nit
from escudo.modelos.evaluacion import politicas
from escudo.modelos.proveedores import VARIABLES, ModeloProveedores, variables_a_fecha
from escudo.modelos.registro import FichaModelo, guardar_modelo, publicar_modelo, sha256_archivo

NOMBRE = "anomalias-proveedores"
LIMPIO = DIR_DATOS_PROC / "limpio"
CORTE_VALIDACION = pd.Timestamp("2024-01-01")
GRID = [(n, ms, c) for n in (100, 300, 500) for ms in (128, 256, "auto") for c in ("auto", 0.05, 0.10)]


def r(x, d=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)


def cargar():
    from escudo.modelos.proveedores import cargar_datos
    c, ext, _, pyme, s, prov = cargar_datos()
    return c, prov.reset_index(), ext, pyme, s


def lift_futuro(ev: pd.DataFrame, sanciones: pd.DataFrame, corte: pd.Timestamp) -> dict:
    pob = ev[ev["nivel"] != "HISTORIAL_INSUFICIENTE"]
    futuros = set(sanciones.loc[sanciones["fecha"] > corte, "nit_proveedor"].dropna())
    y = pob["nit_proveedor"].isin(futuros)
    marcados = pob["nivel"].isin(["MEDIO", "ALTO"])
    base = y.mean()
    tasa = y[marcados].mean() if marcados.any() else 0.0
    return {"poblacion": int(len(pob)), "sancionados_despues_del_corte": int(y.sum()),
            "tasa_base": r(base, 5), "tasa_en_medio_alto": r(tasa, 5),
            "lift_medio_alto": r(tasa / base, 3) if base else None,
            "auc_proxy": r(roc_auc_score(y, pob["anomaly_score"])) if 0 < y.sum() < len(y) else None}


def segmentos(pyme: pd.Series) -> pd.Series:
    return pyme.map({True: "PYME", False: "NO_PYME"}).fillna("SIN_DATO")


def equidad(ev: pd.DataFrame, pyme: pd.Series, columna_percentil: str = "percentil", umbral: float = 0.95) -> dict:
    pob = ev[ev["nivel"] != "HISTORIAL_INSUFICIENTE"].assign(es_pyme=lambda d: d["nit_proveedor"].map(pyme))
    alto = pob[columna_percentil] >= umbral
    tp, tn = alto[pob["es_pyme"] == True].mean(), alto[pob["es_pyme"] == False].mean()  # noqa: E712
    return {"n_pyme": int((pob["es_pyme"] == True).sum()), "n_no_pyme": int((pob["es_pyme"] == False).sum()),  # noqa: E712
            "n_sin_dato": int(pob["es_pyme"].isna().sum()), "tasa_alto_pyme": r(tp), "tasa_alto_no_pyme": r(tn),
            "ratio_alto_pyme_vs_no_pyme": r(tp / tn, 3) if tn else None}


ESCENARIOS = {
    "empresa nueva con un contrato grande": lambda d: d.assign(
        antiguedad_dias=60, log_antiguedad_dias=np.log1p(60), valor_maximo=d["valor_maximo"] * 10,
        valor_total=d["valor_total"] + d["valor_maximo"] * 9, share_max_contrato=0.9),
    "todo su valor en una entidad y un contrato": lambda d: d.assign(hhi_entidades=1.0, n_entidades=1, share_max_contrato=0.95),
    "crecimiento súbito (×5 en 12 meses)": lambda d: d.assign(valor_total=d["valor_total"] * 5, prop_valor_ultimo_anio=0.95),
}


def validacion_sintetica(modelo: ModeloProveedores, X: pd.DataFrame, seg: pd.Series, pol: dict, n: int = 400) -> list[dict]:
    """ROTULADO: validación sintética. Perfiles de riesgo inyectados sobre proveedores reales con nivel BAJO."""
    base = modelo.evaluar(X, k_explicacion=0, segmento=seg)
    bajos = X[X["nit_proveedor"].isin(base.loc[base["nivel"] == "BAJO", "nit_proveedor"])]
    muestra = bajos.sample(min(n, len(bajos)), random_state=7)
    filas = [{"escenario": "sin modificar (proveedores BAJO)", "validacion": "sintética", "n": len(muestra),
              "medio_o_alto": 0.0, "alto": 0.0}]
    for nombre, f in ESCENARIOS.items():
        m = f(muestra.copy())
        m["log_valor_total"], m["log_valor_maximo"] = np.log1p(m["valor_total"]), np.log1p(m["valor_maximo"])
        ev = modelo.evaluar(m, k_explicacion=0, segmento=seg)
        filas.append({"escenario": nombre, "validacion": "sintética", "n": len(m),
                      "medio_o_alto": r(ev["nivel"].isin(["MEDIO", "ALTO"]).mean(), 3), "alto": r(ev["nivel"].eq("ALTO").mean(), 3)})
    return filas


def sensibilidad(X: pd.DataFrame, pol: dict, sanciones, corte, pyme) -> pd.DataFrame:
    filas, base_scores, base_top = [], None, None
    pob = X[X["n_contratos"] >= pol["min_contratos"]]
    for n, ms, c in [(300, "auto", "auto")] + [g for g in GRID if g != (300, "auto", "auto")]:
        m = ModeloProveedores.entrenar(X, "s", corte, pol, n_estimators=n, max_samples=ms, contamination=c)
        ev = m.evaluar(X, k_explicacion=0)
        s = ev.set_index("nit_proveedor").loc[pob["nit_proveedor"], "anomaly_score"]
        top = set(s.sort_values(ascending=False).head(max(1, int(len(s) * 0.05))).index)
        if base_scores is None:
            base_scores, base_top = s, top
        filas.append({"n_estimators": n, "max_samples": str(ms), "contamination": str(c),
                      "spearman_vs_base": r(spearmanr(s, base_scores).statistic, 4),
                      "jaccard_top5_vs_base": r(len(top & base_top) / len(top | base_top), 3),
                      "n_alto": int(ev["nivel"].eq("ALTO").sum()),
                      "ratio_alto_pyme_global": equidad(ev, pyme, "percentil_global")["ratio_alto_pyme_vs_no_pyme"]})
    return pd.DataFrame(filas)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--version", required=True)
    p.add_argument("--sobrescribir", action="store_true")
    p.add_argument("--publicar", action="store_true")
    a = p.parse_args()
    pol = politicas()["proveedor"]
    contratos, prov, ext, pyme, sanciones = cargar()

    # 1. Validación temporal (corte 2024-01-01) y 2. sensibilidad
    X_val = variables_a_fecha(contratos, CORTE_VALIDACION, ext)
    seg = segmentos(pyme)
    m_val = ModeloProveedores.entrenar(X_val, a.version, CORTE_VALIDACION, pol, segmento=seg)
    ev_val = m_val.evaluar(X_val, k_explicacion=0, segmento=seg)
    validacion = lift_futuro(ev_val, sanciones, CORTE_VALIDACION)
    pob_val = ev_val[ev_val["nivel"] != "HISTORIAL_INSUFICIENTE"]
    validacion["sancionados_alguna_vez_en_poblacion"] = int(pob_val["nit_proveedor"].isin(set(sanciones["nit_proveedor"])).sum())
    sens = sensibilidad(X_val, pol, sanciones, CORTE_VALIDACION, pyme)

    # 4. Modelo final
    corte_final = contratos["fecha_firma"].max()
    X = variables_a_fecha(contratos, corte_final, ext)
    modelo = ModeloProveedores.entrenar(X, a.version, corte_final, pol, segmento=seg)
    ev = modelo.evaluar(X, k_explicacion=pol["variables_explicacion"], segmento=seg)
    eq = {"sin_calibrar": equidad(ev, pyme, "percentil_global"), "calibrado_por_segmento": equidad(ev, pyme, "percentil")}
    sintetica = validacion_sintetica(modelo, X, seg, pol)
    sanc_previas = sanciones[sanciones["fecha"] <= corte_final].groupby("nit_proveedor").size()
    nombres = prov.set_index("nit_proveedor")["proveedor"]
    ev["sanciones_previas"] = ev["nit_proveedor"].map(sanc_previas).fillna(0).astype(int)
    ev["es_pyme"] = ev["nit_proveedor"].map(pyme)
    ev["rues_fuente"] = ev["nit_proveedor"].map(prov.set_index("nit_proveedor")["rues_fuente"]).fillna("NO CONSULTADO")
    niveles = ev["nivel"].value_counts().to_dict()

    # Resultados con NIT (uso interno / ClickHouse) y tabla publicable con huella SHA-256 (sin nombres)
    res = ev.assign(proveedor=ev["nit_proveedor"].map(nombres), version_modelo=a.version, fecha_corte=modelo.fecha_corte,
                    variables_atipicas=ev["variables_atipicas"].map(lambda x: json.dumps(x, ensure_ascii=False)))
    res.to_parquet(LIMPIO / "resultados_proveedores.parquet", index=False)
    pub = pd.DataFrame({
        "huella_nit": ev["nit_proveedor"].map(huella_nit), "n_contratos": ev["n_contratos"],
        "valor_total": ev["valor_total"].round(0), "antiguedad_dias": ev["antiguedad_dias"],
        "anomaly_score": ev["anomaly_score"].round(5), "percentil": ev["percentil"].round(4), "nivel": ev["nivel"],
        "variables_atipicas": res["variables_atipicas"], "explicacion": ev["explicacion"],
        "sanciones_previas": ev["sanciones_previas"], "rues_fuente": ev["rues_fuente"],
    })
    pub.to_csv(RAIZ / "data" / "referencia" / "proveedores_evaluados.csv", index=False)

    ejemplos = {}
    for nivel in ("BAJO", "ALTO", "HISTORIAL_INSUFICIENTE"):
        e = ev[ev["nivel"] == nivel]
        if len(e):
            fila = e.sort_values("anomaly_score", ascending=(nivel == "BAJO")).iloc[0]
            ejemplos[nivel] = {"n_contratos": int(fila["n_contratos"]), "percentil": r(fila["percentil"], 3),
                               "explicacion": fila["explicacion"]}
    resumen = {
        "modelo": NOMBRE, "version": a.version, "generado": str(date.today()), "fecha_corte": modelo.fecha_corte,
        "politica": pol, "variables": VARIABLES, "parametros": modelo.parametros,
        "n_referencia": modelo.n_referencia, "proveedores_evaluados": int(len(ev)), "niveles": niveles,
        "validacion_temporal": {"corte": str(CORTE_VALIDACION.date()), **validacion},
        "sensibilidad": json.loads(sens.to_json(orient="records")), "equidad": eq, "ejemplos": ejemplos,
        "validacion_sintetica": sintetica, "segmentos_calibrados": {k: len(v) for k, v in modelo.scores_segmento.items()},
    }
    (RAIZ / "data" / "referencia" / "modelo2_resumen.json").write_text(
        json.dumps(resumen, ensure_ascii=False, indent=1, default=str), encoding="utf-8")

    ficha = FichaModelo(
        nombre=NOMBRE, version=a.version, titulo="Proveedores con comportamiento contractual atípico (Isolation Forest)",
        descripcion=("Score de anomalía por proveedor con variables calculadas a una fecha de corte (sin fuga "
                     "temporal), percentil frente a la población de referencia y explicación en lenguaje claro."),
        tarea="anomaly-detection",
        metodologia=("Variables por NIT con contratos hasta la fecha de corte (SECOP emergencia nacional + Cali): "
                     "volumen, valores (log), entidades, categorías, HHI, contrato más grande, crecimiento reciente, "
                     "antigüedad observable (contratos, registro SECOP II, RUES) y contratación directa. StandardScaler + "
                     "IsolationForest; percentil del score; niveles por umbrales de config/policies.json. "
                     f"Proveedores con < {pol['min_contratos']} contratos: HISTORIAL_INSUFICIENTE."),
        variables=VARIABLES,
        metricas={**{f"val_{k}": v for k, v in validacion.items()}, "n_referencia": modelo.n_referencia,
                  **{f"sintetica_{x['escenario']}": x["medio_o_alto"] for x in sintetica},
                  **{f"nivel_{k}": v for k, v in niveles.items()},
                  "sensibilidad_spearman_min": r(sens["spearman_vs_base"].min(), 4),
                  "sensibilidad_jaccard_top5_min": r(sens["jaccard_top5_vs_base"].min(), 3)},
        parametros={**modelo.parametros, "fecha_corte": modelo.fecha_corte, **pol},
        datos=[{"nombre": "contratos_secop.parquet", "fuente": "SECOP I/II (Croma + datos.gov.co Cali)",
                "filas": len(contratos), "sha256": sha256_archivo(LIMPIO / "contratos_secop.parquet")},
               {"nombre": "sanciones_secop.parquet", "fuente": "SECOP sanciones (solo validación)",
                "sha256": sha256_archivo(LIMPIO / "sanciones_secop.parquet")}],
        equidad={**{f"sin_calibrar_{k}": v for k, v in eq["sin_calibrar"].items()},
                 **{f"calibrado_{k}": v for k, v in eq["calibrado_por_segmento"].items()}},
        limitaciones=[
            "Sin etiquetas de irregularidad: las sanciones posteriores son un proxy débil y escaso.",
            "Muestra de contratos de emergencia (palabras clave) + Cali: no es el universo SECOP de cada proveedor.",
            "Un nivel ALTO significa 'merece revisión', nunca evidencia de fraude.",
            "Antigüedad observable: primer contrato, registro SECOP II o RUES (este último solo para una muestra).",
        ],
    )
    carpeta = guardar_modelo(modelo, ficha, sobrescribir=a.sobrescribir)
    escribir_reporte(resumen, sens)
    print("Validación temporal:", validacion)
    print("Niveles:", niveles, "| Equidad:", eq)
    print("Validación sintética:", sintetica)
    print(sens.to_string(index=False))
    print(f"✔ Modelo en {carpeta} · reporte docs/modelo2_proveedores.md")
    if a.publicar:
        print("✔ Publicado:", publicar_modelo(NOMBRE, a.version))


def escribir_reporte(res: dict, sens: pd.DataFrame) -> None:
    v, eq = res["validacion_temporal"], res["equidad"]
    ej = "\n".join(f"- **{k}** ({e['n_contratos']} contratos): {e['explicacion']}" for k, e in res["ejemplos"].items())
    md = f"""# Modelo 2 · Proveedores con comportamiento atípico (`{res['version']}`)

_Generado por `python -m scripts.entrenar_proveedores` el {res['generado']}. Fecha de corte de los datos: {res['fecha_corte']}._

## Método
- Variables por NIT **con fecha de corte** (solo contratos firmados hasta esa fecha): {", ".join(f"`{x}`" for x in res['variables'])}.
- Isolation Forest ({res['parametros']['n_estimators']} árboles, `max_samples={res['parametros']['max_samples']}`) sobre variables
  estandarizadas; el score se convierte a **percentil** frente a {res['n_referencia']:,} proveedores de referencia.
- Niveles: ALTO ≥ P{res['politica']['percentil_alto'] * 100:.0f}, MEDIO ≥ P{res['politica']['percentil_medio'] * 100:.0f}, BAJO el resto;
  **HISTORIAL_INSUFICIENTE** si hay menos de {res['politica']['min_contratos']} contratos (no se inventa score).
- Explicación: las {res['politica']['variables_explicacion']} variables más extremas en la dirección de riesgo, en lenguaje claro.
- La condición de PYME **no** es variable del modelo; se usa solo para medir equidad.

## Resultado ({res['proveedores_evaluados']:,} proveedores)
{json.dumps(res['niveles'], ensure_ascii=False)}

**Ejemplos:**
{ej}

## Validación con sanciones (proxy, sin fuga temporal)
Corte {v['corte']}: de {v['poblacion']:,} proveedores con historial suficiente, {v['sancionados_alguna_vez_en_poblacion']} tienen
alguna sanción SECOP y {v['sancionados_despues_del_corte']} fueron sancionados después del corte. **No hay casos suficientes
para medir desempeño con sanciones**; no se reporta lift ni AUC.

## Validación sintética (rotulada: NO es desempeño real)
Proveedores reales con nivel BAJO a los que se les inyecta un perfil de riesgo típico; se mide qué fracción pasa a
MEDIO o ALTO.

{pd.DataFrame(res['validacion_sintetica']).to_markdown(index=False)}

## Prueba de sensibilidad (corte {v['corte']})
`contamination` no cambia el score (solo el umbral interno de IsolationForest, que aquí no se usa: los niveles salen del
percentil), por eso su Spearman es 1. Se elige la configuración base si el ranking es estable.

{sens.to_markdown(index=False)}

## Equidad
Sin calibrar, el modelo asignaba nivel ALTO a las PYME con más frecuencia (razón
{eq['sin_calibrar']['ratio_alto_pyme_vs_no_pyme']}). Medida: el percentil se calibra **dentro de cada segmento** (PYME con PYME,
no PYME con no PYME; segmentos con referencia: {json.dumps(res['segmentos_calibrados'], ensure_ascii=False)}). La condición de
PYME no entra al modelo. Razón calibrada: **{eq['calibrado_por_segmento']['ratio_alto_pyme_vs_no_pyme']}**.

- Sin calibrar: {json.dumps(eq['sin_calibrar'], ensure_ascii=False)}
- Calibrado: {json.dumps(eq['calibrado_por_segmento'], ensure_ascii=False)}

## Limitaciones
- Sin etiquetas de irregularidad; las sanciones son un proxy débil y escaso.
- Muestra de contratos de emergencia + Cali, no el universo SECOP de cada proveedor.
- ALTO = merece revisión; nunca evidencia de fraude.
"""
    (RAIZ / "docs" / "modelo2_proveedores.md").write_text(md, encoding="utf-8")


if __name__ == "__main__":
    main()
