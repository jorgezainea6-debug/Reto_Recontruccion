"""Configuración central leída desde variables de entorno (.env)."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

RAIZ = Path(__file__).resolve().parent.parent
load_dotenv(RAIZ / ".env")

DIR_DATOS_RAW = RAIZ / "data" / "raw"
DIR_DATOS_PROC = RAIZ / "data" / "processed"
DIR_MODELOS = RAIZ / "modelos_entrenados"


@dataclass(frozen=True)
class PostgresConfig:
    # En Vercel (Neon / Supabase) se usa DATABASE_URL; en local, las variables sueltas.
    database_url: str = os.getenv("DATABASE_URL", "") or os.getenv("POSTGRES_URL", "")
    host: str = os.getenv("POSTGRES_HOST", "localhost")
    port: int = int(os.getenv("POSTGRES_PORT", "5432"))
    db: str = os.getenv("POSTGRES_DB", "escudo")
    user: str = os.getenv("POSTGRES_USER", "escudo")
    password: str = os.getenv("POSTGRES_PASSWORD", "")
    driver: str = os.getenv(
        "POSTGRES_DRIVER", "psycopg" if os.getenv("VERCEL") == "1" else "pg8000"
    )

    @property
    def url(self) -> str:
        driver_url = f"postgresql+{self.driver}://"
        if self.database_url:
            # SQLAlchemy necesita el driver explícito (psycopg v3)
            return re.sub(r"^postgres(?:ql)?(?:\+\w+)?://", driver_url, self.database_url)
        return f"{driver_url}{self.user}:{self.password}@{self.host}:{self.port}/{self.db}"


@dataclass(frozen=True)
class ClickHouseConfig:
    host: str = os.getenv("CLICKHOUSE_HOST", "")
    port: int = int(os.getenv("CLICKHOUSE_PORT", "8443"))
    user: str = os.getenv("CLICKHOUSE_USER", "default")
    password: str = os.getenv("CLICKHOUSE_PASSWORD", "")
    database: str = os.getenv("CLICKHOUSE_DATABASE", "escudo")
    secure: bool = os.getenv("CLICKHOUSE_SECURE", "true").lower() == "true"


POSTGRES = PostgresConfig()
CLICKHOUSE = ClickHouseConfig()
USUARIO_DEMO = os.getenv("ESCUDO_USUARIO_DEMO", "operador.demo")
CROMA_API_KEY = os.getenv("CROMA_API_KEY", "").strip()
EN_VERCEL = os.getenv("VERCEL") == "1"
