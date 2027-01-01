# Decisions

1. Keep a single modular FastAPI process until queues or compute need independent scaling. PostgreSQL is the durable store. No telemetry or user data is required by these probes.
2. Route browser checks through Next.js. Only the server resolves GATEWAY_URL. It accepts no caller-provided destination, validates upstream responses with Zod from packages/shared-types and forwards no raw error text. The same types validate client data. Keep dashboard and gateway loopback-only during development.
3. Separate gateway liveness from dependency readiness. Use a fresh, time-bounded connection per probe for local development. At scale revisit connection pooling, probe rate limits and external visibility. Keep liveness independent to avoid restart loops.
4. Use npm workspaces and uv locks. Keep Compose confined to local infrastructure. Shared components live in packages/ui. Apply tenant migrations before running the application.

## Telemetry isolation

The trusted gateway must resolve the organization from an authenticated principal before entering gateway.events.tenant on an idle connection. SET LOCAL selects a restricted NOLOGIN role and transaction-scoped tenant setting. All ten telemetry tables enforce row policies. Composite foreign keys prevent cross-tenant references. A missing setting yields no rows. The GUC is trusted application context, so never expose arbitrary SQL or direct credentials to callers.

Use a dedicated cluster for the local demo. Migration 003 creates sentinel_telemetry if absent and expects a migration operator with role creation rights. The test cluster uses a privileged bootstrap login and explicitly drops privileges within telemetry transactions. For hosted use isolate the migration account, grant only SET capability for the telemetry role to a dedicated runtime login and keep identity and operator access separate. Privileged operators can bypass RLS. Retention settings are stored, with automatic deletion deferred. Held evidence rejects deletion and the runtime role cannot alter hold status.

## Runtime topology

```mermaid
flowchart TD
    Browser[Analyst browser] --> Web[Next.js dashboard]
    Web -->|HTTP and WebSocket| API[FastAPI gateway]
    API --> Auth[Session and membership]
    Auth --> DB[(PostgreSQL)]
    API --> Domain[Scoped domain services]
    Domain --> DB
    DB -->|Transactional outbox| Ingest[Ingestion worker]
    Ingest -->|Feed cursor| DB
    DB -->|Queued jobs| Reports[Report worker]
    Reports -->|Private snapshots| DB
    API --> Spans[Local trace buffer]
    Prom[Prometheus] -->|Bearer scrape| API
    Grafana --> Prom
```

The dashboard proxies application requests. The server rechecks the active workspace. Workers poll PostgreSQL independently. The optional Go projection consumes synthetic JSONL via Kafka and writes a restricted projection to ClickHouse. The core investigation works without that profile. Offline training publishes an evaluation file, separate from live rule decisions.

## Evidence and approval

```mermaid
flowchart TD
    Event[Validated event] --> Rule[Windowed rule evaluation]
    Event --> Risk[Entity risk factors]
    Rule --> Alert[Alert and supporting IDs]
    Alert --> Case[Investigator groups a case]
    Case --> Graph[Evidence graph]
    Case --> SAGE[Cited summary]
    Case --> PDF[Private incident PDF]
    Case --> Draft[Internal action draft]
    Draft --> Review{Second analyst}
    Review -->|Reject or revise| Draft
    Review -->|Approve revision| Approved[Approved proposal]
    Approved -->|Explicit execution| Task[Internal task and audit]
```

The graph and report preserve the case identifier. SAGE has no path to execution. An edit requires another review. The [walkthrough](tour.md) ends after approval and PDF verification. The [workflow test](../tests/workflows.spec.ts) also executes a reviewed internal task.
