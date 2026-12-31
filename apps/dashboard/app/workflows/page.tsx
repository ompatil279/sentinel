"use client";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { workspace, useSessionRefresh } from "../workspace-api";
import "../endpoints/endpoints.css";
import "../governance/register.css";
import "./workflows.css";
const kinds = {
  assign: "Assign case",
  review: "Request review",
  draft: "Prepare report draft",
};
type Proposal = {
  id: string;
  revision: number;
  state: string;
  author: string;
  target: string;
  title: string;
  case_id: string;
  kind: keyof typeof kinds;
  note: string;
  expired: boolean;
  expires_at: string;
  content: string | null;
};
type Queue = {
  me: string;
  organization: string;
  cases: { id: string; title: string }[];
  members: { user_id: string; role: string }[];
  items: Proposal[];
  history: {
    id: string;
    revision: number;
    action: string;
    actor: string;
    at: string;
  }[];
};
export default function Approvals() {
  useSessionRefresh();
  const [data, set] = useState<Queue>(),
    [busy, wait] = useState(true),
    [error, warn] = useState(""),
    [edit, change] = useState<Proposal>(),
    [filter, choose] = useState("");
  useEffect(() => {
    let active = true;
    workspace<Queue>("workflows")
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
  async function send(action?: string, item?: Proposal, fields?: FormData) {
    wait(true);
    warn("");
    try {
      if (action && data)
        await workspace("workflows", {
          organization: data.organization,
          action,
          id: item?.id ?? crypto.randomUUID(),
          revision: item?.revision ?? 0,
          ...(fields ? Object.fromEntries(fields) : {}),
          ...(fields && item ? { case_id: item.case_id } : {}),
        });
      set(await workspace<Queue>("workflows"));
      change(undefined);
      choose("");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to refresh");
      if (String(e).includes("Access denied")) set(undefined);
    } finally {
      wait(false);
    }
  }
  const list = data?.items.filter((p) => !filter || filter === p.state) ?? [];
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/cases">Cases</Link>
      </Navigation>
      <main className="wrap inventory register approvals">
        <div className="label">Internal workflows · Two-person approval</div>
        <div className="fleetHeader">
          <h1>Approval queue</h1>
          <button disabled={busy} onClick={() => send()}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
        {busy && <p role="status">Checking revisions…</p>}
        {error && <p role="alert">{error}</p>}
        {data && (
          <>
            <p>
              Each preview expires after 30 minutes. Edits require a new
              approval.
            </p>
            <div className="fleetCounts">
              {["preview", "pending", "approved", "completed"].map((s) => (
                <button
                  aria-pressed={filter === s}
                  key={s}
                  onClick={() => choose(filter === s ? "" : s)}
                >
                  {s}
                  <strong>
                    {data.items.filter((p) => p.state === s).length}
                  </strong>
                </button>
              ))}
            </div>
            <div className="fleetGrid">
              <section>
                <h2>
                  {edit ? "Edit revision " + edit.revision : "New proposal"}
                </h2>
                {!data.cases.length ? (
                  <Link href="/cases">Open a case to get started →</Link>
                ) : (
                  <form
                    key={edit?.id ?? data.items.length}
                    onSubmit={(e) => {
                      e.preventDefault();
                      send("preview", edit, new FormData(e.currentTarget));
                    }}
                  >
                    <label>
                      Case
                      <select
                        name="case_id"
                        disabled={!!edit}
                        defaultValue={edit?.case_id}
                      >
                        {data.cases.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title} · {c.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Action
                      <select name="kind" defaultValue={edit?.kind}>
                        {Object.entries(kinds).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Recipient
                      <select name="target" defaultValue={edit?.target}>
                        {data.members.map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.role} · {m.user_id.slice(0, 12)}{" "}
                            {m.user_id === data.me ? "(you)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Reason or draft text
                      <textarea
                        name="note"
                        defaultValue={edit?.note}
                        required
                        minLength={2}
                        maxLength={400}
                      />
                    </label>
                    <Button disabled={busy} type="submit">
                      Save preview
                    </Button>
                    {edit && (
                      <button type="button" onClick={() => change(undefined)}>
                        Discard edits
                      </button>
                    )}
                  </form>
                )}
              </section>
              <section>
                <h2>Proposals · {list.length}</h2>
                {!list.length && <p>No proposals in this view.</p>}
                {list.map((p) => {
                  const mine = data.me === p.author;
                  const open = ["preview", "pending", "approved"].includes(
                    p.state,
                  );
                  function action(name: string) {
                    return (
                      <button disabled={busy} onClick={() => send(name, p)}>
                        {name}
                      </button>
                    );
                  }
                  return (
                    <article key={p.id}>
                      <div className="label">
                        Revision {p.revision} ·{" "}
                        {open && p.expired ? "expired" : p.state}
                      </div>
                      <h3>{kinds[p.kind]}</h3>
                      <Link href={"/cases?case=" + p.case_id}>{p.title} →</Link>
                      <p>{p.content ?? p.note}</p>
                      <small>
                        Author · {mine ? "You" : p.author.slice(0, 12)} |
                        Recipient ·{" "}
                        {p.target === data.me ? "You" : p.target.slice(0, 12)}
                      </small>
                      {open && (
                        <small>
                          Expires{" "}
                          {new Date(p.expires_at)
                            .toISOString()
                            .slice(0, 16)
                            .replace("T", " ")}{" "}
                          UTC
                        </small>
                      )}
                      <div className="actions">
                        {open && mine && (
                          <>
                            <button disabled={busy} onClick={() => change(p)}>
                              Edit
                            </button>
                            {action("cancel")}
                          </>
                        )}
                        {!p.expired && (
                          <>
                            {mine && p.state === "preview" && action("submit")}
                            {!mine && p.state === "pending" && (
                              <>
                                {action("approve")}
                                {action("reject")}
                              </>
                            )}
                            {mine &&
                              p.state === "approved" &&
                              action("execute")}
                          </>
                        )}
                      </div>
                      <details>
                        <summary>Audit history</summary>
                        {data.history
                          .filter((h) => h.id === p.id)
                          .map((h, i) => (
                            <p key={i}>
                              v{h.revision} · {h.action} ·{" "}
                              {h.actor.slice(0, 12)} · {h.at.slice(0, 19)} UTC
                            </p>
                          ))}
                      </details>
                    </article>
                  );
                })}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
