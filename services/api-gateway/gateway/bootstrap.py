from getpass import getpass

from pydantic import SecretStr

from .auth import Credentials, audit, ph
from .db import connect


def create(name: str, account: Credentials) -> None:
    with connect() as db:
        org = db.execute(
            "INSERT INTO organizations(name) VALUES (%s) RETURNING id", (name,)
        ).fetchone()
        user = db.execute(
            "INSERT INTO users(email,password_hash) VALUES (%s,%s) RETURNING id",
            (account.email.lower(), ph.hash(account.password.get_secret_value())),
        ).fetchone()
        assert org and user
        db.execute(
            "INSERT INTO memberships(org_id,user_id,role) VALUES (%s,%s,'Owner')",
            (org["id"], user["id"]),
        )
        audit(db, org["id"], user["id"], "organization.created")


if __name__ == "__main__":
    create(
        input("Organization name > "),
        Credentials(
            email=input("Owner email > "),
            password=SecretStr(getpass("Password (12+ characters) > ")),
        ),
    )
