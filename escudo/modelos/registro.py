"""Registro y versionado de modelos en Hugging Face Hub.

Convenciones
------------
- Un repositorio de HF por modelo:  ``<HF_NAMESPACE>/escudo-<nombre>``
  (p. ej. ``c851458/escudo-anomalias-proveedores``).
- Cada versión = un commit + un tag semántico ``vX.Y.Z`` en ese repo.
- Contenido de cada versión:
    model.joblib     artefacto entrenado (pipeline de scikit-learn)
    metadata.json    versión, métricas, parámetros, variables, datos (hash), entorno, commit git
    README.md        model card (fuentes, metodología, métricas, equidad, limitaciones)
- Copia local en ``modelos_entrenados/<nombre>/<version>/`` (no se versiona en git).
- El nombre y la versión son los mismos que se registran en ``auditoria.modelo`` /
  ``auditoria.version_modelo`` y en ``escudo.resultados_modelos`` (ClickHouse).

Seguridad: ``joblib`` usa pickle, así que **solo** se deben cargar modelos de repos
propios del equipo. Nunca cargar un .joblib de un repo ajeno.

Solo para entorno local / notebooks (requirements-dev.txt); no se usa en Vercel.
"""

from __future__ import annotations

import hashlib
import json
import os
import platform
import re
import subprocess
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib

from escudo.config import DIR_MODELOS, RAIZ

PREFIJO_REPO = "escudo-"
PATRON_VERSION = re.compile(r"^v\d+\.\d+\.\d+$")


# --------------------------------------------------------------------------- metadatos
@dataclass
class FichaModelo:
    """Todo lo que describe una versión de un modelo (se guarda en metadata.json y README.md)."""

    nombre: str                                   # kebab-case: 'anomalias-proveedores'
    version: str                                  # 'v0.1.0'
    titulo: str
    descripcion: str
    tarea: str                                    # 'anomaly-detection', 'quantile-regression'…
    metodologia: str
    variables: list[str]
    metricas: dict[str, Any]
    parametros: dict[str, Any] = field(default_factory=dict)
    datos: list[dict[str, Any]] = field(default_factory=list)   # {nombre, fuente, filas, sha256}
    equidad: dict[str, Any] = field(default_factory=dict)
    limitaciones: list[str] = field(default_factory=list)
    uso_previsto: str = (
        "Señal de apoyo para revisión humana en ESCUDO RECONSTRUCCIÓN. Puede elevar una operación a "
        "REVISION, nunca anular restricciones presupuestales ni bloquear por sí sola."
    )
    creado_en: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))
    entorno: dict[str, str] = field(default_factory=dict)
    commit_git: str | None = None

    def __post_init__(self) -> None:
        if not PATRON_VERSION.match(self.version):
            raise ValueError(f"Versión inválida '{self.version}': usar formato vX.Y.Z")
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", self.nombre):
            raise ValueError(f"Nombre inválido '{self.nombre}': usar kebab-case en minúsculas")


def sha256_archivo(ruta: Path) -> str:
    h = hashlib.sha256()
    with Path(ruta).open("rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            h.update(bloque)
    return h.hexdigest()


def _entorno() -> dict[str, str]:
    import sklearn

    return {"python": platform.python_version(), "scikit-learn": sklearn.__version__, "joblib": joblib.__version__}


def _commit_git() -> str | None:
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=RAIZ, text=True).strip()
    except Exception:
        return None


# --------------------------------------------------------------------------- model card
def _tabla(d: dict[str, Any]) -> str:
    if not d:
        return "_No reportado._"
    filas = "\n".join(f"| `{k}` | {v:.4g} |" if isinstance(v, float) else f"| `{k}` | {v} |" for k, v in d.items())
    return "| Métrica | Valor |\n|---|---|\n" + filas


def model_card(f: FichaModelo) -> str:
    datos = "\n".join(
        f"- **{d.get('nombre')}** — {d.get('fuente', '')} · {d.get('filas', '?')} filas · sha256 `{str(d.get('sha256', ''))[:12]}…`"
        for d in f.datos
    ) or "_No reportado._"
    limit = "\n".join(f"- {x}" for x in f.limitaciones) or "_No reportado._"
    variables = "\n".join(f"- `{v}`" for v in f.variables)
    return f"""---
library_name: sklearn
language: es
tags:
- govtech
- colombia
- escudo-reconstruccion
- {f.tarea}
---

# {f.titulo} · `{f.version}`

{f.descripcion}

> Proyecto **ESCUDO RECONSTRUCCIÓN** — control preventivo de recursos para emergencias en Colombia.

## Uso previsto
{f.uso_previsto}

## Metodología
{f.metodologia}

**Parámetros**

```json
{json.dumps(f.parametros, ensure_ascii=False, indent=2, default=str)}
```

## Variables
{variables}

## Datos de entrenamiento
{datos}

## Métricas
{_tabla(f.metricas)}

## Equidad
{_tabla(f.equidad)}

## Limitaciones
{limit}

## Cómo cargar esta versión

```python
from escudo.modelos.registro import cargar_modelo
modelo, ficha = cargar_modelo("{f.nombre}", version="{f.version}")
```

## Trazabilidad
- Creado: {f.creado_en}
- Commit del código: `{f.commit_git or 'n/d'}`
- Entorno: {", ".join(f"{k} {v}" for k, v in f.entorno.items())}
"""


