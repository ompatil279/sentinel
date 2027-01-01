# Synthetic session benchmark v1

This benchmark evaluates closed observation windows. It does not make decisions on production events. The experiment generates 120 independent synthetic sessions per day over 90 days with seed 42. Each includes a time of day, preceding 15-minute sign-in count, new device indicator, app count and transfer volume over the preceding hour. Cyclic hour encoding and log-transformed volume give six features. There are no user, event or run identifiers. The generator's scenario label is excluded from the input vector.

## Protocol

- Days 1–60 train classifiers on normal, late burst and wide transfer scenarios. Isolation Forest and a three-dimensional bottleneck autoencoder train only on 6,731 normal examples. Each transform fits its own training population.
- Days 61–75 select the threshold maximizing validation F1 for each score. The anomaly models also use labels for threshold calibration.
- Days 76–90 contain normal sessions and two new variants, early transfers and daytime bursts. The same 1,800 examples include 109 positives. No model fits or calibrates on this holdout.
- Higher scores indicate more anomalous activity. The classifiers use positive-class probability, Isolation Forest uses negated sample score and the autoencoder uses mean squared reconstruction error.
- PR-AUC uses non-interpolated average precision. False positive and negative rates use actual negative and positive counts respectively. Daily load divides all flagged sessions by 15 days and three analysts.
- Latency is the 95th percentile of 100 warmed single-row CPU predictions including scaling, excluding network and database time. Measurements vary by host. The retraining test tolerates a 0.01 absolute difference for rates and daily load across builds.

## Interpretation

Logistic regression achieved the highest holdout F1 in this run. XGBoost missed 85 of 109 positives. These results describe a single controlled distribution shift. They cannot establish detection performance on real organizations. Do not select a production model using this holdout. The detection API continues to use its versioned rules independently of this benchmark.

## Model cards

Each row describes one candidate for offline analyst prioritization on session-v1. Thresholds are model-specific and rounded for display. Consult the [saved evaluation](../services/api-gateway/gateway/evaluation.json) for exact versions and scores.

| Candidate | Threshold | Precision | Recall | F1 | PR-AUC | Main limitation in this run |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Logistic regression | 0.449 | .824 | .688 | .750 | .850 | Linear baseline missed about 31% of positives |
| Random Forest | 0.404 | .714 | .459 | .559 | .646 | Missed more than half of shifted positives |
| XGBoost | 0.393 | .667 | .220 | .331 | .614 | Low sensitivity on unseen variants |
| Isolation Forest | 0.632 | .740 | .679 | .708 | .794 | Unusual behaviour may be benign |
| PyTorch autoencoder | 1.240 | .639 | .358 | .459 | .438 | Reconstruction error missed most positives |

No personal data was used. No demographic fairness or real-world drift result can be inferred. Review false positives, label quality, calibration and temporal drift on an authorized independent dataset before operational use. Never use a score alone for disciplinary or containment decisions.
