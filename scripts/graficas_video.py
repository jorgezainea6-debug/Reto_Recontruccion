"""Gráficas listas para el video (sección 5 de la guía), 1920×1080 PNG en docs/video/.

    python -m scripts.graficas_video

  00_impacto.png                  escala del análisis (para abrir o cerrar el video)
  01_precio.png                   distribución histórica + banda esperada + compra que la supera
  02_proveedor.png                ficha de proveedor: percentil y 3 razones en lenguaje claro (anonimizado)
  03_evidencia_insuficiente.png   caso que va a revisión SIN bloquear

Todo sale de las funciones reales (evaluar_precio, proveedor_ejemplo, motor), no de valores escritos a mano.
"""

from __future__ import annotations

import json
import textwrap
from decimal import Decimal

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import FancyBboxPatch  # noqa: E402

from escudo.config import RAIZ  # noqa: E402
from escudo.modelos.evaluacion import evaluar_precio, proveedor_ejemplo  # noqa: E402
from escudo.presupuesto.motor import ContextoAsignacion, EstadoRubro, SenalModelo, evaluar_asignacion  # noqa: E402

SALIDA = RAIZ / "docs" / "video"
TINTA, TINTA_2, TINTA_3 = "#0b0b0b", "#52514e", "#7a7974"
SUPERFICIE, BORDE = "#fcfcfb", "#dfe5ec"
AZUL, AZUL_CLARO, INSTITUCIONAL = "#2a78d6", "#cde2fb", "#1f4e79"
CRITICO, ALERTA, BIEN = "#d03b3b", "#fab219", "#0ca30c"
PIE = "ESCUDO RECONSTRUCCIÓN · señal para revisión humana, no prueba de irregularidad"

plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 13, "axes.edgecolor": BORDE, "axes.labelcolor": TINTA_2,
                     "xtick.color": TINTA_2, "ytick.color": TINTA_2, "figure.facecolor": SUPERFICIE,
                     "axes.facecolor": SUPERFICIE, "savefig.facecolor": SUPERFICIE,
                     "text.parse_math": False})        # '$' literal (si no, '$a – $b' se vuelve fórmula)
FONDO = dict(facecolor=SUPERFICIE, edgecolor="none", pad=2.5)


def num(v: float, d: int = 0) -> str:
    """Formato colombiano: 1.234.567,8"""
    return f"{v:,.{d}f}".replace(",", "§").replace(".", ",").replace("§", ".")


def cop(v: float) -> str:
    return "$" + num(v)


def lienzo(titulo: str, subtitulo: str, fuente: str):
    fig = plt.figure(figsize=(12, 6.75), dpi=160)
    fig.text(0.05, 0.93, titulo, fontsize=24, fontweight="bold", color=TINTA, va="top")
    fig.text(0.05, 0.865, subtitulo, fontsize=14, color=TINTA_2, va="top")
    fig.text(0.05, 0.062, fuente, fontsize=10, color=TINTA_3)
    fig.text(0.05, 0.028, PIE, fontsize=10, color=TINTA_3)
    return fig


def caja(ax, x, y, w, h, titulo, destacado, cuerpo, borde, ancho=2.5):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.012,rounding_size=0.02",
                                linewidth=ancho, edgecolor=borde, facecolor="white", clip_on=False))
    ax.text(x + 0.025, y + h - 0.05, titulo, fontsize=12.5, color=TINTA_2, va="top", fontweight="bold")
    ax.text(x + 0.025, y + h - 0.15, destacado, fontsize=19, color=TINTA, va="top", fontweight="bold", linespacing=1.2)
    ax.text(x + 0.025, y + h - 0.36, cuerpo, fontsize=14, color=TINTA, va="top", linespacing=1.45)


