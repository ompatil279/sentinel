"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { Cable, RefreshCw } from "lucide-react";
import { workspace, useSessionRefresh } from "../workspace-api";
import "../endpoints/endpoints.css";
import "../governance/register.css";
import "./integrations.css";
type Pref = {
  channel: string;
  minimum: number;
  enabled: boolean;
  quiet_start: number;
  quiet_end: number;
  retries: number;
  secret_ref: string;
};
type Data = {
  organization: string;
  catalog: string[];
  lab: boolean;
  can_import: boolean;
  preferences: Pref[];
  history: { channel: string; state: string; attempt: number; at: string }[];
  advisories: { reference: string; release: string; matches: number }[];
};
const labels: Record<string, string> = {
  HTTP: "Event envelope JSON",
  CSV: "Inventory observations",
  CloudTrail: "AWS audit records",
  OpenTelemetry: "OTLP logs JSON",
  Advisory: "Release watchlist",
  Slack: "Message payload",
  Teams: "Adaptive card",
  SMTP: "Email preview",
};
export default function Integrations() {
  useSessionRefresh();
  const [data, set] = useState<Data>(),
    [active, select] = useState("Slack"),
    [busy, wait] = useState(true),
    [error, warn] = useState(""),
    [message, notify] = useState("");
  useEffect(() => {
    let live = true;
    workspace<Data>("integrations")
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
  async function run(action = "", form?: FormData) {
    wait(true);
    warn("");
    notify("");
    try {
      if (data && action) {
        const org = { organization: data.organization };
        if (action === "preferences" && form) {
          const number = (k: string) => Number(form.get(k));
          await workspace("integrations/preferences", {
            ...org,
            channel: active,
            minimum: number("minimum"),
            retries: number("retries"),
            quiet_start: number("quiet_start"),
            quiet_end: number("quiet_end"),
            enabled: form.has("enabled"),
            secret_ref: form.get("ref"),
          });
          notify("Saved " + active + " preferences");
        } else if (action === "dispatch") {
          const r = await workspace<{ processed: string[] }>(
            "integrations/dispatch",
            org,
          );
          notify(r.processed.length + " local attempts");
        } else if (form) {
          const file = form.get("file");
          if (!(file instanceof File) || file.size > 1048576)
            throw Error("Choose a file up to 1 MiB.");
          const raw = await file.text();
          const body = active === "CSV" ? { csv_text: raw } : JSON.parse(raw);
          if (body?.organization && body.organization !== data.organization)
            throw Error("File belongs to another workspace.");
          const path =
            active === "HTTP"
              ? "ingest"
              : active === "CSV"
                ? "integrations/csv"
                : "integrations/import";
          const r = await workspace<{
            accepted?: number | string[];
            inventory_updates?: number;
            rejected?: number[];
          }>(path, { ...body, ...org });
          notify(
            (Array.isArray(r.accepted)
              ? r.accepted.length
              : (r.accepted ?? r.inventory_updates)) +
              " accepted · " +
              (r.rejected?.length ?? 0) +
              " rejected",
          );
        }
      }
      set(await workspace<Data>("integrations"));
    } catch (e) {
      warn(
        e instanceof SyntaxError
          ? "Choose valid JSON."
          : e instanceof Error
            ? e.message
            : "Service unavailable",
      );
      if (String(e).includes("Access denied")) set(undefined);
    } finally {
      wait(false);
    }
  }
  const pref = data?.preferences.find((p) => p.channel === active);
  const outbound = ["Slack", "Teams", "SMTP"].includes(active);
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/events">Events</Link>
      </Navigation>
      <main className="wrap inventory register connectors">
        <div className="label">Local delivery only · No outbound traffic</div>
        <div className="fleetHeader">
          <h1>Integrations</h1>
          <button disabled={busy} onClick={() => run()}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p role="status">{busy ? "Checking adapters…" : message}</p>
        {data && (
          <>
            <div className="fleetGrid">
              <section>
                <h2>Catalogue · {data.catalog.length}</h2>
                {data.catalog.map((v, i) => (
                  <button
                    key={v}
                    className="fleetRow"
                    disabled={busy}
                    aria-pressed={v === active}
                    onClick={() => {
                      select(v);
                      notify("");
                      warn("");
                    }}
                  >
                    <Cable size={18} />
                    <span>
                      <strong>{v}</strong>
                      <small>{labels[v]}</small>
                    </span>
                    <span>
                      {i < 5
                        ? "Input"
                        : data.preferences.find((p) => p.channel === v)?.enabled
                          ? "Enabled"
                          : "Off"}
                    </span>
                  </button>
                ))}
              </section>
              <section key={active}>
                <div className="label">
                  {outbound ? "Local sink" : "Approved import"}
                </div>
                <h2>{active}</h2>
                {data.lab ? (
                  <p>Configuration disabled in the simulation lab.</p>
                ) : outbound ? (
                  <>
                    <p>
                      Only alert IDs and severity enter the local payload. Equal
                      UTC hours disable quiet time.
                    </p>
                    <form
                      key={JSON.stringify(pref)}
                      onSubmit={(e) => {
                        e.preventDefault();
                        run("preferences", new FormData(e.currentTarget));
                      }}
                    >
                      <label className="check">
                        <input
                          type="checkbox"
                          name="enabled"
                          defaultChecked={pref?.enabled}
                        />{" "}
                        Enable local delivery
                      </label>
                      <label>
                        Secret reference
                        <input
                          name="ref"
                          required
                          defaultValue={
                            pref?.secret_ref ?? "env:SENTINEL_LOCAL"
                          }
                          pattern="env:SENTINEL_[A-Z_]{2,40}"
                        />
                      </label>
                      <div className="deliveryFields">
                        <label>
                          Minimum severity
                          <input
                            type="number"
                            min={0}
                            max={5}
                            required
                            name="minimum"
                            defaultValue={pref?.minimum ?? 3}
                          />
                        </label>
                        <label>
                          Retries
                          <input
                            type="number"
                            min={0}
                            max={4}
                            required
                            name="retries"
                            defaultValue={pref?.retries ?? 2}
                          />
                        </label>
                        <label>
                          Quiet from UTC
                          <input
                            type="number"
                            min={0}
                            max={23}
                            required
                            name="quiet_start"
                            defaultValue={pref?.quiet_start ?? 22}
                          />
                        </label>
                        <label>
                          Quiet until UTC
                          <input
                            type="number"
                            min={0}
                            max={23}
                            required
                            name="quiet_end"
                            defaultValue={pref?.quiet_end ?? 6}
                          />
                        </label>
                      </div>
                      <Button disabled={busy} type="submit">
                        Save preferences
                      </Button>
                    </form>
                    <button disabled={busy} onClick={() => run("dispatch")}>
                      Process all local queues
                    </button>
                  </>
                ) : !data.can_import ? (
                  <p>Only owners can import records.</p>
                ) : active === "CloudTrail" ? (
                  <Link href="/cloud">Open CloudTrail importer →</Link>
                ) : (
                  <>
                    <p>{labels[active]} · Up to 500 records and 1 MiB.</p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run("import", new FormData(e.currentTarget));
                      }}
                    >
                      <label>
                        Approved file
                        <input
                          type="file"
                          name="file"
                          required
                          accept={active === "CSV" ? ".csv" : ".json"}
                        />
                      </label>
                      <Button disabled={busy} type="submit">
                        Import records
                      </Button>
                    </form>
                    {active === "Advisory" &&
                      data.advisories.map((a) => (
                        <p key={a.reference + a.release}>
                          {a.reference} · Node {a.release} · {a.matches} matches
                        </p>
                      ))}
                  </>
                )}
              </section>
            </div>
            <section>
              <h2>Delivery history</h2>
              {!data.history.length && <p>No attempts recorded.</p>}
              {data.history.map((h, i) => (
                <p key={i}>
                  {h.channel} · {h.state} · Attempt {h.attempt} ·{" "}
                  {h.at.slice(0, 19)} UTC
                </p>
              ))}
            </section>
          </>
        )}
      </main>
    </>
  );
}
