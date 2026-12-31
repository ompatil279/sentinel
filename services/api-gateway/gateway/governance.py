"""Internal control register. Coverage is recalculated at read time."""

from datetime import date
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from .auth import audit, protect, session
from .cases import members, redact
from .db import connect
from .search import scope

router = APIRouter(prefix="/api/dashboard/governance", dependencies=[Depends(protect)])
Row = dict[str, Any]


class Base(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    organization: UUID


class Framework(Base):
    name: str = Field(min_length=2, max_length=80)
    version: int = Field(gt=0, le=999999)
    controls: list[str] = Field(min_length=1, max_length=100)


class Assessment(Base):
    control_id: UUID
    owner_id: UUID
    review_on: date
    verdict: Literal["Pass", "Gap", "Exception"]
    note: str = Field(min_length=2, max_length=500)
    evidence_id: UUID | None = None
    evidence_until: date | None = None
    exception_until: date | None = None


class Retention(Base):
    event_days: int = Field(ge=1, le=3650)
    evidence_days: int = Field(ge=1, le=3650)


@router.post("")
def change(body: Framework | Assessment | Retention, request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "manage")
        org = s["org_id"]
        if body.organization != org:
            raise HTTPException(409, "Workspace changed")
        if isinstance(body, Assessment) and not any(
            m["user_id"] == body.owner_id for m in members(db, org)
        ):
            raise HTTPException(422, "Invalid owner")
        audit(db, org, s["user_id"], "governance." + type(body).__name__.lower())
        scope(db, s)
        if isinstance(body, Retention):
            db.execute(
                """INSERT INTO retention(org_id,event_days,evidence_days) VALUES(%s,%s,%s)
            ON CONFLICT(org_id) DO UPDATE SET event_days=excluded.event_days,evidence_days=excluded.evidence_days""",
                (org, body.event_days, body.evidence_days),
            )
            return {"saved": True}
        if isinstance(body, Framework):
            titles = [redact(t.strip()) for t in body.controls]
            if len(set(titles)) != len(titles) or any(
                not 2 <= len(t) <= 140 for t in titles
            ):
                raise HTTPException(422, "Use unique control names")
            f = db.execute(
                "INSERT INTO frameworks(org_id,name,version) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id",
                (org, redact(body.name), body.version),
            ).fetchone()
            if not f:
                raise HTTPException(409, "Version exists")
            db.execute(
                "INSERT INTO controls(org_id,framework,title) SELECT %s,%s,unnest(%s::text[])",
                (org, f["id"], titles),
            )
            return f
        if not db.execute(
            "SELECT 1 FROM controls WHERE id=%s", (body.control_id,)
        ).fetchone():
            raise HTTPException(404, "Unknown control")
        if (
            (body.verdict == "Exception") != (body.exception_until is not None)
            or (body.evidence_id is None) != (body.evidence_until is None)
            or (body.verdict == "Pass" and not body.evidence_id)
        ):
            raise HTTPException(422, "Check evidence and exception dates")
        if (
            body.evidence_id
            and not db.execute(
                "SELECT 1 FROM evidence WHERE id=%s", (body.evidence_id,)
            ).fetchone()
        ):
            raise HTTPException(422, "Unknown evidence")
        result = db.execute(
            """INSERT INTO assessments(org_id,control_id,owner_id,assessor,verdict,review_on,evidence_id,evidence_until,exception_until,note)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (
                org,
                body.control_id,
                body.owner_id,
                s["user_id"],
                body.verdict,
                body.review_on,
                body.evidence_id,
                body.evidence_until,
                body.exception_until,
                redact(body.note),
            ),
        ).fetchone()
        assert result
        return result


@router.get("")
def read(
    request: Request, q: str = Query("", max_length=100), framework: UUID | None = None
) -> Row:
    with connect() as db:
        s = session(db, request, "audit")
        org = s["org_id"]
        logs = db.execute(
            """SELECT occurred_at,actor,action FROM audit_logs WHERE org_id=%s
          AND strpos(lower(action||' '||actor::text),lower(%s))>0 ORDER BY id DESC LIMIT 100""",
            (org, q),
        ).fetchall()
        owners = members(db, org)
        scope(db, s)
        versions = db.execute(
            "SELECT id,name,version FROM frameworks ORDER BY name,version DESC"
        ).fetchall()
        key = framework or (versions[0]["id"] if versions else None)
        if key and not any(v["id"] == key for v in versions):
            raise HTTPException(404, "Unknown framework")
        controls = db.execute(
            """SELECT c.id,c.title,a.owner_id,a.assessed_at,a.review_on,a.verdict,a.note,a.evidence_id,a.evidence_until,e.hold,e.case_id,a.exception_until,
        coalesce(a.review_on<today,false) overdue,coalesce(a.evidence_until<today,false) expired,
        CASE WHEN a.id IS NULL THEN 'Unassessed'
          WHEN a.review_on<today THEN 'Gap'
          WHEN a.verdict='Pass' AND a.evidence_until>=today THEN 'Covered'
          WHEN a.verdict='Exception' AND a.exception_until>=today THEN 'Exception'
          ELSE 'Gap' END status FROM controls c
        CROSS JOIN (SELECT (now() AT TIME ZONE 'UTC')::date today) clock
        LEFT JOIN LATERAL (SELECT * FROM assessments WHERE control_id=c.id ORDER BY id DESC LIMIT 1) a ON true
        LEFT JOIN evidence e ON e.id=a.evidence_id
        WHERE c.framework=%s ORDER BY c.title""",
            (key,),
        ).fetchall()
        counts = {
            k: sum(c["status"] == k for c in controls)
            for k in ("Covered", "Gap", "Exception", "Unassessed")
        }
        return {
            "organization": org,
            "internal": True,
            "can_edit": s["role"] == "Owner",
            "owners": owners,
            "audit": logs,
            "versions": versions,
            "framework": key,
            "controls": controls,
            "counts": counts,
            "overdue": sum(c["overdue"] for c in controls),
            "retention": db.execute(
                "SELECT event_days,evidence_days FROM retention"
            ).fetchone(),
            "evidence": db.execute(
                "SELECT id,case_id,hold,created_at FROM evidence ORDER BY created_at DESC LIMIT 200"
            ).fetchall(),
            "history": db.execute(
                """SELECT a.id,a.assessed_at,a.assessor,a.verdict,a.note,c.title FROM assessments a JOIN controls c ON c.id=a.control_id WHERE c.framework=%s ORDER BY a.id DESC LIMIT 100""",
                (key,),
            ).fetchall(),
        }
