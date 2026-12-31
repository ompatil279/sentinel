"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { Play, RotateCcw, Pause, Radio } from "lucide-react";
import { workspace, useSessionRefresh } from "../workspace-api";
import "./lab.css";
type Lab = {
  runs: number;
  expires_at: string;
  scenario: string | null;
  catalog: { id: string; title: string; expected: string[]; count: number }[];
  speed: number;
  paused: boolean;
  position: number;
  events: {
    category: string;
    event_id: string;
    occurred_at: string;
    payload: { bytes?: number };
  }[];
  alerts: { name: string; case_id: string | null; id: string }[];
};

export default function Laboratory() {
  useSessionRefresh();
  const router = useRouter();
  const [data, set] = useState<Lab>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(true),
    [scenario, choose] = useState("pune"),
    [confirm, ask] = useState(false);
  const send = useCallback(async (body?: object) => {
    wait(true);
    warn("");
    ask(false);
    try {
      const d = await workspace<Lab>("lab", body);
      set(d);
      if (!body) choose(d.scenario ?? "pune");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unable to load lab.";
      if (message.startsWith("Lab session")) {
        set(undefined);
        if (body) warn(message);
      } else
        warn(
          message.includes("Access denied")
            ? "Use a signed-out profile to keep your current workspace separate."
            : message,
        );
    } finally {
      wait(false);
    }
  }, []);
  useEffect(() => {
    const task = setTimeout(() => send(), 0);
    return () => clearTimeout(task);
  }, [send]);
  useEffect(() => {
    if (!data || busy || error || data.paused) return;
    const timer = setTimeout(() => send({ action: "tick" }), 1600 / data.speed);
    return () => clearTimeout(timer);
  }, [data, busy, error, send]);
  const active = data?.catalog.find((s) => s.id === data.scenario);
  const done = active && data?.position === active.count;
  async function investigate(id: string) {
    wait(true);
    try {
      const result = await workspace<{ id: string }>("cases/triage/" + id, {});
      router.push("/cases?case=" + result.id);
    } catch {
      warn("Could not group alerts. Retry or refresh.");
      wait(false);
    }
  }
  return (
    <>
      <Navigation>
        <Link href="/">Overview</Link>
        {data && <Link href="/cases">Cases</Link>}
        {data && <Link href="/reports">Reports</Link>}
      </Navigation>
      <main className="wrap lab">
        <div className="label">NovaTech Industries · Synthetic data</div>
        <h1>Simulation lab</h1>
        {error && (
          <div role="alert">
            {error} <button onClick={() => send()}>Retry</button>
          </div>
        )}
        <div role="status">
          {busy
            ? "Loading lab…"
            : data
              ? "Run " +
                data.runs +
                " of 30 · Expires " +
                new Date(data.expires_at).toISOString().slice(11, 16) +
                " UTC · External actions disabled"
              : "Private 30-minute session · No sign-up required"}
        </div>
        {!data && !busy && !error && (
          <section>
            <h2>Investigate a late-night sign-in</h2>
            <p>
              Replay a fictitious Pune incident, review the alert with SAGE and
              explore the evidence graph. Choose from 15 scenarios in a
              temporary workspace.
            </p>
            <Button onClick={() => send({ action: "open" })}>
              Open private lab →
            </Button>
          </section>
        )}
        {data && (
          <>
            <section className="labTools">
              <label>
                Scenario
                <select
                  value={scenario}
                  disabled={busy || !data.paused}
                  onChange={(e) => choose(e.target.value)}
                >
                  {data.catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Speed
                <select
                  disabled={busy}
                  value={data.speed}
                  onChange={(e) =>
                    send({ action: "speed", speed: Number(e.target.value) })
                  }
                >
                  {[1, 2, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </label>
              <Button
                disabled={busy || !data.paused || data.runs >= 30}
                onClick={() =>
                  send({ action: "start", scenario, speed: data.speed })
                }
              >
                <Play size={15} />
                {active?.id === scenario ? "Replay" : "Start"}
              </Button>
              {active && !done && (
                <button
                  disabled={busy}
                  onClick={() =>
                    send({ action: data.paused ? "resume" : "pause" })
                  }
                >
                  {data.paused ? <Play size={15} /> : <Pause size={15} />}
                  {data.paused ? "Resume" : "Pause"}
                </button>
              )}
              <button disabled={busy} onClick={() => ask(true)}>
                <RotateCcw size={15} />
                Reset
              </button>
              {confirm && (
                <div>
                  Clear this lab’s events, cases and SAGE history? Run quota
                  stays unchanged.
                  <button onClick={() => send({ action: "reset" })}>
                    Clear lab
                  </button>
                  <button onClick={() => ask(false)}>Cancel</button>
                </div>
              )}
            </section>
            <div className="labGrid">
              <section>
                <div className="label">
                  <Radio size={16} />{" "}
                  {done
                    ? "Complete"
                    : !active
                      ? "Ready"
                      : data.paused
                        ? "Paused"
                        : "Running"}
                </div>
                <h2>{active?.title ?? "Choose a scenario"}</h2>
                {active && (
                  <>
                    <progress
                      value={data.position}
                      max={active.count}
                      aria-label="Delivery progress"
                    />
                    <p>
                      {data.position} / {active.count}{" "}
                      {active.count === 1 ? "delivery" : "deliveries"} ·{" "}
                      {data.events.length} unique{" "}
                      {data.events.length === 1 ? "event" : "events"}
                    </p>
                  </>
                )}
                {!data.events.length && (
                  <p>Start a replay to see incoming telemetry.</p>
                )}
                {data.events.map((e) => (
                  <div className="labEvent" key={e.event_id}>
                    <time>
                      {new Date(e.occurred_at).toLocaleTimeString("en-GB", {
                        timeZone: "Asia/Kolkata",
                      })}{" "}
                      IST
                    </time>
                    <strong>{e.category.replaceAll("_", " ")}</strong>
                    <small>
                      {e.category === "new_device"
                        ? "LAPTOP-105"
                        : "LAPTOP-104"}{" "}
                      · Employee-024{" "}
                      {e.payload.bytes ? e.payload.bytes + " bytes" : ""}
                    </small>
                  </div>
                ))}
              </section>
              <section>
                <div className="label">Detection results</div>
                <h2>
                  {data.alerts.length}{" "}
                  {data.alerts.length === 1 ? "alert" : "alerts"}
                </h2>
                <p>
                  Expected ·{" "}
                  {data.catalog
                    .find((c) => c.id === (active?.id ?? scenario))
                    ?.expected.join(", ") || "No alerts"}
                </p>
                {data.alerts.map((a) => (
                  <div key={a.id} className="labAlert">
                    <strong>{a.name}</strong>
                    {a.case_id ? (
                      <Link href={"/cases?case=" + a.case_id}>View case →</Link>
                    ) : (
                      <button disabled={busy} onClick={() => investigate(a.id)}>
                        Investigate →
                      </button>
                    )}
                  </div>
                ))}
                {done && !data.alerts.length && (
                  <p>Processing complete. No rule matched.</p>
                )}
              </section>
            </div>
            <section>
              <div className="label">Guided investigation</div>
              <h2>Pune · 23:47 IST</h2>
              <ol>
                <li>Start Pune after-hours access and select Investigate.</li>
                <li>
                  Choose Ask SAGE, then Summarize this case. Check the cited
                  sign-in.
                </li>
                <li>
                  Close SAGE and open Investigation graph to trace Employee-024
                  to LAPTOP-104.
                </li>
              </ol>
            </section>
          </>
        )}
      </main>
    </>
  );
}
