"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Navigation, Button } from "@sentinel/ui";
import { workspace, useSessionRefresh } from "../workspace-api";
import "../endpoints/endpoints.css";
import "./register.css";

type Control = {
  id: string;
  title: string;
  status: string;
  owner_id: string | null;
  overdue: boolean;
  review_on: string;
  note: string;
  exception_until: string;
  evidence_until: string;
  expired: boolean;
  evidence_id: string;
  hold: boolean;
  case_id: string;
};
type Data = {
  organization: string;
  can_edit: boolean;
  versions: { id: string; name: string; version: number }[];
  framework: string | null;
  counts: Record<string, number>;
  overdue: number;
  controls: Control[];
  owners: { user_id: string; role: string }[];
  evidence: { id: string; hold: boolean; case_id: string }[];
  history: {
    id: number;
    title: string;
    verdict: string;
    note: string;
    assessed_at: string;
  }[];
  audit: { action: string; actor: string; occurred_at: string }[];
  retention: { event_days: number; evidence_days: number } | null;
};

function Review({
  item,
  data,
  save,
  busy,
}: {
  item: Control;
  data: Data;
  save: (value: object) => void;
  busy: boolean;
}) {
  const [verdict, change] = useState("Gap");
  return (
    <>
      <h2>{item.title}</h2>
      <p>
        {item.status} ·{" "}
        {item.review_on ? "Review " + item.review_on : "Review pending"}
      </p>
      {item.owner_id && <p>Owner · {item.owner_id}</p>}
      {item.note && <p>Action · {item.note}</p>}
      {item.evidence_id && (
        <p>
          Evidence · {item.evidence_id} {item.hold && " · Held"}
          <br />
          {item.expired ? "Expired" : "Valid through"} {item.evidence_until}{" "}
          {data.can_edit && (
            <Link href={"/cases?case=" + item.case_id}>View case →</Link>
          )}
        </p>
      )}
      {item.exception_until && <p>Exception through {item.exception_until}</p>}
      {data.can_edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            save({ ...fields, control_id: item.id });
          }}
        >
          <h3>Record assessment</h3>
          <label>
            Owner
            <select
              required
              name="owner_id"
              defaultValue={item.owner_id ?? undefined}
            >
              {data.owners.map((o) => (
                <option key={o.user_id} value={o.user_id}>
                  {o.role} · {o.user_id.slice(0, 12)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Verdict
            <select
              name="verdict"
              value={verdict}
              onChange={(e) => change(e.target.value)}
            >
              {["Gap", "Pass", "Exception"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {verdict === "Pass" && (
            <>
              <label>
                Case evidence
                <select required name="evidence_id">
                  <option value="">Select an attachment</option>
                  {data.evidence.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.id.slice(0, 16)} {e.hold && "· Held"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Evidence valid through
                <input required name="evidence_until" type="date" />
              </label>
            </>
          )}
          {verdict === "Exception" && (
            <label>
              Exception through
              <input required name="exception_until" type="date" />
            </label>
          )}
          <label>
            Review date
            <input name="review_on" type="date" required />
          </label>
          <label>
            Findings and remediation
            <textarea name="note" required minLength={2} maxLength={500} />
          </label>
          <Button type="submit" disabled={busy}>
            Save assessment
          </Button>
        </form>
      )}
    </>
  );
}
export default function Register() {
  useSessionRefresh();
  const [data, set] = useState<Data>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(true),
    [selected, select] = useState(""),
    [q, search] = useState(""),
    [filter, choose] = useState("");
  useEffect(() => {
    let live = true;
    workspace<Data>("governance")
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
  async function load(version = data?.framework, body?: object) {
    wait(true);
    warn("");
    try {
      if (body) {
        const result = await workspace<{ id?: string }>("governance", {
          ...body,
          organization: data?.organization,
        });
        if ("controls" in body) version = result.id;
      }
      const query = new URLSearchParams({ q });
      if (version) query.set("framework", version);
      set(await workspace<Data>("governance?" + query));
      select("");
      choose("");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to save");
      if (!body || String(e).includes("Access denied")) set(undefined);
    } finally {
      wait(false);
    }
  }
  const item = data?.controls.find((x) => x.id === selected);
  const rows =
    data?.controls.filter((c) => !filter || c.status === filter) ?? [];
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/account">Account</Link>
      </Navigation>
      <main className="wrap inventory register" aria-busy={busy}>
        <div className="label">
          Internal assessment · {data?.can_edit ? "Owner" : "Read only"}
        </div>
        <h1>Control register</h1>
        {busy && <p role="status">Refreshing assessments…</p>}
        {error && (
          <div role="alert">
            {error}
            <button onClick={() => load()}>Retry</button>
          </div>
        )}
        {data && (
          <>
            <div className="fleetTools">
              {data.framework ? (
                <label>
                  Framework version
                  <select
                    value={data.framework}
                    disabled={busy}
                    onChange={(e) => load(e.target.value)}
                  >
                    {data.versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} · v{v.version}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>No frameworks registered</p>
              )}
              {data.can_edit && (
                <details key={data.framework}>
                  <summary>Add framework version</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      load(null, {
                        name: f.get("name"),
                        version: Number(f.get("version")),
                        controls: String(f.get("controls"))
                          .split("\n")
                          .filter((v) => v.trim()),
                      });
                    }}
                  >
                    <label>
                      Framework name
                      <input name="name" required maxLength={80} />
                    </label>
                    <label>
                      Version number
                      <input
                        type="number"
                        defaultValue="1"
                        name="version"
                        min={1}
                        required
                      />
                    </label>
                    <label>
                      Controls, one per line
                      <textarea required name="controls" />
                    </label>
                    <Button disabled={busy} type="submit">
                      Create version
                    </Button>
                  </form>
                </details>
              )}
            </div>
            {data.framework && (
              <>
                <p>
                  {data.counts.Covered} of {data.controls.length} covered ·{" "}
                  {data.overdue} overdue{" "}
                  {data.overdue === 1 ? "review" : "reviews"} · UTC dates
                </p>
                <div className="fleetCounts">
                  {Object.entries(data.counts).map(([k, v]) => (
                    <button
                      key={k}
                      aria-pressed={filter === k}
                      onClick={() => {
                        choose(k === filter ? "" : k);
                        select("");
                      }}
                    >
                      {k}
                      <strong>{v}</strong>
                    </button>
                  ))}
                </div>
                <div className="fleetGrid">
                  <section>
                    <h2>Controls · {rows.length}</h2>
                    {!rows.length && <p>No controls with this status</p>}
                    {rows.map((c) => (
                      <button
                        key={c.id}
                        className="fleetRow"
                        aria-pressed={selected === c.id}
                        onClick={() => select(c.id)}
                      >
                        <span>
                          <strong>{c.title}</strong>
                          <small>
                            {c.review_on
                              ? "Review · " + c.review_on
                              : "No review scheduled"}{" "}
                            {c.overdue && "· Overdue"}
                          </small>
                        </span>
                        <span
                          className={
                            c.status === "Covered"
                              ? "good"
                              : c.status === "Gap"
                                ? "warn"
                                : ""
                          }
                        >
                          {c.status}
                          <small>
                            {c.expired
                              ? "Evidence expired"
                              : c.hold
                                ? "Held evidence"
                                : ""}
                          </small>
                        </span>
                      </button>
                    ))}
                  </section>
                  <section>
                    {item ? (
                      <Review
                        key={item.id}
                        item={item}
                        data={data}
                        busy={busy}
                        save={(body) => load(data.framework, body)}
                      />
                    ) : (
                      <>
                        <h2>Recent assessments</h2>
                        {!data.history.length && (
                          <p>Select a control for assessment details.</p>
                        )}
                        {data.history.map((h) => (
                          <div className="review" key={h.id}>
                            <strong>
                              {h.title} · {h.verdict}
                            </strong>
                            <p>{h.note}</p>
                            <small>{h.assessed_at.slice(0, 10)}</small>
                          </div>
                        ))}
                      </>
                    )}
                  </section>
                </div>
              </>
            )}
            <details>
              <summary>Retention settings</summary>
              <p>
                {data.retention
                  ? "Events · " +
                    data.retention.event_days +
                    " days, evidence · " +
                    data.retention.evidence_days +
                    " days"
                  : "No targets set"}{" "}
                · Holds remain in effect. No automatic deletion.
              </p>
              {data.can_edit && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    load(data.framework, {
                      event_days: Number(f.get("event_days")),
                      evidence_days: Number(f.get("evidence_days")),
                    });
                  }}
                >
                  <label>
                    Event days
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      required
                      name="event_days"
                      defaultValue={data.retention?.event_days}
                    />
                  </label>
                  <label>
                    Evidence days
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      required
                      name="evidence_days"
                      defaultValue={data.retention?.evidence_days}
                    />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Save targets
                  </Button>
                </form>
              )}
            </details>
            <details>
              <summary>Audit search</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  load();
                }}
              >
                <label>
                  Action or actor
                  <input value={q} onChange={(e) => search(e.target.value)} />
                </label>
                <button disabled={busy}>Search audit</button>
              </form>
              {!data.audit.length && <p>No matching actions</p>}
              {data.audit.map((l, i) => (
                <p key={i}>
                  {l.action} · {l.occurred_at} · {l.actor}
                </p>
              ))}
            </details>
          </>
        )}
      </main>
    </>
  );
}