# ---------------------------------------------------------------------------------------------- 00
def impacto() -> None:
    d = json.loads((RAIZ / "data" / "referencia" / "impacto.json").read_text(encoding="utf-8"))
    e, c = d["escala"], d["cali"]
    fig = lienzo("Escala del análisis", "Control previo con datos públicos reales · foco Santiago de Cali",
                 "Fuentes: SECOP I/II, TVEC (datos.gov.co), DANE, BanRep vía Croma · cifras de la muestra analizada")
    tiles = [
        (f"{e['contratos_analizados']:,}".replace(",", "."), "contratos de emergencia analizados"),
        (f"{e['proveedores_evaluados']:,}".replace(",", "."), "proveedores evaluados"),
        (f"{e['compras_tvec_analizadas']:,}".replace(",", "."), f"compras por ítem · {e['productos_emergencia']} productos"),
        (f"{c['compras_evaluadas']}", f"compras de Cali evaluadas · {c['a_revision']} a revisión"),
        (f"${num(c['exceso_estimado_cop'] / 1e6, 1)} M", "exceso estimado en Cali sobre el límite (señal, no prueba)"),
        (num(d['proveedores']['ratio_equidad_pyme'], 2), "razón de alertas PYME / no PYME (1 = trato igual)"),
    ]
    for i, (valor, etiqueta) in enumerate(tiles):
        col, fila = i % 3, i // 3
        ax = fig.add_axes([0.05 + col * 0.31, 0.46 - fila * 0.33, 0.28, 0.28])
        ax.set_axis_off()
        ax.add_patch(FancyBboxPatch((0, 0), 1, 1, boxstyle="round,pad=0,rounding_size=0.04", transform=ax.transAxes,
                                    linewidth=1.2, edgecolor=BORDE, facecolor="white"))
        ax.text(0.08, 0.62, valor, fontsize=34, fontweight="bold", color=INSTITUCIONAL, transform=ax.transAxes)
        ax.text(0.08, 0.25, textwrap.fill(etiqueta, 30), fontsize=13, color=TINTA_2, transform=ax.transAxes, va="center")
    fig.savefig(SALIDA / "00_impacto.png")
    plt.close(fig)


# ---------------------------------------------------------------------------------------------- 01
def precio() -> dict:
    r = evaluar_precio("COLCHONETA SENCILLA", 450, "76001", 520_000, incluir_distribucion=True)
    dist = r["distribucion_referencia"]["valores"]
    q1, limite = r["intervalo_esperado"]
    mediana, ofertado = r["precio_referencia"], r["precio_ofertado"]
    lugar = {"municipio": "de Cali", "departamento": "del Valle del Cauca", "nacional": "del país"}[r["nivel_referencia"]]
    fig = lienzo(f"Colchoneta: precio ofertado {num(r['veces_mediana'], 1)} veces la mediana",
                 f"Precio por unidad (pesos constantes) frente a {r['n_observaciones']} compras públicas comparables {lugar}",
                 f"Fuente: Tienda Virtual del Estado (datos.gov.co) · IPC BanRep · {r['version_modelo']}")
    ax = fig.add_axes([0.05, 0.17, 0.9, 0.58])
    # quantile dot plot: cada punto = 2 % de las compras comparables
    ancho = (max(dist[-1], ofertado) - dist[0]) / 34
    pilas: dict[int, int] = {}
    for v in dist[1:]:
        b = int((v - dist[0]) // ancho)
        pilas[b] = pilas.get(b, 0) + 1
        ax.scatter(dist[0] + (b + 0.5) * ancho, pilas[b], s=150, color=AZUL, edgecolor="white", linewidth=1.5, zorder=3)
    alto = max(pilas.values()) + 2.5
    ax.axvspan(q1, limite, color=AZUL_CLARO, alpha=0.55, zorder=1, lw=0)
    ax.text(q1 + ancho * 0.3, alto - 0.35, f"Rango esperado: {cop(q1)} – {cop(limite)}", ha="left", va="top",
            fontsize=13, color=TINTA_2)
    ax.axvline(mediana, color=TINTA_2, lw=1.5, ls="--", zorder=2)
    ax.text(mediana, -0.9, f"Mediana {cop(mediana)}", ha="center", va="top", fontsize=12, color=TINTA_2, bbox=FONDO)
    ax.axvline(limite, color=TINTA, lw=2, zorder=2)
    ax.text(limite - ancho * 0.3, -0.9, "Límite Q3 + 1,5×IQR", ha="right", va="top", fontsize=12, color=TINTA, bbox=FONDO)
    ax.scatter([ofertado], [alto * 0.45], s=520, color=CRITICO, edgecolor="white", linewidth=2.5, zorder=5)
    ax.annotate(f"Precio ofertado {cop(ofertado)}\n{num(r['veces_mediana'], 1)} veces la mediana · "
                f"{r['estado'].replace('_', ' ')}\n→ revisión humana",
                xy=(ofertado, alto * 0.45), xytext=(limite - ancho * 0.8, alto * 0.74),
                fontsize=14, color=TINTA, fontweight="bold", ha="right", va="center", bbox=FONDO,
                arrowprops=dict(arrowstyle="-", color=TINTA_2, lw=1.2))
    ax.set_ylim(-1.8, alto)
    ax.set_xlim(dist[0] - ancho, max(dist[-1], ofertado) + ancho * 2)
    ax.set_yticks([])
    for lado in ("left", "right", "top"):
        ax.spines[lado].set_visible(False)
    ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: cop(v)))
    ax.tick_params(axis="x", labelsize=11, pad=22)
    fig.text(0.95, 0.80, "Cada punto = 2 % de las compras comparables", fontsize=11, color=TINTA_3, ha="right")
    fig.savefig(SALIDA / "01_precio.png")
    plt.close(fig)
    return r


