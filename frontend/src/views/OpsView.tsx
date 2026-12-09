import { useEffect, useMemo, useState } from "react";
import { AutomationChart } from "../components/AutomationChart";
import { Section } from "../components/parts";
import { useAsync } from "../hooks/useAsync";
import { browserEngine } from "../lib/api";
import { useApp } from "../lib/context";
import { automationSeries, FAILURE_CLASSES, FAILURE_HINT, FAILURE_LABEL, failuresFor, type Failure, type FailureClass } from "../lib/failures";
import { fixed, pct, ROUTE_LABEL } from "../lib/format";
import { getAll, put, type FailureRecord } from "../lib/persistence";
import { ATTRIBUTION } from "../lib/rcaDefects";

export function OpsView() {
  const { profile, dataVersion } = useApp();
  const weekly = useAsync(() => browserEngine().weekly(profile), [profile, dataVersion]);
  const series = useMemo(() => automationSeries(profile), [profile]);
  const d = weekly.data;

  return (
    <div className="chapter-body">
      <Section title="Automation that holds up" dek="The headline rate most dashboards show, beside the rate that survives a week of reopens and takeovers.">
        <AutomationChart data={series} />
      </Section>

      <FailureLedger />

      {d && (
        <Section title="Weekly support audit" dek={<>Zero edit rate <span className="mono">{pct(d.zero_edit_rate)}</span> · reopened <span className="mono">{d.reopened_count}</span> of <span className="mono">{d.total_tickets}</span> · guide coverage <span className="mono">{fixed(d.grounded_coverage)}</span> · CSAT <span className="mono">{fixed(d.avg_csat, 1)}</span></>} testId="weekly-audit">
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Weekly audit">
            <table className="ledger-table">
              <thead><tr><th scope="col">Week</th><th scope="col" className="num">Tickets</th><th scope="col" className="num">Sent without edits</th><th scope="col" className="num">Reopened</th><th scope="col" className="num">Coverage</th></tr></thead>
              <tbody>
                {d.weekly_series.map((w) => (
                  <tr key={w.week}><td className="mono">{w.week}</td><td className="num">{w.tickets}</td><td className="num">{pct(w.zero_edit_rate)}</td><td className="num">{w.reopened}</td><td className="num">{fixed(w.grounded_coverage)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Repeat problems"><table className="ledger-table">
            <caption className="table-cap">Repeat problems this month</caption>
            <thead><tr><th scope="col">Problem</th><th scope="col" className="num">Tickets</th><th scope="col">Attribution</th><th scope="col">Outcome</th><th scope="col">Next action</th></tr></thead>
            <tbody>
              {d.top_defects.map((c) => (
                <tr key={c.id}>
                  <td>{c.cluster}</td>
                  <td className="num">{c.count}</td>
                  <td>{c.layer === "none" ? "None" : <>{ATTRIBUTION[c.layer]} <span className="mono">{c.layer}</span></>}</td>
                  <td>{ROUTE_LABEL[c.route]}</td>
                  <td>{c.suggested_action}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Section>
      )}
    </div>
  );
}

function FailureLedger() {
  const { profile, dataVersion, selection, select, announce, bump } = useApp();
  const failures = useMemo(() => failuresFor(profile), [profile]);
  const [records, setRecords] = useState<Record<string, FailureRecord>>({});
  const [filter, setFilter] = useState<"all" | FailureClass>("all");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void getAll("failures").then((all) => setRecords(Object.fromEntries(all.filter((r) => r.profile === profile).map((r) => [r.id, r]))));
  }, [profile, dataVersion]);

  useEffect(() => {
    if (selection.failure) document.querySelector(`[data-testid="failure-${selection.failure}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selection.failure]);

  const clsOf = (f: Failure): FailureClass => records[f.id]?.cls ?? f.seeded;
  const counts = Object.fromEntries(FAILURE_CLASSES.map((c) => [c, failures.filter((f) => clsOf(f) === c).length])) as Record<FailureClass, number>;
  const visible = failures.filter((f) => filter === "all" || clsOf(f) === filter);

  async function save(f: Failure, patch: Partial<FailureRecord>) {
    const next: FailureRecord = { id: f.id, profile, cls: clsOf(f), ...records[f.id], ...patch, updated_at: new Date().toISOString() };
    await put("failures", next);
    setRecords((r) => ({ ...r, [f.id]: next }));
  }

  async function promote(f: Failure, kind: "kb" | "skill") {
    setBusy(`${f.id}:${kind}`);
    const res = await browserEngine().promote({ profile_id: profile, title: f.question, source: f.id, kind });
    await save(f, { promoted: kind });
    setBusy(null);
    bump();
    announce(`${f.id} promoted to a ${kind === "kb" ? "KB guide" : "skill spec"} with receipt ${res.receipt.seq_num}.`);
  }

  return (
    <Section
      title="AI answer failure triage"
      dek="Each wrong answer is classed by root cause, because each class has a different owner. Reclassify with one click; the change is saved in this browser."
      testId="failure-ledger"
    >
      <div className="filters" role="group" aria-label="Filter by failure class">
        <button type="button" className="chip" aria-pressed={filter === "all"} onClick={() => setFilter("all")} data-testid="filter-all">All <span className="mono">{failures.length}</span></button>
        {FAILURE_CLASSES.map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={filter === c} onClick={() => setFilter(c)} data-testid={`filter-${c}`}>
            {FAILURE_LABEL[c]} <span className="mono">{counts[c]}</span>
          </button>
        ))}
      </div>
      <ol className="failures">
        {visible.map((f) => {
          const cls = clsOf(f);
          const rec = records[f.id];
          return (
            <li key={f.id} className="failure" aria-current={selection.failure === f.id ? "true" : undefined} data-testid={`failure-${f.id}`} data-class={cls} onFocus={() => select("failure", f.id)}>
              <div className="failure-main">
                <p className="failure-meta"><span className="mono">{f.id}</span> · {f.week} · class <strong data-testid={`failure-class-${f.id}`}>{FAILURE_LABEL[cls]}</strong>{rec?.cls && rec.cls !== f.seeded ? " · reclassified" : ""}</p>
                <p className="failure-q">{f.question}</p>
                <p className="failure-a">AI answered: {f.answer}</p>
                <p className="failure-e">Evidence: {f.evidence}</p>
                <p className="failure-hint muted small">{FAILURE_HINT[cls]}</p>
              </div>
              <div className="failure-actions">
                <div className="seg" role="group" aria-label={`Class for ${f.id}`}>
                  {FAILURE_CLASSES.map((c) => (
                    <button key={c} type="button" className="seg-item" aria-pressed={cls === c} onClick={() => void save(f, { cls: c })} data-testid={`reclass-${f.id}-${c}`}>
                      {FAILURE_LABEL[c]}
                    </button>
                  ))}
                </div>
                {rec?.promoted ? (
                  <p className="ok small" data-testid={`promoted-${f.id}`}>Promoted to {rec.promoted === "kb" ? "KB guide" : "skill spec"}</p>
                ) : (
                  <div className="toolbar tight">
                    <button type="button" className="btn btn-quiet" disabled={!!busy} onClick={() => void promote(f, "kb")} data-testid={`promote-kb-${f.id}`}>Promote to KB</button>
                    <button type="button" className="btn btn-quiet" disabled={!!busy} onClick={() => void promote(f, "skill")} data-testid={`promote-skill-${f.id}`}>Promote to skill</button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
