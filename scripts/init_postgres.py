"""Aplica sql/postgres/*.sql en orden (útil si NO usas docker compose).

Uso:  python -m scripts.init_postgres
"""

from sqlalchemy import text

from escudo.config import RAIZ
from escudo.db.postgres import get_engine


def main() -> None:
    archivos = sorted((RAIZ / "sql" / "postgres").glob("*.sql"))
    with get_engine().begin() as conn:
        for f in archivos:
            print(f"→ {f.name}")
            conn.exec_driver_sql(f.read_text(encoding="utf-8"))
        print("Rubros:", conn.execute(text("SELECT COUNT(*) FROM rubros")).scalar())


if __name__ == "__main__":
    main()
