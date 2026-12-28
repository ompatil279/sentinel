from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from gateway.auth import COOKIE
from gateway.db import connect, migrate
from gateway.oidc import configure
from gateway.provision import provision


def test_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OIDC_ISSUER", raising=False)
    app = FastAPI()
    configure(app)
    assert TestClient(app).get("/api/auth/provider").json() == {"enabled": False}
    assert TestClient(app).get("/api/auth/oidc").status_code == 404


def test_assurance(monkeypatch: pytest.MonkeyPatch) -> None:
    issuer = "https://id.invalid"
    subject = str(uuid4())
    for k, v in {
        "ISSUER": issuer,
        "MFA_ACR": "multi",
        "STATE_SECRET": str(uuid4()),
        "CLIENT_ID": "fixture",
        "CLIENT_SECRET": "fixture",
    }.items():
        monkeypatch.setenv("OIDC_" + k, v)
    migrate()
    with connect() as db:
        org = db.execute(
            "INSERT INTO organizations(name) VALUES ('SSO') RETURNING id"
        ).fetchone()
        assert org
    provision(f"{subject}@example.org", subject, org["id"])
    app = FastAPI()
    provider = AsyncMock()
    with patch("gateway.oidc.OAuth.register", return_value=provider):
        configure(app)
    c = TestClient(app, base_url="https://localhost", follow_redirects=False)
    assert c.get("/api/auth/provider").json() == {"enabled": True}
    for key, value in [
        ("acr", "single"),
        ("iss", "other"),
        ("sub", "unprovisioned"),
        ("acr", "multi"),
    ]:
        claims = {"iss": issuer, "sub": subject, "acr": "multi"}
        claims[key] = value
        provider.authorize_access_token.return_value = {
            "id_token": "fixture",
            "userinfo": claims,
        }
        result = c.get("/api/auth/oidc/callback")
        assert result.status_code == (303 if value == "multi" else 403)
        assert (COOKIE in result.cookies) == (value == "multi")
