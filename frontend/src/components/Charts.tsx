import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

// Small, dependency free inline SVG charts. Rendered at true pixel width
// (ResizeObserver) so labels stay legible from 320px to 1440px.

export interface Datum { label: string; value: number }

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setW(Math.floor(entry.contentRect.width));
    });
    ro.observe(el);
    setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

const H = 200;
const M = { top: 24, right: 16, bottom: 28, left: 46 };

interface Tip { x: number; y: number; label: string; value: string }

export function ColumnChart({ data, title, desc, format = (v) => String(v), testId }: { data: Datum[]; title: string; desc: string; format?: (v: number) => string; testId?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.value), 1));
  const innerW = Math.max(0, width-M.left-M.right);
  const innerH = H-M.top-M.bottom;
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.min(24, band * 0.5);
  const ticks = [0, max / 2, max];
  const y = (v: number) => M.top + innerH-(v / max) * innerH;

  return (
    <div ref={ref} className="relative" data-testid={testId}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-labelledby={`${testId}-t ${testId}-d`} onPointerLeave={() => setTip(null)}>
          <title id={`${testId}-t`}>{title}</title>
          <desc id={`${testId}-d`}>{desc}</desc>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width-M.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={M.left-8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-muted)" className="num">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = M.left + band * i + band / 2;
            const top = y(d.value);
            const h = M.top + innerH-top;
            const r = Math.min(4, h);
            const x0 = cx-barW / 2;
            const path = h > 0
              ? `M${x0},${M.top + innerH} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW-r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${M.top + innerH} Z`
              : "";
            return (
              <g key={d.label}>
                {path && <path d={path} fill="var(--chart-series)" opacity={tip && tip.label !== d.label ? 0.55 : 1} />}
                <text x={cx} y={top-6} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--ink-secondary)" className="num">{format(d.value)}</text>
                <text x={cx} y={H-8} textAnchor="middle" fontSize={11} fill="var(--ink-muted)">{d.label}</text>
                <rect
                  x={M.left + band * i} y={M.top} width={band} height={innerH} fill="transparent"
                  onPointerMove={(e: ReactPointerEvent) => {
                    void e;
                    setTip({ x: cx, y: top-12, label: d.label, value: format(d.value) });
                  }}
                />
              </g>
            );
          })}
        </svg>
      )}
      {tip && (
        <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
          <strong className="num">{tip.value}</strong> <span className="text-ink-2">{tip.label}</span>
        </div>
      )}
    </div>
  );
}

export function LineChart({ data, title, desc, format = (v) => String(v), max: fixedMax, testId }: { data: Datum[]; title: string; desc: string; format?: (v: number) => string; max?: number; testId?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const max = fixedMax ?? niceMax(Math.max(...data.map((d) => d.value), 1));
  const innerW = Math.max(0, width-M.left-M.right);
  const innerH = H-M.top-M.bottom;
  const step = data.length > 1 ? innerW / (data.length-1) : 0;
  const pad = 12;
  const x = (i: number) => M.left + pad + (data.length > 1 ? ((innerW-pad * 2) / (data.length-1)) * i : innerW / 2);
  const y = (v: number) => M.top + innerH-(v / max) * innerH;
  const ticks = [0, max / 2, max];
  const pts = data.map((d, i) => `${x(i)},${y(d.value)}`).join(" ");
  const last = data.length-1;
  void step;

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX-rect.left;
    let best = 0;
    let bestD = Infinity;
    data.forEach((_, i) => {
      const dd = Math.abs(x(i)-px);
      if (dd < bestD) { bestD = dd; best = i; }
    });
    setHover(best);
  }

  const h = hover !== null ? data[hover] : null;
  return (
    <div ref={ref} className="relative" data-testid={testId}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-labelledby={`${testId}-t ${testId}-d`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <title id={`${testId}-t`}>{title}</title>
          <desc id={`${testId}-d`}>{desc}</desc>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width-M.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={M.left-8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-muted)" className="num">{format(t)}</text>
            </g>
          ))}
          <polygon points={`${x(0)},${M.top + innerH} ${pts} ${x(last)},${M.top + innerH}`} fill="var(--chart-series-soft)" />
          <polyline points={pts} fill="none" stroke="var(--chart-series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) => (
            <text key={d.label} x={x(i)} y={H-8} textAnchor="middle" fontSize={11} fill="var(--ink-muted)">{d.label}</text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + innerH} stroke="var(--border-strong)" strokeWidth={1} />}
          {data.map((d, i) => (
            <circle key={d.label} cx={x(i)} cy={y(d.value)} r={i === last || i === hover ? 4.5 : 3} fill="var(--chart-series)" stroke="var(--surface-pane)" strokeWidth={2} />
          ))}
          {data[last] && (
            <text x={x(last)} y={y(data[last].value)-12} textAnchor="end" fontSize={11} fontWeight={600} fill="var(--ink-secondary)" className="num">{format(data[last].value)}</text>
          )}
        </svg>
      )}
      {h && hover !== null && (
        <div className="chart-tip" style={{ left: x(hover), top: y(h.value)-12 }}>
          <strong className="num">{format(h.value)}</strong> <span className="text-ink-2">{h.label}</span>
        </div>
      )}
    </div>
  );
}
