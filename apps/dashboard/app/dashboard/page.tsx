"use client";
import Sage from "../sage";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Activity,
  ShieldCheck,
  Monitor,
  Flame,
  TriangleAlert,
  Clock,
  Radio,
  SlidersHorizontal,
  Command,
  ArrowUp,
} from "lucide-react";
import { Summary, widgets, type Widget } from "@sentinel/shared-types";
import { Navigation, Button, Trend } from "@sentinel/ui";
import "./dashboard.css";
const icons = {
  Posture: ShieldCheck,
  Incidents: TriangleAlert,
  Endpoints: Monitor,
  Risk: Flame,
  Throughput: Activity,
  Sources: Radio,
  SLA: Clock,
};
function metric(data: Summary, key: Widget) {
  const number = (n: number) => n.toLocaleString("en-US");
  switch (key) {
    case "Throughput":
      return (
        <>
          <b>
            {number(data.events)} <small>events</small>
          </b>
          <Trend label="Events per interval" values={data.trend} />
          <div className="flex justify-between mt-3">
            <span>{data.window} ago</span>
            <span>End of sample</span>
          </div>
        </>
      );
    case "Sources":
      return Object.entries(data.sources).map(([name, value]) => (
        <div key={name} className="source">
          <strong>{name}</strong>
          <span className={value === "Healthy" ? "good" : "warn"}>{value}</span>
        </div>
      ));
    case "Posture":
      return (
        <>
          <b>
            {data.posture}
            <small> / 100</small>
          </b>
          Higher is healthier · 24h
        </>
      );
    case "Risk":
      return (
        <>
          <b>
            {data.risk}
            <small> / 100</small>
          </b>
          Higher is riskier · 24h
        </>
      );
    case "Endpoints":
      return (
        <>
          <b>{number(data.endpoints)}</b>Online of {number(data.monitored)}
        </>
      );
    case "Incidents":
      return (
        <>
          <b>{data.incidents}</b>Opened in period
        </>
      );
    case "SLA":
      return (
        <>
          <b>{data.incidents ? data.sla + "%" : "—"}</b>Cases within target
        </>
      );
  }
}
export default function Centre() {
  const [data, set] = useState<Summary | null>(null);
  const [period, change] = useState("24h");
  const [error, warn] = useState("");
  const [draft, edit] = useState<Widget[]>([]);
  const [saving, save] = useState(false);
  const [query, search] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const palette = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!dialog.current?.open) palette.current?.showModal();
      }
    }
    window.addEventListener("keydown", key);
    fetch("/api/dashboard/summary?window=" + period, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      cache: "no-store",
    })
      .then(async (r) => {
        if (r.status === 401) {
          location.replace("/account");
          return;
        }
        const value = Summary.parse(await r.json());
        if (!controller.signal.aborted) set(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) warn("Cannot load the dashboard.");
      });
    return () => {
      controller.abort();
      channel.close();
      window.removeEventListener("keydown", key);
      window.removeEventListener("pageshow", restore);
    };
  }, [period]);
  function choose(p: string) {
    palette.current?.close();
    search("");
    if (period !== p) {
      set(null);
      warn("");
      change(p);
    }
  }
  async function apply() {
    if (!data || saving) return;
    save(true);
    warn("");
    try {
      const csrf = (
        await (
          await fetch("/api/auth/challenge", {
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          })
        ).json()
      ).csrf;
      const result = await fetch("/api/dashboard/layout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({
          organization: data.organization,
          widgets: draft,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if ([401, 409].includes(result.status)) {
        location.reload();
        return;
      }
      if (!result.ok) throw Error();
      set({ ...data, widgets: draft });
      dialog.current?.close();
    } catch {
      warn("Could not save your layout.");
    } finally {
      save(false);
    }
  }
  const periods = ["1h", "24h", "7d"];
  const commands = periods.filter((p) =>
    ("Show " + p).toLowerCase().includes(query.toLowerCase()),
  );
  const logs = "search logs".includes(query.toLowerCase());
  const account = "Account settings"
    .toLowerCase()
    .includes(query.toLowerCase());
  return (
    <div className="centre">
      <Navigation>
        <button
          aria-label="Command palette"
          onClick={() => palette.current?.showModal()}
        >
          <Command size={16} /> K
        </button>
        <Link href="/events">Live events</Link>
        <Link href="/account">Account</Link>
      </Navigation>
      <main className="wrap">
        {!data ? (
          error ? (
            <div role="alert">
              {error} <Button onClick={() => location.reload()}>Retry</Button>
            </div>
          ) : (
            <div role="status">Loading dashboard…</div>
          )
        ) : (
          <>
            <div className="label">
              {data.name} ·{" "}
              {data.stored
                ? "Workspace events, cases, scores and inventory"
                : "Synthetic preview · Cases, SLA and inventory from workspace"}
            </div>
            <div className="toolbar">
              <h1>Command Centre</h1>
              <div className="flex gap-2">
                {periods.map((p) => (
                  <button
                    key={p}
                    aria-pressed={p === period}
                    onClick={() => choose(p)}
                  >
                    {p}
                  </button>
                ))}
                <button
                  aria-label="Customize widgets"
                  onClick={() => {
                    edit(data.widgets);
                    warn("");
                    dialog.current?.showModal();
                  }}
                >
                  <SlidersHorizontal size={18} />
                </button>
              </div>
            </div>
            <nav
              aria-label="Workspace tools"
              className="flex flex-wrap gap-4 mb-5 text-sm"
            >
              <Link href="/risk">Explore risk factors →</Link>
              <Link href="/cases">Investigations →</Link>
              <Link href="/evaluation">Model evaluation →</Link>
              <Link href="/behavior">Behaviour profiles →</Link>
              <Link href="/endpoints">Endpoint inventory →</Link>
              <Link href="/cloud">Cloud audit →</Link>
              <Link href="/governance">Internal compliance →</Link>
              <Link href="/reports">Reports →</Link>
              <Link href="/workflows">Approvals →</Link>
              <Link href="/integrations">Integrations →</Link>
              <Link href="/operations">Service operations →</Link>
              <Sage />
            </nav>
            <div className="widgets">
              {data.widgets.map((key) => {
                const Icon = icons[key];
                return (
                  <section className={"widget " + key} key={key}>
                    <h2>
                      <Icon size={18} />
                      {key}
                    </h2>
                    {metric(data, key)}
                  </section>
                );
              })}
            </div>
            <dialog
              ref={dialog}
              aria-label="Customize widgets"
              onCancel={(e) => {
                if (saving) e.preventDefault();
              }}
            >
              <h2>Customize widgets</h2>
              {[...draft, ...widgets.filter((k) => !draft.includes(k))].map(
                (k, i) => (
                  <div className="option" key={k}>
                    <label>
                      <input
                        type="checkbox"
                        checked={draft.includes(k)}
                        disabled={saving}
                        onChange={() =>
                          edit(
                            draft.includes(k)
                              ? draft.filter((x) => x !== k)
                              : [...draft, k],
                          )
                        }
                      />{" "}
                      {k}
                    </label>
                    {draft.includes(k) && i > 0 && (
                      <button
                        disabled={saving}
                        aria-label={"Move " + k + " up"}
                        onClick={() => {
                          const next = [...draft];
                          next.splice(i, 1);
                          next.splice(i - 1, 0, k);
                          edit(next);
                        }}
                      >
                        <ArrowUp size={14} />
                      </button>
                    )}
                  </div>
                ),
              )}
              {error && <div role="alert">{error}</div>}
              <div className="flex gap-3 mt-5">
                <Button disabled={!draft.length || saving} onClick={apply}>
                  Save layout
                </Button>
                <Button
                  variant="outline"
                  disabled={saving}
                  onClick={() => dialog.current?.close()}
                >
                  Cancel
                </Button>
              </div>
            </dialog>
            <dialog
              ref={palette}
              aria-label="Commands"
              onClose={() => search("")}
            >
              <input
                type="search"
                placeholder="Find a command"
                aria-label="Find a command"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {commands.map((p) => (
                <button key={p} onClick={() => choose(p)}>
                  Show {p}
                </button>
              ))}
              {logs && <Link href="/search">Search logs</Link>}
              {account && <Link href="/account">Account settings</Link>}
              {!account && !logs && !commands.length && (
                <span>No commands found</span>
              )}
              <button onClick={() => palette.current?.close()}>Close</button>
            </dialog>
          </>
        )}
      </main>
    </div>
  );
}
