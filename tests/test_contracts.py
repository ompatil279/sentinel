"""Route and format contracts use independent organizations and server-issued sessions."""

import io
import secrets
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from gateway.auth import COOKIE, ORIGIN, digest
from gateway.db import connect, migrate
from gateway.detection import Window, evaluate
from gateway.integrations import quiet
from gateway.main import app
from gateway.sim import PUNE
from pypdf import PdfReader

ROLES = ["Owner", "Admin", "Analyst", "Auditor", "Viewer"]
INVESTIGATORS = ROLES[:3]
AUDIT = ["Owner", "Admin", "Auditor"]
ROOT = "/api/dashboard/"


@pytest.fixture(scope="module", autouse=True)
def schema() -> None:
    migrate()


@pytest.fixture
def actor(role: str) -> tuple[TestClient, str]:
    org, user = uuid4(), uuid4()
    token = secrets.token_urlsafe(32)
    with connect() as db:
        db.execute("INSERT INTO organizations VALUES(%s,'Fixture')", (org,))
        db.execute(
            "INSERT INTO users(id,email,password_hash) VALUES(%s,%s,'disabled')",
            (user, str(user) + "@example.invalid"),
        )
        db.execute(
            "INSERT INTO memberships(org_id,user_id,role) VALUES(%s,%s,%s)",
            (org, user, role),
        )
        db.execute(
            "INSERT INTO sessions(digest,org_id,user_id,expires_at) VALUES(%s,%s,%s,now()+interval '1 hour')",
            (digest(token), org, user),
        )
    c = TestClient(app, base_url="https://localhost")
    c.cookies.set(COOKIE, token)
    c.headers.update(
        {"origin": ORIGIN, "x-csrf-token": c.get("/api/auth/challenge").json()["csrf"]}
    )
    return c, str(org)


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize(
    "template",
    [
        "executive",
        "incident",
        "evidence",
        "identity",
        "endpoint",
        "cloud",
        "ingestion",
        "compliance",
        "model",
        "sla",
    ],
)
def test_report_entitlement(
    actor: tuple[TestClient, str], role: str, template: str
) -> None:
    c, org = actor
    url = ROOT + "reports"
    allowed = role in (AUDIT if template == "compliance" else INVESTIGATORS)
    result = c.post(
        url,
        json={"organization": org, "template": template, "request_id": str(uuid4())},
    )
    assert result.status_code == (200 if allowed else 403)
    if allowed:
        path = url + "/" + result.json()["id"]
        pdf = PdfReader(io.BytesIO(c.get(path + "/pdf").content))
        assert template.upper() in pdf.pages[0].extract_text()
        assert template.upper() in c.get(path + "/csv").text.splitlines()[0]


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize(
    ("route", "roles", "status"),
    [
        ("layout", ROLES, 200),
        ("search", ROLES, 200),
        ("views", INVESTIGATORS, 200),
        ("export", INVESTIGATORS, 200),
        ("ingest", ["Owner"], 200),
        ("governance", ["Owner"], 200),
        ("integrations/preferences", INVESTIGATORS, 200),
        ("integrations/dispatch", INVESTIGATORS, 200),
        ("integrations/import", ["Owner"], 200),
        ("endpoints", ["Owner"], 200),
        ("detection/run", INVESTIGATORS, 200),
        ("sage", INVESTIGATORS, 200),
        ("cloud", ["Owner"], 422),
        ("workflows", INVESTIGATORS, 404),
    ],
)
def test_write_contract(
    actor: tuple[TestClient, str], role: str, route: str, roles: list[str], status: int
) -> None:
    c, org = actor
    meta = {"organization": org}
    body = {
        "layout": {**meta, "widgets": ["Risk"]},
        "search": {"filters": {}},
        "views": {"name": "Team", "shared": True, "filters": {}},
        "export": {},
        "ingest": {**meta, "records": [{}]},
        "governance": {**meta, "event_days": 7, "evidence_days": 90},
        "integrations/preferences": {
            **meta,
            "channel": "Teams",
            "enabled": False,
            "quiet_start": 10,
            "quiet_end": 14,
            "minimum": 4,
            "secret_ref": "env:SENTINEL_LOCAL",
            "retries": 1,
        },
        "integrations/dispatch": meta,
        "integrations/import": {
            **meta,
            "items": [
                {
                    "product": "nodejs",
                    "release": "20.11.0",
                    "reference": "DEMO-2026-1234",
                }
            ],
        },
        "endpoints": {
            **meta,
            "source": "Fixture",
            "inventory": [
                {
                    "device": "Laptop",
                    "platform": "Unix",
                    "observed_at": "2026-01-01T00:00:00Z",
                    "criticality": 2,
                }
            ],
        },
        "detection/run": {
            "start": "2026-01-01T00:00:00Z",
            "end": "2026-01-01T01:00:00Z",
            "provenance": "authorized",
        },
        "sage": {"question": "Weekly trends?"},
        "cloud": {
            **meta,
            "account": "000000000001",
            "alias": "lab",
            "regions": ["eu-west-1"],
            "Records": [{}],
        },
        "workflows": {**meta, "action": "approve", "id": str(uuid4()), "revision": 1},
    }[route]
    assert (
        c.post(ROOT + route, json=body, headers={"x-csrf-token": "wrong"}).status_code
        == 403
    )
    response = c.post(ROOT + route, json=body)
    assert response.status_code == (status if role in roles else 403)
    assert "no-store" in response.headers["cache-control"]


