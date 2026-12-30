"""Retrospective profiles based on earlier observations in one stream."""

from datetime import timedelta
from statistics import mean, median
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from .auth import audit, protect, session
from .db import connect
from .search import scope
from .sim import PUNE

Kind = Literal["identity", "device"]
Row = dict[str, Any]
router = APIRouter(prefix="/api/dashboard/behavior", dependencies=[Depends(protect)])


def profile(current: Row, prior: list[Row]) -> Row:
    at = current["occurred_at"]
    hour = at.astimezone(PUNE).hour
    hours = [r["occurred_at"].astimezone(PUNE).hour for r in prior]
    devices = sorted({r["asset"] for r in prior if r["asset"]})
    apps = sorted({r["app"] for r in prior if r["app"]})
    transfers = [
        r["volume"]
        for r in prior
        if r["volume"] is not None and r["category"] == "transfer"
    ]
    signins = [r for r in prior if r["category"] == "sign_in"]
    recent = sum(r["occurred_at"] > at - timedelta(hours=1) for r in signins)
    days = len({r["occurred_at"].astimezone(PUNE).date() for r in prior})
    cold = len(prior) < 5
    deviations = []
    if not cold:
        if all(min(abs(hour - h), 24 - abs(hour - h)) > 1 for h in hours):
            deviations.append("Outside observed hours")
        if current["asset"] and devices and current["asset"] not in devices:
            deviations.append("Unfamiliar device")
        if current["app"] and apps and current["app"] not in apps:
            deviations.append("Unfamiliar application")
        if current["category"] == "sign_in" and recent >= 4:
            deviations.append("Frequent sign-ins")
        if (
            current["category"] == "transfer"
            and current["volume"]
            and transfers
            and current["volume"] > 3 * median(transfers)
        ):
            deviations.append("Large transfer")
    # Compare share of activity outside 06:00–22:00 IST across equal samples.
    half = len(hours) // 2

    def late(values: list[int]) -> float:
        return mean([float(h < 6 or h >= 22) for h in values])

    drift = (
        round(100 * (late(hours[:half]) - late(hours[-half:])), 1)
        if half >= 5
        else None
    )
    return {
        "sample": len(prior),
        "cold": cold,
        "days": days,
        "hours": [hours.count(h) for h in range(24)],
        "devices": devices,
        "apps": apps,
        "transfer_bytes": sum(transfers),
        "transfers": len(transfers),
        "median_bytes": median(transfers) if transfers else None,
        "sign_ins": len(signins),
        "recent": recent,
        "daily": round(len(signins) / days, 2) if days else None,
        "drift": drift,
        "deviations": deviations,
    }


FIELDS = """e.event_id,e.occurred_at,e.received_at,e.category,e.provenance,e.run_id,
 e.identity_id,e.asset_id,i.external_id AS identity,d.external_id AS asset,
 e.payload->>'app_id' app,(e.payload->>'bytes')::bigint volume,e.payload->>'office' office"""
TABLES = """FROM events e LEFT JOIN identities i ON (i.org_id,i.id)=(e.org_id,e.identity_id)
 LEFT JOIN assets d ON (d.org_id,d.id)=(e.org_id,e.asset_id)"""
ORDER = " ORDER BY e.occurred_at DESC,e.event_id DESC"


@router.get("")
def behavior(
    request: Request,
    kind: Kind,
    name: str = Query(min_length=1, max_length=120),
    event: UUID | None = None,
) -> Row:
    with connect() as db:
        scope(db, session(db, request, "investigate"))
        name_filter = "i.external_id=%s" if kind == "identity" else "d.external_id=%s"
        column = "e.identity_id" if kind == "identity" else "e.asset_id"
        current = db.execute(
            f"SELECT {FIELDS} {TABLES} WHERE {name_filter} AND (%s::uuid IS NULL OR e.event_id=%s) {ORDER} LIMIT 1",
            (name, event, event),
        ).fetchone()
        if not current:
            raise HTTPException(404, "No matching observations")
        uid = current["identity_id" if kind == "identity" else "asset_id"]
        anchor = current["event_id"]
        prior = db.execute(
            f"""SELECT {FIELDS} {TABLES} WHERE {column}=%s AND e.provenance=%s
  AND e.run_id IS NOT DISTINCT FROM %s::uuid AND e.occurred_at<%s AND e.received_at<=%s AND e.occurred_at>=%s
  {ORDER} LIMIT 2000""",
            (
                uid,
                current["provenance"],
                current["run_id"],
                current["occurred_at"],
                current["received_at"],
                current["occurred_at"] - timedelta(days=30),
            ),
        ).fetchall()
        cases = db.execute(
            """SELECT DISTINCT c.id,c.title FROM alert_events ae JOIN alerts a ON (ae.org_id,ae.alert_id)=(a.org_id,a.id)
   JOIN cases c ON (a.org_id,a.case_id)=(c.org_id,c.id) WHERE ae.event_id=%s ORDER BY c.id""",
            (anchor,),
        ).fetchall()
        feedback = db.execute(
            "SELECT verdict FROM behavior_feedback WHERE kind=%s AND event_id=%s",
            (kind, anchor),
        ).fetchone()
        return {
            "current": current,
            "baseline": profile(current, prior),
            "previous": [
                {k: r[k] for k in ("event_id", "occurred_at", "category")}
                for r in prior[:50]
            ],
            "cases": cases,
            "feedback": feedback["verdict"] if feedback else None,
        }


class Review(BaseModel):
    kind: Kind
    event_id: UUID
    verdict: Literal["expected", "unexpected"]


@router.post("/feedback")
def review(request: Request, body: Review) -> None:
    with connect() as db:
        s = session(db, request, "investigate")
        audit(db, s["org_id"], s["user_id"], "behavior.feedback")
        scope(db, s)
        result = db.execute(
            """INSERT INTO behavior_feedback(org_id,user_id,event_id,kind,verdict)
 SELECT org_id,%s,event_id,%s,%s FROM events WHERE event_id=%s AND
 CASE WHEN %s='identity' THEN identity_id IS NOT NULL ELSE asset_id IS NOT NULL END
 ON CONFLICT(org_id,event_id,user_id,kind) DO UPDATE SET verdict=excluded.verdict,recorded_at=now()""",
            (s["user_id"], body.kind, body.verdict, body.event_id, body.kind),
        )
        if not result.rowcount:
            raise HTTPException(404, "Observation unavailable")
