"""Indicadores de cobertura y equidad a partir del backend transaccional (Persona 1).

Fuentes:
  - Foto del estado actual en PostgreSQL (necesidades, asignaciones, recibidos, dimensiones): fuente de verdad.
  - Historial de eventos en ClickHouse (raw_eventos_outbox): decisiones de solicitudes, incluidas las bloqueadas
    que nunca llegan a la tabla de solicitudes.

Cobertura (regla del contrato de Persona 1): se suman primero los recibidos VALIDADOS por asignación y luego por
necesidad, para no multiplicar por factura o pago. Las cancelaciones parciales reducen la cantidad asignada en
proporción al monto cancelado.

Equidad: brechas de cobertura entre municipios y frente a la urgencia, decisiones por tamaño de proveedor y, si el
municipio tiene código DIVIPOLA real, asignación por habitante e IPM (base DANE de data/referencia).
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd

from escudo.config import RAIZ

SQL_FOTO = {
    "necesidades": """SELECT id::text AS necesidad_id, emergencia_id::text, municipio_id, rubro_id::text, producto_id::text,
                             periodo_inicio, periodo_fin, cantidad_necesaria::float8, nivel_afectacion::float8, urgencia,
                             es_demo FROM {e}.necesidades""",
    "asignaciones": """SELECT a.id::text AS asignacion_id, a.solicitud_id::text, a.emergencia_id::text, a.proveedor_id::text,
                              a.monto_aprobado::float8, a.monto_cancelado::float8, a.estado, a.fecha_aprobacion,
                              s.necesidad_id::text, s.municipio_id, s.rubro_id::text, s.producto_id::text, s.actor_id::text,
                              s.cantidad::float8, s.precio_unitario::float8, s.es_demo
                       FROM {e}.asignaciones a JOIN {e}.solicitudes s ON s.id = a.solicitud_id""",
    "recibidos": """SELECT id::text AS recibido_id, asignacion_id::text, cantidad_recibida::float8, fecha_recibido, estado
                    FROM {e}.recibidos""",
    "proveedores": "SELECT id::text AS proveedor_id, nit, tamano, es_demo FROM {e}.proveedores",
    "municipios": "SELECT codigo_divipola AS municipio_id, nombre, departamento, poblacion, ipm::float8, es_demo FROM {e}.municipios",
    "productos": "SELECT id::text AS producto_id, codigo, nombre, unidad_medida, unspsc FROM {e}.productos",
    "rubros": "SELECT id::text AS rubro_id, emergencia_id::text, codigo AS rubro_codigo, nombre AS rubro_nombre, es_reserva FROM {e}.rubros",
}


def leer_foto(pg_url: str, esquema: str = "escudo") -> dict[str, pd.DataFrame]:
    """Lee el estado actual (solo lectura, transacción consistente)."""
    import psycopg

    out = {}
    with psycopg.connect(pg_url) as conn:
        conn.execute("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
        for nombre, sql in SQL_FOTO.items():
            cur = conn.execute(sql.format(e=esquema))
            out[nombre] = pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description])
        conn.execute("COMMIT")
    return out


def enriquecer_dimensiones(foto: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    """Proveedores: NIT → huella + nivel del Modelo 2. Productos: código del catálogo del Modelo 1."""
    from escudo.datos.identificadores import huella_nit, normalizar_nit
    from escudo.modelos.evaluacion import evaluar_proveedor, homologacion_productos

    p = foto["proveedores"].copy()
    niveles = []
    for nit in p["nit"]:
        try:
            niveles.append(evaluar_proveedor(nit)["nivel"])
        except ValueError:
            niveles.append("NIT_INVALIDO")
    p["nivel_modelo2"] = niveles
    p["nit_huella"] = p["nit"].map(lambda n: huella_nit(normalizar_nit(n)[0] or str(n)))
    foto["proveedores"] = p.drop(columns=["nit"])
    h = homologacion_productos()
    prod = foto["productos"].copy()
    prod["codigo_catalogo"] = prod["codigo"].map(lambda c: (h.get(c) or {}).get("codigo_catalogo"))
    foto["productos"] = prod
    return foto


def solicitudes_desde_eventos(eventos: pd.DataFrame) -> pd.DataFrame:
    """Una fila por evento SOLICITUD_* con los campos del payload."""
    cols = ["event_id", "tipo_evento", "tipo", "solicitud_id", "emergencia_id", "estado", "resultado_presupuestal",
            "motivos", "municipio_id", "proveedor_id", "rubro_id", "producto_id", "actor_id", "cantidad",
            "precio_unitario", "monto_total", "controles_estadisticos", "riesgo_integral", "senales_modelos",
            "creado_en", "es_demo"]
    e = eventos[eventos["tipo_evento"].str.startswith("SOLICITUD_")] if len(eventos) else eventos
    filas = []
    for _, r in e.iterrows():
        p = json.loads(r["payload"])
        filas.append({
            "event_id": str(r["event_id"]), "tipo_evento": r["tipo_evento"],
            "tipo": "EVALUACION_SIN_RESERVA" if r["entidad"] == "operaciones" else "SOLICITUD",
            "solicitud_id": p.get("solicitud_id") or p.get("correlation_id"), "emergencia_id": p.get("emergencia_id"),
            "estado": p.get("estado"), "resultado_presupuestal": p.get("resultado_presupuestal"),
            "motivos": json.dumps(p.get("motivos") or [], ensure_ascii=False), "municipio_id": p.get("municipio_id"),
            "proveedor_id": p.get("proveedor_id"), "rubro_id": p.get("rubro_id"), "producto_id": p.get("producto_id"),
            "actor_id": p.get("actor_id"), "cantidad": float(p.get("cantidad") or 0),
            "precio_unitario": float(p.get("precio_unitario") or 0), "monto_total": float(p.get("monto_total") or 0),
            "controles_estadisticos": p.get("controles_estadisticos"), "riesgo_integral": p.get("riesgo_integral"),
            "senales_modelos": json.dumps(p.get("senales_modelos"), ensure_ascii=False) if p.get("senales_modelos") else None,
            "creado_en": r["creado_en"], "es_demo": bool(r["es_demo"]),
        })
    return pd.DataFrame(filas, columns=cols)


def decision_final(solicitudes: pd.DataFrame) -> pd.DataFrame:
    """Último evento por solicitud (las evaluaciones sin reserva se excluyen)."""
    s = solicitudes[solicitudes["tipo"] == "SOLICITUD"]
    return s.sort_values("creado_en").groupby("solicitud_id", as_index=False).tail(1)


def cobertura(foto: dict[str, pd.DataFrame]) -> pd.DataFrame:
    nec, asig, rec = foto["necesidades"], foto["asignaciones"].copy(), foto["recibidos"]
    validado = rec[rec["estado"] == "VALIDADO"].groupby("asignacion_id")["cantidad_recibida"].sum()
    vigente = (1 - asig["monto_cancelado"] / asig["monto_aprobado"]).clip(0, 1)
    asig["cantidad_asignada"] = asig["cantidad"] * vigente
    asig["recibido_validado"] = asig["asignacion_id"].map(validado).fillna(0.0)
    por_nec = asig.dropna(subset=["necesidad_id"]).groupby("necesidad_id").agg(
        cantidad_asignada=("cantidad_asignada", "sum"), cantidad_recibida_validada=("recibido_validado", "sum"),
        asignaciones=("asignacion_id", "count"))
    c = nec.merge(por_nec, on="necesidad_id", how="left").fillna(
        {"cantidad_asignada": 0.0, "cantidad_recibida_validada": 0.0, "asignaciones": 0})
    c["cobertura_asignada"] = (c["cantidad_asignada"] / c["cantidad_necesaria"]).round(4)
    c["cobertura_recibida"] = (c["cantidad_recibida_validada"] / c["cantidad_necesaria"]).round(4)
    c["brecha_cantidad"] = (c["cantidad_necesaria"] - c["cantidad_recibida_validada"]).clip(lower=0)
    c = (c.merge(foto["municipios"][["municipio_id", "nombre"]].rename(columns={"nombre": "municipio"}), on="municipio_id", how="left")
          .merge(foto["rubros"][["rubro_id", "rubro_codigo"]], on="rubro_id", how="left")
          .merge(foto["productos"][["producto_id", "codigo", "nombre", "unidad_medida"]]
                 .rename(columns={"codigo": "producto_codigo", "nombre": "producto"}), on="producto_id", how="left"))
    return c


def equidad(foto: dict[str, pd.DataFrame], cob: pd.DataFrame, solicitudes: pd.DataFrame) -> pd.DataFrame:
    filas: list[dict] = []

    def agregar(emergencia, dimension, grupo, indicador, valor, n):
        if valor is None or (isinstance(valor, float) and np.isnan(valor)):
            return
        filas.append({"emergencia_id": emergencia, "dimension": dimension, "grupo": str(grupo),
                      "indicador": indicador, "valor": round(float(valor), 4), "n": int(n)})

    asig = foto["asignaciones"].assign(vigente_cop=lambda d: d["monto_aprobado"] - d["monto_cancelado"])
    final = decision_final(solicitudes) if len(solicitudes) else solicitudes
    dane = pd.read_csv(RAIZ / "data" / "referencia" / "municipios_dane.csv", dtype={"cod_dane": str})
    dane = dane.set_index("cod_dane")[["poblacion_2018", "ipm"]]
    prov = foto["proveedores"].set_index("proveedor_id")

    for em, c in cob.groupby("emergencia_id"):
        c = c.assign(cob_r=c["cobertura_recibida"].clip(0, 1), cob_a=c["cobertura_asignada"].clip(0, 1))
        a_em = asig[asig["emergencia_id"] == em]
        f_em = final[final["emergencia_id"] == em] if len(final) else final
        # ---- por municipio
        medias = {}
        for mun, g in c.groupby("municipio_id"):
            agregar(em, "municipio", mun, "cobertura_recibida_media", g["cob_r"].mean(), len(g))
            agregar(em, "municipio", mun, "cobertura_asignada_media", g["cob_a"].mean(), len(g))
            agregar(em, "municipio", mun, "cobertura_ponderada_urgencia",
                    (g["cob_r"] * g["urgencia"]).sum() / g["urgencia"].sum(), len(g))
            agregar(em, "municipio", mun, "urgencia_media", g["urgencia"].mean(), len(g))
            agregar(em, "municipio", mun, "nivel_afectacion_medio", g["nivel_afectacion"].mean(), len(g))
            agregar(em, "municipio", mun, "necesidades_urgentes_sin_asignar",
                    ((g["urgencia"] >= 4) & (g["cob_a"] == 0)).sum(), len(g))
            am = a_em[a_em["municipio_id"] == mun]
            agregar(em, "municipio", mun, "asignado_vigente_cop", am["vigente_cop"].sum(), len(am))
            if mun in dane.index and pd.notna(dane.loc[mun, "poblacion_2018"]):
                agregar(em, "municipio", mun, "asignado_por_habitante_cop",
                        am["vigente_cop"].sum() / dane.loc[mun, "poblacion_2018"], len(am))
                agregar(em, "municipio", mun, "ipm_dane", dane.loc[mun, "ipm"], 1)
            if len(f_em):
                fm = f_em[f_em["municipio_id"] == mun]
                if len(fm):
                    agregar(em, "municipio", mun, "pct_solicitudes_bloqueadas", (fm["estado"] == "BLOQUEADA").mean() * 100, len(fm))
            medias[mun] = g["cob_r"].mean()
        # ---- por tamaño de proveedor y nivel del Modelo 2
        for col, dim in (("tamano", "tamano_proveedor"), ("nivel_modelo2", "nivel_modelo2_proveedor")):
            a_dim = a_em.assign(grupo=a_em["proveedor_id"].map(prov[col]))
            for grupo, g in a_dim.groupby("grupo"):
                agregar(em, dim, grupo, "asignado_vigente_cop", g["vigente_cop"].sum(), len(g))
            if len(f_em):
                f_dim = f_em.assign(grupo=f_em["proveedor_id"].map(prov[col]))
                for grupo, g in f_dim.groupby("grupo"):
                    agregar(em, dim, grupo, "pct_solicitudes_bloqueadas", (g["estado"] == "BLOQUEADA").mean() * 100, len(g))
        # ---- por rubro
        for rub, g in c.groupby("rubro_codigo"):
            agregar(em, "rubro", rub, "cobertura_recibida_media", g["cob_r"].mean(), len(g))
        # ---- globales
        m = pd.Series(medias)
        if len(m) > 1 and m.mean() > 0:
            agregar(em, "global", "emergencia", "cv_cobertura_entre_municipios", m.std() / m.mean(), len(m))
        agregar(em, "global", "emergencia", "brecha_cobertura_max_min", m.max() - m.min() if len(m) else np.nan, len(m))
        agregar(em, "global", "emergencia", "pct_necesidades_cubiertas", (c["cob_r"] >= 1).mean() * 100, len(c))
        agregar(em, "global", "emergencia", "pct_necesidades_sin_asignar", (c["cob_a"] == 0).mean() * 100, len(c))
        if len(c) >= 5 and c["urgencia"].nunique() > 1 and c["cob_a"].nunique() > 1:
            agregar(em, "global", "emergencia", "correlacion_urgencia_cobertura",
                    c["urgencia"].rank().corr(c["cob_a"].rank()), len(c))
    return pd.DataFrame(filas, columns=["emergencia_id", "dimension", "grupo", "indicador", "valor", "n"])
