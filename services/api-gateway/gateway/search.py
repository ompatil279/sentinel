import csv
import io
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from .auth import audit, protect, session
from .db import Connection, connect

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: AwareDatetime | None = None
    end: AwareDatetime | None = None
    q: str = Field(default="", max_length=160)
    source: str = Field(default="", max_length=120)
    asset: str = Field(default="", max_length=120)
    identity: str = Field(default="", max_length=120)
    category: str = Field(default="", max_length=80)
    severity: int | None = Field(default=None, ge=0, le=5)


class Cursor(BaseModel):
    occurred_at: AwareDatetime
    event_id: UUID


class Search(BaseModel):
    filters: Filters
    cursor: Cursor | None = None


class View(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    filters: Filters
    shared: bool = False


def scope(db: Connection, s: dict[str, Any]) -> None:
    db.execute("SET LOCAL ROLE sentinel_telemetry")
    db.execute(
        "SELECT set_config('sentinel.org_id',%s,true),set_config('sentinel.user_id',%s,true)",
        (str(s["org_id"]), str(s["user_id"])),
    )


def query(
    db: Connection, f: Filters, after: Cursor | None, limit: int
) -> list[dict[str, Any]]:
    if f.start and f.end and f.start >= f.end:
        raise HTTPException(422, "Invalid time window")
    clauses = [sql.SQL("TRUE")]
    args: list[Any] = []
    for template, val in [
        ("e.occurred_at >= %s", f.start),
        ("e.occurred_at < %s", f.end),
        ("s.name = %s", f.source),
        ("a.external_id = %s", f.asset),
        ("i.external_id = %s", f.identity),
        ("e.category = %s", f.category),
        ("e.severity = %s", f.severity),
    ]:
        if val is not None and val != "":
            clauses.append(sql.SQL(template))
            args.append(val)
    if f.q.strip():
        clauses.append(
            sql.SQL("""(to_tsvector('simple',e.category || ' ' || e.payload::text) @@ plainto_tsquery('simple',%s)
  OR lower(a.external_id)=lower(%s) OR lower(i.external_id)=lower(%s) OR lower(s.name)=lower(%s) OR e.event_id::text=%s)""")
        )
        args.extend([f.q.strip()] * 5)
    if after:
        clauses.append(sql.SQL("(e.occurred_at,e.event_id)<(%s,%s)"))
        args.extend([after.occurred_at, after.event_id])
    args.append(limit)
    statement = sql.SQL("""SELECT e.event_id,e.occurred_at,e.category,e.severity,s.name AS source,a.external_id AS asset,i.external_id AS identity,e.provenance
 FROM events e JOIN sources s ON e.org_id=s.org_id AND e.source_id=s.id
 LEFT JOIN assets a ON e.org_id=a.org_id AND e.asset_id=a.id
 LEFT JOIN identities i ON e.org_id=i.org_id AND e.identity_id=i.id
 WHERE {} ORDER BY e.occurred_at DESC,e.event_id DESC LIMIT %s""").format(
        sql.SQL(" AND ").join(clauses)
    )
    return db.execute(statement, args).fetchall()


@router.post("/search")
def search(request: Request, body: Search) -> dict[str, Any]:
    with connect() as db:
        scope(db, session(db, request))
        rows = query(db, body.filters, body.cursor, 51)
        return {
            "items": rows[:50],
            "next": Cursor(**rows[49]) if len(rows) > 50 else None,
        }


def safe(value: Any) -> str:
    text = str(value if value is not None else "")
    if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(
        ("\r", "\n", "\t")
    ):
        return "'" + text
    return text


@router.post("/export")
def export(request: Request, body: Filters) -> Response:
    with connect() as db:
        s = session(db, request, "investigate")
        audit(db, s["org_id"], s["user_id"], "events.csv")
        scope(db, s)
        rows = query(db, body, None, 1001)
        output = io.StringIO()
        writer = csv.writer(output)
        keys = [
            "event_id",
            "occurred_at",
            "category",
            "severity",
            "source",
            "asset",
            "identity",
            "provenance",
        ]
        writer.writerow(keys)
        for row in rows[:1000]:
            writer.writerow([safe(row[k]) for k in keys])
        return Response(
            output.getvalue(),
            media_type="text/csv",
            headers={
                "Cache-Control": "no-store",
                "X-Truncated": str(len(rows) > 1000).lower(),
                "Content-Disposition": "attachment; filename=events.csv",
            },
        )


@router.get("/views")
def views(request: Request) -> list[dict[str, Any]]:
    with connect() as db:
        scope(db, session(db, request))
        return db.execute(
            "SELECT id,name,filters,shared FROM saved_views ORDER BY name,id"
        ).fetchall()


@router.post("/views")
def save(request: Request, body: View) -> None:
    with connect() as db:
        s = session(db, request, "investigate" if body.shared else "summary:read")
        if not body.name.strip():
            raise HTTPException(422, "Name required")
        if body.shared:
            audit(db, s["org_id"], s["user_id"], "views.shared")
        scope(db, s)
        db.execute(
            "INSERT INTO saved_views(org_id,user_id,name,filters,shared) VALUES (%s,%s,%s,%s,%s)",
            (
                s["org_id"],
                s["user_id"],
                body.name.strip(),
                Jsonb(body.filters.model_dump(mode="json", exclude_none=True)),
                body.shared,
            ),
        )
