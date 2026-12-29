"use client";
import { useEffect, useState } from "react";
import { Navigation, Button } from "@sentinel/ui";
import { ShieldCheck, Activity, Server, ChevronRight } from "lucide-react";
import Link from "next/link";
import "./risk.css";

type Points = Record<string, number>;
type Entity = {
  id: string;
  kind: string;
  name: string;
  score: number;
  previous: number;
  factors: Points;
  last_seen: string | null;
};
type Snapshot = {
  as_of: string;
  posture: number;
  risk: number;
  losses: Points;
  coverage: { stale: number; total: number };
};
type Report = Snapshot & {
  previous: Snapshot;
  entities: Entity[];
  policy: string;
  provenance: string;
  run_id: string | null;
};

function Change({
  delta,
  positive = false,
}: {
  delta: number;
  positive?: boolean;
}) {
  return (
    <span
      className={
        delta === 0 ? "" : delta > 0 === positive ? "improved" : "worse"
      }
    >
      {delta > 0 ? "+" : ""}
      {delta} pts
    </span>
  );
}
function Factors({ points, loss = false }: { points: Points; loss?: boolean }) {
  return (
    <div className="breakdown">
      {Object.entries(points).map(([name, value]) => (
        <div key={name}>
          <span>{name}</span>
          <div className="rail">
            <div style={{ width: value * 2 + "%" }} />
          </div>
          <strong>
            {loss && value ? "−" : ""}
            {value}
          </strong>
        </div>
      ))}
    </div>
  );
}
export default function Risk() {
  const [data, set] = useState<Report>(),
    [error, fail] = useState(false),
    [q, filter] = useState(""),
    [limit, more] = useState(10);
  useEffect(() => {
    const ac = new AbortController();
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    fetch("/api/dashboard/risk", {
      cache: "no-store",
      signal: AbortSignal.any([ac.signal, AbortSignal.timeout(15000)]),
    })
      .then(async (r) => {
        if (r.status === 401) location.replace("/account");
        if (!r.ok) throw Error();
        set(await r.json());
      })
      .catch(() => {
        if (!ac.signal.aborted) fail(true);
      });
    return () => {
      ac.abort();
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  const rows =
    data?.entities.filter((e) =>
      (e.kind + " " + e.name).toLowerCase().includes(q.trim().toLowerCase()),
    ) ?? [];
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/search">Search logs</Link>
      </Navigation>
      <main className="wrap assessment">
        <div className="label">Assessment · Last 24 hours</div>
        <h1>Risk &amp; posture</h1>
        {error ? (
          <div role="alert">
            Scores unavailable.{" "}
            <Button onClick={() => location.reload()}>Retry</Button>
          </div>
        ) : !data ? (
          <p role="status">Calculating scores…</p>
        ) : (
          <>
            <p>
              {data.policy} · {data.provenance} data ·{" "}
              {new Date(data.as_of)
                .toISOString()
                .slice(0, 16)
                .replace("T", " ")}{" "}
              UTC
            </p>
            <div className="pair">
              <section>
                <h2>
                  <ShieldCheck />
                  Organization posture
                </h2>
                <div className="posture">
                  <div
                    className="ring"
                    style={{
                      background:
                        "conic-gradient(var(--cyan) " +
                        data.posture +
                        "%,var(--line) 0)",
                    }}
                  >
                    <strong>
                      {data.posture}
                      <small>/100</small>
                    </strong>
                  </div>
                  <Factors points={data.losses} loss />
                </div>
                <p>
                  <Change
                    delta={data.posture - data.previous.posture}
                    positive
                  />{" "}
                  from {data.previous.posture} yesterday · Higher is healthier
                </p>
              </section>
              <section>
                <h2>
                  <Activity />
                  Peak entity risk
                </h2>
                <div className="peak">
                  <strong>
                    {data.entities.length ? data.risk : "—"}
                    <small>/100</small>
                  </strong>
                  {data.entities.length > 0 && (
                    <span>
                      <Change delta={data.risk - data.previous.risk} /> from{" "}
                      {data.previous.risk} yesterday
                    </span>
                  )}
                </div>
                <div className="rail">
                  <div
                    style={{
                      width: (data.entities.length ? data.risk : 0) + "%",
                    }}
                  />
                </div>
                <p>
                  Higher is riskier · <Server size={15} />{" "}
                  {data.coverage.total - data.coverage.stale} of{" "}
                  {data.coverage.total} sources current
                </p>
              </section>
            </div>
            <section>
              <div className="riskTools">
                <h2>Entities · {rows.length}</h2>
                <input
                  type="search"
                  aria-label="Filter entities"
                  placeholder="Filter by name or type"
                  value={q}
                  onChange={(e) => {
                    filter(e.target.value);
                    more(10);
                  }}
                />
              </div>
              {!rows.length && (
                <p role="status">
                  {data.entities.length
                    ? "No matching entities"
                    : "No inventory available. Scores reflect missing inputs."}
                </p>
              )}
              {rows.slice(0, limit).map((e) => (
                <details key={e.kind + e.id}>
                  <summary>
                    <ChevronRight size={16} />
                    <strong>
                      {e.name}
                      <small>{e.kind}</small>
                    </strong>
                    <div className="rail">
                      <div style={{ width: e.score + "%" }} />
                    </div>
                    <b>{e.score}</b>
                    <Change delta={e.score - e.previous} />
                  </summary>
                  <div className="explanation">
                    <div>
                      <strong>Risk contribution</strong>
                      <p>Previous score {e.previous}</p>
                      <p>
                        {e.last_seen
                          ? "Last seen " +
                            new Date(e.last_seen)
                              .toISOString()
                              .slice(0, 16)
                              .replace("T", " ") +
                            " UTC"
                          : "No observations in 24 hours"}
                      </p>
                    </div>
                    <Factors points={e.factors} />
                  </div>
                </details>
              ))}
              {limit < rows.length && (
                <Button variant="outline" onClick={() => more(limit + 10)}>
                  Show more
                </Button>
              )}
            </section>
            <p>
              Changes compare two adjacent days using current inventory. Silent
              sources reduce posture. Open an entity to see its score
              calculation.
            </p>
          </>
        )}
      </main>
    </>
  );
}
