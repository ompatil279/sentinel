from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .auth import protect, session
from .db import connect
from .endpoints import inventory
from .risk import snapshot, stream

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])
Widget = Literal[
    "Posture", "Incidents", "Endpoints", "Risk", "Throughput", "Sources", "SLA"
]
Window = Literal["1h", "24h", "7d"]
DEFAULT: list[Widget] = [
    "Posture",
    "Incidents",
    "Endpoints",
    "Risk",
    "Throughput",
    "Sources",
    "SLA",
]


class Layout(BaseModel):
    organization: UUID
    widgets: list[Widget] = Field(min_length=1, max_length=7)


class Summary(Layout):
    synthetic: Literal[True] = True
    name: str
    window: Window
    posture: int
    incidents: int
    endpoints: int
    monitored: int
    risk: int
    stored: bool
    events: int
    trend: list[int]
    sources: dict[str, str]
    sla: int


@router.get("/summary")
def summary(request: Request, window: Window = "24h") -> Summary:
    with connect() as db:
        s = session(db, request)
        row = db.execute(
            """SELECT o.name,p.widgets FROM organizations o LEFT JOIN dashboard_preferences p ON o.id=p.org_id AND p.user_id=%s WHERE o.id=%s""",
            (s["user_id"], s["org_id"]),
        ).fetchone()
        assert row
        # Fixed synthetic week. The shorter windows are exact suffixes of this minute series.
        minutes = [
            8 + (i * 7 % 13) + (12 if 540 <= i % 1440 < 1080 else 0) + (i // 8) % 9
            for i in range(10080)
        ]
        duration = {"1h": 60, "24h": 1440, "7d": 10080}[window]
        sample = minutes[-duration:]
        size = duration // 30
        trend = [sum(sample[i : i + size]) for i in range(0, duration, size)]
        posture, risk = {
            "1h": (87, 24),
            "24h": (82, 36),
            "7d": (79, 44),
        }[window]
        db.execute("SET LOCAL ROLE sentinel_telemetry")
        db.execute("SELECT set_config('sentinel.org_id',%s,true)", (str(s["org_id"]),))
        stored = bool(db.execute("SELECT 1 FROM events LIMIT 1").fetchone())
        sources = {
            "Identity": "Healthy",
            "Cloud audit": "Delayed",
            "Endpoint": "Healthy",
        }
        if stored:
            measured = snapshot(db, stream(db), datetime.now(UTC))
            posture, risk = measured["posture"], measured["risk"]
            trend = [0] * 30
            buckets = db.execute(
                """SELECT width_bucket(extract(epoch from (now()-received_at)),0,%s,30) AS bucket,count(*) AS total
               FROM events WHERE received_at>now()-(%s * interval '1 minute') AND received_at<=now() GROUP BY bucket""",
                (duration * 60, duration),
            )
            for bucket in buckets:
                trend[30 - bucket["bucket"]] = bucket["total"]
            sources = {
                r["name"]: r["status"]
                for r in db.execute(
                    """SELECT name, CASE WHEN last_seen IS NULL THEN 'Unknown' WHEN now()-last_seen>interval '5 minutes' THEN 'Delayed' ELSE 'Healthy' END AS status FROM sources ORDER BY name"""
                )
            }
        devices = inventory(db, stream(db))
        counts = db.execute(
            """SELECT count(*) incidents,coalesce(round(100*avg((coalesce(resolved_at,now())<=due_at)::int)),0)::int sla FROM cases WHERE opened_at>now()-(%s * interval '1 minute')""",
            (duration,),
        ).fetchone()
        assert counts
        incidents, sla = counts["incidents"], counts["sla"]
        return Summary(
            organization=s["org_id"],
            name=row["name"],
            window=window,
            widgets=row["widgets"] or DEFAULT,
            posture=posture,
            incidents=incidents,
            risk=risk,
            sla=sla,
            endpoints=sum(d["state"] == "Online" for d in devices),
            monitored=len(devices),
            events=sum(trend),
            trend=trend,
            sources=sources,
            stored=stored,
        )


@router.post("/layout")
def layout(request: Request, body: Layout) -> Layout:
    with connect() as db:
        s = session(db, request)
        if body.organization != s["org_id"]:
            raise HTTPException(409, "Organization changed")
        if len(set(body.widgets)) != len(body.widgets):
            raise HTTPException(422, "Repeated widget")
        db.execute(
            """INSERT INTO dashboard_preferences VALUES (%s,%s,%s)
          ON CONFLICT(org_id,user_id) DO UPDATE SET widgets=excluded.widgets""",
            (s["org_id"], s["user_id"], body.widgets),
        )
        return body
