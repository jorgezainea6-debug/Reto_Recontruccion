"""Ley 1581: los datos de personas naturales de las fuentes públicas no se replican."""

import json

from escudo.datos.privacidad import es_personal, minimizar_json, minimizar_registro


def test_quita_personas_naturales_y_conserva_proveedor_y_entidad():
    r = {"id": "CO1", "provider_document": "900373913", "provider": "ACME SAS", "entity_nit": "890399011",
         "legal_rep_name": "Persona", "legal_rep_document": "123", "supervisor_document": "456",
         "expense_orderer": "X", "payment_orderer_document": "789", "valor": 10,
         "contactos": [{"correo_electronico": "a@b.co", "telefono": "300", "cargo": "gerente"}]}
    m = minimizar_registro(r)
    assert set(m) == {"id", "provider_document", "provider", "entity_nit", "valor", "contactos"}
    assert m["contactos"] == [{"cargo": "gerente"}]


def test_nombres_en_espanol_de_datos_gov_co():
    for campo in ("nombre_representante_legal", "identificaci_n_representante", "n_mero_de_documento",
                  "direcci_n", "cuenta_bancaria", "banco", "genero_representante", "sexo_replegal"):
        assert es_personal(campo), campo
    for campo in ("nit_entidad", "documento_proveedor", "valor_del_contrato", "nombre_entidad", "departamento"):
        assert not es_personal(campo), campo


def test_minimizar_json():
    assert json.loads(minimizar_json('{"a": 1, "supervisor": "x"}')) == {"a": 1}
