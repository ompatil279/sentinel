import hashlib
import os
import secrets
from typing import Any, Literal
from uuid import UUID

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr
from starlette.requests import HTTPConnection

from .db import Connection, connect

ORIGIN = os.getenv("DASHBOARD_ORIGIN", "http://127.0.0.1:3000")
COOKIE = "__Host-sentinel"
CSRF = "__Host-sentinel-csrf"
ph = PasswordHasher()
DUMMY = ph.hash(secrets.token_urlsafe(32))
READ = {"summary:read"}
PERMISSIONS = {
    "Owner": READ | {"invite", "audit", "investigate", "manage"},
    "Admin": READ | {"invite", "audit", "investigate"},
    "Analyst": READ | {"investigate"},
    "Auditor": READ | {"audit"},
    "Viewer": READ,
}


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def protect(request: Request, response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    if request.method == "GET":
        return
    token = request.cookies.get(CSRF, "")
    if (
        not token
        or request.headers.get("origin") != ORIGIN
        or not secrets.compare_digest(
            token.encode(), request.headers.get("x-csrf-token", "").encode()
        )
    ):
        raise HTTPException(403, "Refresh and try again")


router = APIRouter(prefix="/api/auth", dependencies=[Depends(protect)])


class Credentials(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=12, max_length=256)


class Acceptance(Credentials):
    token: SecretStr = Field(max_length=128)


class Invitation(BaseModel):
    email: EmailStr
    role: Literal["Admin", "Analyst", "Auditor", "Viewer"]


class Switch(BaseModel):
    organization: UUID


def audit(db: Connection, org: UUID, user: UUID, action: str) -> None:
    db.execute(
        "INSERT INTO audit_logs(org_id,actor,action) VALUES (%s,%s,%s)",
        (org, user, action),
    )


def session(
    db: Connection, request: HTTPConnection, permission: str = "summary:read"
) -> dict[str, Any]:
    row = db.execute(
        """SELECT s.org_id,s.user_id,m.role,s.digest,s.assured,EXISTS(SELECT 1 FROM labs l WHERE l.org_id=s.org_id) AS lab FROM sessions s
 JOIN memberships m USING(org_id,user_id)
 WHERE digest=%s AND revoked_at IS NULL AND expires_at>now() FOR UPDATE OF s,m""",
        (digest(request.cookies.get(COOKIE, "")),),
    ).fetchone()
    if not row:
        raise HTTPException(401, "Sign in required")
    if os.getenv("SENTINEL_SSO_ONLY") == "1" and not row["assured"] and not row["lab"]:
        raise HTTPException(401, "Provider sign-in required")
    if row["lab"] and request.scope.get("method", "GET") != "GET":
        path = request.url.path
        if path not in {
            "/api/dashboard/lab",
            "/api/dashboard/reports",
            "/api/dashboard/sage",
            "/api/auth/logout",
        } and not path.startswith("/api/dashboard/cases/triage/"):
            raise HTTPException(403, "Demo action disabled")
    if permission not in PERMISSIONS[row["role"]]:
        raise HTTPException(403, "Permission denied")
    return row


def issue(
    db: Connection, response: Response, user: UUID, org: UUID, *, assured: bool = False
) -> None:
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions(digest,org_id,user_id,expires_at,assured) VALUES (%s,%s,%s,now()+interval '8 hours',%s)",
        (digest(token), org, user, assured),
    )
    response.set_cookie(
        COOKIE, token, max_age=28800, secure=True, httponly=True, samesite="lax"
    )
    audit(db, org, user, "session.created")


def verify(stored: str | None, password: SecretStr) -> None:
    try:
        ph.verify(stored or DUMMY, password.get_secret_value())
    except VerificationError:
        raise HTTPException(401, "Invalid credentials") from None
    if not stored:
        raise HTTPException(401, "Invalid credentials")


@router.get("/challenge")
def challenge(request: Request, response: Response) -> dict[str, str]:
    token = request.cookies.get(CSRF) or secrets.token_urlsafe(32)
    response.set_cookie(CSRF, token, secure=True, httponly=True, samesite="strict")
    return {"csrf": token}


