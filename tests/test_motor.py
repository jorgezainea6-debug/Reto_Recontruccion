from decimal import Decimal

import pytest

from escudo.modelos.sobrecostos import comparar_con_referencia, referencia_precios
from escudo.presupuesto.motor import (
    ContextoAsignacion,
    Decision,
    EstadoRubro,
    calcular_saldo,
    calcular_tope,
    estado_rubro,
    evaluar_asignacion,
    validar_porcentajes,
)


def ctx(**kw):
    base = dict(
        valor_total=Decimal("100"),
        saldo_global=Decimal("1000"),
        saldo_rubro=Decimal("500"),
        estado_rubro=EstadoRubro.ABIERTO,
        saldo_actor=Decimal("500"),
        cupo_disponible_proveedor=Decimal("500"),
        verificacion_proveedor_oficial=True,
    )
    base.update(kw)
    return ContextoAsignacion(**base)


def test_tope_y_saldo():
    tope = calcular_tope(Decimal("1000000"), Decimal("0.2"))
    assert tope == Decimal("200000.00")
    assert calcular_saldo(tope, Decimal("50000")) == Decimal("150000.00")


def test_estados_rubro():
    assert estado_rubro(Decimal(100), Decimal(50)) == EstadoRubro.ABIERTO
    assert estado_rubro(Decimal(100), Decimal(100)) == EstadoRubro.LLENO
    assert estado_rubro(Decimal(100), Decimal(101)) == EstadoRubro.EXCEDIDO


def test_porcentajes_no_superan_100():
    validar_porcentajes([Decimal("0.5"), Decimal("0.5")])
    with pytest.raises(ValueError):
        validar_porcentajes([Decimal("0.6"), Decimal("0.5")])


def test_elegible():
    assert evaluar_asignacion(ctx()).decision == Decision.ELEGIBLE


@pytest.mark.parametrize(
    "kw",
    [
        {"saldo_global": Decimal("50")},
        {"saldo_rubro": Decimal("50")},
        {"estado_rubro": EstadoRubro.EXCEDIDO},
        {"saldo_actor": Decimal("50")},
        {"cupo_disponible_proveedor": Decimal("50")},
    ],
)
def test_restricciones_duras_bloquean(kw):
    assert evaluar_asignacion(ctx(**kw)).decision == Decision.BLOQUEADA


def test_ml_no_anula_bloqueo():
    r = evaluar_asignacion(ctx(saldo_rubro=Decimal("50"), score_anomalia_proveedor=0.0))
    assert r.decision == Decision.BLOQUEADA


def test_senales_llevan_a_revision():
    assert evaluar_asignacion(ctx(alerta_sobrecosto=True)).decision == Decision.REVISION
    assert evaluar_asignacion(ctx(score_anomalia_proveedor=0.97)).decision == Decision.REVISION
    assert evaluar_asignacion(ctx(verificacion_proveedor_oficial=False)).decision == Decision.REVISION


def test_iqr_detecta_atipico():
    ref = referencia_precios([10, 11, 12, 10, 13, 11, 12, 10, 11, 12])
    assert ref is not None
    assert comparar_con_referencia(12, ref)["alerta"] is False
    assert comparar_con_referencia(50, ref)["alerta"] is True
    assert referencia_precios([10, 11]) is None


def test_senal_aviso_no_cambia_decision():
    from escudo.presupuesto.motor import SenalModelo
    r = evaluar_asignacion(ctx(senales=[SenalModelo("precio", "ATENCION", "AVISO", "supera el P95")]))
    assert r.decision == Decision.ELEGIBLE and len(r.avisos) == 1 and "ATENCION" in r.avisos[0]


def test_senal_revision_lleva_a_revision():
    from escudo.presupuesto.motor import SenalModelo
    r = evaluar_asignacion(ctx(senales=[SenalModelo("proveedor", "ALTO", "REVISION", "percentil 99")]))
    assert r.decision == Decision.REVISION and "Modelo 2" in r.alertas[0]


def test_modelo_no_puede_bloquear():
    from escudo.presupuesto.motor import SenalModelo
    with pytest.raises(ValueError):
        SenalModelo("precio", "CRITICO", "BLOQUEO", "x")
    r = evaluar_asignacion(ctx(saldo_rubro=Decimal("1"), senales=[SenalModelo("precio", "NORMAL", "NINGUNO", "ok")]))
    assert r.decision == Decision.BLOQUEADA                  # solo las reglas obligatorias bloquean
