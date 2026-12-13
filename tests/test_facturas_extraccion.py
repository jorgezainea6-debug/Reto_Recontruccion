import base64
from pathlib import Path

import pytest

from escudo.documentos.facturas import FacturaInvalida, extraer_factura

EJ = Path(__file__).resolve().parent.parent / "data" / "ejemplos" / "facturas"


def leer(n):
    return (EJ / n).read_bytes()


def test_xml_ubl_alta_confianza_y_comparacion_con_asignacion():
    r = extraer_factura("f.xml", "application/xml", leer("FE-1001_demo_ubl.xml"), None,
                        {"nit_proveedor": "DEMO-P-1", "cantidad": "10000", "precio_unitario": "1500",
                         "monto_autorizado": "15000000", "codigo_producto": "DEMO-PROD-1"})
    assert r["formato"] == "XML_UBL_DIAN" and r["requiere_correccion_manual"] == []
    assert r["campos"]["numero"]["valor"] == "FE-1001" and r["campos"]["total"]["valor"] == "15000000.00"
    assert len(r["campos"]["cufe"]["valor"]) == 96 and all(v["ok"] for v in r["validaciones"])
    assert r["comparacion_precios"][0]["estado"] == "NORMAL"
    assert r["validacion_dian"]["oficial"] is False and len(r["archivo"]["sha256"]) == 64


def test_xml_detecta_inconsistencias_con_la_asignacion():
    r = extraer_factura("f.xml", "application/xml", leer("FE-1001_demo_ubl.xml"), None,
                        {"nit_proveedor": "DEMO-P-2", "cantidad": "5000", "precio_unitario": "1400", "monto_autorizado": "7000000"})
    fallas = {v["regla"] for v in r["validaciones"] if not v["ok"]}
    assert fallas == {"NIT_COINCIDE_CON_PROVEEDOR", "CANTIDAD_NO_SUPERA_ASIGNADA", "PRECIO_IGUAL_AL_APROBADO",
                      "TOTAL_NO_SUPERA_AUTORIZADO"}


def test_attached_document_dian():
    interno = leer("FE-1001_demo_ubl.xml").decode().split("?>", 1)[1]
    cont = ('<?xml version="1.0"?><AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" '
            'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" '
            'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">'
            f'<cac:Attachment><cac:ExternalReference><cbc:Description><![CDATA[{interno}]]></cbc:Description>'
            '</cac:ExternalReference></cac:Attachment></AttachedDocument>').encode()
    r = extraer_factura("ad.xml", "application/xml", cont)
    assert r["contenedor"] == "AttachedDocument/Invoice" and r["campos"]["numero"]["valor"] == "FE-1001"


def test_pdf_con_texto_reglas_y_digito_de_verificacion():
    r = extraer_factura("f.pdf", "application/pdf", leer("FE-2001_demo.pdf"))
    c = r["campos"]
    assert r["formato"] == "PDF_TEXTO" and c["numero"]["valor"] == "FE-2001" and c["fecha"]["valor"] == "2026-06-10"
    assert c["nit_emisor"]["valor"] == "900373913-4" and c["nit_emisor"]["confianza"] == 0.9
    assert c["impuestos"]["valor"] == "0.00" and c["total"]["valor"] == "4750000.00"
    assert r["lineas"][0]["cantidad"] == "100.00" and "total" in r["requiere_correccion_manual"]


def test_imagen_sin_ocr_no_inventa_valores():
    r = extraer_factura("f.png", "image/png", leer("escaneada_demo.png"))
    assert r["formato"] == "IMAGEN" and all(v["valor"] is None and v["confianza"] == 0 for v in r["campos"].values())
    assert set(r["requiere_correccion_manual"]) >= {"cufe", "total", "lineas"}


@pytest.mark.parametrize("contenido,mime,mensaje", [
    (b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>', "application/xml", "DOCTYPE"),
    (b"%PDF-1.4 falso", "application/xml", "no coincide"),
    (b"", "application/pdf", "entre 1 byte"),
    (b"GIF89a", "image/gif", "no coincide"),
])
def test_archivos_rechazados(contenido, mime, mensaje):
    with pytest.raises(FacturaInvalida, match=mensaje):
        extraer_factura("x", mime, contenido)


def test_api_extraer():
    from fastapi.testclient import TestClient

    from escudo.api.app import app
    c = TestClient(app)
    b64 = base64.b64encode(leer("FE-1001_demo_ubl.xml")).decode()
    r = c.post("/api/py/facturas/extraer", json={"nombre_archivo": "f.xml", "tipo_mime": "application/xml", "contenido_base64": b64})
    assert r.status_code == 200 and r.json()["campos"]["cufe"]["confianza"] == 0.99
    assert c.post("/api/py/facturas/extraer", json={"nombre_archivo": "f", "tipo_mime": "application/pdf",
                                                    "contenido_base64": "no-es-base64!"}).status_code == 422
