"""Carga DIVIPOLA y población proyectada del DANE en PostgreSQL.municipios.

Uso local (requiere el entorno de desarrollo):
    python -m scripts.cargar_dane_divipola --year 2026

Las fuentes Excel se guardan en ``data/raw/`` y se reutilizan en ejecuciones
posteriores. ``--redescargar`` fuerza una descarga nueva y ``--dry-run`` valida
los archivos y muestra una vista previa sin conectarse a PostgreSQL.

Fuentes oficiales:
* DIVIPOLA municipal, con códigos y coordenadas:
  https://geoportal.dane.gov.co/descargas/divipola/DIVIPOLA_Municipios.xlsx
* Serie municipal de población por área 2018-2042 (CNPV 2018):
  https://www.dane.gov.co/files/censo2018/proyecciones-de-poblacion/Municipal/PPED-AreaMun-2018-2042_VP.xlsx

La carga solo actualiza columnas provenientes de DANE. Si ya hay atributos
territoriales sintéticos, como personas afectadas o vulnerabilidad, los conserva
y también conserva su marca ``es_sintetico``.
"""

from __future__ import annotations

import argparse
import math
import re
import unicodedata
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

import pandas as pd


RAIZ = Path(__file__).resolve().parents[1]
DIR_RAW = RAIZ / "data" / "raw"
URL_DIVIPOLA = (
    "https://geoportal.dane.gov.co/descargas/divipola/DIVIPOLA_Municipios.xlsx"
)
URL_POBLACION = (
    "https://www.dane.gov.co/files/censo2018/proyecciones-de-poblacion/"
    "Municipal/PPED-AreaMun-2018-2042_VP.xlsx"
)
ANIO_INICIAL = 2018
ANIO_FINAL = 2042


def normalizar(texto: Any) -> str:
    """Quita tildes y signos para poder comparar encabezados de Excel."""
    if texto is None or (not isinstance(texto, (list, tuple)) and pd.isna(texto)):
        return ""
    valor = str(texto).strip()
    if re.fullmatch(r"\d{4}\.0", valor):
        valor = valor[:-2]
    valor = unicodedata.normalize("NFKD", valor)
    valor = "".join(c for c in valor if not unicodedata.combining(c))
    return re.sub(r"[^a-zA-Z0-9]+", "", valor).lower()


def _headers(fila: pd.Series) -> list[str]:
    """Convierte una fila de Excel en encabezados únicos y legibles."""
    resultado: list[str] = []
    usados: dict[str, int] = {}
    for posicion, valor in enumerate(fila.tolist()):
        nombre = str(valor).strip() if pd.notna(valor) else ""
        if not nombre or nombre.lower().startswith("unnamed"):
            nombre = f"columna_{posicion}"
        numero = usados.get(nombre, 0)
        usados[nombre] = numero + 1
        resultado.append(nombre if numero == 0 else f"{nombre}_{numero + 1}")
    return resultado


def _buscar_columna_codigo(columnas: list[str]) -> str | None:
    normalizadas = {col: normalizar(col) for col in columnas}
    preferidas = [
        col for col, nombre in normalizadas.items()
        if ("cod" in nombre or "codigo" in nombre)
        and any(x in nombre for x in ("municip", "mpio", "dane", "divipola"))
    ]
    if preferidas:
        return preferidas[0]
    return next(
        (col for col, nombre in normalizadas.items() if nombre in {"codigo", "cod", "mpio"}),
        None,
    )


def _buscar_columna_depto_codigo(columnas: list[str]) -> str | None:
    return next(
        (
            col for col in columnas
            if ("cod" in normalizar(col) or "codigo" in normalizar(col))
            and any(x in normalizar(col) for x in ("depto", "dpto", "departamento"))
        ),
        None,
    )


def _buscar_nombre_municipio(columnas: list[str]) -> str | None:
    return next(
        (
            col for col in columnas
            if any(x in normalizar(col) for x in ("municipio", "mpio"))
            and not any(x in normalizar(col) for x in ("codigo", "cod", "area"))
        ),
        None,
    )


def _buscar_nombre_depto(columnas: list[str]) -> str | None:
    return next(
        (
            col for col in columnas
            if any(x in normalizar(col) for x in ("departamento", "depto", "dpto"))
            and not any(x in normalizar(col) for x in ("codigo", "cod"))
        ),
        None,
    )


def _buscar_columna(columnas: list[str], opciones: tuple[str, ...]) -> str | None:
    normalizadas = {col: normalizar(col) for col in columnas}
    for opcion in opciones:
        for col, nombre in normalizadas.items():
            if nombre == opcion:
                return col
    return None


def _es_anio_columna(columna: str) -> bool:
    return re.search(r"(?<!\d)(?:19|20)\d{2}(?!\d)", str(columna)) is not None


