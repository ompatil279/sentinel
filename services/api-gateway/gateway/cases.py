"""Manual triage with an append-only action history and scoped evidence."""

import hashlib
import re
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from .auth import audit, protect, session
from .db import Connection, connect
from .search import scope

router = APIRouter(prefix="/api/dashboard/cases", dependencies=[Depends(protect)])
Row = dict[str, Any]


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    action: Literal["assign", "comment", "resolve", "reopen", "attach"]
    assignee: UUID | None = None
    text: str = Field(default="", max_length=65536)
    correction: str = Field(default="", max_length=2000)


def redact(value: str) -> str:
    if "\x00" in value:
        raise HTTPException(422, "Invalid text")
    value = re.sub(
        r"(?i)\b(bearer|password|secret|token|api[_-]?key|authorization)\b[^\n]*",
        "[redacted]",
        value,
    )
    return re.sub(r"[^\s@]{1,128}@[^\s@]+", "[email]", value)


def members(db: Connection, org: UUID) -> list[Row]:
    return db.execute(
        """SELECT user_id,role FROM memberships WHERE org_id=%s
 AND role IN ('Owner','Admin','Analyst') ORDER BY role,user_id""",
        (org,),
    ).fetchall()


def history(db: Connection, s: Row, cid: UUID, action: str, **details: Any) -> None:
    db.execute(
        "INSERT INTO case_history(org_id,case_id,actor,action,details) VALUES (%s,%s,%s,%s,%s)",
        (s["org_id"], cid, s["user_id"], action, Jsonb(details)),
    )


@router.get("")
def queue(request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        agents = members(db, s["org_id"])
        scope(db, s)
        return {
            "me": s["user_id"],
            "members": agents,
            "cases": db.execute(
                """SELECT *,status<>'resolved' AND due_at<now() overdue FROM cases ORDER BY status='resolved',due_at,id"""
            ).fetchall(),
            "pending": db.execute("""SELECT a.id,a.observed_at,r.definition->>'name' AS name,e.provenance,e.run_id,i.external_id AS identity,d.external_id AS asset FROM alerts a
   JOIN rules r ON (a.org_id,a.rule_id,a.version)=(r.org_id,r.id,r.version)
   JOIN events e ON (a.org_id,a.event_id)=(e.org_id,e.event_id)
   LEFT JOIN identities i ON (e.org_id,e.identity_id)=(i.org_id,i.id)
   LEFT JOIN assets d ON (e.org_id,e.asset_id)=(d.org_id,d.id)
   WHERE a.case_id IS NULL ORDER BY a.observed_at DESC,a.id LIMIT 100""").fetchall(),
        }


@router.post("/triage/{alert}")
def triage(alert: UUID, request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        org = s["org_id"]
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(org),))
        audit(db, org, s["user_id"], "case.triage")
        scope(db, s)
        anchor = db.execute(
            """SELECT a.case_id,coalesce(e.identity_id,e.asset_id,e.source_id) subject,e.provenance,e.run_id,
   date_trunc('day',e.occurred_at,'UTC') AS day,coalesce(i.external_id,d.external_id,'Source') label FROM alerts a
   JOIN events e ON (a.org_id,a.event_id)=(e.org_id,e.event_id)
   LEFT JOIN identities i ON (e.org_id,e.identity_id)=(i.org_id,i.id)
   LEFT JOIN assets d ON (e.org_id,e.asset_id)=(d.org_id,d.id) WHERE a.id=%s""",
            (alert,),
        ).fetchone()
        if not anchor:
            raise HTTPException(404, "Unknown alert")
        if anchor["case_id"]:
            return {"id": anchor["case_id"]}
        key = "/".join(
            str(anchor[k]) for k in ("provenance", "run_id", "subject", "day")
        )
        db.execute(
            "INSERT INTO cases(org_id,title,correlation) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING",
            (
                org,
                f"{anchor['label']} · {anchor['day'].date()} · {anchor['provenance']}",
                key,
            ),
        )
        case = db.execute(
            "SELECT id,status FROM cases WHERE correlation=%s FOR UPDATE", (key,)
        ).fetchone()
        assert case
        cid = case["id"]
        if case["status"] == "resolved":
            raise HTTPException(409, "Reopen the related case first")
        rows = db.execute(
            """UPDATE alerts a SET case_id=%s FROM events e WHERE (a.org_id,a.event_id)=(e.org_id,e.event_id)
   AND a.case_id IS NULL AND coalesce(e.identity_id,e.asset_id,e.source_id)=%s AND e.provenance=%s
   AND e.run_id IS NOT DISTINCT FROM %s::uuid AND date_trunc('day',e.occurred_at,'UTC')=%s RETURNING a.id""",
            (
                cid,
                anchor["subject"],
                anchor["provenance"],
                anchor["run_id"],
                anchor["day"],
            ),
        ).fetchall()
        history(db, s, cid, "triage", count=len(rows))
        return {"id": cid}


