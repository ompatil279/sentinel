import csv
import hashlib
import json
from datetime import timedelta
from pathlib import Path

import pytest
from gateway.events import Event
from gateway.sim import PUNE, START, generate, inventory


def test_inventory() -> None:
    data = inventory("full")
    assert len(data["identities"]) == 1000
    assert len({p["office"] for p in data["identities"]}) == 8
    assert len({p["department"] for p in data["identities"]}) == 12
    for prefix, count in [("LAPTOP", 1250), ("SERVER", 50), ("APP", 25)]:
        assert sum(row["name"].startswith(prefix) for row in data["assets"]) == count
    assert data["assets"][103]["owner_id"] == data["identities"][23]["id"]


def test_small_replay(tmp_path: Path) -> None:
    first = generate("small", 42, tmp_path / "a", 37)
    assert first == generate("small", 42, tmp_path / "b", 1000)
    assert first != generate("small", 43, tmp_path / "c")
    with pytest.raises(FileExistsError):
        generate("small", 42, tmp_path / "a")
    path = tmp_path / "a"
    data = json.loads((path / "inventory.json").read_text())
    assets = {a["id"]: a for a in data["assets"]}
    sources = {s["id"] for s in data["sources"]}
    raw = (path / "events.jsonl").read_bytes()
    assert first == hashlib.sha256(raw).hexdigest()
    labels = list(csv.DictReader((path / "labels.csv").read_text().splitlines()))
    seen = set()
    scenario = []
    last = START
    for line, label in zip(raw.splitlines(), labels, strict=True):
        row = Event.model_validate_json(line)
        assert row.event_id not in seen
        seen.add(row.event_id)
        assert str(row.event_id) == label["event_id"]
        assert not {"expected", "label", "scenario", "seed"}.intersection(row.payload)
        assert str(row.source_id) in sources
        assert assets[str(row.asset_id)]["owner_id"] == str(row.identity_id)
        for k in ["app_id", "server_id"]:
            if k in row.payload:
                assert row.payload[k] in assets
        local = row.occurred_at.astimezone(PUNE)
        assert last <= local < START + timedelta(days=7)
        last = local
        assert row.received_at >= row.occurred_at
        if assets[str(row.asset_id)]["name"] == "LAPTOP-104" and local.day == 7:
            assert row.payload["office"] == "Pune"
            scenario.append((local.strftime("%H:%M"), row.category, label["expected"]))
    assert len(seen) == 1200
    assert ("09:04", "sign_in", "normal") in scenario
    assert scenario[-2:] == [
        ("18:12", "sign_out", "normal"),
        ("23:47", "sign_in", "after_hours"),
    ]
