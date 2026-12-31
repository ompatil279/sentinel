"""Private one-shot reports. The worker and interactive path share one capture."""

import csv
import io
import time
from collections import Counter
from datetime import UTC, datetime
from typing import Any, Literal, get_args
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, ConfigDict
from reportlab.pdfgen.canvas import Canvas  # type: ignore[import-untyped]

from .auth import PERMISSIONS, audit, protect, session
from .db import Connection, connect
from .evaluation import REPORT, Report
from .search import scope

router = APIRouter(prefix="/api/dashboard/reports", dependencies=[Depends(protect)])
Template = Literal[
    "executive",
    "incident",
    "evidence",
    "identity",
    "endpoint",
    "cloud",
    "ingestion",
    "compliance",
    "model",
    "sla",
]
Row = dict[str, Any]


class Job(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization: UUID
    request_id: UUID
    template: Template
    since_at: AwareDatetime | None = None
    until_at: AwareDatetime | None = None
    due_at: AwareDatetime | None = None


# Only internal field names, UUID references and measurements reach exports.
QUERIES = {
    "executive": "SELECT event_id ref,occurred_at at,'Severity '||severity metric,provenance value FROM events",
    "incident": "SELECT id ref,opened_at at,'Case status' metric,status value FROM cases",
    "evidence": "SELECT id ref,created_at at,'Evidence hold' metric,hold::text value FROM evidence",
    "identity": "SELECT event_id ref,occurred_at at,'Identity' metric,identity_id::text value FROM events WHERE identity_id IS NOT NULL",
    "endpoint": "SELECT asset_id ref,observed_at at,'Criticality' metric,criticality::text value FROM inventory_history",
    "cloud": "SELECT event_id ref,occurred_at at,change_kind metric,region value FROM cloud_activity JOIN events USING(org_id,event_id)",
    "ingestion": "SELECT event_id ref,received_at at,'Received' metric,provenance value FROM events",
    "compliance": "SELECT control_id ref,assessed_at at,'Internal verdict' metric,verdict value FROM assessments",
    "sla": "SELECT id ref,opened_at at,'Case SLA' metric,CASE WHEN coalesce(resolved_at,now())<=due_at THEN 'Within' ELSE 'Missed' END value FROM cases",
}


def allowed(role: str, template: str) -> bool:
    return ("audit" if template == "compliance" else "investigate") in PERMISSIONS[role]


def collect(db: Connection, job: Row) -> list[list[str]]:
    template = job["template"]
    if template == "model":
        report = Report.model_validate_json(REPORT.read_bytes())
        return [
            [
                f"{report.benchmark}/{i}",
                "synthetic",
                m.name,
                f"F1 {m.f1:.3f} PR-AUC {m.pr_auc:.3f}",
            ]
            for i, m in enumerate(report.models)
        ]
    rows = db.execute(
        "SELECT * FROM ("
        + QUERIES[template]
        + """) observations
    WHERE at>=coalesce(%s::timestamptz,'-infinity') AND at<coalesce(%s::timestamptz,'infinity')
    ORDER BY at DESC,ref LIMIT 5001""",
        (job["since_at"], job["until_at"]),
    ).fetchall()
    if len(rows) > 5000:
        raise HTTPException(422, "Narrow report dates to 5000 records")
    return [
        [
            str(r["ref"]),
            r["at"].astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S"),
            r["metric"],
            r["value"],
        ]
        for r in rows
    ]


def capture(db: Connection, job: Row) -> None:
    org, user = job["org_id"], job["user_id"]
    member = db.execute(
        """SELECT role,EXISTS(SELECT 1 FROM labs WHERE org_id=%s) lab FROM memberships
    WHERE org_id=%s AND user_id=%s FOR SHARE""",
        (org, org, user),
    ).fetchone()
    if not member or not allowed(member["role"], job["template"]):
        state = "revoked"
    else:
        audit(db, org, user, "report.capture." + job["template"])
        scope(db, job)
        records = collect(db, job)
        db.execute(
            """INSERT INTO report_snapshots VALUES(%s,%s,%s,now(),now()+interval '24 hours',%s,%s)""",
            (
                org,
                user,
                job["id"],
                Jsonb(records),
                member["lab"]
                or job["template"] == "model"
                or bool(
                    db.execute(
                        "SELECT 1 FROM events WHERE provenance='synthetic' LIMIT 1"
                    ).fetchone()
                ),
            ),
        )
        db.execute("RESET ROLE")
        state = "ready"
    db.execute(
        "UPDATE report_jobs SET state=%s WHERE org_id=%s AND user_id=%s AND id=%s",
        (state, org, user, job["id"]),
    )


@router.post("")
def submit(body: Job, request: Request) -> Row:
    if (body.since_at and body.until_at and body.since_at >= body.until_at) or (
        body.template == "model" and (body.since_at or body.until_at)
    ):
        raise HTTPException(422, "Invalid window")
    with connect() as db:
        s = session(db, request)
        if not allowed(s["role"], body.template) or (s["lab"] and body.due_at):
            raise HTTPException(403)
        if s["org_id"] != body.organization:
            raise HTTPException(409)
        org, user = s["org_id"], s["user_id"]
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (str(user),))
        existing = db.execute(
            "SELECT * FROM report_jobs WHERE org_id=%s AND user_id=%s AND request_id=%s",
            (org, user, body.request_id),
        ).fetchone()
        if existing:
            if any(
                existing[k] != getattr(body, k)
                for k in ["template", "since_at", "until_at"]
            ) or (body.due_at and body.due_at != existing["due_at"]):
                raise HTTPException(409)
            return {"id": existing["id"]}
        if db.execute(
            "SELECT 1 FROM report_jobs WHERE org_id=%s AND user_id=%s AND state IN ('queued','ready') OFFSET 29",
            (org, user),
        ).fetchone():
            raise HTTPException(429)
        audit(db, org, user, "report.submit." + body.template)
        job = db.execute(
            """INSERT INTO report_jobs(org_id,user_id,request_id,template,since_at,until_at,due_at)
        VALUES(%s,%s,%s,%s,%s,%s,coalesce(%s,now())) RETURNING *""",
            (
                org,
                user,
                body.request_id,
                body.template,
                body.since_at,
                body.until_at,
                body.due_at,
            ),
        ).fetchone()
        assert job
        if job["due_at"] <= datetime.now(UTC):
            capture(db, job)
        return {"id": job["id"]}


