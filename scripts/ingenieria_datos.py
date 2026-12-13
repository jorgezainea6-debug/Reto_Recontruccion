"""Ingeniería de datos: calidad, limpieza, estandarización, homologación y ajuste por IPC.

Entradas (descargadas con scripts.descargar_croma / descargar_datos_abiertos / enriquecer_rues):
    data/raw/croma/secop_contratos_emergencia.jsonl · data/raw/croma/secop_sanciones.jsonl
    data/raw/cali/*.csv (contratos de emergencia de Cali)
    data/raw/tvec/tvec_items.csv · data/raw/tvec/tvec_ordenes.csv
    data/raw/secop/proveedores_registrados.csv · data/raw/croma/rues/*.json
    data/referencia/municipios_dane.csv · data/referencia/ipc_banrep.csv
Salidas:
    data/processed/limpio/*.parquet         tablas limpias listas para ClickHouse y modelos
    data/processed/limpio/calidad.json      métricas de calidad antes/después
    docs/calidad_datos.md                   reporte de calidad (generado)

    python -m scripts.ingenieria_datos      (alias: python -m scripts.preprocess)

processed/ se regenera SOLO desde raw/: no hay pasos manuales.
"""

from __future__ import annotations

import json
import logging
from datetime import date

import numpy as np
import pandas as pd

from escudo.config import DIR_DATOS_PROC, DIR_DATOS_RAW, RAIZ
from escudo.datos.normalizacion import (
    a_fecha,
    a_monto,
    es_nulo,
    homologar_modalidad,
    normalizar_nit,
    parsear_unspsc,
    reparar_texto,
)
from escudo.datos.productos import POR_CODIGO, clasificar, factor_presentacion, variante_catalogo
from escudo.datos.territorio import homologador
from escudo.modelos.sobrecostos import referencia_precios

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("ingenieria")

REF = RAIZ / "data" / "referencia"
LIMPIO = DIR_DATOS_PROC / "limpio"
REPORTE = RAIZ / "docs" / "calidad_datos.md"
FACTOR_ERROR_UNIDAD = 20      # precio > 20× o < 1/20 de la mediana del producto → posible error de unidad


# =============================================================================== perfilado
def perfil(df: pd.DataFrame, clave: list[str] | None = None) -> dict:
    """Filas, duplicados y % de nulos por columna (contando centinelas como 'No definido')."""
    nulos = {}
    for c in df.columns:
        s = df[c]
        n = s.isna() | (s.astype(str).map(es_nulo) if s.dtype == object else False)
        nulos[c] = round(float(np.mean(n)) * 100, 2)
    return {
        "filas": int(len(df)),
        "columnas": int(df.shape[1]),
        "duplicados_exactos": int(df.astype(str).duplicated().sum()),
        "duplicados_clave": int(df.duplicated(subset=clave).sum()) if clave else None,
        "clave": clave,
        "pct_nulos": dict(sorted(nulos.items(), key=lambda x: -x[1])),
    }


def pct(x: pd.Series) -> float:
    return round(float(x.mean()) * 100, 2) if len(x) else 0.0


# =============================================================================== IPC
class Deflactor:
    """Lleva montos a pesos constantes del último mes con IPC disponible."""

    def __init__(self) -> None:
        ipc = pd.read_csv(REF / "ipc_banrep.csv", parse_dates=["periodo"])
        self.ipc = ipc.set_index(ipc["periodo"].dt.to_period("M"))
        self.base = self.ipc.index.max()

    def factor(self, fechas: pd.Series, serie: str = "ipc_total") -> pd.Series:
        periodos = fechas.dt.to_period("M").where(fechas.dt.to_period("M") <= self.base, self.base)
        indice = periodos.map(self.ipc[serie])
        return self.ipc.loc[self.base, serie] / indice