# ---------------------------------------------------------------------------------------------- 02
def proveedor() -> dict:
    e = proveedor_ejemplo("ALTO")
    fig = lienzo("Proveedor atípico: por qué merece revisión",
                 f"Isolation Forest con variables a fecha de corte ({e['fecha_corte']}) · NIT anonimizado",
                 f"Fuente: SECOP I/II (Croma y datos.gov.co) · {e['version_modelo']} · percentil calibrado por segmento (PYME con PYME)")
    izq = fig.add_axes([0.05, 0.14, 0.27, 0.64])
    izq.set_axis_off()
    izq.add_patch(FancyBboxPatch((0, 0), 1, 1, boxstyle="round,pad=0,rounding_size=0.04", transform=izq.transAxes,
                                 linewidth=1.2, edgecolor=BORDE, facecolor="white"))
    izq.text(0.1, 0.86, "Percentil de anomalía", fontsize=13, color=TINTA_2, transform=izq.transAxes)
    izq.text(0.1, 0.62, f"{min(e['percentil'], 0.99) * 100:.0f}", fontsize=64, fontweight="bold", color=TINTA,
             transform=izq.transAxes)
    izq.text(0.1, 0.46, "Nivel ALTO", fontsize=18, fontweight="bold", color=CRITICO, transform=izq.transAxes)
    izq.text(0.1, 0.38, "→ revisión humana (no bloquea)", fontsize=13, color=TINTA, transform=izq.transAxes)
    izq.text(0.1, 0.2, f"{e['n_contratos']} contratos observados\n{num(e['antiguedad_dias'] / 365.25, 1)} años de historia",
             fontsize=13, color=TINTA_2, transform=izq.transAxes, linespacing=1.6)
    der = fig.add_axes([0.52, 0.2, 0.43, 0.52])
    vars_ = e["variables_atipicas"][::-1]
    etiquetas = [textwrap.fill(v["texto"][0].upper() + v["texto"][1:], 34) for v in vars_]
    valores = [v["percentil_riesgo"] * 100 for v in vars_]
    der.barh(etiquetas, valores, color=AZUL, height=0.5, edgecolor="white", linewidth=2)
    for y, v in enumerate(valores):
        der.text(v + 1.5, y, f"{min(v, 99):.0f}", va="center", fontsize=13, color=TINTA, fontweight="bold")
    der.axvline(80, color=TINTA_2, ls="--", lw=1.2)
    der.text(79, -0.62, "umbral de rasgo inusual (80)", fontsize=10.5, color=TINTA_2, ha="right", va="center")
    der.set_xlim(0, 108)
    der.set_ylim(-0.8, len(valores) - 0.5)
    der.set_xlabel("Qué tan extremo es frente a los demás proveedores (percentil)", fontsize=11.5)
    der.tick_params(axis="y", labelsize=12.5, length=0)
    for lado in ("right", "top", "left"):
        der.spines[lado].set_visible(False)
    fig.text(0.52, 0.79, "Las 3 razones más inusuales", fontsize=15, fontweight="bold", color=TINTA)
    fig.savefig(SALIDA / "02_proveedor.png")
    plt.close(fig)
    return e


