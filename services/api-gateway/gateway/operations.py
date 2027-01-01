"""Low-cardinality process telemetry and tenant-specific queue health."""

import os
import secrets
import time
from collections import deque
from collections.abc import Awaitable, Callable, Sequence
from threading import Lock
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from opentelemetry.sdk.trace import ReadableSpan, TracerProvider
from opentelemetry.sdk.trace.export import (
    SimpleSpanProcessor,
    SpanExporter,
    SpanExportResult,
)
from opentelemetry.sdk.trace.sampling import ALWAYS_ON
from opentelemetry.trace import SpanKind, StatusCode
from prometheus_client import CollectorRegistry, Histogram, generate_latest

from .auth import audit, protect, session
from .db import connect
from .search import scope

router = APIRouter()
registry = CollectorRegistry()
latency = Histogram(
    "sentinel_request_seconds",
    "Gateway response headers",
    ["route", "code"],
    registry=registry,
)
recent: deque[dict[str, Any]] = deque(maxlen=128)
lock = Lock()


class LocalExporter(SpanExporter):
    def export(self, spans: Sequence[ReadableSpan]) -> SpanExportResult:
        with lock:
            for span in spans:
                if span.context and span.end_time and span.start_time:
                    recent.append(
                        {
                            "trace": f"{span.context.trace_id:032x}",
                            "route": span.name,
                            "ms": round((span.end_time - span.start_time) / 1e6, 2),
                            "code": (span.attributes or {}).get(
                                "http.response.status_code"
                            ),
                        }
                    )
        return SpanExportResult.SUCCESS


provider = TracerProvider(sampler=ALWAYS_ON)  # Bounded local diagnostics only.
provider.add_span_processor(SimpleSpanProcessor(LocalExporter()))
tracer = provider.get_tracer("sentinel.gateway")


async def observe(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    start = time.perf_counter()
    status = 500
    with tracer.start_as_current_span(
        "unmatched",
        kind=SpanKind.SERVER,
        record_exception=False,
        set_status_on_exception=False,
    ) as span:
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["X-Trace-ID"] = f"{span.get_span_context().trace_id:032x}"
            return response
        finally:
            route = getattr(request.scope.get("route"), "path", "unmatched")
            span.update_name(route)
            span.set_attribute("http.response.status_code", status)
            if status >= 500:
                span.set_status(StatusCode.ERROR)
            latency.labels(route, str(status)).observe(time.perf_counter() - start)


def operator(request: Request) -> None:
    key = os.getenv("METRICS_TOKEN", "")
    if len(key) < 32 or not secrets.compare_digest(
        request.headers.get("authorization", "").encode(), ("Bearer " + key).encode()
    ):
        raise HTTPException(403, "Operator access required")


@router.get("/metrics", dependencies=[Depends(operator)])
def metrics() -> Response:
    return Response(
        generate_latest(registry),
        media_type="text/plain; version=0.0.4",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/traces", dependencies=[Depends(operator)])
def traces(response: Response) -> list[dict[str, Any]]:
    response.headers["Cache-Control"] = "no-store"
    with lock:
        return list(reversed(recent))


@router.get("/api/dashboard/operations", dependencies=[Depends(protect)])
def health(request: Request) -> dict[str, Any]:
    with connect() as db:
        user = session(db, request, "audit")
        if user["role"] not in ("Owner", "Admin") or user["lab"]:
            raise HTTPException(403, "Administrator required")
        org = user["org_id"]
        audit(db, org, user["user_id"], "operations.inspect")
        scope(db, user)
        queue = db.execute(
            """SELECT count(*) FILTER(WHERE attempts<5) AS pending,
          count(*) FILTER(WHERE attempts>=5) AS stalled,
          min(created_at) AS oldest, now() AS checked
          FROM event_outbox WHERE org_id=%s AND delivered_at IS NULL""",
            (org,),
        ).fetchone()
        assert queue
        history = db.execute(
            """WITH hourly AS (
            SELECT date_trunc('hour',created_at) AS bucket,count(*) AS total,
            count(delivered_at) AS delivered FROM event_outbox
            WHERE org_id=%s AND created_at>=date_trunc('hour',now())-interval '11 hours'
            GROUP BY 1)
            SELECT bucket,coalesce(total,0) AS total,coalesce(delivered,0) AS delivered
            FROM generate_series(date_trunc('hour',now())-interval '11 hours',
            date_trunc('hour',now()),interval '1 hour') AS periods(bucket)
            LEFT JOIN hourly USING(bucket) ORDER BY bucket""",
            (org,),
        ).fetchall()
        return dict(**queue, history=history)
