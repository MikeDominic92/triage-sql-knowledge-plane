import { Activity, Boxes, Download, FileLock2, Fingerprint, Gauge, Lock, ShieldCheck, Timer } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BrandMark } from "../components/WorkspaceRail";
import { Badge } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { useApp } from "../lib/context";
import { EDGES, NODE_BY_ID, NODES, tallLayout, wideLayout, type Edge, type Layout, type NodeId } from "./architectureModel";

// ---------------------------------------------------------------------------
// Geometry

function anchors(l: Layout, id: NodeId) {
  const p = l.pos[id];
  return {
    L: { x: p.x, y: p.y + l.nodeH / 2 },
    R: { x: p.x + l.nodeW, y: p.y + l.nodeH / 2 },
    T: { x: p.x + l.nodeW / 2, y: p.y },
    B: { x: p.x + l.nodeW / 2, y: p.y + l.nodeH },
    C: { x: p.x + l.nodeW / 2, y: p.y + l.nodeH / 2 },
  };
}

function edgeGeometry(l: Layout, e: Edge): { d: string; lx: number; ly: number; anchor: "middle" | "start" } {
  const a = anchors(l, e.from);
  const b = anchors(l, e.to);
  if (!l.vertical) {
    if (e.feedback) {
      const x0 = l.pos[e.from].x + 36;
      const yLow = l.height-22;
      return { d: `M${x0},${a.B.y} V${yLow} H${b.B.x} V${b.B.y + 2}`, lx: 640, ly: yLow-8, anchor: "middle" };
    }
    if (a.C.y === b.C.y) {
      const fwd = a.C.x < b.C.x;
      const s = fwd ? a.R : a.L;
      const t = fwd ? b.L : b.R;
      return { d: `M${s.x},${s.y} H${t.x + (fwd ? -2 : 2)}`, lx: (s.x + t.x) / 2, ly: s.y-10, anchor: "middle" };
    }
    if (a.C.x === b.C.x) {
      const down = a.C.y < b.C.y;
      const s = down ? a.B : a.T;
      const t = down ? b.T : b.B;
      return { d: `M${s.x},${s.y} V${t.y + (down ? -2 : 2)}`, lx: s.x + 10, ly: (s.y + t.y) / 2 + 4, anchor: "start" };
    }
    return { d: `M${a.B.x},${a.B.y} V${b.C.y} H${b.L.x-2}`, lx: a.B.x + 10, ly: b.C.y-10, anchor: "start" };
  }
  // Tall layout
  if (e.feedback) {
    const gx = l.width-16;
    return { d: `M${a.R.x},${a.R.y} H${gx} V${b.R.y} H${b.R.x + 2}`, lx: gx-4, ly: (a.R.y + b.R.y) / 2, anchor: "middle" };
  }
  const order = NODES.map((n) => n.id);
  const adjacent = order.indexOf(e.to)-order.indexOf(e.from) === 1;
  if (adjacent) return { d: `M${a.B.x},${a.B.y} V${b.T.y-2}`, lx: a.B.x + 10, ly: (a.B.y + b.T.y) / 2 + 4, anchor: "start" };
  const gx = 8;
  return { d: `M${a.L.x},${a.L.y} H${gx} V${b.L.y} H${b.L.x-2}`, lx: gx, ly: (a.L.y + b.L.y) / 2, anchor: "start" };
}

// ---------------------------------------------------------------------------
// Graph

