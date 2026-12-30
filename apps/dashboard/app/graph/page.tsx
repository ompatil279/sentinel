"use client";
import { Suspense, useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Navigation } from "@sentinel/ui";
import {
  Network,
  UserRound,
  Monitor,
  Cloud,
  Activity,
  TriangleAlert,
  Folder,
  Play,
  Pause,
} from "lucide-react";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  forceCenter,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force";
import Sage from "../sage";
import "./graph.css";

const icons = {
  Case: Folder,
  Alert: TriangleAlert,
  Event: Activity,
  Account: UserRound,
  Device: Monitor,
  Cloud,
};
type Kind = keyof typeof icons;
const colors: Record<Kind, string> = {
  Account: "#00d4ff",
  Device: "#4adec1",
  Event: "#b5a0ff",
  Alert: "#ffad5b",
  Case: "#ff819c",
  Cloud: "#73a8ff",
};
type Vertex = { id: string; kind: Kind; label: string };
type Point = Vertex & SimulationNodeDatum;
type Edge = {
  source: string;
  target: string;
  relation: string;
  evidence: string;
};
type Data = {
  nodes: Vertex[];
  edges: Edge[];
  records: Record<
    string,
    {
      category: string;
      severity: number;
      provenance: string;
      occurred_at: string;
    }
  >;
  expandable: string[];
  truncated: boolean;
};
function layout(data: Data) {
  const points: Point[] = data.nodes.map((v) => ({ ...v }));
  const links = data.edges.map((e) => ({ ...e }));
  const engine = forceSimulation(points)
    .stop()
    .force(
      "links",
      forceLink<Point, Edge>(links)
        .id((d) => d.id)
        .distance(116),
    )
    .force("repel", forceManyBody().strength(-480))
    .force("space", forceCollide(67))
    .force("center", forceCenter(0, 0))
    .force("x", forceX().strength(0.04))
    .force("y", forceY().strength(0.14));
  engine.tick(200);
  const xs = points.map((p) => p.x ?? 0),
    ys = points.map((p) => p.y ?? 0);
  const minX = Math.min(...xs) - 86,
    minY = Math.min(...ys) - 62;
  return {
    points: new Map(points.map((p) => [p.id, p])),
    box: [
      minX,
      minY,
      Math.max(...xs) - minX + 86,
      Math.max(...ys) - minY + 72,
    ].join(" "),
  };
}
export default function Page() {
  return (
    <Suspense fallback={<p>Loading graph…</p>}>
      <CaseGraph />
    </Suspense>
  );
}
function CaseGraph() {
  const id = useSearchParams().get("case") ?? "";
  const [data, set] = useState<Data>(),
    [error, warn] = useState(""),
    [expanded, expand] = useState("");
  const [zoom, scale] = useState(1);
  const [search, find] = useState(""),
    [kind, filter] = useState(""),
    [chosen, select] = useState(""),
    [index, seek] = useState(0),
    [running, play] = useState(false);
  useEffect(() => {
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    const controller = new AbortController();
    fetch(
      "/api/dashboard/graph/" +
        encodeURIComponent(id) +
        "?" +
        new URLSearchParams(expanded ? { expand: expanded } : {}),
      {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(12000),
        ]),
      },
    )
      .then(async (r) => {
        if (r.status === 401) location.replace("/account");
        if (!r.ok) throw Error();
        const result: Data = await r.json();
        if (!controller.signal.aborted) {
          set(result);
          seek(Object.keys(result.records).length);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          warn("Graph unavailable. Check case access and evidence.");
      });
    return () => {
      channel.close();
      controller.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, [id, expanded]);
  const map = useMemo(() => (data ? layout(data) : null), [data]);
  const keys = data
    ? Object.keys(data.records).sort(
        (a, b) =>
          Date.parse(data.records[a].occurred_at) -
          Date.parse(data.records[b].occurred_at),
      )
    : [];
  const count = keys.length;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => {
      if (index >= count) play(false);
      else seek(index + 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [running, index, count]);
  const visible = new Set(keys.slice(0, index));
  function match(v: Vertex) {
    return (
      (!kind || v.kind === kind) &&
      (v.label + " " + v.id).toLowerCase().includes(search.toLowerCase().trim())
    );
  }
  const edges =
    data && map
      ? data.edges.filter(
          (e) =>
            visible.has(e.evidence) &&
            (match(map.points.get(e.source)!) ||
              match(map.points.get(e.target)!)),
        )
      : [];
  const present = new Set(edges.flatMap((e) => [e.source, e.target]));
  const nodes = data?.nodes.filter((n) => present.has(n.id)) ?? [];
  const focus =
    nodes.find((n) => n.id === chosen) ??
    nodes.find((n) => match(n) && n.kind === "Account") ??
    nodes.find(match);
  const refs = [
    ...new Set(
      edges
        .filter((e) => e.source === focus?.id || e.target === focus?.id)
        .map((e) => e.evidence),
    ),
  ];
  function changeExpansion(value: string) {
    set(undefined);
    play(false);
    warn("");
    expand(value);
    find("");
    filter("");
  }
  return (
    <>
      <Navigation>
        <Link href={"/cases?case=" + encodeURIComponent(id)}>
          Investigations
        </Link>
        <Link href="/dashboard">Dashboard</Link>
      </Navigation>
      <main className="wrap relations">
        <div className="label">
          <Network size={16} /> Evidence explorer
        </div>
        <h1>Investigation graph</h1>
        {error ? (
          <p role="alert">
            {error} <button onClick={() => location.reload()}>Retry</button>
          </p>
        ) : !data || !map ? (
          <p role="status">Loading graph…</p>
        ) : (
          <>
            <div className="graphTools">
              <button
                aria-label="Zoom out"
                disabled={zoom <= 1}
                onClick={() => scale(zoom - 0.5)}
              >
                −
              </button>
              <button
                aria-label="Zoom in"
                disabled={zoom >= 4}
                onClick={() => scale(zoom + 0.5)}
              >
                +
              </button>
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  select("");
                }}
                placeholder="Find a node or ID"
                aria-label="Find node"
              />
              <select
                aria-label="Node type"
                value={kind}
                onChange={(e) => {
                  filter(e.target.value);
                  select("");
                }}
              >
                <option value="">All types</option>
                {Object.keys(icons).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <span>
                {nodes.length} nodes · {edges.length} links
              </span>
              {expanded && (
                <button onClick={() => changeExpansion("")}>Collapse</button>
              )}
            </div>
            <div className="graphGrid">
              <section>
                <div className="canvas">
                  {!nodes.length ? (
                    <p role="status">No matching nodes</p>
                  ) : (
                    <svg
                      style={{
                        width: zoom * 100 + "%",
                        height: zoom * 100 + "%",
                        maxWidth: "none",
                      }}
                      viewBox={map.box}
                      role="group"
                      aria-label="Evidence relationships"
                    >
                      {edges.map((e, i) => {
                        const a = map.points.get(e.source)!,
                          b = map.points.get(e.target)!;
                        return (
                          <line
                            key={i}
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={
                              refs.includes(e.evidence) ? "#719cc4" : "#354966"
                            }
                            strokeWidth="2"
                          />
                        );
                      })}
                      {nodes.map((v) => {
                        const p = map.points.get(v.id)!,
                          Icon = icons[v.kind],
                          color = colors[v.kind];
                        return (
                          <g
                            key={v.id}
                            role="button"
                            aria-label={v.kind + " " + v.label}
                            aria-pressed={focus?.id === v.id}
                            tabIndex={0}
                            transform={"translate(" + p.x + "," + p.y + ")"}
                            onClick={() => select(v.id)}
                            onKeyDown={(e) => {
                              if (["Enter", " "].includes(e.key)) {
                                e.preventDefault();
                                select(v.id);
                              }
                            }}
                          >
                            <title>{v.label}</title>
                            <circle
                              r="31"
                              fill={color}
                              opacity={focus?.id === v.id ? 0.25 : 0.1}
                            />
                            <circle
                              r="22"
                              stroke={color}
                              strokeWidth={focus?.id === v.id ? 3 : 1}
                              fill="#0c182c"
                            />
                            <Icon
                              x={-10}
                              y={-10}
                              width={20}
                              height={20}
                              color={color}
                            />
                            <text
                              y="46"
                              textAnchor="middle"
                              fill="#edf4ff"
                              stroke="#09111f"
                              strokeWidth="5"
                              paintOrder="stroke"
                              fontSize="12"
                            >
                              {v.label.length > 18
                                ? v.label.slice(0, 16) + "…"
                                : v.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </div>
                <div className="playbar">
                  <button
                    aria-label={running ? "Pause timeline" : "Play timeline"}
                    onClick={() => {
                      if (!running && index >= count) seek(1);
                      play(!running);
                    }}
                  >
                    {running ? <Pause size={16} /> : <Play size={16} />}
                  </button>
                  <input
                    aria-label="Timeline position"
                    type="range"
                    min={1}
                    max={count}
                    value={index}
                    onChange={(e) => {
                      play(false);
                      seek(Number(e.target.value));
                    }}
                  />
                  <span>
                    {index} / {count}
                  </span>
                </div>
                <p>
                  {keys[index - 1] &&
                    new Date(data.records[keys[index - 1]].occurred_at)
                      .toISOString()
                      .slice(0, 19)
                      .replace("T", " ")}{" "}
                  UTC {data.truncated ? " · Limited context" : ""}
                </p>
              </section>
              <section className="nodeInfo">
                {focus ? (
                  <>
                    <div className="label">{focus.kind}</div>
                    <h2>{focus.label}</h2>
                    {data.expandable.includes(focus.id) &&
                      expanded !== focus.id && (
                        <button onClick={() => changeExpansion(focus.id)}>
                          Expand activity
                        </button>
                      )}
                    {refs.length > 0 && <Sage events={refs.slice(0, 8)} />}
                    <h3>Evidence · {refs.length}</h3>
                    {refs.length > 8 && (
                      <p>SAGE uses the first eight events shown.</p>
                    )}
                    {refs.map((k) => (
                      <div className="observation" key={k}>
                        <strong>
                          {data.records[k].category} · S
                          {data.records[k].severity}
                        </strong>
                        <p>
                          {data.records[k].provenance} ·{" "}
                          {new Date(data.records[k].occurred_at)
                            .toISOString()
                            .slice(0, 16)
                            .replace("T", " ")}{" "}
                          UTC
                        </p>
                        <small>{k}</small>
                      </div>
                    ))}
                  </>
                ) : (
                  <p>Select a node to inspect its evidence.</p>
                )}
              </section>
            </div>
            <details>
              <summary>Relationship list · {edges.length}</summary>
              <ul>
                {edges.map((e, i) => (
                  <li key={i}>
                    <button onClick={() => select(e.source)}>
                      {map.points.get(e.source)?.label}
                    </button>{" "}
                    {e.relation}{" "}
                    <button onClick={() => select(e.target)}>
                      {map.points.get(e.target)?.label}
                    </button>
                    <small>Event {e.evidence}</small>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </main>
    </>
  );
}
