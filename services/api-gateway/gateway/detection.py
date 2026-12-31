"""Bounded event-time correlation over one tenant and one data stream."""

import json
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator

from .auth import audit, protect, session
from .db import Connection, connect
from .search import scope
from .sim import PUNE

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])


class Rule(BaseModel):
    model_config = ConfigDict(frozen=True)
    name: str
    category: str
    group: str
    seconds: int
    count: int = 1
    cooldown: int = 900
    kind: Literal["count", "gap", "change", "advisory", "late"] = "count"
    version: int = 1
    advisory: dict[str, str] | None = None

    @property
    def key(self) -> UUID:
        return uuid5(
            NAMESPACE_URL, "https://github.com/ompatil279/sentinel/rules/" + self.name
        )


RULES = (
    Rule(
        name="pune-after-hours",
        category="sign_in",
        group="identity_id",
        seconds=0,
        kind="late",
    ),
    Rule(
        name="sign-in-burst",
        category="sign_in",
        group="identity_id",
        seconds=300,
        count=5,
    ),
    Rule(
        name="unexpected-admin",
        category="admin_change",
        group="identity_id",
        seconds=0,
        kind="change",
    ),
    Rule(
        name="missing-heartbeat",
        category="heartbeat",
        group="asset_id",
        seconds=600,
        kind="gap",
    ),
    Rule(name="feed-gap", category="*", group="source_id", seconds=900, kind="gap"),
    *(
        Rule(
            name=f"node-review-{advisory['review_release']}",
            category="inventory",
            group="asset_id",
            seconds=0,
            kind="advisory",
            advisory=advisory,
        )
        for advisory in json.loads(
            Path(__file__).with_name("advisories.json").read_text(encoding="utf-8")
        )
    ),
)


