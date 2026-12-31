import os
from typing import Any

from authlib.integrations.base_client import OAuthError
from authlib.integrations.starlette_client import OAuth
from fastapi import FastAPI, HTTPException, Request
from httpx import HTTPError
from joserfc.errors import JoseError
from starlette.concurrency import run_in_threadpool
from starlette.middleware.sessions import SessionMiddleware
from starlette.responses import RedirectResponse

from .auth import ORIGIN, audit, issue
from .db import connect


def establish(
    claims: dict[str, Any], issuer: str, required_acr: str
) -> RedirectResponse:
    subject = claims.get("sub")
    if (
        not isinstance(subject, str)
        or not subject
        or claims.get("iss") != issuer
        or claims.get("acr") != required_acr
    ):
        raise HTTPException(403, "Provider assurance required")
    with connect() as db:
        user = db.execute(
            """SELECT u.id,m.org_id FROM users u JOIN memberships m ON u.id=m.user_id
         WHERE issuer=%s AND subject=%s AND password_hash IS NULL ORDER BY role,m.org_id LIMIT 1""",
            (issuer, subject),
        ).fetchone()
        if not user:
            raise HTTPException(403, "No provisioned membership")
        response = RedirectResponse(
            ORIGIN + "/account",
            status_code=303,
            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
        )
        issue(db, response, user["id"], user["org_id"], assured=True)
        audit(db, user["org_id"], user["id"], "oidc.assurance_verified")
        return response


def configure(app: FastAPI) -> None:
    issuer = os.environ.get("OIDC_ISSUER", "")

    @app.get("/api/auth/provider")
    def provider() -> dict[str, bool]:
        return {"enabled": bool(issuer)}

    if not issuer:
        if os.getenv("SENTINEL_SSO_ONLY") == "1":
            raise RuntimeError("SSO requires a configured issuer")
        return
    acr = os.environ["OIDC_MFA_ACR"]
    secret = os.environ["OIDC_STATE_SECRET"]
    if not issuer.startswith("https://") or not acr.strip() or len(secret) < 32:
        raise RuntimeError("Invalid OIDC configuration")
    app.add_middleware(
        SessionMiddleware,
        secret_key=secret,
        session_cookie="__Host-sentinel-state",
        max_age=300,
        https_only=True,
        same_site="lax",
    )
    oauth = OAuth()
    client = oauth.register(
        name="identity",
        client_id=os.environ["OIDC_CLIENT_ID"],
        client_secret=os.environ["OIDC_CLIENT_SECRET"],
        server_metadata_url=issuer.rstrip("/") + "/.well-known/openid-configuration",
        client_kwargs={"scope": "openid", "code_challenge_method": "S256"},
    )

    @app.get("/api/auth/oidc")
    async def start(request: Request) -> RedirectResponse:
        result: RedirectResponse = await client.authorize_redirect(
            request, ORIGIN + "/api/auth/oidc/callback", acr_values=acr
        )
        return result

    @app.get("/api/auth/oidc/callback")
    async def callback(request: Request) -> RedirectResponse:
        try:
            token = await client.authorize_access_token(request)
            if not token.get("id_token") or not token.get("userinfo"):
                raise ValueError
            claims = dict(token["userinfo"])
        except (ValueError, OAuthError, HTTPError, JoseError):
            raise HTTPException(401, "Provider sign-in failed") from None
        return await run_in_threadpool(establish, claims, issuer, acr)
