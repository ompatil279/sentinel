"""Optional synthetic evaluation snapshot. Detection never imports model runtimes."""

from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, FiniteFloat, ValidationError, model_validator

from .auth import protect, session
from .db import connect

router = APIRouter(prefix="/api/dashboard", dependencies=[Depends(protect)])
REPORT = Path(__file__).with_suffix(".json")
Rate = Annotated[FiniteFloat, Field(ge=0, le=1)]
Count = Annotated[int, Field(ge=0)]


class Result(BaseModel):
    name: Literal[
        "Logistic regression",
        "Random Forest",
        "XGBoost",
        "Isolation Forest",
        "PyTorch autoencoder",
    ]
    precision: Rate
    recall: Rate
    f1: Rate
    pr_auc: Rate
    fpr: Rate
    fnr: Rate
    threshold: FiniteFloat
    latency: FiniteFloat = Field(ge=0)
    daily: FiniteFloat = Field(ge=0)
    tp: Count
    tn: Count
    fp: Count
    fn: Count


class Report(BaseModel):
    synthetic: Literal[True]
    seed: int
    benchmark: Literal["session-v1"]
    features: list[str]
    versions: dict[str, str]
    training: Count
    normal_training: Count
    validation: Count
    holdout: Count
    positives: Count
    analysts: int = Field(gt=0)
    models: list[Result] = Field(min_length=5, max_length=5)

    @model_validator(mode="after")
    def check(self) -> "Report":
        if len({m.name for m in self.models}) != 5 or any(
            m.tp + m.fn != self.positives
            or m.tn + m.fp != self.holdout - self.positives
            for m in self.models
        ):
            raise ValueError("Inconsistent evaluation")
        return self


@router.get("/evaluation")
def evaluation(request: Request) -> Report | None:
    with connect() as db:
        session(db, request)
    try:
        return Report.model_validate_json(REPORT.read_bytes())
    except (OSError, ValidationError):
        return None
