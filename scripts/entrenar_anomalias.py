"""Modelo 2 — Anomalías de proveedores (línea base) · entrenar, versionar y publicar.

Datos: contratos SECOP de emergencia + sanciones (vía Croma, scripts/descargar_croma.py).
Método: variables agregadas por proveedor → StandardScaler → IsolationForest.
Score: percentil del puntaje de anomalía (0..1). Alerta si score ≥ UMBRAL_ALERTA.

Validación (no supervisada, por proxy):
  - Las sanciones SECOP NO se usan como variable; se usan para medir si los proveedores
    sancionados aparecen sobrerrepresentados entre los anómalos (lift, AUC).
Equidad:
  - La condición de PYME NO se usa como variable; se mide la tasa de alerta PYME vs. no PYME.

Uso:
    python -m scripts.entrenar_anomalias --version v0.1.0              # entrena y guarda local
    python -m scripts.entrenar_anomalias --version v0.1.0 --publicar   # además sube a Hugging Face
"""

from __future__ import annotations

import argparse
import re

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from escudo.config import DIR_DATOS_PROC
from escudo.modelos.registro import FichaModelo, guardar_modelo, publicar_modelo, sha256_archivo

NOMBRE = "anomalias-proveedores"
UMBRAL_ALERTA = 0.95
SEMILLA = 42
CONTRATOS = DIR_DATOS_PROC / "secop_contratos_emergencia.csv"
SANCIONES = DIR_DATOS_PROC / "secop_sanciones.csv"

VARIABLES = [
    "n_contratos",
    "log_valor_total",
    "log_valor_mediano",
    "prop_contratacion_directa",
    "prop_con_adiciones",
    "ratio_adiciones",
    "n_entidades",
    "n_departamentos",
    "concentracion_entidad",
    "log_duracion_mediana",
    "prop_urgencia",
]


def solo_digitos(s: object) -> str:
    return re.sub(r"\D", "", str(s or ""))


def variables_por_proveedor(c: pd.DataFrame) -> pd.DataFrame:
    c = c.copy()
    c["nit"] = c["provider_document"].map(solo_digitos)
    c = c[c["nit"].str.len() >= 5]
    for col in ("value", "additions_value", "duration_days"):
        c[col] = pd.to_numeric(c[col], errors="coerce").fillna(0).clip(lower=0)
    c = c[c["value"] > 0]
    c["directa"] = c["modality"].fillna("").str.contains("directa", case=False)
    c["adicion"] = c["additions_value"] > 0
    texto = (c["modality_justification"].fillna("") + " " + c["consultas"].fillna("")).str.lower()
    c["urgencia"] = texto.str.contains("urgencia")

    g = c.groupby("nit")
    valor_por_entidad = c.groupby(["nit", "entity_nit"])["value"].sum()
    concentracion = (valor_por_entidad / valor_por_entidad.groupby(level=0).transform("sum")).groupby(level=0).max()

    df = pd.DataFrame({
        "proveedor": g["provider"].first(),
        "es_pyme": g["provider_is_sme"].first().astype(str).str.lower().map({"true": True, "false": False}),
        "n_contratos": g.size(),
        "log_valor_total": np.log1p(g["value"].sum()),
        "log_valor_mediano": np.log1p(g["value"].median()),
        "prop_contratacion_directa": g["directa"].mean(),
        "prop_con_adiciones": g["adicion"].mean(),
        "ratio_adiciones": (g["additions_value"].sum() / g["value"].sum()).clip(upper=5),
        "n_entidades": g["entity_nit"].nunique(),
        "n_departamentos": g["entity_department"].nunique(),
        "concentracion_entidad": concentracion,
        "log_duracion_mediana": np.log1p(g["duration_days"].median()),
        "prop_urgencia": g["urgencia"].mean(),
    })
    return df.fillna({v: 0 for v in VARIABLES})