@router.get("/{cid}")
def detail(cid: UUID, request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        scope(db, s)
        case = db.execute("SELECT * FROM cases WHERE id=%s", (cid,)).fetchone()
        if not case:
            raise HTTPException(404, "Case unavailable")
        return {
            "case": case,
            "timeline": db.execute(
                """SELECT e.event_id,e.occurred_at,e.category,e.severity,e.payload->>'office' office,
   a.id alert_id,r.definition->>'name' rule,i.external_id AS identity,d.external_id AS asset FROM alerts a
   JOIN rules r ON (a.org_id,a.rule_id,a.version)=(r.org_id,r.id,r.version)
   JOIN alert_events ae ON (ae.org_id,ae.alert_id)=(a.org_id,a.id)
   JOIN events e ON (e.org_id,e.event_id)=(ae.org_id,ae.event_id)
   LEFT JOIN identities i ON (e.org_id,e.identity_id)=(i.org_id,i.id)
   LEFT JOIN assets d ON (e.org_id,e.asset_id)=(d.org_id,d.id)
   WHERE a.case_id=%s ORDER BY e.occurred_at,e.event_id,a.id""",
                (cid,),
            ).fetchall(),
            "history": db.execute(
                "SELECT at,actor,action,details FROM case_history WHERE case_id=%s ORDER BY seq",
                (cid,),
            ).fetchall(),
            "files": db.execute(
                "SELECT id,sha256,created_at FROM evidence WHERE case_id=%s AND content IS NOT NULL ORDER BY created_at",
                (cid,),
            ).fetchall(),
        }


@router.post("/{cid}")
def change(cid: UUID, body: Change, request: Request) -> None:
    with connect() as db:
        s = session(db, request, "investigate")
        org = s["org_id"]
        action = body.action
        if action == "assign" and body.assignee not in [
            m["user_id"] for m in members(db, org)
        ]:
            raise HTTPException(422, "Choose a current investigator")
        audit(db, org, s["user_id"], "case." + action)
        scope(db, s)
        row = db.execute(
            "SELECT * FROM cases WHERE id=%s FOR UPDATE", (cid,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Case unavailable")
        if (row["status"] == "resolved") != (action == "reopen"):
            raise HTTPException(409, "Invalid transition")
        details: Row = {}
        if action == "assign":
            db.execute(
                "UPDATE cases SET assigned_to=%s,status='investigating' WHERE id=%s",
                (body.assignee, cid),
            )
            details["assignee"] = str(body.assignee)
        else:
            if not body.text or (action != "attach" and len(body.text) > 2000):
                raise HTTPException(422, "Provide a short note")
            text = redact(body.text)
            details["note"] = text
            if action == "resolve":
                if not row["assigned_to"] or not body.correction:
                    raise HTTPException(
                        409, "Assignment and corrective action required"
                    )
                details["correction"] = redact(body.correction)
                db.execute(
                    "UPDATE cases SET status='resolved',resolved_at=now(),root_cause=%s,correction=%s WHERE id=%s",
                    (text, details["correction"], cid),
                )
            if action == "reopen":
                db.execute(
                    """UPDATE cases SET status='investigating',resolved_at=NULL,root_cause=NULL,correction=NULL,due_at=now()+interval '4 hours' WHERE id=%s""",
                    (cid,),
                )
            if action == "attach":
                content = text.encode()
                if len(content) > 65536 or b"\0" in content:
                    raise HTTPException(422, "Use a UTF-8 text attachment up to 64 KiB")
                sha = hashlib.sha256(content).hexdigest()
                evidence = db.execute(
                    """INSERT INTO evidence(org_id,case_id,storage_key,content,sha256,hold)
    VALUES (%s,%s,%s,%s,%s,true) RETURNING id""",
                    (org, cid, sha, content, sha),
                ).fetchone()
                assert evidence
                details = {"sha256": sha, "id": str(evidence["id"])}
        history(db, s, cid, action, **details)


@router.post("/{cid}/download/{file}")
def download(cid: UUID, file: UUID, request: Request) -> Response:
    with connect() as db:
        s = session(db, request, "investigate")
        audit(db, s["org_id"], s["user_id"], "case.download")
        scope(db, s)
        row = db.execute(
            "SELECT content,sha256 FROM evidence WHERE case_id=%s AND id=%s AND content IS NOT NULL",
            (cid, file),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Attachment unavailable")
        if hashlib.sha256(row["content"]).hexdigest() != row["sha256"]:
            raise HTTPException(409, "Integrity check failed")
        history(db, s, cid, "download", id=str(file))
        return Response(
            row["content"],
            media_type="text/plain",
            headers={
                "Content-Disposition": f'attachment; filename="{file}.txt"',
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )
