import { LINEAGE_ENTITIES, PROFILES, SEED } from "./seedData";
import type { ProfileId } from "./types";

// Synthetic three layer lineage tables (upstream feed, ETL, dashboard) plus the
// relational tables behind the five planted RCA defects. Every row is generated
// from seed 20261207 and loaded into SQLite WASM inside the worker, so each
// query in the notebook or drawer runs as real SQL over these rows.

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

export type PresetId = "cte" | "orphan" | "dup" | "lag";
export const PRESET_IDS: PresetId[] = ["cte", "orphan", "dup", "lag"];

export interface LineagePreset {
  id: PresetId;
  title: string;
  description: string;
  sql: string;
}

export function listPresets(profile: ProfileId): LineagePreset[] {
  const sql = presetSql(profile);
  const copy = PRESET_COPY[profile];
  return PRESET_IDS.map((id) => ({ id, title: copy[id]!.title, description: copy[id]!.description, sql: sql[id] }));
}

/** The one partition each edition's standfirst check is about. */
export const FOCUS_CODE: Record<ProfileId, string> = {
  "afresh-supply-chain-sql": "ST-214",
  "circana-ai-skills-desk": "WS-FIN",
  "15five-ai-support-ops": "TM-SAL",
  "linear-async-support": "TEAM-WEB",
};

/** Three layer reconciliation for a single partition, used by the standfirst CTA. */
export function focusLineageSql(profile: ProfileId): string {
  const code = FOCUS_CODE[profile];
  return `WITH raw AS (
  SELECT store_code, COUNT(*) AS raw_events,
         SUM(CASE WHEN source_status <> 'ok' THEN 1 ELSE 0 END) AS malformed_rows,
         SUM(quantity) AS raw_units
  FROM upstream_raw_events
  WHERE profile_id = ${P(profile)} AND store_code = '${code}'
  GROUP BY store_code
),
etl AS (
  SELECT store_code, COUNT(*) AS etl_rows, SUM(normalized_qty) AS etl_units
  FROM etl_transformed_rows
  WHERE profile_id = ${P(profile)} AND store_code = '${code}'
  GROUP BY store_code
),
ui AS (
  SELECT store_code, SUM(displayed_qty) AS ui_units
  FROM dashboard_metrics
  WHERE profile_id = ${P(profile)} AND store_code = '${code}'
  GROUP BY store_code
)
SELECT r.store_code, r.raw_events, e.etl_rows, r.malformed_rows,
       r.raw_units, e.etl_units, u.ui_units,
       CASE
         WHEN r.malformed_rows > 0 THEN 'upstream_data'
         WHEN r.raw_units <> e.etl_units THEN 'etl_mapping'
         WHEN e.etl_units <> u.ui_units THEN 'ui_output'
         ELSE 'reconciled'
       END AS fault_layer
FROM raw r
LEFT JOIN etl e ON e.store_code = r.store_code
LEFT JOIN ui u ON u.store_code = r.store_code`;
}

// ---------------------------------------------------------------------------
// Relational tables behind the five planted RCA defects (grocery edition data).

export interface RelationalTables {
  sku_store_map: Row[];
  sku_exclusions: Row[];
  store_tz_calendar: Row[];
  uom_conversions: Row[];
  feed_partitions: Row[];
}

const GROCERY_STORES = LINEAGE_ENTITIES["afresh-supply-chain-sql"].codes;
const GROCERY_SKUS = LINEAGE_ENTITIES["afresh-supply-chain-sql"].items.map((item, i) => `${item.slice(0, 3).toUpperCase()}-${pad(i + 1, 3)}`);