def nits_sancionados() -> set[str]:
    s = pd.read_csv(SANCIONES, dtype=str)
    nits = {solo_digitos(x) for x in s["provider_document"].dropna()}
    # SECOP imprime el NIT con o sin dígito de verificación: se aceptan ambas formas
    return {n for n in nits if len(n) >= 5} | {n[:-1] for n in nits if len(n) == 10}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--version", required=True, help="vX.Y.Z")
    p.add_argument("--contaminacion", type=float, default=0.05)
    p.add_argument("--publicar", action="store_true", help="Subir a Hugging Face Hub")
    p.add_argument("--sobrescribir", action="store_true", help="Reemplazar copia local de la misma versión")
    args = p.parse_args()

    contratos = pd.read_csv(CONTRATOS, dtype=str)
    X = variables_por_proveedor(contratos)

    params = {"n_estimators": 300, "contamination": args.contaminacion, "max_samples": "auto",
              "random_state": SEMILLA}
    modelo = Pipeline([("escala", StandardScaler()), ("iforest", IsolationForest(**params))])
    modelo.fit(X[VARIABLES])

    crudo = -modelo.score_samples(X[VARIABLES])                # mayor = más anómalo
    X["score_anomalia"] = pd.Series(crudo, index=X.index).rank(pct=True).round(4)
    X["alerta"] = X["score_anomalia"] >= UMBRAL_ALERTA

    # --- validación por proxy con sanciones
    sancion = X.index.to_series().isin(nits_sancionados())
    tasa_base = sancion.mean()
    tasa_alerta = sancion[X["alerta"]].mean() if X["alerta"].any() else 0.0
    metricas = {
        "n_proveedores": int(len(X)),
        "n_contratos": int(len(contratos)),
        "n_alertas": int(X["alerta"].sum()),
        "tasa_alerta": round(float(X["alerta"].mean()), 4),
        "proveedores_sancionados": int(sancion.sum()),
        "tasa_sancion_base": round(float(tasa_base), 5),
        "tasa_sancion_en_alertas": round(float(tasa_alerta), 5),
        "lift_sanciones": round(float(tasa_alerta / tasa_base), 3) if tasa_base else None,
        "auc_sanciones_proxy": round(float(roc_auc_score(sancion, crudo)), 4) if 0 < sancion.sum() < len(X) else None,
    }

    # --- equidad: tasa de alerta PYME vs. no PYME (ratio > 1 = PYME más señaladas)
    pyme = X[X["es_pyme"] == True]["alerta"].mean()        # noqa: E712
    no_pyme = X[X["es_pyme"] == False]["alerta"].mean()    # noqa: E712
    equidad = {
        "proveedores_pyme": int((X["es_pyme"] == True).sum()),          # noqa: E712
        "proveedores_no_pyme": int((X["es_pyme"] == False).sum()),      # noqa: E712
        "tasa_alerta_pyme": round(float(pyme), 4) if pd.notna(pyme) else None,
        "tasa_alerta_no_pyme": round(float(no_pyme), 4) if pd.notna(no_pyme) else None,
        "ratio_alerta_pyme_vs_no_pyme": round(float(pyme / no_pyme), 3) if no_pyme and pd.notna(pyme) else None,
    }

    ficha = FichaModelo(
        nombre=NOMBRE,
        version=args.version,
        titulo="Anomalías de proveedores (línea base IsolationForest)",
        descripcion=(
            "Detecta proveedores con comportamiento contractual atípico en compras de emergencia "
            "(SECOP I/II) a partir de variables agregadas por proveedor."
        ),
        tarea="anomaly-detection",
        metodologia=(
            "1. Contratos SECOP de emergencia (búsquedas de texto: ayuda humanitaria, kits, urgencia "
            "manifiesta, calamidad pública…) agregados por NIT del proveedor.\n"
            "2. Variables de volumen, modalidad, adiciones, diversificación y urgencia (logaritmos para montos).\n"
            "3. StandardScaler + IsolationForest; el score es el percentil del puntaje de anomalía.\n"
            f"4. Alerta si score ≥ {UMBRAL_ALERTA} (eleva la asignación a REVISION en el motor).\n"
            "5. Validación por proxy contra sanciones SECOP (no usadas como variable) y control de equidad PYME."
        ),
        variables=VARIABLES,
        metricas=metricas,
        parametros={**params, "umbral_alerta": UMBRAL_ALERTA, "score": "percentil(-score_samples)"},
        datos=[
            {"nombre": CONTRATOS.name, "fuente": "SECOP I/II vía Croma", "filas": len(contratos),
             "sha256": sha256_archivo(CONTRATOS)},
            {"nombre": SANCIONES.name, "fuente": "SECOP sanciones vía Croma (solo validación)",
             "sha256": sha256_archivo(SANCIONES)},
        ],
        equidad=equidad,
        limitaciones=[
            "Muestra sesgada por búsquedas de texto: no incluye todos los contratos de cada proveedor.",
            "Sin etiquetas reales de irregularidad: las sanciones son un proxy débil e incompleto.",
            "Un score alto NO es evidencia de irregularidad; solo prioriza revisión humana.",
            "Proveedores con pocos contratos tienen variables inestables.",
            "Las modalidades de SECOP I y II no están homologadas (se usa coincidencia por texto 'directa').",
        ],
    )
    carpeta = guardar_modelo(modelo, ficha, sobrescribir=args.sobrescribir)
    salida = DIR_DATOS_PROC / f"scores_{NOMBRE}_{args.version}.csv"
    X.reset_index().to_csv(salida, index=False)

    print(f"✔ Modelo guardado en {carpeta}")
    print(f"✔ Scores por proveedor en {salida}")
    print("Métricas:", metricas)
    print("Equidad:", equidad)
    if args.publicar:
        print("✔ Publicado:", publicar_modelo(NOMBRE, args.version))


if __name__ == "__main__":
    main()
