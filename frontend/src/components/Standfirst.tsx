import { useState } from "react";
import { useApp } from "../lib/context";
import { EDITIONS, lineageVerdictLines } from "../lib/editions";
import { focusLineageSql } from "../lib/lineage";
import { ATTRIBUTION } from "../lib/rcaDefects";
import { sqlite, type QueryOutcome } from "../lib/sqliteClient";
import { IconRun } from "./Icons";
import { VerdictBlock } from "./parts";

export function Standfirst() {
  const { profile, engine, openSql, announce } = useApp();
  const ed = EDITIONS[profile];
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<QueryOutcome | null>(null);
  const sql = focusLineageSql(profile);

  async function run() {
    setBusy(true);
    const res = await sqlite.query(sql);
    setOut(res);
    setBusy(false);
    // Timing is shown inline beside the verdict, so no floating toast over the ledger.
    if (res.ok) announce(`Lineage check finished: ${res.row_count} ${res.row_count === 1 ? "row" : "rows"} in ${res.elapsed_ms} ms.`, { quiet: true });
  }

  let verdict = null;
  if (out?.ok && out.rows[0]) {
    const row = Object.fromEntries(out.columns.map((c, i) => [c, out.rows[0]![i] ?? null])) as Record<string, number | string | null>;
    const v = lineageVerdictLines(profile, row);
    verdict = (
      <VerdictBlock
        before={v.before}
        after={v.after}
        attribution={v.layer === "none" ? null : ATTRIBUTION[v.layer]}
        layer={v.layer}
        testId="standfirst-verdict"
        extra={
          <>
            <span className="verdict-timing mono" data-testid="standfirst-timing">
              {out.row_count} {out.row_count === 1 ? "row" : "rows"} in {out.elapsed_ms} ms
            </span>
            <button type="button" className="btn-link" onClick={() => openSql(sql, ed.cta)}>
              Open the query in the SQL Drawer
            </button>
          </>
        }
      />
    );
  }

  return (
    <section className="standfirst" aria-label="Edition standfirst" data-testid="standfirst">
      <p className="standfirst-text" data-testid="standfirst-text">{ed.standfirst}</p>
      <div className="standfirst-action">
        <button type="button" className="btn btn-cta" onClick={run} disabled={busy} data-testid="cta-run">
          <IconRun />
          {busy ? "Running in SQLite" : ed.cta}
        </button>
        <span className="standfirst-meta">
          One read-only query against three tables, in {engine ? `SQLite ${engine.version}` : "SQLite"} inside this tab.
        </span>
      </div>
      <div aria-live="polite" className="standfirst-result">
        {out && !out.ok && <div className="alert" role="alert">{out.reason}</div>}
        {verdict}
      </div>
    </section>
  );
}
