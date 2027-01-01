# Sentinel AI implementation tracker

## Step 01 receipt

Local checks with Node 24, Python 3.12, PostgreSQL 19 and Chromium. Four API and five browser tests passed, including keyboard navigation, malformed results, refresh, downtime and recovery. Production build, lint and type checks passed. Native PostgreSQL substituted for Docker locally. Compose and hosted CI require separate verification.

[Desktop](screenshots/status-1440.png) · [Mobile](screenshots/status-390.png) · [Database outage](screenshots/outage.png)

Step 01 verified on main at cf9b9443dae0092cd1f41220b9e6e9331520c618.

## Step 02 receipt

Four API and seven Chromium tests passed. Axe reported no violations in the selected WCAG rules on /preview at both widths in both themes. Escape restored focus and reload retained light mode. Build, lint and type checks passed. See docs/screenshots/ui-*.png. This is not a full accessibility audit. Verify sentinel/build against origin before Step 03 and preserve access to the probe dashboard.

Step 02 verified on sentinel/build at ac7d4db42b7a85a23fc7e645cd31fb76581cae58.

## Step 03 receipt

Production build, lint, types, four Python tests and nine browser tests passed. Tested links, sample dialog focus return, three panels and replay reset. Local Chromium navigation loadEventEnd on one unthrottled run measured 94 ms at 390px and 111 ms at 1440px. No production performance claim. Screenshots in docs/screenshots/tour-*.png and incident-*.png. Next verify origin and start Step 04.

Step 03 verified at 7403e4b7014e061382579fb578e5272651033fbe.

## Step 04 receipt

Migration verified at a1c0d04a7c51d16bb6c781dd90fb87fcb9b41a6e. Password API tested for enrollment, rejection, expiry, CSRF, session rotation, revocation and scoped permissions. Password API verified at 79ccf9e574ea8d63139dd7763fe2b72675378d1f. Chromium exercised sign-in, invitations, switch to Viewer, token removal, sign-out, Analyst acceptance and reload at both widths. See login and owner screenshots. Account screens verified at d6362a30368ad6bb4833152ce5547b93b00f3c6d. Optional OIDC uses a configured assurance level and provisioned accounts. Tests stub the provider exchange. Live provider, MFA policy and Docker CI remain unverified. Step 05 starts with the scoped summary API.

Identity migration and runner tested on native PostgreSQL 19, including replay, team scope and missing membership.

Step 04 verified at add259c7db7e01b9f65c5cd7892327aa260503aa.

## Step 05 receipt

13 Python and 12 Chromium tests passed. Build, lint and type checks passed. Verified all window totals, signed-out redirect, palette selection, persistence on reload and independent organization and user settings. [Desktop](screenshots/dashboard-1440.png) · [Mobile](screenshots/dashboard-390.png) · [PR draft](pr-05.md). Fixtures remain synthetic. Next reconcile origin and apply Step 06.

Step 05 verified at 80ce08633bdd1d43188659cde0e1631970a60a7d.

## Step 06 receipt

Migration 003 tested from an empty database and in an isolated Step 04 schema with an existing organization. Verified pooled connection reuse, missing context, tenant boundaries, duplicate IDs and held evidence. The runtime role is scoped to telemetry. See architecture notes on deployment permissions. No UI changes. Next verify the remote, then Step 07.

Step 06 verified at 362de3e472bb113da8dd3d22caccf5d4c25c65e6.

## Step 07 receipt

18 Python and 12 browser tests passed with lint and type checks. Full profile seed 42 generated 1,000,000 records twice. Batch sizes 1,000 and 512 produced identical event and label files. Event checksum ea9c6f9b1e495b16211d22cb60a44da6d7b58b11c0b2ac1db7f5156541a4e802. No UI changes. The next step is ingestion, including mapping fixture identifiers into an authorized tenant.

Step 07 verified at bd3a6cf8c168b9e4abc302f84bf01a16daf154e1.

## Step 08 receipt

Local PostgreSQL path passed 19 Python and 12 Chromium tests. Verified duplicates, late arrival, invalid data, payload filtering, forced retry, worker restart, scoped WebSocket and 80-event dashboard reconciliation. Build, lint and types passed. [Mobile](screenshots/stored-390.png) · [Desktop](screenshots/stored-1440.png). Local path verified at 2c1d7904df39b3a2470498e0d9c767be413102d9. Go build, vet and two tests passed against a protocol test broker and HTTP sink with two injected failures. The embedded ClickHouse engine returned 1,200 unique rows after two inserts of the same 1,200 records. YAML parsed. Docker, actual broker and ClickHouse server integration remain unverified. Next is Step 09.

