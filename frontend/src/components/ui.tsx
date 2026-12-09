import { AlertTriangle, Ban, CheckCircle2, CircleDashed, HelpCircle, Info, Loader2, OctagonX } from "lucide-react";
import type { ReactNode } from "react";
import { LAYER_LABEL, ROUTE_LABEL, ROUTE_TONE } from "../lib/format";
import type { Layer, Route, StepStatus } from "../lib/types";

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

export function RouteBadge({ route }: { route: Route }) {
  return (
    <Badge tone={ROUTE_TONE[route]} icon={ROUTE_ICON[route]}>
      {ROUTE_LABEL[route]}
    </Badge>
  );
}

export function LayerBadge({ layer }: { layer: Layer }) {
  const tone: Tone = layer === "none" ? "neutral" : layer === "upstream_data" ? "warn" : layer === "etl_mapping" ? "info" : "block";
  return <Badge tone={tone}>{LAYER_LABEL[layer]}</Badge>;
}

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

export function Card({ title, sub, actions, children, className = "", bodyClass = "", id, testId, headingLevel = 2 }: {
  title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; id?: string; testId?: string; headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={`card ${className}`} id={id} data-testid={testId}>
      {(title || actions) && (
        <div className="card-head">
          <div className="min-w-0">
            {title && <H className="card-title">{title}</H>}
            {sub && <p className="card-sub">{sub}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={`card-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-ink-2" role="status">
      <Loader2 className="animate-spin" width={16} height={16} aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="inset flex items-start gap-2 p-3 text-sm" role="alert">
      <Info width={16} height={16} className="mt-0.5 text-block" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function Kpi({ label, value, foot, testId }: { label: string; value: ReactNode; foot?: ReactNode; testId?: string }) {
  return (
    <div className="card p-4" data-testid={testId}>
      <div className="label">{label}</div>
      <div className="num mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      {foot && <div className="mt-1 text-sm text-ink-2">{foot}</div>}
    </div>
  );
}
