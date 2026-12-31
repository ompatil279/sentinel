"""Run only on disposable PostgreSQL. PYTHONPATH=services/api-gateway uv run python benchmarks/replay.py"""

import json
import os
import secrets
import threading
from time import perf_counter, sleep
from uuid import UUID, uuid4, uuid5

from fastapi.testclient import TestClient
from gateway.auth import COOKIE, ORIGIN, Credentials
from gateway.bootstrap import create
from gateway.db import connect, migrate
from gateway.events import tenant
from gateway.ingest import drain
from gateway.main import app
from gateway.register import register
from gateway.sim import history, inventory


def benchmark() -> None:
    if os.getenv("SENTINEL_DISPOSABLE") != "yes":
        raise SystemExit("Use an empty disposable database")
    migrate()
    with connect() as db:
        if db.execute("SELECT 1 FROM organizations LIMIT 1").fetchone():
            raise SystemExit("Require empty database")
    login = {"email": f"{uuid4()}@example.org", "password": secrets.token_urlsafe(18)}
    create("Load lab", Credentials.model_validate(login))
    c = TestClient(app, base_url="https://localhost")
    c.headers.update(
        {"origin": ORIGIN, "x-csrf-token": c.get("/api/auth/challenge").json()["csrf"]}
    )
    c.post("/api/auth/login", json=login).raise_for_status()
    org = UUID(c.get("/api/auth/me").json()["active"])
    register(org, "full")
    data = inventory("full")
    source = data["sources"][0]["id"]
    seed = perf_counter()
    for i in range(0, 1000000, 50000):
        with connect() as db, tenant(db, org):
            db.execute(
                """INSERT INTO events(org_id,event_id,source_id,occurred_at,received_at,severity,category,provenance,run_id)
            SELECT %s,gen_random_uuid(),%s,dt,dt,n%%6,'request','synthetic',%s
            FROM (SELECT n,'2025-10-01'::timestamptz+n*interval '7 seconds' dt FROM generate_series(%s::int,%s::int)n) t""",
                (org, source, org, i, i + 49999),
            )
        if i % 200000 == 0:
            print("Seed", i + 50000, flush=True)
    print("Seed seconds", perf_counter() - seed, flush=True)
    with connect() as db:
        db.execute("ANALYZE events")
        for q in [
            "SELECT event_id FROM events WHERE org_id=%s ORDER BY occurred_at DESC,event_id DESC LIMIT 50",
            "SELECT count(*) FROM events WHERE org_id=%s AND received_at>now()-interval '24 hours'",
        ]:
            for r in db.execute("EXPLAIN (ANALYZE,BUFFERS) " + q, (org,)):
                print(r["QUERY PLAN"])
    stream = history("full", 42, data)
    rate = int(os.getenv("SENTINEL_RATE", "0"))
    count = int(os.getenv("SENTINEL_LIVE", "15000"))
    if count % 250 or count < 250:
        raise ValueError("Use multiples of 250")
    records = [next(stream)[0].model_dump(mode="json") for _ in range(count + 1000)]
    for i, r in enumerate(records):
        r["event_id"] = str(uuid5(org, str(i)))
    stop = threading.Event()

    def worker() -> None:
        while not stop.is_set():
            if not drain(org):
                sleep(0.01)

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    sent: dict[str, float] = {}
    seen: dict[str, float] = {}
    duplicates = 0

    def watch() -> None:
        nonlocal duplicates
        with c.websocket_connect(
            "wss://localhost/api/dashboard/stream",
            headers={"origin": ORIGIN, "cookie": f"{COOKIE}={c.cookies[COOKIE]}"},
        ) as ws:
            while len(seen) < len(records):
                packet = ws.receive_json()
                at = perf_counter()
                for r in packet["events"]:
                    if r["event_id"] in seen:
                        duplicates += 1
                    seen[r["event_id"]] = at

    reader = threading.Thread(target=watch, daemon=True)
    reader.start()
    for i in range(0, len(records), 250):
        if i == 1000:
            limit = perf_counter() + 30
            while len(seen) < 1000 and perf_counter() < limit:
                sleep(0.01)
            assert len(seen) == 1000
            start = perf_counter()
        if rate > 0 and i >= 1000:
            sleep(max(0, start + (i - 1000) / rate - perf_counter()))
        batch = records[i : i + 250]
        at = perf_counter()
        for r in batch:
            sent[r["event_id"]] = at
        result = c.post(
            "/api/dashboard/ingest", json={"organization": str(org), "records": batch}
        )
        result.raise_for_status()
        assert len(result.json()["accepted"]) == 250, result.text[:100]
    posted = perf_counter()
    reader.join(90)
    stop.set()
    thread.join(10)
    assert not reader.is_alive() and seen.keys() == sent.keys()
    ordered = sorted(
        (seen[r["event_id"]] - sent[r["event_id"]]) * 1000 for r in records[1000:]
    )
    with connect() as db, tenant(db, org):
        print(db.execute("SELECT count(*) total FROM events").fetchone())
        print(
            db.execute(
                "SELECT count(*) pending FROM event_outbox WHERE delivered_at IS NULL"
            ).fetchone()
        )
    print(
        json.dumps(
            {
                "count": count,
                "ingest_s": posted - start,
                "visible_s": max(seen.values()) - start,
                "visible_eps": count / (max(seen.values()) - start),
                "lag_s": max(seen.values()) - posted,
                "duplicates": duplicates,
                "missing": len(sent) - len(seen),
                **{
                    f"p{k}_ms": ordered[(len(ordered) * k - 1) // 100]
                    for k in (50, 95, 99)
                },
            }
        )
    )


if __name__ == "__main__":
    benchmark()
