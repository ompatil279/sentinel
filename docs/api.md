# Probe contract

| GET | Response | Interpretation |
| --- | --- | --- |
| /health | 200 `{"status":"ok"}` | FastAPI responds |
| /ready | 200 `{"status":"ready"}` or 503 `{"status":"unavailable"}` | SELECT 1 succeeded or database unavailable, timed out or unconfigured |
| /api/status | 200 `{"api":true,"database":true,"ms":12,"checked":1735689600000}` | Dashboard snapshot, even on degraded service |

FastAPI listens on port 8000 and serves OpenAPI at /docs. The dashboard listens on 3000. Snapshot ms measures both concurrent probes together. checked is Unix milliseconds. A null database indicates an inconclusive response. All endpoints disable caching. The UI refreshes every 30 seconds and on request. The database deadline is 3 seconds, gateway deadline 4.2 seconds and browser deadline 6 seconds.

The component preview uses local synthetic values only. It makes no telemetry API requests.

The dashboard page /health on port 3000 is distinct from the gateway liveness endpoint on port 8000. The tour on / reads static synthetic records and triggers no external actions.

## Identity routes

Use the dashboard origin (DASHBOARD_ORIGIN defaults to http://127.0.0.1:3000). GET /api/auth/challenge sets a host-only Secure cookie and returns csrf. Provide it as X-CSRF-Token with the matching Origin for JSON POST requests. GET /api/auth/me returns the active organization, memberships and effective permissions. All operations use the server session to determine the active tenant.

| POST under /api/auth | JSON fields | Behavior |
| --- | --- | --- |
| login | email, password | Issues an eight-hour HttpOnly cookie |
| invite | email, role | Owner or Admin generates one 24-hour token. Only Owner can invite Admin. No delivery. |
| accept | email, password, token | Creates a user or verifies the existing password and joins a new organization |
| switch | organization (UUID) | Checks membership and rotates the session |
| logout | none | Revokes the current session |

All roles can read summaries. Analysts can investigate, Auditors can review audits, Admins can do both and invite. Owners also have management rights. Restricted operations must request their permission via gateway.auth.session inside the transaction. Keep local until production controls and provider testing are complete.

The Next.js server forwards /api/auth/* to the configured gateway. Browser session changes refresh account views in other open tabs. Use the same origin for challenges and POST requests.

GET /api/auth/provider reports whether SSO is enabled. When enabled, GET /api/auth/oidc initiates authorization and GET /api/auth/oidc/callback completes the exchange. Authlib handles the authorization state and ID token. Only the configured issuer, a provisioned subject and the required provider assurance claim can establish a session. Email alone cannot link accounts.

## Command Centre

GET /api/dashboard/summary?window=24h accepts 1h, 24h and 7d. The trend contains 30 equal current-period buckets. Their sum equals events. See [event comparison](#event-comparison) for the paired periods. Cases, SLA and inventory use the workspace even during preview.

POST /api/dashboard/layout accepts organization (the current UUID) and widgets (a nonempty ordered subset of the seven widget names). Send the same CSRF and Origin headers as identity requests. A stale organization returns 409. The session determines both preference keys.

## Event envelope v1

The internal gateway.events.Event model requires org_id, event_id, source_id, timezone-aware occurred_at and received_at, integer severity 0–5, category and provenance. Optional identity_id and asset_id identify related entities. Synthetic events require run_id. All identifiers are UUIDs. Payload is an object. Unknown envelope fields are rejected. This is OCSF-inspired and does not assert full standard conformance. Ingestion will control tenant, source and receipt time.

### Fixture files

gateway.sim writes an inventory, events.jsonl with v1 envelopes, a separate labels.csv keyed by event_id and manifest.json with seed, profile, count and the events file SHA-256. Never send label records to the ingestion or feature pipeline. Synthetic identifiers, timestamps and labels are local to this demo. Generation is offline. No database rows are inserted.

## Event intake

Owner POST /api/dashboard/ingest takes organization and records (1–500 v1 envelopes). Supply the session, challenge header and Origin as for invitations. A mismatched active organization returns 409. Records must belong to that tenant or use the reserved NovaTech generator UUID with synthetic provenance. Only register demo references in a disposable organization. The server sets received_at and permits only known categories, office names, bounded transfer counts and UUID application/server references in the payload. The result separates accepted and duplicate event IDs from rejected zero-based indices. Rejections store no original payload.

The worker publishes ordered cursor IDs per organization to the durable feed. Retryable projection failures back off for 1, 2, 4 and 8 seconds before the fifth and last attempt. Inspect undelivered event_outbox rows with attempts=5 for intervention. GET /api/dashboard/summary uses stored receipt-time buckets and source freshness when stored=true. Stored workspaces use calculated risk and posture. In preview, traffic, source health and scores are illustrative.

Connect to /api/dashboard/stream?cursor=0 using a same-origin WebSocket with the signed-in cookie. Messages contain organization and up to 250 redacted events. Reconnect with the last processed cursor_id, never an event timestamp. Access is rechecked each poll.

The optional load profile publishes a reduced synthetic envelope to sentinel-synthetic-v1. The Go projection accepts only organization, run and event UUIDs, numeric severity, supported category and synthetic provenance. It does not copy payloads. This profile has no public API.

GET /api/auth/me includes the user UUID for per-membership browser preferences. Stream rows include the linked asset and identity external IDs. Detail fields are restricted to the event schema and allowed payload fields. The feed uses the last accepted cursor when it reconnects, with exponential retry capped at eight seconds.

Optional payload.destination identifies a supported destination office. Optional location_status can be verified or approximate for an authorized record. This is a source attestation, not independent verification. Synthetic provenance always takes priority. Unsupported locations fall into Unknown. The map does not transmit records to a geocoding service.

### Search and exports

These routes use the /api/dashboard prefix. POSTs require a session, origin and challenge header. The server selects the active organization and user.

- POST /search accepts filters (q, start, end, identity, asset, source, category, severity) and optional cursor. Send next unchanged with the same filters for the following page. Pages contain up to 50 records ordered by occurrence and UUID descending.
- GET /views returns private and organization-shared views. POST /views takes name, filters and shared. Sharing requires investigation permission.
- POST /export takes filters directly. Investigation permission is required. CSV excludes payloads and sets X-Truncated to true when more than 1,000 records match. Spreadsheet prefixes are escaped. Sharing and exports are audited.

### Defensive detection

POST /api/dashboard/detection/preview or /api/dashboard/detection/run with the session, origin and challenge header. Both require investigation permission. Example body for a synthetic run (substitute your actual dates and run ID).

```json
{"start":"2025-01-01T00:00:00Z","end":"2025-01-01T01:00:00Z","provenance":"synthetic","run_id":"00000000-0000-4000-8000-000000000001"}
```

Authorized data uses provenance authorized and no run ID. Results contain findings with rule definition, group UUID, observation time and evidence event UUIDs. Preview returns no created IDs. Run audits the invocation and returns newly created alert IDs. Search by event UUID to inspect each record. Existing alerts can suppress new writes. Changes to rule logic require a version bump.

- Five sign-ins within 300 seconds inclusive for one identity trigger a review. Admin changes require category admin_change, an actor and an explicit boolean approved set to false.
- Heartbeat gaps use 600 seconds per device. Feed gaps use 900 seconds per source. A record exactly at the deadline counts as on time. Gaps require a previous observation, so never-seen sources are outside this detector.
- Inventory records require an asset and payload product nodejs with an exact release from advisories.json. URLs are provenance only. The application makes no remote request.
- Each rule suppresses repeats within 900 seconds per group and stream. Windows include start and exclude end. A 30-minute lookback seeds groups. Limits are one day, 50,000 events including lookback and 1,000 findings. Narrow oversized queries. Replay does not retract existing alerts if records arrive late.

### Risk v1

GET /api/dashboard/risk requires summary access. It returns current and prior posture, point deductions, source coverage and per-entity risk with contributing points. Data uses authorized events with no run ID if available, otherwise the most recently received synthetic run. Both rolling 24-hour windows use current inventory. These are retrospective calculations, so late evidence and inventory changes can revise the comparison.

Higher risk is worse. Add 8 times peak severity (0–40), 5 per distinct event linked to an alert observed by window close (up to 25), and 3 times asset criticality (1–5, missing defaults to 3, identities contribute zero). Add 8 for an observation older than 15 minutes, 15 beyond an hour or 20 for no observation in the window. The Command Centre shows the highest entity risk.

Higher posture is healthier. Start at 100 and subtract half the mean risk, 30% of peak risk and 20 times the fraction of registered sources silent for at least 15 minutes. Round each deduction to nearest integer with ties to even. No sources costs all 20 points. No inventory costs all 80 risk points and uses a conservative peak of 100. These are policy weights, not calibrated probabilities. The dashboard sample for an empty organization remains explicitly synthetic.

### Incident management

Investigation permission is required throughout /api/dashboard/cases. Every POST requires the session, origin and challenge header. The dashboard counts cases opened during the selected window. SLA measures the percentage resolved by the deadline or still within the target. Zero cases has no applicable SLA.

- GET the collection for cases, eligible assignees and the latest 100 unassigned alerts. POST /triage/{alert} to group pending alerts by data stream, primary identity (otherwise asset or source) and UTC occurrence date. Repeating triage returns the existing case. Reopen a closed case before adding related alerts.
- GET /{id} returns the case, linked event timeline, action history and attachment metadata.
- POST /{id} takes action assign with assignee UUID, comment with text, attach with text, resolve with root cause in text and correction, or reopen with a reason in text. Assign before resolving. Reopening resets the four-hour target and preserves prior resolutions in history. Timers flag overdue work locally.
- POST /{id}/download/{file} verifies the retained SHA-256 digest and logs successful access. Uploads accept plain text up to 64 KiB. Text is trimmed and filtered for common credential markers and email addresses before hashing. Only submit approved, pre-redacted material. This stores a held derivative, not the original forensic file.

The Pune rule flags sign-ins from 22:00 through 05:59 India time when the office is Pune and an identity is present. Its 15-minute suppression applies per identity and run.

### Model evaluation

GET /api/dashboard/evaluation requires an authenticated summary reader. It returns a validated aggregate synthetic benchmark or null for absent, malformed or inconsistent reports. No user telemetry is included. Detection continues to use rules even when the benchmark is unavailable.

### Behaviour profiles

Investigators can GET /api/dashboard/behavior with kind identity or device, exact external name and optional event UUID. The default anchor is the latest matching observation. The baseline includes up to 2,000 records from the previous 30 days in the same stream with strictly earlier occurrence and receipt no later than the anchor's receipt. The 50 most recent prior events support navigation. Concurrent ingestion in the same transaction can share a receipt timestamp. Incident links and feedback are current annotations outside the baseline.

Hours use Asia/Kolkata. Fewer than five observations suppress deviations. A time is unusual if no observed hour is within one hour on the 24-hour clock. Other signals include an unfamiliar device or application, a fifth sign-in within one hour and a transfer exceeding three times the median prior volume. Drift compares the share of observations outside 06:00–22:00 across the newest and oldest equal halves of the baseline, in percentage points. It requires at least five records per half.

POST /api/dashboard/behavior/feedback with kind, event_id and verdict expected or unexpected. The authenticated investigator's verdict is audited and scoped to the user, event, organization and profile kind. Feedback does not change past assessments.

### SAGE

All routes under /api/dashboard/sage require active investigation permission. POST requests require the session, challenge header and origin.

- POST the collection with question (up to 320 characters), locale en, hi or mr and an optional case_id. Setting case_id always selects the specific case summary. The fixed queries inspect severity 5 cases opened in 24 hours, adjacent seven-day event counts or adjacent 24-hour posture scores. Cases cover the active organization, while trend and posture use the risk policy's selected stream. Missing supporting data causes abstention.
- GET the collection returns the user's last 20 answers in this organization. The system stores topic, locale, routing mode, summary, evidence references and feedback. Raw questions are omitted. References are rechecked on read.
- POST /{id}/feedback accepts a helpful boolean. GET /{id}/evidence/{event} returns only the cited event ID, timestamp, normalized category, severity and provenance. Evidence access is audited.
- Aggregate references are representative observations, not exhaustive proofs. The comparison queries cite one observation per window. The case summaries cite at most eight events. The critical query cites one example per case for up to eight cases.
- Optional Ollama routing sends a filtered question to loopback port 11434 with a three-second HTTP timeout. No log text or case content is sent. A fixed topic allowlist constrains the result. Unsupported outputs and connection failures use local keyword routing. Figures and references always come from database queries. No response executes an action.

### Investigation graph

GET /api/dashboard/graph/{case_id} requires investigation access. The initial graph includes the latest 20 alert-event pairs. Each edge carries the supporting event UUID. Account, device and resource edges are derived from event fields. Alert and case edges use alert_events and the alert's case assignment. Cloud nodes represent app or server IDs referenced by the event, without fetching provider data.

Pass one expandable node ID as the expand parameter to add up to 12 observations in the same stream through the latest case event. Expansion replaces previous context. The truncated flag indicates omitted rows. Unknown or unlinked expansions and inaccessible cases return 404. POST /api/dashboard/sage also accepts events with up to eight UUIDs. The summary uses only in-scope events and abstains for an incomplete selection.

### Endpoint monitoring

GET /api/dashboard/endpoints requires investigator access. The response includes organization UUID, selected telemetry stream, inventory, ownership, application associations, criticality, current risk, last heartbeat and state. GET /api/dashboard/endpoints/{asset_uuid} returns up to 30 latest observations, inventory revisions and missing-heartbeat alerts per list. Silence beyond ten minutes is stale. Never-observed devices have unknown state. The dashboard uses the same counts. Risk uses the separate risk-v1 freshness bands and includes flagged event evidence.

POST /api/dashboard/endpoints requires management permission and the active organization UUID. Provide a source and at most 500 inventory and 500 heartbeat entries. Example with fictitious field values follows. Replace organization and timestamps with approved values.

```json
{"organization":"00000000-0000-4000-8000-000000000001","source":"mdm","inventory":[{"device":"LAPTOP-104","platform":"Windows 11","owner":"Employee-024","criticality":4,"apps":["Portal"],"observed_at":"2026-01-07T04:00:00Z"}],"heartbeats":[{"device":"LAPTOP-104","observed_at":"2026-01-07T04:10:00Z"}]}
```

Records are atomic per request. Exact device IDs reconcile across sources. The newest inventory timestamp wins with lexical source order breaking ties. Conflicting same-source revisions at the same instant are rejected. Repeated source, device and UTC heartbeat timestamps use the same event ID. Unknown devices require inventory first. Heartbeats enter the authorized telemetry path and outbox. No device polling occurs.

### CloudTrail files

POST /api/dashboard/cloud requires Owner and CSRF. Send the CloudTrail Records array (1–500), active organization UUID, account (12 digits as a string), alias (lowercase slug) and regions (expected regions). Optional unapproved lists event UUIDs explicitly verified as unapproved by the owner. Only successful administrative writes to IAM, Organizations and SSO qualify. Other operations remain unknown when readOnly is absent unless a recognized management verb identifies the change. Run detection over the authorized interval and triage the resulting unexpected-admin alert to link the case. An actor is required for that rule.

Each record needs eventID (UUID), eventTime (past with timezone), recipientAccountId, eventSource, eventName and awsRegion. Optional userIdentity maps principalId, arn or userName in priority order. Resource links require resources[].ARN. Invalid records return zero-based rejected indices. No usable records returns 422. Mixed valid accounts, remapping and conflicts in normalized replay fields roll back with 409. Keep original files separately. Sentinel retains event UUIDs, times, service, operation, classification and region with account-scoped pseudonyms for actors and resources. Pseudonyms allow correlation and are not anonymous. Never include sensitive information in aliases. Request bodies and credentials are discarded.

GET /api/dashboard/cloud requires investigation access. Returns 100 newest observations with offset pagination and optional resource filter. Feed freshness uses maximum event time per account, stale after one hour. Unusual means outside the configured regions, including global service events delivered elsewhere. The latest linked alert case appears after triage.

### Simulation laboratory

POST /api/dashboard/lab with CSRF and action open from a signed-out profile. GET returns catalog (15 expected outcomes), current scenario, position, events and alerts. POST start with scenario ID and speed (1, 2 or 4). Send tick once per delivery at the chosen browser pace. Pause, resume, speed and reset use lowercase action names. Replaying starts a new run. Reset deletes this lab’s telemetry, case and SAGE history while retaining its replay counter and audit. Limits are 100 concurrent labs, 30 starts per lab, and 50 saved SAGE answers between resets.

The clock advances over fictional January 7 events. Detection runs after the final delivery. The catalog uses the ordinary sign-in, change and silence rules plus lab-only thresholds of four cloud operations, three file observations or five errors in 60 seconds, one new-device observation or one transfer of at least 1 GB. Normal, late and duplicate scenarios produce no alerts. The duplicate leaves one event. Recovery preserves the historical gap. A feed outage is a simulated gap in timestamps. The lab never interrupts real services. Use POST /api/dashboard/cases/triage/{alert} for a case, then SAGE and graph in that case. Lab sessions cannot import telemetry or use the optional model service.

### Internal control register

GET /api/dashboard/governance selects one framework UUID (framework, defaults to the first name and newest version). The optional q filters audit actions or actor IDs by case-insensitive substring. Requires audit permission. Returns the latest 100 matching audit entries, 100 assessments and 200 evidence references. File content remains restricted to investigators.

POST with CSRF, Owner role and active organization UUID. Create a framework with name, version (positive integer) and controls (1–100 distinct titles). Record an assessment with control_id, owner_id (current investigator), verdict, review_on and note. Pass requires evidence_id and evidence_until. Exception requires exception_until. Describe remediation in the note for Gap. Dates are inclusive UTC calendar days. Overdue reviews and expired passes or exceptions become gaps. A hold protects the file independently of its assessment validity. Coverage equals Covered divided by all controls in the selected version, with exceptions and unassessed controls counted separately. Set retention targets with event_days and evidence_days (1–3650). These are settings only.

### Reports

GET /api/dashboard/reports returns permitted templates and up to 100 of the current user's jobs. POST with CSRF, organization, request_id (unique UUID per intent), template and optional timezone-aware since_at (inclusive), until_at (exclusive), due_at (one-shot scheduling). Reuse request_id only for retries. Up to 30 queued or ready jobs and 5,000 rows per report. Narrow the date window if too large. Labs support immediate capture only. Compliance requires audit permission and the rest require investigation access. The worker rechecks access before capture.

GET /api/dashboard/reports/{id}/pdf or /csv rechecks role, current user, organization and 24-hour lifetime. No anonymous URLs. CSV starts with a metadata record then column headings. PDF repeats capture time and snapshot ID on each page. Lab, model and workspaces containing synthetic events receive demo watermarks. Executive counts events by severity, incident and SLA use case opening time, identity lists events with identity references, evidence lists hold metadata, endpoint lists inventory revisions, cloud lists regional activity, ingestion uses receipt time, compliance lists internal assessment history and model uses the fixed synthetic benchmark without date filters.

### Workflows

GET /api/dashboard/workflows returns active cases, investigators, latest 200 proposals and 500 audit actions. POST with CSRF, organization, client-generated id, revision 0, action preview, case_id, kind (assign, review or draft), target investigator UUID and note. Preview is stored for 30 minutes. Use the returned revision for submit, approve, reject, cancel or execute with organization and id. A new preview for the same id and case increments the revision and discards prior approval.

Only a different investigator may approve or reject. Only the author may edit, submit, cancel or execute. Execution locks membership and case state and writes one result and case history entry per proposal. Retrying a completed execution returns completed without repeating the action. Review requests and draft text appear in the internal queue. No external delivery, report publication or model action occurs.

### Integration catalogue

GET /api/dashboard/integrations lists adapters, preferences, recent delivery attempts and advisory matches. All writes require CSRF and organization UUID. Owners can import approved HTTP envelopes at /api/dashboard/ingest and mapped CloudTrail JSON at /api/dashboard/cloud. Additional POST routes below are relative to /api/dashboard/integrations.

- /csv accepts csv_text with header device,platform,owner,observed_at,criticality,apps. Separate apps with a pipe. Up to 500 observations.
- /import accepts resourceLogs with scopeLogs and logRecords in OTLP JSON. Require traceId, spanId, timeUnixNano and severityNumber. Only a derived event UUID, time and normalized severity survive. Equal identifiers, time and severity deduplicate. Limit 500 log records.
- /import also accepts items with product nodejs, release in numeric x.y.z form and reference such as DEMO-2026-0001. Matching counts reflect inventory observations and warrant internal review only.
- /preferences saves channel Slack, Teams or SMTP, enabled, minimum severity 0–5, quiet_start and quiet_end UTC hours (equal disables quiet hours), retries 0–4 and secret_ref matching env:SENTINEL_ followed by uppercase letters or underscores.
- /dispatch processes up to 300 due local messages for this investigator. Eligible authorized alerts include existing history. Quiet hours defer attempts. Retries are eligible after 1, 2, 4 or 8 minutes. Delivery means a local payload was stored. Lab writes are blocked. No network destination or credential value is accepted.

Private API responses use private, no-store caching and no-referrer and nosniff response policies. With SENTINEL_SSO_ONLY=1, password login, invitation creation and acceptance return 403. Password sessions cannot access private endpoints in this mode.

## Operations

GET `/api/dashboard/operations` requires an Owner or Admin session outside the public lab. Each inspection writes an audit entry. Pending excludes deliveries stalled after five attempts. The twelve UTC hour buckets count outbox entries by creation time, with delivered status at inspection time. Empty queues cannot establish worker liveness.

GET `/metrics` and `/traces` are private gateway ports of entry for a machine operator. Set METRICS_TOKEN to at least 32 random characters and use a Bearer header over a trusted private connection. Without configuration both return 403. Never route these paths through public ingress. Match X-Trace-ID to one of the most recent 128 OpenTelemetry HTTP spans per process. Only route templates, elapsed milliseconds, response code and trace ID are retained. No remote collector is enabled. The Prometheus histogram measures time to response headers, excluding body transfer and WebSockets.

## Local examples

With the quickstart running, check both gateway probes and the browser-facing aggregate.

```sh
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/ready
curl -fsS http://127.0.0.1:3000/api/status
```

In an authenticated page on the dashboard origin, read the active workspace summary without copying cookies or credentials.

```js
const response = await fetch("/api/dashboard/summary?window=24h", {cache:"no-store"})
if (!response.ok) throw new Error(String(response.status))
const {events, incidents, posture} = await response.json()
console.table({events, incidents, posture})
```

The [walkthrough test](../tests/portfolio.spec.ts) demonstrates challenge acquisition, login, ingestion, detection, invitation acceptance and report verification using generated credentials.

## Event comparison

GET `/api/dashboard/summary?window=24h` accepts 1h, 24h or 7d. The authenticated workspace determines the tenant. The comparison array contains 60 chronological triples, 30 for the preceding period and 30 for the selected period. Each triple counts severities 0–1, 2–3 and 4–5 by receipt time. Intervals exclude their left edge and include their right edge, ending at as_of. The last 30 row sums match trend. Empty workspaces use a fixed synthetic preview until their first stored event. A stored workspace with no recent activity returns zeroes.
