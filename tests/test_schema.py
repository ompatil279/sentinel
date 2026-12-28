import psycopg
import pytest
from gateway.db import connect, migrate


def test_identity_constraints() -> None:
    migrate()
    migrate()
    with connect() as db:
        orgs = db.execute(
            "INSERT INTO organizations(name) VALUES ('A'),('B') RETURNING id"
        ).fetchall()
        a, b = (item["id"] for item in orgs)
        team = db.execute(
            "INSERT INTO teams(org_id,name) VALUES (%s,'Test') RETURNING id", (a,)
        ).fetchone()
        user = db.execute(
            "INSERT INTO users(email,password_hash) VALUES ('fixture@example.test','disabled') RETURNING id"
        ).fetchone()
        assert team and user
        with pytest.raises(psycopg.errors.ForeignKeyViolation), db.transaction():
            db.execute(
                "INSERT INTO memberships VALUES (%s,%s,'Viewer',%s)",
                (b, user["id"], team["id"]),
            )
        with pytest.raises(psycopg.errors.ForeignKeyViolation), db.transaction():
            db.execute(
                "INSERT INTO sessions VALUES ('fixture',%s,%s,now(),NULL)",
                (a, user["id"]),
            )
        db.rollback()