# =============================================================================== SECOP
_CALI_II = {  # datos.gov.co jbjy-vk9h → esquema Croma
    "id_contrato": "id", "proceso_de_compra": "process_id", "nombre_entidad": "entity", "nit_entidad": "entity_nit",
    "departamento": "entity_department", "ciudad": "entity_city", "orden": "entity_order", "sector": "entity_sector",
    "documento_proveedor": "provider_document", "proveedor_adjudicado": "provider", "es_pyme": "provider_is_sme",
    "objeto_del_contrato": "object", "codigo_de_categoria_principal": "unspsc_code", "tipo_de_contrato": "contract_type",
    "modalidad_de_contratacion": "modality", "justificacion_modalidad_de": "modality_justification",
    "estado_contrato": "status", "valor_del_contrato": "value", "valor_pagado": "paid_value",
    "fecha_de_firma": "sign_date", "fecha_de_inicio_del_contrato": "start_date", "fecha_de_fin_del_contrato": "end_date",
    "urlproceso": "url",
}
_CALI_I = {  # datos.gov.co f789-7hwg → esquema Croma
    "uid": "id", "numero_de_proceso": "process_id", "nombre_entidad": "entity", "nit_de_la_entidad": "entity_nit",
    "departamento_entidad": "entity_department", "municipio_entidad": "entity_city", "orden_entidad": "entity_order",
    "identificacion_del_contratista": "provider_document", "nom_razon_social_contratista": "provider",
    "es_mipyme": "provider_is_sme", "detalle_del_objeto_a_contratar": "object", "id_clase": "unspsc_code",
    "tipo_de_contrato": "contract_type", "modalidad_de_contratacion": "modality", "estado_del_proceso": "status",
    "cuantia_contrato": "value", "valor_total_de_adiciones": "additions_value",
    "valor_contrato_con_adiciones": "value_with_additions", "fecha_de_firma_del_contrato": "sign_date",
    "fecha_ini_ejec_contrato": "start_date", "fecha_fin_ejec_contrato": "end_date", "ruta_proceso_en_secop_i": "url",
}


def contratos_crudos() -> pd.DataFrame:
    """Une las descargas crudas de contratos en el esquema de Croma, con su fuente."""
    partes = []
    croma = pd.read_json(DIR_DATOS_RAW / "croma" / "secop_contratos_emergencia.jsonl", lines=True, dtype=False)
    croma["consultas"] = croma["consultas"].map(lambda x: "|".join(x) if isinstance(x, list) else x)
    partes.append(croma.assign(fuente_descarga="CROMA_NACIONAL"))
    dir_cali = DIR_DATOS_RAW / "cali"
    if (f := dir_cali / "secop_croma_2010_2011_cali.csv").exists():
        c = pd.read_csv(f, dtype=str)
        partes.append(c.rename(columns={"consulta": "consultas"}).assign(fuente_descarga="CROMA_CALI_2010_2011"))
    if (f := dir_cali / "secop_ii_cali.csv").exists():
        c = pd.read_csv(f, dtype=str)
        c = c[list(_CALI_II)].rename(columns=_CALI_II)
        partes.append(c.assign(platform="secop_ii", contract_id=c["id"], consultas="CALI_DATOS_ABIERTOS",
                               fuente_descarga="DATOS_ABIERTOS_CALI"))
    if (f := dir_cali / "secop_i_cali.csv").exists():
        c = pd.read_csv(f, dtype=str)
        c = c[list(_CALI_I)].rename(columns=_CALI_I)
        partes.append(c.assign(platform="secop_i", consultas="CALI_DATOS_ABIERTOS", fuente_descarga="DATOS_ABIERTOS_CALI"))
    todo = pd.concat(partes, ignore_index=True)
    # El mismo contrato de SECOP II puede venir de Croma y de datos abiertos: se conserva el primero
    llave = todo["contract_id"].where(todo["platform"].eq("secop_ii") & todo["contract_id"].notna(), todo["id"])
    todo = todo.loc[~llave.duplicated()].reset_index(drop=True)
    columnas = ["id", "platform", "contract_id", "process_id", "entity", "entity_nit", "entity_department",
                "entity_city", "entity_order", "entity_sector", "provider", "provider_document", "provider_is_sme",
                "provider_size", "legal_rep_document", "object", "unspsc_code", "contract_type", "modality",
                "modality_justification", "status", "location", "value", "additions_value", "value_with_additions",
                "paid_value", "sign_date", "start_date", "end_date", "duration_days", "consultas", "url",
                "fuente_descarga"]
    for col in columnas:
        if col not in todo:
            todo[col] = None
    return todo[columnas].astype(object).where(todo[columnas].notna(), None).astype(str).replace({"None": None, "nan": None})