@router.post("/login")
def login(body: Credentials, response: Response) -> None:
    if os.getenv("SENTINEL_SSO_ONLY") == "1":
        raise HTTPException(403, "Use provisioned SSO accounts")
    with connect() as db:
        user = db.execute(
            """SELECT u.id,password_hash,m.org_id FROM users u JOIN memberships m ON u.id=m.user_id
   WHERE email=%s ORDER BY m.role,m.org_id LIMIT 1""",
            (body.email.lower(),),
        ).fetchone()
        verify(user["password_hash"] if user else None, body.password)
        assert user
        issue(db, response, user["id"], user["org_id"])


@router.get("/me")
def me(request: Request) -> dict[str, Any]:
    with connect() as db:
        s = session(db, request)
        orgs = db.execute(
            """SELECT o.id,o.name,m.role FROM organizations o JOIN memberships m ON o.id=m.org_id
    WHERE m.user_id=%s ORDER BY o.name""",
            (s["user_id"],),
        ).fetchall()
        return {
            "user": s["user_id"],
            "active": s["org_id"],
            "organizations": orgs,
            "permissions": sorted(PERMISSIONS[s["role"]]),
        }


@router.post("/switch")
def switch(body: Switch, request: Request, response: Response) -> None:
    with connect() as db:
        s = session(db, request)
        if not db.execute(
            "SELECT 1 FROM memberships WHERE user_id=%s AND org_id=%s FOR UPDATE",
            (s["user_id"], body.organization),
        ).fetchone():
            raise HTTPException(403, "Permission denied")
        db.execute(
            "UPDATE sessions SET revoked_at=now() WHERE digest=%s", (s["digest"],)
        )
        audit(db, s["org_id"], s["user_id"], "organization.left")
        issue(db, response, s["user_id"], body.organization, assured=s["assured"])


@router.post("/logout")
def logout(request: Request, response: Response) -> None:
    with connect() as db:
        s = session(db, request)
        db.execute(
            "UPDATE sessions SET revoked_at=now() WHERE digest=%s", (s["digest"],)
        )
        audit(db, s["org_id"], s["user_id"], "session.revoked")
    response.delete_cookie(COOKIE, secure=True, httponly=True)


@router.post("/invite")
def invite(body: Invitation, request: Request) -> dict[str, str]:
    if os.getenv("SENTINEL_SSO_ONLY") == "1":
        raise HTTPException(403, "Use provisioned SSO accounts")
    with connect() as db:
        s = session(db, request, "invite")
        if body.role == "Admin" and s["role"] != "Owner":
            raise HTTPException(403, "Owner required")
        token = secrets.token_urlsafe(32)
        db.execute(
            """INSERT INTO invitations(digest,org_id,invited_by,email,role,expires_at)
  VALUES (%s,%s,%s,%s,%s,now()+interval '24 hours')""",
            (digest(token), s["org_id"], s["user_id"], body.email.lower(), body.role),
        )
        audit(db, s["org_id"], s["user_id"], "invite.created." + body.role)
        return {"token": token}


@router.post("/accept")
def accept(body: Acceptance, response: Response) -> None:
    if os.getenv("SENTINEL_SSO_ONLY") == "1":
        raise HTTPException(403, "Use provisioned SSO accounts")
    email = body.email.lower()
    with connect() as db:
        invite = db.execute(
            """UPDATE invitations i SET accepted_at=now() FROM memberships m
   WHERE i.digest=%s AND i.email=%s AND i.accepted_at IS NULL AND i.expires_at>now()
   AND m.org_id=i.org_id AND m.user_id=i.invited_by
   AND (m.role='Owner' OR (m.role='Admin' AND i.role<>'Admin'))
   RETURNING i.org_id,i.role""",
            (digest(body.token.get_secret_value()), email),
        ).fetchone()
        if not invite:
            raise HTTPException(400, "Invalid or expired invitation")
        user = db.execute(
            "SELECT id,password_hash FROM users WHERE email=%s FOR UPDATE", (email,)
        ).fetchone()
        if user:
            verify(user["password_hash"], body.password)
        else:
            user = db.execute(
                "INSERT INTO users(email,password_hash) VALUES (%s,%s) ON CONFLICT DO NOTHING RETURNING id",
                (email, ph.hash(body.password.get_secret_value())),
            ).fetchone()
            if not user:
                raise HTTPException(409, "Retry acceptance")
        org = invite["org_id"]
        if not db.execute(
            "INSERT INTO memberships(org_id,user_id,role) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING RETURNING role",
            (org, user["id"], invite["role"]),
        ).fetchone():
            raise HTTPException(409, "Already a member")
        audit(db, org, user["id"], "invite.accepted")
        issue(db, response, user["id"], org)
