"""Motor presupuestal y de decisión de asignaciones (Persona 1).

Lógica PURA (sin base de datos) para que sea fácil de probar. La capa de
persistencia obtiene los saldos de PostgreSQL dentro de una transacción
con bloqueo, construye un `ContextoAsignacion` y llama a `evaluar_asignacion`.

Principio de gobernanza: las restricciones presupuestales obligatorias
generan BLOQUEADA y NINGUNA señal de Machine Learning puede anularlas.
Las señales de modelos solo pueden elevar una operación a REVISION.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from enum import Enum

CENTAVO = Decimal("0.01")


class EstadoRubro(str, Enum):
    ABIERTO = "ABIERTO"
    LLENO = "LLENO"
    EXCEDIDO = "EXCEDIDO"


class Decision(str, Enum):
    ELEGIBLE = "ELEGIBLE"
    REVISION = "REVISION"
    BLOQUEADA = "BLOQUEADA"


# ---------------------------------------------------------------------------
# Rubros
# ---------------------------------------------------------------------------
def calcular_tope(presupuesto_total: Decimal, porcentaje: Decimal) -> Decimal:
    """Tope = Presupuesto total × Porcentaje del rubro."""
    return (Decimal(presupuesto_total) * Decimal(porcentaje)).quantize(CENTAVO, ROUND_HALF_UP)


def calcular_saldo(tope: Decimal, asignado: Decimal) -> Decimal:
    """Saldo = Tope − Asignaciones vigentes."""
    return Decimal(tope) - Decimal(asignado)


def estado_rubro(tope: Decimal, asignado: Decimal) -> EstadoRubro:
    if asignado > tope:
        return EstadoRubro.EXCEDIDO
    if asignado == tope:
        return EstadoRubro.LLENO
    return EstadoRubro.ABIERTO


def validar_porcentajes(porcentajes: list[Decimal]) -> None:
    total = sum((Decimal(p) for p in porcentajes), Decimal(0))
    if total > 1:
        raise ValueError(f"La suma de porcentajes de rubros ({total}) supera el 100 %")


# ---------------------------------------------------------------------------
# Evaluación de una asignación
# ---------------------------------------------------------------------------
EFECTOS_MODELO = ("NINGUNO", "AVISO", "REVISION")   # un modelo NUNCA puede bloquear
_ORIGEN = {"precio": "Precio (Modelo 1)", "proveedor": "Proveedor (Modelo 2)"}


@dataclass(frozen=True)
class SenalModelo:
    """Señal de un modelo de ML ya traducida con config/policies.json."""

    origen: str          # 'precio' | 'proveedor'
    estado: str          # p. ej. 'RIESGO_ALTO', 'EVIDENCIA_INSUFICIENTE', 'ALTO', 'HISTORIAL_INSUFICIENTE'
    efecto: str          # NINGUNO | AVISO | REVISION
    explicacion: str
    version_modelo: str | None = None

    def __post_init__(self) -> None:
        if self.efecto not in EFECTOS_MODELO:
            raise ValueError(f"Efecto inválido '{self.efecto}': los modelos solo pueden pedir {EFECTOS_MODELO}")


@dataclass
class ContextoAsignacion:
    """Fotografía de saldos (leídos de PostgreSQL) y señales (modelos)."""

    valor_total: Decimal
    # Restricciones duras (PostgreSQL)
    saldo_global: Decimal
    saldo_rubro: Decimal
    estado_rubro: EstadoRubro
    saldo_actor: Decimal
    cupo_disponible_proveedor: Decimal
    # Señales de revisión
    documentos_validos: bool = True
    verificacion_proveedor_oficial: bool = False
    alerta_sobrecosto: bool = False          # señal manual (sin modelo)
    senales: list[SenalModelo] = field(default_factory=list)   # Modelos 1 y 2 (evaluar_precio / evaluar_proveedor)
    score_anomalia_proveedor: float | None = None
    umbral_anomalia: float = 0.95   # score = percentil (ver metadata del modelo anomalias-proveedores)
    indice_prioridad_municipio: float | None = None
    umbral_prioridad_baja: float = 0.2


@dataclass
class ResultadoEvaluacion:
    decision: Decision
    bloqueos: list[str] = field(default_factory=list)
    alertas: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)   # informativos: NO afectan la decisión

    @property
    def motivos(self) -> list[str]:
        return self.bloqueos + self.alertas


def evaluar_asignacion(ctx: ContextoAsignacion) -> ResultadoEvaluacion:
    v = Decimal(ctx.valor_total)
    bloqueos: list[str] = []
    alertas: list[str] = []
    avisos: list[str] = []

    # 1) Restricciones obligatorias — nunca anulables por ML
    if v <= 0:
        bloqueos.append("Valor total debe ser mayor que cero")
    if v > ctx.saldo_global:
        bloqueos.append("Supera el presupuesto global disponible")
    if ctx.estado_rubro == EstadoRubro.EXCEDIDO:
        bloqueos.append("Rubro EXCEDIDO: nuevas asignaciones bloqueadas")
    elif v > ctx.saldo_rubro:
        bloqueos.append("Supera el saldo disponible del rubro")
    if v > ctx.saldo_actor:
        bloqueos.append("Supera el saldo disponible del actor")
    if v > ctx.cupo_disponible_proveedor:
        bloqueos.append("Supera el cupo disponible del proveedor")

    # 2) Señales que exigen revisión humana
    if not ctx.documentos_validos:
        alertas.append("Validación documental incompleta")
    if not ctx.verificacion_proveedor_oficial:
        alertas.append("Proveedor sin verificación oficial (solo simulada o pendiente)")
    if ctx.alerta_sobrecosto:
        alertas.append("Precio unitario atípico frente a compras comparables (marcado manualmente)")
    if ctx.score_anomalia_proveedor is not None and ctx.score_anomalia_proveedor >= ctx.umbral_anomalia:
        alertas.append(f"Proveedor con comportamiento contractual atípico (score {ctx.score_anomalia_proveedor:.2f})")
    if ctx.indice_prioridad_municipio is not None and ctx.indice_prioridad_municipio < ctx.umbral_prioridad_baja:
        alertas.append("Municipio con baja prioridad territorial relativa")

    # 3) Señales de modelos: REVISION → amarillo (revisión humana); AVISO → informativo, no cambia la decisión
    for s in ctx.senales:
        texto = f"{_ORIGEN.get(s.origen, s.origen)} · {s.estado}: {s.explicacion}"
        if s.efecto == "REVISION":
            alertas.append(texto)
        elif s.efecto == "AVISO":
            avisos.append(texto)

    if bloqueos:
        decision = Decision.BLOQUEADA
    elif alertas:
        decision = Decision.REVISION
    else:
        decision = Decision.ELEGIBLE
    return ResultadoEvaluacion(decision=decision, bloqueos=bloqueos, alertas=alertas, avisos=avisos)
