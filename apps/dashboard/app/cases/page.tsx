"use client";
import Sage from "../sage";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Navigation } from "@sentinel/ui";
import { Clock3, FileText, History, Radio } from "lucide-react";
import "./cases.css";

type Case = {
  id: string;
  title: string;
  status: string;
  assigned_to: string | null;
  due_at: string;
  root_cause: string | null;
  correction: string | null;
};
type Queue = {
  me: string;
  members: { user_id: string; role: string }[];
  pending: {
    id: string;
    name: string;
    identity: string;
    asset: string;
    provenance: string;
  }[];
  cases: Case[];
};
type Detail = {
  case: Case;
  timeline: {
    event_id: string;
    alert_id: string;
    category: string;
    severity: number;
    occurred_at: string;
    identity: string;
    office: string;
    asset: string;
    rule: string;
  }[];
  files: { id: string; sha256: string }[];
  history: {
    actor: string;
    at: string;
    action: string;
    details: Record<string, string>;
  }[];
};
function time(t: string) {
  return new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}
async function api(path: string, body?: object) {
  const options: RequestInit = {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  };
  if (body) {
    const challenge = await fetch("/api/auth/challenge", options);
    options.method = "POST";
    options.body = JSON.stringify(body);
    options.headers = {
      "Content-Type": "application/json",
      "X-CSRF-Token": (await challenge.json()).csrf,
    };
  }
  const response = await fetch("/api/dashboard/cases" + path, options);
  if (response.status === 401) location.replace("/account");
  if (!response.ok)
    throw Error(
      response.status === 403
        ? "Investigator access required."
        : response.status === 409
          ? "The case state changed. Refresh to check its status."
          : "Request failed. Check the input and retry.",
    );
  return response;
}
function Deadline({ item }: { item: Case }) {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const minutes = Math.ceil((Date.parse(item.due_at) - now) / 60000);
  return (
    <span className={minutes <= 0 ? "late" : ""}>
      {item.status === "resolved"
        ? "Resolved"
        : minutes <= 0
          ? "Escalation overdue"
          : "Due in " + Math.floor(minutes / 60) + "h " + (minutes % 60) + "m"}
    </span>
  );
}
export default function Cases() {
  const [queue, set] = useState<Queue>(),
    [detail, open] = useState<Detail>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(true);
  useEffect(() => {
    let active = true;
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    api("")
      .then((r) => r.json())
      .then(async (data: Queue) => {
        if (active) set(data);
        const id = new URLSearchParams(location.search).get("case");
        if (id && data.cases.some((c) => c.id === id)) {
          const chosen = await (await api("/" + id)).json();
          if (active) open(chosen);
        }
      })
      .catch((e) => {
        if (active) warn(e.message);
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
  async function act(id: string, body?: object, file?: string) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      if (file) {
        const res = await api("/" + id + "/download/" + file, {});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = file + ".txt";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } else if (body) {
        const res = await api("/" + id, body);
        if (id.startsWith("triage/")) id = (await res.json()).id;
        set(await (await api("")).json());
      }
      open(await (await api("/" + id)).json());
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to load case.");
      open(undefined);
    } finally {
      wait(false);
    }
  }
  const item = detail?.case;
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/search">Search logs</Link>
      </Navigation>
      <main className="wrap investigations">
        <div className="label">Incident management</div>
        <h1>Investigations</h1>
        {error && (
          <p role="alert">
            {error} <Button onClick={() => location.reload()}>Refresh</Button>
          </p>
        )}
        {busy && <p role="status">Loading investigation…</p>}
        {queue && (
          <div className="caseGrid" aria-busy={busy}>
            <section className="queue">
              <h2>Cases · {queue.cases.length}</h2>
              {queue.cases.map((c) => (
                <button
                  key={c.id}
                  disabled={busy}
                  aria-pressed={item?.id === c.id}
                  onClick={() => act(c.id)}
                >
                  {c.title}
                  <small>
                    {c.status} · <Deadline item={c} />
                  </small>
                </button>
              ))}
              <h2>Pending alerts · {queue.pending.length}</h2>
              {queue.pending.map((a) => (
                <button
                  key={a.id}
                  disabled={busy}
                  onClick={() => act("triage/" + a.id, {})}
                >
                  {a.name}
                  <small>
                    {a.identity || a.asset} · {a.provenance}
                  </small>
                  <strong>Group into case →</strong>
                </button>
              ))}
              {!queue.pending.length && <p>No pending alerts</p>}
            </section>
            {!detail || !item ? (
              <section>
                <h2>Select a case</h2>
                <p>
                  Open an investigation or group related alerts by subject and
                  UTC day.
                </p>
              </section>
            ) : (
              <section key={item.id}>
                <div className="label">{item.status}</div>
                <h2>{item.title}</h2>
                <Sage caseId={item.id} />
                <Link
                  className="block mt-3 underline"
                  href={"/graph?case=" + item.id}
                >
                  Investigation graph →
                </Link>
                <p>
                  <Clock3 size={16} /> <Deadline item={item} /> ·{" "}
                  {time(item.due_at)}
                </p>
                {item.status !== "resolved" && (
                  <label>
                    Assigned investigator
                    <select
                      disabled={busy}
                      value={item.assigned_to ?? ""}
                      onChange={(e) =>
                        act(item.id, {
                          action: "assign",
                          assignee: e.target.value,
                        })
                      }
                    >
                      <option disabled value="">
                        Choose investigator
                      </option>
                      {queue.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.user_id === queue.me
                            ? "Me"
                            : m.user_id.slice(0, 8)}{" "}
                          · {m.role}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <h3>
                  <Radio /> Event timeline
                </h3>
                {detail.timeline.map((t) => (
                  <div className="eventLine" key={t.alert_id + t.event_id}>
                    <strong>{t.rule}</strong>
                    <small>
                      {time(t.occurred_at)} · S{t.severity} · {t.category}
                    </small>
                    <p>
                      {[t.office, t.identity, t.asset]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <small>Event {t.event_id}</small>
                    {t.identity && (
                      <Link
                        className="underline"
                        href={{
                          pathname: "/behavior",
                          query: {
                            kind: "identity",
                            name: t.identity,
                            event: t.event_id,
                          },
                        }}
                      >
                        Identity profile
                      </Link>
                    )}
                  </div>
                ))}
                <h3>
                  <FileText /> Evidence · {detail.files.length}
                </h3>
                {detail.files.map((f) => (
                  <button
                    className="evidence"
                    disabled={busy}
                    key={f.id}
                    onClick={() => act(item.id, undefined, f.id)}
                  >
                    Download text<small>SHA-256 · {f.sha256}</small>
                  </button>
                ))}
                {item.status !== "resolved" && (
                  <label>
                    Attach pre-redacted text · 64 KiB maximum
                    <input
                      type="file"
                      accept=".txt,text/plain"
                      disabled={busy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        if (
                          !file.name.toLowerCase().endsWith(".txt") ||
                          file.size > 65536
                        ) {
                          warn("Choose a .txt file up to 64 KiB.");
                          return;
                        }
                        try {
                          await act(item.id, {
                            action: "attach",
                            text: new TextDecoder("utf-8", {
                              fatal: true,
                            }).decode(await file.arrayBuffer()),
                          });
                        } catch {
                          warn("Choose valid UTF-8 text.");
                        }
                      }}
                    />
                  </label>
                )}
                {item.status === "resolved" && (
                  <div className="eventLine">
                    <strong>Root cause</strong>
                    <p>{item.root_cause}</p>
                    <strong>Corrective action</strong>
                    <p>{item.correction}</p>
                  </div>
                )}
                <form
                  key={item.id + detail.history.length}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    const action = (
                      (e.nativeEvent as SubmitEvent)
                        .submitter as HTMLButtonElement
                    )?.value;
                    if (action)
                      void act(item.id, {
                        action,
                        text: form.get("note"),
                        correction: form.get("correction") || "",
                      });
                  }}
                >
                  <label>
                    {item.status === "resolved"
                      ? "Reason to reopen"
                      : "Comment or root cause"}
                    <textarea required name="note" maxLength={2000} />
                  </label>
                  {item.status === "resolved" ? (
                    <button disabled={busy} value="reopen">
                      Reopen case
                    </button>
                  ) : (
                    <>
                      <button disabled={busy} value="comment">
                        Add comment
                      </button>
                      {item.assigned_to && (
                        <>
                          <label>
                            Corrective action
                            <input name="correction" maxLength={2000} />
                          </label>
                          <button
                            disabled={busy}
                            value="resolve"
                            onClick={(e) => {
                              const field =
                                e.currentTarget.form?.elements.namedItem(
                                  "correction",
                                ) as HTMLInputElement;
                              if (!field.value.trim()) {
                                e.preventDefault();
                                field.focus();
                                warn(
                                  "Add a corrective action before resolving.",
                                );
                              }
                            }}
                          >
                            Resolve case
                          </button>
                        </>
                      )}
                    </>
                  )}
                </form>
                <h3>
                  <History /> Activity and access
                </h3>
                {[...detail.history].reverse().map((h, i) => (
                  <div className="activity" key={i}>
                    <strong>{h.action}</strong> ·{" "}
                    {h.actor === queue.me ? "Me" : h.actor.slice(0, 8)}
                    <small>{time(h.at)}</small>
                    {Object.entries(h.details).map(([k, v]) => (
                      <p key={k}>
                        {k} · {v}
                      </p>
                    ))}
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </main>
    </>
  );
}
