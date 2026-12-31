import hashlib
import os
from datetime import UTC, datetime
from uuid import uuid4

import psycopg
import pytest
from gateway.db import Connection, connect, migrate
from gateway.events import Event, tenant
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import ValidationError


def test_envelope() -> None:
    fields = {
        "org_id": uuid4(),
        "event_id": uuid4(),
        "source_id": uuid4(),
        "occurred_at": datetime.now(UTC),
        "received_at": datetime.now(UTC),
        "severity": 2,
        "category": "authentication",
        "provenance": "synthetic",
        "run_id": uuid4(),
    }
    event = Event.model_validate(fields)
    assert event == Event.model_validate_json(event.model_dump_json())
    updates: list[dict[str, object]] = [
        {"version": 2},
        {"run_id": None},
        {"severity": 6},
        {"occurred_at": "2026-01-01T09:00:00"},
        {"secret": "invalid"},
    ]
    for update in updates:
        with pytest.raises(ValidationError):
            Event.model_validate({**fields, **update})


def test_reused_connection() -> None:
    migrate()
    with connect() as admin:
        a, b = [
            r["id"]
            for r in admin.execute(
                "INSERT INTO organizations(name) VALUES ('Org A'),('Org B') RETURNING id"
            )
        ]
    source, event, case = uuid4(), uuid4(), uuid4()
    with ConnectionPool(
        os.environ["DATABASE_URL"],
        connection_class=Connection,
        kwargs={"row_factory": dict_row},
        min_size=1,
        max_size=1,
    ) as pool:
        with pool.connection() as db, tenant(db, a):
            pid = db.info.backend_pid
            db.execute(
                "INSERT INTO sources(org_id,id,name) VALUES (%s,%s,'endpoint')",
                (a, source),
            )
            sql = "INSERT INTO events(org_id,event_id,source_id,occurred_at,severity,category,provenance) VALUES (%s,%s,%s,now(),1,'device','authorized')"
            db.execute(sql, (a, event, source))
            with pytest.raises(psycopg.errors.UniqueViolation), db.transaction():
                db.execute(sql, (a, event, source))
            db.execute(
                "INSERT INTO cases(org_id,id,title) VALUES (%s,%s,'sample')", (a, case)
            )
            db.execute(
                "INSERT INTO evidence(org_id,event_id,case_id,hold) VALUES (%s,%s,%s,true)",
                (a, event, case),
            )
            db.execute(
                "INSERT INTO evidence(org_id,event_id,case_id,hold) VALUES(%s,%s,%s,false)",
                (a, event, case),
            )
            assert db.execute("DELETE FROM evidence WHERE NOT hold").rowcount == 1
            with pytest.raises(psycopg.errors.CheckViolation), db.transaction():
                db.execute("DELETE FROM evidence")
            with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
                db.execute("UPDATE evidence SET hold=false")
        with pool.connection() as db, tenant(db, b):
            assert db.info.backend_pid == pid
            assert db.execute("SELECT * FROM events").fetchall() == []
            with pytest.raises(psycopg.errors.ForeignKeyViolation), db.transaction():
                db.execute(sql, (b, event, source))
            with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
                db.execute(sql, (a, uuid4(), source))
        with pool.connection() as db:
            db.execute("SET LOCAL ROLE sentinel_telemetry")
            assert not db.execute("SELECT * FROM evidence").fetchall()


def test_step04_upgrade(monkeypatch: pytest.MonkeyPatch) -> None:
    from gateway import db as database

    schema = "upgrade_" + uuid4().hex
    original = database.connect
    with original() as admin:
        admin.execute(
            psycopg.sql.SQL("CREATE SCHEMA {}").format(psycopg.sql.Identifier(schema))
        )

    def isolated() -> Connection:
        db = original()
        db.execute(
            psycopg.sql.SQL("SET search_path TO {}").format(
                psycopg.sql.Identifier(schema)
            )
        )
        db.commit()
        return db

    monkeypatch.setattr(database, "connect", isolated)
    try:
        path = database.MIGRATIONS / "001_identity.sql"
        with isolated() as db:
            db.execute(path.read_text())
            db.execute(
                "CREATE TABLE schema_versions(name text PRIMARY KEY, checksum text NOT NULL)"
            )
            db.execute(
                "INSERT INTO schema_versions VALUES (%s,%s)",
                (path.name, hashlib.sha256(path.read_bytes()).hexdigest()),
            )
            db.execute("INSERT INTO organizations(name) VALUES ('Existing')")
        migrate()
        with isolated() as db:
            assert db.execute("SELECT name FROM organizations").fetchall() == [
                {"name": "Existing"}
            ]
            assert db.execute("SELECT * FROM events").fetchall() == []
    finally:
        with original() as admin:
            admin.execute(
                psycopg.sql.SQL("DROP SCHEMA {} CASCADE").format(
                    psycopg.sql.Identifier(schema)
                )
            )