def limpiar_contratos(h, defl: Deflactor) -> tuple[pd.DataFrame, dict]:
    c = contratos_crudos()
    antes = perfil(c, ["id"])
    out = pd.DataFrame({"id_contrato": c["id"], "plataforma": c["platform"].str.upper()})
    nit = c["provider_document"].map(normalizar_nit)
    out["nit_proveedor"], out["dv_proveedor"] = nit.str[0], nit.str[1]
    out["proveedor"] = c["provider"].map(reparar_texto).str.strip().str.upper()
    out["entidad_nit"] = c["entity_nit"].map(lambda v: normalizar_nit(v)[0])
    out["entidad"] = c["entity"].map(reparar_texto).str.strip().str.upper()
    out["doc_representante"] = c["legal_rep_document"].map(lambda v: normalizar_nit(v)[0])
    out["proveedor_es_pyme"] = c["provider_is_sme"].str.lower().map({"true": True, "false": False, "si": True, "no": False})
    out["proveedor_tamano"] = c["provider_size"]
    out["objeto"] = c["object"].map(reparar_texto)
    out["modalidad_original"] = c["modality"]
    out["modalidad"] = c["modality"].map(homologar_modalidad)
    out["tipo_contrato"] = c["contract_type"]
    out["estado"] = c["status"]
    unspsc = pd.DataFrame(list(c["unspsc_code"].map(parsear_unspsc)))
    out = pd.concat([out, unspsc], axis=1)
    for col_out, col_in in [("fecha_firma", "sign_date"), ("fecha_inicio", "start_date"), ("fecha_fin", "end_date")]:
        out[col_out] = a_fecha(c[col_in], fecha_max=date(2030, 12, 31) if col_out == "fecha_fin" else None)
    for col_out, col_in in [("valor", "value"), ("valor_adiciones", "additions_value"),
                            ("valor_total", "value_with_additions"), ("valor_pagado", "paid_value")]:
        out[col_out] = a_monto(c[col_in])
    out.loc[out["valor"] <= 0, "valor"] = np.nan
    out["duracion_dias"] = pd.to_numeric(c["duration_days"], errors="coerce")
    # territorio de la entidad contratante
    out["departamento_original"] = c["entity_department"]
    out["municipio_original"] = c["entity_city"]
    cod = [h.municipio(m, d) for m, d in zip(c["entity_city"], c["entity_department"])]
    cod = [x or h.desde_ubicacion(u) for x, u in zip(cod, c["location"])]
    out["cod_dane"] = cod
    out["cod_departamento"] = [x[:2] if x else h.departamento(d) for x, d in zip(cod, c["entity_department"])]
    # pesos constantes (IPC total)
    fecha_ref = out["fecha_firma"].fillna(out["fecha_inicio"])
    out["valor_real"] = out["valor"] * defl.factor(fecha_ref)
    out["consultas"] = c["consultas"]
    out["fuente_descarga"] = c["fuente_descarga"]
    out["url"] = c["url"]
    # posibles duplicados entre SECOP I y II (misma entidad, proveedor, valor y fecha)
    llave = ["entidad_nit", "nit_proveedor", "valor", "fecha_firma"]
    out["posible_duplicado"] = out.duplicated(llave, keep="first") & out[llave].notna().all(axis=1)
    out["fechas_inconsistentes"] = out["fecha_fin"] < out["fecha_inicio"]
    from escudo.datos.alcance import ANIOS, COD_DANE
    out["en_alcance_cali"] = out["cod_dane"].eq(COD_DANE) & out["fecha_firma"].dt.year.isin(ANIOS)

    despues = {
        "pct_nit_proveedor_valido": pct(out["nit_proveedor"].notna()),
        "pct_nit_con_dv_separado": pct(out["dv_proveedor"].notna()),
        "pct_fecha_firma_valida": pct(out["fecha_firma"].notna()),
        "pct_valor_valido": pct(out["valor"].notna()),
        "pct_municipio_homologado": pct(out["cod_dane"].notna()),
        "pct_departamento_homologado": pct(out["cod_departamento"].notna()),
        "pct_unspsc_valido": pct(out["unspsc_segmento"].notna()),
        "posibles_duplicados_secop_i_ii": int(out["posible_duplicado"].sum()),
        "fechas_fin_antes_de_inicio": int(out["fechas_inconsistentes"].sum()),
        "modalidades_originales": int(c["modality"].nunique()),
        "contratos_por_fuente": out["fuente_descarga"].value_counts().to_dict(),
        "contratos_en_alcance_cali": int(out["en_alcance_cali"].sum()),
        "modalidades_homologadas": out["modalidad"].value_counts().to_dict(),
        "valor_real_base": str(defl.base),
    }
    return out, {"antes": antes, "despues": despues}


