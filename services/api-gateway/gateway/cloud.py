"""Read only approved CloudTrail files. Never contact AWS or retain request bodies."""

from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .auth import audit, protect, session
from .db import connect
from .endpoints import Observed, reference
from .ingest import insert
from .search import scope

router = APIRouter(prefix="/api/dashboard/cloud", dependencies=[Depends(protect)])
Region = Annotated[str, Field(pattern=r"^[a-z]{2}(-[a-z]{2,12}){1,3}-[0-9]{1,2}$")]
Account = Annotated[str, Field(pattern=r"^[0-9]{12}$")]
Row = dict[str, Any]


class Batch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization: UUID
    account: Account
    alias: str = Field(pattern=r"^[a-z][a-z0-9-]{1,29}$")
    regions: list[Region] = Field(min_length=1, max_length=40)
    unapproved: set[UUID] = Field(default_factory=set, max_length=500)
    Records: list[Any] = Field(min_length=1, max_length=500)


class Resource(BaseModel):
    ARN: str = Field(min_length=1, max_length=2048)


class Record(BaseModel):
    eventID: UUID
    eventTime: Observed
    recipientAccountId: Account
    awsRegion: Region
    eventName: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9]{1,79}$")
    eventSource: str = Field(pattern=r"^[a-z0-9-]{1,48}\.amazonaws\.com(\.cn)?$")
    userIdentity: Row = Field(default_factory=dict)
    resources: list[Resource] = Field(default_factory=list, max_length=64)
    readOnly: bool | None = Field(default=None, strict=True)
    errorCode: str | None = None

    def kind(self) -> str:
        if self.errorCode:
            return "Failed"
        if self.readOnly:
            return "Read"
        if self.eventSource.startswith(("iam.", "organizations.", "sso.")) and (
            self.readOnly is False
            or self.eventName.startswith(
                (
                    "Create",
                    "Delete",
                    "Put",
                    "Attach",
                    "Detach",
                    "Update",
                    "Add",
                    "Remove",
                    "Set",
                )
            )
        ):
            return "Admin"
        return "Write" if self.readOnly is False else "Unknown"


@router.post("")
def load(body: Batch, request: Request) -> Row:
    accepted = duplicates = 0
    rejected = []
    seen = set()
    with connect() as db:
        s = session(db, request, "manage")
        org = s["org_id"]
        if body.organization != org:
            raise HTTPException(409, "Organization changed")
        key = uuid5(org, "cloudtrail:" + body.account)
        regions = sorted(set(body.regions))
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(org),))
        audit(db, org, s["user_id"], "cloud.import")
        scope(db, s)
        db.execute(
            "INSERT INTO cloud_accounts VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            (org, key, body.alias, regions),
        )
        if not db.execute(
            "SELECT 1 FROM cloud_accounts WHERE account_key=%s AND alias=%s AND regions=%s::text[]",
            (key, body.alias, regions),
        ).fetchone():
            raise HTTPException(409, "Account mapping conflict")
        source = reference(db, org, "source", "CloudTrail:" + body.alias)
        for i, item in enumerate(body.Records):
            try:
                r = Record.model_validate(item)
            except ValidationError:
                rejected.append(i)
                continue
            if r.recipientAccountId != body.account:
                raise HTTPException(409, "Mixed accounts")
            eid = uuid5(key, str(r.eventID))
            principal = next(
                (
                    v
                    for k in ("principalId", "arn", "userName")
                    if isinstance(v := r.userIdentity.get(k), str) and v.strip()
                ),
                None,
            )
            identity = (
                reference(
                    db, org, "owner", "aws-" + uuid5(key, "actor:" + principal).hex
                )
                if principal
                else None
            )
            resources = sorted(
                {"res-" + uuid5(key, "resource:" + a.ARN).hex for a in r.resources}
            )
            denied = r.eventID in body.unapproved
            kind = r.kind()
            if denied and kind != "Admin":
                raise HTTPException(422, "Invalid decision")
            seen.add(r.eventID)
            values = (
                key,
                r.eventID,
                r.eventName,
                r.eventSource,
                r.awsRegion,
                resources,
                kind,
                denied,
            )
            result, _ = insert(
                db,
                org,
                {
                    "org_id": org,
                    "event_id": eid,
                    "source_id": source,
                    "occurred_at": r.eventTime,
                    "received_at": datetime.now(UTC),
                    "identity_id": identity,
                    "severity": 4
                    if denied
                    else 2
                    if kind == "Admin" or r.awsRegion not in regions
                    else 1,
                    "category": "admin_change" if kind == "Admin" else "request",
                    "provenance": "authorized",
                    "payload": {"approved": False} if denied else {},
                },
            )
            if result == "duplicate":
                existing = db.execute(
                    """SELECT c.account_key,c.original_id,c.operation,c.service,c.region,c.resources,c.change_kind,c.unapproved,e.identity_id,e.occurred_at
                FROM cloud_activity c JOIN events e USING(org_id,event_id) WHERE c.event_id=%s""",
                    (eid,),
                ).fetchone()
                if not existing or tuple(existing.values()) != (
                    *values,
                    identity,
                    r.eventTime,
                ):
                    raise HTTPException(409, "Changed event")
                duplicates += 1
            else:
                db.execute(
                    "INSERT INTO cloud_activity VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (org, eid, *values),
                )
                accepted += 1
        if not seen or body.unapproved - seen:
            raise HTTPException(422, "No usable records or invalid decision")
    return {"accepted": accepted, "duplicates": duplicates, "rejected": rejected}


@router.get("")
def activity(
    request: Request,
    resource: str | None = Query(None, pattern="^res-[a-f0-9]{32}$"),
    offset: int = Query(0, ge=0),
) -> Row:
    with connect() as db:
        s = session(db, request, "investigate")
        scope(db, s)
        feeds = db.execute("""SELECT alias,regions,max(occurred_at) latest,max(received_at) received,
          max(occurred_at)<now()-interval '1 hour' stale
          FROM cloud_accounts JOIN cloud_activity USING(org_id,account_key)
          JOIN events USING(org_id,event_id) GROUP BY alias,regions ORDER BY alias""").fetchall()
        rows = db.execute(
            """SELECT c.event_id,c.original_id,c.operation,c.service,c.resources,c.change_kind,c.unapproved,c.region,
          a.alias,NOT(c.region=ANY(a.regions)) unusual,e.occurred_at,e.received_at,i.external_id actor,
          (SELECT case_id FROM alerts WHERE event_id=c.event_id AND case_id IS NOT NULL ORDER BY created_at DESC LIMIT 1) case_id
          FROM cloud_activity c JOIN cloud_accounts a USING(org_id,account_key)
          JOIN events e USING(org_id,event_id) LEFT JOIN identities i ON (i.org_id,i.id)=(e.org_id,e.identity_id)
          WHERE (%s::text IS NULL OR c.resources @> ARRAY[%s]::text[])
          ORDER BY e.occurred_at DESC,c.event_id LIMIT 101 OFFSET %s""",
            (resource, resource, offset),
        ).fetchall()
        return {
            "organization": s["org_id"],
            "can_import": s["role"] == "Owner",
            "feeds": feeds,
            "events": rows[:100],
            "more": len(rows) > 100,
        }
