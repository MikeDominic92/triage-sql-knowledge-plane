import { useId, useState, type ReactNode } from "react";
import { copyText } from "../lib/clipboard";
import { isRunChord } from "../lib/keys";
import type { Attribution } from "../lib/rcaDefects";
import type { QueryOutcome } from "../lib/sqliteClient";
import type { PipelineStep } from "../lib/types";
import { IconCheck, IconCopy, IconDash, IconStop, IconWarn } from "./Icons";

export function CopyButton({ text, label, testId }: { text: () => string; label: string; testId?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet"
      data-testid={testId}
      onClick={async () => {
        setDone(await copyText(text()));
        window.setTimeout(() => setDone(false), 1600);
      }}
    >
      <IconCopy />
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}

/** Monospace SQL editor: live onInput, no spellcheck, Cmd/Ctrl+Enter runs. */
export function SqlEditor({ value, onInput, onRun, label, rows = 8, testId, id }: {
  value: string;
  onInput: (v: string) => void;
  onRun?: () => void;
  label: string;
  rows?: number;
  testId?: string;
  id?: string;
}) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className="field">
      <label htmlFor={fieldId} className="sr-only">{label}</label>
      <textarea
        id={fieldId}
        className="sql-editor"
        value={value}
        rows={rows}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        onInput={(e) => onInput(e.currentTarget.value)}
        onChange={() => undefined}
        onKeyDown={(e) => {
          if (isRunChord(e) && onRun) {
            e.preventDefault();
            onRun();
          }
        }}
        data-testid={testId}
      />
    </div>
  );
}

export function ResultGrid({ outcome, testId, caption, maxHeight }: { outcome: QueryOutcome | null; testId?: string; caption?: string; maxHeight?: number }) {
  if (!outcome) return null;
  if (!outcome.ok) {
    return (
      <div className="alert" role="alert" data-testid={testId ? `${testId}-alert` : undefined} data-kind={outcome.kind}>
        <strong>{outcome.kind === "blocked" ? "Blocked by the read-only guard." : outcome.kind === "timeout" ? "Query stopped." : "Query failed."}</strong>{" "}
        {outcome.reason}
      </div>
    );
  }
  const numeric = outcome.columns.map((_c, j) => {
    const first = outcome.rows.find((r) => r[j] !== null)?.[j];
    return typeof first === "number";
  });
  return (
    <div className="grid-wrap" data-testid={testId}>
      <p className="grid-meta">
        <span className="mono" data-testid={testId ? `${testId}-count` : undefined}>{outcome.row_count}</span> row{outcome.row_count === 1 ? "" : "s"} · <span className="mono">{outcome.elapsed_ms}</span> ms
        {outcome.truncated && <> · capped at <span className="mono">500</span></>}
      </p>
      <div className="table-scroll" style={maxHeight ? { maxHeight } : undefined} tabIndex={0} role="region" aria-label={caption ?? "Query result"}>
        <table className="ledger-table result-table">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>{outcome.columns.map((c, j) => <th key={`${c}-${j}`} scope="col" className={numeric[j] ? "num" : undefined}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {outcome.rows.length === 0 && (
              <tr><td colSpan={Math.max(1, outcome.columns.length)} className="muted">No rows.</td></tr>
            )}
            {outcome.rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className={typeof v === "number" ? "num" : undefined}>{v === null ? <span className="null">NULL</span> : String(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const STEP_ICON = { pass: <IconCheck />, stop: <IconStop />, warn: <IconWarn />, skip: <IconDash /> };
const STEP_WORD = { pass: "Pass", stop: "Stopped", warn: "Warning", skip: "Skipped" };

/** Stripe Press style trace rows: square, hairline bordered, divided right cell. */
export function TraceRows({ steps, testPrefix = "step" }: { steps: PipelineStep[]; testPrefix?: string }) {
  return (
    <ol className="trace" aria-label="Pipeline trace">
      {steps.map((s) => (
        <li key={s.step} className="trace-row" data-status={s.status} data-testid={`${testPrefix}-${s.key}`}>
          <div className="trace-main">
            <span className="trace-n mono">{s.step}</span>
            <div>
              <p className="trace-title">{s.title}</p>
              <p className="trace-detail">{s.detail}</p>
            </div>
          </div>
          <div className="trace-status">
            {STEP_ICON[s.status]}
            <span>{STEP_WORD[s.status]}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Before → After verdict, used by the standfirst and the notebook. */
export function VerdictBlock({ before, after, attribution, layer, confirmed = true, testId, extra }: {
  before: string;
  after: string;
  attribution: Attribution | null;
  layer: string;
  confirmed?: boolean;
  testId?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="verdict" data-testid={testId}>
      <div className="verdict-pair">
        <div className="verdict-cell">
          <p className="verdict-label">Before</p>
          <p className="verdict-text">{before}</p>
        </div>
        <div className="verdict-arrow" aria-hidden>→</div>
        <div className="verdict-cell">
          <p className="verdict-label">After</p>
          <p className="verdict-text">{after}</p>
        </div>
      </div>
      <p className="verdict-call">
        <span className="sr-only">Attribution: </span>
        {attribution ? (
          <>
            <span className="verdict-attr" data-testid={testId ? `${testId}-attr` : undefined}>{attribution}</span>
            <span className="verdict-sep" aria-hidden>·</span>
            <span className="mono">{layer}</span>
            {!confirmed && <span className="muted"> · not confirmed by these rows</span>}
          </>
        ) : (
          <span className="muted">No fault layer: every stage reconciles.</span>
        )}
        {extra}
      </p>
    </div>
  );
}

export function Section({ title, dek, children, testId, id, actions }: { title: string; dek?: ReactNode; children: ReactNode; testId?: string; id?: string; actions?: ReactNode }) {
  const hid = useId();
  return (
    <section className="section" aria-labelledby={hid} data-testid={testId} id={id}>
      <div className="section-head">
        <div>
          <h3 id={hid} className="section-title">{title}</h3>
          {dek && <p className="section-dek">{dek}</p>}
        </div>
        {actions && <div className="section-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