def limpiar_sanciones(h) -> tuple[pd.DataFrame, dict]:
    s = pd.read_json(DIR_DATOS_RAW / "croma" / "secop_sanciones.jsonl", lines=True, dtype=False)
    antes = perfil(s.astype(str), ["id"])
    out = pd.DataFrame({
        "id": s["id"].astype(str),
        "nit_proveedor": s["provider_document"].map(lambda v: normalizar_nit(v)[0]),
        "proveedor": s["provider"].map(reparar_texto).str.upper(),
        "entidad": s["entity"].map(reparar_texto),
        "entidad_nit": s["entity_nit"].map(lambda v: normalizar_nit(v)[0]),
        "municipio_original": s["municipality"],
        "resolucion": s["resolution_number"].astype(str),
        "numero_contrato": s["contract_number"].astype(str),
        "valor": a_monto(s["value"]),
        "fecha_publicacion": a_fecha(s["published_date"].astype(str)),
        "fecha_firmeza": a_fecha(s["final_date"].astype(str)),
        "anio": pd.to_numeric(s["year"], errors="coerce"),
        "url": s["url"],
    })
    out["cod_dane"] = out["municipio_original"].map(lambda m: h.municipio(m))
    out = out.drop_duplicates("id")
    return out, {"antes": antes, "despues": {
        "pct_nit_valido": pct(out["nit_proveedor"].notna()),
        "pct_municipio_homologado": pct(out["cod_dane"].notna()),
        "proveedores_sancionados_unicos": int(out["nit_proveedor"].nunique()),
    }}


