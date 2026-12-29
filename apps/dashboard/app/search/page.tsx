"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { Navigation, Button } from "@sentinel/ui";
import { Download, Search } from "lucide-react";
import "./search.css";

type Filters = Record<string, string | number>;
type View = { id: string; name: string; shared: boolean; filters: Filters };
type Cursor = { event_id: string; occurred_at: string };
type Row = Cursor & {
  severity: number;
  asset: string | null;
  identity: string | null;
  source: string;
  provenance: string;
  category: string;
};
type Page = { items: Row[]; next: Cursor | null };

async function api(path: string, body?: object) {
  const opts: RequestInit = {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  };
  if (body) {
    const challenge = await fetch("/api/auth/challenge", opts);
    opts.method = "POST";
    opts.body = JSON.stringify(body);
    opts.headers = {
      "Content-Type": "application/json",
      "X-CSRF-Token": (await challenge.json()).csrf,
    };
  }
  const r = await fetch("/api/" + path, opts);
  if (r.status === 401) location.replace("/account");
  if (!r.ok) throw Error("Request failed");
  return r;
}
async function read<T>(path: string, body?: object): Promise<T> {
  return (await api(path, body)).json();
}
const fields = [
  "source",
  "identity",
  "asset",
  "category",
  "severity",
  "start",
  "end",
];
export default function Logs() {
  const [filters, set] = useState<Filters>({}),
    [applied, apply] = useState<Filters>({});
  const [page, show] = useState<Page>({ items: [], next: null });
  const [views, save] = useState<View[]>([]),
    [name, title] = useState(""),
    [shared, share] = useState(false);
  const [busy, wait] = useState(true),
    [allowed, allow] = useState(false),
    [message, notify] = useState("");
  useEffect(() => {
    let active = true;
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    Promise.all([
      read<{ permissions: string[] }>("auth/me"),
      read<View[]>("dashboard/views"),
      read<Page>("dashboard/search", { filters: {} }),
    ])
      .then(([user, saved, data]) => {
        if (active) {
          allow(user.permissions.includes("investigate"));
          save(saved);
          show(data);
        }
      })
      .catch(() => {
        if (active) notify("Unable to load logs. Reload to retry.");
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  async function perform(
    action: "search" | "more" | "save" | "export",
    values = filters,
  ) {
    if (busy) return;
    wait(true);
    notify("");
    try {
      if (action === "save") {
        await api("dashboard/views", { name, shared, filters: values });
        save(await read<View[]>("dashboard/views"));
        title("");
        notify("View saved");
        return;
      }
      if (action === "export") {
        const res = await api("dashboard/export", applied);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = "events.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        notify(
          res.headers.get("x-truncated") === "true"
            ? "Exported the first 1,000 records."
            : "Exported matching records.",
        );
        return;
      }
      const more = action === "more";
      const data = await read<Page>("dashboard/search", {
        filters: more ? applied : values,
        cursor: more ? page.next : null,
      });
      if (!more) apply(values);
      show(more ? { ...data, items: [...page.items, ...data.items] } : data);
    } catch {
      notify("Request failed. Check dates and access, then retry.");
    } finally {
      wait(false);
    }
  }
  function update(key: string, value: string) {
    const copy = { ...filters };
    if (!value) delete copy[key];
    else
      copy[key] =
        key === "severity"
          ? Number(value)
          : ["start", "end"].includes(key)
            ? value + ":00Z"
            : value;
    set(copy);
  }
  return (
    <>
      <Navigation>
        <Link href="/events">Live events</Link>
        <Link href="/dashboard">Dashboard</Link>
      </Navigation>
      <main className="wrap logs">
        <div className="label">Investigation</div>
        <h1>Search logs</h1>
        <section>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void perform("search");
            }}
          >
            <div className="flex gap-2">
              <input
                className="grow"
                aria-label="Global search"
                type="search"
                placeholder="Event, device, identity or source"
                maxLength={160}
                value={filters.q ?? ""}
                onChange={(e) => update("q", e.target.value)}
              />
              <Button type="submit" disabled={busy}>
                <Search size={16} />
                Search
              </Button>
            </div>
            <details>
              <summary>Filters · UTC</summary>
              <div className="fields">
                {fields.map((k) => {
                  const time = ["start", "end"].includes(k);
                  const value = String(filters[k] ?? "");
                  return (
                    <label key={k}>
                      {k}
                      <input
                        type={
                          time
                            ? "datetime-local"
                            : k === "severity"
                              ? "number"
                              : "text"
                        }
                        min={k === "severity" ? 0 : undefined}
                        max={k === "severity" ? 5 : undefined}
                        value={time ? value.slice(0, 16) : value}
                        onChange={(e) => update(k, e.target.value)}
                      />
                    </label>
                  );
                })}
              </div>
            </details>
          </form>
          <div className="tools">
            <select
              aria-label="Saved views"
              disabled={busy}
              value=""
              onChange={(e) => {
                const view = views.find((v) => v.id === e.target.value);
                if (view) {
                  set(view.filters);
                  void perform("search", view.filters);
                }
              }}
            >
              <option value="">Saved views ({views.length})</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.shared ? " · Team" : ""}
                </option>
              ))}
            </select>
            <input
              aria-label="View name"
              placeholder="View name"
              maxLength={80}
              value={name}
              onChange={(e) => title(e.target.value)}
            />
            {allowed && (
              <label>
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={(e) => share(e.target.checked)}
                />{" "}
                Share with team
              </label>
            )}
            <Button
              variant="outline"
              disabled={busy || !name.trim()}
              onClick={() => perform("save")}
            >
              Save view
            </Button>
          </div>
        </section>
        {message && <p role="status">{message}</p>}
        <section aria-busy={busy}>
          <div className="flex items-center justify-between">
            <strong aria-live="polite">
              {busy ? "Loading…" : page.items.length + " results loaded"}
            </strong>
            {allowed && (
              <Button
                variant="outline"
                disabled={busy || !page.items.length}
                onClick={() => perform("export")}
              >
                <Download size={16} />
                Export CSV
              </Button>
            )}
          </div>
          {!busy && !page.items.length && !message && <p>No matching logs</p>}
          {page.items.map((row) => (
            <div className="logline" key={row.event_id}>
              <span>
                <strong>{row.category}</strong>
                <small>
                  {row.provenance} · S{row.severity}
                </small>
              </span>
              <span>
                {row.identity ?? "Unknown identity"}
                <small>{row.asset ?? "Unknown device"}</small>
              </span>
              <span>
                {row.source}
                <small>
                  {new Date(row.occurred_at)
                    .toISOString()
                    .slice(0, 19)
                    .replace("T", " ")}{" "}
                  UTC
                </small>
              </span>
            </div>
          ))}
          {page.next && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => perform("more")}
            >
              Load more
            </Button>
          )}
        </section>
      </main>
    </>
  );
}
