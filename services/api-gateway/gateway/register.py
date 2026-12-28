"""Register synthetic references in an isolated organization as an operator."""

import argparse
from uuid import UUID

from .db import connect
from .events import tenant
from .sim import inventory


def register(org: UUID, profile: str) -> None:
    data = inventory(profile)
    with connect() as db, tenant(db, org), db.cursor() as cur:
        cur.executemany(
            "INSERT INTO identities(org_id,id,external_id,department) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            [(org, r["id"], r["name"], r["department"]) for r in data["identities"]],
        )
        cur.executemany(
            "INSERT INTO assets(org_id,id,external_id,owner_id) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            [(org, r["id"], r["name"], r["owner_id"]) for r in data["assets"]],
        )
        cur.executemany(
            "INSERT INTO sources(org_id,id,name) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING",
            [(org, r["id"], r["name"]) for r in data["sources"]],
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("org", type=UUID)
    parser.add_argument("--profile", choices=["full", "small"], default="small")
    args = parser.parse_args()
    register(args.org, args.profile)
