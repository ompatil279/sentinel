"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { FlaskConical, ChartNoAxesColumn } from "lucide-react";
import "./evaluation.css";

const metrics = {
  f1: "F1",
  precision: "Precision",
  recall: "Recall",
  pr_auc: "PR-AUC",
  fpr: "False positive rate",
  fnr: "False negative rate",
  daily: "Alerts / analyst / day",
  latency: "P95 latency",
};
type Metric = keyof typeof metrics;
type Model = Record<
  Metric | "threshold" | "tp" | "fp" | "tn" | "fn",
  number
> & { name: string };
type Report = {
  seed: number;
  benchmark: string;
  training: number;
  normal_training: number;
  validation: number;
  holdout: number;
  positives: number;
  analysts: number;
  models: Model[];
  versions: Record<string, string>;
};
function value(key: Metric, n: number) {
  if (key === "daily") return n.toFixed(2);
  if (key === "latency") return n.toFixed(3) + " ms";
  return n.toFixed(3);
}
export default function Evaluation() {
  const [data, set] = useState<Report | null>(),
    [error, fail] = useState(false);
  const [metric, change] = useState<Metric>("f1"),
    [name, select] = useState("");
  useEffect(() => {
    const ac = new AbortController();
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    fetch("/api/dashboard/evaluation", {
      cache: "no-store",
      signal: AbortSignal.any([AbortSignal.timeout(10000), ac.signal]),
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
  const lower = ["latency", "daily", "fpr", "fnr"].includes(metric);
  const rows = data
    ? [...data.models].sort(
        (a, b) => (a[metric] - b[metric]) * (lower ? 1 : -1),
      )
    : [];
  const current = rows.find((m) => m.name === name) ?? rows[0];
  const scale =
    metric === "latency" || metric === "daily"
      ? Math.max(0.001, ...rows.map((r) => r[metric]))
      : 1;
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/risk">Risk</Link>
      </Navigation>
      <main className="wrap bench">
        <div className="label">
          <FlaskConical size={15} /> Synthetic benchmark
        </div>
        <h1>Model evaluation</h1>
        {error ? (
          <div role="alert">
            Evaluation unavailable.{" "}
            <Button onClick={() => location.reload()}>Retry</Button>
          </div>
        ) : data === undefined ? (
          <p role="status">Loading benchmark…</p>
        ) : !data ? (
          <p role="status">
            No valid report available. Detection continues with rules only.
          </p>
        ) : (
          <>
            <p>
              Seed {data.seed} · {data.benchmark} · 90 simulated days · Rules
              remain active
            </p>
            <div className="splits">
              {[
                ["Training", data.training, "Days 01–60"],
                ["Validation", data.validation, "Days 61–75"],
                ["Holdout", data.holdout, "Days 76–90"],
                ["Positives", data.positives, "In holdout"],
              ].map(([title, n, sub]) => (
                <section key={title}>
                  {title}
                  <strong>{n.toLocaleString("en-US")}</strong>
                  {sub}
                </section>
              ))}
            </div>
            <div className="models">
              <section>
                <div className="controls">
                  <h2>
                    <ChartNoAxesColumn size={19} /> Compare models
                  </h2>
                  <select
                    aria-label="Comparison metric"
                    value={metric}
                    onChange={(e) => {
                      change(e.target.value as Metric);
                      select("");
                    }}
                  >
                    {Object.entries(metrics).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="hint">
                  {metric === "daily"
                    ? "Estimated workload"
                    : lower
                      ? "Lower is better"
                      : "Higher is better"}{" "}
                  · Select a model for details
                </p>
                {rows.map((m) => (
                  <button
                    className="score"
                    key={m.name}
                    aria-pressed={m === current}
                    onClick={() => select(m.name)}
                  >
                    <span>{m.name}</span>
                    <strong>{value(metric, m[metric])}</strong>
                    <span className="bar">
                      <span
                        style={{ width: (100 * m[metric]) / scale + "%" }}
                      />
                    </span>
                  </button>
                ))}
              </section>
              <section aria-live="polite">
                <div className="label">Holdout results</div>
                <h2>{current.name}</h2>
                <p>Threshold {current.threshold.toFixed(5)}</p>
                <dl>
                  {(Object.keys(metrics) as Metric[]).map((k) => (
                    <div key={k}>
                      <dt>{metrics[k]}</dt>
                      <dd>{value(k, current[k])}</dd>
                    </div>
                  ))}
                </dl>
                <div className="outcomes">
                  <span>
                    Detected <b>{current.tp}</b>
                  </span>
                  <span>
                    Missed <b>{current.fn}</b>
                  </span>
                  <span>
                    False alarms <b>{current.fp}</b>
                  </span>
                  <span>
                    True negatives <b>{current.tn}</b>
                  </span>
                </div>
              </section>
            </div>
            <details>
              <summary>Method and software versions</summary>
              <p>
                Training used late sign-in bursts and high-volume transfers.
                Holdout used early transfers and daytime bursts. Isolation
                Forest and the autoencoder fit only the{" "}
                {data.normal_training.toLocaleString("en-US")} normal training
                sessions. Validation F1 selected each threshold.
              </p>
              <p>
                PR-AUC uses average precision. Daily alerts assume{" "}
                {data.analysts} analysts. P95 measures 100 single-session CPU
                predictions. Results apply only to these synthetic scenarios.
              </p>
              <p>
                {Object.entries(data.versions)
                  .map(([k, v]) => k + " " + v)
                  .join(" · ")}
              </p>
            </details>
          </>
        )}
      </main>
    </>
  );
}
