"""Seeded, isolated NovaTech fixture writer. No network or database access."""

import argparse
import hashlib
import json
import random
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from itertools import batched
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_DNS, UUID, uuid5
from zoneinfo import ZoneInfo

from .events import Event

PUNE = ZoneInfo("Asia/Kolkata")
START = datetime(2026, 1, 1, tzinfo=PUNE)
OFFICES = (
    "Pune",
    "Mumbai",
    "Delhi",
    "Chennai",
    "Hyderabad",
    "Kochi",
    "Bengaluru",
    "Ahmedabad",
)
PROFILES = {
    "small": (1200, 48, 120, 3, 5, 7),
    "full": (1000000, 1000, 1250, 50, 25, 90),
}
ORG = uuid5(NAMESPACE_DNS, "novatech.example.invalid")
SOURCES = ("authentication", "endpoint", "cloud", "network", "application")


def key(name: str) -> UUID:
    return uuid5(ORG, name)


def inventory(profile: str) -> dict[str, Any]:
    _, employees, devices, servers, apps, _ = PROFILES[profile]
    people = [
        {
            "id": str(key(f"user{i}")),
            "name": f"Employee-{i:03}",
            "department": f"Department-{(i - 1) % 12 + 1:02}",
            "office": OFFICES[(i - 24) % 8],
        }
        for i in range(1, employees + 1)
    ]
    assets: list[dict[str, str | None]] = [
        {
            "id": str(key(f"asset{i}")),
            "name": f"LAPTOP-{i:03}",
            "owner_id": people[(i - 81) % employees]["id"],
        }
        for i in range(1, devices + 1)
    ]
    for kind, count in (("SERVER", servers), ("APP", apps)):
        assets.extend(
            {"name": f"{kind}-{i:03}", "id": str(key(f"{kind}{i}")), "owner_id": None}
            for i in range(1, count + 1)
        )
    return {
        "org_id": str(ORG),
        "identities": people,
        "assets": assets,
        "sources": [{"id": str(key(s)), "name": s} for s in SOURCES],
    }


def history(
    profile: str, seed: int, items: dict[str, Any]
) -> Iterator[tuple[Event, str]]:
    count, _, devices, servers, apps, days = PROFILES[profile]
    rng = random.Random(seed)
    run = key(f"{profile}/{seed}")
    people = {p["id"]: p for p in items["identities"]}
    ids = [UUID(a["id"]) for a in items["assets"]]
    users = [UUID(a["owner_id"]) for a in items["assets"][:devices]]
    sources = [UUID(s["id"]) for s in items["sources"]]
    for day in range(days):
        n = count // days + int(day < count % days)
        # On the final weekday reserve the Pune sequence, ordered with normal traffic.
        inject = day == days - 1
        rows = [
            (rng.randrange(9 * 3600, 18 * 3600), 0)
            for _ in range(n - (3 if inject else 0))
        ]
        if inject:
            rows.extend(
                [(9 * 3600 + 240, 1), (18 * 3600 + 720, 2), (23 * 3600 + 2820, 3)]
            )
        for index, (second, stage) in enumerate(sorted(rows)):
            device = 103 if stage else rng.randrange(devices)
            user = users[device]
            source = 0 if stage else rng.randrange(len(sources))
            category = ("sign_in", "heartbeat", "app_access", "transfer", "request")[
                source
            ]
            if stage == 2:
                category = "sign_out"
            payload: dict[str, Any] = {"office": people[str(user)]["office"]}
            if source == 2:
                payload["app_id"] = str(ids[devices + servers + rng.randrange(apps)])
            if source == 3:
                payload["bytes"] = rng.randint(512, 1000000)
            if source == 4:
                payload["server_id"] = str(ids[devices + rng.randrange(servers)])
            occurred = (START + timedelta(days=day, seconds=second)).astimezone(UTC)
            yield (
                Event(
                    org_id=ORG,
                    event_id=uuid5(run, f"{day}/{index}"),
                    source_id=sources[source],
                    occurred_at=occurred,
                    received_at=occurred + timedelta(milliseconds=rng.randint(5, 3000)),
                    asset_id=ids[device],
                    identity_id=user,
                    category=category,
                    severity=1,
                    provenance="synthetic",
                    run_id=run,
                    payload=payload,
                ),
                ("after_hours" if stage == 3 else "normal"),
            )


def generate(profile: str, seed: int, directory: Path, batch: int = 1000) -> str:
    if not 1 <= batch <= 10000:
        raise ValueError("Batch size must be between 1 and 10000")
    directory.mkdir(parents=True, exist_ok=False)
    items = inventory(profile)
    (directory / "inventory.json").write_text(json.dumps(items, sort_keys=True))
    checksum = hashlib.sha256()
    count = 0
    with (
        (directory / "events.jsonl").open("wb") as events,
        (directory / "labels.csv").open("w", newline="") as labels,
    ):
        labels.write("event_id,expected\n")
        for rows in batched(history(profile, seed, items), batch):
            block = b"".join(e.model_dump_json().encode() + b"\n" for e, _ in rows)
            events.write(block)
            checksum.update(block)
            labels.writelines(f"{e.event_id},{label}\n" for e, label in rows)
            count += len(rows)
    if count != PROFILES[profile][0]:
        raise RuntimeError("Incomplete profile")
    manifest = {
        "seed": seed,
        "profile": profile,
        "events": count,
        "events_sha256": checksum.hexdigest(),
    }
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2))
    return checksum.hexdigest()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", choices=PROFILES, default="small")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--batch", type=int, default=1000)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    print(generate(args.profile, args.seed, args.output, args.batch))
