"""Modelo 1 — Detección de sobrecostos (IQR jerárquico + Gradient Boosting cuantílico).

Método principal (IQR)
    Para cada grupo comparable (producto normalizado × ítem de catálogo o mercado abierto ×
    unidad de comparación) se calcula, sobre precios por unidad base en pesos constantes
    (IPC), mediana, Q1, Q3, P95 e IQR. Límite superior = Q3 + 1,5 × IQR.
    La referencia es JERÁRQUICA: se usa la de Cali si hay ≥ min_obs compras comparables;
    si no, la del Valle del Cauca; si no, la nacional. El nivel usado queda registrado.

Extensión (Gradient Boosting, pérdida cuantílica)
    HistGradientBoostingRegressor sobre log(precio real) estima los cuantiles 0,05 / 0,50 / 0,95
    según producto, grupo, unidad, rubro, departamento, fecha y cantidad. Solo se entrena si hay
    datos suficientes (MIN_FILAS_GB). Precio > P95 estimado = alerta GB.

Regla de decisión
    alerta = alerta IQR (método principal y explicable). La alerta GB es complementaria;
    `consenso` = ambas. Una alerta solo eleva la asignación a REVISION (nunca bloquea).

Este módulo usa pandas/scikit-learn (entorno local). La API de Vercel usa solo la tabla de
referencias con `escudo.modelos.sobrecostos.evaluar_precio` (Python puro).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OrdinalEncoder

from escudo.modelos.sobrecostos import ReferenciaPrecio, referencia_precios

LLAVE = ["producto_normalizado", "grupo_comparacion", "unidad_comparacion"]
NIVELES = [("municipio", "cod_dane"), ("departamento", "cod_departamento"), ("nacional", None)]
CUANTILES = (0.05, 0.50, 0.95)
MIN_FILAS_GB = 5_000
VAR_CATEGORICAS = ["producto_normalizado", "grupo_comparacion", "unidad_comparacion", "rubro",
                   "cod_departamento", "regla_presentacion"]
VAR_NUMERICAS = ["anio_decimal", "log_cantidad", "es_municipio_foco"]


def filas_validas(df: pd.DataFrame) -> pd.DataFrame:
    """Observaciones aptas para referencia: precio real positivo y sin posible error de unidad."""
    ok = df["valido_para_referencia"].astype(bool) & ~df["posible_error_unidad"].astype(bool)
    return df[ok & (df["precio_base_real"] > 0)]


def variables_gb(df: pd.DataFrame, municipio_foco: str) -> pd.DataFrame:
    x = df[VAR_CATEGORICAS].astype(str).copy()
    f = pd.to_datetime(df["fecha"])
    x["anio_decimal"] = f.dt.year + (f.dt.dayofyear - 1) / 365.25
    x["log_cantidad"] = np.log1p(pd.to_numeric(df["cantidad"], errors="coerce").fillna(1).clip(lower=0))
    x["es_municipio_foco"] = (df["cod_dane"] == municipio_foco).astype(int)
    return x


def _nuevo_gb(alpha: float) -> Pipeline:
    pre = ColumnTransformer(
        [("cat", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1,
                                encoded_missing_value=-1), VAR_CATEGORICAS)],
        remainder="passthrough",
    )
    gb = HistGradientBoostingRegressor(
        loss="quantile", quantile=alpha, learning_rate=0.05, max_iter=400, max_leaf_nodes=31,
        min_samples_leaf=30, l2_regularization=1.0, categorical_features=list(range(len(VAR_CATEGORICAS))),
        random_state=42,
    )
    return Pipeline([("pre", pre), ("gb", gb)])


@dataclass
class ModeloSobrecostos:
    version: str
    municipio_foco: str
    departamento_foco: str
    min_obs: int
    referencias: dict[tuple, ReferenciaPrecio] = field(default_factory=dict)
    gb: dict[float, Pipeline] = field(default_factory=dict)
    fecha_corte: str | None = None
    n_entrenamiento: int = 0

    # ------------------------------------------------------------------ entrenamiento
    @classmethod
    def entrenar(cls, df: pd.DataFrame, version: str, municipio_foco: str = "76001",
                 departamento_foco: str = "76", min_obs: int = 8, con_gb: bool = True) -> "ModeloSobrecostos":
        v = filas_validas(df)
        m = cls(version=version, municipio_foco=municipio_foco, departamento_foco=departamento_foco,
                min_obs=min_obs, fecha_corte=str(pd.to_datetime(v["fecha"]).max().date()), n_entrenamiento=len(v))
        for nivel, col in NIVELES:
            grupos = v.groupby(LLAVE + ([col] if col else []))
            for clave, g in grupos:
                if len(g) < min_obs:
                    continue
                ref = referencia_precios(g["precio_base_real"])
                if ref is None:
                    continue
                valor_nivel = clave[-1] if col else "CO"
                m.referencias[(nivel, valor_nivel, *clave[:3])] = ref
        if con_gb and len(v) >= MIN_FILAS_GB:
            x, y = variables_gb(v, municipio_foco), np.log(v["precio_base_real"].to_numpy())
            m.gb = {a: _nuevo_gb(a).fit(x, y) for a in CUANTILES}
        return m

    # ------------------------------------------------------------------ evaluación
    def referencia(self, producto: str, grupo: str, unidad: str, cod_dane: str | None,
                   cod_departamento: str | None, min_n: int = 0) -> tuple[str | None, ReferenciaPrecio | None]:
        """Referencia más local con al menos `min_n` observaciones (regla de evidencia)."""
        for nivel, valor in (("municipio", cod_dane), ("departamento", cod_departamento), ("nacional", "CO")):
            ref = self.referencias.get((nivel, valor, producto, grupo, unidad))
            if ref is not None and ref.n >= min_n:
                return nivel, ref
        return None, None

    def evaluar(self, df: pd.DataFrame, politica: dict | None = None) -> pd.DataFrame:
        """Agrega columnas de evaluación (incluido `estado` según config/policies.json)."""
        from escudo.modelos.evaluacion import efecto_motor, estado_precio, politicas

        pol = politica or politicas()
        min_n = pol["precio"]["min_observaciones"]
        out = df.copy()
        refs = [self.referencia(p, g, u, c, d, min_n) for p, g, u, c, d in zip(
            out["producto_normalizado"], out["grupo_comparacion"], out["unidad_comparacion"],
            out["cod_dane"], out["cod_departamento"])]
        out["nivel_referencia"] = [n for n, _ in refs]
        out["n_referencia"] = [r.n if r else np.nan for _, r in refs]
        out["mediana_ref"] = [r.mediana if r else np.nan for _, r in refs]
        out["q3_ref"] = [r.q3 if r else np.nan for _, r in refs]
        out["limite_iqr"] = [r.limite_superior if r else np.nan for _, r in refs]
        precio = out["precio_base_real"]
        out["alerta_iqr"] = (precio > out["limite_iqr"]).fillna(False) & out["limite_iqr"].notna()
        out["sobrecosto_vs_mediana_pct"] = (precio / out["mediana_ref"] - 1) * 100
        if self.gb:
            x = variables_gb(out, self.municipio_foco)
            for a in CUANTILES:
                out[f"gb_p{int(a * 100):02d}"] = np.exp(self.gb[a].predict(x))
            out["alerta_gb"] = precio > out["gb_p95"]
        else:
            out["alerta_gb"] = False
        out["alerta"] = out["alerta_iqr"]
        out["consenso"] = out["alerta_iqr"] & out["alerta_gb"]
        p95 = out["gb_p95"] if "gb_p95" in out else pd.Series(np.nan, index=out.index)
        out["estado"] = [
            "EVIDENCIA_INSUFICIENTE" if pd.isna(lim) else estado_precio(pr, med, lim, None if pd.isna(g) else g, pol)
            for pr, med, lim, g in zip(precio, out["mediana_ref"], out["limite_iqr"], p95)
        ]
        out["efecto_motor"] = out["estado"].map(lambda e: efecto_motor("precio", e))
        out["marcada"] = out["estado"].isin(["ATENCION", "RIESGO_ALTO", "CRITICO"])
        # Exceso sobre el límite en pesos corrientes de la compra
        a_corrientes = out["precio_base"] / out["precio_base_real"]
        exceso_unit = (precio - out["limite_iqr"]).clip(lower=0) * a_corrientes
        out["exceso_estimado_cop"] = np.where(
            out["alerta_iqr"], exceso_unit * out["factor_conversion"] * out["cantidad"], 0.0)
        return out

    def tabla_referencias(self) -> pd.DataFrame:
        return pd.DataFrame([
            {"nivel": k[0], "territorio": k[1], "producto": k[2], "grupo_comparacion": k[3], "unidad": k[4],
             **vars(r)} for k, r in self.referencias.items()
        ])


def pinball(y: np.ndarray, q: np.ndarray, alpha: float) -> float:
    d = y - q
    return float(np.mean(np.maximum(alpha * d, (alpha - 1) * d)))
