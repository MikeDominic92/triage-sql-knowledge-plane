/// <reference lib="webworker" />
// Dedicated module worker that owns the in-memory SQLite database.
// The main thread never blocks on SQL: a runaway statement is killed with
// worker.terminate() by sqliteClient.ts and a clean worker is spawned.
import initSqlJs, { type Database } from "sql.js/dist/sql-wasm-browser.js";
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import { buildLineage, buildRelational, SCHEMA_SQL, TABLE_ORDER } from "../lib/lineage";
import { PROFILES, SEEDS } from "../lib/seedData";
import { guardSql } from "../lib/sqlGuard";
import type { WorkerRequest, WorkerResponse } from "../lib/sqliteProtocol";

type Cell = string | number | null;
type Row = Record<string, Cell>;

const SQL = await initSqlJs({ locateFile: () => wasmUrl });

function insertAll(db: Database, table: string, rows: Row[]): void {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]!);
  const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
  for (const r of rows) stmt.run(cols.map((c) => r[c] ?? null));
  stmt.free();
}

function seed(): Uint8Array {
  const db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");
  db.run(SCHEMA_SQL);
  db.run("BEGIN");
  const lineage = buildLineage();
  insertAll(db, "upstream_raw_events", lineage.upstream);
  insertAll(db, "etl_transformed_rows", lineage.etl);
  insertAll(db, "dashboard_metrics", lineage.dashboard);
  const rel = buildRelational();
  insertAll(db, "sku_store_map", rel.sku_store_map);
  insertAll(db, "sku_exclusions", rel.sku_exclusions);
  insertAll(db, "store_tz_calendar", rel.store_tz_calendar);
  insertAll(db, "uom_conversions", rel.uom_conversions);
  insertAll(db, "feed_partitions", rel.feed_partitions);
  let tid = 1;
  let aid = 1;
  const tickets: Row[] = [];
  const articles: Row[] = [];
  for (const p of PROFILES) {
    for (const t of SEEDS[p.id].tickets) {
      tickets.push({ id: tid++, profile_id: p.id, external_key: t.key, channel: t.channel, subject: t.subject, priority: t.priority, expected_route: t.route, expected_layer: t.layer, week_index: t.week });
    }
    for (const a of SEEDS[p.id].articles) {
      articles.push({ id: aid++, profile_id: p.id, slug: a.slug, title: a.title, category: a.category, owner: a.owner, version: a.version, freshness_status: a.freshness, last_verified_at: a.verified });
    }
  }
  insertAll(db, "tickets", tickets);
  insertAll(db, "kb_articles", articles);
  db.run("COMMIT");
  const bytes = db.export();
  db.close();
  return bytes;
}

const SEED_BYTES = seed();
let db = new SQL.Database(SEED_BYTES);

function columnsOf(table: string): Array<{ name: string; type: string }> {
  const res = db.exec(`SELECT name, type FROM pragma_table_info('${table}')`);
  return (res[0]?.values ?? []).map((v) => ({ name: String(v[0]), type: String(v[1]) }));
}

function info() {
  const version = String(db.exec("SELECT sqlite_version()")[0]?.values[0]?.[0] ?? "unknown");
  const tables = TABLE_ORDER.map((name) => ({
    name,
    rows: Number(db.exec(`SELECT COUNT(*) FROM ${name}`)[0]?.values[0]?.[0] ?? 0),
    columns: columnsOf(name),
  }));
  return { version, tables };
}

function run(sql: string, maxRows: number) {
  const guard = guardSql(sql);
  if (!guard.ok) return { kind: "blocked" as const, reason: guard.reason, blocked_keyword: guard.blocked_keyword, code: guard.code };
  const t0 = performance.now();
  const stmt = db.prepare(guard.statement);
  try {
    const columns = stmt.getColumnNames();
    const rows: Cell[][] = [];
    let truncated = false;
    while (stmt.step()) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      rows.push(stmt.get() as Cell[]);
    }
    const elapsed_ms = Math.max(0.1, Math.round((performance.now() - t0) * 10) / 10);
    return { kind: "rows" as const, columns, rows, truncated, elapsed_ms };
  } finally {
    stmt.free();
    if (db.getRowsModified() > 0) {
      // Defense in depth: anything that slipped past both guards is discarded.
      db.close();
      db = new SQL.Database(SEED_BYTES);
    }
  }
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  let out: WorkerResponse;
  try {
    if (msg.type === "info") out = { id: msg.id, ok: true, info: info() };
    else out = { id: msg.id, ok: true, result: run(msg.sql, msg.maxRows) };
  } catch (err) {
    out = { id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
};

(self as unknown as DedicatedWorkerGlobalScope).postMessage({ id: 0, ok: true, ready: true } satisfies WorkerResponse);
