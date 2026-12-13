"""Extracción inteligente de facturas (adenda 3) con nivel de confianza por campo.

Formatos:
  - XML UBL 2.1 de la DIAN (Invoice o AttachedDocument que la contiene): extracción estructurada, confianza alta.
  - PDF con texto: reglas sobre el texto (CUFE, NIT con dígito de verificación, número, fecha, totales y líneas).
  - PDF escaneado o imagen (PNG/JPEG): sin OCR en este despliegue → todos los campos en confianza 0 y
    corrección manual. Se declara expresamente; no se inventan valores.

Seguridad: tamaño máximo 2 MB, tipo comprobado por los bytes reales (magic bytes), XML con DOCTYPE/ENTITY
rechazado (sin expansión de entidades), sin acceso a red. No consulta la DIAN: la validación DIAN del backend es
SIMULADA y este servicio lo declara en la respuesta.

Python puro + pypdf: apto para la función de Vercel.
"""

from __future__ import annotations

import hashlib
import io
import re
import xml.etree.ElementTree as ET
from decimal import Decimal, InvalidOperation

from escudo.datos.identificadores import calcular_dv

VERSION = "extractor-facturas v1"
MAX_BYTES = 2 * 1024 * 1024
UMBRAL_CORRECCION = 0.8
NS = {"cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
      "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"}
CAMPOS = ["cufe", "numero", "fecha", "nit_emisor", "nit_adquiriente", "subtotal", "impuestos", "total"]
AVISO_DIAN = {"origen": "NO_CONSULTADA", "oficial": False,
              "advertencia": "Este servicio no consulta la DIAN. La validación DIAN del sistema es SIMULADA "
                             "(catálogo ficticio del backend) y no equivale a una validación oficial."}


class FacturaInvalida(ValueError):
    pass


def _campo(valor=None, confianza: float = 0.0, fuente: str = "NO_EXTRAIDO", detalle: str | None = None) -> dict:
    d = {"valor": valor, "confianza": round(confianza, 2), "fuente": fuente}
    if detalle:
        d["detalle"] = detalle
    return d


def _dec(texto: str | None) -> Decimal | None:
    """'1.234.567,89' | '1,234,567.89' | '1234567.89' → Decimal."""
    if texto is None:
        return None
    t = re.sub(r"[^\d.,-]", "", str(texto))
    if not t:
        return None
    if "," in t and "." in t:
        t = t.replace(".", "").replace(",", ".") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
    elif "," in t:
        t = t.replace(",", ".") if len(t.split(",")[-1]) in (1, 2) else t.replace(",", "")
    elif t.count(".") > 1 or (t.count(".") == 1 and len(t.split(".")[-1]) == 3):
        t = t.replace(".", "")
    try:
        return Decimal(t)
    except InvalidOperation:
        return None


def _s(d: Decimal | None) -> str | None:
    return None if d is None else f"{d:.2f}"


def detectar_tipo(contenido: bytes) -> str:
    if contenido.startswith(b"%PDF"):
        return "application/pdf"
    if contenido.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if contenido.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    cabeza = contenido[:200].lstrip(b"\xef\xbb\xbf \t\r\n")
    if cabeza.startswith(b"<"):
        return "application/xml"
    return "desconocido"


# ---------------------------------------------------------------------------------------------- XML
def _xml_seguro(contenido: bytes) -> ET.Element:
    if re.search(rb"<!DOCTYPE|<!ENTITY", contenido, re.I):
        raise FacturaInvalida("XML con DOCTYPE o ENTITY: rechazado por seguridad")
    try:
        return ET.fromstring(contenido)
    except ET.ParseError as e:
        raise FacturaInvalida(f"XML mal formado: {e}") from e


def _texto(nodo: ET.Element | None, ruta: str) -> str | None:
    if nodo is None:
        return None
    x = nodo.find(ruta, NS)
    return x.text.strip() if x is not None and x.text else None


def _invoice(raiz: ET.Element) -> tuple[ET.Element, str]:
    local = raiz.tag.split("}")[-1]
    if local == "Invoice":
        return raiz, "Invoice"
    if local == "AttachedDocument":     # contenedor DIAN: la factura viaja como texto (CDATA) en cbc:Description
        for d in raiz.iter(f"{{{NS['cbc']}}}Description"):
            if d.text and "Invoice" in d.text:
                interna = _xml_seguro(d.text.strip().encode("utf-8"))
                if interna.tag.split("}")[-1] == "Invoice":
                    return interna, "AttachedDocument/Invoice"
    raise FacturaInvalida("El XML no es una factura UBL (Invoice ni AttachedDocument con Invoice)")