function Graph({ layout, selected, onSelect, svgRef, interactive = true, idPrefix }: {
  layout: Layout; selected: NodeId; onSelect: (id: NodeId) => void; svgRef?: React.Ref<SVGSVGElement>; interactive?: boolean; idPrefix: string;
}) {
  const marker = `${idPrefix}-arrow`;
  const markerFb = `${idPrefix}-arrow-fb`;
  const titleSize = layout.vertical ? 15 : 16.5;
  const subSize = layout.vertical ? 12 : 13;
  return (
    <svg
      ref={svgRef}
      className="arch-svg"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      role="group"
      aria-label="ResolveGraph architecture: ticket intake, five step deterministic pipeline, read only SQL proof, human approval, SHA-256 receipts, and the weekly knowledge loop"
      xmlns="http://www.w3.org/2000/svg"
      fontFamily="Geist Variable, Geist, system-ui, sans-serif"
    >
      <defs>
        <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--ink-secondary)" />
        </marker>
        <marker id={markerFb} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--accent-ink)" />
        </marker>
      </defs>
      <rect x="0" y="0" width={layout.width} height={layout.height} fill="var(--surface-inset)" />

      {EDGES.map((e) => {
        const g = edgeGeometry(layout, e);
        const showLabel = e.label && (!layout.vertical || e.feedback || e.from === "sql");
        return (
          <g key={`${e.from}-${e.to}`}>
            <path
              d={g.d}
              fill="none"
              stroke={e.feedback ? "var(--accent-ink)" : "var(--ink-secondary)"}
              strokeWidth={1.6}
              strokeDasharray={e.feedback ? "6 5" : undefined}
              markerEnd={`url(#${e.feedback ? markerFb : marker})`}
            />
            {showLabel && !(layout.vertical && e.feedback) && (
              <text x={g.lx} y={g.ly} textAnchor={g.anchor} fontSize={13} fill="var(--ink-secondary)" className="num">
                {e.feedback && !layout.vertical ? "KB rules and eval cases feed retrieval" : e.label}
              </text>
            )}
          </g>
        );
      })}

      {NODES.map((n) => {
        const p = layout.pos[n.id];
        const sel = n.id === selected;
        const onKey = (ev: KeyboardEvent<SVGGElement>) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onSelect(n.id);
          }
        };
        return (
          <g
            key={n.id}
            className="node-hit"
            transform={`translate(${p.x},${p.y})`}
            {...(interactive
              ? { role: "button", tabIndex: 0, "aria-pressed": sel, "aria-label": `${n.step ? `Step ${n.step}, ` : ""}${n.title}: ${n.sub}`, onClick: () => onSelect(n.id), onKeyDown: onKey, "data-testid": `arch-node-${n.id}` }
              : {})}
          >
            <rect
              className="node-box"
              width={layout.nodeW}
              height={layout.nodeH}
              rx={6}
              fill={n.gate ? "var(--accent-primary-soft)" : "var(--surface-pane)"}
              stroke={sel ? "var(--accent-ink)" : "var(--control-border)"}
              strokeWidth={sel ? 2.5 : 1.2}
            />
            {n.step && (
              <g transform={`translate(12,${layout.nodeH / 2})`}>
                <circle r={11} cx={11} cy={0} fill="var(--action-solid)" />
                <text x={11} y={0} dy="0.35em" textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--ink-on-accent)" className="num">{n.step}</text>
              </g>
            )}
            <text x={n.step ? 42 : 14} y={layout.vertical ? 26 : 32} fontSize={titleSize} fontWeight={600} fill="var(--ink-primary)">{n.title}</text>
            <text x={n.step ? 42 : 14} y={layout.vertical ? 45 : 54} fontSize={subSize} fill="var(--ink-secondary)">{n.sub}</text>
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// SVG export with CSS variables resolved to concrete sRGB hex.

function resolveColor(expr: string, cache: Map<string, string>): string {
  const hit = cache.get(expr);
  if (hit) return hit;
  const probe = document.createElement("span");
  probe.style.color = expr;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  let out = computed;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    out = `#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("")}`;
    if (a !== undefined && a < 255) out = `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
  }
  cache.set(expr, out);
  return out;
}

export function exportSvg(svg: SVGSVGElement, theme: string): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const cache = new Map<string, string>();
  const vb = svg.viewBox.baseVal;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(vb.width));
  clone.setAttribute("height", String(vb.height));
  clone.removeAttribute("class");
  clone.querySelectorAll("*").forEach((el) => {
    for (const attr of ["fill", "stroke"]) {
      const v = el.getAttribute(attr);
      if (v && v.includes("var(")) el.setAttribute(attr, resolveColor(v, cache));
    }
    for (const attr of ["role", "tabindex", "aria-pressed", "data-testid", "class"]) el.removeAttribute(attr);
  });
  const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
  title.textContent = `ResolveGraph architecture (${theme} theme)`;
  clone.insertBefore(title, clone.firstChild);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}\n`;
}

// ---------------------------------------------------------------------------

function useIsNarrow(ref: React.RefObject<HTMLElement | null>, threshold = 720): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setNarrow(entry.contentRect.width < threshold));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, threshold]);
  return narrow;
}

