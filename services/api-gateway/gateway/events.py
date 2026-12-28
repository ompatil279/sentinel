from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from .db import Connection


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal[1] = 1
    org_id: UUID
    event_id: UUID
    source_id: UUID
    occurred_at: AwareDatetime
    received_at: AwareDatetime
    identity_id: UUID | None = None
    asset_id: UUID | None = None
    severity: int = Field(ge=0, le=5, strict=True)
    category: str = Field(min_length=1, max_length=100)
    provenance: Literal["synthetic", "authorized"]
    run_id: UUID | None = None
    payload: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def require_run(self) -> "Event":
        if self.provenance == "synthetic" and self.run_id is None:
            raise ValueError("Synthetic records require a run ID")
        return self


@contextmanager
def tenant(db: Connection, organization: UUID) -> Iterator[Connection]:
    """Use only an idle connection and a server-authorized organization."""
    if db.info.transaction_status != 0:
        raise RuntimeError("Tenant scope requires an idle connection")
    with db.transaction():
        db.execute("SET LOCAL ROLE sentinel_telemetry")
        db.execute("SELECT set_config('sentinel.org_id',%s,true)", (str(organization),))
        yield db