# =============================================================================== TVEC
def limpiar_tvec(h, defl: Deflactor) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    it = pd.read_csv(DIR_DATOS_RAW / "tvec" / "tvec_items.csv", dtype=str)
    od = pd.read_csv(DIR_DATOS_RAW / "tvec" / "tvec_ordenes.csv", dtype=str)
    antes = {"items": perfil(it), "ordenes": perfil(od, ["identificador_de_la_orden"])}

    dup = it.duplicated(keep="first")
    it = it[~dup].copy()
    od = od.drop_duplicates("identificador_de_la_orden")
    it = it.merge(od.add_prefix("o_"), left_on="orden_de_compra", right_on="o_identificador_de_la_orden", how="left")

    it["item"] = it["item"].map(reparar_texto)
    it["unidad_de_medida"] = it["unidad_de_medida"].map(reparar_texto)
    it["producto"] = it["item"].map(clasificar)
    t = it[it["producto"].notna()].copy()
    t["rubro"] = t["producto"].map(lambda p: POR_CODIGO[p].rubro)
    t["unidad_base"] = t["producto"].map(lambda p: POR_CODIGO[p].unidad_base)
    fr = [factor_presentacion(d, u, b) for d, u, b in zip(t["item"], t["unidad_de_medida"], t["unidad_base"])]
    t["factor_conversion"] = [f for f, _ in fr]
    t["regla_presentacion"] = [r for _, r in fr]
    # Acuerdos marco: comparar solo dentro del mismo ítem de catálogo; si es L/KG sin volumen
    # conocido, la unidad de comparación es la unidad de catálogo.
    t["variante"] = t["item"].map(variante_catalogo)
    t["grupo_comparacion"] = t["variante"].fillna("MERCADO_ABIERTO")
    t["unidad_comparacion"] = np.where(
        (t["regla_presentacion"] == "acuerdo_marco_xN") & t["unidad_base"].isin(["L", "KG"]),
        "UND_CATALOGO", t["unidad_base"])
    t["precio_unitario"] = a_monto(t["price"])
    t["cantidad"] = a_monto(t["qty"])
    t["valor_linea"] = a_monto(t["line_total"])
    t["fecha"] = a_fecha(t["fecha"]).fillna(a_fecha(t["o_fecha"]))
    # NIT: el ítem casi nunca lo trae; se completa con la orden
    nit_item = t["nit_proveedor"].map(lambda v: normalizar_nit(v)[0])
    t["nit_proveedor_norm"] = nit_item.fillna(t["o_nit_proveedor"].map(lambda v: normalizar_nit(v)[0]))
    t["proveedor_norm"] = t["provedor"].where(~t["provedor"].map(es_nulo), t["o_proveedor"]).map(reparar_texto)
    t["entidad_norm"] = t["entidad"].where(~t["entidad"].map(es_nulo), t["o_entidad"]).map(reparar_texto)
    t["entidad_nit_norm"] = t["nit_entidad"].map(lambda v: normalizar_nit(v)[0]).fillna(
        t["o_nit_entidad"].map(lambda v: normalizar_nit(v)[0]))
    t["cod_dane"] = [h.municipio(c, d) for c, d in zip(t["o_ciudad"], t["o_departamento"])]
    t["cod_departamento"] = [x[:2] if x else h.departamento(d) for x, d in zip(t["cod_dane"], t["o_departamento"])]

    # Precio por unidad base (L, KG, UND) y en pesos constantes
    t["precio_base"] = t["precio_unitario"] / t["factor_conversion"]
    serie = np.where(t["rubro"] == "ALIM", "ipc_alimentos", "ipc_total")
    t["precio_base_real"] = np.nan
    for s in ("ipc_total", "ipc_alimentos"):
        m = serie == s
        t.loc[m, "precio_base_real"] = t.loc[m, "precio_base"] * defl.factor(t.loc[m, "fecha"], s)
    t["valido_para_referencia"] = (
        t["precio_base_real"].notna() & (t["precio_unitario"] > 0) & (t["cantidad"] > 0) & t["fecha"].notna()
    )
    llave = ["producto", "grupo_comparacion", "unidad_comparacion"]
    med = t[t["valido_para_referencia"]].groupby(llave)["precio_base_real"].median().rename("_med")
    med = t[llave].join(med, on=llave)["_med"]
    t["posible_error_unidad"] = t["valido_para_referencia"] & (
        (t["precio_base_real"] > med * FACTOR_ERROR_UNIDAD) | (t["precio_base_real"] < med / FACTOR_ERROR_UNIDAD)
    )

    precios = pd.DataFrame({
        "fuente": "TVEC",
        "id_origen": t["orden_de_compra"],
        "fecha": t["fecha"],
        "entidad": t["entidad_norm"],
        "entidad_nit": t["entidad_nit_norm"],
        "nit_proveedor": t["nit_proveedor_norm"],
        "proveedor": t["proveedor_norm"],
        "producto_original": t["item"],
        "producto_normalizado": t["producto"],
        "rubro": t["rubro"],
        "unidad_original": t["unidad_de_medida"],
        "unidad_base": t["unidad_base"],
        "variante_catalogo": t["variante"],
        "grupo_comparacion": t["grupo_comparacion"],
        "unidad_comparacion": t["unidad_comparacion"],
        "factor_conversion": t["factor_conversion"],
        "regla_presentacion": t["regla_presentacion"],
        "cantidad": t["cantidad"],
        "precio_unitario": t["precio_unitario"],
        "precio_base": t["precio_base"],
        "precio_base_real": t["precio_base_real"],
        "departamento": t["cod_departamento"].map(h.nombre_dpto),
        "cod_departamento": t["cod_departamento"],
        "municipio": t["cod_dane"].map(h.nombre_mpio),
        "cod_dane": t["cod_dane"],
        "valido_para_referencia": t["valido_para_referencia"],
        "posible_error_unidad": t["posible_error_unidad"],
    })

    # Tabla de referencia de precios (Modelo 1 · IQR) por producto, sin posibles errores de unidad
    filas = []
    ok = precios[precios["valido_para_referencia"] & ~precios["posible_error_unidad"]]
    for (prod, grupo, unidad), g in ok.groupby(["producto_normalizado", "grupo_comparacion", "unidad_comparacion"]):
        ref = referencia_precios(g["precio_base_real"])
        if ref is None:
            continue
        filas.append({
            "producto": prod, "grupo_comparacion": grupo, "unidad": unidad,
            "rubro": POR_CODIGO[prod].rubro, "n": len(g),
            "desde": g["fecha"].min().date(), "hasta": g["fecha"].max().date(),
            **{k: round(v, 2) for k, v in vars(ref).items() if k != "n"},
        })
    referencia = pd.DataFrame(filas)

    despues = {
        "items_descargados": int(len(dup)),
        "items_duplicados_exactos_eliminados": int(dup.sum()),
        "pct_items_con_orden": pct(it["o_identificador_de_la_orden"].notna()),
        "items_clasificados_en_catalogo": int(len(t)),
        "pct_items_clasificados": pct(it["producto"].notna()),
        "pct_presentacion_detectada": pct(t["factor_conversion"].notna()),
        "reglas_presentacion": t["regla_presentacion"].value_counts().to_dict(),
        "pct_validos_para_referencia": pct(t["valido_para_referencia"]),
        "posibles_errores_de_unidad": int(t["posible_error_unidad"].sum()),
        "pct_items_acuerdo_marco": pct(t["variante"].notna()),
        "grupos_de_comparacion_con_referencia": int(len(referencia)),
        "pct_nit_proveedor_valido": pct(precios["nit_proveedor"].notna()),
        "pct_municipio_homologado": pct(precios["cod_dane"].notna()),
        "pct_departamento_homologado": pct(precios["cod_departamento"].notna()),
        "items_por_producto": precios["producto_normalizado"].value_counts().to_dict(),
        "rango_fechas": [str(precios["fecha"].min().date()), str(precios["fecha"].max().date())],
        "precio_real_base": str(defl.base),
    }
    return precios, referencia, {"antes": antes, "despues": despues}


