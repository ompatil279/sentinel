"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ShieldCheck,
  RefreshCw,
  Database,
  Server,
  Clock3,
  CheckCircle2,
  CircleAlert,
  Radio,
  ChevronDown,
} from "lucide-react";
import { Snapshot } from "@sentinel/shared-types";
import { Stack } from "../stack";
export default function Page() {
  const [data, set] = useState<Snapshot | null>(null);
  const [error, fail] = useState(false);
  const [busy, loading] = useState(true);
  const pending = useRef(false);
  const check = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    loading(true);
    try {
      const response = await fetch("/api/status", {
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw Error();
      set(Snapshot.parse(await response.json()));
      fail(false);
    } catch {
      set(null);
      fail(true);
    } finally {
      loading(false);
      pending.current = false;
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(check, 0);
    const timer = setInterval(check, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [check]);
  const ok = data?.api && data.database;
  const title = error
    ? "Status unavailable"
    : !data
      ? "Checking services…"
      : !data.api
        ? "Gateway unreachable"
        : data.database === null
          ? "Readiness unknown"
          : ok
            ? "All systems operational"
            : "Database unavailable";
  const Icon = ok ? CheckCircle2 : busy ? Activity : CircleAlert;
  const services = [
    {
      icon: Server,
      name: "API gateway",
      detail: "FastAPI",
      path: "/health",
      state: data?.api,
      description:
        "Checks whether the gateway responds with a valid liveness result.",
    },
    {
      icon: Database,
      name: "PostgreSQL",
      detail: "Primary database",
      path: "/ready",
      state: data?.database,
      description:
        "The gateway opens a database connection and runs SELECT 1. A failed check returns HTTP 503.",
    },
  ];
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <div className="brand flex items-center gap-2">
            <ShieldCheck size={32} color="var(--cyan)" />
            Sentinel <span>AI</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Radio size={17} /> Auto-refresh · 30s
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="flex items-center justify-between">
          <h1>System health</h1>
          <button
            onClick={check}
            aria-disabled={busy}
            className="flex items-center gap-2"
          >
            <RefreshCw
              size={16}
              className={busy ? "motion-safe:animate-spin" : ""}
            />
            {busy ? "Checking" : "Refresh"}
          </button>
        </div>
        <section className="hero" aria-live="polite">
          <Stack />
          <div className="relative">
            <div
              className={
                "label flex items-center gap-2 " + (ok ? "good" : "warn")
              }
            >
              <Icon size={18} /> Platform status
            </div>
            <h2>{title}</h2>
            <div className="flex items-center gap-2 text-sm">
              <Clock3 size={16} />
              {data
                ? "Last checked " +
                  new Date(data.checked).toISOString().slice(11, 19) +
                  " UTC"
                : error
                  ? "Refresh to try again"
                  : "Waiting for first result"}
            </div>
          </div>
        </section>
        <section className="panel">
          <div className="row flex items-center justify-between">
            <h3>Service checks</h3>
            <span className="text-sm">
              {data
                ? services.filter((s) => s.state).length + " of 2 healthy"
                : "No results"}
            </span>
          </div>
          {services.map(
            ({ icon: Symbol, name, detail, path, state, description }) => (
              <details key={name}>
                <summary className="row">
                  <span className="tile">
                    <Symbol size={21} />
                  </span>
                  <span>
                    <strong>{name}</strong>
                    <small>{detail}</small>
                  </span>
                  <code>GET {path}</code>
                  <span
                    className={
                      "badge " +
                      (state ? "good" : state === false ? "warn" : "")
                    }
                  >
                    <i />
                    {state
                      ? "Healthy"
                      : state === false
                        ? "Unavailable"
                        : busy
                          ? "Checking"
                          : "Unknown"}
                  </span>
                  <ChevronDown className="arrow" size={17} />
                </summary>
                <p>
                  GET {path} · {description}
                </p>
              </details>
            ),
          )}
        </section>
        <footer className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Activity size={16} />
            Probe duration {data ? data.ms + " ms" : "—"}
          </span>
          <span>Sentinel AI · v0.1.0</span>
        </footer>
        <Link className="inline-block mt-5 text-sm underline" href="/preview">
          Component preview
        </Link>
      </main>
    </>
  );
}
