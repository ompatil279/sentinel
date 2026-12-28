# Decisions

1. Keep a single modular FastAPI process until queues or compute need independent scaling. PostgreSQL is the durable store. No telemetry or user data is required by these probes.
2. Route browser checks through Next.js. Only the server resolves GATEWAY_URL. It accepts no caller-provided destination, validates upstream responses with Zod from packages/shared-types and forwards no raw error text. The same types validate client data. Keep dashboard and gateway loopback-only during development.
3. Separate gateway liveness from dependency readiness. Use a fresh, time-bounded connection per probe for local development. At scale revisit connection pooling, probe rate limits and external visibility. Keep liveness independent to avoid restart loops.
4. Use npm workspaces and uv locks. Keep Compose confined to local infrastructure. Introduce UI primitives in packages/ui at Step 02 and tenant migrations before any customer-facing data features.

## Telemetry isolation

The trusted gateway must resolve the organization from an authenticated principal before entering gateway.events.tenant on an idle connection. SET LOCAL selects a restricted NOLOGIN role and transaction-scoped tenant setting. All ten telemetry tables enforce row policies. Composite foreign keys prevent cross-tenant references. A missing setting yields no rows. The GUC is trusted application context, so never expose arbitrary SQL or direct credentials to callers.

Use a dedicated cluster for the local demo. Migration 003 creates sentinel_telemetry if absent and expects a migration operator with role creation rights. The test cluster uses a privileged bootstrap login and explicitly drops privileges within telemetry transactions. For hosted use isolate the migration account, grant only SET capability for the telemetry role to a dedicated runtime login and keep identity and operator access separate. Privileged operators can bypass RLS. Retention settings are stored, with automatic deletion deferred. Held evidence rejects deletion and the runtime role cannot alter hold status.
