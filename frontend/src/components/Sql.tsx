import { OctagonX } from "lucide-react";
import { useCallback, useState } from "react";
import type { SqlOutcome } from "../lib/api";
import { useApp } from "../lib/context";
import { isRunChord, IS_MAC } from "../lib/keys";
import type { Layer, SqlPreset, SqlResult } from "../lib/types";
import { Badge } from "./ui";

/** Runs SQL through the same api.sqlQuery path (AST read only guard) everywhere. */
export function useSqlRunner() {
  const { api, profile, announce } = useApp();
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<SqlOutcome | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = useCallback(async (text: string): Promise<SqlOutcome | null> => {
    if (!text.trim()) return null;
    setRunning(true);
    setErr(null);
    try {
      const out = await api.sqlQuery(profile, text);
      setOutcome(out);
      announce(out.ok ? `Query returned ${out.result.row_count} ${out.result.row_count === 1 ? "row" : "rows"}.` : `Query blocked with HTTP ${out.blocked.status}.`);
      return out;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setRunning(false);
    }
  }, [api, profile, announce]);

  return { run, running, outcome, setOutcome, err };
}

export const RUN_HINT = IS_MAC ? "Cmd Enter" : "Ctrl Enter";

export function SqlEditor({ id, value, onChange, onRun, rows = 12, testId, className = "" }: {
  id: string; value: string; onChange: (v: string) => void; onRun: () => void; rows?: number; testId?: string; className?: string;
}) {
  return (
    <textarea
      id={id}
      className={`code-editor ${className}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (isRunChord(e)) {
          e.preventDefault();
          onRun();
        }
      }}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      rows={rows}
      aria-keyshortcuts="Meta+Enter Control+Enter"
      data-testid={testId}
    />
  );
}

export function SqlResultTable({ result, maxHeight = "max-h-[420px]" }: { result: SqlResult; maxHeight?: string }) {
  if (result.rows.length === 0) return <p className="text-sm text-ink-2">No rows. The check found nothing to flag.</p>;
  return (
    <div className={`table-scroll ${maxHeight}`} tabIndex={0} role="region" aria-label="Query results">
      <table className="data-table">
        <thead>
          <tr>{result.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className={typeof cell === "number" ? "num" : /_ts$|code$|hash$|_id$|^upc/.test(result.columns[j] ?? "") ? "mono" : ""}>
                  {cell === null ? <span className="text-ink-3">null</span> : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SqlBlocked({ blocked, testId }: { blocked: Extract<SqlOutcome, { ok: false }>["blocked"]; testId?: string }) {
  return (
    <div className="flex items-start gap-3" role="alert" data-testid={testId}>
      <span className="trace-icon badge-block"><OctagonX aria-hidden /></span>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{blocked.status === 400 ? "Write blocked by the AST sandbox" : "Query not executed"}</p>
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          <Badge tone="block"><span className="num">HTTP {blocked.status}</span></Badge>
          {blocked.blocked_keyword && <Badge tone="block">keyword {blocked.blocked_keyword}</Badge>}
          <Badge tone="neutral">0 rows touched</Badge>
        </p>
        <p className="prose-read mt-2 text-sm">{blocked.reason}</p>
      </div>
    </div>
  );
}

/** Best diagnostic preset for a ticket: the preset that proves its layer, else the three layer reconciliation. */
export function presetForLayer(presets: SqlPreset[], layer: Layer | null | undefined): SqlPreset | undefined {
  const isCte = (p: SqlPreset) => /cte|reconcil/i.test(`${p.id} ${p.title}`);
  if (layer && layer !== "none") {
    const exact = presets.filter((p) => p.expected_layer === layer);
    const pick = exact.find(isCte) ?? exact[0];
    if (pick) return pick;
  }
  return presets.find(isCte) ?? presets[0];
}
