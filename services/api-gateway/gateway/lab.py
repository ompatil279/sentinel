"""Finite synthetic replays. Each tick is serialized by the visitor session."""

from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import uuid4, uuid5

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from .auth import COOKIE, audit, digest, issue, protect, session
from .db import Connection, connect
from .detection import Rule, Window, evaluate, evaluate_rule, persist
from .endpoints import reference
from .ingest import insert
from .search import scope
from .sim import PUNE

router = APIRouter(prefix="/api/dashboard/lab", dependencies=[Depends(protect)])
Row = dict[str, Any]
# Offsets in seconds from 10:00 IST, except the Pune incident.
SCENARIOS: dict[str, tuple[str, list[tuple[str, int]], int, list[str]]] = {
    "normal": ("Normal working day", [("sign_in", 0), ("app_access", 60)], 90, []),
    "account": (
        "Unusual account activity",
        [("sign_in", i * 10) for i in range(5)],
        60,
        ["sign-in-burst"],
    ),
    "admin": (
        "Unexpected administrative change",
        [("admin_change", 0)],
        60,
        ["unexpected-admin"],
    ),
    "cloud": (
        "Abnormal cloud usage",
        [("cloud_usage", i) for i in range(4)],
        60,
        ["lab-cloud-burst"],
    ),
    "device": ("Device unavailable", [("heartbeat", 0)], 660, ["missing-heartbeat"]),
    "files": (
        "Unexpected file activity",
        [("file_activity", i) for i in range(3)],
        60,
        ["lab-file-burst"],
    ),
    "feed": ("Ingestion failure", [("request", 0)], 960, ["feed-gap"]),
    "errors": (
        "Excessive application errors",
        [("app_error", i) for i in range(5)],
        60,
        ["lab-errors"],
    ),
    "transfer": ("Unusual transfer volume", [("transfer", 0)], 60, ["lab-volume"]),
    "multiple": (
        "Simultaneous alerts",
        [("sign_in", i) for i in range(5)] + [("admin_change", 4)],
        60,
        ["sign-in-burst", "unexpected-admin"],
    ),
    "new": ("New device", [("sign_in", 0), ("new_device", 10)], 60, ["lab-new-device"]),
    "late": ("Delayed delivery", [("request", 100), ("request", 0)], 120, []),
    "duplicate": ("Duplicate delivery", [("request", 0), ("request", 0)], 60, []),
    "recovery": (
        "Heartbeat recovery",
        [("heartbeat", 0), ("heartbeat", 660)],
        690,
        ["missing-heartbeat"],
    ),
    "pune": ("Pune after-hours access", [("sign_in", 0)], 60, ["pune-after-hours"]),
}
RULES = [
    Rule(
        name="lab-" + name,
        category=category,
        group="identity_id",
        seconds=60,
        count=count,
    )
    for name, category, count in (
        ("cloud-burst", "cloud_usage", 4),
        ("file-burst", "file_activity", 3),
        ("errors", "app_error", 5),
        ("volume", "transfer", 1),
        ("new-device", "new_device", 1),
    )
]


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["open", "start", "tick", "pause", "resume", "speed", "reset"]
    scenario: str = "pune"
    speed: Literal[1, 2, 4] = 1


def create(db: Connection, request: Request, response: Response) -> Row:
    db.execute("SELECT pg_advisory_xact_lock(3982371)")
    for expired in db.execute("""SELECT org_id,user_id FROM labs WHERE expires_at<=now()
        ORDER BY expires_at LIMIT 5 FOR UPDATE SKIP LOCKED""").fetchall():
        old = expired["org_id"]
        clear(db, old)
        for table in ("sessions", "labs", "memberships", "audit_logs"):
            db.execute(f"DELETE FROM {table} WHERE org_id=%s", (old,))
        db.execute("DELETE FROM organizations WHERE id=%s", (old,))
        db.execute(
            "DELETE FROM users WHERE id=%s AND issuer='urn:sentinel:lab'",
            (expired["user_id"],),
        )
    if db.execute(
        "SELECT 1 FROM sessions WHERE digest=%s AND revoked_at IS NULL AND expires_at>now()",
        (digest(request.cookies.get(COOKIE, "")),),
    ).fetchone():
        raise HTTPException(409, "Session already active")
    if db.execute("SELECT 1 FROM labs WHERE expires_at>now() OFFSET 99").fetchone():
        raise HTTPException(429, "Lab capacity reached")
    org, user = uuid4(), uuid4()
    db.execute(
        "INSERT INTO organizations VALUES(%s,'NovaTech Industries · Lab')", (org,)
    )
    db.execute(
        "INSERT INTO users(id,email,issuer,subject) VALUES(%s,%s,'urn:sentinel:lab',%s)",
        (user, f"{user}@example.invalid", str(user)),
    )
    db.execute(
        "INSERT INTO memberships(org_id,user_id,role) VALUES(%s,%s,'Analyst')",
        (org, user),
    )
    db.execute("INSERT INTO labs(org_id,user_id) VALUES(%s,%s)", (org, user))
    issue(db, response, user, org)
    db.execute(
        "UPDATE sessions SET expires_at=now()+interval '30 minutes' WHERE org_id=%s",
        (org,),
    )
    return {"org_id": org, "user_id": user}


def visitor(db: Connection, request: Request) -> Row:
    s = session(db, request, "investigate")
    if not s["lab"]:
        raise HTTPException(403, "Use a separate browser profile for the demo")
    return s


