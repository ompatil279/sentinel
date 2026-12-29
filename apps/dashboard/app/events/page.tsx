"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import {
  Pause,
  Play,
  ArrowRightLeft,
  Monitor,
  Radio,
  X,
  ChevronRight,
} from "lucide-react";
import { z } from "zod";
import "./events.css";
import dynamic from "next/dynamic";
const Globe = dynamic(() => import("./globe"), {
  ssr: false,
  loading: () => <div role="status">Loading geography…</div>,
});

const item = z.object({
  event_id: z.string().uuid(),
  cursor_id: z.number().int(),
  severity: z.number(),
  category: z.string(),
  occurred_at: z.string(),
  received_at: z.string(),
  asset: z.string().nullable(),
  identity: z.string().nullable(),
  asset_id: z.string().nullable(),
  provenance: z.string(),
  payload: z.object({
    bytes: z.number().optional(),
    office: z.string().optional(),
    destination: z.string().optional(),
    location_status: z.string().optional(),
  }),
});
export type Item = z.infer<typeof item>;
const packet = z.object({ organization: z.string(), events: z.array(item) });
const options = [
  "All",
  "sign_in",
  "sign_out",
  "heartbeat",
  "app_access",
  "transfer",
  "request",
];
const delayed = (e: Item) =>
  Date.parse(e.received_at) - Date.parse(e.occurred_at) > 60000;
