"""Descarga SECOP II / TVEC desde datos.gov.co y carga en ClickHouse (Persona 2).

Pasos:
 1. Descargar (API Socrata) → data/raw/
 2. Limpiar y homologar productos / unidades → data/processed/
 3. Ajustar por IPC (tabla escudo.ipc)
 4. insertar_df("precios_historicos", df) / insertar_df("contratos_proveedor", df)

TODO(Persona 2): confirmar los identificadores de los datasets en datos.gov.co
y completar DATASETS. Usar SOCRATA_APP_TOKEN de .env para evitar límites.
"""

DATASETS: dict[str, str] = {
    # "secop_ii_contratos": "<id-dataset>",
    # "tvec_compras_item": "<id-dataset>",
}


def main() -> None:
    raise NotImplementedError("Completar DATASETS y la lógica de descarga/carga")


if __name__ == "__main__":
    main()
