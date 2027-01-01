# Sentinel AI
Detect. Investigate. Defend.

Investigate a synthetic after-hours sign-in at NovaTech Industries. Follow the event from a PostgreSQL outbox to a live feed, inspect the rule and risk factors, ask SAGE for cited evidence, and require a second investigator before approving a review.

[Three-minute demo](docs/tour.md) · [Architecture](docs/architecture.md) · [Release draft and target comparison](docs/pr-30.md) · [Screenshots and commits](docs/history.md) · [Progress](docs/progress.md)

![NovaTech investigation graph](docs/screenshots/graph-1440.png)

Use isolated synthetic data. The lab requires no external AI provider. Local integrations do not send notifications to real services. Read the [privacy review](docs/privacy-review.md) and [model cards](docs/model-evaluation.md) before interpreting a score.

## Quickstart

From the repository root with Node 24, Python 3.12, uv and Docker Compose v2, on a fresh checkout:

```sh
cp .env.example .env
docker compose --env-file .env -f infrastructure/docker/compose.yaml up -d --wait
uv sync --locked
uv run python services/api-gateway/gateway/db.py
npm ci
npm run build
uv run uvicorn gateway.main:app --app-dir services/api-gateway
```

In another shell at the root run `npm start` and open http://127.0.0.1:3000. Use `npm run dev` for development. Keep demo credentials local. For an existing PostgreSQL instance skip Compose and set DATABASE_URL in .env. Set GATEWAY_URL before both building and starting Next.js for a different API origin. For a first visit choose **Launch simulation lab** and **Open private lab**, then start the Pune scenario. See [troubleshooting](docs/pr-30.md#troubleshooting) for connectivity, sessions and queues.

## Verify

Leave the database running and stop both app servers before the browser suite. Playwright starts the production build and API itself.

```sh
uv run ruff check services tests
uv run mypy services tests
uv run pytest -q
npm run lint
npm run typecheck
npx playwright install chromium
npx playwright test
```

For a manual outage exercise run both app servers, stop the disposable database with `docker compose --env-file .env -f infrastructure/docker/compose.yaml stop postgres`, refresh, then run the same command with `start postgres` and refresh again. Expect degraded status followed by recovery. The automated stop test is opt-in for a disposable native cluster only. It requires PGDATA and TEST_PG_CTL pointing to its pg_ctl binary. CI checks the Compose outage separately.

[Implementation tracker](docs/progress.md) · [API](docs/api.md) · [Architecture](docs/architecture.md) · [Changes](CHANGELOG.md)

