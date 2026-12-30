"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, useEffect } from "react";
import { Button, Navigation } from "@sentinel/ui";
import { Search, Clock3, Monitor, UserRound } from "lucide-react";
import "./behavior.css";

type Observation = { event_id: string; occurred_at: string; category: string };
type Profile = {
  current: Observation & {
    identity: string | null;
    asset: string | null;
    office: string | null;
    provenance: string;
  };
  baseline: {
    cold: boolean;
    sample: number;
    days: number;
    hours: number[];
    sign_ins: number;
    recent: number;
    daily: number | null;
    drift: number | null;
    apps: string[];
    devices: string[];
    transfers: number;
    transfer_bytes: number;
    median_bytes: number | null;
    deviations: string[];
  };
  previous: Observation[];
  cases: { id: string; title: string }[];
  feedback: string | null;
};
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function when(value: string) {
  return clock.format(new Date(value));
}
export default function Behavior() {
  return (
    <Suspense fallback={<p role="status">Loading profile…</p>}>
      <Initial />
    </Suspense>
  );
}
function Initial() {
  const query = useSearchParams();
  return <Activity key={query.toString()} query={query.toString()} />;
}
function Activity({ query }: { query: string }) {
  const initial = new URLSearchParams(query);
  const [data, set] = useState<Profile>(),
    [busy, wait] = useState(!!initial.get("name")),
    [message, notify] = useState(""),
    [kind, choose] = useState(
      initial.get("kind") === "device" ? "device" : "identity",
    ),
    [lookup, edit] = useState(initial.get("name") ?? "");
  const [target, search] = useState(initial.get("name") ? query : "");
  useEffect(() => {
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    return () => {
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  useEffect(() => {
    if (!target) return;
    const ac = new AbortController();
    fetch("/api/dashboard/behavior?" + target, {
      cache: "no-store",
      signal: AbortSignal.any([ac.signal, AbortSignal.timeout(12000)]),
    })
      .then(async (r) => {
        if (r.status === 401) location.replace("/account");
        if (!r.ok)
          throw Error(
            r.status === 404
              ? "No matching observations."
              : r.status === 403
                ? "Investigator access required."
                : "Profile unavailable. Try again.",
          );
        const report = await r.json();
        if (!ac.signal.aborted) set(report);
      })
      .catch((e) => {
        if (!ac.signal.aborted) notify(e.message);
      })
      .finally(() => {
        if (!ac.signal.aborted) wait(false);
      });
    return () => ac.abort();
  }, [target]);
  function load(type: string, name: string, event?: string) {
    const params = new URLSearchParams({ kind: type, name: name.trim() });
    if (event) params.set("event", event);
    choose(type);
    edit(name);
    if (target === params.toString()) params.set("retry", "1");
    wait(true);
    notify("");
    set(undefined);
    search(params.toString());
  }
  const params = new URLSearchParams(target),
    type = params.get("kind") ?? "identity",
    name = params.get("name") ?? "";
  const b = data?.baseline,
    c = data?.current;
  async function feedback(verdict: string) {
    if (!data) return;
    wait(true);
    notify("");
    try {
      const token = await (
        await fetch("/api/auth/challenge", {
          cache: "no-store",
          signal: AbortSignal.timeout(7000),
        })
      ).json();
      const r = await fetch("/api/dashboard/behavior/feedback", {
        method: "POST",
        body: JSON.stringify({
          kind: type,
          event_id: data.current.event_id,
          verdict,
        }),
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token.csrf,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
      set({ ...data, feedback: verdict });
      notify("Review saved.");
    } catch {
      notify("Review could not be saved.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/cases">Investigations</Link>
      </Navigation>
      <main className="wrap behavior">
        <div className="label">Behaviour analytics</div>
        <h1>Activity profiles</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(kind, lookup);
          }}
        >
          <select
            aria-label="Profile type"
            disabled={busy}
            value={kind}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="identity">Identity</option>
            <option value="device">Device</option>
          </select>
          <input
            disabled={busy}
            required
            value={lookup}
            onChange={(e) => edit(e.target.value)}
            aria-label="External ID"
            placeholder={kind === "identity" ? "Employee-024" : "LAPTOP-104"}
          />
          <Button type="submit" disabled={busy || !lookup.trim()}>
            <Search size={15} />
            Find
          </Button>
        </form>
        <div role="status">{busy ? "Loading profile…" : message}</div>
        {!data && !busy && !message && (
          <p>
            Enter an exact identity or device ID to review its latest activity.
          </p>
        )}
        {data && b && c && (
          <>
            <div className="profileTitle">
              <div>
                <h2>
                  {type === "identity" ? <UserRound /> : <Monitor />} {name}
                </h2>
                <p>
                  {c.provenance} · {c.office ?? "Unknown office"} ·{" "}
                  {when(c.occurred_at)} IST · {c.category}
                </p>
              </div>
              <select
                aria-label="Review observation"
                value={c.event_id}
                disabled={busy}
                onChange={(e) => load(type, name, e.target.value || undefined)}
              >
                <option value="">Latest observation</option>
                {[c, ...data.previous].map((r) => (
                  <option key={r.event_id} value={r.event_id}>
                    {when(r.occurred_at)} · {r.category}
                  </option>
                ))}
              </select>
            </div>
            <div className="profileGrid">
              <section>
                <h2>
                  <Clock3 size={19} /> Activity by hour · IST
                </h2>
                <p>
                  {b.sample} prior events across {b.days} active days
                </p>
                <div className="hist" aria-label="Hourly counts">
                  {b.hours.map((n, i) => (
                    <div
                      key={i}
                      title={i + "h · " + n + " prior events"}
                      className={
                        Number(
                          new Date(c.occurred_at).toLocaleString("en-GB", {
                            timeZone: "Asia/Kolkata",
                            hour: "2-digit",
                            hourCycle: "h23",
                          }),
                        ) === i
                          ? "chosen"
                          : ""
                      }
                    >
                      <span className="sr-only">
                        {i}h {n} events
                      </span>
                      <div
                        style={{
                          height: (100 * n) / Math.max(1, ...b.hours) + "%",
                        }}
                      />
                      {i % 4 === 0 && (
                        <small>{i.toString().padStart(2, "0")}</small>
                      )}
                    </div>
                  ))}
                </div>
                <p>
                  Amber marks the selected hour. Blue bars show earlier
                  activity.
                </p>
                <dl>
                  {[
                    [
                      "Sign-ins",
                      b.sign_ins +
                        " total · " +
                        (b.daily ?? "—") +
                        " per active day",
                    ],
                    ["Previous hour", b.recent + " sign-ins"],
                    [
                      "Transfers",
                      b.transfers +
                        " · " +
                        b.transfer_bytes.toLocaleString("en-US") +
                        " bytes",
                    ],
                    ["Applications", b.apps.length],
                    [
                      "After-hours drift",
                      b.drift === null
                        ? "Insufficient history"
                        : b.drift + " percentage points",
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <details>
                  <summary>Observed devices and apps</summary>
                  {[...b.devices, ...b.apps].map((x) => (
                    <p key={x}>{x}</p>
                  ))}
                </details>
              </section>
              <section>
                <div className="label">Assessment</div>
                <h2>
                  {b.cold
                    ? "Insufficient history"
                    : b.deviations.join(" · ") || "Within observed pattern"}
                </h2>
                <p>
                  {b.cold
                    ? "Five prior events are needed for comparison."
                    : "Based on prior observations in the same stream over 30 days."}
                </p>
                {c.asset && type === "identity" && (
                  <button
                    disabled={busy}
                    onClick={() => load("device", c.asset!, c.event_id)}
                  >
                    <Monitor size={16} />
                    {c.asset}
                  </button>
                )}
                {c.identity && type === "device" && (
                  <button
                    disabled={busy}
                    onClick={() => load("identity", c.identity!, c.event_id)}
                  >
                    <UserRound size={16} />
                    {c.identity}
                  </button>
                )}
                <h3>Investigator feedback</h3>
                <div className="flex gap-2 flex-wrap">
                  {["expected", "unexpected"].map((v) => (
                    <button
                      disabled={busy}
                      key={v}
                      aria-pressed={data.feedback === v}
                      onClick={() => feedback(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <h3>Linked cases · {data.cases.length}</h3>
                {data.cases.map((r) => (
                  <Link
                    className="underline block"
                    key={r.id}
                    href={"/cases?case=" + r.id}
                  >
                    {r.title}
                  </Link>
                ))}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