@router.get("")
def index(request: Request) -> Row:
    with connect() as db:
        s = session(db, request)
        templates = [t for t in get_args(Template) if allowed(s["role"], t)]
        if not templates:
            raise HTTPException(403)
        jobs = db.execute(
            """SELECT id,template,since_at,until_at,due_at,state FROM report_jobs
        WHERE org_id=%s AND user_id=%s AND template=ANY(%s) ORDER BY due_at DESC LIMIT 100""",
            (s["org_id"], s["user_id"], templates),
        ).fetchall()
        scope(db, s)
        details = {
            r["id"]: r
            for r in db.execute(
                "SELECT id,captured_at,expires_at,jsonb_array_length(records) total, demo, expires_at<=now() expired FROM report_snapshots"
            ).fetchall()
        }
        for j in jobs:
            j.update(details.get(j["id"], {}))
            if j.get("expired"):
                j["state"] = "expired"
        return {
            "templates": templates,
            "jobs": jobs,
            "organization": s["org_id"],
            "lab": s["lab"],
        }


def render(snapshot: Row, fmt: str) -> bytes:
    title = snapshot["template"].upper()
    stamp = snapshot["captured_at"].astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S UTC")
    mark = "DEMO / SYNTHETIC" if snapshot["demo"] else "PRIVATE"
    records = snapshot["records"]
    summary = ""
    if title == "EXECUTIVE":
        counts = Counter(row[2] for row in records)
        summary = "    ".join(
            f"S{n}   {counts[f'Severity {n}']}" for n in range(5, -1, -1)
        )
    elif title == "SLA":
        summary = (
            f"Within SLA   {sum(r[3] == 'Within' for r in records)} of {len(records)}"
        )
    columns = ["Source reference", "Time (UTC)", "Measure", "Value"]
    if fmt == "csv":
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(
            [mark, title, stamp, str(snapshot["id"]), len(records), summary]
        )
        writer.writerow(columns)
        writer.writerows(records)
        return stream.getvalue().encode()
    output = io.BytesIO()
    pdf = Canvas(output, pagesize=(842, 595), invariant=1)
    pdf.setTitle("Sentinel AI / " + title)
    pages = max(1, (len(records) + 21) // 22)
    for page in range(pages):
        pdf.setFillColorRGB(0.04, 0.09, 0.16)
        pdf.rect(0, 512, 842, 83, fill=1, stroke=0)
        pdf.setFillColorRGB(0.2, 0.86, 0.94)
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(32, 569, "SENTINEL AI    /    " + mark)
        pdf.setFillColorRGB(1, 1, 1)
        pdf.setFont("Helvetica-Bold", 21)
        pdf.drawString(32, 534, title + "    /    " + str(len(records)) + " records")
        pdf.setFont("Helvetica", 10)
        pdf.drawRightString(808, 534, stamp)
        pdf.drawRightString(808, 569, summary)
        pdf.setFillColorRGB(0.09, 0.17, 0.25)
        pdf.setFont("Helvetica-Bold", 10)
        for i, row in enumerate([columns] + records[page * 22 : (page + 1) * 22]):
            if i:
                pdf.setFont("Courier", 9)
            for x, value in zip([32, 277, 425, 561], row, strict=True):
                pdf.drawString(x, 485 - i * 19, value)
        pdf.setFont("Helvetica", 9)
        pdf.drawString(32, 26, "Snapshot   " + str(snapshot["id"]))
        pdf.drawRightString(808, 26, f"Page {page + 1} / {pages}")
        pdf.showPage()
    pdf.save()
    return output.getvalue()


@router.get("/{uid}/{fmt}")
def download(uid: UUID, fmt: Literal["csv", "pdf"], request: Request) -> Response:
    with connect() as db:
        s = session(db, request)
        job = db.execute(
            "SELECT template FROM report_jobs WHERE org_id=%s AND user_id=%s AND id=%s",
            (s["org_id"], s["user_id"], uid),
        ).fetchone()
        if not job:
            raise HTTPException(404)
        if not allowed(s["role"], job["template"]):
            raise HTTPException(403)
        audit(db, s["org_id"], s["user_id"], "report.download." + fmt)
        scope(db, s)
        snap = db.execute(
            "SELECT * FROM report_snapshots WHERE id=%s AND expires_at>now()", (uid,)
        ).fetchone()
        if not snap:
            raise HTTPException(410)
    return Response(
        render({**snap, **job}, fmt),
        media_type="application/pdf" if fmt == "pdf" else "text/csv",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'attachment; filename="sentinel-{uid}.{fmt}"',
        },
    )


def work() -> bool:
    with connect() as db:
        db.execute("""WITH gone AS (DELETE FROM report_snapshots WHERE expires_at<=now() RETURNING org_id,user_id,id)
        UPDATE report_jobs j SET state='expired' FROM gone g WHERE (g.org_id,g.user_id,g.id)=(j.org_id,j.user_id,j.id)""")
        job = db.execute(
            "SELECT * FROM report_jobs WHERE state='queued' AND due_at<=now() ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED"
        ).fetchone()
        if not job:
            return False
        try:
            with db.transaction():
                capture(db, job)
        except (HTTPException, ValueError, OSError):
            db.execute(
                "UPDATE report_jobs SET state='failed' WHERE org_id=%s AND user_id=%s AND id=%s",
                (job["org_id"], job["user_id"], job["id"]),
            )
        return True


if __name__ == "__main__":
    while True:
        if not work():
            time.sleep(15)
