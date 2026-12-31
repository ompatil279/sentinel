# Live feed performance

Use only an empty disposable database. The harness applies migrations, creates a temporary organization with random credentials and leaves the data for inspection. Dispose of that database after each run. Never point it at a shared installation.

```sh
export DATABASE_URL=postgresql://sentinel@127.0.0.1:55432/postgres
export SENTINEL_DISPOSABLE=yes PYTHONPATH=services/api-gateway
uv run python benchmarks/replay.py
# With a fresh disposable database for each command
SENTINEL_RATE=1100 SENTINEL_LIVE=66000 uv run python benchmarks/replay.py
SENTINEL_RATE=1000 SENTINEL_LIVE=600000 uv run python benchmarks/replay.py
```

For the baseline use commit 65bc53529d5d9d7e07c2649f25f249ef8fd7904a with the same benchmark script. Run the benchmark from that checkout. Counts must be multiples of 250. The last command is a longer reproduction option.

## Measurement boundary

The host exposed 9 logical processors, AMD EPYC 9V74, 9.7 GiB RAM and a 4.9 GiB memory-backed temporary filesystem. PostgreSQL 19 ran locally with default durability settings. CPU shares were variable. Each run loaded 1,000,000 synthetic request rows over roughly 81 days, registered the full inventory, analyzed events and warmed up with 1,000 simulator events. One authenticated in-process FastAPI producer sent 250 events per call. A Python worker drained the outbox with a 10 ms idle poll. One authenticated WebSocket reader recorded receipt of each decoded packet. Latency begins immediately before batch submission. It excludes upstream collection, load generator scheduling delay, external network and browser paint. The standalone worker normally sleeps one second when idle. No Kafka or Go path is measured.

## Results

| Run | Events | Submit s | Visible s | Events/s | p50 ms | p95 ms | p99 ms | Final lag s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline burst | 15,000 | 19.956 | 26.793 | 560 | 9,376 | 12,298 | 12,509 | 6.837 |
| Batched burst | 15,000 | 5.229 | 5.506 | 2,724 | 229 | 626 | 705 | 0.278 |
| Paced at 1,100 per second | 66,000 | 59.845 | 60.024 | 1,099.6 | 255 | 451 | 556 | 0.179 |

All three runs completed without rejected submissions, missing IDs, duplicate receipts or pending outbox rows. The paced run ended at 1,067,000 stored events including warm-up. This one-minute local result meets the throughput and p95 targets within the measurement boundary above. It does not predict public deployment capacity.

Valid batches now use one ordered insert with a transactional outbox. Invalid batches roll back to a savepoint and retry per record to preserve rejection indices. Projection and delivery updates operate on 250 rows at once. A transient projection failure retries that batch. The WebSocket reads up to 250 rows per packet, with 5 ms active and 250 ms idle waits. Monitor database connection churn at higher subscriber counts.

## Query and rendering checks

The two historical loads took 43.93 and 38.41 seconds. EXPLAIN ANALYZE on latest 50 IDs used events_time (0.177 and 0.129 ms). An empty recent-day count used events_feed (0.134 and 0.025 ms). These are warm index probes, not comprehensive dashboard query timings. Separate Chromium account tests measured navigation to 14 virtual rows over 80 observations at phone width (181 and 148 ms) and desktop width (142 and 186 ms). Each measurement is a single sample. Browser work overlapped parts of seeding. No rendering speedup is claimed.