# =============================================================================== proveedores
def limpiar_registro(h) -> tuple[pd.DataFrame, dict]:
    r = pd.read_csv(DIR_DATOS_RAW / "secop" / "proveedores_registrados.csv", dtype=str)
    antes = perfil(r, ["nit"])
    out = pd.DataFrame({
        "nit_proveedor": r["nit"].map(lambda v: normalizar_nit(v)[0]),
        "codigo_secop": r["codigo"],
        "nombre": r["nombre"].map(reparar_texto).str.upper(),
        "es_entidad": r["es_entidad"].eq("Si"),
        "esta_activa": r["esta_activa"].eq("Si"),
        "fecha_registro_secop": a_fecha(r["fecha_creacion"]),
        "categoria_principal": r["codigo_categoria_principal"].where(~r["codigo_categoria_principal"].map(es_nulo)),
        "tipo_empresa": r["tipo_empresa"],
        "es_pyme": r["espyme"].str.upper().map({"SI": True, "NO": False}),
        "cod_dane": r["ubicacion"].str.extract(r"(\d{5})$")[0],
    })
    out["cod_dane"] = out["cod_dane"].fillna(pd.Series([h.municipio(m, d) for m, d in zip(r["municipio"], r["departamento"])]))
    # Un NIT puede tener varias cuentas: se conserva la más antigua (antigüedad en SECOP)
    out = out.sort_values("fecha_registro_secop").drop_duplicates("nit_proveedor", keep="first")
    out["antiguedad_secop_anios"] = ((pd.Timestamp(date.today()) - out["fecha_registro_secop"]).dt.days / 365.25).round(1)
    return out, {"antes": antes, "despues": {
        "proveedores_unicos": int(len(out)),
        "cuentas_duplicadas_por_nit": int(antes["duplicados_clave"] or 0),
        "pct_con_fecha_registro": pct(out["fecha_registro_secop"].notna()),
        "pct_municipio_homologado": pct(out["cod_dane"].notna()),
    }}


