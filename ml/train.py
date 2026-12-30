"""Offline CPU benchmark. No network, tenant data or persisted model weights."""

from __future__ import annotations

import json
import math
import os
import platform
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from time import perf_counter_ns
from typing import Any

for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np
import sklearn
import torch
import xgboost
from numpy.typing import NDArray
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    precision_recall_curve,
)
from sklearn.preprocessing import StandardScaler
from torch import nn

SEED = 42
ANALYSTS = 3
FEATURES = (
    "hour_sin",
    "hour_cos",
    "sign_ins_15m",
    "new_device",
    "apps_1h",
    "log_transfer_mb_1h",
)
Matrix = NDArray[np.float64]
Scorer = Callable[[Matrix], Matrix]
REPORT = (
    Path(__file__).resolve().parents[1] / "services/api-gateway/gateway/evaluation.json"
)


@dataclass(frozen=True)
class Session:
    day: int
    hour: float
    logins: int
    unfamiliar: bool
    apps: int
    mb: float
    variant: str


def features(s: Session) -> list[float]:
    angle = s.hour * math.pi / 12
    return [
        math.sin(angle),
        math.cos(angle),
        s.logins,
        float(s.unfamiliar),
        s.apps,
        math.log1p(s.mb),
    ]


def simulate(seed: int = SEED) -> list[Session]:
    """Completed observation windows. Variant is retained only for evaluation."""
    rng = np.random.default_rng(seed)
    rows = []
    for day in range(90):
        for _ in range(120):
            hour = float(rng.normal(13, 3.2) % 24)
            logins = int(1 + rng.poisson(1))
            new = bool(rng.random() < 0.08)
            apps = int(1 + rng.poisson(2))
            mb = float(rng.lognormal(2, 1.1))
            variant = "normal"
            if rng.random() < 0.06:
                if day < 75:
                    if rng.random() < 0.5:
                        variant = "late_burst"
                        hour = float(rng.normal(23, 1.7) % 24)
                        logins += int(rng.poisson(4))
                    else:
                        variant = "wide_transfer"
                        apps += int(rng.poisson(5))
                        mb *= 14
                    new = bool(rng.random() < 0.55)
                elif rng.random() < 0.5:
                    variant = "early_transfer"
                    hour = float(rng.normal(5, 1.4) % 24)
                    mb *= 20
                    new = bool(rng.random() < 0.4)
                else:
                    variant = "daytime_burst"
                    logins += int(rng.poisson(5))
                    apps += int(rng.poisson(3))
                    new = bool(rng.random() < 0.55)
            rows.append(Session(day, hour, logins, new, apps, mb, variant))
    return sorted(rows, key=lambda s: (s.day, s.hour))


def split(rows: list[Session]) -> tuple[list[Session], list[Session], list[Session]]:
    return (
        [r for r in rows if r.day < 60],
        [r for r in rows if 60 <= r.day < 75],
        [r for r in rows if r.day >= 75],
    )


def encode(rows: list[Session]) -> tuple[Matrix, Matrix]:
    return np.array([features(r) for r in rows]), np.array(
        [float(r.variant != "normal") for r in rows]
    )


def cutoff(y: Matrix, scores: Matrix) -> float:
    p, r, t = precision_recall_curve(y, scores)
    f = 2 * p * r / np.maximum(p + r, 1e-12)
    return float(t[np.argmax(f[:-1])])


def metrics(y: Matrix, scores: Matrix, threshold: float, days: int) -> dict[str, float]:
    tn, fp, fn, tp = map(
        int, confusion_matrix(y, scores >= threshold, labels=[0, 1]).ravel()
    )
    return {
        "precision": tp / max(1, tp + fp),
        "recall": tp / max(1, tp + fn),
        "f1": 2 * tp / max(1, 2 * tp + fp + fn),
        "pr_auc": float(average_precision_score(y, scores)),
        "fpr": fp / max(1, fp + tn),
        "fnr": fn / max(1, fn + tp),
        "daily": (tp + fp) / (ANALYSTS * days),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
    }


