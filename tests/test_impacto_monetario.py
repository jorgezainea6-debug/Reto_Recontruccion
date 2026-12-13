"""Adenda §5: impacto monetario y ahorro solo con evidencia (sin bases de datos: foto sintética)."""

import json

import pandas as pd
import pytest

from escudo.integracion import indicadores as ind

E = "em-1"


def foto():
    sol = pd.DataFrame([
        # bloqueada por sobreprecio CRITICO: ahorro = (5000 − 2000) × 100 = 300.000
        dict(solicitud_id="s-crit", estado="BLOQUEADA", precio_unitario=5000.0, cantidad=100.0, monto_total=500000.0,
             precio_estado="CRITICO", precio_limite_superior=2000.0, precio_referencia=1500.0, precio_observaciones=40,
             precio_version="0.2.0", precio_efecto="REVISION", proveedor_efecto="NINGUNO", riesgo_integral="ALTO"),
        # en revisión con RIESGO_ALTO: retenido (potencial), NO ahorro
        dict(solicitud_id="s-rev", estado="REVISION", precio_unitario=3000.0, cantidad=10.0, monto_total=30000.0,
             precio_estado="RIESGO_ALTO", precio_limite_superior=2000.0, precio_referencia=1500.0, precio_observaciones=40,
             precio_version="0.2.0", precio_efecto="REVISION", proveedor_efecto="NINGUNO", riesgo_integral="ALTO"),
        # bloqueada por cupo con precio NORMAL: bloqueada pero sin ahorro de precio
        dict(solicitud_id="s-cupo", estado="BLOQUEADA", precio_unitario=1000.0, cantidad=10.0, monto_total=10000.0,
             precio_estado="NORMAL", precio_limite_superior=2000.0, precio_referencia=1500.0, precio_observaciones=40,
             precio_version="0.2.0", precio_efecto="NINGUNO", proveedor_efecto="AVISO", riesgo_integral="BAJO"),
        # asignadas: una con aviso (observada) y otra limpia
        dict(solicitud_id="s-a1", estado="ASIGNADA", precio_unitario=1000.0, cantidad=100.0, monto_total=100000.0,
             precio_estado="ATENCION", precio_limite_superior=2000.0, precio_referencia=900.0, precio_observaciones=40,
             precio_version="0.2.0", precio_efecto="AVISO", proveedor_efecto="NINGUNO", riesgo_integral="MEDIO"),
        dict(solicitud_id="s-a2", estado="ASIGNADA", precio_unitario=500.0, cantidad=100.0, monto_total=50000.0,
             precio_estado="NORMAL", precio_limite_superior=2000.0, precio_referencia=500.0, precio_observaciones=40,
             precio_version="0.2.0", precio_efecto="NINGUNO", proveedor_efecto="NINGUNO", riesgo_integral="BAJO"),
    ]).assign(emergencia_id=E, municipio_id="76001", rubro_id="r-1", proveedor_id="p-1", es_demo=True, motivos="[]")
    asig = pd.DataFrame([
        dict(asignacion_id="a-1", solicitud_id="s-a1", proveedor_id="p-1", monto_aprobado=100000.0, monto_cancelado=0.0,
             precio_unitario=1000.0, cantidad=100.0),
        dict(asignacion_id="a-2", solicitud_id="s-a2", proveedor_id="p-2", monto_aprobado=50000.0, monto_cancelado=10000.0,
             precio_unitario=500.0, cantidad=100.0),
    ]).assign(emergencia_id=E, municipio_id="76001", rubro_id="r-1")
    fac = pd.DataFrame([
        dict(factura_id="f-1", asignacion_id="a-1", cantidad=100.0, precio_unitario=1000.0, monto_total=100000.0, estado="VALIDADA"),
        dict(factura_id="f-2", asignacion_id="a-2", cantidad=80.0, precio_unitario=500.0, monto_total=40000.0, estado="PENDIENTE"),
    ]).assign(emergencia_id=E)
    rec = pd.DataFrame([
        dict(recibido_id="r-1", asignacion_id="a-1", factura_id="f-1", cantidad_recibida=60.0, estado="VALIDADO"),
        dict(recibido_id="r-2", asignacion_id="a-1", factura_id="f-1", cantidad_recibida=40.0, estado="PENDIENTE"),
    ])
    pag = pd.DataFrame([dict(pago_id="pg-1", factura_id="f-1", monto=60000.0, estado="CONFIRMADO", es_simulado=True)])
    alertas = pd.DataFrame([
        dict(alerta_id="al-1", solicitud_id="s-crit", factura_id=None, estado="ABIERTA"),
        dict(alerta_id="al-2", solicitud_id=None, factura_id="f-2", estado="ABIERTA"),
    ]).assign(emergencia_id=E)
    dup = dict(asignacion_id="a-1", factura_id=None, monto=None, cantidad=100.0, precio_unitario=1000.0,
               huella_documento="h-1", disponible_pago=None, motivos='["FACTURA_DUPLICADA"]', facturas_coincidentes='["f-1"]')
    exc = dict(asignacion_id=None, factura_id="f-1", cantidad=None, precio_unitario=None, huella_documento=None,
               motivos='["MONTO_EXCEDE_DISPONIBLE"]', facturas_coincidentes="[]")
    ib = pd.DataFrame([
        {**dup, "intento_id": "i-1", "created_at": 1},
        {**dup, "intento_id": "i-2", "created_at": 2},  # reintento del mismo documento: no suma
        {**exc, "intento_id": "i-3", "created_at": 3, "monto": 100000.0, "disponible_pago": 40000.0},
        {**exc, "intento_id": "i-4", "created_at": 4, "monto": 70000.0, "disponible_pago": 40000.0},  # misma factura
    ]).assign(emergencia_id=E)
    return {
        "solicitudes": sol, "asignaciones": asig, "facturas": fac, "recibidos": rec, "pagos": pag, "alertas": alertas,
        "intentos_bloqueados": ib,
        "proveedor_emergencia": pd.DataFrame([dict(proveedor_id="p-1", emergencia_id=E, estado_validacion="VALIDADO"),
                                              dict(proveedor_id="p-2", emergencia_id=E, estado_validacion="PENDIENTE")]),
        "rubros": pd.DataFrame([dict(rubro_id="r-1", emergencia_id=E, rubro_codigo="AGUA", activo=True, estado_rubro="ABIERTO")]),
    }


