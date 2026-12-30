"""Authorized inventory reconciliation and heartbeat observations."""

from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, PastDatetime

from .auth import audit, protect, session
from .db import Connection, connect
from .ingest import insert
from .risk import snapshot, stream
from .search import scope

router = APIRouter(prefix="/api/dashboard/endpoints", dependencies=[Depends(protect)])
Ref = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._: -]{0,95}$")]
Observed = Annotated[AwareDatetime, PastDatetime]
Row = dict[str, Any]


class Inventory(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    device: Ref
    owner: Ref | None = None
    platform: Ref
    criticality: int = Field(ge=1, le=5, strict=True)
    apps: list[Ref] = Field(default_factory=list, max_length=50)
    observed_at: Observed


class Pulse(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    device: Ref
    observed_at: Observed


class Batch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    organization: UUID
    source: Ref
    inventory: list[Inventory] = Field(default_factory=list, max_length=500)
    heartbeats: list[Pulse] = Field(default_factory=list, max_length=500)


def reference(db: Connection, org: UUID, kind: str, name: str) -> UUID:
    tables = {
        "asset": ("assets", "external_id"),
        "source": ("sources", "name"),
        "owner": ("identities", "external_id"),
    }
    table, col = tables[kind]
    db.execute(
        f"INSERT INTO {table}(org_id,{col}) VALUES (%s,%s) ON CONFLICT DO NOTHING",
        (org, name),
    )
    result = db.execute(f"SELECT id FROM {table} WHERE {col}=%s", (name,)).fetchone()
    assert result
    return UUID(str(result["id"]))


@router.post("")
def load(request: Request, body: Batch) -> dict[str, int]:
    if not body.inventory and not body.heartbeats:
        raise HTTPException(422, "No observations")
    with connect() as db:
        s = session(db, request, "manage")
        org = s["org_id"]
        if org != body.organization:
            raise HTTPException(409, "Organization changed")
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(org),))
        audit(db, org, s["user_id"], "endpoints.import")
        scope(db, s)
        changed = accepted = 0
        for r in body.inventory:
            uid = reference(db, org, "asset", r.device)
            apps = sorted(set(r.apps))
            row = db.execute(
                """INSERT INTO inventory_history(org_id,asset_id,source,observed_at,platform,criticality,owner_ref,applications)
   VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                (
                    org,
                    uid,
                    body.source,
                    r.observed_at,
                    r.platform,
                    r.criticality,
                    r.owner,
                    apps,
                ),
            )
            if not row.rowcount:
                if not db.execute(
                    """SELECT 1 FROM inventory_history WHERE asset_id=%s AND source=%s AND observed_at=%s AND platform=%s AND criticality=%s AND owner_ref IS NOT DISTINCT FROM %s::text AND applications=%s::text[]""",
                    (
                        uid,
                        body.source,
                        r.observed_at,
                        r.platform,
                        r.criticality,
                        r.owner,
                        apps,
                    ),
                ).fetchone():
                    raise HTTPException(409, "Conflicting revision")
                continue
            owner = reference(db, org, "owner", r.owner) if r.owner else None
            changed += db.execute(
                """UPDATE assets SET inventory_source=%s,inventory_at=%s,platform=%s,criticality=%s,owner_id=%s,applications=%s
    WHERE id=%s AND (inventory_at IS NULL OR (inventory_at,inventory_source)<(%s,%s))""",
                (
                    body.source,
                    r.observed_at,
                    r.platform,
                    r.criticality,
                    owner,
                    apps,
                    uid,
                    r.observed_at,
                    body.source,
                ),
            ).rowcount
        if body.heartbeats:
            source = reference(db, org, "source", body.source)
            for beat in body.heartbeats:
                asset = db.execute(
                    "SELECT id FROM assets WHERE external_id=%s AND inventory_at IS NOT NULL",
                    (beat.device,),
                ).fetchone()
                if not asset:
                    raise HTTPException(422, "Register device inventory first")
                timestamp = beat.observed_at.astimezone(UTC)
                event_id = uuid5(
                    source, f"heartbeat/{asset['id']}/{timestamp.isoformat()}"
                )
                status, _ = insert(
                    db,
                    org,
                    {
                        "org_id": org,
                        "asset_id": asset["id"],
                        "source_id": source,
                        "event_id": event_id,
                        "occurred_at": timestamp,
                        "received_at": datetime.now(UTC),
                        "provenance": "authorized",
                        "category": "heartbeat",
                        "severity": 0,
                    },
                )
                accepted += int(status == "accepted")
        return {"inventory_updates": changed, "new_heartbeats": accepted}


def inventory(db: Connection, src: tuple[str, UUID | None]) -> list[Row]:
    return db.execute(
        """SELECT d.id,d.external_id AS name,d.platform,d.criticality,d.applications,d.inventory_source,i.external_id AS owner,
 p.last_seen,CASE WHEN p.last_seen IS NULL THEN 'Unknown' WHEN p.last_seen<now()-interval '10 minutes' THEN 'Stale' ELSE 'Online' END AS state
 FROM assets d LEFT JOIN identities i ON (d.org_id,d.owner_id)=(i.org_id,i.id)
 LEFT JOIN LATERAL(SELECT max(e.occurred_at) last_seen FROM events e WHERE e.asset_id=d.id AND e.org_id=d.org_id AND e.category='heartbeat'
 AND provenance=%s AND run_id IS NOT DISTINCT FROM %s::uuid) p ON true
 WHERE d.inventory_at IS NOT NULL OR p.last_seen IS NOT NULL ORDER BY p.last_seen ASC NULLS FIRST,d.external_id""",
        src,
    ).fetchall()


@router.get("")
def devices(request: Request) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        scope(db, s)
        src = stream(db)
        scores = snapshot(db, src, datetime.now(UTC))["entities"]
        rows = inventory(db, src)
        for r in rows:
            r["risk"] = scores[("Asset", r["id"])]["score"]
        return {
            "organization": s["org_id"],
            "provenance": src[0],
            "devices": rows,
            "can_import": s["role"] == "Owner",
        }


@router.get("/{uid}")
def history(uid: UUID, request: Request) -> Row:
    with connect() as db:
        scope(db, session(db, request, "investigate"))
        src = stream(db)
        if not db.execute("SELECT 1 FROM assets WHERE id=%s", (uid,)).fetchone():
            raise HTTPException(404, "Unknown asset")
        return {
            "heartbeats": db.execute(
                """SELECT e.occurred_at,s.name AS source,e.event_id FROM events e JOIN sources s ON (e.org_id,e.source_id)=(s.org_id,s.id)
  WHERE e.asset_id=%s AND e.category='heartbeat' AND e.provenance=%s AND e.run_id IS NOT DISTINCT FROM %s::uuid ORDER BY e.occurred_at DESC LIMIT 30""",
                (uid, *src),
            ).fetchall(),
            "revisions": db.execute(
                "SELECT observed_at,platform,source,owner_ref,criticality,applications FROM inventory_history WHERE asset_id=%s ORDER BY observed_at DESC,source DESC LIMIT 30",
                (uid,),
            ).fetchall(),
            "alerts": db.execute(
                """SELECT a.id,a.observed_at,a.case_id FROM alerts a JOIN rules r ON (a.org_id,a.rule_id,a.version)=(r.org_id,r.id,r.version)
  JOIN events e ON (a.org_id,a.event_id)=(e.org_id,e.event_id)
  WHERE e.asset_id=%s AND e.provenance=%s AND e.run_id IS NOT DISTINCT FROM %s::uuid AND r.definition->>'name'='missing-heartbeat' ORDER BY a.observed_at DESC LIMIT 30""",
                (uid, *src),
            ).fetchall(),
        }
