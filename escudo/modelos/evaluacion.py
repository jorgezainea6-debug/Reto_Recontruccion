"""Funciones de integración de los modelos (contrato acordado con Persona 1 y Persona 3).

    evaluar_precio(producto, cantidad, region, precio_unitario) -> dict
    evaluar_proveedor(nit, fecha_corte) -> dict

Python puro: corren en la función de Vercel usando tablas precalculadas en data/referencia/.
Umbrales en config/policies.json. Los modelos NUNCA devuelven "bloqueado": emiten señales
(ATENCION, RIESGO_ALTO, CRITICO, EVIDENCIA_INSUFICIENTE, MEDIO, ALTO, HISTORIAL_INSUFICIENTE)
que el motor traduce a aviso o revisión humana según `politicas()["motor"]`.
Una señal significa "merece revisión"; no es evidencia de fraude.
"""

from __future__ import annotations

import json
import re
from datetime import date
from functools import lru_cache
from pathlib import Path

from escudo.datos.productos import POR_CODIGO, clasificar, factor_presentacion, variante_catalogo
from escudo.datos.texto import texto_clave
from escudo.modelos import sobrecostos_runtime as rt

RAIZ = Path(__file__).resolve().parent.parent.parent
ESTADOS_PRECIO = ("NORMAL", "ATENCION", "RIESGO_ALTO", "CRITICO", "EVIDENCIA_INSUFICIENTE")
NIVELES_PROVEEDOR = ("BAJO", "MEDIO", "ALTO", "HISTORIAL_INSUFICIENTE")
_NIVEL_TXT = {"municipio": "del mismo municipio", "departamento": "del mismo departamento", "nacional": "de todo el país"}
_UNIDAD_TXT = {"L": "litro", "KG": "kilo", "UND": "unidad", "UND_CATALOGO": "unidad de catálogo"}
LIMITACIONES_PRECIO = [
    "Criterio analítico, no límite legal: un precio alto puede deberse a urgencia, logística, calidad o volumen.",
    "Referencia construida con compras públicas de la Tienda Virtual del Estado (TVEC) en pesos constantes (IPC).",
    "El producto se identifica por su descripción; verifique que la presentación declarada sea la correcta.",
]


