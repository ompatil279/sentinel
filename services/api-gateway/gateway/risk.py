"""Explainable, deterministic scoring from tenant-visible inventory and observations."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request

from .auth import protect, session
from .db import Connection, connect
from .search import scope

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])
POLICY = "risk-v1"
Row = dict[str, Any]


def factors(
    peak: int, alerts: int, criticality: int | None, age: float | None, asset: bool
) -> dict[str, int]:
    return {
        "Severity": 8 * peak,
        "Alerts": min(25, 5 * alerts),
        "Importance": 3 * (criticality or 3) if asset else 0,
        "Freshness": 20 if age is None else 15 if age > 3600 else 8 if age > 900 else 0,
    }


def posture(scores: list[int], stale: int, total: int) -> dict[str, int]:
    # Values are points lost. Unknown inventory incurs maximum exposure penalties.
    return {
        "Average risk": round(0.5 * sum(scores) / len(scores)) if scores else 50,
        "Peak risk": round(0.3 * max(scores)) if scores else 30,
        "Source gaps": round(20 * stale / total) if total else 20,
    }


def stream(db: Connection) -> tuple[str, UUID | None]:
    row = db.execute("""SELECT provenance,run_id FROM events WHERE run_id IS NULL AND provenance='authorized'
 OR provenance='synthetic' ORDER BY (provenance='authorized') DESC,received_at DESC,event_id DESC LIMIT 1""").fetchone()
    return (row["provenance"], row["run_id"]) if row else ("authorized", None)


def snapshot(db: Connection, source: tuple[str, UUID | None], end: datetime) -> Row:
    start = end - timedelta(days=1)
    rows = db.execute(
        """WITH inventory AS (
 SELECT 'Asset' AS kind,id,external_id,criticality FROM assets
 UNION ALL SELECT 'Identity',id,external_id,NULL FROM identities
 ), observations AS (
 SELECT e.*, EXISTS (SELECT 1 FROM alert_events ae JOIN alerts a ON a.org_id=ae.org_id AND a.id=ae.alert_id
   WHERE ae.event_id=e.event_id AND ae.org_id=e.org_id AND a.observed_at<=%s) flagged
 FROM events e WHERE provenance=%s AND run_id IS NOT DISTINCT FROM %s::uuid AND occurred_at>%s AND occurred_at<=%s
 ), expanded AS (
 SELECT 'Asset' AS kind,asset_id AS id,severity,flagged,occurred_at FROM observations
 UNION ALL SELECT 'Identity',identity_id,severity,flagged,occurred_at FROM observations
 )
 SELECT i.kind,i.id,i.external_id,i.criticality,coalesce(max(severity),0) peak,
 count(*) FILTER(WHERE flagged) flagged, max(occurred_at) latest FROM inventory i
 LEFT JOIN expanded e ON e.id=i.id AND i.kind=e.kind
 GROUP BY i.kind,i.id,i.external_id,i.criticality""",
        (end, *source, start, end),
    ).fetchall()
    coverage = db.execute(
        """SELECT count(*) total,count(*) FILTER(WHERE NOT EXISTS (
 SELECT 1 FROM events e WHERE e.source_id=s.id AND e.org_id=s.org_id AND provenance=%s
 AND run_id IS NOT DISTINCT FROM %s::uuid AND occurred_at>%s AND occurred_at<=%s)) stale
 FROM sources s""",
        (*source, end - timedelta(minutes=15), end),
    ).fetchone()
    assert coverage
    entities = {}
    for r in rows:
        age = (end - r["latest"]).total_seconds() if r["latest"] else None
        points = factors(
            r["peak"], r["flagged"], r["criticality"], age, r["kind"] == "Asset"
        )
        entities[(r["kind"], r["id"])] = {
            "kind": r["kind"],
            "name": r["external_id"],
            "id": r["id"],
            "score": sum(points.values()),
            "factors": points,
            "last_seen": r["latest"],
        }
    scores = [x["score"] for x in entities.values()]
    losses = posture(scores, coverage["stale"], coverage["total"])
    return {
        "as_of": end,
        "posture": 100 - sum(losses.values()),
        "losses": losses,
        "coverage": coverage,
        "risk": max(scores, default=100),
        "entities": entities,
    }


@router.get("/risk")
def risk(request: Request) -> Row:
    with connect() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        scope(db, session(db, request))
        source = stream(db)
        now = datetime.now(UTC)
        current = snapshot(db, source, now)
        previous = snapshot(db, source, now - timedelta(days=1))
        entities = current.pop("entities")
        prior = previous.pop("entities")
        for k, item in entities.items():
            item["previous"] = prior[k]["score"]
        return {
            **current,
            "policy": POLICY,
            "provenance": source[0],
            "run_id": source[1],
            "previous": previous,
            "entities": sorted(
                entities.values(), key=lambda x: (-x["score"], x["name"], x["id"])
            ),
        }
