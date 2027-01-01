import asyncio
import os
from collections.abc import Awaitable, Callable
from typing import Literal

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .auth import router
from .behavior import router as behavior_router
from .cases import router as cases_router
from .cloud import router as cloud_router
from .detection import router as detection
from .endpoints import router as endpoints_router
from .evaluation import router as evaluation_router
from .governance import router as governance_router
from .graph import router as graph_router
from .ingest import router as ingestion
from .integrations import router as integrations_router
from .lab import router as lab_router
from .oidc import configure
from .operations import observe
from .operations import router as operations_router
from .reports import router as reports_router
from .risk import router as risk_router
from .sage import router as sage_router
from .search import router as search_router
from .summary import router as dashboard
from .workflows import router as workflow_router

load_dotenv()
app = FastAPI(title="Sentinel AI", version="0.1.0")


@app.middleware("http")
async def private_response(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
    return response


class Health(BaseModel):
    status: Literal["ok"] = "ok"


class Readiness(BaseModel):
    status: Literal["ready", "unavailable"]


@app.get("/health")
async def health(response: Response) -> Health:
    response.headers["Cache-Control"] = "no-store"
    return Health()


async def check_database() -> bool:
    url = os.getenv("DATABASE_URL")
    if not url:
        return False
    async with await psycopg.AsyncConnection.connect(
        url, connect_timeout=2, autocommit=True
    ) as connection:
        cursor = await connection.execute("SELECT 1")
        return await cursor.fetchone() == (1,)


@app.get("/ready", responses={503: {"model": Readiness}})
async def ready(response: Response) -> Readiness:
    response.headers["Cache-Control"] = "no-store"
    try:
        if await asyncio.wait_for(check_database(), timeout=3):
            return Readiness(status="ready")
    except (psycopg.Error, TimeoutError):
        pass
    response.status_code = 503
    return Readiness(status="unavailable")


app.include_router(router)


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        {"detail": "Invalid request fields"},
        status_code=422,
        headers={"Cache-Control": "no-store"},
    )


configure(app)
app.include_router(dashboard)
app.include_router(ingestion)
app.include_router(search_router)
app.include_router(endpoints_router)
app.include_router(lab_router)
app.include_router(cloud_router)
app.include_router(graph_router)
app.include_router(governance_router)
app.include_router(sage_router)
app.include_router(behavior_router)
app.include_router(cases_router)
app.include_router(risk_router)
app.include_router(reports_router)
app.include_router(evaluation_router)
app.include_router(detection)
app.include_router(workflow_router)
app.include_router(integrations_router)

app.include_router(operations_router)
app.middleware("http")(observe)