# ---------------------------------------------------------------------------------------------- 03
def evidencia() -> dict:
    r = evaluar_precio("KIT ALIMENTARIO FAMILIAR", 200, "76001", 180_000)
    motor = evaluar_asignacion(ContextoAsignacion(
        valor_total=Decimal(200 * 180_000), saldo_global=Decimal(10**10), saldo_rubro=Decimal(10**9),
        estado_rubro=EstadoRubro.ABIERTO, saldo_actor=Decimal(10**9), cupo_disponible_proveedor=Decimal(10**9),
        verificacion_proveedor_oficial=True,
        senales=[SenalModelo("precio", r["estado"], r["efecto_motor"], r["explicacion"], r["version_modelo"])]))
    fig = lienzo("Lo que no se puede medir, no se castiga",
                 "Sin compras comparables suficientes el sistema pide revisión humana: no bloquea ni aprueba a ciegas",
                 f"Regla de evidencia: mínimo 30 compras comparables (config/policies.json) · {r['version_modelo']}")
    ax = fig.add_axes([0.04, 0.1, 0.92, 0.72])
    ax.set_axis_off()
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    decision = {"REVISION": "REVISIÓN", "BLOQUEADA": "BLOQUEADA", "ELEGIBLE": "ELEGIBLE"}[motor.decision.value]
    caja(ax, 0.02, 0.28, 0.27, 0.5, "1 · COMPRA PROPUESTA", "Kit alimentario\nfamiliar",
         "200 unidades × $180.000\nCali (76001)", BORDE, 1.5)
    caja(ax, 0.365, 0.28, 0.27, 0.5, "2 · MODELO DE PRECIOS", "EVIDENCIA\nINSUFICIENTE",
         textwrap.fill(f"solo {r['n_observaciones']} compras comparables (mínimo 30)", 26), TINTA_3)
    caja(ax, 0.71, 0.28, 0.27, 0.5, "3 · DECISIÓN DEL MOTOR", f"{decision}\nhumana",
         textwrap.fill("no se bloquea ni se aprueba por falta de datos", 26), ALERTA, 3.5)
    for x in (0.30, 0.645):
        ax.annotate("", xy=(x + 0.055, 0.53), xytext=(x, 0.53), arrowprops=dict(arrowstyle="-|>", color=TINTA_2, lw=2))
    fig.savefig(SALIDA / "03_evidencia_insuficiente.png")
    plt.close(fig)
    return {"precio": r, "decision": motor.decision.value}


def main() -> None:
    SALIDA.mkdir(parents=True, exist_ok=True)
    impacto()
    r = precio()
    e = proveedor()
    v = evidencia()
    print("01:", r["estado"], r["veces_mediana"], "| 02:", e["nivel"], e["percentil"], "| 03:", v["precio"]["estado"], v["decision"])
    print("→", ", ".join(sorted(p.name for p in SALIDA.glob("*.png"))))


if __name__ == "__main__":
    main()
