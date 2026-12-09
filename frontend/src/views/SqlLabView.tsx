import { ArrowRight, Database, Lock, OctagonX, Play, ShieldAlert, Timer, Rows3 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge, Card, ErrorNote, Loading } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import type { SqlOutcome } from "../lib/api";
import { useApp } from "../lib/context";
import { LAYER_LABEL, layerKey } from "../lib/format";
import type { Layer, SqlPreset } from "../lib/types";

const WRITE_TEST = "DROP TABLE tickets;";
const LAYERS: Array<{ id: Exclude<Layer, "none">; title: string; table: string }> = [
  { id: "upstream_data", title: "Upstream Data", table: "upstream_raw_events" },
  { id: "etl_mapping", title: "ETL Mapping", table: "etl_transformed_rows" },
  { id: "ui_output", title: "UI Output", table: "dashboard_metrics" },
];

export function SqlLabView() {
  const { api, profile, dataVersion, announce } = useApp();
  const presets = useAsync(() => api.sqlPresets(profile), [api, profile, dataVersion]);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [sql, setSql] = useState("");
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<SqlOutcome | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const first = presets.data?.presets[0];
    if (first) {
      setActivePreset(first.id);
      setSql(first.sql);
      setOutcome(null);
    }
  }, [presets.data]);

  async function run(text: string) {
    setRunning(true);
    setErr(null);
    try {
      const out = await api.sqlQuery(profile, text);
      setOutcome(out);
      announce(out.ok ? `Query returned ${out.result.row_count} rows.` : `Query blocked with HTTP ${out.blocked.status}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }

  function pick(p: SqlPreset) {
    setActivePreset(p.id);
    setSql(p.sql);
    setOutcome(null);
  }

  const verdict = outcome?.ok ? layerKey(outcome.result.layer_verdict) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
      <div className="grid min-w-0 content-start gap-4">
        <Card title="Diagnostic presets" sub="Parameterized read only checks across the three lineage tables.">
          {presets.loading && !presets.data && <Loading label="Loading presets" />}
          {presets.error && <ErrorNote message={presets.error} />}
          <ul className="m-0 grid list-none gap-2 p-0" data-testid="sql-presets">
            {presets.data?.presets.map((p) => (
              <li key={p.id}>
                <button type="button" className="row-button border border-line" aria-current={activePreset === p.id} onClick={() => pick(p)} data-testid={`preset-${p.id}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{p.title}</span>
                    <ArrowRight width={15} height={15} className="text-ink-3" aria-hidden />
                  </span>
                  <span className="mt-1 block text-xs leading-snug text-ink-2">{p.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Sandbox contract" sub="Enforced before any statement touches a connection.">
          <ul className="m-0 grid list-none gap-2 p-0 text-sm">
            <li className="flex items-center gap-2"><Lock width={16} height={16} className="text-accent-ink" aria-hidden />SELECT and WITH only, single statement</li>
            <li className="flex items-center gap-2"><Rows3 width={16} height={16} className="text-accent-ink" aria-hidden /><span><span className="num">500</span> row cap</span></li>
            <li className="flex items-center gap-2"><Timer width={16} height={16} className="text-accent-ink" aria-hidden /><span><span className="num">2000</span> ms statement timeout</span></li>
            <li className="flex items-center gap-2"><Database width={16} height={16} className="text-accent-ink" aria-hidden />Read only connection (mode=ro, READ ONLY tx)</li>
          </ul>
        </Card>
      </div>

      <div className="grid min-w-0 content-start gap-4">
        <Card
          title="Read only SQL editor"
          sub="Edit freely. Writes, DDL, PRAGMA, ATTACH, and stacked statements are rejected by the AST guard."
          actions={<Badge tone="info" icon={<Lock aria-hidden />}>SELECT / WITH sandbox</Badge>}
        >
          <label htmlFor="sql-editor" className="sr-only">SQL statement</label>
          <textarea
            id="sql-editor"
            className="code-editor"
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={12}
            data-testid="sql-editor"
          />
          <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
            <button type="button" className="btn btn-primary" onClick={() => run(sql)} disabled={running || !sql.trim()} data-testid="run-sql">
              <Play aria-hidden />
              {running ? "Running" : "Run Read-Only SQL"}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setSql(WRITE_TEST);
                setActivePreset(null);
                void run(WRITE_TEST);
              }}
              disabled={running}
              data-testid="test-write-block"
            >
              <ShieldAlert aria-hidden />
              Test Write-Block (DROP TABLE)
            </button>
          </div>
          {err && <div className="mt-3"><ErrorNote message={err} /></div>}
        </Card>

        {!outcome && !running && (
          <div className="inset flex items-center gap-3 p-4 text-sm text-ink-2" data-testid="sql-empty">
            <Play width={16} height={16} className="text-ink-3" aria-hidden />
            Pick a preset or edit the statement, then run it. Results and the fault attribution appear here.
          </div>
        )}

        {outcome && !outcome.ok && (
          <section className="card border-block" role="alert" data-testid="sql-blocked">
            <div className="card-body flex items-start gap-3">
              <span className="trace-icon badge-block"><OctagonX aria-hidden /></span>
              <div className="min-w-0">
                <h2 className="card-title">
                  {outcome.blocked.status === 400 ? "Write blocked by the AST sandbox" : "Query not executed"}
                </h2>
                <p className="mt-1 flex flex-wrap gap-2">
                  <Badge tone="block"><span className="num">HTTP {outcome.blocked.status}</span></Badge>
                  {outcome.blocked.blocked_keyword && <Badge tone="block">keyword {outcome.blocked.blocked_keyword}</Badge>}
                  <Badge tone="neutral">0 rows touched</Badge>
                </p>
                <p className="prose-read mt-2 text-sm">{outcome.blocked.reason}</p>
              </div>
            </div>
          </section>
        )}

        {outcome?.ok && (
          <>
            <Card
              title="Result grid"
              sub={outcome.result.proof_summary}
              actions={
                <span className="flex flex-wrap gap-2">
                  <Badge tone="neutral"><span className="num" data-testid="sql-row-count">{outcome.result.row_count}</span> rows</Badge>
                  <Badge tone="neutral"><span className="num">{outcome.result.elapsed_ms}</span> ms</Badge>
                  {outcome.result.truncated && <Badge tone="warn">Truncated at 500</Badge>}
                </span>
              }
              testId="sql-result"
            >
              {outcome.result.rows.length === 0 ? (
                <p className="text-sm text-ink-2">No rows. The check found nothing to flag.</p>
              ) : (
                <div className="table-scroll max-h-[420px]" tabIndex={0} role="region" aria-label="Query results">
                  <table className="data-table">
                    <thead>
                      <tr>{outcome.result.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {outcome.result.rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((cell, j) => (
                            <td key={j} className={typeof cell === "number" ? "num" : /_ts$|code$|hash$/.test(outcome.result.columns[j] ?? "") ? "mono" : ""}>
                              {cell === null ? <span className="text-ink-3">null</span> : String(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            {verdict && <Attribution verdict={verdict} proof={outcome.result.proof_summary} />}
          </>
        )}
      </div>
    </div>
  );
}

function Attribution({ verdict, proof }: { verdict: Layer; proof: string }) {
  return (
    <Card title="Three layer fault attribution" sub="Deterministic verdict from failing row counts, earliest failing layer wins." testId="fault-attribution">
      <ol className="m-0 grid list-none gap-2 p-0 md:grid-cols-3">
        {LAYERS.map((l, i) => {
          const hit = verdict === l.id;
          const idx = LAYERS.findIndex((x) => x.id === verdict);
          const downstream = idx >= 0 && i > idx;
          return (
            <li key={l.id} className={`inset relative p-3 ${hit ? "border-2 border-accent-ink" : ""}`} aria-current={hit ? "true" : undefined}>
              <div className="flex items-center justify-between gap-2">
                <span className="num text-xs font-semibold text-ink-3">Layer {i + 1}</span>
                {hit ? <Badge tone="block">Fault owner</Badge> : downstream ? <Badge tone="neutral">Inherits</Badge> : <Badge tone="pass">Cleared</Badge>}
              </div>
              <p className="mt-1 font-semibold">{l.title}</p>
              <p className="hash mt-0.5 text-xs text-ink-2">{l.table}</p>
            </li>
          );
        })}
      </ol>
      <p className="prose-read mt-3 text-sm" data-testid="verdict-text">
        Verdict: <strong>{verdict === "none" ? "All layers reconcile" : LAYER_LABEL[verdict]}</strong>. {proof}
      </p>
    </Card>
  );
}
