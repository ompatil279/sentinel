"use client";
import { useRef, useState } from "react";
import {
  Sparkles,
  ThumbsUp,
  ThumbsDown,
  ArrowUp,
  X,
  FileSearch,
} from "lucide-react";
import "./sage.css";
type Answer = {
  id: string;
  created_at: string;
  locale: string;
  topic: string;
  mode: string;
  answer: string;
  citations: string[];
  helpful: boolean | null;
};
type Evidence = {
  event_id: string;
  occurred_at: string;
  category: string;
  provenance: string;
  severity: number;
};
const suggestions = [
  "Critical cases in 24 hours",
  "Weekly trends",
  "Posture changes",
];
async function request<T>(suffix: string, body?: object): Promise<T> {
  const opts: RequestInit = {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  };
  if (body) {
    const csrf = (await (await fetch("/api/auth/challenge", opts)).json()).csrf;
    opts.headers = { "Content-Type": "application/json", "X-CSRF-Token": csrf };
    opts.body = JSON.stringify(body);
    opts.method = "POST";
  }
  const r = await fetch("/api/dashboard/sage" + suffix, opts);
  if (r.status === 401) location.replace("/account");
  if (!r.ok)
    throw Error(
      r.status === 403
        ? "Investigator access required."
        : "Request unavailable. Please try again.",
    );
  return r.json();
}
export default function Sage({
  caseId,
  events,
}: {
  caseId?: string;
  events?: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null),
    list = useRef<HTMLDivElement>(null);
  const [size, resize] = useState(472),
    [locale, language] = useState("en"),
    [input, edit] = useState("");
  const [items, set] = useState<Answer[]>([]),
    [evidence, show] = useState<Evidence>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  async function action(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    warn("");
    show(undefined);
    try {
      await task();
    } catch (e) {
      set([]);
      warn(e instanceof Error ? e.message : "Unable to retrieve evidence.");
    } finally {
      wait(false);
    }
  }
  function launch() {
    ref.current?.showModal();
    set([]);
    void action(async () => set(await request<Answer[]>("")));
  }
  function ask(question: string, selected?: string) {
    void action(async () => {
      const reply = await request<Answer>("", {
        question,
        locale,
        case_id: selected,
        events: question === "Selection summary" ? events : undefined,
      });
      set([reply, ...items].slice(0, 20));
      edit("");
      list.current?.scrollTo(0, 0);
    });
  }
  function vote(a: Answer, helpful: boolean) {
    void action(async () => {
      await request("/" + a.id + "/feedback", { helpful });
      set(items.map((r) => (r.id === a.id ? { ...r, helpful } : r)));
    });
  }
  return (
    <>
      <button
        type="button"
        className="sageLaunch"
        onClick={launch}
        disabled={busy}
      >
        <Sparkles size={16} /> Ask SAGE
      </button>
      <dialog
        ref={ref}
        className="sage"
        aria-label="SAGE assistant"
        style={{ width: size }}
        onClose={() => {
          set([]);
          show(undefined);
          edit("");
        }}
      >
        <div className="sageHead">
          <div>
            <h2>
              <Sparkles size={20} /> SAGE
            </h2>
            <small>Sentinel AI Guidance Engine</small>
          </div>
          <button aria-label="Close SAGE" onClick={() => ref.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <div className="sageTools">
          <select
            aria-label="Answer language"
            value={locale}
            onChange={(e) => language(e.target.value)}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="mr">मराठी</option>
          </select>
          <label>
            Width
            <input
              type="range"
              aria-label="Panel width"
              min="380"
              max="760"
              step="4"
              value={size}
              onChange={(e) => resize(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="sagePrompts">
          {events?.length ? (
            <button disabled={busy} onClick={() => ask("Selection summary")}>
              Summarize selection
            </button>
          ) : null}
          {caseId && (
            <button disabled={busy} onClick={() => ask("Case summary", caseId)}>
              Summarize this case
            </button>
          )}
          {suggestions.map((q) => (
            <button key={q} disabled={busy} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
        <div className="sageList" ref={list} aria-busy={busy}>
          {error && <p role="alert">{error}</p>}
          {!items.length && !busy && !error && (
            <p>
              Choose a question to start. SAGE can read permitted evidence and
              cannot take action.
            </p>
          )}
          {items.map((a) => (
            <article key={a.id}>
              <div className="sageTop">
                <strong>
                  {a.topic === "missing" ? "Unsupported question" : a.topic}
                </strong>
                <small>
                  {a.mode} ·{" "}
                  {new Date(a.created_at)
                    .toISOString()
                    .slice(0, 16)
                    .replace("T", " ")}{" "}
                  UTC
                </small>
              </div>
              <p lang={a.locale}>{a.answer}</p>
              {a.citations.length > 0 && <small>Supporting events</small>}
              {a.citations.map((id) => (
                <div key={id}>
                  <button
                    className="cite"
                    disabled={busy}
                    aria-expanded={evidence?.event_id === id}
                    onClick={() =>
                      evidence?.event_id === id
                        ? show(undefined)
                        : action(async () =>
                            show(
                              await request<Evidence>(
                                "/" + a.id + "/evidence/" + id,
                              ),
                            ),
                          )
                    }
                  >
                    <FileSearch size={15} />
                    {id}
                  </button>
                  {evidence?.event_id === id && (
                    <div className="evidencePreview">
                      {evidence.category} · S{evidence.severity} ·{" "}
                      {evidence.provenance}
                      <br />
                      {new Date(evidence.occurred_at).toISOString()}
                    </div>
                  )}
                </div>
              ))}
              <div className="sageVotes">
                Helpful?
                <button
                  disabled={busy}
                  aria-pressed={a.helpful === true}
                  aria-label="Helpful answer"
                  onClick={() => vote(a, true)}
                >
                  <ThumbsUp size={15} />
                </button>
                <button
                  disabled={busy}
                  aria-pressed={a.helpful === false}
                  aria-label="Unhelpful answer"
                  onClick={() => vote(a, false)}
                >
                  <ThumbsDown size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
        <div role="status">{busy ? "Checking evidence…" : ""}</div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) ask(input.trim());
          }}
        >
          <input
            type="text"
            aria-label="Ask a question"
            value={input}
            onChange={(e) => edit(e.target.value)}
            placeholder="Ask about cases, trends or posture"
            maxLength={320}
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send question"
          >
            <ArrowUp size={18} />
          </button>
        </form>
        <small>Read-only · Latest 20 answers in this workspace</small>
      </dialog>
    </>
  );
}
