import { AlertTriangle, Ban, Check, CheckCircle2, CircleDashed, Copy, HelpCircle, Info, Loader2, OctagonX } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { copyText } from "../lib/clipboard";
import { fixed, LAYER_LABEL, ROUTE_LABEL, ROUTE_TONE } from "../lib/format";
import { COVERAGE_FLOOR } from "../lib/mockFallback";
import type { Layer, PipelineStep, Route, StepStatus } from "../lib/types";

export type Tone = "pass" | "warn" | "block" | "info" | "neutral";

export function Badge({ tone = "neutral", icon, children, className = "", testId }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <span className={`badge badge-${tone} ${className}`} data-testid={testId}>
      {icon}
      {children}
    </span>
  );
}

const ROUTE_ICON: Record<Route, ReactNode> = {
  grounded_answer: <CheckCircle2 aria-hidden />,
  escalate: <AlertTriangle aria-hidden />,
  clarify: <HelpCircle aria-hidden />,
  never_answer: <Ban aria-hidden />,
};

export function RouteBadge({ route, testId }: { route: Route; testId?: string }) {
  return (
    <Badge tone={ROUTE_TONE[route]} icon={ROUTE_ICON[route]} testId={testId}>
      {ROUTE_LABEL[route]}
    </Badge>
  );
}

export function LayerBadge({ layer }: { layer: Layer }) {
  return <Badge tone={LAYER_TONE[layer]}>{LAYER_LABEL[layer]}</Badge>;
}

export const LAYER_TONE: Record<Layer, Tone> = { none: "neutral", upstream_data: "warn", etl_mapping: "info", ui_output: "block" };

export function StepIcon({ status }: { status: StepStatus }) {
  const map: Record<StepStatus, { cls: string; icon: ReactNode; label: string }> = {
    pass: { cls: "badge-pass", icon: <CheckCircle2 aria-hidden />, label: "Passed" },
    warn: { cls: "badge-warn", icon: <AlertTriangle aria-hidden />, label: "Passed with warning" },
    stop: { cls: "badge-block", icon: <OctagonX aria-hidden />, label: "Stopped here" },
    skip: { cls: "badge-neutral", icon: <CircleDashed aria-hidden />, label: "Skipped" },
  };
  const m = map[status];
  return (
    <span className={`trace-icon ${m.cls}`} title={m.label}>
      {m.icon}
      <span className="sr-only">{m.label}</span>
    </span>
  );
}

/** Plain English names for the five checks; the engine's technical title stays visible underneath. */
export const STEP_PLAIN: Record<string, string> = {
  guard: "Privacy & safety check",
  escalation: "Urgent escalation check",
  clarify: "Ask when unclear",
  retrieval: "Verified guide search",
  citation: "Fact check",
};

/** The five step deterministic trace, shared by the desk and the test ticket drawer. */
export function TraceList({ steps, coverage, testPrefix = "step" }: { steps: PipelineStep[]; coverage: number; testPrefix?: string }) {
  return (
    <ol className="trace m-0 list-none p-0">
      {steps.map((s) => (
        <li key={s.step} className="trace-step" data-testid={`${testPrefix}-${s.step}`} data-status={s.status}>
          <StepIcon status={s.status} />
          <div className="min-w-0">
            <p className="text-sm font-medium leading-snug">
              <span className="num text-ink-3">{s.step}.</span> {STEP_PLAIN[s.key] ?? s.title}
            </p>
            {STEP_PLAIN[s.key] && <p className="hash mt-0.5 text-xs text-ink-2">{s.title}</p>}
            <p className="mt-0.5 text-sm text-ink-2 [text-wrap:pretty]">{s.detail}</p>
            {s.key === "retrieval" && s.status !== "skip" && <CoverageBar value={coverage} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function CoverageBar({ value }: { value: number }) {
  const pctVal = Math.max(0, Math.min(1, value));
  return (
    <div className="mt-2 max-w-xs" data-testid="coverage-bar">
      <div className="flex items-center justify-between text-xs text-ink-2">
        <span>Guide match <span className="num font-semibold text-ink">{fixed(value)}</span></span>
        <span>floor <span className="num">{fixed(COVERAGE_FLOOR)}</span></span>
      </div>
      <div className="meter mt-1" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label="Guide match coverage">
        <span style={{ width: `${pctVal * 100}%` }} />
        <i className="meter-floor" style={{ left: `${COVERAGE_FLOOR * 100}%` }} aria-hidden />
      </div>
    </div>
  );
}

export function Card({ title, sub, actions, children, className = "", bodyClass = "", id, testId, headingLevel = 2 }: {
  title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; id?: string; testId?: string; headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={`pane ${className}`} id={id} data-testid={testId}>
      {(title || actions) && (
        <div className="pane-head">
          <div className="min-w-0">
            {title && <H className="pane-title">{title}</H>}
            {sub && <p className="pane-sub">{sub}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={`pane-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

/** A button that copies text and confirms with a short lived Copied state. */
export function CopyButton({ text, label, testId, className = "btn btn-secondary", icon, disabled }: {
  text: string | (() => string); label: string; testId?: string; className?: string; icon?: ReactNode; disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      data-copied={state === "copied" || undefined}
      data-testid={testId}
      onClick={async () => {
        const ok = await copyText(typeof text === "function" ? text() : text);
        setState(ok ? "copied" : "failed");
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setState("idle"), 1600);
      }}
    >
      {state === "copied" ? <Check aria-hidden /> : icon ?? <Copy aria-hidden />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}</span>
    </button>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-5 text-sm text-ink-2" role="status">
      <Loader2 className="animate-spin" width={15} height={15} aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="inset flex items-start gap-2 p-3 text-sm" role="alert">
      <Info width={15} height={15} className="mt-0.5 text-block" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

/** One cell of a hairline divided KPI strip. */
export function Kpi({ label, value, foot, testId }: { label: string; value: ReactNode; foot?: ReactNode; testId?: string }) {
  return (
    <div className="min-w-0 px-4 py-3.5" data-testid={testId}>
      <div className="label">{label}</div>
      <div className="num mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      {foot && <div className="mt-0.5 text-sm text-ink-2">{foot}</div>}
    </div>
  );
}