Step 08 projection verified at ff938dcd4fa294baea95d6bba275f7efef57cc54.

## Step 09 receipt

19 Python and 12 browser tests passed alongside production build, lint and types. Replay started at 80 rows. While paused, ten unique records and two duplicates were submitted. Resume yielded 90 distinct records. Verified category persistence, drawer dismissal and a second organization with a clean feed. [Desktop](screenshots/events-1440.png) · [Mobile](screenshots/events-390.png). Next Step 10.

Step 09 verified at 932acb9d907187d74a381563a8af77a8b687e813.

## Step 10 receipt

Rendered the lazy globe on desktop and mobile with software WebGL. Eight offices summed to 80 simulated events. Checked filters, manual playback, reduced motion mode, context loss, table fallback and canvas removal. Production build, lint, types, 19 Python, 12 Chromium and 2 Go tests passed. Hardware GPU performance remains unmeasured. [Desktop](screenshots/globe-1440.png) · [Mobile](screenshots/globe-390.png) · [PR draft](pr-10.md). Next Step 11.

Step 10 verified at 34e8c3b79e8a33d89dbfac2f5a99bcaa8ab7d619.

## Step 11 receipt

API checked on native PostgreSQL with 1,001 tied timestamps over 21 pages. Verified CSV truncation, formula escaping, Viewer restrictions and private view isolation. API verified at dd25b680e2d8e5a0f4b755a94f804a244b1c05b3. 20 Python tests and 14 Chromium tests passed with lint, type checks and production build. Tested keyboard search, paging, save and reload, downloads, empty and failed queries. [Desktop](screenshots/search-1440.png) · [Mobile](screenshots/search-390.png). Large-scale query latency remains unmeasured. Next Step 12.

Step 11 UI verified at 0c479ed98cbaba0180873995a1db219532037b92.

## Step 12 receipt

21 Python tests passed on PostgreSQL. Ruff, mypy and bytecode compilation passed. The integration scenario created five alerts linked to nine evidence records, with zero duplicate writes on replay. Tested preview isolation, missing data deadlines, admin approval, timestamp boundaries and unmatched inventory. API only. On-demand windows require a prior observation for silence detection. No automatic retraction for late data. Next Step 13.

Step 12 verified at adec3627c1aeaef3759b6e1f9ad21fb18de8e426.

## Step 13 receipt

Scoring API tested on PostgreSQL with 23 Python tests, Ruff and mypy. Two alerts sharing one event cost five points. Example asset risk 41, organization posture 58, stale sources one of two. API verified at 20f9e824de509ae09d46fa2dcd091fc392eddd11. Production build, lint, types and all 14 browser tests passed. Verified loading, keyboard expansion, filtering, empty results, error and retry on [desktop](screenshots/risk-1440.png) and [mobile](screenshots/risk-390.png). Comparisons use current inventory for both days. Next Step 14.

Step 13 verified at f68725efa113663ab91e9d40864f55fbed7c5106.

## Step 14 receipt

24 Python tests passed with Ruff and mypy. Replaying the generated after-hours sign-in twice produced one alert and one case. Verified Employee-024, LAPTOP-104, assignment checks, comment, redacted download and digest, history, audit, invalid transitions, resolution, reopening, access revocation and overdue dashboard totals. API verified at c35139d2db44f7b244251345ecc9ab9400fa1dcd. All 16 browser tests, build, lint and type checks passed. Checked keyboard comment submission, file access, reopening, and zero and one case dashboard totals. [Desktop](screenshots/cases-1440.png) · [Mobile](screenshots/cases-390.png) · [PR draft](pr-14.md). Text attachments only. Next Step 15.

Step 14 UI verified at e04d6999947027c7146cb726d32f5df488df23ce.

## Step 15 receipt

Trained five CPU models and reran training on synthetic sessions. Three ML and 25 gateway tests passed, including feature exclusion, split boundaries, metric arithmetic and rules-only fallback. Ruff and mypy passed. [Protocol](model-evaluation.md). API verified at b20f5b8c8d8507ad35ca31f2032afad8007bbb5d. All 18 browser tests, lint, types and production build passed. Verified keyboard model selection, ranking, versions, loading, missing report and retry on [desktop](screenshots/evaluation-1440.png) and [mobile](screenshots/evaluation-390.png). Synthetic evaluation only. Next Step 16.

