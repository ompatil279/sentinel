import asyncio
import time
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from psycopg import errors
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from .auth import ORIGIN, audit, protect, session
from .db import Connection, connect
from .events import Event, tenant
from .sim import OFFICES, ORG

router = APIRouter(prefix="/api/dashboard")


class Batch(BaseModel):
    organization: UUID
    records: list[Any] = Field(min_length=1, max_length=500)


def clean(payload: dict[str, Any]) -> dict[str, Any]:
    safe: dict[str, Any] = {}
    if type(payload.get("approved")) is bool:
        safe["approved"] = payload["approved"]
    if payload.get("product") == "nodejs" and isinstance(payload.get("release"), str):
        import re

        if re.fullmatch(r"[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}", payload["release"]):
            safe.update(product="nodejs", release=payload["release"])
    if payload.get("office") in OFFICES:
        safe["office"] = payload["office"]
    if payload.get("destination") in OFFICES:
        safe["destination"] = payload["destination"]
    if payload.get("location_status") in ("verified", "approximate"):
        safe["location_status"] = payload["location_status"]
    if type(payload.get("bytes")) is int and 0 <= payload["bytes"] < 2**63:
        safe["bytes"] = payload["bytes"]
    for field in ["app_id", "server_id"]:
        if field in payload:
            safe[field] = str(UUID(str(payload[field])))
    return safe


def validated(org: UUID, raw: Any) -> Event:
    event = Event.model_validate(raw)
    if event.org_id != org and not (
        event.org_id == ORG and event.provenance == "synthetic"
    ):
        raise ValueError
    if event.category not in {
        "sign_in",
        "admin_change",
        "inventory",
        "sign_out",
        "heartbeat",
        "app_access",
        "transfer",
        "request",
    } and not (
        event.provenance == "synthetic"
        and event.category
        in {"cloud_usage", "file_activity", "app_error", "new_device"}
    ):
        raise ValueError
    if event.occurred_at > datetime.now(UTC):
        raise ValueError
    return event


def insert(db: Connection, org: UUID, raw: Any) -> tuple[str, UUID]:
    event = validated(org, raw)
    row = db.execute(
        """INSERT INTO events(org_id,event_id,source_id,occurred_at,identity_id,asset_id,severity,category,provenance,run_id,payload)
 VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING event_id""",
        (
            org,
            event.event_id,
            event.source_id,
            event.occurred_at,
            event.identity_id,
            event.asset_id,
            event.severity,
            event.category,
            event.provenance,
            event.run_id,
            Jsonb(clean(event.payload)),
        ),
    ).fetchone()
    if not row:
        return "duplicate", event.event_id
    db.execute(
        "UPDATE sources SET last_seen=now() WHERE org_id=%s AND id=%s",
        (org, event.source_id),
    )
    db.execute(
        "INSERT INTO event_outbox(org_id,event_id) VALUES (%s,%s)",
        (org, event.event_id),
    )
    return "accepted", event.event_id


@router.post("/ingest", dependencies=[Depends(protect)])
def ingest(body: Batch, request: Request) -> dict[str, list[Any]]:
    out: dict[str, list[Any]] = {"accepted": [], "duplicate": [], "rejected": []}
    with connect() as db:
        s = session(db, request, "manage")
        org = s["org_id"]
        if body.organization != org:
            raise HTTPException(409, "Organization changed")
        audit(db, org, s["user_id"], "events.batch")
        db.execute("SET LOCAL ROLE sentinel_telemetry")
        db.execute("SELECT set_config('sentinel.org_id',%s,true)", (str(org),))
        # A single data-modifying CTE handles valid batches. Invalid references
        # roll back the savepoint and use the per-record rejection path below.
        try:
            batch = []
            for raw in body.records:
                event = validated(org, raw)
                batch.append(
                    {
                        **event.model_dump(mode="json", exclude={"payload"}),
                        "payload": clean(event.payload),
                    }
                )
            with db.transaction():
                rows = db.execute(
                    """WITH accepted AS (
                INSERT INTO events(org_id,event_id,source_id,occurred_at,identity_id,asset_id,severity,category,provenance,run_id,payload)
                SELECT %s,event_id,source_id,occurred_at,identity_id,asset_id,severity,category,provenance,run_id,payload
                FROM jsonb_populate_recordset(NULL::events,%s) WITH ORDINALITY AS incoming
                ORDER BY ordinality ON CONFLICT DO NOTHING RETURNING org_id,event_id,source_id),
                touched AS (UPDATE sources SET last_seen=now() WHERE org_id=%s AND id IN (SELECT source_id FROM accepted))
                INSERT INTO event_outbox(org_id,event_id) SELECT org_id,event_id FROM accepted RETURNING event_id""",
                    (org, Jsonb(batch), org),
                ).fetchall()
            added = {str(row["event_id"]) for row in rows}
            for obj in batch:
                key = obj["event_id"]
                out["accepted" if key in added else "duplicate"].append(UUID(key))
                added.discard(key)
            return out
        except (
            ValueError,
            errors.ForeignKeyViolation,
            errors.CheckViolation,
            OverflowError,
        ):
            pass
        for index, raw in enumerate(body.records):
            try:
                with db.transaction():
                    status, uid = insert(db, org, raw)
                out[status].append(uid)
            except (
                ValueError,
                ValidationError,
                errors.ForeignKeyViolation,
                errors.CheckViolation,
                OverflowError,
            ):
                db.execute(
                    "INSERT INTO rejections(org_id,reason) VALUES (%s,'invalid record or reference')",
                    (org,),
                )
                out["rejected"].append(index)
    return out


