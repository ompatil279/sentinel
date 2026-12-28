# Probe contract

| GET | Response | Interpretation |
| --- | --- | --- |
| /health | 200 `{"status":"ok"}` | FastAPI responds |
| /ready | 200 `{"status":"ready"}` or 503 `{"status":"unavailable"}` | SELECT 1 succeeded or database unavailable, timed out or unconfigured |
| /api/status | 200 `{"api":true,"database":true,"ms":12,"checked":1735689600000}` | Dashboard snapshot, even on degraded service |

FastAPI listens on port 8000 and serves OpenAPI at /docs. The dashboard listens on 3000. Snapshot ms measures both concurrent probes together. checked is Unix milliseconds. A null database indicates an inconclusive response. All endpoints disable caching. The UI refreshes every 30 seconds and on request. The database deadline is 3 seconds, gateway deadline 4.2 seconds and browser deadline 6 seconds.

The component preview uses local synthetic values only. It makes no telemetry API requests.

The dashboard page /health on port 3000 is distinct from the gateway liveness endpoint on port 8000. The tour on / reads static synthetic records and triggers no external actions.