const label = (s: string) => s.replaceAll("_", " ");
const size = 64;
export default function Live() {
  const [rows, set] = useState<Item[]>([]);
  const [map, openMap] = useState(false);
  const [category, filter] = useState("All");
  const [paused, pause] = useState(false);
  const [state, status] = useState("Connecting");
  const [offset, scroll] = useState(0);
  const [selected, select] = useState<Item | null>(null);
  const cursor = useRef(0),
    scope = useRef(""),
    drawer = useRef<HTMLDialogElement>(null),
    list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let ended = false,
      ws: WebSocket | undefined,
      timer: ReturnType<typeof setTimeout>,
      delay = 500;
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    function retry() {
      if (ended) return;
      status("Reconnecting");
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 8000);
    }
    async function connect() {
      try {
        const res = await fetch("/api/auth/me", {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (ended) return;
        if (res.status === 401) {
          location.replace("/account");
          return;
        }
        if (!res.ok) throw Error();
        const session = await res.json();
        if (ended) return;
        const key = "events:" + session.active + ":" + session.user;
        if (scope.current && scope.current !== key) {
          location.reload();
          return;
        }
        scope.current = key;
        try {
          const saved = localStorage.getItem(key);
          if (saved && options.includes(saved)) filter(saved);
        } catch {}
        if (paused) {
          status("Paused");
          timer = setTimeout(connect, 10000);
          return;
        }
        const socket = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/api/dashboard/stream?cursor=" +
            cursor.current,
        );
        ws = socket;
        socket.onopen = () => {
          if (!ended) status("Connected");
        };
        socket.onclose = () => retry();
        socket.onmessage = (e) => {
          if (ended) return;
          try {
            const result = packet.parse(JSON.parse(e.data));
            if (result.organization !== session.active) {
              location.reload();
              return;
            }
            const fresh = result.events.filter(
              (row) => row.cursor_id > cursor.current,
            );
            if (!fresh.length) return;
            cursor.current = fresh[fresh.length - 1].cursor_id;
            delay = 500;
            set((old) =>
              [
                ...new Map(
                  [...fresh.reverse(), ...old].map((r) => [r.event_id, r]),
                ).values(),
              ].slice(0, 2000),
            );
          } catch {
            socket.close();
          }
        };
      } catch {
        retry();
      }
    }
    void connect();
    return () => {
      ended = true;
      clearTimeout(timer);
      ws?.close();
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, [paused]);
  const visible = rows.filter(
    (r) => category === "All" || r.category === category,
  );
  const flows = visible.filter((r) => r.category === "transfer");
  const start = Math.max(0, Math.floor(offset / size) - 2);
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/account">Account</Link>
      </Navigation>
      <main className="wrap events">
        <div className="flex flex-wrap gap-4 items-center justify-between">
          <h1>Live events</h1>
          <Link className="underline" href="/search">
            Search logs
          </Link>
          <Button variant="outline" onClick={() => openMap(!map)}>
            {map ? "Back to feed" : "Event globe"}
          </Button>
          <div className="flex gap-3 items-center">
            <span
              className={state === "Connected" ? "good" : "warn"}
              role="status"
            >
              {state}
            </span>
            <Button variant="outline" onClick={() => pause(!paused)}>
              {paused ? (
                <>
                  <Play size={16} />
                  Resume
                </>
              ) : (
                <>
                  <Pause size={16} />
                  Pause
                </>
              )}
            </Button>
          </div>
        </div>
        {map ? (
          <Globe rows={visible} />
        ) : (
          <>
            <div className="stats">
              <section>
                <Radio />
                Visible events<strong>{visible.length}</strong>
              </section>
              <section>
                <Monitor />
                Affected assets
                <strong>
                  {new Set(visible.map((r) => r.asset_id).filter(Boolean)).size}
                </strong>
              </section>
              <section>
                <ArrowRightLeft />
                Network transfers
                <strong>
                  {flows.length} ·{" "}
                  {(
                    flows.reduce((n, r) => n + (r.payload.bytes ?? 0), 0) /
                    1048576
                  ).toFixed(2)}{" "}
                  MiB
                </strong>
              </section>
            </div>
            <section>
              <div className="feedbar">
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => {
                    filter(e.target.value);
                    list.current?.scrollTo(0, 0);
                    try {
                      localStorage.setItem(scope.current, e.target.value);
                    } catch {}
                  }}
                >
                  {options.map((o) => (
                    <option key={o} value={o}>
                      {o === "All" ? "All categories" : label(o)}
                    </option>
                  ))}
                </select>
                <span>Newest first · {rows.length} / 2,000 buffered</span>
              </div>
              <div
                ref={list}
                className="feed"
                tabIndex={0}
                role="region"
                aria-label="Event feed"
                onScroll={(e) => scroll(e.currentTarget.scrollTop)}
              >
                {!visible.length ? (
                  <div className="p-6">
                    {category === "All"
                      ? "Waiting for events"
                      : "No matching events"}
                  </div>
                ) : (
                  <div
                    style={{
                      height: visible.length * size,
                      position: "relative",
                    }}
                  >
                    {visible.slice(start, start + 14).map((row, i) => (
                      <button
                        key={row.event_id}
                        style={{ top: (start + i) * size, height: size }}
                        className="feedrow"
                        onClick={() => {
                          select(row);
                          drawer.current?.showModal();
                        }}
                      >
                        <span>
                          <strong>{label(row.category)}</strong>
                          <small>
                            {row.provenance} · S{row.severity}
                          </small>
                        </span>
                        <span>
                          {row.asset ?? "Unassigned"}
                          <small>{row.identity ?? "Unknown"}</small>
                        </span>
                        <span>
                          {new Date(row.occurred_at)
                            .toISOString()
                            .slice(11, 19)}{" "}
                          UTC
                          <small className={delayed(row) ? "warn" : "good"}>
                            {delayed(row) ? "Delayed" : "On time"}
                          </small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
        <dialog
          ref={drawer}
          onClose={() => select(null)}
          aria-label="Event detail"
        >
          <div className="flex justify-between items-center">
            <h2>Event detail</h2>
            <Button
              variant="outline"
              aria-label="Close"
              onClick={() => drawer.current?.close()}
            >
              <X size={16} />
            </Button>
          </div>
          {selected && (
            <dl>
              {Object.entries(selected).map(([k, v]) => (
                <div key={k}>
                  <dt>{label(k)}</dt>
                  <dd>
                    {typeof v === "object" && v
                      ? JSON.stringify(v)
                      : String(v ?? "Unknown")}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </dialog>
      </main>
    </>
  );
}
