"""Explicit preview, two-person approval and transactional internal actions."""

from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from .auth import audit, protect, session
from .cases import history, members, redact
from .db import connect
from .search import scope

router = APIRouter(prefix="/api/dashboard/workflows", dependencies=[Depends(protect)])
Row = dict[str, Any]


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization: UUID
    id: UUID
    revision: int = Field(ge=0)
    action: Literal["preview", "submit", "approve", "reject", "cancel", "execute"]


class Preview(Command):
    action: Literal["preview"]
    case_id: UUID
    kind: Literal["assign", "review", "draft"]
    target: UUID
    note: str = Field(min_length=2, max_length=400)


@router.get("")
def queue(request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        if s["lab"]:
            raise HTTPException(403)
        agents = members(db, s["org_id"])
        scope(db, s)
        return {
            "me": s["user_id"],
            "organization": s["org_id"],
            "members": agents,
            "cases": db.execute(
                "SELECT id,title FROM cases WHERE status<>'resolved' ORDER BY opened_at DESC"
            ).fetchall(),
            "items": db.execute("""SELECT w.*,c.title,w.expires_at<=now() expired,r.content
           FROM workflows w JOIN cases c ON c.id=w.case_id LEFT JOIN workflow_results r ON r.id=w.id
           ORDER BY w.expires_at DESC,w.id LIMIT 200""").fetchall(),
            "history": db.execute(
                "SELECT id,actor,action,revision,at,preview FROM workflow_log ORDER BY seq DESC LIMIT 500"
            ).fetchall(),
        }


@router.post("")
def transition(body: Preview | Command, request: Request) -> Row:
    with connect() as db:
        db.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s,10))",
            (str(body.organization),),
        )
        s = session(db, request, "investigate")
        org, user = s["org_id"], s["user_id"]
        if body.organization != org:
            raise HTTPException(409, "Workspace changed")
        eligible = {
            m["user_id"]
            for m in db.execute(
                """SELECT user_id FROM memberships WHERE org_id=%s
        AND role IN ('Owner','Admin','Analyst') ORDER BY user_id FOR SHARE""",
                (org,),
            ).fetchall()
        }
        action = body.action
        audit(db, org, user, "workflow." + action)
        scope(db, s)
        db.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(body.id),)
        )
        row = db.execute(
            "SELECT *,expires_at<=clock_timestamp() expired FROM workflows WHERE id=%s FOR UPDATE",
            (body.id,),
        ).fetchone()
        uid = body.id
        if (
            row
            and action == "execute"
            and row["state"] == "completed"
            and row["revision"] == body.revision
            and user == row["author"]
        ):
            return {"state": "completed", "id": uid}
        if row and (
            row["revision"] != body.revision
            or row["state"] in ("completed", "rejected", "cancelled")
        ):
            raise HTTPException(409, "Refresh stale preview")
        if action == "preview":
            if (
                not isinstance(body, Preview)
                or body.target not in eligible
                or not body.note.strip()
            ):
                raise HTTPException(422, "Invalid preview")
            if not db.execute(
                "SELECT 1 FROM cases WHERE id=%s AND status<>'resolved'",
                (body.case_id,),
            ).fetchone():
                raise HTTPException(404)
            if row:
                if row["author"] != user or row["case_id"] != body.case_id:
                    raise HTTPException(403)
                db.execute(
                    """UPDATE workflows SET kind=%s,target=%s,note=%s,revision=revision+1,state='preview',approver=NULL,expires_at=now()+interval '30 minutes' WHERE id=%s""",
                    (body.kind, body.target, redact(body.note), uid),
                )
            else:
                if body.revision:
                    raise HTTPException(409)
                db.execute(
                    "INSERT INTO workflows(org_id,id,author,case_id,kind,target,note) VALUES(%s,%s,%s,%s,%s,%s,%s)",
                    (
                        org,
                        uid,
                        user,
                        body.case_id,
                        body.kind,
                        body.target,
                        redact(body.note),
                    ),
                )
        else:
            if not row:
                raise HTTPException(404)
            deciding = action in ("approve", "reject")
            if deciding == (user == row["author"]):
                raise HTTPException(403, "Separate reviewer required")
            if row["expired"] and action != "cancel":
                raise HTTPException(409, "Expired")
            current = row["state"]
            if action == "cancel":
                state = "cancelled"
            elif action == "submit" and current == "preview":
                state = "pending"
            elif deciding and current == "pending":
                state = "approved" if action == "approve" else "rejected"
            elif action == "execute" and current == "approved":
                if row["approver"] not in eligible or row["target"] not in eligible:
                    raise HTTPException(403)
                case = db.execute(
                    "SELECT * FROM cases WHERE id=%s AND status<>'resolved' FOR UPDATE",
                    (row["case_id"],),
                ).fetchone()
                if not case:
                    raise HTTPException(409, "Case changed")
                if not db.execute(
                    "SELECT 1 FROM workflows WHERE id=%s AND expires_at>clock_timestamp()",
                    (uid,),
                ).fetchone():
                    raise HTTPException(409)
                kind = row["kind"]
                if kind == "assign":
                    db.execute(
                        "UPDATE cases SET assigned_to=%s,status='investigating' WHERE id=%s",
                        (row["target"], row["case_id"]),
                    )
                content = (
                    {
                        "assign": "Assigned",
                        "review": "Review requested",
                        "draft": "Internal report draft",
                    }[kind]
                    + " · "
                    + case["title"]
                    + " · "
                    + row["note"]
                )
                db.execute(
                    "INSERT INTO workflow_results(org_id,id,kind,recipient,content) VALUES(%s,%s,%s,%s,%s)",
                    (org, uid, kind, row["target"], content),
                )
                history(
                    db,
                    s,
                    row["case_id"],
                    "workflow." + kind,
                    workflow=str(uid),
                    recipient=str(row["target"]),
                    note=row["note"],
                )
                state = "completed"
            else:
                raise HTTPException(409, "Invalid transition")
            db.execute(
                "UPDATE workflows SET state=%s,approver=coalesce(%s,approver) WHERE id=%s",
                (state, user if deciding else None, uid),
            )
        saved = db.execute("SELECT * FROM workflows WHERE id=%s", (uid,)).fetchone()
        assert saved
        db.execute(
            "INSERT INTO workflow_log(org_id,id,actor,action,revision,preview) VALUES(%s,%s,%s,%s,%s,%s)",
            (
                org,
                uid,
                user,
                action,
                saved["revision"],
                Jsonb(
                    {k: str(saved[k]) for k in ("case_id", "kind", "target", "note")}
                ),
            ),
        )
        return saved