def project(db: Connection, org: UUID, event: list[UUID]) -> None:
    db.execute(
        "INSERT INTO feed(org_id,event_id) SELECT %s,unnest(%s::uuid[]) ON CONFLICT DO NOTHING",
        (org, event),
    )


def drain(org: UUID) -> int:
    with connect() as db, tenant(db, org):
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(org),))
        rows = db.execute("""SELECT event_id FROM event_outbox WHERE delivered_at IS NULL AND attempts<5 AND next_attempt<=now()
  ORDER BY created_at,event_id LIMIT 250 FOR UPDATE SKIP LOCKED""").fetchall()
        if not rows:
            return 0
        ids = [r["event_id"] for r in rows]
        try:
            with db.transaction():
                project(db, org, ids)
        except (OSError, errors.SerializationFailure, errors.DeadlockDetected):
            db.execute(
                """UPDATE event_outbox SET attempts=attempts+1,next_attempt=now()+interval '1 second'*power(2,attempts)
            WHERE org_id=%s AND event_id=ANY(%s::uuid[])""",
                (org, ids),
            )
        else:
            db.execute(
                "UPDATE event_outbox SET delivered_at=now() WHERE org_id=%s AND event_id=ANY(%s::uuid[])",
                (org, ids),
            )
        return len(rows)


def read(
    socket: WebSocket, cursor: int, expected: UUID | None
) -> tuple[UUID, list[dict[str, Any]]]:
    with connect() as db:
        s = session(db, socket)
        org = s["org_id"]
        if expected and expected != org:
            raise HTTPException(403)
        db.execute("SET LOCAL ROLE sentinel_telemetry")
        db.execute("SELECT set_config('sentinel.org_id',%s,true)", (str(org),))
        rows = db.execute(
            """SELECT f.cursor_id,e.event_id,e.occurred_at,e.received_at,e.category,e.severity,e.payload,e.asset_id,e.identity_id,e.source_id,e.provenance,a.external_id AS asset,i.external_id AS identity
   FROM feed f JOIN events e USING(org_id,event_id) LEFT JOIN assets a ON a.org_id=e.org_id AND a.id=e.asset_id LEFT JOIN identities i ON i.org_id=e.org_id AND i.id=e.identity_id WHERE cursor_id>%s ORDER BY cursor_id LIMIT 250""",
            (cursor,),
        ).fetchall()
        return org, rows


@router.websocket("/stream")
async def stream(socket: WebSocket, cursor: int = 0) -> None:
    from fastapi.encoders import jsonable_encoder

    if socket.headers.get("origin") != ORIGIN or not 0 <= cursor < 2**63:
        await socket.close(code=1008)
        return
    organization = None
    try:
        while True:
            org, rows = await run_in_threadpool(read, socket, cursor, organization)
            if organization is None:
                organization = org
                await socket.accept()
            if rows:
                await socket.send_json(
                    jsonable_encoder({"organization": org, "events": rows})
                )
                cursor = rows[-1]["cursor_id"]
            try:
                await asyncio.wait_for(
                    socket.receive_text(), timeout=0.005 if rows else 0.25
                )
            except TimeoutError:
                pass
    except HTTPException:
        await socket.close(code=1008)
    except WebSocketDisconnect:
        return


if __name__ == "__main__":
    while True:
        with connect() as connection:
            organizations = connection.execute(
                "SELECT id FROM organizations"
            ).fetchall()
        if not sum(drain(item["id"]) for item in organizations):
            time.sleep(1)
