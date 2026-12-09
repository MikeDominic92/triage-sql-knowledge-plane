import { LINEAGE_ENTITIES, PROFILES, SEED } from "./mockData";
import { fingerprint, type GuardToken } from "./sqlGuard";
import type { Layer, ProfileId, SqlPreset, SqlResult } from "./types";

// Synthetic three layer lineage tables (upstream feed, ETL, dashboard) and a
// tiny deterministic query layer for the static preview. Presets are evaluated
// by real JavaScript over the generated rows, so every count is consistent.

type Cell = string | number | null;
type Row = Record<string, Cell>;

export interface UpstreamRow extends Row {
  id: number; profile_id: string; batch_id: string; store_code: string; sku_code: string;
  upc_code: string; event_ts: string; quantity: number; source_status: string;
}
export interface EtlRow extends Row {
  id: number; profile_id: string; raw_event_id: number; store_code: string; sku_code: string;
  upc_code: string; normalized_qty: number; transform_ts: string; etl_status: string; defect_tag: string | null;
}
export interface DashRow extends Row {
  id: number; profile_id: string; store_code: string; metric_date: string; displayed_qty: number;
  forecast_qty: number; variance_pct: number; ui_status: string;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Planted defect counts per profile: 15 orphans total, 15 tagged ETL defects total. */
const PLAN: Record<ProfileId, { orphans: number; badSource: number; dup: number; lag: number; uiStores: string[] }> = {
  "afresh-supply-chain-sql": { orphans: 5, badSource: 4, dup: 3, lag: 2, uiStores: ["ST-412"] },
  "circana-ai-skills-desk": { orphans: 5, badSource: 0, dup: 2, lag: 2, uiStores: [] },
  "15five-ai-support-ops": { orphans: 0, badSource: 0, dup: 1, lag: 1, uiStores: ["TM-SAL", "TM-MKT", "TM-ENG"] },
  "linear-async-support": { orphans: 5, badSource: 0, dup: 2, lag: 2, uiStores: [] },
};

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function isoMinutes(base: number, minutes: number): string {
  const d = new Date(base + minutes * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
}

export interface LineageDb {
  upstream: UpstreamRow[];
  etl: EtlRow[];
  dashboard: DashRow[];
}

export function buildLineage(): LineageDb {
  const rand = mulberry32(SEED);
  const upstream: UpstreamRow[] = [];
  const etl: EtlRow[] = [];
  const dashboard: DashRow[] = [];
  const base = Date.UTC(2026, 11, 6, 6, 0, 0);
  let rawId = 1;
  let etlId = 1;
  let dashId = 1;

  for (const profile of PROFILES) {
    const ent = LINEAGE_ENTITIES[profile.id];
    const plan = PLAN[profile.id];
    const rows: UpstreamRow[] = [];
    // 125 events per profile: 25 per entity code, about 29 minutes apart.
    ent.codes.forEach((code, ci) => {
      for (let k = 0; k < 25; k++) {
        const itemIdx = (k + ci) % ent.items.length;
        const sku = `${ent.items[itemIdx]!.slice(0, 3).toUpperCase()}-${pad(itemIdx + 1, 3)}`;
        const upc = `0${pad(70000 + itemIdx * 137, 5)}${pad(ci, 2)}${pad(itemIdx, 3)}`;
        rows.push({
          id: rawId++, profile_id: profile.id, batch_id: `B${pad(ci + 1)}${pad(Math.floor(k / 5) + 1)}`,
          store_code: code, sku_code: sku, upc_code: upc,
          event_ts: isoMinutes(base, k * 29 + ci * 3), quantity: 4 + Math.floor(rand() * 20), source_status: "ok",
        });
      }
    });
    // Orphans: concentrated in the second entity code so the story is legible.
    const orphanCode = ent.codes[1]!;
    const orphanCandidates = rows.filter((r) => r.store_code === orphanCode);
    const orphanIds = new Set<number>();
    for (let i = 0; i < plan.orphans; i++) {
      const r = orphanCandidates[3 + i * 4]!;
      orphanIds.add(r.id);
      if (i < plan.badSource) {
        r.source_status = "malformed";
        r.upc_code = "";
      }
    }
    upstream.push(...rows);

    const dupCode = ent.codes[3]!;
    const lagCode = ent.codes[2]!;
    let dupLeft = plan.dup;
    let lagLeft = plan.lag;
    const etlRows: EtlRow[] = [];
    rows.forEach((r, idx) => {
      if (orphanIds.has(r.id)) return;
      let delay = 5 + Math.floor(rand() * 10);
      let upc = r.upc_code;
      let tag: string | null = null;
      if (r.store_code === dupCode && dupLeft > 0 && idx % 5 === 2) {
        // Map this SKU onto the UPC already owned by its neighbor SKU.
        const neighbor = rows.find((x) => x.store_code === dupCode && x.sku_code !== r.sku_code);
        upc = neighbor ? neighbor.upc_code : upc;
        tag = "dup_upc";
        dupLeft--;
      } else if (r.store_code === lagCode && lagLeft > 0 && idx % 7 === 3) {
        delay = 260 + Math.floor(rand() * 140);
        tag = "lag_drift";
        lagLeft--;
      }
      etlRows.push({
        id: etlId++, profile_id: r.profile_id, raw_event_id: r.id, store_code: r.store_code, sku_code: r.sku_code,
        upc_code: upc, normalized_qty: r.quantity, transform_ts: isoMinutes(Date.parse(r.event_ts.replace(" ", "T") + "Z"), delay),
        etl_status: tag ? "flagged" : "ok", defect_tag: tag,
      });
    });
    etl.push(...etlRows);

    for (const code of ent.codes) {
      const etlQty = etlRows.filter((e) => e.store_code === code).reduce((s, e) => s + e.normalized_qty, 0);
      const forecast = Math.round(etlQty * (1.02 + rand() * 0.08));
      const displayed = plan.uiStores.includes(code) ? Math.round(etlQty * 0.42) : etlQty;
      dashboard.push({
        id: dashId++, profile_id: profile.id, store_code: code, metric_date: "2026-12-06",
        displayed_qty: displayed, forecast_qty: forecast,
        variance_pct: Math.round(((forecast-displayed) / Math.max(1, displayed)) * 1000) / 10,
        ui_status: plan.uiStores.includes(code) ? "stale_snapshot" : "ok",
      });
    }
  }
  return { upstream, etl, dashboard };
}

// ---------------------------------------------------------------------------
// Presets

const P = (profile: ProfileId) => `'${profile}'`;

const PRESET_COPY: Record<ProfileId, Record<string, { title: string; description: string }>> = {
  "afresh-supply-chain-sql": {
    orphan: { title: "Orphan shipment check", description: "LEFT JOIN upstream shipment events to ETL rows and list every event the ETL never produced." },
    dup: { title: "Duplicate UPC window", description: "ROW_NUMBER over store and UPC exposes UPCs mapped to more than one SKU." },
    lag: { title: "ETL lag drift", description: "LAG over processing delay flags rows that jumped more than two hours behind the prior event." },
    cte: { title: "Three layer CTE reconciliation", description: "Reconcile upstream feed, ETL rows, and dashboard totals per store and attribute the fault layer." },
  },
  "circana-ai-skills-desk": {
    orphan: { title: "Dropped usage events", description: "LEFT JOIN raw skill usage events to synced rows to find events the registry sync dropped." },
    dup: { title: "Duplicate skill identifiers", description: "ROW_NUMBER exposes one registry identifier mapped to two skills in a workspace." },
    lag: { title: "Usage sync lag drift", description: "LAG over sync delay flags workspaces whose sync jumped behind." },
    cte: { title: "Three layer usage reconciliation", description: "Reconcile raw usage, synced rows, and the usage dashboard per workspace." },
  },
  "15five-ai-support-ops": {
    orphan: { title: "Orphan progress updates", description: "LEFT JOIN raw goal progress events to transformed rows to find updates that never landed." },
    dup: { title: "Duplicate goal identifiers", description: "ROW_NUMBER exposes goal identifiers mapped to two records in one team." },
    lag: { title: "Progress sync lag drift", description: "LAG over sync delay flags progress updates that arrived hours late." },
    cte: { title: "Three layer goals reconciliation", description: "Reconcile raw progress, transformed rows, and the goals dashboard per team." },
  },
  "linear-async-support": {
    orphan: { title: "Orphan foreign key rows", description: "LEFT JOIN parent events to child rows and list every parent whose child row never materialized." },
    dup: { title: "Duplicate external identifiers", description: "ROW_NUMBER exposes one external identifier mapped to two records in a team." },
    lag: { title: "Webhook processing lag drift", description: "LAG over processing delay flags deliveries that fell hours behind the previous one." },
    cte: { title: "Three layer sync reconciliation", description: "Reconcile source events, transformed rows, and the reporting view per team." },
  },
};

export function presetSql(profile: ProfileId): Record<"orphan" | "dup" | "lag" | "cte", string> {
  return {
    orphan: `SELECT u.id AS raw_event_id, u.store_code, u.sku_code, u.upc_code,
       u.event_ts, u.quantity, u.source_status
FROM upstream_raw_events u
LEFT JOIN etl_transformed_rows e ON e.raw_event_id = u.id
WHERE u.profile_id = ${P(profile)}
  AND e.id IS NULL
ORDER BY u.store_code, u.event_ts;`,
    dup: `WITH mappings AS (
  SELECT DISTINCT store_code, upc_code, sku_code
  FROM etl_transformed_rows
  WHERE profile_id = ${P(profile)}
),
ranked AS (
  SELECT store_code, upc_code, sku_code,
         ROW_NUMBER() OVER (PARTITION BY store_code, upc_code ORDER BY sku_code) AS mapping_rank
  FROM mappings
)
SELECT store_code, upc_code, sku_code, mapping_rank
FROM ranked
WHERE mapping_rank > 1
ORDER BY store_code, upc_code;`,
    lag: `WITH timed AS (
  SELECT e.store_code, e.raw_event_id, u.event_ts,
         CAST((julianday(e.transform_ts)-julianday(u.event_ts)) * 1440 AS INTEGER) AS delay_min
  FROM etl_transformed_rows e
  JOIN upstream_raw_events u ON u.id = e.raw_event_id
  WHERE e.profile_id = ${P(profile)}
),
drift AS (
  SELECT store_code, raw_event_id, event_ts, delay_min,
         LAG(delay_min) OVER (PARTITION BY store_code ORDER BY event_ts) AS prev_delay_min
  FROM timed
)
SELECT store_code, raw_event_id, event_ts, prev_delay_min, delay_min,
       delay_min-prev_delay_min AS drift_min
FROM drift
WHERE delay_min-prev_delay_min > 120
ORDER BY drift_min DESC;`,
    cte: `WITH raw AS (
  SELECT store_code, COUNT(*) AS raw_events,
         SUM(CASE WHEN source_status <> 'ok' THEN 1 ELSE 0 END) AS bad_source_rows,
         SUM(quantity) AS raw_qty
  FROM upstream_raw_events
  WHERE profile_id = ${P(profile)}
  GROUP BY store_code
),
etl AS (
  SELECT store_code, COUNT(*) AS etl_rows, SUM(normalized_qty) AS etl_qty
  FROM etl_transformed_rows
  WHERE profile_id = ${P(profile)}
  GROUP BY store_code
),
ui AS (
  SELECT store_code, SUM(displayed_qty) AS ui_qty
  FROM dashboard_metrics
  WHERE profile_id = ${P(profile)}
  GROUP BY store_code
)
SELECT r.store_code, r.raw_events, e.etl_rows, r.bad_source_rows,
       r.raw_qty, e.etl_qty, u.ui_qty,
       CASE
         WHEN r.bad_source_rows > 0 THEN 'upstream_data'
         WHEN r.raw_qty <> e.etl_qty THEN 'etl_mapping'
         WHEN e.etl_qty <> u.ui_qty THEN 'ui_output'
         ELSE 'reconciled'
       END AS fault_layer
FROM raw r
LEFT JOIN etl e ON e.store_code = r.store_code
LEFT JOIN ui u ON u.store_code = r.store_code
ORDER BY r.store_code;`,
  };
}

export function listPresets(profile: ProfileId, db: LineageDb): SqlPreset[] {
  const sql = presetSql(profile);
  const copy = PRESET_COPY[profile];
  return (["cte", "orphan", "dup", "lag"] as const).map((id) => ({
    id: `${id}`,
    title: copy[id]!.title,
    description: copy[id]!.description,
    sql: sql[id],
    expected_layer: runPreset(profile, id, db).layer_verdict ?? "none",
  }));
}

type Result = Omit<SqlResult, "elapsed_ms" | "truncated">;

const LAYER_LABEL: Record<Layer, string> = {
  upstream_data: "Upstream Data",
  etl_mapping: "ETL Mapping",
  ui_output: "UI Output",
  none: "No fault",
};

function toResult(columns: string[], rows: Row[], layer: Layer | null, proof: string): Result {
  return { columns, rows: rows.map((r) => columns.map((c) => r[c] ?? null)), row_count: rows.length, layer_verdict: layer, proof_summary: proof };
}

function delayMinutes(e: EtlRow, u: UpstreamRow): number {
  return Math.trunc((Date.parse(e.transform_ts.replace(" ", "T") + "Z")-Date.parse(u.event_ts.replace(" ", "T") + "Z")) / 60_000);
}

export function runPreset(profile: ProfileId, id: "orphan" | "dup" | "lag" | "cte", db: LineageDb): Result {
  const up = db.upstream.filter((r) => r.profile_id === profile);
  const etl = db.etl.filter((r) => r.profile_id === profile);
  const dash = db.dashboard.filter((r) => r.profile_id === profile);
  const etlByRaw = new Map(etl.map((e) => [e.raw_event_id, e]));

  if (id === "orphan") {
    const rows = up
      .filter((u) => !etlByRaw.has(u.id))
      .sort((a, b) => a.store_code.localeCompare(b.store_code) || a.event_ts.localeCompare(b.event_ts))
      .map((u) => ({ raw_event_id: u.id, store_code: u.store_code, sku_code: u.sku_code, upc_code: u.upc_code || null, event_ts: u.event_ts, quantity: u.quantity, source_status: u.source_status }));
    const bad = rows.filter((r) => r.source_status !== "ok").length;
    const layer: Layer = rows.length === 0 ? "none" : bad * 2 >= rows.length ? "upstream_data" : "etl_mapping";
    const proof = rows.length === 0
      ? "Every upstream event has a matching ETL row."
      : `${rows.length} upstream events have no ETL row; ${bad} of them arrived malformed from the source feed, so the fault sits in ${LAYER_LABEL[layer]}.`;
    return toResult(["raw_event_id", "store_code", "sku_code", "upc_code", "event_ts", "quantity", "source_status"], rows, layer, proof);
  }

  if (id === "dup") {
    const seen = new Map<string, Set<string>>();
    for (const e of etl) {
      const k = `${e.store_code}|${e.upc_code}`;
      if (!seen.has(k)) seen.set(k, new Set());
      seen.get(k)!.add(e.sku_code);
    }
    const rows: Row[] = [];
    for (const [k, skus] of [...seen.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const [store, upc] = k.split("|");
      [...skus].sort().forEach((sku, i) => {
        if (i > 0) rows.push({ store_code: store!, upc_code: upc!, sku_code: sku, mapping_rank: i + 1 });
      });
    }
    const layer: Layer = rows.length ? "etl_mapping" : "none";
    const proof = rows.length
      ? `${rows.length} UPC values map to a second SKU inside ETL; the upstream feed carries one UPC per SKU, so the duplicate is introduced by ETL Mapping.`
      : "No UPC maps to more than one SKU.";
    return toResult(["store_code", "upc_code", "sku_code", "mapping_rank"], rows, layer, proof);
  }

  if (id === "lag") {
    const upById = new Map(up.map((u) => [u.id, u]));
    const timed = etl
      .map((e) => ({ store_code: e.store_code, raw_event_id: e.raw_event_id, event_ts: upById.get(e.raw_event_id)!.event_ts, delay_min: delayMinutes(e, upById.get(e.raw_event_id)!) }))
      .sort((a, b) => a.store_code.localeCompare(b.store_code) || a.event_ts.localeCompare(b.event_ts));
    const rows: Row[] = [];
    timed.forEach((t, i) => {
      const prev = timed[i-1];
      if (prev && prev.store_code === t.store_code) {
        const drift = t.delay_min-prev.delay_min;
        if (drift > 120) rows.push({ ...t, prev_delay_min: prev.delay_min, drift_min: drift });
      }
    });
    rows.sort((a, b) => (b.drift_min as number)-(a.drift_min as number));
    const layer: Layer = rows.length ? "etl_mapping" : "none";
    const proof = rows.length
      ? `${rows.length} rows processed more than two hours behind the previous event in the same partition; source timestamps are on cadence, so the lag is in ETL Mapping.`
      : "Processing delay is stable across every partition.";
    return toResult(["store_code", "raw_event_id", "event_ts", "prev_delay_min", "delay_min", "drift_min"], rows, layer, proof);
  }

  const codes = [...new Set(up.map((u) => u.store_code))].sort();
  const rows: Row[] = codes.map((code) => {
    const r = up.filter((u) => u.store_code === code);
    const e = etl.filter((x) => x.store_code === code);
    const d = dash.filter((x) => x.store_code === code);
    const bad = r.filter((x) => x.source_status !== "ok").length;
    const rawQty = r.reduce((s, x) => s + x.quantity, 0);
    const etlQty = e.reduce((s, x) => s + x.normalized_qty, 0);
    const uiQty = d.reduce((s, x) => s + x.displayed_qty, 0);
    const fault = bad > 0 ? "upstream_data" : rawQty !== etlQty ? "etl_mapping" : etlQty !== uiQty ? "ui_output" : "reconciled";
    return { store_code: code, raw_events: r.length, etl_rows: e.length, bad_source_rows: bad, raw_qty: rawQty, etl_qty: etlQty, ui_qty: uiQty, fault_layer: fault };
  });
  const failing = rows.filter((r) => r.fault_layer !== "reconciled");
  const counts: Record<string, number> = {};
  for (const f of failing) counts[f.fault_layer as string] = (counts[f.fault_layer as string] ?? 0) + 1;
  // Priority mirrors the lineage: an upstream fault explains everything downstream of it.
  const order: Layer[] = ["upstream_data", "etl_mapping", "ui_output"];
  const layer: Layer = order.find((l) => counts[l]) ?? "none";
  const proof = failing.length
    ? `${failing.length} of ${rows.length} partitions fail reconciliation (${order.filter((l) => counts[l]).map((l) => `${LAYER_LABEL[l]} ${counts[l]}`).join(", ")}). The earliest failing layer is ${LAYER_LABEL[layer]}, so the defect is owned there before any app code is touched.`
    : "All partitions reconcile across upstream, ETL, and dashboard layers.";
  return toResult(["store_code", "raw_events", "etl_rows", "bad_source_rows", "raw_qty", "etl_qty", "ui_qty", "fault_layer"], rows, layer, proof);
}

export function matchPreset(profile: ProfileId, sql: string): "orphan" | "dup" | "lag" | "cte" | null {
  const fp = fingerprint(sql);
  const presets = presetSql(profile);
  for (const id of ["orphan", "dup", "lag", "cte"] as const) {
    if (fingerprint(presets[id]) === fp) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Minimal single table SELECT executor for ad hoc queries in static preview.

export class UnsupportedQuery extends Error {}

interface Cond { col: string; op: string; value: Cell }

function litValue(t: GuardToken | undefined): Cell {
  if (!t) throw new UnsupportedQuery("Expected a literal value.");
  if (t.kind === "string") return t.value;
  if (t.kind === "number") return Number(t.value);
  if (t.kind === "word" && t.value.toUpperCase() === "NULL") return null;
  throw new UnsupportedQuery(`Unsupported value ${t.value}.`);
}

function likeToRegex(p: string): RegExp {
  const esc = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${esc}$`, "i");
}

function compare(a: Cell, op: string, b: Cell): boolean {
  if (op === "IS") return a === null;
  if (op === "IS NOT") return a !== null;
  if (a === null || b === null) return false;
  if (op === "LIKE") return likeToRegex(String(b)).test(String(a));
  const x = typeof a === "number" && typeof b === "number" ? a : String(a);
  const y = typeof a === "number" && typeof b === "number" ? b : String(b);
  switch (op) {
    case "=": return x === y;
    case "<>": case "!=": return x !== y;
    case ">": return x > y;
    case "<": return x < y;
    case ">=": return x >= y;
    case "<=": return x <= y;
    default: throw new UnsupportedQuery(`Unsupported operator ${op}.`);
  }
}

export function runAdHoc(tokens: GuardToken[], tables: Record<string, Row[]>): Result {
  let i = 0;
  const peek = () => tokens[i];
  const word = (w: string) => peek()?.kind === "word" && peek()!.value.toUpperCase() === w;
  const expectWord = (w: string) => {
    if (!word(w)) throw new UnsupportedQuery(`Expected ${w}.`);
    i++;
  };
  expectWord("SELECT");

  type Sel = { kind: "star" } | { kind: "col"; name: string; alias: string } | { kind: "count"; alias: string };
  const sels: Sel[] = [];
  while (i < tokens.length && !word("FROM")) {
    const t = tokens[i]!;
    if (t.value === "*") {
      sels.push({ kind: "star" });
      i++;
    } else if (t.kind === "word" && t.value.toUpperCase() === "COUNT" && tokens[i + 1]?.value === "(") {
      if (tokens[i + 2]?.value !== "*" || tokens[i + 3]?.value !== ")") throw new UnsupportedQuery("Only COUNT(*) is supported.");
      i += 4;
      let alias = "count";
      if (word("AS")) { i++; alias = tokens[i++]!.value; }
      sels.push({ kind: "count", alias });
    } else if (t.kind === "word" || t.kind === "ident") {
      i++;
      let alias = t.value;
      if (word("AS")) { i++; alias = tokens[i++]!.value; }
      sels.push({ kind: "col", name: t.value.toLowerCase(), alias });
    } else {
      throw new UnsupportedQuery("Expressions in the select list need the full backend.");
    }
    if (peek()?.value === ",") i++;
  }
  expectWord("FROM");
  const tableTok = tokens[i++];
  const table = tableTok?.value.toLowerCase() ?? "";
  const source = tables[table];
  if (!source) throw new UnsupportedQuery(`Unknown table ${tableTok?.value ?? ""}. Available: ${Object.keys(tables).join(", ")}.`);
  if (peek()?.kind === "word" && !["WHERE", "ORDER", "GROUP", "LIMIT"].includes(peek()!.value.toUpperCase())) i++;

  const conds: Cond[] = [];
  if (word("WHERE")) {
    i++;
    for (;;) {
      const colTok = tokens[i++];
      if (!colTok || (colTok.kind !== "word" && colTok.kind !== "ident")) throw new UnsupportedQuery("Expected a column in WHERE.");
      const col = colTok.value.toLowerCase().replace(/^\w+\./, "");
      let op = tokens[i++]?.value.toUpperCase() ?? "";
      if (op === "IS" && word("NOT")) { i++; op = "IS NOT"; }
      const value = op === "IS" || op === "IS NOT" ? (i++, null) : litValue(tokens[i++]);
      conds.push({ col, op, value });
      if (word("AND")) { i++; continue; }
      break;
    }
  }
  let groupBy: string | null = null;
  if (word("GROUP")) {
    i++; expectWord("BY");
    groupBy = tokens[i++]!.value.toLowerCase();
  }
  let orderBy: { col: string; desc: boolean } | null = null;
  if (word("ORDER")) {
    i++; expectWord("BY");
    const col = tokens[i++]!.value.toLowerCase();
    let desc = false;
    if (word("DESC")) { desc = true; i++; } else if (word("ASC")) i++;
    orderBy = { col, desc };
  }
  let limit = 500;
  if (word("LIMIT")) {
    i++;
    limit = Math.max(0, Number(tokens[i++]?.value ?? 500));
  }
  if (i < tokens.length) throw new UnsupportedQuery(`Unsupported clause near ${tokens[i]!.value}.`);

  const rows = source.filter((r) => conds.every((c) => compare(r[c.col] ?? null, c.op, c.value)));
  let columns: string[];
  let out: Row[];

  const allCols = source[0] ? Object.keys(source[0]) : [];
  if (groupBy) {
    const groups = new Map<Cell, number>();
    for (const r of rows) groups.set(r[groupBy] ?? null, (groups.get(r[groupBy] ?? null) ?? 0) + 1);
    columns = sels.map((s) => (s.kind === "col" ? s.alias : s.kind === "count" ? s.alias : "*"));
    out = [...groups.entries()].map(([k, n]) => {
      const row: Row = {};
      sels.forEach((s) => {
        if (s.kind === "col") row[s.alias] = k;
        if (s.kind === "count") row[s.alias] = n;
      });
      return row;
    });
  } else if (sels.length === 1 && sels[0]!.kind === "count") {
    columns = [sels[0]!.alias];
    out = [{ [sels[0]!.alias]: rows.length }];
  } else {
    if (sels.some((s) => s.kind === "count")) throw new UnsupportedQuery("Mixing COUNT(*) with columns needs GROUP BY.");
    columns = sels.flatMap((s) => (s.kind === "star" ? allCols : s.kind === "col" ? [s.alias] : []));
    for (const s of sels) if (s.kind === "col" && !allCols.includes(s.name)) throw new UnsupportedQuery(`Unknown column ${s.name}.`);
    out = rows.map((r) => {
      const row: Row = {};
      sels.forEach((s) => {
        if (s.kind === "star") for (const c of allCols) row[c] = r[c] ?? null;
        if (s.kind === "col") row[s.alias] = r[s.name] ?? null;
      });
      return row;
    });
  }
  if (orderBy) {
    const { col, desc } = orderBy;
    out.sort((a, b) => {
      const x = a[col] ?? "";
      const y = b[col] ?? "";
      const c = typeof x === "number" && typeof y === "number" ? x-y : String(x).localeCompare(String(y));
      return desc ? -c : c;
    });
  }
  const capped = out.slice(0, limit);
  return toResult(columns, capped, null, `${capped.length} rows from ${table} (static preview executor, single table SELECT).`);
}
