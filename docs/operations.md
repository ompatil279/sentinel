# Operations and recovery

## Isolated Compose trial

Use Compose v2 with environment-backed secrets and a fresh disposable PostgreSQL volume. Supply a unique URL-safe POSTGRES_PASSWORD before first startup and keep the corresponding local DATABASE_URL in sync. Never reuse the example credentials on shared infrastructure. Export distinct high-entropy METRICS_TOKEN and GRAFANA_PASSWORD values privately. From the repository root run

```sh
stack() { docker compose --env-file .env -f infrastructure/docker/compose.yaml -f infrastructure/docker/stack.yaml "$@"; }
stack --profile app --profile monitor config --quiet
stack --profile app --profile monitor up -d --build
stack --profile app --profile monitor ps -a
stack --profile app restart ingest
```

The migration service must exit successfully before the API and workers start. Visit http://127.0.0.1:3000/health and inspect the protected queue as an owner. In Grafana on port 3001 add a Prometheus data source with UID sentinel-prom at http://prometheus:9090 and import [gateway.json](../infrastructure/monitoring/gateway.json). Check targets and rules on port 9090. Omit the monitor profile to run the application alone. Metrics are per process. Scrape each replica directly when scaling. The demo stack uses a privileged local database account and unencrypted internal networking. Keep it isolated.

## Kubernetes rehearsal

Build both Dockerfiles in infrastructure/docker from repository root. The web build fixes the internal DNS name gateway and port 8000. The API image also runs ingestion, reporting and migrations. Load the two local tags in a private test cluster or replace the tags with reviewed immutable registry digests. Use a dedicated namespace and a compatible PostgreSQL server. Configure secret sentinel-config with DATABASE_URL, DASHBOARD_ORIGIN and METRICS_TOKEN. Supply the migration job with a separate credential capable of role creation on managed installations. Validate application grants and row policies before any shared use.

1. Preserve current image digests, configuration and a verified encrypted restore point. Pause writes during incompatible schema changes.
2. Run server-side dry runs for both files under infrastructure/kubernetes. Apply migrate.yaml and wait for `kubectl wait --for=condition=complete job/migrate --timeout=310s`. Use a new job name for subsequent releases. Inspect failed jobs before proceeding.
3. Apply app.yaml. Observe rollout status for gateway, dashboard, reports and ingest. The two HTTP services use liveness and readiness probes. Workers restart on process exit. Verify actual processing with a disposable queued event and report.
4. Keep gateway private. Restrict network access to the dashboard and authorized monitoring. Use TLS and WebSocket upgrades at a trusted ingress, match the configured origin exactly, and configure identity assurance before shared use. No ingress or public deployment is provided.
5. For rollback, quiesce workers and writers. Restore prior image digests and configuration or use `kubectl rollout undo deployment/NAME` for each compatible deployment. Do not reverse edited migration checksums. If incompatible, restore to an isolated database, check counts and evidence relationships, reconcile writes since backup, then redirect the prior revision. Recheck readiness, sign-in, intake and report delivery before reopening access.

## Encrypted backup drill

On Linux with PostgreSQL 19 binaries in PATH, Python 3.12, curl, Git, GNU tar and a locked .venv, reserve loopback ports 55879 and 58079 on a single-user disposable machine. Run from repository root with no shared database credentials.

```sh
uv sync --locked
ROLLBACK_REF=df31a437e0245e8ffd8899789d85146656055652 bash infrastructure/recovery.sh
```

The drill creates a temporary trust-authenticated loopback cluster, applies migrations, creates three organizations, checks gateway startup and restarts the ingestion process. It requires readiness HTTP 503 and liveness HTTP 200 during the outage. It compresses a stopped cluster, encrypts it using Fernet with an ephemeral key and restores into a different data directory using the same binary. It compares every public table count, then launches the previous gateway code with current dependencies. Temporary key and cluster files are deleted on exit. The drill buffers the small archive in memory.

Local result on PostgreSQL 19 was 43 equal table counts, including three organizations and 18 migration records, with 767 ms from decryption through count comparison. The previous gateway returned ready and healthy. This excludes backup, application startup and traffic cutover. It does not establish production recovery objectives. For durable backups use scheduled encrypted physical backups and continuous WAL archiving, protected off-site storage, separate managed keys, access logging and regular isolated point-in-time restores. Verify checksums, record contents and held evidence in addition to counts.

## Validation boundary

Strict Kubernetes 1.34 schemas checked seven objects. Compose, alert and dashboard files were parsed locally. No container, registry, cluster, Grafana or Prometheus runtime was available. Image pulls, data source provisioning, alert evaluation, ingress, failover and server-side admission remain open checks.
