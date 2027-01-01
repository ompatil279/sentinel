"use client";
import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Layers,
  CheckCircle2,
  Timer,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { workspace, useSessionRefresh } from "../workspace-api";

type Snapshot = {
  checked: string;
  pending: number;
  stalled: number;
  oldest: string | null;
  history: { bucket: string; total: number; delivered: number }[];
};
export default function Operations() {
  useSessionRefresh();
  const [view, set] = useState<Snapshot>();
  const [error, fail] = useState("");
  const [busy, load] = useState(true);
  const refresh = useCallback(async () => {
    load(true);
    fail("");
    try {
      set(await workspace<Snapshot>("operations"));
    } catch (e) {
      set(undefined);
      fail((e as Error).message);
    } finally {
      load(false);
    }
  }, []);
  useEffect(() => {
    const start = window.setTimeout(refresh, 0);
    return () => window.clearTimeout(start);
  }, [refresh]);
  const history = view?.history ?? [];
  const total = history.reduce((a, b) => a + b.total, 0);
  const delivered = history.reduce((a, b) => a + b.delivered, 0);
  const max = Math.max(1, ...history.map((b) => b.total));
  return (
    <main className="wrap">
      <div className="flex justify-between items-center gap-2">
        <Link
          className="inline-flex gap-2 items-center text-cyan-300 text-sm"
          href="/dashboard"
        >
          <ArrowLeft size={16} />
          Command Centre
        </Link>
        <button
          onClick={refresh}
          disabled={busy}
          className="flex items-center gap-2"
        >
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>
      <div className="mt-10 mb-6">
        <p className="label text-cyan-300 flex gap-2 items-center">
          <Activity size={17} />
          Workspace · Administration
        </p>
        <h1 className="mt-2">Service operations</h1>
        <p>Follow event delivery from intake to the live feed.</p>
      </div>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {busy && <p role="status">Checking delivery…</p>}
      {view && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              {
                name: "Received · 12h",
                value: total,
                icon: Layers,
                color: "text-cyan-300",
              },
              {
                name: "Delivered · 12h",
                value: delivered,
                icon: CheckCircle2,
                color: "text-emerald-300",
              },
              {
                name: "Pending",
                value: view.pending,
                icon: Timer,
                color: "text-sky-300",
              },
              {
                name: "Stalled",
                value: view.stalled,
                icon: TriangleAlert,
                color: view.stalled ? "text-amber-300" : "text-slate-400",
              },
            ].map(({ name, value, icon: Icon, color }) => (
              <div
                key={name}
                className="border border-slate-800 rounded-2xl bg-[#101827] p-4 md:p-6"
              >
                <Icon className={color} size={20} />
                <div className="text-sm mt-4">{name}</div>
                <strong className="text-3xl tabular-nums">
                  {value.toLocaleString("en-US")}
                </strong>
              </div>
            ))}
          </div>
          <section className="p-5 md:p-7">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h2 style={{ fontSize: 22, margin: 0 }}>Hourly intake</h2>
              <span className="font-mono text-xs">UTC · 12 HOURS</span>
            </div>
            <p className="text-sm mt-2">
              Events grouped by arrival hour, including the current hour.
            </p>
            {!total ? (
              <p className="py-16 text-center">
                No events received in this window.
              </p>
            ) : (
              <div className="flex gap-1 md:gap-4 mt-5">
                {history.map((b) => {
                  const hour = new Date(b.bucket).toISOString().slice(11, 13);
                  return (
                    <div
                      key={b.bucket}
                      className="flex-1 text-center font-mono text-xs"
                      aria-label={
                        hour +
                        " UTC, " +
                        b.total +
                        " received, " +
                        b.delivered +
                        " delivered"
                      }
                      role="img"
                    >
                      <div className="h-36 bg-slate-800/50 flex flex-col justify-end rounded-md mb-2">
                        <div
                          className="bg-linear-to-t from-cyan-700 to-cyan-300 rounded-t-sm"
                          style={{ height: (b.total / max) * 100 + "%" }}
                        />
                      </div>
                      {hour}
                    </div>
                  );
                })}
              </div>
            )}
            {total > 0 && (
              <details className="mt-5 text-sm">
                <summary className="cursor-pointer text-cyan-300">
                  Hourly counts
                </summary>
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      <th>UTC</th>
                      <th>Received</th>
                      <th>Delivered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((b) => (
                      <tr key={b.bucket}>
                        <td>
                          {new Date(b.bucket).toISOString().slice(11, 16)}
                        </td>
                        <td>{b.total}</td>
                        <td>{b.delivered}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </section>
          <div className="flex justify-between flex-wrap gap-4 mt-5 text-sm">
            <p className={view.stalled ? "warn" : ""}>
              {view.oldest
                ? "Oldest undelivered · " + new Date(view.oldest).toUTCString()
                : "No undelivered events"}
              {view.stalled > 0 &&
                " · Inspect worker logs after five attempts."}
            </p>
            <Link
              className="text-cyan-300 flex items-center gap-2"
              href="/health"
            >
              Service probes <ArrowRight size={15} />
            </Link>
          </div>
          <p className="mt-3 text-xs">
            Checked {new Date(view.checked).toUTCString()} · Queue counts cover
            all hours.
          </p>
        </>
      )}
    </main>
  );
}
