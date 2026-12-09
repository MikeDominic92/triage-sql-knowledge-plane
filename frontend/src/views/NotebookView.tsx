import { useCallback, useEffect, useRef, useState } from "react";
import { IconRun } from "../components/Icons";
import { CopyButton, ResultGrid, Section, SqlEditor, VerdictBlock } from "../components/parts";
import { useApp } from "../lib/context";
import { listPresets, type LineagePreset } from "../lib/lineage";
import { getOne, put } from "../lib/persistence";
import { ATTRIBUTION, bugMarkdown, DEFECT_BY_ID, DEFECTS, type Judgement, type Ok, type RcaDefect } from "../lib/rcaDefects";
import { col, sqlite, type QueryOutcome } from "../lib/sqliteClient";
import type { Layer } from "../lib/types";

export function NotebookView() {
  const { selection } = useApp();
  const defect = DEFECT_BY_ID[(selection.defect as RcaDefect["id"]) ?? "fanout"] ?? DEFECTS[0]!;
  return (
    <div className="chapter-body">
      <DefectArticle key={defect.id} defect={defect} />
      <LineageChecks />
    </div>
  );
}

function useCell(initial: string) {
  const [sql, setSql] = useState(initial);
  const [out, setOut] = useState<QueryOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(sql);
  ref.current = sql;
  const run = useCallback(async () => {
    setBusy(true);
    const res = await sqlite.query(ref.current);
    setOut(res);
    setBusy(false);
    return res;
  }, []);
  return { sql, setSql, out, busy, run };
}

function DefectArticle({ defect }: { defect: RcaDefect }) {
  const { announce, openSql } = useApp();
  const before = useCell(defect.beforeSql);
  const after = useCell(defect.afterSql);
  const [draft, setDraft] = useState(defect.draft);
  const [saved, setSaved] = useState<"idle" | "saved">("idle");
  const draftKey = `defect:${defect.id}`;

  // Auto-run both cells when the defect opens.
  useEffect(() => {
    void before.run().then(() => after.run());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defect.id]);

  useEffect(() => {
    void getOne("drafts", draftKey).then((d) => d && setDraft(d.text));
  }, [draftKey]);

  let judgement: Judgement | null = null;
  if (before.out?.ok && after.out?.ok) {
    try {
      judgement = defect.judge(before.out as Ok, after.out as Ok);
    } catch {
      judgement = null;
    }
  }

  return (
    <article className="article" aria-labelledby="defect-title" data-testid="defect-article" data-defect={defect.id}>
      <p className="article-meta"><span className="mono">{defect.key}</span> · planted defect · grocery edition tables · <span className="mono">{defect.layer}</span></p>
      <h3 id="defect-title" className="article-title">{defect.title}</h3>
      <p className="hypothesis">{defect.hypothesis}</p>
      <div className="prose"><p>Ticket: {defect.symptom}</p></div>

      <div className="cells">
        <NotebookCell label={defect.beforeLabel} cell={before} testId="cell-before" />
        <NotebookCell label={defect.afterLabel} cell={after} testId="cell-after" />
      </div>

      <div aria-live="polite">
        {judgement ? (
          <VerdictBlock
            before={judgement.before}
            after={judgement.after}
            attribution={judgement.confirmed ? ATTRIBUTION[defect.layer] : null}
            layer={defect.layer}
            confirmed={judgement.confirmed}
            testId="defect-verdict"
            extra={<button type="button" className="btn-link" onClick={() => openSql(after.sql, `${defect.key} proof`)}>Open proof in the SQL Drawer</button>}
          />
        ) : (
          (before.out && !before.out.ok) || (after.out && !after.out.ok) ? <p className="muted">Fix the query above to recompute the verdict.</p> : <p className="muted">Running both cells in SQLite.</p>
        )}
      </div>

      <Section
        title="Customer reply draft"
        dek="Edit freely. The draft is saved in this browser and survives a reload."
        actions={<CopyButton text={() => draft} label="Copy reply" />}
      >
        <label htmlFor="defect-draft" className="sr-only">Customer reply for {defect.key}</label>
        <textarea
          id="defect-draft"
          className="prose-input"
          rows={8}
          value={draft}
          onInput={(e) => { setDraft(e.currentTarget.value); setSaved("idle"); }}
          onChange={() => undefined}
          data-testid="defect-draft"
        />
        <div className="toolbar">
          <button
            type="button"
            className="btn"
            data-testid="save-draft"
            onClick={async () => {
              await put("drafts", { id: draftKey, text: draft, updated_at: new Date().toISOString() });
              setSaved("saved");
              announce(`Draft for ${defect.key} saved in this browser.`);
            }}
          >
            Save draft
          </button>
          <span className="muted small" aria-live="polite">{saved === "saved" ? "Saved." : ""}</span>
        </div>
      </Section>

      <Section title="Internal bug ticket" dek="Filed for engineering with the proof query attached." actions={<CopyButton text={() => bugMarkdown(defect, judgement)} label="Copy as Markdown" testId="copy-bug" />}>
        <div className="bug" data-testid="bug-ticket">
          <p className="bug-head"><span className="mono">{defect.bug.key}</span> <span className="bug-title">{defect.bug.title}</span></p>
          <dl className="bug-fields">
            <div><dt>Team</dt><dd>{defect.bug.team}</dd></div>
            <div><dt>Priority</dt><dd>{defect.bug.priority}</dd></div>
            <div><dt>Attribution</dt><dd>{ATTRIBUTION[defect.layer]} · <span className="mono">{defect.layer}</span></dd></div>
            <div><dt>Labels</dt><dd className="mono">{defect.bug.labels.join(", ")}</dd></div>
          </dl>
          <p className="bug-body">{defect.bug.body}</p>
        </div>
      </Section>
    </article>
  );
}