def _extraer_xml(contenido: bytes) -> dict:
    inv, contenedor = _invoice(_xml_seguro(contenido))
    f = "XML_UBL"
    nit_e = _texto(inv, "cac:AccountingSupplierParty/cac:Party/cac:PartyTaxScheme/cbc:CompanyID")
    nit_a = _texto(inv, "cac:AccountingCustomerParty/cac:Party/cac:PartyTaxScheme/cbc:CompanyID")
    impuestos = sum((_dec(t.text) or Decimal(0)) for t in inv.findall("cac:TaxTotal/cbc:TaxAmount", NS))
    campos = {
        "cufe": _campo(_texto(inv, "cbc:UUID"), 0.99, f),
        "numero": _campo(_texto(inv, "cbc:ID"), 0.99, f),
        "fecha": _campo(_texto(inv, "cbc:IssueDate"), 0.99, f),
        "nit_emisor": _campo(nit_e, 0.99, f),
        "nit_adquiriente": _campo(nit_a, 0.95, f),
        "subtotal": _campo(_s(_dec(_texto(inv, "cac:LegalMonetaryTotal/cbc:LineExtensionAmount"))), 0.99, f),
        "impuestos": _campo(_s(impuestos), 0.95, f),
        "total": _campo(_s(_dec(_texto(inv, "cac:LegalMonetaryTotal/cbc:PayableAmount"))), 0.99, f),
    }
    for k, v in campos.items():
        if v["valor"] is None:
            campos[k] = _campo(None, 0.0, f, "no presente en el XML")
    lineas = []
    for ln in inv.findall("cac:InvoiceLine", NS):
        cant = ln.find("cbc:InvoicedQuantity", NS)
        lineas.append({
            "descripcion": _texto(ln, "cac:Item/cbc:Description"),
            "cantidad": _s(_dec(cant.text if cant is not None else None)),
            "unidad": cant.get("unitCode") if cant is not None else None,
            "precio_unitario": _s(_dec(_texto(ln, "cac:Price/cbc:PriceAmount"))),
            "valor": _s(_dec(_texto(ln, "cbc:LineExtensionAmount"))),
            "confianza": 0.99, "fuente": f,
        })
    return {"formato": "XML_UBL_DIAN", "contenedor": contenedor, "campos": campos, "lineas": lineas}


# ---------------------------------------------------------------------------------------------- PDF / texto
_RX_CUFE = re.compile(r"\b[0-9a-fA-F]{96}\b")
_RX_NIT = re.compile(r"NIT\.?\s*(?:No\.?|N°|:)?\s*([\d][\d.\s]{4,14}\d)\s*-?\s*(\d)?", re.I)
_RX_NUMERO = re.compile(r"(?:factura(?:\s+electr[oó]nica)?(?:\s+de\s+venta)?\s*(?:No\.?|N°|#|n[uú]mero)?\s*[:.]?\s*)"
                        r"([A-Z]{1,6}-?\d{1,10})", re.I)
_RX_FECHA = re.compile(r"fecha(?:\s+de\s+(?:emisi[oó]n|expedici[oó]n|factura))?\s*[:.]?\s*"
                       r"(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})", re.I)
_RX_MONTO = r"\s*[:.]?\s*\$?\s*(\d[\d.,]*\d|\d)"
_RX_TOTAL = re.compile(r"total\s+(?:a\s+pagar|factura)?" + _RX_MONTO, re.I)
_RX_SUB = re.compile(r"sub\s*-?\s*total" + _RX_MONTO, re.I)
_RX_IVA = re.compile(r"(?:IVA|impuestos?)(?:\s*\(?\d{1,2}\s*%\)?)?" + _RX_MONTO, re.I)
_RX_LINEA = re.compile(r"^(?P<desc>[A-Za-zÁÉÍÓÚÑáéíóúñ][^\d\n]{2,80}?)\s+(?P<cant>[\d.,]+)\s+\$?\s*(?P<pu>[\d.,]+)\s+\$?\s*(?P<total>[\d.,]+)\s*$",
                       re.M)


def _nit_texto(m: re.Match) -> tuple[str, float, str]:
    base = re.sub(r"\D", "", m.group(1))
    dv = m.group(2)
    if dv is not None and len(base) >= 5:
        ok = str(calcular_dv(base)) == dv
        return f"{base}-{dv}", (0.9 if ok else 0.5), ("dígito de verificación válido" if ok else "dígito de verificación NO coincide")
    return base, 0.6, "sin dígito de verificación"


