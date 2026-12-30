"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Button, Navigation } from "@sentinel/ui";
import { Monitor, RefreshCw, Upload } from "lucide-react";
import { useSessionRefresh, workspace } from "../workspace-api";
import "./endpoints.css";

type Device = {
  name: string;
  owner: string | null;
  id: string;
  platform: string | null;
  criticality: number | null;
  applications: string[];
  state: string;
  last_seen: string | null;
  risk: number;
  inventory_source: string | null;
};
type Inventory = {
  organization: string;
  can_import: boolean;
  provenance: string;
  devices: Device[];
};
type History = {
  revisions: {
    observed_at: string;
    source: string;
    platform: string;
    criticality: number;
    owner_ref: string;
  }[];
  heartbeats: { occurred_at: string; source: string }[];
  alerts: { observed_at: string; case_id: string | null }[];
};
function date(value: string | null) {
  return value
    ? new Date(value).toISOString().slice(0, 19).replace("T", " ") + " UTC"
    : "No heartbeat";
}
export default function Endpoints() {
  useSessionRefresh();
  const [data, set] = useState<Inventory>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(true);
  const [q, search] = useState(""),
    [state, filter] = useState("All"),
    [detail, show] = useState<{ device: Device; history: History }>(),
    [limit, more] = useState(20);
  const [pending, file] = useState<File>(),
    [notice, notify] = useState("");
  useEffect(() => {
    let active = true;
    workspace<Inventory>("endpoints")
      .then((d) => {
        if (active) set(d);
      })
      .catch((e) => {
        if (active) warn(e.message);
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(task: () => Promise<void>) {
    wait(true);
    warn("");
    notify("");
    show(undefined);
    try {
      await task();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to refresh");
      if (e instanceof Error && e.message.includes("Access denied"))
        set(undefined);
    } finally {
      wait(false);
    }
  }
  async function refresh() {
    set(await workspace<Inventory>("endpoints"));
  }
  async function upload() {
    if (!pending || !data) return;
    if (pending.size > 1024 * 1024) throw Error("Choose JSON up to 1 MiB.");
    let parsed;
    try {
      parsed = JSON.parse(await pending.text());
    } catch {
      throw Error("Choose a valid JSON file.");
    }
    if (parsed?.organization && parsed.organization !== data.organization)
      throw Error("File belongs to another workspace.");
    const result = await workspace<{
      inventory_updates: number;
      new_heartbeats: number;
    }>("endpoints", { ...parsed, organization: data.organization });
    notify(
      result.inventory_updates +
        " inventory updates · " +
        result.new_heartbeats +
        " new heartbeats",
    );
    await refresh();
  }
  const rows =
    data?.devices.filter(
      (d) =>
        (state === "All" || d.state === state) &&
        [d.name, d.platform, d.owner, ...d.applications]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    ) ?? [];
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/risk">Risk</Link>
      </Navigation>
      <main className="wrap inventory">
        <div className="label">Endpoint monitoring</div>
        <div className="fleetHeader">
          <h1>Device inventory</h1>
          <button onClick={() => run(refresh)} disabled={busy}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p role="status">{busy ? "Checking devices…" : notice}</p>
        {data && (
          <>
            <p>
              {data.provenance} stream · Stale after 10 minutes ·{" "}
              {data.devices.length} devices
            </p>
            <div className="fleetCounts">
              {["All", "Online", "Stale", "Unknown"].map((s) => (
                <button
                  key={s}
                  aria-pressed={s === state}
                  onClick={() => {
                    filter(s);
                    more(20);
                    show(undefined);
                  }}
                >
                  {s}
                  <strong>
                    {s === "All"
                      ? data.devices.length
                      : data.devices.filter((d) => d.state === s).length}
                  </strong>
                </button>
              ))}
            </div>
            <div className="fleetTools">
              <input
                type="search"
                aria-label="Filter devices"
                placeholder="Find device, owner, platform or app"
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  more(20);
                  show(undefined);
                }}
              />
              {data.can_import && (
                <details>
                  <summary>Import approved inventory</summary>
                  <label>
                    Inventory and heartbeat JSON
                    <input
                      type="file"
                      accept=".json"
                      onChange={(e) => file(e.target.files?.[0])}
                    />
                  </label>
                  <Button
                    disabled={!pending || busy}
                    onClick={() => run(upload)}
                  >
                    <Upload size={15} />
                    Import JSON
                  </Button>
                </details>
              )}
            </div>
            <div className="fleetGrid">
              <section>
                <h2>Devices · {rows.length}</h2>
                {!rows.length && <p>No matching devices</p>}
                {rows.slice(0, limit).map((d) => (
                  <button
                    className="fleetRow"
                    key={d.id}
                    disabled={busy}
                    aria-pressed={detail?.device.id === d.id}
                    onClick={() =>
                      run(async () =>
                        show({
                          device: d,
                          history: await workspace<History>(
                            "endpoints/" + d.id,
                          ),
                        }),
                      )
                    }
                  >
                    <Monitor size={18} />
                    <span>
                      <strong>{d.name}</strong>
                      <small>
                        {d.owner ?? "Unassigned"} ·{" "}
                        {d.platform ?? "Unknown platform"}
                      </small>
                    </span>
                    <span
                      className={
                        d.state === "Stale"
                          ? "warn"
                          : d.state === "Online"
                            ? "good"
                            : ""
                      }
                    >
                      {d.state}
                      <small>Risk {d.risk}</small>
                    </span>
                  </button>
                ))}
                {limit < rows.length && (
                  <button onClick={() => more(limit + 20)}>Show more</button>
                )}
              </section>
              <section>
                {!detail ? (
                  <>
                    <h2>Device history</h2>
                    <p>
                      Select a device to inspect inventory revisions, heartbeat
                      history and alerts.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="label">{detail.device.state}</div>
                    <h2>{detail.device.name}</h2>
                    <p>Last seen · {date(detail.device.last_seen)}</p>
                    <p>
                      Criticality {detail.device.criticality ?? "unknown"} / 5 ·
                      Risk {detail.device.risk} / 100
                    </p>
                    <h3>Linked applications</h3>
                    <p>
                      {detail.device.applications.join(" · ") ||
                        "None recorded"}
                    </p>
                    {detail.device.last_seen && (
                      <Link
                        className="underline"
                        href={{
                          pathname: "/behavior",
                          query: { kind: "device", name: detail.device.name },
                        }}
                      >
                        Device profile →
                      </Link>
                    )}
                    <h3>Heartbeat alerts · {detail.history.alerts.length}</h3>
                    {detail.history.alerts.map((r, i) => (
                      <p key={i}>
                        {date(r.observed_at)}{" "}
                        {r.case_id && (
                          <Link href={"/cases?case=" + r.case_id}>
                            Open case
                          </Link>
                        )}
                      </p>
                    ))}
                    <h3>Heartbeat history</h3>
                    {detail.history.heartbeats.map((r, i) => (
                      <p key={i}>
                        {r.source} · {date(r.occurred_at)}
                      </p>
                    ))}
                    <h3>Inventory revisions</h3>
                    {detail.history.revisions.map((r, i) => (
                      <p key={i}>
                        {r.source} · {r.platform} · {r.owner_ref} · C
                        {r.criticality}
                        <small>{date(r.observed_at)}</small>
                      </p>
                    ))}
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