def classifier(model: Any, x: Matrix, y: Matrix) -> Scorer:
    scaler = StandardScaler().fit(x)
    model.fit(scaler.transform(x), y)
    return lambda data: np.asarray(
        model.predict_proba(scaler.transform(data))[:, 1], dtype=float
    )


def anomaly_models(normal: Matrix) -> dict[str, Scorer]:
    scaler = StandardScaler().fit(normal)
    a = scaler.transform(normal)
    forest = IsolationForest(n_estimators=90, random_state=SEED, n_jobs=1).fit(a)
    network = nn.Sequential(
        nn.Linear(6, 12),
        nn.ReLU(),
        nn.Linear(12, 3),
        nn.Linear(3, 12),
        nn.ReLU(),
        nn.Linear(12, 6),
    )
    optimizer = torch.optim.Adam(network.parameters(), lr=0.004)
    samples = torch.tensor(a, dtype=torch.float32)
    for _ in range(18):
        for batch in samples[torch.randperm(len(samples))].split(128):  # type: ignore[no-untyped-call]
            optimizer.zero_grad()
            loss = nn.functional.mse_loss(network(batch), batch)
            loss.backward()  # type: ignore[no-untyped-call]
            optimizer.step()
    network.eval()

    def reconstruction(data: Matrix) -> Matrix:
        with torch.inference_mode():
            tensor = torch.tensor(scaler.transform(data), dtype=torch.float32)
            return np.asarray(
                (network(tensor) - tensor).square().mean(1).numpy(), dtype=float
            )

    return {
        "Isolation Forest": lambda data: np.asarray(
            -forest.score_samples(scaler.transform(data)), dtype=float
        ),
        "PyTorch autoencoder": reconstruction,
    }


def run() -> dict[str, Any]:
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    torch.use_deterministic_algorithms(True)
    train, validation, holdout = split(simulate())
    x, y = encode(train)
    vx, vy = encode(validation)
    models = {
        "Logistic regression": classifier(LogisticRegression(random_state=SEED), x, y),
        "Random Forest": classifier(
            RandomForestClassifier(
                n_estimators=100, min_samples_leaf=3, random_state=SEED, n_jobs=1
            ),
            x,
            y,
        ),
        "XGBoost": classifier(
            xgboost.XGBClassifier(
                max_depth=4,
                n_estimators=80,
                learning_rate=0.08,
                random_state=SEED,
                n_jobs=1,
            ),
            x,
            y,
        ),
    }
    models.update(anomaly_models(x[y == 0]))
    thresholds = {name: cutoff(vy, score(vx)) for name, score in models.items()}
    hx, hy = encode(holdout)
    results = []
    for name, score in models.items():
        threshold = thresholds[name]
        scores = score(hx)
        elapsed = []
        for row in hx[:100]:
            start = perf_counter_ns()
            score(row[None, :])
            elapsed.append((perf_counter_ns() - start) / 1e6)
        results.append(
            {
                "name": name,
                "threshold": threshold,
                "latency": float(np.percentile(elapsed, 95)),
                **metrics(hy, scores, threshold, 15),
            }
        )
    return {
        "synthetic": True,
        "seed": SEED,
        "benchmark": "session-v1",
        "features": FEATURES,
        "versions": {
            "Python": platform.python_version(),
            "NumPy": np.__version__,
            "scikit-learn": sklearn.__version__,
            "XGBoost": xgboost.__version__,
            "PyTorch": torch.__version__,
        },
        "training": len(train),
        "normal_training": int((y == 0).sum()),
        "validation": len(validation),
        "holdout": len(holdout),
        "positives": int(hy.sum()),
        "analysts": ANALYSTS,
        "models": results,
    }


if __name__ == "__main__":
    result = run()
    REPORT.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result["models"], indent=2))