def _extraer_texto(texto: str, fuente: str) -> dict:
    campos = {k: _campo(None, 0.0, fuente) for k in CAMPOS}
    cufes = sorted(set(_RX_CUFE.findall(texto)))
    if cufes:
        campos["cufe"] = _campo(cufes[0].upper(), 0.9 if len(cufes) == 1 else 0.5, fuente,
                                None if len(cufes) == 1 else f"{len(cufes)} candidatos")
    nits = list(_RX_NIT.finditer(texto))
    if nits:
        v, c, d = _nit_texto(nits[0])
        campos["nit_emisor"] = _campo(v, c, fuente, d + " · primer NIT del documento")
    if len(nits) > 1:
        v, c, d = _nit_texto(nits[1])
        campos["nit_adquiriente"] = _campo(v, min(c, 0.7), fuente, d + " · segundo NIT del documento")
    if m := _RX_NUMERO.search(texto):
        campos["numero"] = _campo(m.group(1).upper(), 0.8, fuente)
    if m := _RX_FECHA.search(texto):
        f = m.group(1)
        if "/" in f:
            d_, m_, a_ = f.split("/")
            f = f"{a_}-{m_}-{d_}"
        campos["fecha"] = _campo(f, 0.8, fuente)
    for clave, rx in (("subtotal", _RX_SUB), ("impuestos", _RX_IVA), ("total", _RX_TOTAL)):
        encontrados = [_dec(x) for x in rx.findall(texto)]
        encontrados = [x for x in encontrados if x is not None]
        if encontrados:
            campos[clave] = _campo(_s(encontrados[-1]), 0.75, fuente)
    lineas = []
    for m in _RX_LINEA.finditer(texto):
        cant, pu, tot = _dec(m.group("cant")), _dec(m.group("pu")), _dec(m.group("total"))
        if cant and pu and tot and abs(cant * pu - tot) <= Decimal("1"):
            lineas.append({"descripcion": m.group("desc").strip(), "cantidad": _s(cant), "unidad": None,
                           "precio_unitario": _s(pu), "valor": _s(tot), "confianza": 0.7, "fuente": fuente})
    return {"campos": campos, "lineas": lineas}


def _extraer_pdf(contenido: bytes) -> dict:
    from pypdf import PdfReader

    try:
        lector = PdfReader(io.BytesIO(contenido))
        if lector.is_encrypted:
            raise FacturaInvalida("PDF cifrado: no se puede leer")
        texto = "\n".join((p.extract_text() or "") for p in lector.pages[:10])
    except FacturaInvalida:
        raise
    except Exception as e:  # noqa: BLE001
        raise FacturaInvalida(f"PDF ilegible: {type(e).__name__}") from e
    if len(texto.strip()) < 20:
        return {"formato": "PDF_SIN_TEXTO", "campos": {k: _campo(None, 0.0, "PDF_SIN_TEXTO") for k in CAMPOS},
                "lineas": [], "nota": "PDF escaneado o sin capa de texto: OCR no disponible; digitar los campos."}
    return {"formato": "PDF_TEXTO", **_extraer_texto(texto, "PDF_TEXTO")}


# ---------------------------------------------------------------------------------------------- validaciones
def _validaciones(campos: dict, lineas: list[dict], esperado: dict | None) -> list[dict]:
    out = []
    cufe = campos["cufe"]["valor"]
    if cufe:
        out.append({"regla": "CUFE_FORMATO", "ok": bool(re.fullmatch(r"[0-9A-Fa-f]{96}", cufe)),
                    "detalle": "96 caracteres hexadecimales (SHA-384)"})
    sub, imp, tot = (_dec(campos[k]["valor"]) for k in ("subtotal", "impuestos", "total"))
    if lineas and sub is not None:
        suma = sum((_dec(x["valor"]) or Decimal(0)) for x in lineas)
        out.append({"regla": "SUMA_LINEAS_IGUAL_SUBTOTAL", "ok": abs(suma - sub) <= Decimal("1"),
                    "detalle": f"Σ líneas {_s(suma)} vs subtotal {_s(sub)}"})
    for x in lineas:
        c, p, v = _dec(x["cantidad"]), _dec(x["precio_unitario"]), _dec(x["valor"])
        if c is not None and p is not None and v is not None and abs(c * p - v) > Decimal("1"):
            out.append({"regla": "LINEA_CANTIDAD_X_PRECIO", "ok": False, "detalle": f"{x['descripcion']}: {c} × {p} ≠ {v}"})
    if sub is not None and tot is not None:
        out.append({"regla": "TOTAL_IGUAL_SUBTOTAL_MAS_IMPUESTOS", "ok": abs((sub + (imp or 0)) - tot) <= Decimal("1"),
                    "detalle": f"{_s(sub)} + {_s(imp or Decimal(0))} vs {_s(tot)}"})
    if esperado:
        nit_e = re.sub(r"[^0-9A-Z]", "", str(campos["nit_emisor"]["valor"] or "").upper())
        nit_x = re.sub(r"[^0-9A-Z]", "", str(esperado.get("nit_proveedor") or "").upper())
        if nit_x:
            out.append({"regla": "NIT_COINCIDE_CON_PROVEEDOR", "ok": bool(nit_e) and (nit_e == nit_x or nit_e[:-1] == nit_x),
                        "detalle": f"{campos['nit_emisor']['valor']} vs {esperado.get('nit_proveedor')}"})
        if esperado.get("cantidad") and lineas:
            q = sum((_dec(x["cantidad"]) or 0) for x in lineas)
            out.append({"regla": "CANTIDAD_NO_SUPERA_ASIGNADA", "ok": q <= _dec(esperado["cantidad"]),
                        "detalle": f"facturado {_s(q)} vs asignado {esperado['cantidad']}"})
        if esperado.get("precio_unitario") and lineas:
            dif = [x for x in lineas if _dec(x["precio_unitario"]) != _dec(esperado["precio_unitario"])]
            out.append({"regla": "PRECIO_IGUAL_AL_APROBADO", "ok": not dif,
                        "detalle": f"aprobado {esperado['precio_unitario']}; distintos: {[x['precio_unitario'] for x in dif]}"})
        if esperado.get("monto_autorizado") and tot is not None:
            out.append({"regla": "TOTAL_NO_SUPERA_AUTORIZADO", "ok": tot <= _dec(esperado["monto_autorizado"]),
                        "detalle": f"{_s(tot)} vs autorizado {esperado['monto_autorizado']}"})
    return out


