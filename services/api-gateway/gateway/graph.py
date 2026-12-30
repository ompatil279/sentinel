"""Case evidence graph with one validated neighbour expansion."""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from .auth import protect, session
from .db import connect
from .search import scope

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])
Row = dict[str, Any]
MAX_CASE_ROWS = 20
MAX_CONTEXT = 12
FIELDS = """e.event_id,e.occurred_at,e.category,e.severity,e.provenance,e.run_id,
 e.identity_id,i.external_id AS identity,e.asset_id,d.external_id AS asset,
 e.payload->>'app_id' AS app,e.payload->>'server_id' AS server"""
TABLES = """FROM events e
 LEFT JOIN identities i ON (i.org_id,i.id)=(e.org_id,e.identity_id)
 LEFT JOIN assets d ON (d.org_id,d.id)=(e.org_id,e.asset_id)"""


def graph(rows: list[Row]) -> Row:
    nodes: dict[str, Row] = {}
    edges: dict[tuple[str, str, str], Row] = {}
    records: dict[str, Row] = {}

    def node(kind: str, uid: str, label: str) -> str:
        key = f"{kind}:{uid}"
        nodes.setdefault(key, {"id": key, "kind": kind, "label": label})
        return key

    def link(left: str, right: str, relation: str, eid: str) -> None:
        edges[left, right, eid] = {
            "source": left,
            "target": right,
            "relation": relation,
            "evidence": eid,
        }

    for r in rows:
        eid = str(r["event_id"])
        records[eid] = {
            k: r[k] for k in ("occurred_at", "category", "severity", "provenance")
        }
        event = node("Event", eid, r["category"])
        if r["identity_id"]:
            link(
                node("Account", str(r["identity_id"]), r["identity"]),
                event,
                "actor",
                eid,
            )
        if r["asset_id"]:
            link(
                event,
                node("Device", str(r["asset_id"]), r["asset"]),
                "observed on",
                eid,
            )
        for field in ("app", "server"):
            if r[field]:
                link(
                    event,
                    node("Cloud", str(r[field]), field + " · " + str(r[field])[:8]),
                    "resource",
                    eid,
                )
        if r.get("alert_id"):
            alert = node("Alert", str(r["alert_id"]), r["rule"])
            case = node("Case", str(r["case_id"]), "Case " + str(r["case_id"])[:8])
            link(event, alert, "supports", eid)
            link(alert, case, "investigated in", eid)
    return {
        "nodes": list(nodes.values()),
        "edges": list(edges.values()),
        "records": records,
    }


@router.get("/graph/{cid}")
def investigate(
    cid: UUID, request: Request, expand: str | None = Query(default=None, max_length=48)
) -> Row:
    with connect() as db:
        scope(db, session(db, request, "investigate"))
        rows = db.execute(
            f"""SELECT {FIELDS},a.id AS alert_id,a.case_id,r.definition->>'name' AS rule {TABLES}
 JOIN alert_events ae ON (ae.org_id,ae.event_id)=(e.org_id,e.event_id)
 JOIN alerts a ON (a.org_id,a.id)=(ae.org_id,ae.alert_id)
 JOIN rules r ON (r.org_id,r.id,r.version)=(a.org_id,a.rule_id,a.version)
 WHERE a.case_id=%s ORDER BY e.occurred_at DESC,e.event_id DESC,a.id LIMIT %s""",
            (cid, MAX_CASE_ROWS + 1),
        ).fetchall()
        if not rows:
            raise HTTPException(404, "No accessible evidence")
        truncated = len(rows) > MAX_CASE_ROWS
        rows = rows[:MAX_CASE_ROWS]
        allowed = [
            n["id"] for n in graph(rows)["nodes"] if n["kind"] in ("Account", "Device")
        ]
        if expand:
            if expand not in allowed:
                raise HTTPException(404, "Unknown expansion")
            kind, value = expand.split(":")
            column = "e.identity_id" if kind == "Account" else "e.asset_id"
            anchor = rows[0]
            extra = db.execute(
                f"""SELECT {FIELDS} {TABLES} WHERE {column}=%s AND e.provenance=%s AND e.run_id IS NOT DISTINCT FROM %s::uuid
    AND e.occurred_at<=%s AND NOT(e.event_id=ANY(%s::uuid[])) ORDER BY e.occurred_at DESC,e.event_id DESC LIMIT %s""",
                (
                    UUID(value),
                    anchor["provenance"],
                    anchor["run_id"],
                    anchor["occurred_at"],
                    [r["event_id"] for r in rows],
                    MAX_CONTEXT + 1,
                ),
            ).fetchall()
            truncated = truncated or len(extra) > MAX_CONTEXT
            rows.extend(extra[:MAX_CONTEXT])
        return {**graph(rows), "truncated": truncated, "expandable": allowed}
