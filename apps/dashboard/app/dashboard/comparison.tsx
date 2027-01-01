"use client";
import { useState } from "react";
import { Download, LocateFixed } from "lucide-react";
import type { Summary } from "@sentinel/shared-types";

const bands = ["All", "Low", "Medium", "High"];
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const fmt = (n: number) => n.toLocaleString("en-US");
export function Comparison({ data }: { data: Summary }) {
  const [band, filter] = useState(0);
  const [selected, inspect] = useState(29);
  const [compare, toggle] = useState(true);
  const values = data.comparison.map((row) =>
    band ? row[band - 1] : sum(row),
  );
  const before = values.slice(0, 30),
    current = values.slice(30);
  const peak = current.indexOf(Math.max(...current));
  const total = sum(current),
    prior = sum(before);
  const top = Math.max(1, ...current, ...(compare ? before : []));
  const step = { "1h": 2, "24h": 48, "7d": 336 }[data.window] * 60000;
  const stamp = (index: number) =>
    new Date(Date.parse(data.as_of) - (29 - index) * step).toISOString();
  const label = (index: number) => stamp(index).slice(5, 16).replace("T", " ");
  const x = (i: number) => (i * 900) / 29;
  const y = (v: number) => 170 - (154 * v) / top;
  const points = (series: number[]) =>
    series.map((v, i) => x(i) + "," + y(v)).join(" ");
  function download() {
    const csv = [
      "mode,start_exclusive_utc,end_inclusive_utc,low,medium,high",
      ...data.comparison.map((row, i) =>
        [
          data.stored ? "workspace" : "preview",
          stamp(i - 31),
          stamp(i - 30),
          ...row,
        ].join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "sentinel-" + data.window + "-comparison.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="compare">
      <div className="compareTop">
        <b>
          {fmt(total)} <small>events</small>
        </b>
        <button
          aria-label="Export all intervals as CSV"
          title="Export all intervals as CSV"
          onClick={download}
        >
          <Download size={16} /> CSV
        </button>
      </div>
      <div className="bandRow" role="group" aria-label="Event severity">
        {bands.map((name, i) => (
          <button
            key={name}
            aria-pressed={band === i}
            onClick={() => filter(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="legend">
        <span>Current</span>
        <button aria-pressed={compare} onClick={() => toggle(!compare)}>
          Previous
        </button>
        {compare && (
          <span>
            {prior
              ? ((total / prior - 1) * 100).toLocaleString("en-US", {
                  maximumFractionDigits: 1,
                  signDisplay: "exceptZero",
                }) + "%"
              : total
                ? "No prior events"
                : "No change"}
          </span>
        )}
      </div>
      <div className="plot">
        <svg
          viewBox="0 0 900 180"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="signal-fill" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".38" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[16, 54.5, 93, 131.5, 170].map((v) => (
            <line
              key={v}
              x2="900"
              y1={v}
              y2={v}
              stroke="var(--line)"
              strokeDasharray="4 6"
            />
          ))}
          <polygon
            points={"0,170 " + points(current) + " 900,170"}
            fill="url(#signal-fill)"
          />
          {compare && (
            <polyline
              points={points(before)}
              fill="none"
              stroke="var(--prior)"
              strokeWidth="2"
              strokeDasharray="7 5"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <polyline
            points={points(current)}
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={x(selected)}
            x2={x(selected)}
            y2="170"
            stroke="currentColor"
            strokeDasharray="3 3"
          />
        </svg>
        <i
          style={{
            left: (selected / 29) * 100 + "%",
            top: (y(current[selected]) / 180) * 100 + "%",
          }}
        />
        <input
          type="range"
          min={0}
          max={29}
          value={selected}
          aria-label="Inspect interval"
          aria-valuetext={
            label(selected) + " UTC, " + current[selected] + " events"
          }
          onChange={(e) => inspect(+e.target.value)}
        />
      </div>
      <div className="axis">
        <span>{data.window} ago</span>
        <span>{step / 60000} min per interval</span>
        <span>{data.stored ? "Now" : "Sample end"}</span>
      </div>
      <div className="reading">
        <output>
          {label(selected)} UTC · <strong>{fmt(current[selected])}</strong>
          {compare && " vs " + fmt(before[selected])}
        </output>
        <button disabled={!total} onClick={() => inspect(peak)}>
          <LocateFixed size={14} />
          Peak
        </button>
      </div>
      {!total && <p role="status">No matching events in this period.</p>}
    </div>
  );
}

export function SeverityMix({ data }: { data: Summary }) {
  const counts = [0, 1, 2].map((i) =>
    sum(data.comparison.slice(30).map((r) => r[i])),
  );
  const start = (100 * counts[0]) / (data.events || 1);
  const end = (100 * (counts[0] + counts[1])) / (data.events || 1);
  return (
    <div className="mix" role="group" aria-label="Severity distribution">
      <div
        className="donut"
        aria-hidden="true"
        style={{
          background: data.events
            ? "conic-gradient(var(--cyan) " +
              start +
              "%, var(--prior) " +
              start +
              "% " +
              end +
              "%, #fc876f " +
              end +
              "%)"
            : "var(--line)",
        }}
      />
      {counts.map((n, i) => (
        <div key={i}>
          <span>{bands[i + 1]}</span>
          <strong>{fmt(n)}</strong>
        </div>
      ))}
    </div>
  );
}
