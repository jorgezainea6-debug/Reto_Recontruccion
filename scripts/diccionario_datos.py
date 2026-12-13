"""Genera docs/diccionario_datos.md desde el esquema REAL de ClickHouse (system.columns) más las descripciones
de este archivo. Así el diccionario no se desactualiza: si una tabla cambia, se vuelve a generar.

    python -m scripts.diccionario_datos            # requiere CLICKHOUSE_* (local o Cloud)
"""

from __future__ import annotations

import datetime as dt

from dotenv import load_dotenv

from escudo.config import RAIZ

load_dotenv(RAIZ / ".env")
SALIDA = RAIZ / "docs" / "diccionario_datos.md"

# tabla → (descripción, grano, origen, clase de dato)
#   clase: PUBLICO (fuente abierta, sin personas naturales) · SEUDONIMIZADO (NIT/usuario como huella)
#          INTERNO (operación de la plataforma, sin datos personales) · RESTRINGIDO (puede contener datos personales)
TABLAS = {
    # ---- raw
    "raw_secop_contratos": ("Contratos de emergencia SECOP I/II vía Croma, registro original sin datos de personas naturales.",
                            "1 fila por contrato", "Croma `secop_contratos_emergencia`", "PUBLICO"),
    "raw_secop_cali": ("Contratos de Cali (SECOP I y II, datos.gov.co) de 2010–2011, 2020–2022 y 2026.", "1 fila por contrato",
                       "datos.gov.co f789-7hwg, jbjy-vk9h; Croma", "PUBLICO"),
    "raw_secop_sanciones": ("Multas y sanciones a contratistas.", "1 fila por sanción", "Croma `secop_sanciones`", "PUBLICO"),
    "raw_tvec_items": ("Ítems de órdenes de la Tienda Virtual del Estado (precio unitario por producto).", "1 fila por ítem",
                       "datos.gov.co 3hdv-smhz", "PUBLICO"),
    "raw_tvec_ordenes": ("Órdenes de compra de la TVEC (entidad, proveedor, fecha, total).", "1 fila por orden",
                         "datos.gov.co rgxm-mmea", "PUBLICO"),
    "raw_proveedores_registro": ("Proveedores registrados en SECOP II (sin contacto ni representantes).", "1 fila por proveedor",
                                 "datos.gov.co qmzu-gj57", "PUBLICO"),
    "raw_rues": ("Consulta RUES por NIT (matrícula, renovación, CIIU, financieros).", "1 fila por NIT consultado", "Croma RUES", "PUBLICO"),
    "raw_dane_municipios": ("Censo 2018 e IPM municipal.", "1 fila por municipio", "Croma DANE", "PUBLICO"),
    "raw_ipc": ("IPC total y de alimentos (deflactor).", "1 fila por mes y serie", "Croma BanRep", "PUBLICO"),
    "raw_eventos_outbox": ("Aterrizaje de eventos del backend (`npm run sync:events`, DDL en database/clickhouse/): payload "
                           "completo, incluye `usuario_id`. Acceso solo técnico; los tableros usan processed_eventos_outbox.",
                           "1 fila por event_id (ReplacingMergeTree)", "PostgreSQL `escudo.outbox` (backend, Persona 1)",
                           "RESTRINGIDO"),
    # ---- processed (históricos)
    "processed_contratos": ("Contratos limpios: NIT normalizado, modalidad homologada, UNSPSC, valores en pesos reales, territorio DIVIPOLA.",
                            "1 fila por contrato", "raw_secop_*", "PUBLICO"),
    "processed_precios": ("Precios unitarios TVEC/SECOP normalizados a unidad base y deflactados.", "1 fila por ítem",
                          "raw_tvec_*, raw_secop_cali", "PUBLICO"),
    "processed_referencia_precios": ("Referencias IQR por producto y territorio (municipio → departamento → nacional).",
                                     "1 fila por producto × territorio", "processed_precios", "PUBLICO"),
    "processed_proveedores": ("Perfil del proveedor: historial SECOP/TVEC, RUES, sanciones.", "1 fila por NIT", "raw_*", "PUBLICO"),
    "processed_sanciones": ("Sanciones limpias con NIT normalizado.", "1 fila por sanción", "raw_secop_sanciones", "PUBLICO"),
    "processed_municipios": ("Municipios con población, IPM y privaciones (DANE).", "1 fila por municipio", "raw_dane_municipios", "PUBLICO"),
    "processed_ipc": ("Índices de precios mensuales.", "1 fila por mes", "raw_ipc", "PUBLICO"),
    # ---- processed (backend, foto de solo lectura)
    "processed_eventos_outbox": ("Eventos del backend MINIMIZADOS: `usuario_id` → `usuario_huella`; sin justificaciones, "
                                 "soportes ni contacto.", "1 fila por event_id (ReplacingMergeTree)",
                                 "raw_eventos_outbox → scripts/consumir_outbox", "SEUDONIMIZADO"),
    "processed_solicitudes": ("Decisiones de solicitudes desde los eventos (incluye evaluaciones sin reserva).", "1 fila por evento",
                              "processed_eventos_outbox", "INTERNO"),
    "processed_solicitudes_estado": ("Estado actual de cada solicitud con la señal de precio del Modelo 1 (para impacto).",
                                     "1 fila por solicitud", "PostgreSQL `escudo.solicitudes`", "INTERNO"),
    "processed_necesidades": ("Necesidades territoriales registradas.", "1 fila por necesidad", "PostgreSQL", "INTERNO"),
    "processed_asignaciones": ("Asignaciones con su solicitud (monto vigente = aprobado − cancelado).", "1 fila por asignación",
                               "PostgreSQL", "INTERNO"),
    "processed_recibidos": ("Constancias de recibido y su estado de validación.", "1 fila por recibido", "PostgreSQL", "INTERNO"),
    "processed_dim_proveedores": ("Dimensión proveedor: tamaño, nivel del Modelo 2 y NIT como huella.", "1 fila por proveedor",
                                  "PostgreSQL + Modelo 2", "SEUDONIMIZADO"),
    "processed_dim_municipios": ("Dimensión municipio de la emergencia.", "1 fila por municipio", "PostgreSQL", "INTERNO"),
    "processed_dim_productos": ("Dimensión producto con su código de catálogo del Modelo 1.", "1 fila por producto", "PostgreSQL", "INTERNO"),
    "processed_dim_rubros": ("Dimensión rubro con estado presupuestal actual (ABIERTO, RESERVADO, EXCEDIDO…).", "1 fila por rubro",
                             "PostgreSQL `v_presupuesto_rubros`", "INTERNO"),
    # ---- results
    "results_precios_cali": ("Compras de Cali evaluadas por el Modelo 1 (IQR + GB P95) con estado y efecto en el motor.",
                             "1 fila por compra", "Modelo 1", "PUBLICO"),
    "results_proveedores": ("Proveedores evaluados por el Modelo 2 (Isolation Forest): percentil por segmento, nivel y explicación.",
                            "1 fila por NIT", "Modelo 2", "PUBLICO"),
    "results_metricas": ("Métricas de evaluación de los modelos por versión.", "1 fila por modelo × métrica", "entrenamiento", "PUBLICO"),
    "results_distribucion_precios": ("Percentiles de precio real por producto y territorio (Laboratorio).", "1 fila por percentil",
                                     "Modelo 1", "PUBLICO"),
    "results_indicadores_region": ("Indicadores por departamento: contratos, proveedores ALTO, precios marcados, exceso estimado.",
                                   "1 fila por departamento", "Modelos 1 y 2", "PUBLICO"),
    "results_impacto": ("Cifras de escala del análisis histórico (docs/impacto.md).", "1 fila por indicador", "Modelos 1 y 2", "PUBLICO"),
    "results_cobertura": ("Cobertura por necesidad: asignada y recibida validada frente a la necesidad.", "1 fila por necesidad",
                          "foto PostgreSQL", "INTERNO"),
    "results_equidad": ("Brechas territoriales y por tamaño de proveedor (formato largo).", "1 fila por dimensión × grupo × indicador",
                        "foto PostgreSQL + eventos", "INTERNO"),
    "results_impacto_monetario": ("Embudo del gasto con controles y valores observados, retenidos, bloqueados y ahorrados (COP).",
                                  "1 fila por emergencia × dimensión × grupo × indicador", "foto PostgreSQL", "INTERNO"),
    "results_ahorro_evidencia": ("Cada ahorro demostrable con su cálculo y los IDs de evidencia (sin evidencia no hay ahorro).",
                                 "1 fila por ahorro", "foto PostgreSQL", "INTERNO"),
}