def valores(df, dimension="global"):
    return df[df["dimension"] == dimension].set_index(["grupo", "indicador"])["valor_cop"]


def test_ahorro_solo_con_evidencia_y_sin_duplicar_reintentos():
    ah = ind.ahorro_con_evidencia(foto()).set_index("tipo_ahorro")
    assert set(ah.index) == {"SOBREPRECIO_EVITADO", "DOBLE_FACTURACION_EVITADA", "PAGO_EN_EXCESO_EVITADO"}
    assert ah.loc["SOBREPRECIO_EVITADO", "valor_cop"] == pytest.approx(300000)  # contra el límite, no la mediana
    assert ah.loc["DOBLE_FACTURACION_EVITADA", "valor_cop"] == pytest.approx(100000)  # una vez por huella
    assert ah.loc["PAGO_EN_EXCESO_EVITADO", "valor_cop"] == pytest.approx(60000)  # el mayor por factura
    ev = json.loads(ah.loc["SOBREPRECIO_EVITADO", "evidencia"])
    assert ev == {"solicitud_id": "s-crit", "estado": "BLOQUEADA", "alertas": ["al-1"]}
    assert json.loads(ah.loc["DOBLE_FACTURACION_EVITADA", "evidencia"])["facturas_coincidentes"] == ["f-1"]
    assert "s-rev" not in ah["entidad_id"].tolist()  # lo que está en revisión no es ahorro


def test_embudo_y_valores_observado_retenido_bloqueado():
    v = valores(ind.impacto_monetario(foto()))["emergencia"]
    assert v["asignado_vigente_cop"] == 140000
    assert v["gasto_proveedor_validado_cop"] == 100000  # p-2 sin validar
    assert v["gasto_rubro_aprobado_cop"] == 140000
    assert v["facturado_validado_cop"] == 100000
    assert v["recibido_validado_cop"] == 60000  # 60 validados × 1.000; el pendiente no cuenta
    assert v["pagado_cop"] == v["pagado_simulado_cop"] == 60000
    assert v["gasto_trazable_completo_cop"] == 60000 and v["pct_pagado_trazable"] == 100
    assert v["valor_observado_cop"] == 100000  # s-a1 con aviso
    assert v["valor_retenido_cop"] == 30000 + 40000  # solicitud en revisión + factura pendiente con alerta abierta
    assert v["valor_retenido_sobreprecio_cop"] == 10000  # (3000 − 2000) × 10, solo potencial
    # bloqueadas (500.000 + 10.000) + intentos (2 × 100.000 + 100.000 + 70.000)
    assert v["valor_bloqueado_cop"] == 510000 + 370000
    assert v["valor_ahorrado_cop"] == 460000
    assert valores(ind.impacto_monetario(foto()), "ahorro")["SOBREPRECIO_EVITADO"]["valor_ahorrado_cop"] == 300000


def test_desglose_por_municipio_y_rubro_y_definiciones():
    df = ind.impacto_monetario(foto())
    assert {"global", "municipio", "rubro", "ahorro"} <= set(df["dimension"])
    assert valores(df, "municipio")["76001"]["asignado_vigente_cop"] == 140000
    assert valores(df, "rubro")["AGUA"]["pagado_cop"] == 60000
    assert (df["definicion"].str.len() > 0).all()


def test_foto_sin_tablas_de_evidencia_no_falla():
    f = foto()
    for k in ("solicitudes", "facturas", "pagos", "alertas", "intentos_bloqueados", "proveedor_emergencia"):
        f.pop(k)
    df = ind.impacto_monetario(f)
    v = valores(df)["emergencia"]
    assert v["asignado_vigente_cop"] == 140000 and v["pagado_cop"] == 0
    assert ind.ahorro_con_evidencia(f).empty