Step 15 UI verified at 071d8aa975e822f027d827e27780e261382ca842.

## Step 16 receipt

26 Python tests passed with lint and types. Seed 42 Pune sign-in at 09:04 has 24 prior events and no deviation. The 23:47 sign-in has 27 prior events and falls outside observed hours. Verified cold start, device lookup, feedback and unchanged baselines after later and backfilled events. API verified at 0c83191e907569bb70881374f42b2782885632d1. Production build, lint, types and 18 browser tests passed. Reran both profile widths after correcting hour labels and adding empty and outage checks. [Desktop](screenshots/behavior-1440.png) · [Mobile](screenshots/behavior-390.png). India time only. Next Step 17.

Step 16 UI verified at f9cc4062134b0df34f8f365f9aa38837ed37fdc3.

## Step 17 receipt

27 Python tests passed twice, plus Ruff and mypy. All six expected synthetic citations matched across critical cases, weekly trends, posture changes and a case summary. Checked unsupported requests, misleading payloads, missing evidence, per-user isolation, revocation and deterministic fallback. Ollama routing was simulated. Live model unverified. API verified at 146dd0b15432467e9a4dbdbf7652bfd51126b71d. 18 browser tests passed. After wording and layout corrections the 27 gateway tests, both sidebar checks, lint, types and production build passed. [Desktop](screenshots/sage-1440.png) · [Mobile](screenshots/sage-390.png). Next Step 18.

Step 17 UI verified at b2927083bad928df1833d8990d271b15634d776b.

## Step 18 receipt

28 gateway tests passed with Ruff and mypy. Verified the Pune account, device, event, alert and case edges, cyclic contextual links, unknown nodes, selection citations, permission revocation and a 5,000-event case returning 20 evidence pairs. API verified at aa7054021f6764002f30ce6667ca82e685562eef. All 18 browser tests, lint, types and build passed. Verified expansion, evidence, filters, zoom, playback, keyboard list and SAGE selection at both widths. [Desktop](screenshots/graph-1440.png) · [Mobile](screenshots/graph-390.png) · [PR draft](pr-18.md). Expansion is limited to 12 contextual observations. Next Step 19.

Step 18 UI verified at 548bb8fb00152067190f06f8dc399ccf0a0d7025.

## Step 19 receipt

29 Python tests passed with Ruff and mypy. A 12-minute silence followed by replay and recovery produced one heartbeat alert, one device, two heartbeat observations and two inventory revisions. Verified conflicts, late updates and dashboard totals. API verified at b7503b3f001902caaffc3500bfba273b31106fd7. All 20 browser tests, lint, types and build passed. Inspected [desktop](screenshots/endpoints-1440.png) and [phone](screenshots/endpoints-390.png). Detection runs on demand. Next Step 20.

## Step 20 receipt

Step 19 UI verified at 72d548006c4072b202385956073cec6d89749c6c. Cloud API passed 30 Python tests, Ruff and mypy. Covered duplicate and conflicting replays, late arrivals, invalid records, separate accounts, resource filtering, redaction and an alert through case triage. Offline only. API verified at 8e02befbfc5c655fdcdb9c8b2d578a2b07c4c6e4. Build, types, lint and 20 previous browser tests passed. Both new tests passed on rerun after targeting the keyboard button. Inspected [desktop](screenshots/cloud-1440.png) and [phone](screenshots/cloud-390.png). Filters are per page. Next Step 21.

## Step 21 receipt

Step 20 UI verified at 1d9a102fad7ca7b5510a1e0af13b3e343498a3f3. Lab API passed 31 gateway tests, Ruff and mypy including all 15 replays, pause, isolation, scoped reset, expiry, cleanup, case, offline SAGE and graph. API verified at f744b3367c95b19fa5badebe11cf8e264a52e36d. All 24 browser tests passed. Rechecked both lab journeys after label styling, plus build, lint and types. [Desktop](screenshots/lab-1440.png) · [Phone](screenshots/lab-390.png). Playback requires an open tab. Next Step 22.

## Step 22 receipt