function NotebookCell({ label, cell, testId }: { label: string; cell: ReturnType<typeof useCell>; testId: string }) {
  return (
    <div className="cell" data-testid={testId}>
      <div className="cell-head">
        <p className="cell-label">{label}</p>
        <button type="button" className="btn btn-quiet" onClick={() => void cell.run()} disabled={cell.busy} data-testid={`${testId}-run`}>
          <IconRun /> {cell.busy ? "Running" : "Run cell"}
        </button>
      </div>
      <SqlEditor label={label} value={cell.sql} onInput={cell.setSql} onRun={() => void cell.run()} rows={Math.min(14, cell.sql.split("\n").length + 1)} testId={`${testId}-sql`} />
      <ResultGrid outcome={cell.out} testId={`${testId}-result`} caption={label} maxHeight={240} />
    </div>
  );
}

function presetVerdict(p: LineagePreset, r: Ok): Layer {
  if (p.id === "orphan") {
    if (!r.rows.length) return "none";
    const bad = r.rows.filter((_x, i) => col(r, i, "source_status") !== "ok").length;
    return bad * 2 >= r.rows.length ? "upstream_data" : "etl_mapping";
  }
  if (p.id === "dup" || p.id === "lag") return r.rows.length ? "etl_mapping" : "none";
  const faults = new Set(r.rows.map((_x, i) => String(col(r, i, "fault_layer"))));
  return (["upstream_data", "etl_mapping", "ui_output"] as const).find((l) => faults.has(l)) ?? "none";
}

function LineageChecks() {
  const { profile, openSql } = useApp();
  const presets = listPresets(profile);
  const [results, setResults] = useState<Record<string, QueryOutcome>>({});

  useEffect(() => {
    let cancelled = false;
    setResults({});
    void (async () => {
      for (const p of listPresets(profile)) {
        const res = await sqlite.query(p.sql);
        if (cancelled) return;
        setResults((r) => ({ ...r, [p.id]: res }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile]);

  return (
    <Section title="Edition lineage checks" dek="The same feed, ETL, and dashboard tables, queried for this edition. Each verdict is computed from the rows returned." testId="lineage-checks">
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Lineage checks"><table className="ledger-table">
        <caption className="sr-only">Lineage checks</caption>
        <thead><tr><th scope="col">Check</th><th scope="col" className="num">Rows</th><th scope="col">Verdict</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {presets.map((p) => {
            const r = results[p.id];
            const layer = r?.ok ? presetVerdict(p, r as Ok) : null;
            return (
              <tr key={p.id} data-testid={`lineage-${p.id}`}>
                <td><span className="cell-strong">{p.title}</span><br /><span className="muted small">{p.description}</span></td>
                <td className="num">{r?.ok ? r.row_count : r ? "error" : "…"}</td>
                <td>{layer ? (layer === "none" ? "Reconciled" : <><strong>{ATTRIBUTION[layer]}</strong> <span className="mono">{layer}</span></>) : ""}</td>
                <td><button type="button" className="btn btn-quiet" onClick={() => openSql(p.sql, p.title)}>Open in drawer</button></td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </Section>
  );
}
