from unittest.mock import AsyncMock, patch

import psycopg
import pytest
from fastapi.testclient import TestClient
from gateway.main import app

client = TestClient(app)


def test_liveness_without_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/ready").status_code == 503


@pytest.mark.parametrize("error", [TimeoutError(), psycopg.Error("sensitive")])
def test_redacted_failure(error: Exception) -> None:
    with patch("gateway.main.check_database", AsyncMock(side_effect=error)):
        result = client.get("/ready")
        assert result.status_code == 503
        assert result.json() == {"status": "unavailable"}
        assert result.headers["cache-control"] == "no-store"


def test_postgres() -> None:
    result = client.get("/ready")
    assert result.status_code == 200
    assert result.json() == {"status": "ready"}
