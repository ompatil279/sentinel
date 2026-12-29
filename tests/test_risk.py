from gateway.risk import factors, posture


def test_risk_policy() -> None:
    assert sum(factors(5, 20, 5, None, True).values()) == 100
    assert sum(factors(0, 0, None, 900, False).values()) == 0
    assert factors(3, 2, 4, 901, True) == {
        "Severity": 24,
        "Alerts": 10,
        "Importance": 12,
        "Freshness": 8,
    }
    assert factors(0, 0, None, 3601, True)["Freshness"] == 15
    assert posture([54, 26], 1, 2) == {
        "Average risk": 20,
        "Peak risk": 16,
        "Source gaps": 10,
    }
    assert sum(posture([], 0, 0).values()) == 100