Open [/preview](http://127.0.0.1:3000/preview) to compare themes and inspect hourly values. The theme persists in local browser storage where available.

The home page presents a synthetic product tour. Use Open sample event to inspect EVT-024. Select Simulation Lab to step through the timeline. The service dashboard is at [/health](http://127.0.0.1:3000/health).

### Local identity setup

After applying migrations, run `PYTHONPATH=services/api-gateway uv run python -m gateway.bootstrap` to create a new organization with a unique synthetic owner and a password of at least 12 characters. The CLI prompts without echoing the password. Use a separate disposable database for tests, which insert synthetic identities. No emails are sent.

Open http://127.0.0.1:3000/account using the exact configured origin. Sign in as the owner, create an invitation for another synthetic email, sign out, and select Use an invitation. The code is shown once. Use HTTPS outside browser-trusted loopback contexts.

### Optional provider sign-in

Leave OIDC_ISSUER unset for offline mode. For an authorized test provider configure OIDC_ISSUER (HTTPS), OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_STATE_SECRET (a separate random secret of at least 32 characters), and OIDC_MFA_ACR (the exact assurance value mapped to MFA by the provider). Register the dashboard origin followed by /api/auth/oidc/callback. Keep secrets out of Git and disable query-string access logging on callback routes.

An operator can run `PYTHONPATH=services/api-gateway uv run python -m gateway.provision` to bind a new synthetic Viewer to a specific issuer, provider subject and organization UUID. Password users are separate. The local tests mock provider responses. Verify the actual provider policy and callback in an authorized environment before rollout.

### Command Centre

[Desktop](docs/screenshots/insights-1440.png) · [Mobile](docs/screenshots/insights-390.png) · [Light mode](docs/screenshots/insights-light-1440.png)

After migration and sign-in, choose Command Centre. Use Ctrl+K or Command+K for the palette. Use the sliders button to hide or move widgets. Save layout writes only your active membership preferences. Type a module name such as “report” to navigate directly. On phones, Tools jumps to grouped workspace links.

Use 1h, 24h or 7d to compare event receipts with the immediately preceding period. The severity ring covers all events in the selected window. In Throughput, filter by Low (0–1), Medium (2–3) or High (4–5). Toggle Previous to hide the comparison. The percentage shows the change in period totals for the selected band. Peak selects the busiest current interval. Drag across the plot or focus the slider and use arrow keys to compare counts at the same relative position. Times are UTC interval ends.

CSV downloads all 60 intervals and all severity counts, without event payloads or identifiers. Refresh workspace reloads the current period and resets the chart controls. The preview uses a fixed synthetic fortnight. The [comparison contract](docs/api.md#event-comparison) describes receipt-time boundaries.

Migration 003 needs a dedicated local cluster with permission to create the restricted sentinel_telemetry role. See docs/architecture.md for the trust boundary.

### Synthetic history

Run from the root. Choose a new output directory for each run. The small profile produces 1,200 events over seven days. Full produces 1,000,000 events over 90 days with 1,000 people, 1,250 laptops, 50 servers and 25 cloud apps. Reserve at least 600 MB per full run.

```sh
PYTHONPATH=services/api-gateway uv run python -m gateway.sim --profile small --seed 42 --output data/small42
PYTHONPATH=services/api-gateway uv run python -m gateway.sim --profile full --seed 42 --batch 1000 --output data/full42
```

The fixture starts at midnight in Pune on January 1, 2026. Employee-024 uses LAPTOP-104 at 09:04, 18:12 and 23:47 IST on the last day. Background traffic is intentionally simple and includes weekends. Use these records for functional testing, not model quality claims.

### Local ingestion

Apply migrations, create an isolated demo owner and sign in. Obtain the active UUID from /api/auth/me. From the repository root run:

```sh
export PYTHONPATH=services/api-gateway
uv run python -m gateway.register "$DEMO_ORG_UUID" --profile small
uv run python -m gateway.ingest
```

Use the same profile as the fixture. Keep the worker running while submitting events.jsonl in batches via the [intake API](docs/api.md). The account Playwright test exercises a complete 80-record batch, worker restart and WebSocket read. The dashboard reports received events for a selected window, including late arrivals. Never import synthetic fixtures into a real organization.

### Optional local load profile

Use generated events only. This independent path exercises Kafka and ClickHouse without touching the PostgreSQL application. Set CLICKHOUSE_PASSWORD in the shell, generate the small fixture and install Go 1.26 or later. Run from the repository root.

```sh
docker compose -f infrastructure/docker/load.yaml --profile load up -d
cd services/projection
go test ./...
go run . -publish < ../../data/small42/events.jsonl
go run .
```

Start after both services accept connections. Kafka is plaintext on loopback. The consumer commits offsets after a successful HTTP insert and exits on a persistent failure. Restart it after correcting the sink. Use `SELECT count() FROM synthetic_events FINAL` in ClickHouse for deduplicated counts. Replaying the same run should not change this count. Remove containers with `docker compose -f infrastructure/docker/load.yaml --profile load down` from the root.

Open Live events from the Command Centre. Pause disconnects the stream, leaving the current browser buffer unchanged. Resume replays committed rows from the last cursor. The view retains at most 2,000 events, renders up to 14 rows at a time and marks receipt delays over 60 seconds. Asset and transfer totals reflect the filtered buffer only. Category selections persist per user and organization. Reload starts a new replay from cursor zero.

### Event geography

Open Live events and choose Event globe. Use Pause to freeze incoming records for playback. Drag to rotate and scroll to zoom. The slider replays the current category in receipt order. Office markers use rounded center coordinates, and the heatmap scales with event count. Country and office tables remain available without WebGL. Transfer arcs appear only for distinct known offices with a supplied destination. Map geometry uses world-atlas (Natural Earth), see docs/world-atlas-license.txt.

### Investigating logs

Apply migration 005 using the migration runner before querying logs. The search API accepts event UUIDs, source names, device or employee identifiers and indexed event words. Time filters use UTC with an inclusive start and exclusive end. See [API conventions](docs/api.md).

Choose Search logs from Live events or the Command Centre palette. Enter submits the search. Expand Filters to narrow the query, then save a private view or share it with your organization if authorized. CSV downloads include up to 1,000 rows from the last executed search.

### Detection runs

Apply migration 006. Sign in with investigation permission and use the [preview and run endpoints](docs/api.md) with the run UUID from your synthetic records. Preview first. Running a window writes alerts and evidence links. No response actions are triggered. The two local Node.js advisory fixtures cite publisher releases. Their review versions are examples for exact inventory matching, not a complete affected-version catalogue.

### Risk assessment

Apply migration 007. The [scoring policy](docs/api.md) uses two adjacent 24-hour windows, independent of the dashboard throughput period. Inventory, alert evidence and source coverage come from the active organization.

Choose Explore risk factors in the Command Centre. Filter by asset or identity, then expand an entity with Enter to inspect its score, change and last observation.

### Case management

Apply migration 008 and run detection for an ingested window. To reproduce Pune with the small generator use the final sign-in on 7 January 2026 at 23:47 India time, with its run UUID. Investigators can group pending alerts, assign ownership and record decisions using the [incident endpoints](docs/api.md). Use pre-redacted plain text only. Deadlines are local indicators and do not send notifications.

From the Command Centre, open Investigations. Choose Group into case, assign an investigator and enter a comment. The event timeline and attachment history stay with the case. Enter a root cause and corrective action to resolve. A reason is required to reopen.

### Synthetic model comparison

The gateway reads a small metrics report. Training is optional and runs offline after package installation. On Linux x86-64 from the repository root use a separate Python 3.12 environment.

```sh
uv venv --python 3.12 ml/.venv
uv pip install --python ml/.venv/bin/python -r ml/requirements.lock
uv pip install --python ml/.venv/bin/python --no-deps --index-url https://download.pytorch.org/whl/cpu -r ml/torch.lock
ml/.venv/bin/python -m pytest -q ml
ml/.venv/bin/python ml/train.py
```

The final command regenerates services/api-gateway/gateway/evaluation.json. The benchmark stores aggregate metrics only. Review [the evaluation protocol](docs/model-evaluation.md) before comparing scores.

Open Model evaluation from the Command Centre. Change the metric to reorder the comparison, select a model to view its threshold and confusion counts, and expand Method and software versions to inspect the run.

### Behaviour analytics

Apply migration 009. Ingest the small simulation chronologically. Look up Employee-024 or LAPTOP-104. Compare the Pune sign-ins at 09:04 and 23:47 IST on 7 January 2026. The [profile API](docs/api.md) explains time and sample limits.

Open Behaviour profiles from the Command Centre or choose Identity profile in an investigation timeline. Select an earlier observation, switch between employee and device, or record expected or unexpected activity. Linked cases open directly in Investigations.

### SAGE investigation summaries

Apply migration 010. Investigators can ask about critical cases opened in 24 hours, weekly event counts and daily posture changes, or summarize a selected case. English, Hindi and Marathi answers work offline. To opt into local topic classification set SAGE_OLLAMA_MODEL to the name of a model already installed in Ollama on the gateway host. Leave it unset for deterministic routing. No model is downloaded or invoked by default.

Use Ask SAGE on the Command Centre or open a case and choose Summarize this case. Select a language, inspect an event ID to see its timestamp and severity, and mark an answer helpful or unhelpful. The desktop width control supports arrow keys. Escape closes the panel.

### Investigation graph

Start from a case with linked event evidence. The graph API and SAGE selection summary require investigator access. The API limits evidence and expansion sizes independently. See [API conventions](docs/api.md).

Choose Investigation graph inside a case. Select an account or device to expand its activity, filter by node type and replay the timeline. The relationship list supports keyboard navigation. Ask SAGE to summarize up to eight events supporting the selected node.

### Endpoint inventory

Apply migration 011. Owners may import approved observations in the active organization. Use a dedicated workspace for demonstrations. The API processes inventory before heartbeats. Open [the endpoint reference](docs/api.md) for the JSON format. Run detection over the relevant authorized interval to record missed heartbeats. Recovery changes the current state while preserving prior alerts.

In Endpoint inventory, owners can select a JSON file up to 1 MiB and submit it with Import JSON. The screen fills in the active organization if omitted and rejects files naming another workspace. Refresh to recalculate states, filter by application, platform or owner, and select a row for history.

### Cloud audit

Apply migration 012. Use an isolated test organization for [the fictitious CloudTrail export](tests/fixtures/cloudtrail.json). The importer treats owner-submitted files as authorized telemetry in that organization. Use account 000000000001, alias finance and expected region ap-south-1. No AWS credentials or network access are needed. See [API details](docs/api.md) before importing. Account mappings are fixed by the first successful import.

From Dashboard, choose Cloud audit and import the approved JSON (up to 1 MiB). Select a row to inspect its source ID and timestamps. View history follows the selected resource across pages. The counts and filters apply to the visible page. Refresh to see newly linked cases.

### NovaTech lab

Apply migration 013 before starting the gateway. Use a signed-out browser profile. The first lab launch creates a temporary Analyst workspace. It accepts only generated scenarios and uses offline SAGE. The visitor session expires in 30 minutes. Each successful new launch removes up to five expired workspaces. See [lab controls](docs/api.md).

Choose **Launch simulation lab** on the home page, then **Open private lab**. Start Pune after-hours access and select Investigate. Open Ask SAGE, summarize the case, check the citation and follow Investigation graph. Keep the lab open during playback. One delivery runs every 1.6 seconds at 1× plus request time. Pause before changing scenarios. Reset removes all runs from your lab.

### Internal compliance

Apply migration 014. Owners can register immutable framework versions with distinct control names. Record a new assessment for each review and link evidence already attached to a case. Admins and auditors have read-only register access. The register reports internal observations only. It does not certify compliance or automatically delete data.

Open Internal compliance from Account. Choose Add framework version and enter one control per line. Select a control to record its owner, assessment, evidence validity or exception date and remediation. Filter with a status count and select it again to clear. Audit search accepts action names or actor UUIDs.

### Private reports

Run `uv sync --locked`, apply migration 015 and run `PYTHONPATH=services/api-gateway uv run python -m gateway.reports` as a separate worker for scheduled jobs and expiry cleanup. The worker checks the queue every 15 seconds when idle. Immediate capture and access expiry work without the worker. Files are rendered from private PostgreSQL snapshots. No external delivery is configured.

Select Reports from the dashboard or lab. Choose a template, optional local date range and optional capture time. Select Create report, then Refresh after a scheduled capture. Download PDF and CSV from the same row to use matching records.

### Reviewed workflows

Apply migration 016. Use two different investigator accounts in the same organization and an open case. The author previews and submits a proposal. A second investigator approves or rejects the exact revision. The author then executes it. SAGE cannot approve or execute. Review requests and drafts stay inside the workspace.

Open Approvals from the dashboard. Choose the case, action and recipient, enter the reason or draft and save the preview. Submit it, then refresh from the second account to review. After approval the author refreshes and chooses Execute. Expand Audit history to inspect each decision.

### Integrations

Apply migration 017. Dispatch is manual, local and limited to authorized alerts. Configure an environment variable reference such as env:SENTINEL_LOCAL, never the credential itself. Local sinks do not read the secret or send network requests. See [adapter contracts](docs/api.md).

Choose Integrations in the dashboard. Select a source to import a file or choose a delivery adapter to save local test preferences. Process all local queues evaluates enabled channels for the current investigator.

### Feed benchmark

See [replay conditions and measurements](docs/performance.md) before running the million-row benchmark in an empty disposable database.

### Access review

Apply migration 018 before restarting the gateway. For provisioned provider accounts set SENTINEL_SSO_ONLY=1 with the OIDC settings above. This invalidates earlier unassured sessions and disables password login and invitations. See [boundaries, checks and residual risks](docs/privacy-review.md).

## Acceptance suite

See [verification](docs/verification.md) for clean runs, coverage boundaries and the isolated database outage check.

## Gateway monitoring

After `uv sync --locked`, supply METRICS_TOKEN through a private runtime secret. See [operator access](docs/api.md#operations). Use [Prometheus](infrastructure/monitoring/prometheus.yml) with the [alert rules](infrastructure/monitoring/alerts.yml) and import the [Grafana dashboard](infrastructure/monitoring/gateway.json) with Prometheus data source UID sentinel-prom. Keep dashboards private. Alerts evaluate locally without outbound delivery.
Owners and admins can open Service operations at `/operations` to inspect hourly outbox counts, stalled deliveries and service probes.

## Deployment rehearsal

See the [operations runbook](docs/operations.md) for build profiles, probes, Kubernetes jobs, encrypted recovery and rollback limits.

Use the [three-minute walkthrough](docs/tour.md) to run the full approval and incident PDF check.
