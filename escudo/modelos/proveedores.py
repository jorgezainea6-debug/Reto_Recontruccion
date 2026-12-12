"""Modelo 2 — Proveedores con comportamiento contractual atípico (Isolation Forest).

Variables por NIT calculadas con FECHA DE CORTE: solo contratos firmados hasta esa fecha
(sin información posterior → sin fuga temporal):
  n_contratos, valor total / mediano / máximo (log, pesos constantes), entidades distintas,
  categorías UNSPSC, HHI de concentración por entidad, participación del contrato más grande,
  crecimiento reciente (valor de los últimos 12 meses / total), antigüedad observable,
  proporción de contratación directa.

Score → percentil frente a la población de referencia → nivel BAJO / MEDIO / ALTO.
Explicación: las variables más extremas (percentil en la dirección de riesgo) en lenguaje claro.
Proveedor con < min_contratos: HISTORIAL_INSUFICIENTE, sin score.

La condición de PYME NO es variable del modelo. Para no castigar a los pequeños proveedores, el
PERCENTIL se calibra dentro de su segmento (PYME con PYME, no PYME con no PYME) cuando el segmento
tiene al menos MIN_SEGMENTO proveedores de referencia; si no, se usa la población completa.
Entorno local (pandas/scikit-learn). La API usa la tabla precalculada (escudo.modelos.evaluacion).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

MIN_SEGMENTO = 100
VARIABLES = [
    "n_contratos", "log_valor_total", "log_valor_mediano", "log_valor_maximo", "n_entidades", "n_categorias",
    "hhi_entidades", "share_max_contrato", "prop_valor_ultimo_anio", "log_antiguedad_dias", "prop_directa",
]
# Dirección de riesgo: +1 = valores altos son atípicos-riesgosos; -1 = valores bajos
DIRECCION = {
    "n_contratos": +1, "log_valor_total": +1, "log_valor_mediano": +1, "log_valor_maximo": +1,
    "n_entidades": +1, "n_categorias": +1, "hhi_entidades": +1, "share_max_contrato": +1,
    "prop_valor_ultimo_anio": +1, "log_antiguedad_dias": -1, "prop_directa": +1,
}


def _cop(v: float) -> str:
    return "$" + f"{v:,.0f}".replace(",", ".")


def texto_variable(var: str, fila: pd.Series, pct: float) -> str:
    """Frase en lenguaje claro para una variable atípica."""
    p = f"{min(pct, 0.99):.0%}"
    meses = fila["antiguedad_dias"] / 30.4
    return {
        "n_contratos": f"{fila['n_contratos']:.0f} contratos, más que el {p} de los proveedores",
        "log_valor_total": f"valor contratado total de {_cop(fila['valor_total'])}, mayor que el {p} de los proveedores",
        "log_valor_mediano": f"valor típico por contrato de {_cop(fila['valor_mediano'])}, mayor que el {p}",
        "log_valor_maximo": f"un contrato de {_cop(fila['valor_maximo'])}, mayor que el {p} de los máximos",
        "n_entidades": f"contrata con {fila['n_entidades']:.0f} entidades distintas",
        "n_categorias": f"vende en {fila['n_categorias']:.0f} categorías UNSPSC distintas",
        "hhi_entidades": f"concentra su valor en pocas entidades (índice HHI {fila['hhi_entidades']:.2f})",
        "share_max_contrato": f"{fila['share_max_contrato']:.0%} de su valor en un solo contrato",
        "prop_valor_ultimo_anio": f"{fila['prop_valor_ultimo_anio']:.0%} de su valor contratado en los últimos 12 meses",
        "log_antiguedad_dias": (f"empresa con {meses:.0f} meses de historia observable" if meses < 24
                                else f"empresa con {meses / 12:.1f} años de historia observable"),
        "prop_directa": f"{fila['prop_directa']:.0%} de sus contratos por contratación directa",
    }[var]


# ---------------------------------------------------------------------------- variables
def variables_a_fecha(contratos: pd.DataFrame, fecha_corte: pd.Timestamp,
                      antiguedad_externa: pd.Series | None = None) -> pd.DataFrame:
    """Variables por NIT usando SOLO contratos firmados hasta `fecha_corte`.

    contratos: esquema de data/processed/limpio/contratos_secop.parquet.
    antiguedad_externa: fecha más antigua conocida por NIT (registro SECOP II / RUES); se usa solo si ≤ corte.
    """
    corte = pd.Timestamp(fecha_corte)
    c = contratos[(contratos["fecha_firma"] <= corte) & contratos["nit_proveedor"].notna()
                  & ~contratos["posible_duplicado"].astype(bool)].copy()
    c["valor_real"] = pd.to_numeric(c["valor_real"], errors="coerce")
    c = c[c["valor_real"] > 0]
    if c.empty:
        return pd.DataFrame(columns=["nit_proveedor", *VARIABLES])
    g = c.groupby("nit_proveedor")
    por_entidad = c.groupby(["nit_proveedor", "entidad_nit"])["valor_real"].sum()
    shares = por_entidad / por_entidad.groupby(level=0).transform("sum")
    total = g["valor_real"].sum()
    reciente = c[c["fecha_firma"] > corte - pd.Timedelta(days=365)].groupby("nit_proveedor")["valor_real"].sum()
    primera = g["fecha_firma"].min()
    if antiguedad_externa is not None:
        ext = antiguedad_externa[antiguedad_externa <= corte]
        primera = pd.concat([primera, ext.reindex(primera.index)], axis=1).min(axis=1)
    df = pd.DataFrame({
        "n_contratos": g.size(),
        "valor_total": total,
        "valor_mediano": g["valor_real"].median(),
        "valor_maximo": g["valor_real"].max(),
        "n_entidades": g["entidad_nit"].nunique(),
        "n_categorias": g["unspsc_familia"].nunique(),
        "hhi_entidades": (shares ** 2).groupby(level=0).sum(),
        "share_max_contrato": g["valor_real"].max() / total,
        "prop_valor_ultimo_anio": (reciente.reindex(total.index).fillna(0) / total),
        "antiguedad_dias": (corte - primera).dt.days.clip(lower=0),
        "prop_directa": g["modalidad"].apply(lambda s: (s == "CONTRATACION_DIRECTA").mean()),
        "primer_contrato": g["fecha_firma"].min(),
    })
    df["log_valor_total"] = np.log1p(df["valor_total"])
    df["log_valor_mediano"] = np.log1p(df["valor_mediano"])
    df["log_valor_maximo"] = np.log1p(df["valor_maximo"])
    df["log_antiguedad_dias"] = np.log1p(df["antiguedad_dias"])
    return df.reset_index()


# ---------------------------------------------------------------------------- modelo
@dataclass
class ModeloProveedores:
    version: str
    fecha_corte: str
    min_contratos: int
    percentil_medio: float
    percentil_alto: float
    parametros: dict
    pipeline: Pipeline | None = None
    scores_referencia: np.ndarray = field(default_factory=lambda: np.array([]))
    scores_segmento: dict[str, np.ndarray] = field(default_factory=dict)
    distribuciones: dict[str, np.ndarray] = field(default_factory=dict)   # valores ordenados por variable

    @classmethod
    def entrenar(cls, variables: pd.DataFrame, version: str, fecha_corte, politica: dict,
                 n_estimators: int = 300, max_samples="auto", contamination="auto", semilla: int = 42,
                 segmento: pd.Series | None = None) -> "ModeloProveedores":
        """`segmento`: Serie NIT → 'PYME' | 'NO_PYME' | 'SIN_DATO' (solo para calibrar el percentil)."""
        pob = variables[variables["n_contratos"] >= politica["min_contratos"]]
        params = {"n_estimators": n_estimators, "max_samples": max_samples, "contamination": contamination,
                  "random_state": semilla}
        pipe = Pipeline([("escala", StandardScaler()), ("iforest", IsolationForest(**params))]).fit(pob[VARIABLES])
        scores = -pipe.score_samples(pob[VARIABLES])
        por_segmento = {}
        if segmento is not None:
            seg = pob["nit_proveedor"].map(segmento).fillna("SIN_DATO").to_numpy()
            por_segmento = {g: np.sort(scores[seg == g]) for g in np.unique(seg) if (seg == g).sum() >= MIN_SEGMENTO}
        return cls(
            scores_segmento=por_segmento,
            version=version, fecha_corte=str(pd.Timestamp(fecha_corte).date()),
            min_contratos=politica["min_contratos"], percentil_medio=politica["percentil_medio"],
            percentil_alto=politica["percentil_alto"], parametros=params, pipeline=pipe,
            scores_referencia=np.sort(scores),
            distribuciones={v: np.sort(pob[v].to_numpy(dtype=float)) for v in VARIABLES},
        )

    @property
    def n_referencia(self) -> int:
        return int(len(self.scores_referencia))

    def _percentil(self, valores: np.ndarray, ordenados: np.ndarray) -> np.ndarray:
        """Percentil con rango medio en empates (un valor muy común no se considera extremo)."""
        izq = np.searchsorted(ordenados, valores, side="left")
        der = np.searchsorted(ordenados, valores, side="right")
        return (izq + der) / 2 / len(ordenados)

    def evaluar(self, variables: pd.DataFrame, k_explicacion: int = 3,
                segmento: pd.Series | None = None) -> pd.DataFrame:
        """Score, percentil, nivel y explicación para cada fila de `variables` (salida de variables_a_fecha).

        `segmento` (NIT → PYME/NO_PYME/SIN_DATO) calibra el percentil dentro del segmento si existe referencia.
        """
        out = variables.copy()
        suf = out["n_contratos"] >= self.min_contratos
        out["anomaly_score"] = np.nan
        out["percentil_global"] = np.nan
        out["percentil"] = np.nan
        out["segmento"] = (out["nit_proveedor"].map(segmento) if segmento is not None else pd.Series(None, index=out.index)).fillna("SIN_DATO")
        if suf.any():
            s = -self.pipeline.score_samples(out.loc[suf, VARIABLES])
            out.loc[suf, "anomaly_score"] = s
            out.loc[suf, "percentil_global"] = self._percentil(s, self.scores_referencia)
            segs = out.loc[suf, "segmento"].to_numpy()
            pct = np.array([self._percentil(np.array([x]), self.scores_segmento.get(g, self.scores_referencia))[0]
                            for x, g in zip(s, segs)])
            out.loc[suf, "percentil"] = pct
        out["nivel"] = np.select(
            [~suf, out["percentil"] >= self.percentil_alto, out["percentil"] >= self.percentil_medio],
            ["HISTORIAL_INSUFICIENTE", "ALTO", "MEDIO"], default="BAJO")
        riesgo = pd.DataFrame({v: self._percentil(out[v].to_numpy(dtype=float), self.distribuciones[v])
                               for v in VARIABLES}, index=out.index)
        for v in VARIABLES:
            if DIRECCION[v] < 0:
                riesgo[v] = 1 - riesgo[v]
        explicaciones, atipicas = [], []
        for i, fila in out.iterrows():
            if not suf.loc[i]:
                atipicas.append([])
                explicaciones.append(
                    f"Solo {fila['n_contratos']:.0f} contrato(s) observado(s) hasta {self.fecha_corte}: no se calcula score "
                    f"(mínimo {self.min_contratos}). La decisión queda en la validación documental.")
                continue
            top = riesgo.loc[i].sort_values(ascending=False).head(k_explicacion)
            items = [{"variable": v, "percentil_riesgo": round(float(p), 3), "texto": texto_variable(v, fila, p)}
                     for v, p in top.items() if p >= 0.80]
            atipicas.append(items)
            ref_seg = self.scores_segmento.get(fila["segmento"])
            grupo = ({"PYME": "PYME", "NO_PYME": "no PYME"}.get(fila["segmento"], "") + " ") if ref_seg is not None else ""
            n_ref = len(ref_seg) if ref_seg is not None else self.n_referencia
            base = (f"Score de anomalía en el percentil {min(fila['percentil'], 0.99):.0%} frente a {n_ref:,} "
                    f"proveedores {grupo}de referencia.").replace(",", ".").replace("  ", " ")
            if fila["nivel"] == "BAJO":
                explicaciones.append(f"{base} Comportamiento contractual dentro de lo habitual.")
                continue
            razones = ("; ".join(x["texto"] for x in items)) if items else "combinación inusual de variables, sin una extrema"
            explicaciones.append(f"{base} Rasgos más inusuales: {razones}. Merece revisión; no es evidencia de irregularidad.")
        out["variables_atipicas"] = atipicas
        out["explicacion"] = explicaciones
        return out


# ---------------------------------------------------------------------------- datos y evaluación histórica
def cargar_datos():
    """Contratos limpios, antigüedad externa por NIT, segmento PYME y sanciones (data/processed/limpio)."""
    from escudo.config import DIR_DATOS_PROC

    limpio = DIR_DATOS_PROC / "limpio"
    c = pd.read_parquet(limpio / "contratos_secop.parquet")
    c["fecha_firma"] = pd.to_datetime(c["fecha_firma"])
    prov = pd.read_parquet(limpio / "proveedores.parquet").drop_duplicates("nit_proveedor").set_index("nit_proveedor")
    ext = pd.concat([pd.to_datetime(prov["fecha_registro_secop"], errors="coerce"),
                     pd.to_datetime(prov["rues_fecha_matricula"], errors="coerce")], axis=1).min(axis=1).dropna()
    pyme = prov["es_pyme"].combine_first(prov["es_pyme_secop"])
    segmento = pyme.map({True: "PYME", False: "NO_PYME"}).fillna("SIN_DATO")
    s = pd.read_parquet(limpio / "sanciones_secop.parquet")
    s["fecha"] = pd.to_datetime(s["fecha_firmeza"]).fillna(pd.to_datetime(s["fecha_publicacion"]))
    return c, ext, segmento, pyme, s, prov


def evaluar_en_fecha(nit_base: str, fecha_corte, politica: dict) -> dict | None:
    """Evaluación histórica sin fuga: variables, población de referencia y modelo con datos hasta `fecha_corte`."""
    c, ext, segmento, _, sanciones, prov = cargar_datos()
    corte = pd.Timestamp(fecha_corte)
    X = variables_a_fecha(c, corte, ext)
    fila = X[X["nit_proveedor"] == nit_base]
    if fila.empty:
        return None
    if (X["n_contratos"] >= politica["min_contratos"]).sum() < 50:
        ev = fila.assign(anomaly_score=np.nan, percentil=np.nan, nivel="HISTORIAL_INSUFICIENTE",
                         variables_atipicas=[[]], segmento=None,
                         explicacion=f"Muy pocos proveedores con historial antes de {corte.date()} para calcular un score.")
    else:
        m = ModeloProveedores.entrenar(X, "historico", corte, politica, segmento=segmento)
        ev = m.evaluar(fila, k_explicacion=politica["variables_explicacion"], segmento=segmento)
    r = ev.iloc[0].to_dict()
    r["sanciones_previas"] = int(((sanciones["nit_proveedor"] == nit_base) & (sanciones["fecha"] <= corte)).sum())
    r["rues_fuente"] = prov["rues_fuente"].get(nit_base, "NO CONSULTADO") if "rues_fuente" in prov else "NO CONSULTADO"
    return r
