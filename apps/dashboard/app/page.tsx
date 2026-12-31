"use client";
import Link from "next/link";
import { useState } from "react";
import {
  Activity,
  BrainCircuit,
  FlaskConical,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { Navigation, DetailDialog, Badge, Button } from "@sentinel/ui";
import { Radar } from "./radar";
import "./tour.css";
const panels = [
  {
    title: "Command Centre",
    icon: Activity,
    description: "Compare the sign-in with a normal workday.",
  },
  {
    title: "SAGE",
    icon: BrainCircuit,
    description: "Review an evidence-based explanation.",
  },
  {
    title: "Simulation Lab",
    icon: FlaskConical,
    description: "Replay the sequence one event at a time.",
  },
];
const events = [
  ["09:04", "Workday sign-in", "EVT-022"],
  ["18:12", "Session closed", "EVT-023"],
  ["23:47", "After-hours sign-in", "EVT-024"],
];
export default function Tour() {
  const [current, select] = useState(0);
  const [count, show] = useState(1);
  return (
    <div className="tour">
      <Navigation>
        <a className="hidden sm:block" href="#tour">
          Product tour
        </a>
        <Link href="/account">Sign in</Link>
        <Link className="hidden sm:block" href="/health">
          System health
        </Link>
      </Navigation>
      <main className="wrap">
        <div className="intro">
          <div className="copy">
            <div className="label">Security operations</div>
            <h1>
              Detect.
              <br />
              Investigate.
              <br />
              <em>Defend.</em>
            </h1>
            <p>
              Follow a late-night sign-in from the first alert to the evidence
              behind it. Explore Sentinel AI with synthetic data from NovaTech
              Industries.
            </p>
            <Link className="inline-block mb-5 underline" href="/lab">
              Launch simulation lab →
            </Link>
            <div className="flex gap-5 items-center">
              <DetailDialog
                title="After-hours sign-in"
                description="Synthetic incident · EVT-024 · Pune"
                trigger="Open sample event"
              >
                <Badge level="High" />
                <dl>
                  {[
                    ["Time", "23:47 IST"],
                    ["Identity", "Employee-024"],
                    ["Device", "LAPTOP-104"],
                    ["Expected hours", "09:00–18:30 IST"],
                  ].map(([key, value]) => (
                    <div
                      key={key}
                      className="flex justify-between mt-4 text-sm"
                    >
                      <dt>{key}</dt>
                      <dd>
                        <strong>{value}</strong>
                      </dd>
                    </div>
                  ))}
                </dl>
              </DetailDialog>
              <a href="#tour" className="flex gap-2 items-center">
                Explore <ArrowRight size={16} />
              </a>
            </div>
          </div>
          <Radar />
        </div>
        <div id="tour">
          <div className="label">Interactive preview · Synthetic</div>
          <div className="choices">
            {panels.map(({ title, icon: Icon, description }, i) => (
              <button
                key={title}
                aria-pressed={current === i}
                onClick={() => {
                  select(i);
                  show(1);
                }}
              >
                <Icon size={22} />
                <strong>{title}</strong>
                <span>{description}</span>
              </button>
            ))}
          </div>
          <section className="example" aria-live="polite">
            <h2>{panels[current].title}</h2>
            <div>Employee-024 · LAPTOP-104 · Pune</div>
            {current === 1 ? (
              <p>
                Sample explanation · EVT-023 records a session ending at 18:12
                IST. EVT-024 shows a new sign-in at 23:47, more than five hours
                after the usual workday ends. Check the shift schedule before
                escalating. Timing alone cannot establish misuse.
              </p>
            ) : (
              <>
                {events
                  .slice(0, current === 0 ? 3 : count)
                  .map(([time, title, id]) => (
                    <div className="event" key={id}>
                      <code>{time} IST</code>
                      <strong>{title}</strong>
                      <span>{id}</span>
                    </div>
                  ))}
                {current === 2 && (
                  <Button
                    className="mt-5"
                    onClick={() => show(count === 3 ? 1 : count + 1)}
                  >
                    {count === 3 ? (
                      <>
                        <RotateCcw size={15} />
                        Restart replay
                      </>
                    ) : (
                      <>
                        Next event <ArrowRight size={15} />
                      </>
                    )}
                  </Button>
                )}
              </>
            )}
          </section>
        </div>
        <footer className="flex gap-5">
          <Link href="/health">System health</Link>
          <Link href="/preview">Component preview</Link>
        </footer>
      </main>
    </div>
  );
}
