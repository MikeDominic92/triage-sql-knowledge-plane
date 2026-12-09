import { ChevronRight, Database, Lock, Play, Rows3, ShieldAlert, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { RUN_HINT, SqlBlocked, SqlEditor, SqlResultTable, useSqlRunner } from "../components/Sql";
import { Badge, Card, CopyButton, ErrorNote, Loading } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { useApp, useDemo } from "../lib/context";
import { LAYER_PLAIN, TAKEAWAY } from "../lib/glance";
import { LAYER_LABEL, layerKey } from "../lib/format";
import type { Layer, SqlPreset } from "../lib/types";

const WRITE_TEST = "DROP TABLE tickets;";
export const LAYERS: Array<{ id: Exclude<Layer, "none">; title: string; table: string }> = [
  { id: "upstream_data", title: "Incoming data", table: "upstream_raw_events" },
  { id: "etl_mapping", title: "Data processing", table: "etl_transformed_rows" },
  { id: "ui_output", title: "Dashboard display", table: "dashboard_metrics" },
];

export function SqlLabView() {
  const { api, profile, dataVersion } = useApp();
  const presets = useAsync(() => api.sqlPresets(profile), [api, profile, dataVersion]);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [sql, setSql] = useState("");
  const { run, running, outcome, setOutcome, err } = useSqlRunner();

  useEffect(() => {
    const first = presets.data?.presets[0];
    if (first) {
      setActivePreset(first.id);
      setSql(first.sql);
      setOutcome(null);
    }
  }, [presets.data, setOutcome]);

  function pick(p: SqlPreset) {
    setActivePreset(p.id);
    setSql(p.sql);
    setOutcome(null);
  }

  // At a glance showcase: run the first reconciliation preset end to end.
  useDemo("sql", !!presets.data?.presets.length, async () => {
    const first = presets.data!.presets[0]!;
    pick(first);
    const out = await run(first.sql);
    if (!out?.ok) return TAKEAWAY.failed;
    const v = layerKey(out.result.layer_verdict);
    return v === "none" ? TAKEAWAY.sqlClean : TAKEAWAY.sqlFault(v, out.result.elapsed_ms);
  });

  const verdict = outcome?.ok ? layerKey(outcome.result.layer_verdict) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
      <section className="pane min-w-0 self-start" aria-labelledby="presets-title">
        <div className="pane-head">
          <div className="min-w-0">
            <h2 id="presets-title" className="pane-title">Ready-made data checks</h2>
            <p className="pane-sub">Each one compares the same records across incoming data, processing, and the dashboard.</p>
          </div>
        </div>
        {presets.loading && !presets.data && <div className="px-4"><Loading label="Loading presets" /></div>}
        {presets.error && <div className="p-4"><ErrorNote message={presets.error} /></div>}
        <ul className="rows queue-list" data-testid="sql-presets">
          {presets.data?.presets.map((p) => (
            <li key={p.id}>
              <button type="button" className="row-button" aria-current={activePreset === p.id} onClick={() => pick(p)} data-testid={`preset-${p.id}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{p.title}</span>
                  <ChevronRight width={14} height={14} className="text-ink-3" aria-hidden />
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-ink-2">{p.description}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-line px-4 py-3">
          <p className="label">Safety limits</p>
          <ul className="m-0 mt-2 grid list-none gap-1.5 p-0 text-sm text-ink-2">
            <li className="flex items-center gap-2"><Lock width={14} height={14} className="text-accent-ink" aria-hidden />SELECT and WITH only, single statement</li>
            <li className="flex items-center gap-2"><Rows3 width={14} height={14} className="text-accent-ink" aria-hidden /><span><span className="num">500</span> row cap</span></li>
            <li className="flex items-center gap-2"><Timer width={14} height={14} className="text-accent-ink" aria-hidden /><span><span className="num">2000</span> ms statement timeout</span></li>
            <li className="flex items-center gap-2"><Database width={14} height={14} className="text-accent-ink" aria-hidden />Read only connection</li>
          </ul>
        </div>
      </section>

      <div className="grid min-w-0 content-start gap-4">
        <Card
          title="Data check editor"
          sub={<>Look only, never change: writes, <span className="hash text-xs">DDL</span>, <span className="hash text-xs">PRAGMA</span>, <span className="hash text-xs">ATTACH</span>, and stacked statements are rejected by the SQL guard.</>}
          actions={
            <>
              <Badge tone="info" icon={<Lock aria-hidden />}>SELECT, WITH</Badge>
              <CopyButton text={() => sql} label="Copy SQL" testId="copy-sql" className="btn btn-ghost" disabled={!sql.trim()} />
            </>
          }
        >
          <label htmlFor="sql-editor" className="sr-only">SQL statement</label>
          <SqlEditor id="sql-editor" value={sql} onChange={setSql} onRun={() => void run(sql)} testId="sql-editor" />
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <button type="button" className="btn btn-primary" onClick={() => run(sql)} disabled={running || !sql.trim()} data-testid="run-sql">
              <Play aria-hidden />
              {running ? "Running" : "Run Data Check"}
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
              Try a Delete (Blocked)
            </button>
            <span className="hidden text-xs text-ink-2 lg:ml-auto lg:inline">
              <kbd className="kbd">{RUN_HINT}</kbd> runs the statement
            </span>
          </div>
          {err && <div className="mt-3"><ErrorNote message={err} /></div>}
        </Card>

        {!outcome && !running && (
          <div className="inset flex items-center gap-3 px-4 py-3 text-sm text-ink-2" data-testid="sql-empty">
            <Play width={15} height={15} className="text-ink-3" aria-hidden />
            Pick a ready-made check or edit the query, then run it. Results and where the problem started appear here.
          </div>
        )}

        {outcome && !outcome.ok && (
          <section className="pane border-block p-4">
            <SqlBlocked blocked={outcome.blocked} testId="sql-blocked" />
          </section>
        )}

        {outcome?.ok && (
          <>
            <Card
              title="Results"
              sub={outcome.result.proof_summary}
              actions={
                <span className="flex flex-wrap gap-1.5">
                  <Badge tone="neutral"><span className="num" data-testid="sql-row-count">{outcome.result.row_count}</span> rows</Badge>
                  <Badge tone="neutral"><span className="num">{outcome.result.elapsed_ms}</span> ms</Badge>
                  {outcome.result.truncated && <Badge tone="warn">Truncated at 500</Badge>}
                </span>
              }
              testId="sql-result"
            >
              <SqlResultTable result={outcome.result} />
            </Card>
            {verdict && <Attribution verdict={verdict} proof={outcome.result.proof_summary} />}
          </>
        )}
      </div>
    </div>
  );
}

export function LayerStrip({ verdict }: { verdict: Layer }) {
  const idx = LAYERS.findIndex((x) => x.id === verdict);
  return (
    <ol className="m-0 grid list-none overflow-clip rounded-md border border-line p-0 md:grid-cols-3">
      {LAYERS.map((l, i) => {
        const hit = verdict === l.id;
        const downstream = idx >= 0 && i > idx;
        return (
          <li
            key={l.id}
            className={`relative min-w-0 px-3 py-2.5 ${i > 0 ? "border-t border-line md:border-l md:border-t-0" : ""} ${hit ? "bg-block-bg" : ""}`}
            aria-current={hit ? "true" : undefined}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                <span className="num text-ink-3">{i + 1}</span> {l.title}
              </span>
              {hit ? <Badge tone="block">Problem starts here</Badge> : downstream ? <Badge tone="neutral">Affected</Badge> : <Badge tone="pass">Clean</Badge>}
            </div>
            <p className="hash mt-0.5 text-xs text-ink-2">{LAYER_LABEL[l.id]}, {l.table}</p>
          </li>
        );
      })}
    </ol>
  );
}

function Attribution({ verdict, proof }: { verdict: Layer; proof: string }) {
  return (
    <Card title="Where the problem started" sub="The data passes through three stages; the first stage with mismatched rows is where the fix belongs." testId="fault-attribution">
      <LayerStrip verdict={verdict} />
      <p className="prose-read mt-3 text-sm" data-testid="verdict-text">
        {verdict === "none" ? <strong>All three stages match.</strong> : <>The problem started in <strong>{LAYER_PLAIN[verdict]}</strong> <span className="hash text-xs text-ink-2">({LAYER_LABEL[verdict]})</span>.</>} {proof}
      </p>
    </Card>
  );
}
