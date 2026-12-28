"use client";
import { Component, useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Button, Table } from "@sentinel/ui";
import { offices, type Places } from "./locations";
import type { Item } from "./page";
const Scene = dynamic(() => import("./scene"), { ssr: false });
class SafeCanvas extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p>3D view unavailable. Use the location table.</p>
    ) : (
      this.props.children
    );
  }
}
export default function Globe({ rows }: { rows: Item[] }) {
  const [minimum, limit] = useState(0);
  const [progress, seek] = useState(100);
  const [playing, play] = useState(false);
  const [heat, toggle] = useState(true);
  const [country, pick] = useState("All");
  const [fallback, disable] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (progress >= 100) play(false);
      else seek(Math.min(100, progress + 5));
    }, 400);
    return () => clearTimeout(t);
  }, [playing, progress]);
  const filtered = rows.filter((row) => row.severity >= minimum).reverse();
  const sample = filtered.slice(
    0,
    Math.ceil((filtered.length * progress) / 100),
  );
  const places: Places = { counts: {}, paths: {} };
  const totals: Record<string, number> = { India: 0, Unknown: 0 };
  const quality: Record<string, number> = {
    Simulated: 0,
    Approximate: 0,
    Verified: 0,
    Unknown: 0,
  };
  for (const e of sample) {
    const from = e.payload.office ?? "",
      to = e.payload.destination ?? "";
    const known = Object.hasOwn(offices, from);
    const place = known ? "India" : "Unknown";
    totals[place]++;
    if (country !== "All" && place !== country) continue;
    quality[
      !known
        ? "Unknown"
        : e.provenance === "synthetic"
          ? "Simulated"
          : e.payload.location_status === "verified"
            ? "Verified"
            : "Approximate"
    ]++;
    if (!known) continue;
    places.counts[from] = (places.counts[from] ?? 0) + 1;
    if (
      e.category === "transfer" &&
      Object.hasOwn(offices, to) &&
      from !== to
    ) {
      const path = from + "|" + to;
      places.paths[path] = (places.paths[path] ?? 0) + 1;
    }
  }
  return (
    <section className="geo">
      <div className="earth">
        {fallback ? (
          <p>3D view unavailable. Use the location table.</p>
        ) : (
          <SafeCanvas>
            <Scene places={places} heat={heat} onLost={() => disable(true)} />
          </SafeCanvas>
        )}
        <span className="earthlabel">Office locations · Drag to rotate</span>
      </div>
      <div className="geoInfo">
        <h2>Event geography</h2>
        <div className="flex gap-2 flex-wrap items-center">
          <select
            aria-label="Minimum severity"
            value={minimum}
            onChange={(e) => limit(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <option value={i} key={i}>
                {i ? "S" + i + " and up" : "All severities"}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={heat}
              onChange={() => toggle(!heat)}
            />{" "}
            Heatmap
          </label>
        </div>
        <div className="flex gap-3 my-4">
          <Button
            variant="outline"
            onClick={() => {
              if (progress === 100) seek(0);
              play(!playing);
            }}
          >
            {playing ? "Pause playback" : "Play timeline"}
          </Button>
          <input
            aria-label="Timeline"
            type="range"
            className="min-w-0 w-1/2"
            value={progress}
            onChange={(e) => {
              seek(Number(e.target.value));
              play(false);
            }}
          />
        </div>
        <select
          aria-label="Country"
          value={country}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="All">All locations · {sample.length}</option>
          {Object.entries(totals).map(([k, n]) => (
            <option key={k} value={k}>
              {k} · {n}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-3 my-4 text-xs">
          {Object.entries(quality).map(([k, n]) => (
            <span key={k}>
              {k} <strong>{n}</strong>
            </span>
          ))}
        </div>
        <Table label="Office totals">
          <thead>
            <tr>
              <th>Office</th>
              <th>Events</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(places.counts).map(([k, n]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{n}</td>
              </tr>
            ))}
            {quality.Unknown > 0 && (
              <tr>
                <td>Unknown</td>
                <td>{quality.Unknown}</td>
              </tr>
            )}
          </tbody>
        </Table>
        {!Object.keys(places.counts).length && <div>No mapped events</div>}
        <details>
          <summary>Transfer paths ({Object.keys(places.paths).length})</summary>
          {Object.entries(places.paths).map(([k, n]) => (
            <div key={k}>
              {k.replace("|", " → ")} · {n}
            </div>
          ))}
        </details>
      </div>
    </section>
  );
}
