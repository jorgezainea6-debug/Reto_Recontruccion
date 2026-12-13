"""Minimización de datos personales (Ley 1581 de 2012, principio de finalidad y necesidad).

Las fuentes públicas (SECOP, TVEC, RUES) publican datos de personas naturales que los modelos no necesitan:
representantes legales, supervisores, ordenadores del gasto, contacto y datos bancarios. Aunque son públicos,
no se replican en la plataforma. Se conservan los identificadores del PROVEEDOR y de la ENTIDAD, que son la
unidad de análisis (y en las tablas publicadas el NIT del proveedor se reemplaza por una huella).
"""

from __future__ import annotations

import json
import re
from typing import Any

# Coincide con nombres de campo en inglés (Croma) y en español (datos.gov.co).
CAMPO_PERSONAL = re.compile(
    r"legal_rep|representante|nombre_del_rep|replegal|supervisor|ordenador|orderer|solicitante|"
    r"correo|e_?mail|telefono|tel[eé]fono|celular|phone|direcci|address|domicil|"
    r"cuenta|banco|bank|account|genero|gender|sexo|nacionalidad|nationality|"
    r"n_mero_de_documento|tipo_de_documento|cedula|c_dula", re.I)


def es_personal(campo: str) -> bool:
    return bool(CAMPO_PERSONAL.search(campo))


def minimizar_registro(valor: Any) -> Any:
    """Quita (en cualquier nivel) los campos con datos de personas naturales."""
    if isinstance(valor, dict):
        return {k: minimizar_registro(v) for k, v in valor.items() if not es_personal(str(k))}
    if isinstance(valor, list):
        return [minimizar_registro(v) for v in valor]
    return valor


def minimizar_json(texto: str) -> str:
    return json.dumps(minimizar_registro(json.loads(texto)), ensure_ascii=False)