export function buildRelational(): RelationalTables {
  const rand = mulberry32(SEED ^ 0x5eed);
  const sku_store_map: Row[] = [];
  let mapId = 1;
  for (const store of GROCERY_STORES) {
    for (const sku of GROCERY_SKUS) {
      sku_store_map.push({ map_id: mapId++, store_code: store, sku_code: sku, planogram_version: 1, mapped_at: `2026-11-${pad(2 + Math.floor(rand() * 20))} 09:00:00` });
    }
  }
  // Planted fan-out: a planogram reset re-inserted banana at store 118 without retiring the old row.
  sku_store_map.push({ map_id: mapId++, store_code: "ST-118", sku_code: "BAN-002", planogram_version: 2, mapped_at: "2026-12-01 05:40:00" });

  const sku_exclusions: Row[] = [
    { exclusion_id: 1, sku_code: "BAK-006", reason: "discontinued by vendor", excluded_at: "2026-11-14 10:00:00" },
    { exclusion_id: 2, sku_code: null, reason: "blank row from vendor exclusion file", excluded_at: "2026-12-02 03:15:00" },
  ];

  const tz: Record<string, [string, number]> = {
    "ST-118": ["America/Chicago", -6],
    "ST-214": ["America/New_York", -5],
    "ST-221": ["America/Denver", -7],
    "ST-305": ["America/Phoenix", -7],
    "ST-412": ["America/Los_Angeles", -8],
  };
  const store_tz_calendar: Row[] = GROCERY_STORES.map((s) => ({ store_code: s, tz_name: tz[s]![0], utc_offset_hours: tz[s]![1] }));

  const uom_conversions: Row[] = GROCERY_SKUS.map((sku) => ({
    sku_code: sku,
    catalog_uom: "EA",
    feed_uom: sku === "DAI-005" ? "CS" : "EA",
    each_per_case: sku === "DAI-005" ? 12 : sku === "BER-004" ? 8 : 6,
  }));

  const feed_partitions: Row[] = [];
  let partId = 1;
  for (const store of GROCERY_STORES) {
    for (let hour = 6; hour <= 17; hour++) {
      const late = store === "ST-305" && hour === 11;
      const expected = 8 + Math.floor(rand() * 6);
      feed_partitions.push({
        partition_id: partId++, store_code: store, feed_date: "2026-12-06", partition_hour: hour,
        expected_rows: expected, arrived_rows: expected,
        arrived_at: late ? "2026-12-07 00:12:00" : `2026-12-06 ${pad(hour)}:${pad(10 + Math.floor(rand() * 15))}:00`,
      });
    }
  }
  return { sku_store_map, sku_exclusions, store_tz_calendar, uom_conversions, feed_partitions };
}

export const SCHEMA_SQL = `
CREATE TABLE upstream_raw_events (
  id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, batch_id TEXT NOT NULL, store_code TEXT NOT NULL,
  sku_code TEXT NOT NULL, upc_code TEXT, event_ts TEXT NOT NULL, quantity INTEGER NOT NULL, source_status TEXT NOT NULL
);
CREATE TABLE etl_transformed_rows (
  id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, raw_event_id INTEGER NOT NULL REFERENCES upstream_raw_events(id),
  store_code TEXT NOT NULL, sku_code TEXT NOT NULL, upc_code TEXT, normalized_qty INTEGER NOT NULL,
  transform_ts TEXT NOT NULL, etl_status TEXT NOT NULL, defect_tag TEXT
);
CREATE TABLE dashboard_metrics (
  id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, store_code TEXT NOT NULL, metric_date TEXT NOT NULL,
  displayed_qty INTEGER NOT NULL, forecast_qty INTEGER NOT NULL, variance_pct REAL NOT NULL, ui_status TEXT NOT NULL
);
CREATE TABLE sku_store_map (
  map_id INTEGER PRIMARY KEY, store_code TEXT NOT NULL, sku_code TEXT NOT NULL, planogram_version INTEGER NOT NULL, mapped_at TEXT NOT NULL
);
CREATE TABLE sku_exclusions (
  exclusion_id INTEGER PRIMARY KEY, sku_code TEXT, reason TEXT NOT NULL, excluded_at TEXT NOT NULL
);
CREATE TABLE store_tz_calendar (
  store_code TEXT PRIMARY KEY, tz_name TEXT NOT NULL, utc_offset_hours INTEGER NOT NULL
);
CREATE TABLE uom_conversions (
  sku_code TEXT PRIMARY KEY, catalog_uom TEXT NOT NULL, feed_uom TEXT NOT NULL, each_per_case INTEGER NOT NULL
);
CREATE TABLE feed_partitions (
  partition_id INTEGER PRIMARY KEY, store_code TEXT NOT NULL, feed_date TEXT NOT NULL, partition_hour INTEGER NOT NULL,
  expected_rows INTEGER NOT NULL, arrived_rows INTEGER NOT NULL, arrived_at TEXT
);
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, external_key TEXT NOT NULL, channel TEXT NOT NULL,
  subject TEXT NOT NULL, priority TEXT NOT NULL, expected_route TEXT NOT NULL, expected_layer TEXT NOT NULL, week_index INTEGER NOT NULL
);
CREATE TABLE kb_articles (
  id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
  owner TEXT NOT NULL, version TEXT NOT NULL, freshness_status TEXT NOT NULL, last_verified_at TEXT NOT NULL
);
`;

export const TABLE_ORDER = [
  "upstream_raw_events", "etl_transformed_rows", "dashboard_metrics", "sku_store_map", "sku_exclusions",
  "store_tz_calendar", "uom_conversions", "feed_partitions", "tickets", "kb_articles",
] as const;
export type TableName = (typeof TABLE_ORDER)[number];