def _combinar_encabezados(fila_superior: pd.Series, fila_inferior: pd.Series) -> list[str]:
    """Aplana encabezados DIVIPOLA agrupados, por ejemplo Municipio/Codigo."""
    grupos = {"departamento", "municipio", "tipo", "localizacion"}
    grupo_actual = ""
    combinados: list[str] = []
    for arriba, abajo in zip(fila_superior.tolist(), fila_inferior.tolist()):
        texto_arriba = str(arriba).strip() if pd.notna(arriba) else ""
        texto_abajo = str(abajo).strip() if pd.notna(abajo) else ""
        nombre_arriba = normalizar(texto_arriba)
        if nombre_arriba:
            grupo_actual = texto_arriba if nombre_arriba in grupos else ""
        if texto_abajo:
            if grupo_actual:
                combinados.append(f"{grupo_actual} {texto_abajo}")
            else:
                combinados.append(texto_abajo)
        else:
            combinados.append(texto_arriba)
    return combinados


def _leer_tabla_excel(ruta: Path, *, tipo: str) -> pd.DataFrame:
    """Encuentra encabezados aunque el libro tenga títulos y notas iniciales."""
    if not ruta.is_file():
        raise FileNotFoundError(f"No existe el archivo de datos: {ruta}")

    libro = pd.ExcelFile(ruta)
    for hoja in libro.sheet_names:
        crudo = pd.read_excel(libro, sheet_name=hoja, header=None, dtype=object)
        for indice in range(min(40, len(crudo))):
            candidatos = [(_headers(crudo.iloc[indice]), 1)]
            if indice + 1 < len(crudo):
                columnas_dobles = _headers(
                    pd.Series(_combinar_encabezados(crudo.iloc[indice], crudo.iloc[indice + 1]))
                )
                candidatos.append((columnas_dobles, 2))

            for columnas, filas_encabezado in candidatos:
                codigo = _buscar_columna_codigo(columnas)
                if codigo is None:
                    continue

                if tipo == "divipola":
                    tiene_campos = (
                        _buscar_nombre_municipio(columnas) is not None
                        and _buscar_nombre_depto(columnas) is not None
                    )
                else:
                    tiene_campos = (
                        any(_es_anio_columna(col) for col in columnas)
                        or _buscar_columna(columnas, ("ano", "anio", "year", "vigencia")) is not None
                    )
                if not tiene_campos:
                    continue

                datos = crudo.iloc[indice + filas_encabezado :].copy()
                datos.columns = columnas
                datos = datos.dropna(how="all")
                return datos.reset_index(drop=True)

    raise ValueError(
        f"No pude identificar los encabezados de {ruta.name}. "
        "Revisa que sea la versión Excel oficial del DANE."
    )


def _entero(valor: Any) -> int | None:
    if valor is None or pd.isna(valor):
        return None
    if isinstance(valor, (int, float)):
        if not math.isfinite(float(valor)):
            return None
        return int(round(float(valor)))
    digitos = re.sub(r"\D", "", str(valor))
    return int(digitos) if digitos else None


def _decimal(valor: Any) -> float | None:
    if valor is None or pd.isna(valor):
        return None
    if isinstance(valor, (int, float)):
        numero = float(valor)
    else:
        texto = str(valor).strip().replace(" ", "")
        if not texto:
            return None
        if "," in texto and "." not in texto:
            texto = texto.replace(",", ".")
        else:
            texto = texto.replace(",", "")
        try:
            numero = float(texto)
        except ValueError:
            return None
    return numero if math.isfinite(numero) else None


def _codigo_dane(codigo: Any, codigo_depto: Any = None) -> str | None:
    """Devuelve el código municipal DIVIPOLA como cinco caracteres."""
    if codigo is None or pd.isna(codigo):
        return None
    texto = str(codigo).strip()
    if re.fullmatch(r"\d+\.0", texto):
        texto = texto[:-2]
    digitos = re.sub(r"\D", "", texto)
    if len(digitos) == 5:
        return digitos

    depto = _entero(codigo_depto)
    if depto is not None and 1 <= len(digitos) <= 3:
        return f"{depto:02d}{int(digitos):03d}"
    if len(digitos) == 4:
        return digitos.zfill(5)
    return None


def _valor_texto(valor: Any) -> str | None:
    if valor is None or pd.isna(valor):
        return None
    texto = re.sub(r"\s+", " ", str(valor)).strip()
    return texto or None