@lru_cache(maxsize=1)
def politicas() -> dict:
    return json.loads((RAIZ / "config" / "policies.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def homologacion_productos() -> dict:
    ruta = RAIZ / "config" / "homologacion_productos.json"
    return json.loads(ruta.read_text(encoding="utf-8"))["productos"] if ruta.exists() else {}


@lru_cache(maxsize=1)
def _proveedores_demo() -> dict:
    ruta = RAIZ / "config" / "proveedores_demo.json"
    return json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {"perfiles": {}, "nits": {}}


_UNIDAD_EXPLICITA = {"KG": "KG", "KGS": "KG", "KILO": "KG", "KILOS": "KG", "KILOGRAMO": "KG", "KILOGRAMOS": "KG",
                     "L": "L", "LT": "L", "LTS": "L", "LITRO": "L", "LITROS": "L"}


def _codigo_por_nombre(producto: str) -> str | None:
    """'Colchonetas (unidad)' → 'DEMO-PROD-4': así envía el producto el adaptador del backend (ml.ts)."""
    nombre = texto_clave(re.sub(r"\s*\([^)]*\)\s*$", "", producto))
    for codigo, h in homologacion_productos().items():
        if texto_clave(h.get("nombre", "")) == nombre:
            return codigo
    return None


def efecto_motor(tipo: str, estado: str) -> str:
    """NINGUNO | AVISO | REVISION según config/policies.json (nunca BLOQUEO)."""
    return politicas()["motor"][tipo].get(estado, "REVISION")


def _cop(v: float) -> str:
    return "$" + f"{v:,.0f}".replace(",", ".")


def _validar_region(region: str | None) -> str | None:
    if region is None or str(region).strip() == "":
        return None
    region = str(region).strip()
    if re.fullmatch(r"D\d{4}", region):          # municipios ficticios del seed de Persona 1
        return "DEMO"
    if not re.fullmatch(r"\d{2}|\d{5}", region):
        raise ValueError("region debe ser un código DANE de departamento (2 dígitos) o municipio (5 dígitos)")
    return region


# ============================================================================ precio
def estado_precio(precio: float, mediana: float, limite: float, gb_p95: float | None,
                  pol: dict | None = None) -> str:
    """Nivel de la señal de precio (sin considerar evidencia). Compartido con el entrenamiento."""
    p = (pol or politicas())["precio"]
    if precio > limite:
        return "CRITICO" if precio >= p["critico_veces_mediana"] * mediana else "RIESGO_ALTO"
    if p.get("atencion_diferencia_pct") is not None and precio >= mediana * (1 + p["atencion_diferencia_pct"] / 100):
        return "ATENCION"
    if p.get("atencion_usa_gradient_boosting") and gb_p95 and precio > gb_p95:
        return "ATENCION"
    return "NORMAL"


def evaluar_precio(producto: str, cantidad: float, region: str | None, precio_unitario: float,
                   unidad_medida: str = "Unidad", fecha: date | None = None,
                   incluir_distribucion: bool = False, codigo_producto: str | None = None,
                   codigo_catalogo: str | None = None, contenido_unidad_base: float | None = None) -> dict:
    """Evalúa un precio unitario ofertado frente a compras públicas comparables.

    producto: descripción con presentación ('ARROZ BLANCO 500 GR', 'AGUA POTABLE BOTELLA 600 ML PACA X 24').
    region: código DANE (municipio 5 dígitos o departamento 2) o None (nacional).
    incluir_distribucion: agrega los percentiles de los precios comparables (para graficar la banda).
    codigo_producto: código del catálogo transaccional (escudo.productos.codigo); se homologa con
        config/homologacion_productos.json y evita depender del texto.
    codigo_catalogo / contenido_unidad_base: homologación explícita (código del Modelo 1 y unidades base
        —L, KG o UND— por unidad facturada).
    Lanza ValueError ante entradas inválidas.
    """
    if not isinstance(producto, str) or len(producto.strip()) < 3:
        raise ValueError("producto debe ser una descripción de al menos 3 caracteres")
    try:
        cantidad, precio_unitario = float(cantidad), float(precio_unitario)
    except (TypeError, ValueError) as e:
        raise ValueError("cantidad y precio_unitario deben ser numéricos") from e
    if cantidad <= 0 or precio_unitario <= 0:
        raise ValueError("cantidad y precio_unitario deben ser mayores que cero")
    region = _validar_region(region)
    limitaciones_extra = []
    if region == "DEMO":
        region = None
        limitaciones_extra.append("Municipio de demostración sin código DIVIPOLA: se usa la referencia nacional.")
    fecha = fecha or date.today()
    pol = politicas()
    meta = rt.resumen()
    version = f"{meta.get('modelo', 'sobrecostos-precios')} {meta.get('version', 's/v')}"
    base = {
        "estado": "EVIDENCIA_INSUFICIENTE", "precio_ofertado": None, "precio_referencia": None,
        "intervalo_esperado": None, "diferencia_pct": None, "diferencia_economica": None, "n_observaciones": 0,
        "explicacion": "", "limitaciones": list(LIMITACIONES_PRECIO) + limitaciones_extra, "version_modelo": version,
        "politica": pol["version"], "producto_normalizado": None, "producto_nombre": None,
        "unidad_comparacion": None, "nivel_referencia": None, "precio_unitario": precio_unitario,
        "cantidad": cantidad, "region": region,
        "fecha": meta.get("fecha_corte_datos"), "fecha_corte": meta.get("fecha_corte_datos"),
    }

    def insuficiente(motivo: str, **extra) -> dict:
        r = {**base, **extra}
        r["explicacion"] = f"{motivo} Se envía a revisión humana; el sistema no bloquea por falta de datos."
        r["efecto_motor"] = efecto_motor("precio", "EVIDENCIA_INSUFICIENTE")
        return r

    regla = None
    if not codigo_producto and not codigo_catalogo:
        codigo_producto = _codigo_por_nombre(producto)
    if codigo_producto:
        h = homologacion_productos().get(str(codigo_producto).strip())
        if h is None:
            return insuficiente(f"El producto {codigo_producto} no tiene homologación con el catálogo de precios.")
        if not h.get("codigo_catalogo"):
            return insuficiente(f"«{h.get('nombre', codigo_producto)}» no tiene compras públicas comparables por unidad.")
        codigo_catalogo, contenido_unidad_base = h["codigo_catalogo"], h["contenido_unidad_base"]
    if codigo_catalogo:
        if codigo_catalogo not in POR_CODIGO:
            raise ValueError(f"codigo_catalogo desconocido: {codigo_catalogo}")
        if contenido_unidad_base is None or float(contenido_unidad_base) <= 0:
            raise ValueError("contenido_unidad_base debe ser mayor que cero")
        codigo, factor, regla = codigo_catalogo, float(contenido_unidad_base), "homologacion"
    else:
        codigo = clasificar(producto)
    if not codigo:
        return insuficiente("El producto no está en el catálogo de compras de emergencia, así que no hay compras "
                            "comparables para evaluar su precio.")
    prod = POR_CODIGO[codigo]
    if regla is None:
        factor, regla = factor_presentacion(producto, unidad_medida, prod.unidad_base)
        if not factor and _UNIDAD_EXPLICITA.get(texto_clave(unidad_medida)) == prod.unidad_base:
            factor, regla = 1.0, "unidad_de_medida"          # 'Arroz' en 'kg' → 1 kg por unidad facturada
    grupo = (variante_catalogo(producto) if regla != "homologacion" else None) or "MERCADO_ABIERTO"
    unidad = "UND_CATALOGO" if regla == "acuerdo_marco_xN" and prod.unidad_base in ("L", "KG") else prod.unidad_base
    ident = {"producto_normalizado": codigo, "producto_nombre": prod.nombre, "unidad_comparacion": unidad}
    if not factor:
        return insuficiente(f"Se reconoció «{prod.nombre}», pero no se pudo determinar la presentación "
                            f"(volumen, peso o unidades por paquete); sin ella el precio no es comparable.", **ident)

    a_real = rt.factor_ipc(fecha, prod.rubro)
    precio_base = precio_unitario / factor
    precio = precio_base * a_real                       # COP constantes por unidad de comparación
    nivel, ref, n_max = rt.referencia(codigo, grupo, unidad, region, pol["precio"]["min_observaciones"])
    u = _UNIDAD_TXT.get(unidad, unidad)
    if not ref:
        return insuficiente(f"Solo hay {n_max} compras comparables de «{prod.nombre}» (mínimo "
                            f"{pol['precio']['min_observaciones']}).", **ident, n_observaciones=n_max,
                            precio_ofertado=round(precio, 2))

    gb = rt.cuantiles_gb(codigo, grupo, unidad, region, cantidad * factor)
    gb_p95 = gb[1] if gb else None
    estado = estado_precio(precio, ref["mediana"], ref["limite_superior"], gb_p95, pol)
    dif = (precio / ref["mediana"] - 1) * 100
    # diferencia económica de la compra completa, en pesos corrientes de la oferta
    dif_econ = (precio - ref["mediana"]) / a_real * factor * cantidad
    veces = precio / ref["mediana"]
    donde = f"{ref['n']:.0f} compras comparables {_NIVEL_TXT[nivel]}"
    textos = {
        "CRITICO": f"Precio ofertado {_cop(precio)} por {u}: {veces:.1f} veces la mediana ({_cop(ref['mediana'])}) de "
                   f"{donde}, por encima del límite esperado ({_cop(ref['limite_superior'])}). Merece revisión prioritaria.",
        "RIESGO_ALTO": f"Precio ofertado {_cop(precio)} por {u}: {dif:+.0f} % frente a la mediana "
                       f"({_cop(ref['mediana'])}) de {donde}; supera el límite Q3 + 1,5 × IQR ({_cop(ref['limite_superior'])}).",
        "ATENCION": f"Precio ofertado {_cop(precio)} por {u}: {dif:+.0f} % frente a la mediana ({_cop(ref['mediana'])}) de "
                    f"{donde}. Está bajo el límite IQR, pero "
                    + (f"supera el rango esperado por el modelo de Gradient Boosting para esta fecha, cantidad y región "
                       f"(P95 {_cop(gb_p95)})." if gb_p95 and precio > gb_p95
                       else f"supera el {pol['precio']['atencion_diferencia_pct']} % de tolerancia sobre la mediana."),
        "NORMAL": f"Precio ofertado {_cop(precio)} por {u}: dentro del rango esperado "
                  f"({_cop(ref['q1'])} – {_cop(ref['limite_superior'])}) según {donde}.",
    }
    return {
        **base, **ident, "estado": estado, "precio_ofertado": round(precio, 2),
        "precio_referencia": round(ref["mediana"], 2),
        "intervalo_esperado": [round(ref["q1"], 2), round(ref["limite_superior"], 2)],
        "diferencia_pct": round(dif, 1), "diferencia_economica": round(dif_econ, 0),
        "n_observaciones": int(ref["n"]), "nivel_referencia": nivel, "grupo_comparacion": grupo,
        "gb_p50": round(gb[0], 2) if gb else None, "gb_p95": round(gb_p95, 2) if gb_p95 else None,
        "explicacion": textos[estado], "efecto_motor": efecto_motor("precio", estado),
        "veces_mediana": round(veces, 2),
        **({"distribucion_referencia": rt.distribucion(nivel, region, codigo, grupo, unidad)} if incluir_distribucion else {}),
    }


# ============================================================================ proveedor
@lru_cache(maxsize=1)
def _tabla_proveedores() -> tuple[dict[str, dict], dict]:
    import csv

    meta_ruta = RAIZ / "data" / "referencia" / "modelo2_resumen.json"
    meta = json.loads(meta_ruta.read_text(encoding="utf-8")) if meta_ruta.exists() else {}
    tabla: dict[str, dict] = {}
    ruta = RAIZ / "data" / "referencia" / "proveedores_evaluados.csv"
    if ruta.exists():
        with ruta.open(encoding="utf-8") as f:
            for fila in csv.DictReader(f):
                tabla[fila["huella_nit"]] = fila
    return tabla, meta


def _num(v) -> float | None:
    try:
        x = float(v)
        return None if x != x else x
    except (TypeError, ValueError):
        return None


def evaluar_proveedor(nit: str, fecha_corte: date | str | None = None) -> dict:
    """Señal de comportamiento contractual atípico de un proveedor a una fecha de corte.

    Sin `fecha_corte` (o con una fecha ≥ la de los datos) usa la evaluación precalculada con todos los
    contratos disponibles. Con una fecha anterior recalcula sin información posterior (requiere el entorno
    de análisis con pandas/scikit-learn). Lanza ValueError ante NIT o fecha inválidos.
    """
    from escudo.datos.identificadores import huella_nit, normalizar_nit

    if isinstance(nit, str) and nit.strip().upper().startswith("DEMO-"):
        return _proveedor_demo(nit.strip().upper())
    base, _ = normalizar_nit(nit)
    if not base:
        raise ValueError("NIT inválido: debe tener entre 5 y 15 dígitos")
    if isinstance(fecha_corte, str):
        try:
            fecha_corte = date.fromisoformat(fecha_corte)
        except ValueError as e:
            raise ValueError("fecha_corte debe tener formato AAAA-MM-DD") from e
    tabla, meta = _tabla_proveedores()
    pol = politicas()["proveedor"]
    corte_tabla = date.fromisoformat(meta["fecha_corte"]) if meta.get("fecha_corte") else None
    version = f"{meta.get('modelo', 'anomalias-proveedores')} {meta.get('version', 's/v')}"
    advertencias = ["Historial observado en contratos de emergencia (SECOP) y de Cali: no es el historial completo "
                    "del proveedor."]

    if fecha_corte and corte_tabla and fecha_corte < corte_tabla:
        try:
            from escudo.modelos.proveedores import evaluar_en_fecha
        except ImportError as e:
            raise ValueError(f"La evaluación con fecha de corte anterior a {corte_tabla} requiere el entorno de "
                             "análisis (pandas/scikit-learn)") from e
        fila = evaluar_en_fecha(base, fecha_corte, pol)
        corte_usado = fecha_corte
        if fila:
            fila = {**fila, "variables_atipicas": fila.get("variables_atipicas") or []}
    else:
        fila = tabla.get(huella_nit(base))
        corte_usado = corte_tabla
        if fila:
            fila = {**fila, "variables_atipicas": json.loads(fila.get("variables_atipicas") or "[]")}

    if not fila:
        nivel = "HISTORIAL_INSUFICIENTE"
        return {
            "nit": base, "n_contratos": 0, "valor_total": 0.0, "antiguedad_dias": None, "anomaly_score": None,
            "percentil": None, "nivel": nivel, "variables_atipicas": [],
            "explicacion": (f"El NIT no registra contratos en la muestra analizada hasta {corte_usado}. No se calcula "
                            "score; la decisión queda en la validación documental."),
            "advertencias": advertencias + ["NIT desconocido para el modelo."], "version_modelo": version,
            "fecha_corte": str(corte_usado) if corte_usado else None, "efecto_motor": efecto_motor("proveedor", nivel),
            "politica": politicas()["version"],
        }
    return _formatear_proveedor(fila, base, corte_usado, version, advertencias)


def _formatear_proveedor(fila: dict, nit: str, corte, version: str, advertencias: list[str]) -> dict:
    nivel = fila["nivel"]
    sanc = int(_num(fila.get("sanciones_previas")) or 0)
    if sanc:
        advertencias.append(f"Registra {sanc} sanción(es) SECOP antes de la fecha de corte (dato público, no del modelo).")
    advertencias.append("RUES consultado (vía Croma)." if str(fila.get("rues_fuente", "")).startswith("RUES")
                        else "RUES no consultado: la verificación legal queda en la validación documental.")
    return {
        "nit": nit, "n_contratos": int(_num(fila["n_contratos"]) or 0), "valor_total": _num(fila["valor_total"]),
        "antiguedad_dias": int(_num(fila["antiguedad_dias"])) if _num(fila.get("antiguedad_dias")) is not None else None,
        "anomaly_score": _num(fila.get("anomaly_score")), "percentil": _num(fila.get("percentil")), "nivel": nivel,
        "variables_atipicas": fila["variables_atipicas"], "explicacion": fila["explicacion"], "advertencias": advertencias,
        "version_modelo": version, "fecha_corte": str(corte) if corte else None,
        "efecto_motor": efecto_motor("proveedor", nivel), "politica": politicas()["version"],
    }


def _redondear_montos(texto: str) -> str:
    """'$3.649.775.220' → '≈ $3.600 millones': evita reidentificar al proveedor buscando el monto exacto en SECOP."""
    def r(m: re.Match) -> str:
        v = int(m.group(0)[1:].replace(".", ""))
        if v >= 10**6:
            millones = round(v / 10**6, -2 if v >= 10**9 else 0)
            return "≈ $" + f"{millones:,.0f}".replace(",", ".") + " millones"
        return m.group(0)
    return re.sub(r"\$\d{1,3}(?:\.\d{3})+", r, texto)


def proveedor_ejemplo(nivel: str) -> dict:
    """Caso ANONIMIZADO para demos y video (no expone el NIT de un proveedor real).

    ALTO: el de mayor percentil cuya explicación incluye historia corta o concentración en un contrato.
    """
    if nivel not in NIVELES_PROVEEDOR:
        raise ValueError(f"nivel debe ser uno de {NIVELES_PROVEEDOR}")
    tabla, meta = _tabla_proveedores()
    filas = [dict(f, variables_atipicas=json.loads(f.get("variables_atipicas") or "[]")) for f in tabla.values()
             if f["nivel"] == nivel]
    if not filas:
        raise ValueError(f"No hay proveedores con nivel {nivel}")
    pct = lambda f: _num(f.get("percentil")) or 0.0  # noqa: E731
    if nivel in ("ALTO", "MEDIO"):
        preferidas = [f for f in filas if {"log_antiguedad_dias", "share_max_contrato"}
                      & {v["variable"] for v in f["variables_atipicas"]}]
        fila = max(preferidas or filas, key=pct)
    elif nivel == "BAJO":
        fila = min((f for f in filas if (_num(f["n_contratos"]) or 0) >= 5), key=pct, default=filas[0])
    else:
        fila = filas[0]
    corte = date.fromisoformat(meta["fecha_corte"]) if meta.get("fecha_corte") else None
    version = f"{meta.get('modelo', 'anomalias-proveedores')} {meta.get('version', 's/v')}"
    avisos = ["Caso de demostración ANONIMIZADO: el NIT no se muestra.",
              "Historial observado en contratos de emergencia (SECOP) y de Cali: no es el historial completo del proveedor."]
    fila = {**fila, "explicacion": _redondear_montos(fila["explicacion"]),
            "variables_atipicas": [{**v, "texto": _redondear_montos(v["texto"])} for v in fila["variables_atipicas"]]}
    r = _formatear_proveedor(fila, f"anonimizado-{fila['huella_nit'][:8]}", corte, version, avisos)
    r["valor_total"] = round(r["valor_total"], -8) if r["valor_total"] else r["valor_total"]   # ≈ cientos de millones
    return r


def _proveedor_demo(nit: str) -> dict:
    """NIT ficticio del seed (DEMO-P-n): resultado anonimizado de un proveedor real con el mismo perfil."""
    cfg = _proveedores_demo()
    perfil = cfg["nits"].get(nit)
    nivel = cfg["perfiles"].get(perfil, "HISTORIAL_INSUFICIENTE")
    aviso = f"NIT ficticio de demostración (perfil {perfil or 'desconocido'})."
    if nivel == "HISTORIAL_INSUFICIENTE":
        _, meta = _tabla_proveedores()
        return {"nit": nit, "n_contratos": 0, "valor_total": 0.0, "antiguedad_dias": None, "anomaly_score": None,
                "percentil": None, "nivel": nivel, "variables_atipicas": [],
                "explicacion": "Proveedor de demostración sin historial observable: no se calcula score; la decisión "
                               "queda en la validación documental.",
                "advertencias": [aviso], "version_modelo": f"{meta.get('modelo', 'anomalias-proveedores')} {meta.get('version', 's/v')}",
                "fecha_corte": meta.get("fecha_corte"), "efecto_motor": efecto_motor("proveedor", nivel),
                "politica": politicas()["version"]}
    r = proveedor_ejemplo(nivel)
    r["nit"] = nit
    r["advertencias"] = [aviso + f" Se muestra el resultado ANONIMIZADO de un proveedor real con nivel {nivel}."] + \
        [a for a in r["advertencias"] if not a.startswith("Caso de demostración")]
    return r