class Window(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: AwareDatetime
    end: AwareDatetime
    provenance: Literal["synthetic", "authorized"]
    run_id: UUID | None = None

    @model_validator(mode="after")
    def valid(self) -> "Window":
        if (self.provenance == "synthetic") != (self.run_id is not None):
            raise ValueError("Select one stream")
        if not timedelta(0) < self.end - self.start <= timedelta(
            days=1
        ) or self.end > datetime.now(UTC):
            raise ValueError("Use a historical window up to one day")
        return self


class Finding(BaseModel):
    rule: Rule
    group: UUID
    observed_at: datetime
    evidence: list[UUID]


Row = dict[str, Any]


def evaluate(rows: list[Row], w: Window) -> list[Finding]:
    """Input is ordered by occurrence and event UUID. Include the warm-up period."""
    results: list[Finding] = []
    for rule in RULES:
        results.extend(evaluate_rule(rows, w, rule))
    return sorted(results, key=lambda f: f.observed_at)


def evaluate_rule(rows: list[Row], w: Window, rule: Rule) -> list[Finding]:
    results: list[Finding] = []
    groups: dict[UUID, deque[Row]] = defaultdict(deque)
    until: dict[UUID, datetime] = {}
    span = timedelta(seconds=rule.seconds)

    def emit(key: UUID, at: datetime, events: deque[Row]) -> None:
        if at >= w.end or (key in until and at < until[key]):
            return
        until[key] = at + timedelta(seconds=rule.cooldown)
        if at >= w.start:
            results.append(
                Finding(
                    rule=rule,
                    group=key,
                    observed_at=at,
                    evidence=[e["event_id"] for e in events],
                )
            )

    for row in rows:
        key = row[rule.group]
        if key is None or rule.category not in ("*", row["category"]):
            continue
        at = row["occurred_at"]
        if at > w.end:
            break
        payload = row["payload"]
        if rule.kind == "late" and (
            payload.get("office") != "Pune" or 6 <= at.astimezone(PUNE).hour < 22
        ):
            continue
        if rule.kind == "change" and payload.get("approved") is not False:
            continue
        if rule.kind == "advisory":
            a = rule.advisory
            if (
                not a
                or payload.get("product") != a["product"]
                or payload.get("release") != a["review_release"]
            ):
                continue
        queue = groups[key]
        if rule.kind == "gap":
            if queue:
                deadline = queue[-1]["occurred_at"] + span
                if at > deadline:
                    emit(key, deadline, queue)
            queue.clear()
            queue.append(row)
            continue
        while queue and (
            at - queue[0]["occurred_at"] > span or len(queue) >= rule.count
        ):
            queue.popleft()
        queue.append(row)
        if len(queue) == rule.count:
            emit(key, at, queue)
    if rule.kind == "gap":
        for key, queue in groups.items():
            emit(key, queue[-1]["occurred_at"] + span, queue)
    return results


def persist(db: Connection, org: UUID, findings: list[Finding]) -> list[UUID]:
    for rule in {r.key: r for r in (*RULES, *(f.rule for f in findings))}.values():
        definition = rule.model_dump()
        db.execute(
            "INSERT INTO rules(org_id,id,version,definition) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            (org, rule.key, rule.version, Jsonb(definition)),
        )
        stored = db.execute(
            "SELECT definition FROM rules WHERE id=%s AND version=%s",
            (rule.key, rule.version),
        ).fetchone()
        if not stored or stored["definition"] != definition:
            raise HTTPException(409, "Rule version conflict")
    ids = []
    for f in findings:
        r = f.rule
        row = db.execute(
            """INSERT INTO alerts(org_id,rule_id,version,event_id,group_id,observed_at)
   SELECT %s,%s,%s,%s,%s,%s WHERE NOT EXISTS (
    SELECT 1 FROM alerts a JOIN events e ON e.org_id=a.org_id AND e.event_id=a.event_id
    JOIN events anchor ON anchor.org_id=e.org_id AND anchor.event_id=%s
    WHERE a.rule_id=%s AND a.version=%s AND a.group_id=%s
    AND e.provenance=anchor.provenance AND e.run_id IS NOT DISTINCT FROM anchor.run_id
    AND a.observed_at>%s AND a.observed_at<%s)
   ON CONFLICT DO NOTHING RETURNING id""",
            (
                org,
                r.key,
                r.version,
                f.evidence[-1],
                f.group,
                f.observed_at,
                f.evidence[-1],
                r.key,
                r.version,
                f.group,
                f.observed_at - timedelta(seconds=r.cooldown),
                f.observed_at + timedelta(seconds=r.cooldown),
            ),
        ).fetchone()
        if row:
            ids.append(row["id"])
            db.execute(
                "INSERT INTO alert_events SELECT %s,%s,unnest(%s::uuid[])",
                (org, row["id"], f.evidence),
            )
    return ids


@router.post("/detection/{action}")
def detect(action: Literal["preview", "run"], body: Window, request: Request) -> Row:
    with connect() as db:
        user = session(db, request, "investigate")
        org = user["org_id"]
        if action == "run":
            db.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(org),)
            )
            audit(db, org, user["user_id"], "detection.run")
        scope(db, user)
        rows = db.execute(
            """SELECT event_id,source_id,asset_id,identity_id,occurred_at,category,payload FROM events
   WHERE provenance=%s AND run_id IS NOT DISTINCT FROM %s::uuid AND occurred_at>=%s AND occurred_at<%s
   ORDER BY occurred_at,event_id LIMIT 50001""",
            (
                body.provenance,
                body.run_id,
                body.start - timedelta(minutes=30),
                body.end,
            ),
        ).fetchall()
        if len(rows) > 50000:
            raise HTTPException(413, "Narrow the time window")
        findings = evaluate(rows, body)
        if len(findings) > 1000:
            raise HTTPException(413, "Narrow the time window")
        return {
            "findings": findings,
            "created": persist(db, org, findings) if action == "run" else [],
        }