def cargar_divipola(ruta: Path) -> dict[str, dict[str, Any]]:
    datos = _leer_tabla_excel(ruta, tipo="divipola")
    columnas = list(datos.columns)
    col_codigo = _buscar_columna_codigo(columnas)
    col_depto_codigo = _buscar_columna_depto_codigo(columnas)
    col_municipio = _buscar_nombre_municipio(columnas)
    col_departamento = _buscar_nombre_depto(columnas)
    col_latitud = next((c for c in columnas if "lat" in normalizar(c)), None)
    col_longitud = next((c for c in columnas if "long" in normalizar(c)), None)
    if not all((col_codigo, col_municipio, col_departamento)):
        raise ValueError("DIVIPOLA debe incluir códigos y nombres de municipio y departamento.")

    municipios: dict[str, dict[str, Any]] = {}
    for _, fila in datos.iterrows():
        codigo = _codigo_dane(
            fila.get(col_codigo), fila.get(col_depto_codigo) if col_depto_codigo else None
        )
        nombre = _valor_texto(fila.get(col_municipio))
        departamento = _valor_texto(fila.get(col_departamento))
        if not codigo or not nombre or not departamento:
            continue

        latitud = _decimal(fila.get(col_latitud)) if col_latitud else None
        longitud = _decimal(fila.get(col_longitud)) if col_longitud else None
        if latitud is not None and not -90 <= latitud <= 90:
            latitud = None
        if longitud is not None and not -180 <= longitud <= 180:
            longitud = None

        municipios[codigo] = {
            "cod_dane": codigo,
            "nombre": nombre,
            "departamento": departamento,
            "cod_departamento": codigo[:2],
            "latitud": latitud,
            "longitud": longitud,
        }

    if not municipios:
        raise ValueError(f"No encontré municipios con código válido en {ruta.name}.")
    return municipios


def cargar_poblacion(ruta: Path, anio: int) -> dict[str, int]:
    datos = _leer_tabla_excel(ruta, tipo="poblacion")
    columnas = list(datos.columns)
    col_codigo = _buscar_columna_codigo(columnas)
    col_depto_codigo = _buscar_columna_depto_codigo(columnas)
    if col_codigo is None:
        raise ValueError(f"No encontré un código municipal en {ruta.name}.")

    col_anio = next(
        (
            c for c in columnas
            if re.search(rf"(?<!\d){anio}(?!\d)", str(c)) is not None
        ),
        None,
    )
    col_anio_largo = _buscar_columna(columnas, ("ano", "anio", "year", "vigencia"))
    if col_anio is None and col_anio_largo is None:
        raise ValueError(f"El archivo no contiene la proyección para {anio}.")

    col_poblacion = None
    if col_anio is None:
        candidatas = [
            c for c in columnas
            if any(x in normalizar(c) for x in ("poblacion", "total"))
            and not any(x in normalizar(c) for x in ("codigo", "cod", "area", "sexo", "edad"))
        ]
        col_poblacion = next(
            (c for c in candidatas if "poblacion" in normalizar(c)),
            candidatas[0] if candidatas else None,
        )
        if col_poblacion is None:
            raise ValueError("No encontré la columna de población en la serie DANE.")

    col_area = next((c for c in columnas if "area" in normalizar(c)), None)
    filas_por_codigo: dict[str, list[tuple[int, str | None]]] = defaultdict(list)
    for _, fila in datos.iterrows():
        codigo = _codigo_dane(
            fila.get(col_codigo), fila.get(col_depto_codigo) if col_depto_codigo else None
        )
        if not codigo:
            continue
        if col_anio is not None:
            poblacion = _entero(fila.get(col_anio))
        else:
            anio_fila = _entero(fila.get(col_anio_largo))
            if anio_fila != anio:
                continue
            poblacion = _entero(fila.get(col_poblacion))
        if poblacion is None or poblacion < 0:
            continue
        area = normalizar(fila.get(col_area)) if col_area else None
        filas_por_codigo[codigo].append((poblacion, area))

    poblacion_por_codigo: dict[str, int] = {}
    for codigo, filas in filas_por_codigo.items():
        # Si el libro incluye un total municipal explícito, se prefiere para no
        # sumar el total de nuevo a las áreas de cabecera y rural.
        totales = [valor for valor, area in filas if area and "total" in area]
        if totales:
            poblacion_por_codigo[codigo] = totales[-1]
        elif len(filas) == 1:
            poblacion_por_codigo[codigo] = filas[0][0]
        elif col_area:
            poblacion_por_codigo[codigo] = sum(valor for valor, _ in filas)
        else:
            raise ValueError(
                f"La serie tiene varias filas para {codigo} sin una columna de área; "
                "no puedo calcular un total municipal sin arriesgar duplicados."
            )
    if not poblacion_por_codigo:
        raise ValueError(f"No encontré población para {anio} en {ruta.name}.")
    return poblacion_por_codigo