def dimension_proveedores(contratos, precios, registro, sanciones) -> tuple[pd.DataFrame, dict]:
    from scripts.enriquecer_rues import aplanar
    archivos = sorted((DIR_DATOS_RAW / "croma" / "rues").glob("*.json"))
    rues = pd.DataFrame([aplanar(f.stem, json.loads(f.read_text(encoding="utf-8"))) for f in archivos])
    rues["ciiu_principal"] = rues["ciiu_principal"].astype(str).str.replace(r"\.0$", "", regex=True)
    g = contratos.dropna(subset=["nit_proveedor"]).groupby("nit_proveedor")
    base = pd.DataFrame({
        "proveedor": g["proveedor"].agg(lambda s: s.mode().iat[0] if not s.mode().empty else None),
        "n_contratos_secop": g.size(),
        "valor_real_secop": g["valor_real"].sum(),
        "es_pyme_secop": g["proveedor_es_pyme"].first(),
    })
    tv = precios.dropna(subset=["nit_proveedor"]).groupby("nit_proveedor")
    base = base.join(pd.DataFrame({"n_items_tvec": tv.size(), "proveedor_tvec": tv["proveedor"].first()}), how="outer")
    base["proveedor"] = base["proveedor"].fillna(base.pop("proveedor_tvec"))
    base = base.join(registro.set_index("nit_proveedor")[["fecha_registro_secop", "antiguedad_secop_anios",
                                                          "tipo_empresa", "es_pyme", "categoria_principal"]])
    base = base.join(rues.set_index("nit").drop(columns=["fuente"]).add_prefix("rues_"))
    base["rues_fuente"] = np.where(base["rues_encontrado"].notna(), "RUES (vía Croma)", "NO CONSULTADO")
    base["sancionado_secop"] = base.index.isin(set(sanciones["nit_proveedor"].dropna()))
    base = base.reset_index().rename(columns={"index": "nit_proveedor"})
    return base, {
        "proveedores": int(len(base)),
        "pct_en_registro_secop_ii": pct(base["fecha_registro_secop"].notna()),
        "pct_con_rues_real": pct(base["rues_fuente"].eq("RUES (vía Croma)")),
        "sancionados": int(base["sancionado_secop"].sum()),
        "en_secop_y_tvec": int((base["n_contratos_secop"].notna() & base["n_items_tvec"].notna()).sum()),
    }


# =============================================================================== reporte
def _tabla_nulos(p: dict, top: int = 8) -> str:
    filas = [f"| `{c}` | {v} % |" for c, v in list(p["pct_nulos"].items())[:top] if v > 0]
    return "| Columna | % nulos (incl. 'No definido') |\n|---|---|\n" + ("\n".join(filas) or "| — | 0 % |")


