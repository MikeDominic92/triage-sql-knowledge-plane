import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, type SqlRequest } from "../lib/context";
import { getAll, put, remove, type SavedQuery } from "../lib/persistence";
import { sqlite, type QueryOutcome } from "../lib/sqliteClient";
import type { ProfileId } from "../lib/types";
import { Dialog } from "./Dialog";
import { IconRun } from "./Icons";
import { ResultGrid, SqlEditor } from "./parts";

export function starterSql(profile: ProfileId): string {
  return `WITH ranked AS (
  SELECT store_code, sku_code, SUM(normalized_qty) AS units,
         ROW_NUMBER() OVER (
           PARTITION BY store_code
           ORDER BY SUM(normalized_qty) DESC, sku_code
         ) AS rn
  FROM etl_transformed_rows
  WHERE profile_id = '${profile}'
  GROUP BY store_code, sku_code
)
SELECT store_code, sku_code, units
FROM ranked
WHERE rn = 1
ORDER BY store_code`;
}

export function SqlDrawer({ open, onClose, request }: { open: boolean; onClose: () => void; request: SqlRequest | null }) {
  const { profile, engine, announce, dataVersion } = useApp();
  const [sql, setSql] = useState(() => starterSql(profile));
  const [label, setLabel] = useState<string | undefined>();
  const [out, setOut] = useState<QueryOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [book, setBook] = useState<SavedQuery[]>([]);
  const [name, setName] = useState("");
  const lastNonce = useRef(0);
  const sqlRef = useRef(sql);
  sqlRef.current = sql;

  const run = useCallback(async (text?: string) => {
    setBusy(true);
    const res = await sqlite.query(text ?? sqlRef.current);
    setOut(res);
    setBusy(false);
    // The drawer shows the count, timing, and any alert inline, so these stay screen-reader only.
    if (res.ok) announce(`Query returned ${res.row_count} rows in ${res.elapsed_ms} ms.`, { quiet: true });
    else if (res.kind === "blocked") announce("Query blocked by the read-only guard.", { quiet: true });
    else if (res.kind === "timeout") announce("Query stopped after 2000 ms; a clean engine was started.", { quiet: true });
  }, [announce]);

  const loadBook = useCallback(() => void getAll("queries").then((q) => setBook(q.sort((a, b) => b.saved_at.localeCompare(a.saved_at)))), []);
  useEffect(loadBook, [loadBook, dataVersion]);

  useEffect(() => {
    if (!request || request.nonce === lastNonce.current) return;
    lastNonce.current = request.nonce;
    setSql(request.sql);
    setLabel(request.label);
    if (open) void run(request.sql);
  }, [request, open, run]);

  // Auto run whenever the drawer opens.
  useEffect(() => {
    if (open) void run();
  }, [open, run]);

  useEffect(() => {
    if (!request) {
      setSql(starterSql(profile));
      setLabel(undefined);
    }
  }, [profile, request]);

  async function save() {
    const n = name.trim() || `Query ${book.length + 1}`;
    const q: SavedQuery = { id: `q-${Date.now().toString(36)}`, name: n.slice(0, 80), sql, saved_at: new Date().toISOString() };
    await put("queries", q);
    setName("");
    loadBook();
    announce(`Saved "${q.name}" to the query book.`);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      modal={false}
      variant="bottom"
      title="SQL Drawer"
      description={<>Read-only SELECT and WITH · 500 row cap · 2000 ms timeout · {engine ? `SQLite ${engine.version}` : "SQLite loading"}{label ? <> · {label}</> : null}</>}
      testId="sql-drawer"
    >
      <div className="drawer-grid">
        <div className="drawer-main">
          <SqlEditor
            id="drawer-sql"
            label="SQL query"
            value={sql}
            onInput={setSql}
            onRun={() => void run()}
            rows={10}
            testId="drawer-sql"
          />
          <div className="toolbar">
            <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy} data-testid="drawer-run" data-autofocus>
              <IconRun /> {busy ? "Running" : "Run query"}
            </button>
            <label className="sr-only" htmlFor="save-name">Name for the saved query</label>
            <input id="save-name" className="input input-compact" placeholder="Name this query" value={name} autoComplete="off" spellCheck={false} onInput={(e) => setName(e.currentTarget.value)} onChange={() => undefined} data-testid="save-name" />
            <button type="button" className="btn" onClick={() => void save()} disabled={!sql.trim()} data-testid="save-query">Save to Query Book</button>
          </div>
          <div aria-live="polite">
            <ResultGrid outcome={out} testId="drawer-result" caption="SQL Drawer result" maxHeight={320} />
          </div>
        </div>
        <aside className="drawer-side" aria-label="Schema and query book">
          <details className="cheat" data-testid="schema-cheat-sheet">
            <summary>Schema Cheat Sheet</summary>
            {!engine && <p className="muted">Loading tables.</p>}
            {engine?.tables.map((t) => (
              <div key={t.name} className="cheat-table">
                <p className="cheat-name"><span className="mono">{t.name}</span> <span className="muted mono">{t.rows} rows</span></p>
                <p className="cheat-cols mono">{t.columns.map((c) => c.name).join(", ")}</p>
                <button type="button" className="btn-link" onClick={() => { const s = `SELECT *\nFROM ${t.name}\nLIMIT 20`; setSql(s); void run(s); }} data-testid={`sample-${t.name}`}>
                  Insert sample query
                </button>
              </div>
            ))}
          </details>
          <div className="book" data-testid="query-book">
            <p className="book-title">Query Book · <span className="mono">{book.length}</span></p>
            {book.length === 0 && <p className="muted">Saved queries stay in this browser until you reset.</p>}
            <ul>
              {book.map((q) => (
                <li key={q.id} className="book-item" data-testid="saved-query">
                  <button type="button" className="btn-link" onClick={() => { setSql(q.sql); void run(q.sql); }}>{q.name}</button>
                  <button type="button" className="btn-link muted" onClick={() => void remove("queries", q.id).then(loadBook)} aria-label={`Delete ${q.name}`}>Delete</button>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </Dialog>
  );
}
