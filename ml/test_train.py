from dataclasses import replace

import numpy as np
from train import FEATURES, cutoff, encode, features, metrics, simulate, split


def test_separation() -> None:
    rows = simulate()
    assert rows == simulate()
    train, val, test = split(rows)
    assert max(s.day for s in train) < min(s.day for s in val)
    assert max(s.day for s in val) < min(s.day for s in test)
    assert {s.variant for s in train + val} & {s.variant for s in test} == {"normal"}
    assert len(FEATURES) == 6 and features(rows[0]) == features(
        replace(rows[0], variant="different", day=100)
    )
    original = encode(train)
    rows[-1] = replace(rows[-1], mb=1e10)
    assert np.array_equal(original[0], encode(split(rows)[0])[0])
    assert all(
        s.variant == "normal" for i, s in enumerate(train) if original[1][i] == 0
    )


def test_metrics() -> None:
    y = np.array([0.0, 0.0, 1.0, 1.0])
    scores = np.array([0.1, 0.8, 0.3, 0.9])
    result = metrics(y, scores, 0.5, 1)
    for key in ("precision", "recall", "f1", "fpr", "fnr"):
        assert result[key] == 0.5
    assert result["daily"] == 2 / 3
    assert cutoff(y, scores) == 0.3


def test_retrain_matches_report() -> None:
    import json

    from train import REPORT, run

    reference = json.loads(REPORT.read_text())
    actual = run()
    assert actual["positives"] == reference["positives"]
    for left, right in zip(actual["models"], reference["models"], strict=True):
        assert left["name"] == right["name"]
        for metric in ["pr_auc", "precision", "recall", "f1", "fpr", "fnr", "daily"]:
            assert abs(left[metric] - right[metric]) < 0.01
        assert left["latency"] > 0