# columnas recurrentes
GLOSARIO = {
    "nit_proveedor": "NIT del proveedor normalizado (sin DV). En tablas publicadas fuera de ClickHouse se usa `nit_huella`.",
    "nit_huella": "SHA-256 de `escudo:{nit}`: permite cruzar sin exponer el NIT.",
    "usuario_huella": "SHA-256 de `escudo-outbox:{usuario_id}`.",
    "cod_dane": "Código DIVIPOLA de 5 dígitos (municipio).",
    "precio_base_real": "Precio por unidad base en pesos constantes de la fecha de corte del IPC.",
    "estado": "Estado del registro o del modelo; ver el contrato en docs/integracion.md.",
    "efecto_motor": "NINGUNO · AVISO · REVISION. Los modelos nunca bloquean.",
    "es_demo": "1 = dato sintético de demostración; se excluye de informes reales y entrenamiento.",
    "valor_cop": "Pesos colombianos corrientes, salvo que la columna diga `_real`.",
    "calculado_en": "Momento del cálculo (UTC).",
    "cargado_en": "Momento de la carga a ClickHouse.",
    "registro": "JSON del registro original de la fuente, sin campos de personas naturales.",
    "evidencia": "JSON con los IDs de las filas de PostgreSQL que sustentan el valor.",
    "calculo": "JSON con los insumos del cálculo (precio, límite, cantidad, disponible…).",
}