def escribir_reporte(cal: dict, referencia: pd.DataFrame) -> None:
    def bloque(nombre: str, antes: dict, despues: dict) -> str:
        dup = f"duplicados exactos: **{antes['duplicados_exactos']}**"
        if antes.get("duplicados_clave") is not None:
            dup += f" · duplicados por `{', '.join(antes['clave'])}`: **{antes['duplicados_clave']}**"
        lineas = "\n".join(f"- `{k}`: {v}" for k, v in despues.items() if not isinstance(v, dict))
        return (f"### {nombre}\n\n**Crudo:** {antes['filas']:,} filas · {antes['columnas']} columnas · {dup}\n\n"
                f"{_tabla_nulos(antes)}\n\n**Después de limpieza:**\n{lineas}\n")

    ref_md = referencia.to_markdown(index=False) if not referencia.empty else "_Sin datos_"
    tv = cal["tvec"]
    md = f"""# Reporte de calidad de datos

_Generado automáticamente por `python -m scripts.ingenieria_datos` el {date.today()}._
Montos en pesos colombianos (COP). Precios reales en pesos constantes de **{tv['despues']['precio_real_base']}**
(IPC BanRep base dic/2018 = 100; alimentos con IPC de alimentos).

{bloque("SECOP I/II — contratos de emergencia (Croma)", cal["contratos"]["antes"], cal["contratos"]["despues"])}
**Modalidades homologadas:** {json.dumps(cal["contratos"]["despues"]["modalidades_homologadas"], ensure_ascii=False)}

{bloque("SECOP — sanciones a contratistas (Croma)", cal["sanciones"]["antes"], cal["sanciones"]["despues"])}
{bloque("TVEC — compras por ítem (datos.gov.co 3hdv-smhz)", tv["antes"]["items"], tv["despues"])}
**Ítems por producto:** {json.dumps(tv["despues"]["items_por_producto"], ensure_ascii=False)}

**Reglas de presentación:** {json.dumps(tv["despues"]["reglas_presentacion"], ensure_ascii=False)}

{bloque("TVEC — órdenes de compra (datos.gov.co rgxm-mmea)", tv["antes"]["ordenes"], {})}
{bloque("SECOP II — proveedores registrados (datos.gov.co qmzu-gj57)", cal["registro"]["antes"], cal["registro"]["despues"])}
### Dimensión de proveedores (SECOP + TVEC + registro + RUES + sanciones)

{chr(10).join(f"- `{k}`: {v}" for k, v in cal["proveedores"].items())}

## Referencia de precios por producto (insumo Modelo 1 · IQR)

Precio por unidad base en pesos constantes; excluye ítems sin presentación y posibles errores de unidad.

{ref_md}
"""
    REPORTE.parent.mkdir(parents=True, exist_ok=True)
    REPORTE.write_text(md, encoding="utf-8")


# =============================================================================== main
def main() -> None:
    LIMPIO.mkdir(parents=True, exist_ok=True)
    h, defl = homologador(), Deflactor()
    cal = {}
    log.info("SECOP contratos…")
    contratos, cal["contratos"] = limpiar_contratos(h, defl)
    log.info("SECOP sanciones…")
    sanciones, cal["sanciones"] = limpiar_sanciones(h)
    log.info("TVEC…")
    precios, referencia, cal["tvec"] = limpiar_tvec(h, defl)
    log.info("Registro de proveedores…")
    registro, cal["registro"] = limpiar_registro(h)
    log.info("Dimensión de proveedores…")
    proveedores, cal["proveedores"] = dimension_proveedores(contratos, precios, registro, sanciones)

    tablas = {"contratos_secop": contratos, "sanciones_secop": sanciones, "precios_tvec": precios,
              "referencia_precios": referencia, "proveedores_registro": registro, "proveedores": proveedores}
    for nombre, df in tablas.items():
        df.to_parquet(LIMPIO / f"{nombre}.parquet", index=False)
        log.info("→ limpio/%s.parquet (%s filas)", nombre, len(df))
    (LIMPIO / "calidad.json").write_text(json.dumps(cal, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    escribir_reporte(cal, referencia)
    log.info("→ %s", REPORTE.relative_to(RAIZ))


if __name__ == "__main__":
    main()
