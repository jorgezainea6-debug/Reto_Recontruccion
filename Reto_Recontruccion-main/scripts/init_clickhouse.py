"""Crea las tablas analíticas en ClickHouse Cloud.

Uso:  python -m scripts.init_clickhouse
"""

from escudo.config import RAIZ
from escudo.db.clickhouse import get_client


def main() -> None:
    sql = (RAIZ / "sql" / "clickhouse" / "001_schema.sql").read_text(encoding="utf-8")
    sentencias = [s.strip() for s in sql.split(";")]
    cliente = get_client()
    for s in sentencias:
        cuerpo = "\n".join(l for l in s.splitlines() if not l.strip().startswith("--")).strip()
        if cuerpo:
            cliente.command(cuerpo)
            print("→", cuerpo.splitlines()[0][:80])


if __name__ == "__main__":
    main()