const PROOF_BADGES = [
  { icon: <Gauge aria-hidden />, label: "56/56 golden evals" },
  { icon: <ShieldCheck aria-hidden />, label: "0.00 leak rate" },
  { icon: <Lock aria-hidden />, label: "SELECT / WITH AST lock" },
  { icon: <Fingerprint aria-hidden />, label: "SHA-256 hash chain" },
  { icon: <FileLock2 aria-hidden />, label: "Zero PII .invalid seed" },
];

const CAPTURE_STATS: Array<[string, string, string]> = [
  ["Golden eval pass", "56/56", "Wilson 95% CI 0.936 to 1.000"],
  ["Never answer leak", "0.00", "10 adversarial cases"],
  ["Ungrounded citations", "0.00", "every sentence keyed"],
  ["SQL sandbox", "500 / 2000", "row cap / ms timeout"],
  ["Autonomous sends", "0", "human gate on every reply"],
];

export function ArchitectureCard({ capture = false }: { capture?: boolean }) {
  const { api, profile, dataVersion } = useApp();
  const [selected, setSelected] = useState<NodeId>(capture ? "sql" : "guard");
  const wrapRef = useRef<HTMLDivElement>(null);
  const narrow = useIsNarrow(wrapRef) && !capture;
  const wideRef = useRef<SVGSVGElement>(null);
  const chain = useAsync(() => api.verifyReceipts(), [api, dataVersion]);
  const health = useAsync(() => api.health(), [api, dataVersion]);
  const node = NODE_BY_ID[selected];

  const live: Partial<Record<NodeId, string>> = {
    tickets: health.data ? `${health.data.seeded_tickets} tickets seeded (${health.data.db_engine})` : undefined,
    ledger: chain.data ? `${chain.data.count} receipts, chain ${chain.data.valid ? "valid" : "broken"}` : undefined,
    eval: "56 of 56 passing, Wilson 95% CI 0.936 to 1.000",
    profiles: `Active preset ${profile}`,
    sql: "500 row cap, 2000 ms timeout",
  };

  function download() {
    const svg = wideRef.current;
    if (!svg) return;
    const text = exportSvg(svg, document.documentElement.dataset.theme ?? "light");
    const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "resolvegraph-architecture.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="grid gap-3">
      {!capture && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="prose-read text-sm text-ink-2">Select any node to inspect its module, invariant, and budget. Keyboard: Tab to a node, Enter to inspect.</p>
          <button type="button" className="btn btn-primary" onClick={download} data-testid="download-svg">
            <Download aria-hidden />
            Download Architecture SVG
          </button>
        </div>
      )}
      <section
        id="architecture-showcase-card"
        className={`pane ${capture ? "flex h-[900px] w-[1440px] flex-col rounded-none border-0 px-10 py-9" : "p-4 md:p-6"}`}
        aria-labelledby="arch-title"
        data-testid="architecture-card"
      >
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden sm:block"><BrandMark size={capture ? 44 : 36} /></span>
            <div className="min-w-0">
              <h2 id="arch-title" className={capture ? "text-2xl font-semibold tracking-tight" : "text-lg font-semibold tracking-tight"}>ResolveGraph architecture and proof graph</h2>
              <p className="prose-read text-sm text-ink-2">Deterministic safety before generation. Every external action waits for a human and leaves a hash chained receipt.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={api.mode === "live" ? "pass" : "neutral"} icon={<Activity aria-hidden />}>{api.mode === "live" ? "Live API" : "Browser sandbox"}</Badge>
            <Badge tone="neutral" icon={<Boxes aria-hidden />}>seed 20261207</Badge>
          </div>
        </header>

        <div ref={wrapRef} className={`mt-5 grid gap-4 ${capture ? "grid-cols-[1fr_340px]" : "xl:grid-cols-[minmax(0,1fr)_320px]"}`}>
          <div className="inset min-w-0 overflow-hidden p-0">
            {narrow ? (
              <>
                <Graph layout={tallLayout()} selected={selected} onSelect={setSelected} idPrefix="tall" />
                <div hidden>
                  <Graph layout={wideLayout()} selected={selected} onSelect={setSelected} svgRef={wideRef} interactive={false} idPrefix="export" />
                </div>
              </>
            ) : (
              <Graph layout={wideLayout()} selected={selected} onSelect={setSelected} svgRef={wideRef} idPrefix="wide" />
            )}
          </div>

          <aside className="inset min-w-0 p-4" aria-live="polite" data-testid="arch-inspector">
            <p className="label">{node.step ? `Pipeline step ${node.step}` : node.gate ? "Control point" : "Module"}</p>
            <h3 className="mt-1 text-lg font-semibold" data-testid="arch-inspector-title">{node.title}</h3>
            <p className="hash mt-1 text-xs text-ink-2">{node.module}</p>
            <p className="prose-read mt-3 text-sm">{node.does}</p>
            <dl className="mt-3 grid gap-2.5 text-sm">
              <div>
                <dt className="label flex items-center gap-1.5"><ShieldCheck width={13} height={13} aria-hidden />Invariant</dt>
                <dd className="m-0 mt-0.5">{node.invariant}</dd>
              </div>
              <div>
                <dt className="label flex items-center gap-1.5"><Timer width={13} height={13} aria-hidden />Latency budget</dt>
                <dd className="num m-0 mt-0.5">{node.budget}</dd>
              </div>
              <div>
                <dt className="label flex items-center gap-1.5"><Lock width={13} height={13} aria-hidden />Guardrail</dt>
                <dd className="m-0 mt-0.5">{node.guardrail}</dd>
              </div>
              {live[selected] && (
                <div>
                  <dt className="label flex items-center gap-1.5"><Activity width={13} height={13} aria-hidden />Live</dt>
                  <dd className="num m-0 mt-0.5" data-testid="arch-live">{live[selected]}</dd>
                </div>
              )}
            </dl>
          </aside>
        </div>

        {capture && (
          <dl className="m-0 mt-4 grid grid-cols-5 gap-3">
            {CAPTURE_STATS.map(([k, v, foot]) => (
              <div key={k} className="inset px-4 py-3">
                <dt className="label">{k}</dt>
                <dd className="num m-0 mt-0.5 text-2xl font-semibold">{v}</dd>
                <dd className="m-0 text-xs text-ink-2">{foot}</dd>
              </div>
            ))}
          </dl>
        )}

        <ul className="m-0 mt-4 flex list-none flex-wrap gap-2 p-0" aria-label="Verified proof metrics" data-testid="proof-badges">
          {PROOF_BADGES.map((b) => (
            <li key={b.label}><Badge tone="pass" icon={b.icon} className="min-h-8 px-3 text-sm">{b.label}</Badge></li>
          ))}
          {chain.data && !capture && (
            <li><Badge tone="info" icon={<Fingerprint aria-hidden />} className="min-h-8 px-3 text-sm"><span className="num">{chain.data.count}</span> receipts this session</Badge></li>
          )}
        </ul>
        {capture && (
          <p className="mt-auto pt-4 text-sm text-ink-2">React 19, Vite 8, TypeScript strict, FastAPI, PostgreSQL 16 with pgvector, SQLite zero key mode. Synthetic data only.</p>
        )}
      </section>
    </div>
  );
}

export function ArchitectureView() {
  return <ArchitectureCard />;
}