Step 21 UI verified at 8976e077d46d5473f99c14ca97cf6717d5d5b8b1. 32 gateway tests passed with Ruff and mypy. Five controls reconciled to one covered, two gaps, one exception and one unassessed. Checked held but expired evidence, expired exceptions, overdue review, audit search and auditor write rejection. Retention targets do not purge data. API verified at 44b85c4f135897b1cf2ab54bb9926a08db04e366. Build, types, lint and five targeted account and register browser tests passed. [Desktop](screenshots/governance-1440.png) · [Phone](screenshots/governance-390.png). Next Step 23.

## Step 23 receipt

Step 22 UI verified at 709d68402d8c265241866255a233a22bd659393f. 33 gateway tests passed plus Ruff and mypy. Verified ten PDF templates, 47 search matches against CSV, a three-page PDF, immutable repeat download, scheduled and duplicate jobs, revoked access, expiry and lab reset. Inspected PDF page breaks. API verified at 8b0ae2360cd91245efb45558e9851ed0103a34fd. Build, types, lint and four lab and report browser tests passed. [Desktop](screenshots/reports-1440.png) · [Phone](screenshots/reports-390.png). Start the worker for one-time schedules. Next Step 24.

## Step 24 receipt

Step 23 UI verified at 647ad2f2ea3326bf3fce0187dd643a81e6982b4a. 34 gateway tests passed with Ruff and mypy. Tested all three internal effects, self-approval, expiry, edit invalidation, stale decisions, rejection, cancellation and concurrent retries from two author sessions. API verified at 4c755fb4eb71adaa617fe30ed570722e2d4e2525. Build, lint, types and two independent browser journeys passed after correcting the action selector. [Desktop](screenshots/workflows-1440.png) · [Phone](screenshots/workflows-390.png). Queue refresh is manual. Next Step 25.

## Step 25 receipt

Step 24 UI verified at f24c33b73d8e5ebeb8980a8bb0c9b24bf74ecfa9. 35 gateway tests passed with Ruff and mypy. Verified eight paths, quiet hours, deduplication, retry limits, recovery, secret rejection, body redaction and lab dispatch denial. Local payloads only. API verified at 0425cb10365e75966cf8b7db1628f545f469635d. Type checks, lint, production build and two browser tests passed. [Desktop](screenshots/integrations-1440.png) · [Phone](screenshots/integrations-390.png) · [PR draft](pr-25.md). Next Step 26.

## Step 26 receipt

Step 25 UI verified at 65bc53529d5d9d7e07c2649f25f249ef8fd7904a. [Benchmark](performance.md) met the local target at 1,099.6 events per second over 60 seconds, p95 451 ms to WebSocket receipt, no loss or duplicates. 36 gateway tests and three Chromium account journeys passed. Lint and types passed. No dashboard source change. Next Step 27.

## Step 27 receipt

Step 26 verified at ca536329ad5dc1bd8e81bafa5388e8de22646aba. 42 gateway tests passed with Ruff and mypy, including five roles, two tenants, assurance, unheld deletion and evidence hold. [Privacy review](privacy-review.md) lists open operational work. Access changes verified at 493fb790feaba0d7d81a225397667a05c2903ce2. Parsed five CI jobs, checked shell syntax and uv lock locally. Hosted audits and Docker scanner unverified. Next Step 28.

## Step 28 receipt

Step 27 CI verified at 2174014434f1c0b0a6287fc2dfd7c2a91fd2ccc5. Two clean staged-source archives used cached locked dependencies, fresh builds and separate PostgreSQL clusters. Each passed 183 gateway, 32 browser, three ML and two Go tests (220), including physical outage and graph/PDF agreement. No retries, skips or observed flakes in these runs. Lint, type checks, builds and vet passed. An earlier workspace interruption and Go VCS stamping failure were excluded. Set GOFLAGS=-buildvcs=false for archives without .git. Gateway coverage 94.51%, training 98% separately, projection 53.9%. See [verification](verification.md) for exclusions. Next expand Go tests and prepare operations.

Step 28 suite verified at 57c23803712b72a8a351ee982d4063fbb1121254. Two fresh projection archives then passed five Go tests, vet and build. Statement coverage rose to 82.4%. The suite now contains 223 cases. Next Step 29.

## Step 29 · Telemetry

Projection verified at df31a437e0245e8ffd8899789d85146656055652. Gateway suite passed 189 tests with 94.69% coverage. Parsed monitoring YAML and four Grafana panels. No live Prometheus or Grafana run. Next verify admin UI and recovery.

