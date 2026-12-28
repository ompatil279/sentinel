import os
from uuid import UUID

from pydantic import EmailStr, TypeAdapter

from .auth import audit
from .db import connect


def provision(email: str, subject: str, org: UUID) -> None:
    if not subject:
        raise ValueError("Subject required")
    with connect() as db:
        user = db.execute(
            "INSERT INTO users(email,issuer,subject) VALUES (%s,%s,%s) RETURNING id",
            (
                TypeAdapter(EmailStr).validate_python(email).lower(),
                os.environ["OIDC_ISSUER"],
                subject,
            ),
        ).fetchone()
        assert user
        db.execute(
            "INSERT INTO memberships(org_id,user_id,role) VALUES (%s,%s,'Viewer')",
            (org, user["id"]),
        )
        audit(db, org, user["id"], "oidc.provisioned_by_operator")


if __name__ == "__main__":
    provision(
        input("Synthetic email > "),
        input("Provider subject > "),
        UUID(input("Organization UUID > ")),
    )
