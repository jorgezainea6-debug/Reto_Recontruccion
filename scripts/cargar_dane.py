"""Carga la base municipal DANE en PostgreSQL.municipios (Persona 3).

Columnas esperadas: cod_dane (5 dígitos), nombre, departamento, cod_departamento,
poblacion, latitud, longitud. Fuente real ⇒ es_sintetico = FALSE, fuente = 'DANE'.
personas_afectadas / indice_vulnerabilidad: si se simulan, marcar es_sintetico = TRUE.

TODO(Persona 3): descargar DIVIPOLA + proyecciones de población a data/raw/ y
hacer upsert (INSERT ... ON CONFLICT (cod_dane) DO UPDATE).
"""


def main() -> None:
    raise NotImplementedError("Implementar carga DIVIPOLA / población DANE")


if __name__ == "__main__":
    main()
