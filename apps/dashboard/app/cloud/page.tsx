"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { Cloud, RefreshCw, ShieldCheck, Globe2 } from "lucide-react";
import { useSessionRefresh, workspace } from "../workspace-api";
import "../endpoints/endpoints.css";
import "./cloud.css";

type Entry = {
  event_id: string;
  original_id: string;
  alias: string;
  region: string;
  service: string;
  operation: string;
  change_kind: string;
  unusual: boolean;
  unapproved: boolean;
  resources: string[];
  actor: string | null;
  case_id: string | null;
  occurred_at: string;
  received_at: string;
};
type Data = {
  organization: string;
  can_import: boolean;
  more: boolean;
  feeds: {
    alias: string;
    stale: boolean;
    regions: string[];
    latest: string;
    received: string;
  }[];
  events: Entry[];
};
const stamp = (v: string) =>
  new Date(v).toISOString().slice(0, 19).replace("T", " ") + " UTC";
const filters = ["All", "Admin", "Unusual region", "Failed"];
export default function Audit() {
  useSessionRefresh();
  const [data, set] = useState<Data>(),
    [busy, wait] = useState(true),
    [error, warn] = useState(""),
    [notice, notify] = useState("");
  const [selected, select] = useState<Entry>(),
    [filter, choose] = useState("All"),
    [resource, focus] = useState(""),
    [offset, move] = useState(0);
  useEffect(() => {
    let live = true;
    workspace<Data>("cloud")
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) warn(e.message);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, []);
  async function load(key = "", start = 0, form?: FormData) {
    wait(true);
    warn("");
    notify("");
    select(undefined);
    try {
      if (form && data) {
        const file = form.get("file");
        if (!(file instanceof File) || file.size > 1048576)
          throw Error("Choose a JSON file up to 1 MiB.");
        let records;
        try {
          records = JSON.parse(await file.text()).Records;
        } catch {}
        if (!Array.isArray(records))
          throw Error("Choose a CloudTrail file with a Records array.");
        const split = (name: string) =>
          String(form.get(name))
            .split(/[\s,]+/)
            .filter(Boolean);
        const result = await workspace<{
          accepted: number;
          duplicates: number;
          rejected: number[];
        }>("cloud", {
          organization: data.organization,
          alias: form.get("alias"),
          account: form.get("account"),
          regions: split("regions"),
          unapproved: split("unapproved"),
          Records: records,
        });
        notify(
          result.accepted +
            " imported · " +
            result.duplicates +
            " duplicates · " +
            result.rejected.length +
            " rejected" +
            (result.rejected.length
              ? " (rows " + result.rejected.map((n) => n + 1).join(", ") + ")"
              : ""),
        );
      }
      const query = new URLSearchParams({ offset: String(start) });
      if (key) query.set("resource", key);
      set(await workspace<Data>("cloud?" + query));
      move(start);
      focus(key);
      choose("All");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to refresh");
      set(undefined);
    } finally {
      wait(false);
    }
  }
  function matches(e: Entry, f: string) {
    return (
      f === "All" || (f === "Unusual region" ? e.unusual : e.change_kind === f)
    );
  }
  const rows = data?.events.filter((e) => matches(e, filter)) ?? [];
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/cases">Cases</Link>
      </Navigation>
      <main className="wrap inventory cloud" aria-busy={busy}>
        <div className="label">CloudTrail · Read-only monitoring</div>
        <div className="fleetHeader">
          <h1>Cloud audit</h1>
          <button disabled={busy} onClick={() => load(resource, offset)}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
        <p role="status">{busy ? "Checking activity…" : notice}</p>
        {error && <p role="alert">{error}</p>}
        {data && (
          <>
            {data.can_import && (
              <details className="cloudForm">
                <summary>Import approved CloudTrail JSON</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    load("", 0, new FormData(e.currentTarget));
                  }}
                >
                  <p>
                    Use only approved records. The first import fixes the alias
                    and expected regions for this account.
                  </p>
                  <label>
                    Account ID
                    <input
                      name="account"
                      required
                      pattern="[0-9]{12}"
                      inputMode="numeric"
                    />
                  </label>
                  <label>
                    Account alias
                    <input name="alias" required placeholder="finance" />
                  </label>
                  <label>
                    Expected regions
                    <input
                      name="regions"
                      required
                      placeholder="ap-south-1, eu-west-1"
                    />
                  </label>
                  <label>
                    Verified unapproved event IDs (optional)
                    <input name="unapproved" />
                  </label>
                  <label>
                    CloudTrail file
                    <input name="file" required type="file" accept=".json" />
                  </label>
                  <Button disabled={busy} type="submit">
                    Import JSON
                  </Button>
                </form>
              </details>
            )}
            {data.feeds.map((f) => (
              <div key={f.alias} className="feed">
                <Cloud size={22} />
                <strong>{f.alias}</strong>
                <span className={f.stale ? "warn" : "good"}>
                  {f.stale ? "Stale · over 1h" : "Current"}
                </span>
                <span>Latest event · {stamp(f.latest)}</span>
                <span>Expected · {f.regions.join(", ")}</span>
              </div>
            ))}
            {resource && (
              <button disabled={busy} onClick={() => load()}>
                ← All activity · Exit resource history
              </button>
            )}
            <div className="fleetCounts">
              {filters.map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  disabled={busy}
                  onClick={() => {
                    choose(f);
                    select(undefined);
                  }}
                >
                  {f}
                  <strong>
                    {data.events.filter((e) => matches(e, f)).length}
                  </strong>
                </button>
              ))}
            </div>
            <div className="fleetGrid">
              <section>
                <h2>
                  {resource ? "Resource history" : "Activity"} · {rows.length}
                </h2>
                {!rows.length && <p>No matching cloud events</p>}
                {rows.map((e) => (
                  <button
                    className="fleetRow"
                    key={e.event_id}
                    aria-pressed={selected === e}
                    disabled={busy}
                    onClick={() => select(e)}
                  >
                    {e.change_kind === "Admin" ? (
                      <ShieldCheck size={20} />
                    ) : (
                      <Globe2 size={20} />
                    )}
                    <span>
                      <strong>{e.operation}</strong>
                      <small>
                        {e.alias} · {stamp(e.occurred_at)}
                      </small>
                    </span>
                    <span>
                      {e.change_kind}
                      <small className={e.unusual ? "warn" : ""}>
                        {e.region}
                      </small>
                    </span>
                  </button>
                ))}
                {(offset > 0 || data.more) && (
                  <div className="fleetTools">
                    <button
                      disabled={busy || !offset}
                      onClick={() => load(resource, offset - 100)}
                    >
                      Previous
                    </button>
                    Page {1 + offset / 100} · Counts on page
                    <button
                      disabled={busy || !data.more}
                      onClick={() => load(resource, offset + 100)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </section>
              <section>
                {selected ? (
                  <>
                    <div className="label">{selected.service}</div>
                    <h2>{selected.operation}</h2>
                    <p className={selected.unusual ? "warn" : ""}>
                      {selected.region} ·{" "}
                      {selected.unusual
                        ? "Outside expected regions"
                        : "Expected region"}
                    </p>
                    {selected.change_kind === "Admin" && (
                      <p>
                        Approval ·{" "}
                        {selected.unapproved
                          ? "Verified unapproved"
                          : "Unknown"}
                      </p>
                    )}
                    <h3>Actor</h3>
                    {selected.actor ? (
                      <Link
                        href={"/behavior?kind=identity&name=" + selected.actor}
                      >
                        Identity {selected.actor.slice(4, 14)} →
                      </Link>
                    ) : (
                      "Unknown"
                    )}
                    <h3>Resources</h3>
                    {!selected.resources.length && <p>No linked resources</p>}
                    {selected.resources.map((r) => (
                      <button key={r} disabled={busy} onClick={() => load(r)}>
                        View history · {r.slice(4, 16)} →
                      </button>
                    ))}
                    <h3>Source event</h3>
                    <code>{selected.original_id}</code>
                    <p>Observed · {stamp(selected.occurred_at)}</p>
                    <p>Received · {stamp(selected.received_at)}</p>
                    {selected.case_id ? (
                      <Link href={"/cases?case=" + selected.case_id}>
                        Open linked case →
                      </Link>
                    ) : (
                      <small>No linked case</small>
                    )}
                  </>
                ) : (
                  <>
                    <h2>Event details</h2>
                    <p>
                      Select an event to trace its actor, resources and original
                      ID.
                    </p>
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
