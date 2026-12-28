import secrets
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from gateway.auth import COOKIE, ORIGIN, Credentials, digest
from gateway.bootstrap import create
from gateway.db import connect, migrate
from gateway.main import app


@pytest.fixture
def owner() -> tuple[TestClient, dict[str, str]]:
    migrate()
    data = {"email": f"{uuid4()}@example.org", "password": secrets.token_urlsafe(18)}
    create("Pune", Credentials.model_validate(data))
    c = client()
    assert c.post("/api/auth/login", json=data).status_code == 200
    return c, data


def client() -> TestClient:
    c = TestClient(app, base_url="https://localhost")
    c.headers.update(
        {"origin": ORIGIN, "x-csrf-token": c.get("/api/auth/challenge").json()["csrf"]}
    )
    return c


def test_switch_and_denied_write(owner: tuple[TestClient, dict[str, str]]) -> None:
    c, data = owner
    old = c.cookies[COOKIE]
    with connect() as db:
        b = db.execute(
            "INSERT INTO organizations(name) VALUES ('Mumbai') RETURNING id"
        ).fetchone()
        assert b
        target = {"organization": str(b["id"])}
    assert c.post("/api/auth/switch", json=target).status_code == 403
    with connect() as db:
        db.execute(
            "INSERT INTO memberships(org_id,user_id,role) SELECT %s,id,'Viewer' FROM users WHERE email=%s",
            (b["id"], data["email"]),
        )
    assert c.post("/api/auth/switch", json=target).status_code == 200
    assert c.get("/api/auth/me").json()["permissions"] == ["summary:read"]
    assert (
        c.post(
            "/api/auth/invite", json={"email": data["email"], "role": "Admin"}
        ).status_code
        == 403
    )
    assert (
        c.get("/api/auth/me", headers={"cookie": f"{COOKIE}={old}"}).status_code == 401
    )
    with connect() as db:
        assert db.execute(
            "SELECT action FROM audit_logs WHERE org_id=%s", (b["id"],)
        ).fetchall() == [{"action": "session.created"}]


def test_revoke_csrf_and_expiry(owner: tuple[TestClient, dict[str, str]]) -> None:
    c, data = owner
    old = c.cookies[COOKIE]
    for header in [{"origin": "https://other.invalid"}, {"x-csrf-token": "wrong"}]:
        assert c.post("/api/auth/logout", headers=header).status_code == 403
    assert c.post("/api/auth/logout").status_code == 200
    assert (
        c.get("/api/auth/me", headers={"cookie": f"{COOKIE}={old}"}).status_code == 401
    )
    assert c.post("/api/auth/login", json=data).status_code == 200
    with connect() as db:
        db.execute(
            "UPDATE sessions SET expires_at=now() WHERE digest=%s",
            (digest(c.cookies[COOKIE]),),
        )
    assert c.get("/api/auth/me").status_code == 401


@pytest.mark.parametrize("expired", [True, False])
def test_invitation(owner: tuple[TestClient, dict[str, str]], expired: bool) -> None:
    c, data = owner
    address = f"{uuid4()}@example.org"
    token = c.post(
        "/api/auth/invite", json={"email": address, "role": "Analyst"}
    ).json()["token"]
    if expired:
        with connect() as db:
            db.execute(
                "UPDATE invitations SET expires_at=now() WHERE digest=%s",
                (digest(token),),
            )
    other = client()
    payload = {**data, "email": address, "token": token}
    assert other.post("/api/auth/accept", json=payload).status_code == (
        400 if expired else 200
    )
    assert other.post("/api/auth/accept", json=payload).status_code == 400
    if not expired:
        assert "investigate" in other.get("/api/auth/me").json()["permissions"]


def test_password_redacted(owner: tuple[TestClient, dict[str, str]]) -> None:
    c, data = owner
    for password in ["invalid", secrets.token_urlsafe(32)]:
        result = c.post("/api/auth/login", json={**data, "password": password})
        assert result.status_code in (401, 422)
        assert password not in result.text


def test_dashboard(owner: tuple[TestClient, dict[str, str]]) -> None:
    c, data = owner
    url = "/api/dashboard/summary"
    assert client().get(url).status_code == 401
    last = 0
    for window in ("1h", "24h", "7d"):
        out = c.get(url, params={"window": window}).json()
        assert out["synthetic"] and len(out["trend"]) == 30
        assert sum(out["trend"]) == out["events"] > last
        last = out["events"]
    layout = "/api/dashboard/layout"
    assert (
        c.post(
            layout, json={"organization": str(uuid4()), "widgets": ["SLA"]}
        ).status_code
        == 409
    )
    assert (
        c.post(
            layout,
            json={"organization": out["organization"], "widgets": ["SLA", "SLA"]},
        ).status_code
        == 422
    )
    assert (
        c.post(
            layout, json={"organization": out["organization"], "widgets": ["SLA"]}
        ).status_code
        == 200
    )
    assert c.get(url).json()["widgets"] == ["SLA"]
    invite = f"{uuid4()}@example.org"
    token = c.post("/api/auth/invite", json={"email": invite, "role": "Viewer"}).json()[
        "token"
    ]
    other = client()
    assert (
        other.post(
            "/api/auth/accept", json={**data, "email": invite, "token": token}
        ).status_code
        == 200
    )
    assert len(other.get(url).json()["widgets"]) == 7


def test_ingest_and_outbox(owner: tuple[TestClient, dict[str, str]]) -> None:
    from unittest.mock import patch
    from uuid import UUID

    from gateway.events import tenant
    from gateway.ingest import drain
    from gateway.register import register
    from gateway.sim import history, inventory

    c, _ = owner
    org = UUID(c.get("/api/auth/me").json()["active"])
    register(org, "small")
    stream = history("small", 42, inventory("small"))
    a, b = [next(stream)[0].model_dump(mode="json") for _ in range(2)]
    a["payload"]["token"] = "sensitive"
    body = {
        "organization": str(org),
        "records": [b, a, a, {}, dict(a, org_id=str(uuid4()))],
    }
    reply = c.post("/api/dashboard/ingest", json=body)
    assert reply.json() == {
        "accepted": [b["event_id"], a["event_id"]],
        "duplicate": [a["event_id"]],
        "rejected": [3, 4],
    }
    with patch("gateway.ingest.project", side_effect=OSError):
        assert drain(org) == 2
    assert drain(org) == 0
    with connect() as db, tenant(db, org):
        db.execute("UPDATE event_outbox SET next_attempt=now()")
        assert len(db.execute("SELECT * FROM rejections").fetchall()) == 2
    assert drain(org) == 2
    assert drain(org) == 0
    with c.websocket_connect(
        "wss://localhost/api/dashboard/stream",
        headers={"origin": ORIGIN, "cookie": f"{COOKIE}={c.cookies[COOKIE]}"},
    ) as ws:
        result = ws.receive_json()
        assert {item["event_id"] for item in result["events"]} == set(
            reply.json()["accepted"]
        )
        assert "sensitive" not in str(result)
    summary = c.get("/api/dashboard/summary").json()
    assert summary["stored"] and sum(summary["trend"]) == summary["events"] == 2
