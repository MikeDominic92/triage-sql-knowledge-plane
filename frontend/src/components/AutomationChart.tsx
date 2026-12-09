import { useEffect, useRef, useState } from "react";
import type { AutomationPoint } from "../lib/failures";
import { pct } from "../lib/format";

// One y axis (0 to 100 percent), two series. The quality adjusted rate is the
// story, drawn in the edition accent; the raw rate is context, drawn in warm
// gray with a dash so identity never rests on color alone. Legend, direct end
// labels, crosshair tooltip, and a table view are all present.

const H = 260;
const M = { top: 16, right: 96, bottom: 30, left: 40 };

export function AutomationChart({ data }: { data: AutomationPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // Size the viewBox to the real container so 11px axis text renders at 11px.
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (i: number) => M.left + (data.length <= 1 ? 0 : (i / (data.length - 1)) * iw);
  const y = (v: number) => M.top + ih - v * ih;
  const path = (k: "raw_rate" | "verified_rate") => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join(" ");
  const last = data[data.length - 1];
  const h = hover !== null ? data[hover] : null;
  const gap = last ? last.raw_rate - last.verified_rate : 0;

  return (
    <figure className="chart" data-testid="automation-chart">
      <figcaption className="chart-cap">
        <span className="chart-title">Raw automation rate against quality adjusted rate, by week</span>
        <span className="chart-sub">
          Raw counts conversations closed after 24 hours of silence as resolved. Quality adjusted counts only resolutions with zero reopens and zero human takeovers.
          {last && <> In {last.week} the gap is <span className="mono">{pct(gap)}</span> of all conversations.</>}
        </span>
      </figcaption>
      <div className="chart-controls">
        <ul className="legend" aria-label="Legend">
          <li><svg width="22" height="8" aria-hidden><line x1="1" y1="4" x2="21" y2="4" className="s-verified" /></svg>Quality adjusted</li>
          <li><svg width="22" height="8" aria-hidden><line x1="1" y1="4" x2="21" y2="4" className="s-raw" /></svg>Raw, includes quiet closes</li>
        </ul>
        <button type="button" className="btn btn-quiet" aria-pressed={table} onClick={() => setTable((t) => !t)} data-testid="chart-table-toggle">
          {table ? "Show chart" : "Show table"}
        </button>
      </div>
      {table ? (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Automation rates by week">
          <table className="ledger-table">
            <thead>
              <tr><th scope="col">Week</th><th scope="col" className="num">Conversations</th><th scope="col" className="num">Quiet closes</th><th scope="col" className="num">Reopened</th><th scope="col" className="num">Takeovers</th><th scope="col" className="num">Raw</th><th scope="col" className="num">Quality adjusted</th></tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.week}><td className="mono">{d.week}</td><td className="num">{d.conversations}</td><td className="num">{d.quiet_closed}</td><td className="num">{d.reopened}</td><td className="num">{d.takeovers}</td><td className="num">{pct(d.raw_rate, 1)}</td><td className="num">{pct(d.verified_rate, 1)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart-box" ref={boxRef}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="chart-svg"
            role="img"
            aria-label={`Line chart. ${data.map((d) => `${d.week}: raw ${pct(d.raw_rate)}, quality adjusted ${pct(d.verified_rate)}`).join("; ")}.`}
            onPointerLeave={() => setHover(null)}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const px = ((e.clientX - r.left) / r.width) * W;
              const i = Math.round(((px - M.left) / iw) * (data.length - 1));
              setHover(Math.max(0, Math.min(data.length - 1, i)));
            }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className={t === 0 ? "axis-base" : "grid"} />
                <text x={M.left - 8} y={y(t)} className="axis-text" textAnchor="end" dominantBaseline="middle">{Math.round(t * 100)}%</text>
              </g>
            ))}
            {data.map((d, i) => (
              <text key={d.week} x={x(i)} y={H - 10} className="axis-text" textAnchor="middle">{d.week}</text>
            ))}
            <path d={path("raw_rate")} className="s-raw" fill="none" />
            <path d={path("verified_rate")} className="s-verified" fill="none" />
            {data.map((d, i) => (
              <g key={`m-${d.week}`}>
                <circle cx={x(i)} cy={y(d.raw_rate)} r={hover === i ? 4.5 : 3} className="m-raw" />
                <circle cx={x(i)} cy={y(d.verified_rate)} r={hover === i ? 4.5 : 3} className="m-verified" />
              </g>
            ))}
            {last && (
              <>
                <text x={W - M.right + 8} y={y(last.raw_rate)} className="label-text" dominantBaseline="middle">Raw {pct(last.raw_rate)}</text>
                <text x={W - M.right + 8} y={y(last.verified_rate)} className="label-text strong" dominantBaseline="middle">Adjusted {pct(last.verified_rate)}</text>
              </>
            )}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} className="crosshair" />}
          </svg>
          {h && hover !== null && (
            <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }} role="status">
              <p className="mono">{h.week}</p>
              <p>Raw <span className="mono">{pct(h.raw_rate, 1)}</span></p>
              <p>Adjusted <span className="mono">{pct(h.verified_rate, 1)}</span></p>
              <p className="muted"><span className="mono">{h.quiet_closed}</span> quiet closes, <span className="mono">{h.reopened}</span> reopened</p>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
