"""Bounded file adapters and a local-only notification outbox."""

import csv
import io
from datetime import UTC, datetime
from typing import Any, Literal, get_args
from uuid import UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .auth import audit, protect, session
from .db import connect
from .endpoints import Batch, load, reference
from .ingest import insert
from .search import scope

router = APIRouter(
    prefix="/api/dashboard/integrations", dependencies=[Depends(protect)]
)
Row = dict[str, Any]
Channel = Literal["Slack", "Teams", "SMTP"]


class Scoped(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization: UUID


class InventoryFile(Scoped):
    csv_text: str = Field(max_length=1048576)


class Advisory(BaseModel):
    product: Literal["nodejs"]
    release: str = Field(pattern=r"^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$")
    reference: str = Field(pattern=r"^[A-Z]{2,10}-[0-9]{4}-[0-9]{4,10}$")


class AdvisoryFile(Scoped):
    items: list[Advisory] = Field(min_length=1, max_length=500)


class LogRecord(BaseModel):
    timeUnixNano: str = Field(pattern="^[0-9]{18,19}$")
    severityNumber: int = Field(ge=0, le=24)
    spanId: str = Field(pattern="^[a-fA-F0-9]{16}$")
    traceId: str = Field(pattern="^[a-fA-F0-9]{32}$")


class ScopeLogs(BaseModel):
    logRecords: list[LogRecord] = Field(min_length=1, max_length=500)


class ResourceLogs(BaseModel):
    scopeLogs: list[ScopeLogs] = Field(min_length=1, max_length=20)


class Logs(Scoped):
    resourceLogs: list[ResourceLogs] = Field(min_length=1, max_length=20)


class Preference(Scoped):
    channel: Channel
    enabled: bool
    minimum: int = Field(ge=0, le=5)
    quiet_start: int = Field(ge=0, le=23)
    quiet_end: int = Field(ge=0, le=23)
    retries: int = Field(ge=0, le=4)
    secret_ref: str = Field(pattern="^env:SENTINEL_[A-Z_]{2,40}$")


@router.post("/csv")
def inventory(body: InventoryFile, request: Request) -> Row:
    try:
        reader = csv.DictReader(io.StringIO(body.csv_text), strict=True)
        rows: list[Row] = []
        for row in reader:
            if len(rows) >= 500:
                raise ValueError
            rows.append(
                {
                    **row,
                    "criticality": int(row["criticality"]),
                    "apps": [a for a in row.pop("apps", "").split("|") if a],
                }
            )
        batch = Batch.model_validate(
            {
                "organization": body.organization,
                "source": "CSV inventory",
                "inventory": rows,
            }
        )
    except (
        csv.Error,
        KeyError,
        ValueError,
        TypeError,
        AttributeError,
        ValidationError,
    ) as e:
        raise HTTPException(422, "Check CSV header and values") from e
    return load(request, batch)


@router.post("/import")
def ingest(body: AdvisoryFile | Logs, request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "manage")
        org = s["org_id"]
        if org != body.organization:
            raise HTTPException(409)
        audit(db, org, s["user_id"], "integration.import")
        scope(db, s)
        count = 0
        if isinstance(body, AdvisoryFile):
            for a in body.items:
                count += db.execute(
                    "INSERT INTO advisories VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                    (org, a.product, a.release, a.reference),
                ).rowcount
        else:
            source = reference(db, org, "source", "OpenTelemetry")
            logs = [
                log
                for resource in body.resourceLogs
                for group in resource.scopeLogs
                for log in group.logRecords
            ]
            if len(logs) > 500:
                raise HTTPException(422)
            for log in logs:
                stamp = int(log.timeUnixNano)
                at = datetime.fromtimestamp(stamp // 10**9, UTC).replace(
                    microsecond=stamp // 1000 % 10**6
                )
                if at > datetime.now(UTC):
                    raise HTTPException(422)
                eid = uuid5(
                    source,
                    f"{log.traceId.lower()}/{log.spanId.lower()}/{stamp}/{log.severityNumber}",
                )
                status, _ = insert(
                    db,
                    org,
                    {
                        "org_id": org,
                        "source_id": source,
                        "event_id": eid,
                        "occurred_at": at,
                        "received_at": datetime.now(UTC),
                        "severity": max(0, (log.severityNumber - 1) // 4),
                        "category": "request",
                        "provenance": "authorized",
                    },
                )
                count += int(status == "accepted")
        return {"accepted": count}


@router.get("")
def index(request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        scope(db, s)
        return {
            "organization": s["org_id"],
            "can_import": s["role"] == "Owner",
            "lab": s["lab"],
            "catalog": [
                "HTTP",
                "CSV",
                "CloudTrail",
                "OpenTelemetry",
                "Advisory",
                *get_args(Channel),
            ],
            "preferences": db.execute(
                "SELECT * FROM delivery_preferences ORDER BY channel"
            ).fetchall(),
            "history": db.execute(
                "SELECT * FROM delivery_history ORDER BY at DESC LIMIT 100"
            ).fetchall(),
            "advisories": db.execute("""SELECT a.*,count(e.event_id) matches FROM advisories a LEFT JOIN events e ON e.category='inventory'
          AND e.payload->>'product'=a.product AND e.payload->>'release'=a.release GROUP BY a.org_id,a.product,a.release,a.reference ORDER BY reference LIMIT 200""").fetchall(),
        }


@router.post("/preferences")
def save(body: Preference, request: Request) -> None:
    with connect() as db:
        s = session(db, request, "investigate")
        if body.organization != s["org_id"]:
            raise HTTPException(409)
        audit(db, s["org_id"], s["user_id"], "delivery.preference")
        scope(db, s)
        db.execute(
            """INSERT INTO delivery_preferences VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT(org_id,user_id,channel) DO UPDATE SET enabled=excluded.enabled,minimum=excluded.minimum,
        quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,retries=excluded.retries,secret_ref=excluded.secret_ref""",
            (
                s["org_id"],
                s["user_id"],
                body.channel,
                body.enabled,
                body.minimum,
                body.quiet_start,
                body.quiet_end,
                body.retries,
                body.secret_ref,
            ),
        )


def quiet(start: int, end: int, hour: int) -> bool:
    return (hour - start) % 24 < (end - start) % 24


def local_sink(channel: str, alert: UUID, severity: int) -> Row:
    text = f"Sentinel alert {alert} · S{severity}"
    if channel == "Slack":
        return {"text": text}
    if channel == "Teams":
        return {
            "type": "message",
            "attachments": [
                {
                    "contentType": "application/vnd.microsoft.card.adaptive",
                    "content": {
                        "type": "AdaptiveCard",
                        "version": "1.4",
                        "body": [{"type": "TextBlock", "text": text}],
                    },
                }
            ],
        }
    return {"to": "local@example.invalid", "subject": "Sentinel alert", "body": text}


@router.post("/dispatch")
def dispatch(body: Scoped, request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        if body.organization != s["org_id"] or s["lab"]:
            raise HTTPException(403)
        audit(db, s["org_id"], s["user_id"], "delivery.local")
        scope(db, s)
        db.execute("""INSERT INTO deliveries(org_id,user_id,channel,alert_id)
          SELECT p.org_id,p.user_id,p.channel,a.id FROM delivery_preferences p
          CROSS JOIN alerts a JOIN events e ON e.event_id=a.event_id
          WHERE p.enabled AND e.provenance='authorized' AND e.severity>=p.minimum
          AND NOT EXISTS(SELECT 1 FROM deliveries d WHERE d.channel=p.channel AND d.alert_id=a.id)
          ORDER BY a.created_at DESC LIMIT 300 ON CONFLICT DO NOTHING""")
        processed = []
        for r in db.execute("""SELECT d.alert_id,d.channel,d.attempts,p.quiet_start,p.quiet_end,p.retries,e.severity
           FROM deliveries d JOIN delivery_preferences p USING(org_id,user_id,channel)
           JOIN alerts a ON a.id=d.alert_id JOIN events e ON e.event_id=a.event_id
           WHERE p.enabled AND e.severity>=p.minimum AND d.state IN ('queued','retry') AND d.next_at<=now()
           ORDER BY d.next_at LIMIT 300 FOR UPDATE OF d SKIP LOCKED""").fetchall():
            if quiet(r["quiet_start"], r["quiet_end"], datetime.now(UTC).hour):
                continue
            attempt = r["attempts"] + 1
            try:
                payload = Jsonb(local_sink(r["channel"], r["alert_id"], r["severity"]))
                state = "delivered"
            except OSError:
                payload = None
                state = "retry" if attempt <= r["retries"] else "failed"
            db.execute(
                """UPDATE deliveries SET attempts=%s,state=%s,payload=%s,next_at=now()+interval '1 minute'*%s
            WHERE channel=%s AND alert_id=%s""",
                (
                    attempt,
                    state,
                    payload,
                    2 ** (attempt - 1),
                    r["channel"],
                    r["alert_id"],
                ),
            )
            db.execute(
                "INSERT INTO delivery_history(org_id,user_id,channel,alert_id,attempt,state) VALUES(%s,%s,%s,%s,%s,%s)",
                (
                    s["org_id"],
                    s["user_id"],
                    r["channel"],
                    r["alert_id"],
                    attempt,
                    state,
                ),
            )
            processed.append(state)
        return {"processed": processed}
