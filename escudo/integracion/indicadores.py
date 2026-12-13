"""Indicadores de cobertura y equidad a partir del backend transaccional (Persona 1).

Fuentes:
  - Foto del estado actual en PostgreSQL (necesidades, asignaciones, recibidos, dimensiones): fuente de verdad.
  - Historial de eventos en ClickHouse (raw_eventos_outbox): decisiones de solicitudes, incluidas las bloqueadas
    que nunca llegan a la tabla de solicitudes.

Cobertura (regla del contrato de Persona 1): se suman primero los recibidos VALIDADOS por asignación y luego por
necesidad, para no multiplicar por factura o pago. Las cancelaciones parciales reducen la cantidad asignada en
proporción al monto cancelado.

Impacto monetario (adenda §5): embudo del gasto con controles, valores observados, retenidos y bloqueados, y
ahorro SOLO con evidencia (cada peso ahorrado es una fila de results_ahorro_evidencia con sus IDs y su cálculo).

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
    "recibidos": """SELECT id::text AS recibido_id, asignacion_id::text, factura_id::text, cantidad_recibida::float8,
                           fecha_recibido, estado FROM {e}.recibidos""",
    "proveedores": "SELECT id::text AS proveedor_id, nit, tamano, es_demo FROM {e}.proveedores",
    "municipios": "SELECT codigo_divipola AS municipio_id, nombre, departamento, poblacion, ipm::float8, es_demo FROM {e}.municipios",
    "productos": "SELECT id::text AS producto_id, codigo, nombre, unidad_medida, unspsc FROM {e}.productos",
    "rubros": """SELECT r.id::text AS rubro_id, r.emergencia_id::text, r.codigo AS rubro_codigo, r.nombre AS rubro_nombre,
                        r.es_reserva, r.activo, v.estado AS estado_rubro
                 FROM {e}.rubros r LEFT JOIN {e}.v_presupuesto_rubros v ON v.rubro_id = r.id""",
    # ---- evidencia para el impacto monetario (solo columnas numéricas y de estado; nada de soportes ni justificaciones)
    "solicitudes": """SELECT id::text AS solicitud_id, emergencia_id::text, municipio_id, rubro_id::text, proveedor_id::text,
                             cantidad::float8, precio_unitario::float8, monto_total::float8, estado, es_demo,
                             resultado_evaluacion->>'riesgo_integral' AS riesgo_integral,
                             resultado_evaluacion->'modelos'->'precio'->>'estado' AS precio_estado,
                             resultado_evaluacion->'modelos'->'precio'->>'efecto' AS precio_efecto,
                             (resultado_evaluacion->'modelos'->'precio'->>'limite_superior')::float8 AS precio_limite_superior,
                             (resultado_evaluacion->'modelos'->'precio'->>'precio_referencia')::float8 AS precio_referencia,
                             (resultado_evaluacion->'modelos'->'precio'->>'observaciones')::int AS precio_observaciones,
                             resultado_evaluacion->'modelos'->'precio'->>'version' AS precio_version,
                             resultado_evaluacion->'modelos'->'proveedor'->>'efecto' AS proveedor_efecto,
                             COALESCE(resultado_evaluacion->'motivos', '[]')::text AS motivos
                      FROM {e}.solicitudes""",
    "proveedor_emergencia": "SELECT proveedor_id::text, emergencia_id::text, estado_validacion FROM {e}.proveedor_emergencia",
    "facturas": """SELECT id::text AS factura_id, asignacion_id::text, emergencia_id::text, solicitud_id::text, proveedor_id::text,
                          cantidad::float8, precio_unitario::float8, monto_total::float8, estado FROM {e}.facturas""",
    "pagos": "SELECT id::text AS pago_id, factura_id::text, monto::float8, estado, es_simulado FROM {e}.pagos",
    "alertas": """SELECT id::text AS alerta_id, emergencia_id::text, solicitud_id::text, factura_id::text, tipo, severidad,
                         estado, bloquea_pago FROM {e}.alertas""",
    "intentos_bloqueados": """SELECT id::text AS intento_id, emergencia_id::text, created_at,
                                     entrada->>'asignacion_id' AS asignacion_id, entrada->>'factura_id' AS factura_id,
                                     (entrada->>'monto')::float8 AS monto, (entrada->>'cantidad')::float8 AS cantidad,
                                     (entrada->>'precio_unitario')::float8 AS precio_unitario,
                                     COALESCE(resultado->>'hash_sha256', entrada->>'cufe') AS huella_documento,
                                     (resultado->'calculo'->>'disponible_pago')::float8 AS disponible_pago,
                                     COALESCE(resultado->'motivos', '[]')::text AS motivos,
                                     COALESCE(resultado->'facturas_coincidentes', '[]')::text AS facturas_coincidentes
                              FROM {e}.intentos_bloqueados""",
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


# ------------------------------------------------------------------ impacto monetario (adenda §5)

DEFINICIONES_IMPACTO = {
    "asignado_vigente_cop": "Σ (monto_aprobado − monto_cancelado) de las asignaciones.",
    "gasto_proveedor_validado_cop": "Asignado vigente cuyo proveedor está VALIDADO en la emergencia.",
    "gasto_rubro_aprobado_cop": "Asignado vigente en un rubro activo del plan aprobado.",
    "gasto_rubro_excedido_cop": "Asignado vigente en rubros que hoy figuran EXCEDIDOS (el plan debe revisarse).",
    "facturado_validado_cop": "Σ monto_total de facturas VALIDADAS.",
    "recibido_validado_cop": "Σ cantidad recibida VALIDADA × precio unitario de su factura.",
    "pagado_cop": "Σ pagos CONFIRMADOS.",
    "pagado_simulado_cop": "Parte del pagado marcada como simulada (demo).",
    "gasto_trazable_completo_cop": "Por asignación con proveedor validado y rubro activo: "
                                   "min(asignado, facturado validado, recibido valorizado, pagado).",
    "pct_pagado_trazable": "gasto_trazable_completo / pagado × 100 (es un porcentaje, no COP).",
    "valor_observado_cop": "Solicitudes ASIGNADAS con algún aviso (efecto AVISO o riesgo integral MEDIO): siguen y quedan vigiladas.",
    "valor_retenido_cop": "Solicitudes en REVISION + facturas PENDIENTES con alerta abierta: no avanzan sin decisión humana.",
    "valor_retenido_sobreprecio_cop": "Parte retenida cuyo precio supera el límite superior del Modelo 1 "
                                      "(ahorro potencial; NO se cuenta como ahorro).",
    "valor_bloqueado_cop": "Solicitudes BLOQUEADAS o RECHAZADAS + facturas y pagos rechazados por el motor (intentos_bloqueados).",
    "valor_ahorrado_cop": "Σ results_ahorro_evidencia: sobreprecio, doble facturación y pago en exceso evitados, cada uno con evidencia.",
}
SEVERO = {"RIESGO_ALTO", "CRITICO"}
COLS_AHORRO = ["emergencia_id", "tipo_ahorro", "entidad", "entidad_id", "valor_cop", "calculo", "evidencia"]
COLS_IMPACTO = ["emergencia_id", "dimension", "grupo", "indicador", "valor_cop", "n", "definicion"]


def _lista(texto) -> list:
    if isinstance(texto, list):
        return texto
    try:
        return json.loads(texto) if isinstance(texto, str) else []
    except ValueError:
        return []


def _num(x):
    return None if x is None or pd.isna(x) else float(x)


def ahorro_con_evidencia(foto: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """Una fila por ahorro demostrable. Criterio conservador:

    - SOBREPRECIO_EVITADO: solicitud BLOQUEADA o RECHAZADA (decisión final) cuyo precio el Modelo 1 marcó
      RIESGO_ALTO/CRITICO. Ahorro = (precio ofertado − LÍMITE SUPERIOR del rango esperado) × cantidad; se usa el
      límite y no la mediana, así el valor es una cota inferior.
    - DOBLE_FACTURACION_EVITADA: factura rechazada por FACTURA_DUPLICADA. Ahorro = cantidad × precio de la factura
      rechazada, una sola vez por huella del documento aunque se reintente.
    - PAGO_EN_EXCESO_EVITADO: pago rechazado por MONTO_EXCEDE_DISPONIBLE. Ahorro = monto − disponible para pago,
      el mayor por factura (los reintentos no suman).
    Lo que está en REVISION no cuenta: aún no hay decisión.
    """
    filas = []
    sol = foto.get("solicitudes", pd.DataFrame())
    alertas = foto.get("alertas", pd.DataFrame())
    if len(sol):
        s = sol[sol["estado"].isin(["BLOQUEADA", "RECHAZADA"]) & sol["precio_estado"].isin(SEVERO)
                & sol["precio_limite_superior"].notna()]
        for _, r in s.iterrows():
            exceso = (r["precio_unitario"] - r["precio_limite_superior"]) * r["cantidad"]
            if exceso <= 0:
                continue
            ids = alertas.loc[alertas["solicitud_id"] == r["solicitud_id"], "alerta_id"].tolist() if len(alertas) else []
            filas.append({
                "emergencia_id": r["emergencia_id"], "tipo_ahorro": "SOBREPRECIO_EVITADO", "entidad": "solicitudes",
                "entidad_id": r["solicitud_id"], "valor_cop": round(exceso, 2),
                "calculo": json.dumps({"precio_ofertado": _num(r["precio_unitario"]),
                                       "limite_superior": _num(r["precio_limite_superior"]),
                                       "precio_referencia": _num(r["precio_referencia"]), "cantidad": _num(r["cantidad"]),
                                       "estado_modelo": r["precio_estado"], "observaciones": _num(r["precio_observaciones"]),
                                       "version_modelo": r["precio_version"]}, ensure_ascii=False),
                "evidencia": json.dumps({"solicitud_id": r["solicitud_id"], "estado": r["estado"], "alertas": ids})})
    ib = foto.get("intentos_bloqueados", pd.DataFrame())
    if len(ib):
        ib = ib.assign(motivos_l=ib["motivos"].map(_lista)).sort_values("created_at")
        dup = ib[ib["motivos_l"].map(lambda m: "FACTURA_DUPLICADA" in m) & ib["cantidad"].notna()]
        for _, r in dup.drop_duplicates("huella_documento").iterrows():
            filas.append({
                "emergencia_id": r["emergencia_id"], "tipo_ahorro": "DOBLE_FACTURACION_EVITADA",
                "entidad": "intentos_bloqueados", "entidad_id": r["intento_id"],
                "valor_cop": round(r["cantidad"] * r["precio_unitario"], 2),
                "calculo": json.dumps({"cantidad": _num(r["cantidad"]), "precio_unitario": _num(r["precio_unitario"])}),
                "evidencia": json.dumps({"intento_id": r["intento_id"], "huella_documento": r["huella_documento"],
                                         "facturas_coincidentes": _lista(r["facturas_coincidentes"]), "motivos": r["motivos_l"]})})
        exc = ib[ib["motivos_l"].map(lambda m: "MONTO_EXCEDE_DISPONIBLE" in m) & ib["monto"].notna() & ib["disponible_pago"].notna()]
        exc = exc.assign(exceso=(exc["monto"] - exc["disponible_pago"]).clip(lower=0))
        exc = exc[exc["exceso"] > 0].sort_values("exceso").drop_duplicates("factura_id", keep="last")
        for _, r in exc.iterrows():
            filas.append({
                "emergencia_id": r["emergencia_id"], "tipo_ahorro": "PAGO_EN_EXCESO_EVITADO",
                "entidad": "intentos_bloqueados", "entidad_id": r["intento_id"], "valor_cop": round(r["exceso"], 2),
                "calculo": json.dumps({"monto_solicitado": _num(r["monto"]), "disponible_pago": _num(r["disponible_pago"])}),
                "evidencia": json.dumps({"intento_id": r["intento_id"], "factura_id": r["factura_id"], "motivos": r["motivos_l"]})})
    return pd.DataFrame(filas, columns=COLS_AHORRO)


def _ejecucion_por_asignacion(foto: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """Asignación → asignado, controles (proveedor validado, rubro activo) y valores facturado/recibido/pagado."""
    vacio = pd.DataFrame
    asig = foto["asignaciones"].assign(asignado=lambda d: d["monto_aprobado"] - d["monto_cancelado"])
    fac, pag, rec = foto.get("facturas", vacio()), foto.get("pagos", vacio()), foto["recibidos"]
    pe, rub = foto.get("proveedor_emergencia", vacio()), foto["rubros"].set_index("rubro_id")
    ok = set()
    if len(pe):
        v = pe[pe["estado_validacion"] == "VALIDADO"]
        ok = set(zip(v["proveedor_id"], v["emergencia_id"]))
    asig["proveedor_validado"] = [(p, e) in ok for p, e in zip(asig["proveedor_id"], asig["emergencia_id"])]
    asig["rubro_activo"] = asig["rubro_id"].map(rub["activo"] if "activo" in rub else {}).fillna(False).astype(bool)
    asig["rubro_excedido"] = asig["rubro_id"].map(rub["estado_rubro"] if "estado_rubro" in rub else {}).eq("EXCEDIDO")
    asig["rubro_codigo"] = asig["rubro_id"].map(rub["rubro_codigo"])
    cero = pd.Series(dtype=float)
    fv = fac[fac["estado"] == "VALIDADA"] if len(fac) else fac
    asig["facturado"] = asig["asignacion_id"].map(fv.groupby("asignacion_id")["monto_total"].sum() if len(fv) else cero).fillna(0.0)
    if len(fac) and len(rec):
        rv = rec[rec["estado"] == "VALIDADO"].merge(fac[["factura_id", "precio_unitario"]], on="factura_id", how="left")
        rv = rv.assign(valor=rv["cantidad_recibida"] * rv["precio_unitario"].fillna(0.0))
        asig["recibido"] = asig["asignacion_id"].map(rv.groupby("asignacion_id")["valor"].sum()).fillna(0.0)
    else:
        asig["recibido"] = 0.0
    if len(pag) and len(fac):
        pc = pag[pag["estado"] == "CONFIRMADO"].merge(fac[["factura_id", "asignacion_id"]], on="factura_id")
        asig["pagado"] = asig["asignacion_id"].map(pc.groupby("asignacion_id")["monto"].sum()).fillna(0.0)
        sim = pc[pc["es_simulado"].astype(bool)]
        asig["pagado_simulado"] = asig["asignacion_id"].map(sim.groupby("asignacion_id")["monto"].sum()).fillna(0.0)
    else:
        asig["pagado"] = asig["pagado_simulado"] = 0.0
    asig["trazable"] = np.where(asig["proveedor_validado"] & asig["rubro_activo"],
                                asig[["asignado", "facturado", "recibido", "pagado"]].min(axis=1), 0.0)
    return asig


def impacto_monetario(foto: dict[str, pd.DataFrame], ahorro: pd.DataFrame | None = None) -> pd.DataFrame:
    """Indicadores en COP por emergencia: embudo del gasto (global, municipio, rubro) y observado/retenido/bloqueado/ahorrado."""
    sol = foto.get("solicitudes", pd.DataFrame())
    fac, alertas = foto.get("facturas", pd.DataFrame()), foto.get("alertas", pd.DataFrame())
    ib = foto.get("intentos_bloqueados", pd.DataFrame())
    ahorro = ahorro_con_evidencia(foto) if ahorro is None else ahorro
    asig = _ejecucion_por_asignacion(foto)
    filas: list[dict] = []

    def agregar(em, dimension, grupo, indicador, valor, n):
        if valor is None or (isinstance(valor, float) and np.isnan(valor)):
            return
        filas.append({"emergencia_id": em, "dimension": dimension, "grupo": str(grupo), "indicador": indicador,
                      "valor_cop": round(float(valor), 2), "n": int(n), "definicion": DEFINICIONES_IMPACTO[indicador]})

    def embudo(em, dimension, grupo, a):
        for ind, col, mask in (("asignado_vigente_cop", "asignado", None),
                               ("gasto_proveedor_validado_cop", "asignado", "proveedor_validado"),
                               ("gasto_rubro_aprobado_cop", "asignado", "rubro_activo"),
                               ("gasto_rubro_excedido_cop", "asignado", "rubro_excedido")):
            g = a if mask is None else a[a[mask]]
            agregar(em, dimension, grupo, ind, g[col].sum(), len(g))
        for ind, col in (("facturado_validado_cop", "facturado"), ("recibido_validado_cop", "recibido"),
                         ("pagado_cop", "pagado"), ("pagado_simulado_cop", "pagado_simulado"),
                         ("gasto_trazable_completo_cop", "trazable")):
            agregar(em, dimension, grupo, ind, a[col].sum(), (a[col] > 0).sum())
        if a["pagado"].sum() > 0:
            agregar(em, dimension, grupo, "pct_pagado_trazable", a["trazable"].sum() / a["pagado"].sum() * 100,
                    (a["pagado"] > 0).sum())

    emergencias = set(asig["emergencia_id"]) | (set(sol["emergencia_id"]) if len(sol) else set())
    for em in sorted(emergencias):
        a = asig[asig["emergencia_id"] == em]
        embudo(em, "global", "emergencia", a)
        for mun, g in a.groupby("municipio_id"):
            embudo(em, "municipio", mun, g)
        for cod, g in a.groupby("rubro_codigo"):
            embudo(em, "rubro", cod, g)

        s = sol[sol["emergencia_id"] == em] if len(sol) else sol
        ret_total = blo_total = 0.0
        n_ret = n_blo = 0
        if len(s):
            aviso = s["precio_efecto"].eq("AVISO") | s["proveedor_efecto"].eq("AVISO") | s["riesgo_integral"].eq("MEDIO")
            obs = s[(s["estado"] == "ASIGNADA") & aviso]
            agregar(em, "global", "emergencia", "valor_observado_cop", obs["monto_total"].sum(), len(obs))
            ret = s[s["estado"] == "REVISION"]
            sobre = ret[ret["precio_estado"].isin(SEVERO) & ret["precio_limite_superior"].notna()]
            agregar(em, "global", "emergencia", "valor_retenido_sobreprecio_cop",
                    ((sobre["precio_unitario"] - sobre["precio_limite_superior"]).clip(lower=0) * sobre["cantidad"]).sum(),
                    len(sobre))
            blo = s[s["estado"].isin(["BLOQUEADA", "RECHAZADA"])]
            ret_total, n_ret = float(ret["monto_total"].sum()), len(ret)
            blo_total, n_blo = float(blo["monto_total"].sum()), len(blo)
        if len(fac) and len(alertas):
            abiertas = set(alertas.loc[(alertas["estado"] != "CERRADA") & alertas["factura_id"].notna(), "factura_id"])
            fp = fac[(fac["emergencia_id"] == em) & (fac["estado"] == "PENDIENTE") & fac["factura_id"].isin(abiertas)]
            ret_total, n_ret = ret_total + float(fp["monto_total"].sum()), n_ret + len(fp)
        agregar(em, "global", "emergencia", "valor_retenido_cop", ret_total, n_ret)
        if len(ib):
            i = ib[ib["emergencia_id"] == em]
            valor = i["monto"].where(i["monto"].notna(), i["cantidad"] * i["precio_unitario"])
            blo_total, n_blo = blo_total + float(valor.fillna(0).sum()), n_blo + len(i)
        agregar(em, "global", "emergencia", "valor_bloqueado_cop", blo_total, n_blo)
        ah = ahorro[ahorro["emergencia_id"] == em] if len(ahorro) else ahorro
        agregar(em, "global", "emergencia", "valor_ahorrado_cop", float(ah["valor_cop"].sum()) if len(ah) else 0.0, len(ah))
        for tipo, g in (ah.groupby("tipo_ahorro") if len(ah) else []):
            agregar(em, "ahorro", tipo, "valor_ahorrado_cop", g["valor_cop"].sum(), len(g))
    return pd.DataFrame(filas, columns=COLS_IMPACTO)
