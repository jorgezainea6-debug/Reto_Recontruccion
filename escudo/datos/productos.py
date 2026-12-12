"""Catálogo de productos de emergencia: clasificación por texto y normalización de presentaciones.

TVEC no trae código UNSPSC por ítem: el producto se identifica con reglas sobre la descripción.
Cada producto tiene una unidad base para comparar precios (litro, kilogramo o unidad).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from escudo.datos.normalizacion import texto_clave


@dataclass(frozen=True)
class Producto:
    codigo: str
    nombre: str
    rubro: str               # AGUA | ALIM | ALBER | SALUD | LOGIS (coincide con rubros en PostgreSQL)
    unidad_base: str         # L | KG | UND
    incluir: str             # regex sobre texto_clave
    excluir: str = r"$^"     # regex de exclusión (por defecto nada)
    palabra_busqueda: str = ""   # término para filtrar la descarga en datos.gov.co


CATALOGO: list[Producto] = [
    # --- Agua y saneamiento
    Producto("AGUA_POTABLE", "Agua potable envasada", "AGUA", "L",
             r"\bAGUA\b.*\b(POTABLE|BOTELLA|BOLSA|GARRAFA|BOTELLON|BIDON|CRISTAL|TRATADA|PURIFICADA)\b",
             r"ADAPTADOR|TUBO|TUBERIA|PVC|CODO|UNION|REGISTRO|VALVULA|\bTEE\b|NIPLE|BUJE|ACCESORIO|"
             r"AGUACATE|AGUARRAS|OXIGENADA|DESTILADA|AROMATICA|MARINA|TONICA|CALENTADOR|TANQUE|FILTRO|"
             r"DISPENSADOR|BOMBA|MEDIDOR|MANGUERA|SERVICIO|PURIFICADOR|GRIFO|LLAVE|IMPERMEABLE|CANECA|"
             r"TERMO|NEVERA|ENFRIADOR|PRUEBA|ANALISIS|COLOR|PINTURA|BASE AGUA|A BASE DE AGUA",
             "AGUA"),
    Producto("TANQUE_AGUA", "Tanque de almacenamiento de agua", "AGUA", "UND",
             r"\bTANQUE\b.*\b(AGUA|LITROS?|LTS?|LT)\b",
             r"SANITARIO|INODORO|COMBUSTIBLE|GASOLINA|ACPM|OXIGENO|GAS\b|TINTA|TONER|COMPRESOR|SERVICIO",
             "TANQUE"),
    Producto("PASTILLA_POTABILIZADORA", "Pastilla potabilizadora", "AGUA", "UND",
             r"(PASTILLA|TABLETA).*(POTABILIZ|PURIFIC|CLORO|TRATAMIENTO DE AGUA)|POTABILIZADORA",
             palabra_busqueda="PASTILLA"),
    Producto("KIT_ASEO", "Kit de aseo personal", "AGUA", "UND", r"\bKIT\b.*\bASEO\b|\bASEO\b.*\bKIT\b",
             r"CARRO|VEHICUL|AUTOMOTOR", "KIT"),
    Producto("JABON", "Jabón de manos/barra", "AGUA", "UND", r"\bJABON\b",
             r"DISPENSADOR|DISPENSER|PORTA|JABONERA|LOZA|ROPA|DETERGENTE|LAVAPLATOS|INDUSTRIAL", "JABON"),
    Producto("PAPEL_HIGIENICO", "Papel higiénico", "AGUA", "UND", r"PAPEL HIGIENICO",
             r"DISPENSADOR|DISPENSER|PORTA", "PAPEL HIGIENICO"),
    # --- Alimentación
    Producto("ARROZ", "Arroz", "ALIM", "KG", r"\bARROZ\b", r"OLLA|COCINA|MAQUINA|POLLO|ALMUERZO|PREPARADO|CON LECHE|PAN DE|GALLETA|HARINA|"
             r"ALIMENTO PARA|CONCENTRADO|PERRO|GATO|MASCOTA|INFLADO|CEREAL|SNACK|TORTA|PONQUE|CHIA", "ARROZ"),
    Producto("FRIJOL", "Fríjol", "ALIM", "KG", r"\bFRIJOL", r"PREPARADO|ALMUERZO|ALIMENTO PARA|CONCENTRADO", "FRIJOL"),
    Producto("LENTEJA", "Lenteja", "ALIM", "KG", r"\bLENTEJA", palabra_busqueda="LENTEJA"),
    Producto("ACEITE_COCINA", "Aceite comestible", "ALIM", "L",
             r"\bACEITE\b.*\b(VEGETAL|COCINA|GIRASOL|SOYA|OLIVA|CANOLA|PALMA|COMESTIBLE|MAIZ)\b",
             r"MOTOR|LUBRIC|HIDRAUL|MAQUINA|TRANSMISION|SAE|DIELECTRICO|CORTE|COMPRESOR|MINERAL|BEBE|"
             r"ESENCIAL|AUTOMOTRIZ|MOTOSIERRA|CADENA", "ACEITE"),
    Producto("PANELA", "Panela", "ALIM", "KG", r"\bPANELA\b", r"AGUA DE PANELA|AGUAPANELA|BEBIDA|AROMATICA", "PANELA"),
    Producto("ATUN", "Atún enlatado", "ALIM", "KG", r"\bATUN\b", palabra_busqueda="ATUN"),
    Producto("LECHE_POLVO", "Leche en polvo", "ALIM", "KG", r"LECHE (EN )?POLVO", palabra_busqueda="LECHE"),
    Producto("AZUCAR", "Azúcar", "ALIM", "KG", r"\bAZUCAR\b", r"DISPENSADOR|SIN AZUCAR|SUSTITUTO|ENDULZANTE", "AZUCAR"),
    Producto("KIT_ALIMENTARIO", "Kit alimentario / mercado", "ALIM", "UND",
             r"\b(KIT|PAQUETE|MERCADO)\b.*\b(ALIMENTARIO|ALIMENTOS|NUTRICIONAL|MERCADO|VIVERES)\b|MERCADO FAMILIAR",
             r"ESTUDIO|INVESTIGACION|SERVICIO", "MERCADO"),
    # --- Albergue
    Producto("CARPA", "Carpa", "ALBER", "UND", r"\bCARPA\b", r"LONA PARA|REPARACION|ALQUILER|SERVICIO", "CARPA"),
    Producto("COLCHONETA", "Colchoneta", "ALBER", "UND", r"\bCOLCHONETA",
             r"GIMNASIA|YOGA|EJERCICIO|DEPORT|SALTO|TATAMI|AEROBIC|PILATES|JUDO|LUCHA|ESTIMULACION", "COLCHONETA"),
    Producto("FRAZADA_COBIJA", "Frazada / cobija", "ALBER", "UND", r"\b(FRAZADA|COBIJA|MANTA TERMICA)\b",
             palabra_busqueda="COBIJA"),
    Producto("HAMACA", "Hamaca", "ALBER", "UND", r"\bHAMACA\b", palabra_busqueda="HAMACA"),
    Producto("TOLDILLO", "Toldillo / mosquitero", "ALBER", "UND", r"\b(TOLDILLO|MOSQUITERO)",
             palabra_busqueda="TOLDILLO"),
    # --- Salud
    Producto("TAPABOCAS_N95", "Respirador N95", "SALUD", "UND", r"\bK?N ?95\b", palabra_busqueda="N95"),
    Producto("TAPABOCAS", "Tapabocas quirúrgico", "SALUD", "UND", r"TAPABOCAS|MASCARILLA|CUBREBOCAS",
             r"\bK?N ?95\b|OXIGENO|NEBULIZ|VENTURI|ANESTESIA|RESUCITADOR|SOLDAR|FACIAL HIDRAT|CAPILAR", "TAPABOCAS"),
    Producto("GUANTES", "Guantes desechables", "SALUD", "UND",
             r"\bGUANTES?\b.*\b(NITRILO|LATEX|VINILO|QUIRURGICO|EXAMEN|DESECHABLE)", r"CARNAZA|SOLDAD|JARDIN|MOTO",
             "GUANTE"),
    Producto("GEL_ANTIBACTERIAL", "Gel antibacterial", "SALUD", "L",
             r"\bGEL\b.*\b(ANTIBACTERIAL|ANTISEPTICO|DESINFECTANTE)|ALCOHOL GLICERINADO", r"DISPENSADOR|DISPENSER",
             "GEL"),
    Producto("ALCOHOL_ANTISEPTICO", "Alcohol antiséptico", "SALUD", "L", r"\bALCOHOL\b",
             r"ALCOHOLIMETRO|SIN ALCOHOL|PRUEBA|GEL|GLICERINADO|DISPENSADOR|TORUNDA|ALGODON|ETILICO 96 RECTIFICADO PARA",
             "ALCOHOL"),
    Producto("BOTIQUIN", "Botiquín", "SALUD", "UND", r"\bBOTIQUIN", r"CAMILLA|SOLO GABINETE", "BOTIQUIN"),
    Producto("SUERO_ORAL", "Sales de rehidratación oral", "SALUD", "UND",
             r"SUERO (ORAL|DE REHIDRATACION)|SALES DE REHIDRATACION|REHIDRATACION ORAL", palabra_busqueda="REHIDRATACION"),
]
POR_CODIGO = {p.codigo: p for p in CATALOGO}
_COMPILADOS = [(p, re.compile(p.incluir), re.compile(p.excluir)) for p in CATALOGO]


_PREFIJOS_EXCLUIDOS = re.compile(r"^(RPA|AMA)\d")   # refrigerios / alimentos preparados, alimento animal
_RUIDO = re.compile(r"^(RENAMED DUPLICATE ID \d+|INACTIVE)\s*")


def limpiar_descripcion(descripcion: object) -> str:
    """texto_clave + quita marcas de sistema ('Renamed duplicate id: 123', 'INACTIVE')."""
    return _RUIDO.sub("", texto_clave(descripcion).replace(":", " ")).strip()


def clasificar(descripcion: object) -> str | None:
    """Código del producto del catálogo o None. Gana la primera regla que coincide."""
    k = limpiar_descripcion(descripcion)
    if _PREFIJOS_EXCLUIDOS.match(k):
        return None
    for p, inc, exc in _COMPILADOS:
        if inc.search(k) and not exc.search(k):
            return p.codigo
    return None


# ---------------------------------------------------------------------------- presentaciones
_NUM = r"(\d+(?:[.,]\d+)?)"
_VOLUMEN = re.compile(_NUM + r"\s*(ML|CC|CM3|LITROS?|LTS?|LT|L|GALON(?:ES)?|GL)\b")
_PESO = re.compile(_NUM + r"\s*(KG|KGS|KILOS?|KILOGRAMOS?|GR|GRS|GRAMOS?|G|LB|LBS|LIBRAS?|ARROBAS?)\b")
_PAQUETE = re.compile(
    r"\b(?:PAQUETE|PACA|CAJA|BOLSA|PACK|SIXPACK|SET|ESTUCHE|FARDO|DOCENA|CJA?|CAJ|PQT?|PAQ|PCA|BOL)\s*(?:X|POR|DE)?\s*(\d{1,4})\b"
    r"|X\s*(\d{1,4})\s*(?:UND\w*|UNIDADES|UNIAD\w*|U|UN|ROLLOS?|BOLSAS?|BOTELLAS?|PARE?S?|SOBRES|PACAS?|LATAS?|PIEZAS?)\b"
    r"|\b(\d{1,4})\s*(?:UND|UNDS|UNIDADES|ROLLOS|BOLSAS|BOTELLAS|SOBRES|LATAS)\b"
)
# Acuerdos marco (aseo y cafetería): '… Agua potable 4 (Compra) - 479' → el precio cubre 479 unidades
_ACUERDO_MARCO_N = re.compile(r"\bCOMPRA\s+(\d+)\s*$")   # sobre texto_clave (sin paréntesis ni guiones)
_VARIANTE_AYS = re.compile(r"^(AYS\d+)\s+[A-Z]+\d+\s+(.+?)\s+COMPRA\b")
_VARIANTE_COV = re.compile(r"^(COV\d+)\s+([A-Z]+)\s+(\d+)\b")


def variante_catalogo(descripcion: object) -> str | None:
    """Ítem de catálogo de acuerdo marco ('AYS05:AGUA POTABLE 4', 'COV01:EPP-30') o None (mercado abierto)."""
    k = limpiar_descripcion(descripcion)
    if m := _VARIANTE_AYS.match(k):
        return f"{m.group(1)[:3]}:{m.group(2)}"
    if m := _VARIANTE_COV.match(k):
        return f"{m.group(1)[:3]}:{m.group(2)}-{m.group(3)}"
    return None
_A_LITROS = {"ML": 0.001, "CC": 0.001, "CM3": 0.001, "GALON": 3.785, "GALONES": 3.785, "GL": 3.785}
_A_KG = {"KG": 1, "KGS": 1, "KILO": 1, "KILOS": 1, "KILOGRAMO": 1, "KILOGRAMOS": 1,
         "GR": 0.001, "GRS": 0.001, "GRAMO": 0.001, "GRAMOS": 0.001, "G": 0.001,
         "LB": 0.5, "LBS": 0.5, "LIBRA": 0.5, "LIBRAS": 0.5, "ARROBA": 12.5, "ARROBAS": 12.5}  # libra colombiana = 500 g


def _num(t: str) -> float:
    return float(t.replace(",", "."))


def factor_presentacion(descripcion: object, unidad_medida: object, unidad_base: str) -> tuple[float | None, str]:
    """Cuántas unidades base (L, KG o UND) trae UNA unidad facturada.

    Devuelve (factor, regla). factor=None si no se puede determinar (p. ej. agua sin volumen).
    'DÍA', 'MES', 'HORA', 'PESO (COP)' como unidad de medida → no comparable.
    """
    uom = texto_clave(unidad_medida)
    if re.search(r"\b(MES|DIA|HORA|PESO|COP|METROS?|METRO CUADRADO)\b", uom):
        return None, "uom_no_comparable"
    k = limpiar_descripcion(descripcion)
    if m := _ACUERDO_MARCO_N.search(k):
        n = float(m.group(1))
        return (n, "acuerdo_marco_xN") if n > 0 else (None, "acuerdo_marco_sin_n")
    texto = f"{k} {uom}"
    m_paq = _PAQUETE.search(texto)
    paquete = float(next(g for g in m_paq.groups() if g)) if m_paq else 1.0
    if paquete <= 0:
        paquete = 1.0
    if unidad_base == "UND":
        return paquete, "unidad" if paquete == 1 else "unidad_x_paquete"
    if unidad_base == "L":
        m = _VOLUMEN.search(k)
        if not m:
            return None, "sin_volumen"
        valor, u = _num(m.group(1)), m.group(2)
        litros = valor * _A_LITROS.get(u, 1.0)
        return (litros * paquete, "volumen") if litros > 0 else (None, "sin_volumen")
    if unidad_base == "KG":
        m = _PESO.search(k)
        if not m:
            return None, "sin_peso"
        kg = _num(m.group(1)) * _A_KG[m.group(2)]
        return (kg * paquete, "peso") if kg > 0 else (None, "sin_peso")
    return None, "unidad_base_desconocida"