def _comparar_precios(lineas: list[dict], region: str | None, esperado: dict | None) -> list[dict]:
    """Cada línea frente a compras públicas comparables (Modelo 1, históricos SECOP/TVEC)."""
    from escudo.modelos.evaluacion import evaluar_precio

    out = []
    for x in lineas:
        desc = (esperado or {}).get("producto") or x["descripcion"]
        if not desc or not x["cantidad"] or not x["precio_unitario"]:
            continue
        try:
            r = evaluar_precio(desc, float(x["cantidad"]), region, float(x["precio_unitario"]), x.get("unidad") or "Unidad",
                               codigo_producto=(esperado or {}).get("codigo_producto"))
        except ValueError as e:
            out.append({"descripcion": x["descripcion"], "error": str(e)})
            continue
        out.append({"descripcion": x["descripcion"], **{k: r.get(k) for k in (
            "estado", "efecto_motor", "precio_ofertado", "precio_referencia", "intervalo_esperado", "diferencia_pct",
            "n_observaciones", "explicacion", "version_modelo")}})
    return out


# ---------------------------------------------------------------------------------------------- API
def extraer_factura(nombre_archivo: str, tipo_mime: str, contenido: bytes, region: str | None = None,
                    esperado: dict | None = None) -> dict:
    """Extrae los campos de una factura con su confianza. Lanza FacturaInvalida ante archivos no aceptables."""
    if not contenido or len(contenido) > MAX_BYTES:
        raise FacturaInvalida("El archivo debe tener entre 1 byte y 2 MB")
    real = detectar_tipo(contenido)
    if real != tipo_mime:
        raise FacturaInvalida(f"El contenido real ({real}) no coincide con el tipo declarado ({tipo_mime})")
    if real == "application/xml":
        r = _extraer_xml(contenido)
    elif real == "application/pdf":
        r = _extraer_pdf(contenido)
    elif real in ("image/png", "image/jpeg"):
        r = {"formato": "IMAGEN", "campos": {k: _campo(None, 0.0, "IMAGEN") for k in CAMPOS}, "lineas": [],
             "nota": "OCR no disponible en este despliegue: digitar los campos de la imagen."}
    else:
        raise FacturaInvalida("Tipo no admitido: PDF, XML, PNG o JPEG")
    campos, lineas = r["campos"], r["lineas"]
    return {
        "archivo": {"nombre": nombre_archivo, "tipo_mime": real, "bytes": len(contenido),
                    "sha256": hashlib.sha256(contenido).hexdigest()},
        "formato": r["formato"], **({"contenedor": r["contenedor"]} if "contenedor" in r else {}),
        "campos": campos, "lineas": lineas,
        "validaciones": _validaciones(campos, lineas, esperado),
        "comparacion_precios": _comparar_precios(lineas, region, esperado),
        "requiere_correccion_manual": [k for k, v in campos.items() if v["confianza"] < UMBRAL_CORRECCION]
                                      + (["lineas"] if not lineas or min(x["confianza"] for x in lineas) < UMBRAL_CORRECCION else []),
        "validacion_dian": AVISO_DIAN, "nota": r.get("nota"), "version": VERSION,
    }