# --------------------------------------------------------------------------- local
def dir_version(nombre: str, version: str) -> Path:
    return DIR_MODELOS / nombre / version


def guardar_modelo(modelo: Any, ficha: FichaModelo, sobrescribir: bool = False) -> Path:
    """Guarda artefacto + metadata + model card en modelos_entrenados/<nombre>/<version>/."""
    destino = dir_version(ficha.nombre, ficha.version)
    if destino.exists() and not sobrescribir:
        raise FileExistsError(f"La versión {ficha.version} de {ficha.nombre} ya existe; sube la versión")
    destino.mkdir(parents=True, exist_ok=True)
    ficha.entorno = ficha.entorno or _entorno()
    ficha.commit_git = ficha.commit_git or _commit_git()
    joblib.dump(modelo, destino / "model.joblib")
    (destino / "metadata.json").write_text(
        json.dumps(asdict(ficha), ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )
    (destino / "README.md").write_text(model_card(ficha), encoding="utf-8")
    return destino


def _leer_ficha(carpeta: Path) -> FichaModelo:
    return FichaModelo(**json.loads((carpeta / "metadata.json").read_text(encoding="utf-8")))


# --------------------------------------------------------------------------- Hugging Face
def repo_id(nombre: str, namespace: str | None = None) -> str:
    ns = namespace or os.getenv("HF_NAMESPACE")
    if not ns:
        from huggingface_hub import HfApi

        ns = HfApi().whoami()["name"]
    return f"{ns}/{PREFIJO_REPO}{nombre}"


def publicar_modelo(nombre: str, version: str, privado: bool | None = None, namespace: str | None = None) -> str:
    """Sube la carpeta local de la versión a HF Hub y crea el tag. Devuelve la URL."""
    from huggingface_hub import HfApi

    carpeta = dir_version(nombre, version)
    if not (carpeta / "model.joblib").exists():
        raise FileNotFoundError(f"No existe {carpeta}; entrena y guarda primero")
    if privado is None:
        privado = os.getenv("HF_PRIVADO", "true").lower() != "false"
    api = HfApi()
    rid = repo_id(nombre, namespace)
    api.create_repo(rid, repo_type="model", private=privado, exist_ok=True)
    if version in {t.name for t in api.list_repo_refs(rid).tags}:
        raise FileExistsError(f"El tag {version} ya existe en {rid}; las versiones publicadas son inmutables")
    ficha = _leer_ficha(carpeta)
    commit = api.upload_folder(
        repo_id=rid,
        folder_path=str(carpeta),
        commit_message=f"{nombre} {version}",
        commit_description=json.dumps(ficha.metricas, ensure_ascii=False, default=str),
    )
    api.create_tag(rid, tag=version, revision=commit.oid, tag_message=f"{ficha.titulo} {version}")
    return f"https://huggingface.co/{rid}/tree/{version}"


def versiones_publicadas(nombre: str, namespace: str | None = None) -> list[str]:
    from huggingface_hub import HfApi

    tags = [t.name for t in HfApi().list_repo_refs(repo_id(nombre, namespace)).tags]
    return sorted((t for t in tags if PATRON_VERSION.match(t)), key=lambda v: tuple(map(int, v[1:].split("."))))


def cargar_modelo(nombre: str, version: str = "latest", namespace: str | None = None, local: bool = False):
    """Devuelve (modelo, ficha). `version='latest'` = tag más alto publicado.

    Con `local=True` se lee de modelos_entrenados/ sin tocar la red.
    """
    if local:
        carpeta = dir_version(nombre, version)
    else:
        from huggingface_hub import snapshot_download

        if version == "latest":
            version = versiones_publicadas(nombre, namespace)[-1]
        carpeta = Path(snapshot_download(repo_id(nombre, namespace), revision=version))
    return joblib.load(carpeta / "model.joblib"), _leer_ficha(carpeta)
