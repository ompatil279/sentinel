"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Button, Navigation } from "@sentinel/ui";
import { FileText, RefreshCw } from "lucide-react";
import { workspace, useSessionRefresh } from "../workspace-api";
import "../endpoints/endpoints.css";
import "../governance/register.css";
import "./reports.css";
type Job = {
  id: string;
  template: string;
  state: string;
  demo: boolean;
  due_at: string;
  captured_at: string;
  expires_at: string;
  total: number;
};
type Library = {
  organization: string;
  lab: boolean;
  templates: string[];
  jobs: Job[];
};
const date = (s: string) =>
  new Date(s).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const help: Record<string, string> = {
  executive: "Event counts by severity with source references.",
  incident: "Case status by opening time.",
  evidence: "Evidence references and hold status.",
  identity: "Events with identity references.",
  endpoint: "Device criticality across inventory revisions.",
  cloud: "Regional activity and change classifications.",
  ingestion: "Event provenance by receipt time.",
  compliance: "Internal assessment history by control.",
  model: "Synthetic benchmark results for five models.",
  sla: "Case deadlines and service level performance.",
};
export default function Reports() {
  useSessionRefresh();
  const [data, set] = useState<Library>(),
    [template, pick] = useState(""),
    [busy, wait] = useState(true),
    [error, warn] = useState("");
  const retry = useRef({ key: "", id: "" });
  useEffect(() => {
    let active = true;
    workspace<Library>("reports")
      .then((d) => {
        if (active) {
          set(d);
          pick(d.templates[0]);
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
    };
  }, []);
  async function run(form?: FormData) {
    wait(true);
    warn("");
    try {
      if (form && data) {
        const details: Record<string, string> = {
          organization: data.organization,
          template,
        };
        for (const k of ["since_at", "until_at", "due_at"]) {
          const v = form.get(k);
          if (v) details[k] = new Date(String(v)).toISOString();
        }
        if (
          details.until_at &&
          details.since_at &&
          details.until_at <= details.since_at
        )
          throw Error("End must be after start.");
        const key = JSON.stringify(details);
        if (retry.current.key !== key)
          retry.current = { key, id: crypto.randomUUID() };
        await workspace("reports", {
          ...details,
          request_id: retry.current.id,
        });
      }
      const d = await workspace<Library>("reports");
      set(d);
      if (!d.templates.includes(template)) pick(d.templates[0]);
      retry.current = { key: "", id: "" };
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not load reports.");
      if (String(e).includes("Access denied")) set(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Navigation>
        <Link href="/dashboard">Dashboard</Link>
        {data?.lab && <Link href="/lab">Lab</Link>}
      </Navigation>
      <main className="wrap inventory register reports">
        <div className="label">
          {data?.lab ? "Simulation lab" : "Private workspace"} · Reports
        </div>
        <div className="fleetHeader">
          <h1>Report library</h1>
          <button onClick={() => run()} disabled={busy}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Checking reports…</p>}
        {data && (
          <div className="fleetGrid">
            <section>
              <h2>Create a snapshot</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(new FormData(e.currentTarget));
                }}
              >
                <label>
                  Template
                  <select
                    value={template}
                    onChange={(e) => pick(e.target.value)}
                  >
                    {data.templates.map((t) => (
                      <option key={t} value={t}>
                        {t.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <p>{help[template]}</p>
                {template !== "model" && (
                  <>
                    <label>
                      Start (local time)
                      <input type="datetime-local" name="since_at" />
                    </label>
                    <label>
                      End, exclusive (local time)
                      <input type="datetime-local" name="until_at" />
                    </label>
                  </>
                )}
                {!data.lab && (
                  <label>
                    Schedule once (optional, local time)
                    <input type="datetime-local" name="due_at" />
                  </label>
                )}
                <Button type="submit" disabled={busy}>
                  Create report
                </Button>
                <p>
                  Leave times blank for immediate capture of up to 5,000
                  records. Downloads expire after 24 hours.
                </p>
              </form>
            </section>
            <section>
              <h2>My reports · {data.jobs.length}</h2>
              {!data.jobs.length && (
                <p>
                  No reports yet. Choose a template to create your first
                  snapshot.
                </p>
              )}
              {data.jobs.map((j) => (
                <article key={j.id}>
                  <div className="fleetHeader">
                    <strong>
                      <FileText size={16} /> {j.template.toUpperCase()}
                    </strong>
                    <span className={j.state === "ready" ? "good" : ""}>
                      {j.state}
                    </span>
                  </div>
                  {j.demo && <small>DEMO · Synthetic data</small>}
                  <p>
                    {j.captured_at
                      ? "Captured " + date(j.captured_at)
                      : "Due " + date(j.due_at)}
                  </p>
                  {j.state === "ready" && (
                    <>
                      <p>
                        {j.total} {j.total === 1 ? "record" : "records"} ·
                        Expires {date(j.expires_at)}
                      </p>
                      <div className="downloads">
                        {["pdf", "csv"].map((fmt) => (
                          <a
                            key={fmt}
                            download
                            href={"/api/dashboard/reports/" + j.id + "/" + fmt}
                          >
                            Download {fmt.toUpperCase()}
                          </a>
                        ))}
                      </div>
                    </>
                  )}
                </article>
              ))}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
