import hashlib
import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg.rows import DictRow, dict_row

load_dotenv()
MIGRATIONS = Path(__file__).resolve().parents[3] / "databases" / "migrations"
Connection = psycopg.Connection[DictRow]


def connect() -> Connection:
    return psycopg.connect(
        os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=3
    )


def migrate() -> None:
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(714310)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS schema_versions(name text PRIMARY KEY, checksum text NOT NULL)"
        )
        for path in sorted(MIGRATIONS.glob("[0-9]*.sql")):
            body = path.read_bytes()
            checksum = hashlib.sha256(body).hexdigest()
            previous = db.execute(
                "SELECT checksum FROM schema_versions WHERE name=%s", (path.name,)
            ).fetchone()
            if previous:
                if previous["checksum"] != checksum:
                    raise RuntimeError(f"Changed migration {path.name}")
                continue
            db.execute(body.decode())
            db.execute(
                "INSERT INTO schema_versions VALUES (%s,%s)", (path.name, checksum)
            )


if __name__ == "__main__":
    migrate()