def state(db: Connection, s: Row) -> Row:
    row = db.execute(
        "SELECT * FROM labs WHERE org_id=%s AND user_id=%s AND expires_at>now() FOR UPDATE",
        (s["org_id"], s["user_id"]),
    ).fetchone()
    if not row:
        raise HTTPException(401, "Lab expired")
    return row


def render(db: Connection, s: Row, lab: Row, tick: bool = False) -> Row:
    org = s["org_id"]
    run = lab["run_id"]
    name = lab["scenario"]
    scope(db, s)
    if tick:
        _, steps, end, _ = SCENARIOS[name]
        pos = lab["position"] - 1
        category, offset = steps[pos]
        base = (
            datetime(2026, 1, 7, 23, 47, tzinfo=PUNE)
            if name == "pune"
            else datetime(2026, 1, 7, 10, tzinfo=PUNE)
        )
        eid = uuid5(run, f"{category}:{offset}")
        insert(
            db,
            org,
            {
                "org_id": org,
                "event_id": eid,
                "occurred_at": base + timedelta(seconds=offset),
                "received_at": base
                + timedelta(seconds=120 if name == "late" else offset),
                "identity_id": reference(db, org, "owner", "Employee-024"),
                "asset_id": reference(
                    db,
                    org,
                    "asset",
                    "LAPTOP-105" if category == "new_device" else "LAPTOP-104",
                ),
                "source_id": reference(db, org, "source", "NovaTech Lab"),
                "category": category,
                "severity": 1 if not SCENARIOS[name][3] else 4,
                "provenance": "synthetic",
                "run_id": run,
                "payload": {
                    "office": "Pune",
                    **({"approved": False} if category == "admin_change" else {}),
                    **({"bytes": 2_000_000_000} if category == "transfer" else {}),
                },
            },
        )
        if pos + 1 == len(steps):
            rows = db.execute(
                "SELECT * FROM events WHERE run_id=%s ORDER BY occurred_at,event_id",
                (run,),
            ).fetchall()
            w = Window(
                start=base,
                end=base + timedelta(seconds=end),
                provenance="synthetic",
                run_id=run,
            )
            findings = evaluate(rows, w)
            for rule in RULES:
                selected = [
                    r
                    for r in rows
                    if r["category"] != "transfer"
                    or r["payload"].get("bytes", 0) >= 1_000_000_000
                ]
                findings.extend(evaluate_rule(selected, w, rule))
            persist(db, org, findings)
    events = db.execute(
        "SELECT event_id,category,occurred_at,payload FROM events WHERE run_id=%s ORDER BY received_at,event_id",
        (run,),
    ).fetchall()
    alerts = db.execute(
        """SELECT a.id,a.case_id,r.definition->>'name' AS name FROM alerts a JOIN events e USING(org_id,event_id)
    JOIN rules r ON (r.org_id,r.id,r.version)=(a.org_id,a.rule_id,a.version) WHERE e.run_id=%s ORDER BY name""",
        (run,),
    ).fetchall()
    return {
        **lab,
        "events": events,
        "alerts": alerts,
        "catalog": [
            {"id": k, "title": v[0], "count": len(v[1]), "expected": v[3]}
            for k, v in SCENARIOS.items()
        ],
    }


@router.get("")
def get(request: Request) -> Row:
    with connect() as db:
        s = visitor(db, request)
        return render(db, s, state(db, s))


@router.post("")
def control(body: Command, request: Request, response: Response) -> Row:
    with connect() as db:
        action = body.action
        s = create(db, request, response) if action == "open" else visitor(db, request)
        org = s["org_id"]
        lab = state(db, s)
        if action == "reset":
            audit(db, org, s["user_id"], "lab.reset")
            clear(db, org)
            db.execute(
                "UPDATE labs SET run_id=NULL,scenario=NULL,position=0,paused=true WHERE org_id=%s",
                (org,),
            )
        if action == "start":
            if body.scenario not in SCENARIOS:
                raise HTTPException(422, "Unknown scenario")
            if lab["runs"] >= 30:
                raise HTTPException(429, "Replay quota reached")
            audit(db, org, s["user_id"], "lab.start")
            db.execute(
                "UPDATE labs SET runs=runs+1,scenario=%s,run_id=%s,position=0,paused=false,speed=%s WHERE org_id=%s",
                (body.scenario, uuid4(), body.speed, org),
            )
        remaining = bool(
            lab["scenario"] and lab["position"] < len(SCENARIOS[lab["scenario"]][1])
        )
        if action in ("pause", "resume") and remaining:
            db.execute(
                "UPDATE labs SET paused=%s WHERE org_id=%s", (action == "pause", org)
            )
        if action == "speed":
            db.execute("UPDATE labs SET speed=%s WHERE org_id=%s", (body.speed, org))
        tick = action == "tick" and remaining and not lab["paused"]
        if tick:
            db.execute(
                "UPDATE labs SET position=position+1,paused=%s WHERE org_id=%s",
                (lab["position"] + 1 == len(SCENARIOS[lab["scenario"]][1]), org),
            )
        return render(db, s, state(db, s), tick)


def clear(db: Connection, org: Any) -> None:
    if not db.execute(
        "SELECT 1 FROM labs WHERE org_id=%s FOR UPDATE", (org,)
    ).fetchone():
        raise HTTPException(403)
    db.execute("SELECT set_config('sentinel.cleanup',%s,true)", (str(org),))
    for table in (
        "report_jobs",
        "sage_history",
        "case_history",
        "alert_events",
        "alerts",
        "cases",
        "feed",
        "event_outbox",
        "events",
        "assets",
        "identities",
        "sources",
        "rules",
    ):
        db.execute(f"DELETE FROM {table} WHERE org_id=%s", (org,))