def main() -> None:
    from escudo.db.clickhouse import get_client

    ch = get_client()
    bd = ch.database or "escudo"
    filas = ch.query(f"""SELECT c.table, c.name, c.type, t.total_rows
                         FROM system.columns c JOIN system.tables t ON t.database = c.database AND t.name = c.table
                         WHERE c.database = '{bd}' AND c.table NOT LIKE '%__nueva' ORDER BY c.table, c.position""").result_rows
    tablas: dict[str, dict] = {}
    for tabla, col, tipo, n in filas:
        tablas.setdefault(tabla, {"n": n, "cols": []})["cols"].append((col, tipo))

    capas = [("raw_", "Capa raw — registro original para trazabilidad"), ("processed_", "Capa processed — datos limpios y dimensiones"),
             ("results_", "Capa results — salidas de modelos e indicadores")]
    out = [
        "# Diccionario de datos — ClickHouse (base `escudo`)", "",
        f"_Generado por `python -m scripts.diccionario_datos` el {dt.date.today()} desde `system.columns`; no editar a mano._", "",
        "PostgreSQL (backend de Persona 1) es la **fuente oficial** de saldos, asignaciones, facturas, pagos y auditoría; su",
        "diccionario está en sus migraciones (`database/migrations`). ClickHouse guarda históricos, resultados de modelos e",
        "indicadores; **nunca** decide una transacción.", "",
        "**Clases de dato** (ver [proteccion_datos.md](proteccion_datos.md)): `PUBLICO` fuente abierta sin personas naturales ·",
        "`SEUDONIMIZADO` identificadores como huella · `INTERNO` operación de la plataforma sin datos personales ·",
        "`RESTRINGIDO` puede contener datos personales, acceso solo técnico.", "",
        "## Glosario de columnas recurrentes", "", "| Columna | Significado |", "|---|---|",
        *[f"| `{k}` | {v} |" for k, v in GLOSARIO.items()], "",
        "## Resumen de tablas", "", "| Tabla | Clase | Filas | Grano | Origen | Descripción |", "|---|---|---:|---|---|---|",
    ]
    for t in sorted(tablas, key=lambda x: ([p for p, _ in capas].index(next((p for p, _ in capas if x.startswith(p)), "results_")), x)):
        d, g, o, c = TABLAS.get(t, ("_(sin descripción: agregar en scripts/diccionario_datos.py)_", "", "", ""))
        out.append(f"| `{t}` | {c} | {tablas[t]['n'] or 0:,} | {g} | {o} | {d} |")
    for prefijo, titulo in capas:
        sel = [t for t in sorted(tablas) if t.startswith(prefijo)]
        if not sel:
            continue
        out += ["", f"## {titulo}"]
        for t in sel:
            d = TABLAS.get(t, ("",))[0]
            out += ["", f"### `{t}`", "", d, "", "| Columna | Tipo | Nota |", "|---|---|---|"]
            out += [f"| `{c}` | `{tp}` | {GLOSARIO.get(c, '')} |" for c, tp in tablas[t]["cols"]]
    SALIDA.write_text("\n".join(out) + "\n", encoding="utf-8")
    faltan = sorted(set(tablas) - set(TABLAS))
    print(f"→ {SALIDA.relative_to(RAIZ)} · {len(tablas)} tablas" + (f" · sin descripción: {faltan}" if faltan else ""))


if __name__ == "__main__":
    main()