@pytest.mark.parametrize(
    ("scenario", "count", "hits"),
    [
        ("normal", 2, []),
        ("account", 5, ["sign-in-burst"]),
        ("admin", 1, ["unexpected-admin"]),
        ("cloud", 4, ["lab-cloud-burst"]),
        ("device", 1, ["missing-heartbeat"]),
        ("files", 3, ["lab-file-burst"]),
        ("feed", 1, ["feed-gap"]),
        ("errors", 5, ["lab-errors"]),
        ("transfer", 1, ["lab-volume"]),
        ("multiple", 6, ["sign-in-burst", "unexpected-admin"]),
        ("new", 2, ["lab-new-device"]),
        ("late", 2, []),
        ("duplicate", 1, []),
        ("recovery", 2, ["missing-heartbeat"]),
        ("pune", 1, ["pune-after-hours"]),
    ],
)
def test_scenario(scenario: str, count: int, hits: list[str]) -> None:
    c = TestClient(app, base_url="https://localhost")
    c.headers.update(
        {"origin": ORIGIN, "x-csrf-token": c.get("/api/auth/challenge").json()["csrf"]}
    )
    url = ROOT + "lab"
    c.post(url, json={"action": "open"}).raise_for_status()
    c.post(url, json={"action": "start", "scenario": scenario}).raise_for_status()
    for _ in range(7):
        data = c.post(url, json={"action": "tick"}).json()
        if data["paused"]:
            break
    assert data["paused"] and len(data["events"]) == count
    assert sorted(r["name"] for r in data["alerts"]) == hits
    if scenario == "late":
        assert data["events"][0]["occurred_at"] > data["events"][1]["occurred_at"]
    if scenario == "duplicate":
        assert data["position"] == 2


@pytest.mark.parametrize(
    ("hour", "minute", "hit"),
    [
        (5, 59, True),
        (6, 0, False),
        (21, 59, False),
        (22, 0, True),
        (0, 0, True),
        (23, 59, True),
    ],
)
def test_shift_boundary(hour: int, minute: int, hit: bool) -> None:
    at = datetime(2026, 1, 7, hour, minute, tzinfo=PUNE)
    w = Window(start=at, end=at + timedelta(seconds=1), provenance="authorized")
    event = {
        "event_id": uuid4(),
        "identity_id": uuid4(),
        "asset_id": None,
        "source_id": uuid4(),
        "category": "sign_in",
        "occurred_at": at,
        "payload": {"office": "Pune"},
    }
    assert bool(evaluate([event], w)) == hit
    assert quiet(22, 6, hour) == hit


@pytest.mark.parametrize("role", ROLES)
def test_operations_access(actor: tuple[TestClient, str], role: str) -> None:
    c, org = actor
    response = c.get(ROOT + "operations")
    if role in ("Admin", "Owner"):
        assert response.status_code == 200
        assert response.json()["pending"] == 0
        assert len(response.json()["history"]) == 12
        with connect() as db:
            assert db.execute(
                "SELECT 1 FROM audit_logs WHERE org_id=%s AND action='operations.inspect'",
                (org,),
            ).fetchone()
    else:
        assert response.status_code == 403


def test_operator_only(monkeypatch: pytest.MonkeyPatch) -> None:
    c = TestClient(app)
    monkeypatch.delenv("METRICS_TOKEN", raising=False)
    assert c.get("/metrics").status_code == 403
    key = secrets.token_hex(24)
    monkeypatch.setenv("METRICS_TOKEN", key)
    assert c.get("/traces").status_code == 403
    trace = c.get("/missing/private-marker?secret=private-marker").headers["X-Trace-ID"]
    headers = {"Authorization": "Bearer " + key}
    result = c.get("/traces", headers=headers)
    assert len(result.json()) <= 128
    assert any(item["trace"] == trace and item["code"] == 404 for item in result.json())
    metrics = c.get("/metrics", headers=headers)
    assert (
        'sentinel_request_seconds_count{code="404",route="unmatched"}' in metrics.text
    )
    assert (
        "private-marker" not in result.text + metrics.text
        and key not in result.text + metrics.text
    )
