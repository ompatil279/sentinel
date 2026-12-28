# Decisions

1. Keep a single modular FastAPI process until queues or compute need independent scaling. PostgreSQL is the durable store. No telemetry or user data is required by these probes.
2. Route browser checks through Next.js. Only the server resolves GATEWAY_URL. It accepts no caller-provided destination, validates upstream responses with Zod from packages/shared-types and forwards no raw error text. The same types validate client data. Keep dashboard and gateway loopback-only during development.
3. Separate gateway liveness from dependency readiness. Use a fresh, time-bounded connection per probe for local development. At scale revisit connection pooling, probe rate limits and external visibility. Keep liveness independent to avoid restart loops.
4. Use npm workspaces and uv locks. Keep Compose confined to local infrastructure. Introduce UI primitives in packages/ui at Step 02 and tenant migrations before any customer-facing data features.
