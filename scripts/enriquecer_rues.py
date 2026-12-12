"""Enriquecimiento con RUES real (vía Croma, endpoint live: 10 créditos por NIT).

Consultar los ~10.000 proveedores costaría ~100.000 créditos, así que se consulta una
MUESTRA PRIORIZADA (mayor score de anomalía, solo personas jurídicas). El resto queda
como 'NO CONSULTADO' — no se inventan datos. Cada respuesta se guarda en
data/raw/croma/rues/<nit>.json y NUNCA se vuelve a pagar por el mismo NIT.

    python -m scripts.enriquecer_rues --n 40
    python -m scripts.enriquecer_rues --nits 811016391,900123456
"""

from __future__ import annotations

import argparse
import json
import logging
from datetime import date

import pandas as pd
from dotenv import load_dotenv

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.fuentes.croma import Croma, PresupuestoAgotado

load_dotenv(RAIZ / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("rues")

DIR_RUES = DIR_DATOS_RAW / "croma" / "rues"
SALIDA = DIR_DATOS_PROC / "proveedores_rues.csv"
RESULTADOS = DIR_DATOS_PROC / "limpio" / "resultados_proveedores.parquet"


def _actividad(a: dict | None) -> tuple[str | None, str | None]:
    if not isinstance(a, dict):
        return None, None
    vals = list(a.values())
    codigo = a.get("code") or (vals[0] if vals else None)
    desc = a.get("description") or (vals[1] if len(vals) > 1 else None)
    return codigo, desc


def aplanar(nit: str, d: dict) -> dict:
    e = d.get("entity") or {}
    fin = sorted(d.get("financials") or [], key=lambda x: str(x.get("year")))
    ultimo = fin[-1] if fin else {}
    ciiu, ciiu_desc = _actividad(e.get("primary_activity") or e.get("ciiu_4"))
    fecha = pd.to_datetime(e.get("registration_date"), errors="coerce")
    anio_renov = pd.to_numeric(e.get("last_renewed_year"), errors="coerce")
    return {
        "nit": nit,
        "encontrado": bool(d.get("found")),
        "razon_social_rues": e.get("name"),
        "estado_matricula": e.get("registration_status"),
        "fecha_matricula": fecha.date() if pd.notna(fecha) else None,
        "antiguedad_anios": round((pd.Timestamp(date.today()) - fecha).days / 365.25, 1) if pd.notna(fecha) else None,
        "ultimo_anio_renovado": int(anio_renov) if pd.notna(anio_renov) else None,
        "renovacion_al_dia": bool(pd.notna(anio_renov) and anio_renov >= date.today().year - 1),
        "organizacion_juridica": e.get("legal_organization"),
        "tipo_sociedad": e.get("society_type"),
        "ciiu_principal": ciiu,
        "ciiu_descripcion": ciiu_desc,
        "camara": e.get("chamber_name"),
        "fecha_cancelacion": e.get("cancellation_date"),
        "anio_financiero": ultimo.get("year"),
        "activos_totales": ultimo.get("total_assets"),
        "ingresos_ordinarios": ultimo.get("ordinary_revenue"),
        "fuente": "RUES (vía Croma)",
    }


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=40, help="Proveedores a consultar (prioridad: mayor score)")
    p.add_argument("--nits", help="Lista de NIT separada por comas (ignora --n)")
    p.add_argument("--max-creditos", type=int, default=400)
    a = p.parse_args()

    if a.nits:
        nits = [x.strip() for x in a.nits.split(",") if x.strip()]
    else:
        # Prioridad: mayor percentil del Modelo 2 (si ya se entrenó); si no, más contratos. Solo personas jurídicas.
        if RESULTADOS.exists():
            s = pd.read_parquet(RESULTADOS).rename(columns={"nit_proveedor": "nit"})
            orden = s.sort_values(["percentil", "n_contratos"], ascending=False, na_position="last")
        else:
            c = pd.read_parquet(DIR_DATOS_PROC / "limpio" / "contratos_secop.parquet")
            orden = c.groupby("nit_proveedor").size().rename("n").reset_index().rename(columns={"nit_proveedor": "nit"})
            orden = orden.sort_values("n", ascending=False)
        nits = orden[orden["nit"].astype(str).str.fullmatch(r"[89]\d{8}")]["nit"].head(a.n).tolist()

    DIR_RUES.mkdir(parents=True, exist_ok=True)
    c = Croma(max_creditos=a.max_creditos)
    for nit in nits:
        archivo = DIR_RUES / f"{nit}.json"
        if archivo.exists():
            continue
        try:
            d = c.post("/co/rues/entity-by-nit/v1", {"document_number": nit}, costo=10)
        except PresupuestoAgotado as e:
            log.warning("%s", e)
            break
        archivo.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")

    filas = [aplanar(f.stem, json.loads(f.read_text(encoding="utf-8"))) for f in sorted(DIR_RUES.glob("*.json"))]
    df = pd.DataFrame(filas)
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(SALIDA, index=False)   # vista rápida; el pipeline lee data/raw/croma/rues/*.json
    log.info("→ %s (%s NIT, %s encontrados) · %s", SALIDA.name, len(df), int(df["encontrado"].sum()), c.resumen())


if __name__ == "__main__":
    main()