def descargar_si_hace_falta(ruta: Path, url: str, *, redescargar: bool) -> None:
    if ruta.is_file() and not redescargar:
        return
    try:
        import requests
    except ImportError as exc:
        raise RuntimeError(
            "Falta requests. Activa el entorno de desarrollo e instala requirements-dev.txt."
        ) from exc

    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_suffix(ruta.suffix + ".part")
    try:
        respuesta = requests.get(url, stream=True, timeout=(20, 120))
        respuesta.raise_for_status()
        with temporal.open("wb") as archivo:
            for bloque in respuesta.iter_content(chunk_size=1024 * 128):
                if bloque:
                    archivo.write(bloque)
        temporal.replace(ruta)
    except Exception:
        temporal.unlink(missing_ok=True)
        raise


def guardar_en_postgres(registros: list[dict[str, Any]]) -> int:
    # SQLAlchemy solo hace falta para una carga real; el dry-run debe poder
    # validar las fuentes incluso si Windows bloquea su extensión opcional C.
    from sqlalchemy import text

    from escudo.db.postgres import get_engine

    sql = text(
        """
        INSERT INTO municipios (
            cod_dane, nombre, departamento, cod_departamento, poblacion,
            personas_afectadas, indice_vulnerabilidad, indice_prioridad,
            latitud, longitud, fuente, es_sintetico
        ) VALUES (
            :cod_dane, :nombre, :departamento, :cod_departamento, :poblacion,
            NULL, NULL, NULL, :latitud, :longitud, 'DANE', FALSE
        )
        ON CONFLICT (cod_dane) DO UPDATE SET
            nombre = EXCLUDED.nombre,
            departamento = EXCLUDED.departamento,
            cod_departamento = EXCLUDED.cod_departamento,
            poblacion = COALESCE(EXCLUDED.poblacion, municipios.poblacion),
            latitud = EXCLUDED.latitud,
            longitud = EXCLUDED.longitud,
            fuente = 'DANE'
        """
    )
    with get_engine().begin() as conn:
        conn.execute(sql, registros)
    return len(registros)


def _argumentos() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Carga DIVIPOLA y población DANE a PostgreSQL.")
    parser.add_argument(
        "--year", "--anio", dest="anio", type=int, default=date.today().year,
        help=f"Año de proyección a cargar ({ANIO_INICIAL}-{ANIO_FINAL}; default: año actual).",
    )
    parser.add_argument("--divipola", type=Path, default=DIR_RAW / "DIVIPOLA_Municipios.xlsx")
    parser.add_argument(
        "--poblacion", type=Path, default=DIR_RAW / "PPED-AreaMun-2018-2042_VP.xlsx"
    )
    parser.add_argument("--redescargar", action="store_true", help="Descarga de nuevo los Excel oficiales.")
    parser.add_argument("--no-descargar", action="store_true", help="Usa los Excel locales existentes.")
    parser.add_argument("--dry-run", action="store_true", help="Valida y resume los datos sin escribir en la BD.")
    args = parser.parse_args()
    if not ANIO_INICIAL <= args.anio <= ANIO_FINAL:
        parser.error(f"--year debe estar entre {ANIO_INICIAL} y {ANIO_FINAL}.")
    return args


def main() -> None:
    args = _argumentos()
    if not args.no_descargar:
        try:
            descargar_si_hace_falta(args.divipola, URL_DIVIPOLA, redescargar=args.redescargar)
            descargar_si_hace_falta(args.poblacion, URL_POBLACION, redescargar=args.redescargar)
        except Exception as exc:
            raise SystemExit(
                f"No pude descargar las fuentes del DANE: {exc}\n"
                "Puedes descargar los Excel manualmente y pasarlos con --divipola y --poblacion."
            ) from exc

    municipios = cargar_divipola(args.divipola)
    poblacion = cargar_poblacion(args.poblacion, args.anio)
    sin_poblacion = sorted(set(municipios) - set(poblacion))
    registros = [
        {**municipio, "poblacion": poblacion.get(codigo)}
        for codigo, municipio in sorted(municipios.items())
    ]

    print(f"Municipios DIVIPOLA: {len(municipios)}")
    print(f"Municipios con proyección {args.anio}: {len(set(municipios) & set(poblacion))}")
    print(f"Sin proyección para {args.anio}: {len(sin_poblacion)}")
    if sin_poblacion:
        print("Códigos sin población (se cargarán como NULL): " + ", ".join(sin_poblacion[:20]))
    print("Vista previa:")
    for registro in registros[:5]:
        print(
            f"  {registro['cod_dane']} {registro['nombre']}, {registro['departamento']} "
            f"población={registro['poblacion']} lat={registro['latitud']} lon={registro['longitud']}"
        )

    if args.dry_run:
        print("Dry run: no se escribió en PostgreSQL.")
        return
    cantidad = guardar_en_postgres(registros)
    print(f"Carga completada: {cantidad} municipios insertados o actualizados en PostgreSQL.")


if __name__ == "__main__":
    main()