Monitoring verified at 30a29d531dc10126a82d43512f8fd9de4a8534cb. Both operations browser checks passed with 80 synthetic deliveries, empty state, keyboard refresh and recovery from 503. Production build, lint and type checks passed. [Desktop](screenshots/ops-1440.png) · [Mobile](screenshots/ops-390.png). Next packaging and recovery.

## Step 29 receipt

UI verified at aa2896cc2adaf79c55839231f801102c185529da. Next standalone build served the landing page and included the gateway rewrite. Lint and types passed. Local PostgreSQL startup, worker restart, failed readiness, encrypted restore and previous gateway startup passed. 43 counts matched in 767 ms on the tiny fixture. [Runbook](operations.md) records parsed manifests, seven Kubernetes schema checks and outstanding container and cluster validation. Next Step 30.

## Step 30 · Demo check

Packaging verified at 7e56211dc0b6719ade8166a83f14c0152c10d4ee. Fresh npm ci, locked uv sync, build, native PostgreSQL migration, lint and type checks passed. The [tour](tour.md) passed twice with a separate reviewer and a PDF matching the graph case. [Report screenshot](screenshots/portfolio-1440.png). Next finish the release comparison.

## Step 30 receipt

Tour verified at 6a4cbb05af0aafff1f76a5387b53c0d6f3e0d22b. Final clean source run passed 232 tests with no skips or retries. Gateway 189 at 94.69% lines, Chromium 35, Go five at 82.4% statements and offline training three. Lint, types, Go vet, Go build and Next production build passed. Starlette and Authlib deprecation warnings remain. Local links and all 53 commit references in [history](history.md) verified against the remote branch.

[Release draft](pr-30.md) lists test mappings, outstanding targets and follow-ups. All guide stages have receipts. No live deployment, merge, outbound delivery or release publication. Resume with git fetch origin, compare sentinel/build to main and verify the current documentation commit against the remote before addressing follow-ups. Hosted CI results unavailable during this run.

## Guide sequence

- [x] 01 · Project architecture and GitHub setup
- [x] 02 · Design system and branding
- [x] 03 · Premium landing page
- [x] 04 · Authentication and organization management
- [x] 05 · Dashboard foundation
- [x] 06 · Database architecture
- [x] 07 · Synthetic enterprise data generator
- [x] 08 · Real-time event ingestion
- [x] 09 · Live event monitoring
- [x] 10 · Interactive 3D globe
- [x] 11 · Log search and filtering
- [x] 12 · Defensive detection engine
- [x] 13 · Risk scoring system
- [x] 14 · Incident management
- [x] 15 · Machine learning integration
- [x] 16 · Behaviour analytics
- [x] 17 · AI security assistant
- [x] 18 · Investigation graph
- [x] 19 · Endpoint monitoring
- [x] 20 · Cloud security monitoring
- [x] 21 · Simulation laboratory
- [x] 22 · Compliance dashboard
- [x] 23 · Automated reporting
- [x] 24 · Approved automation workflows
- [x] 25 · Notifications and integrations
- [x] 26 · Performance optimization
- [x] 27 · Security and privacy review
- [x] 28 · Automated testing
- [x] 29 · Deployment and monitoring
- [x] 30 · Documentation and demonstration

Step 04 checks completed with 12 Python and 11 Chromium tests, lint, types and production build. Authlib and Starlette reported HTTPX deprecation warnings.

## Post-merge · Period comparison

Started sentinel/insights from merged main cbec3dba5a8f7eb0304667ef0221bb1e53816582. The gateway now compares adjacent receipt windows by severity. All 192 gateway tests passed against disposable PostgreSQL, including three period-specific fixtures. Next connect the interactive chart and verify layouts at both widths.

## Command Centre redesign

Comparison API verified at e6a61a2b4bdab72cfbadec93bd8af363370b8cab. Added grouped navigation, palette search, a severity ring, interval inspection, peak selection, prior-period overlay and CSV. Lint, types and production build passed. All 35 existing Chromium tests passed with expanded account checks at both widths. A separate 36th test checked loading and an empty current period against prior activity. Exports matched the API for every bucket. The [desktop](screenshots/insights-1440.png), [phone](screenshots/insights-390.png), [light desktop](screenshots/insights-light-1440.png) and [light phone](screenshots/insights-light-390.png) captures use the synthetic preview. Refresh is manual. Recheck the remote branch and hosted CI before merge.
