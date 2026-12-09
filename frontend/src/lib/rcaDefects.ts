import { col, num, type QueryOutcome } from "./sqliteClient";
import type { Layer } from "./types";

// The five planted SQL root cause defects. Each one runs a "before" query (what
// the report or dashboard does today) and an "after" query (the proof or fix)
// against the seeded SQLite WASM database. Verdicts are computed from the rows
// that come back, so an edited query changes the verdict.

export type Attribution = "DATA" | "MODEL" | "APP LOGIC";

export const ATTRIBUTION: Record<Exclude<Layer, "none">, Attribution> = {
  upstream_data: "DATA",
  etl_mapping: "MODEL",
  ui_output: "APP LOGIC",
};

export const LAYER_WORDS: Record<Layer, string> = {
  upstream_data: "upstream_data",
  etl_mapping: "etl_mapping",
  ui_output: "ui_output",
  none: "reconciled",
};

export type Ok = Extract<QueryOutcome, { ok: true }>;

export interface Judgement {
  confirmed: boolean;
  before: string;
  after: string;
}

export interface BugTicket {
  key: string;
  title: string;
  team: string;
  priority: "Urgent" | "High" | "Medium";
  labels: string[];
  body: string;
}

export interface RcaDefect {
  id: "fanout" | "notin" | "tz" | "uom" | "late";
  key: string;
  title: string;
  symptom: string;
  hypothesis: string;
  layer: Exclude<Layer, "none">;
  beforeLabel: string;
  afterLabel: string;
  beforeSql: string;
  afterSql: string;
  judge: (before: Ok, after: Ok) => Judgement;
  draft: string;
  bug: BugTicket;
}

const P = "'afresh-supply-chain-sql'";
const sum = (r: Ok, name: string) => r.rows.reduce((s, _row, i) => s + num(col(r, i, name)), 0);

export const DEFECTS: RcaDefect[] = [
  {
    id: "fanout",
    key: "RG-101",
    title: "Join fan-out on the store SKU map",
    symptom: "Store 118 banana units doubled overnight on the replenishment report, while the receiving dock counted a normal week.",
    hypothesis: "A second planogram row for one SKU multiplies every sales row it joins, so SUM(units) counts bananas twice.",
    layer: "etl_mapping",
    beforeLabel: "Report query today: plain JOIN to sku_store_map",
    afterLabel: "Fix: keep the current mapping row with ROW_NUMBER()",
    beforeSql: `SELECT e.sku_code,
       COUNT(*) AS joined_rows,
       COUNT(DISTINCT e.id) AS source_rows,
       SUM(e.normalized_qty) AS units
FROM etl_transformed_rows e
JOIN sku_store_map m
  ON m.store_code = e.store_code AND m.sku_code = e.sku_code
WHERE e.profile_id = ${P} AND e.store_code = 'ST-118'
GROUP BY e.sku_code
ORDER BY e.sku_code`,
    afterSql: `WITH current_map AS (
  SELECT store_code, sku_code,
         ROW_NUMBER() OVER (
           PARTITION BY store_code, sku_code
           ORDER BY planogram_version DESC, mapped_at DESC
         ) AS rn
  FROM sku_store_map
)
SELECT e.sku_code,
       COUNT(*) AS joined_rows,
       COUNT(DISTINCT e.id) AS source_rows,
       SUM(e.normalized_qty) AS units
FROM etl_transformed_rows e
JOIN current_map m
  ON m.store_code = e.store_code AND m.sku_code = e.sku_code AND m.rn = 1
WHERE e.profile_id = ${P} AND e.store_code = 'ST-118'
GROUP BY e.sku_code
ORDER BY e.sku_code`,
    judge(before, after) {
      const b = sum(before, "units");
      const a = sum(after, "units");
      const skus = before.rows
        .map((_r, i) => i)
        .filter((i) => num(col(before, i, "joined_rows")) > num(col(before, i, "source_rows")))
        .map((i) => String(col(before, i, "sku_code")));
      return {
        confirmed: b > a && skus.length > 0,
        before: `Report sums ${b} units for store 118; ${skus.length ? skus.join(", ") : "no SKU"} joins more rows than exist.`,
        after: `Deduplicated map returns ${a} units, so ${b - a} units were fan-out, not sales.`,
      };
    },
    draft: "Hi Dana,\n\nThe doubled banana figure for store 118 came from our side. A planogram reset left two active mapping rows for the same banana SKU, and the report joined each sale to both. Real sales were normal. We have corrected the mapping and the report now matches your dock count. The forecast refreshes on tonight's run.\n\nSupply Chain Support Engineering",
    bug: {
      key: "RG-101",
      title: "sku_store_map allows two active rows per store and SKU, doubling report units",
      team: "Data Platform",
      priority: "High",
      labels: ["sql-rca", "etl_mapping", "fan-out"],
      body: "Planogram v2 for ST-118 / BAN-002 was inserted without retiring v1. Any JOIN on (store_code, sku_code) fans out. Add a unique partial index on the active mapping and dedupe with ROW_NUMBER() in the report view.",
    },
  },
  {
    id: "notin",
    key: "RG-102",
    title: "NOT IN with a NULL wipes the active SKU list",
    symptom: "The replenishment report shows zero active SKUs across every store since Tuesday morning.",
    hypothesis: "One blank row in the exclusion file makes NOT IN compare against NULL, which is never true, so every SKU disappears.",
    layer: "ui_output",
    beforeLabel: "Report query today: NOT IN (subquery)",
    afterLabel: "Fix: NOT EXISTS ignores the NULL row",
    beforeSql: `SELECT COUNT(*) AS active_skus
FROM (SELECT DISTINCT sku_code FROM sku_store_map) s
WHERE s.sku_code NOT IN (
  SELECT sku_code FROM sku_exclusions
)`,
    afterSql: `SELECT COUNT(*) AS active_skus
FROM (SELECT DISTINCT sku_code FROM sku_store_map) s
WHERE NOT EXISTS (
  SELECT 1 FROM sku_exclusions x
  WHERE x.sku_code = s.sku_code
)`,
    judge(before, after) {
      const b = num(col(before, 0, "active_skus"));
      const a = num(col(after, 0, "active_skus"));
      return {
        confirmed: b === 0 && a > 0,
        before: `NOT IN returns ${b} active SKUs because sku_exclusions holds a NULL.`,
        after: `NOT EXISTS returns ${a} active SKUs; only the discontinued item is excluded.`,
      };
    },
    draft: "Hi Priya,\n\nThe empty SKU list was a report bug, not missing data. A blank line in Tuesday's exclusion file was stored as an empty value, and the report filter treated it as excluding everything. Your inventory data is intact. We have shipped a corrected filter and the list shows your active SKUs again.\n\nSupply Chain Support Engineering",
    bug: {
      key: "RG-102",
      title: "Active SKU report uses NOT IN against a nullable column",
      team: "Reporting",
      priority: "Urgent",
      labels: ["sql-rca", "ui_output", "null-semantics"],
      body: "sku_exclusions.sku_code is nullable and the vendor file loaded one NULL. `x NOT IN (subquery containing NULL)` evaluates to NULL for every row. Replace with NOT EXISTS and add NOT NULL plus a loader check.",
    },
  },
  {
    id: "tz",
    key: "RG-103",
    title: "UTC day boundary fakes a forecast cliff",
    symptom: "Store 412 forecast dropped to zero for Saturday evening, and the category manager wants the model retrained.",
    hypothesis: "Sales are bucketed by UTC date, so Pacific evening sales slide into the next day and Saturday looks empty.",
    layer: "etl_mapping",
    beforeLabel: "Daily rollup today: date(event_ts) in UTC",
    afterLabel: "Fix: bucket by store local day from store_tz_calendar",
    beforeSql: `SELECT date(event_ts) AS sales_day_utc,
       COUNT(*) AS events,
       SUM(quantity) AS units
FROM upstream_raw_events
WHERE profile_id = ${P} AND store_code = 'ST-412'
GROUP BY sales_day_utc
ORDER BY sales_day_utc`,
    afterSql: `SELECT date(u.event_ts, printf('%+d hours', c.utc_offset_hours)) AS sales_day_local,
       c.tz_name,
       COUNT(*) AS events,
       SUM(u.quantity) AS units
FROM upstream_raw_events u
JOIN store_tz_calendar c ON c.store_code = u.store_code
WHERE u.profile_id = ${P} AND u.store_code = 'ST-412'
GROUP BY sales_day_local, c.tz_name
ORDER BY sales_day_local`,
    judge(before, after) {
      const first = after.rows.length ? String(col(after, 0, "sales_day_local")) : "";
      const moved = after.rows.length > 1 ? num(col(after, 0, "units")) : 0;
      return {
        confirmed: after.rows.length > before.rows.length && moved > 0,
        before: `UTC bucketing puts all ${sum(before, "units")} units on ${before.rows.length} day${before.rows.length === 1 ? "" : "s"}; the prior evening reads as zero.`,
        after: moved ? `Local bucketing moves ${moved} units back to ${first}, so the cliff is a clock artifact.` : "Local bucketing shows no shift for this store.",
      };
    },
    draft: "Hi Marcus,\n\nThe Saturday drop at store 412 is a time zone artifact, not lost demand. Our daily rollup counted Pacific evening sales on the next calendar day in UTC. Once sales are grouped by the store's own day, Saturday evening is back where it belongs. No retraining is needed; we are fixing the rollup.\n\nSupply Chain Support Engineering",
    bug: {
      key: "RG-103",
      title: "Daily sales rollup buckets by UTC instead of store local day",
      team: "Forecasting",
      priority: "High",
      labels: ["sql-rca", "etl_mapping", "timezone"],
      body: "date(event_ts) is evaluated in UTC. For ST-412 (America/Los_Angeles, UTC-8) every sale before 08:00 UTC belongs to the previous local day. Join store_tz_calendar and bucket with date(event_ts, offset) before features are built.",
    },
  },
  {
    id: "uom",
    key: "RG-104",
    title: "Cases reported as eaches in the dairy feed",
    symptom: "Store 221 dairy shows a fraction of the milk that arrived, and the store manager suspects shrink.",
    hypothesis: "The vendor feed sends dairy in cases while the catalog counts eaches, and no conversion runs, so units are 12 times too small.",
    layer: "upstream_data",
    beforeLabel: "Report today: units as received",
    afterLabel: "Proof: apply uom_conversions to feed units",
    beforeSql: `SELECT sku_code,
       COUNT(*) AS feed_rows,
       SUM(normalized_qty) AS units_reported
FROM etl_transformed_rows
WHERE profile_id = ${P} AND store_code = 'ST-221'
GROUP BY sku_code
ORDER BY sku_code`,
    afterSql: `SELECT e.sku_code, c.feed_uom, c.catalog_uom,
       SUM(e.normalized_qty) AS units_reported,
       SUM(e.normalized_qty *
           CASE WHEN c.feed_uom = 'CS' AND c.catalog_uom = 'EA'
                THEN c.each_per_case ELSE 1 END) AS units_in_eaches
FROM etl_transformed_rows e
JOIN uom_conversions c ON c.sku_code = e.sku_code
WHERE e.profile_id = ${P} AND e.store_code = 'ST-221'
GROUP BY e.sku_code, c.feed_uom, c.catalog_uom
ORDER BY e.sku_code`,
    judge(_before, after) {
      const off = after.rows.map((_r, i) => i).filter((i) => num(col(after, i, "units_in_eaches")) !== num(col(after, i, "units_reported")));
      const first = off[0];
      return {
        confirmed: off.length > 0,
        before: first !== undefined ? `${String(col(after, first, "sku_code"))} reports ${num(col(after, first, "units_reported"))} units, read as eaches.` : "Every SKU reports in its catalog unit.",
        after: first !== undefined ? `Feed unit is ${String(col(after, first, "feed_uom"))}; converted it is ${num(col(after, first, "units_in_eaches"))} eaches. No shrink.` : "No unit mismatch found.",
      };
    },
    draft: "Hi Lena,\n\nNo milk went missing at store 221. Your dairy vendor's file reports cases, while our catalog counts single units, so each case was recorded as one unit. We have asked the vendor to confirm the unit field and added a conversion so on hand counts match what you received.\n\nSupply Chain Support Engineering",
    bug: {
      key: "RG-104",
      title: "Dairy vendor feed sends CS while catalog expects EA; no conversion applied",
      team: "Vendor Integrations",
      priority: "Medium",
      labels: ["sql-rca", "upstream_data", "unit-of-measure"],
      body: "uom_conversions marks DAI-005 feed_uom = CS, catalog_uom = EA, 12 per case. Loader copies quantity unchanged. Reject or convert rows whose feed unit differs from the catalog unit and alert the vendor contact.",
    },
  },
  {
    id: "late",
    key: "RG-105",
    title: "Late feed partition, not a dashboard bug",
    symptom: "Store 305 hourly sales show a hole at 11:00, and the ticket asks engineering to fix the chart.",
    hypothesis: "The 11:00 upstream partition had not landed when the dashboard snapshot ran, so the chart is correct about the data it had.",
    layer: "upstream_data",
    beforeLabel: "Dashboard snapshot at 18:00: partitions it could see",
    afterLabel: "Proof: LAG() gap detection plus the late arrival time",
    beforeSql: `SELECT partition_hour, arrived_rows, arrived_at
FROM feed_partitions
WHERE store_code = 'ST-305'
  AND feed_date = '2026-12-06'
  AND arrived_at <= '2026-12-06 18:00:00'
ORDER BY partition_hour`,
    afterSql: `WITH landed AS (
  SELECT store_code, partition_hour,
         LAG(partition_hour) OVER (
           PARTITION BY store_code ORDER BY partition_hour
         ) AS prev_hour
  FROM feed_partitions
  WHERE feed_date = '2026-12-06'
    AND arrived_at <= '2026-12-06 18:00:00'
)
SELECT l.store_code, l.prev_hour, l.partition_hour,
       l.partition_hour - l.prev_hour - 1 AS missing_partitions,
       f.arrived_at AS late_arrival
FROM landed l
JOIN feed_partitions f
  ON f.store_code = l.store_code
 AND f.feed_date = '2026-12-06'
 AND f.partition_hour = l.prev_hour + 1
WHERE l.partition_hour - l.prev_hour > 1
ORDER BY l.store_code`,
    judge(before, after) {
      const late = after.rows.length ? String(col(after, 0, "late_arrival")) : "";
      return {
        confirmed: after.rows.length > 0,
        before: `Snapshot saw ${before.rows.length} of 12 hourly partitions for store 305.`,
        after: after.rows.length
          ? `LAG() finds the gap after hour ${num(col(after, 0, "prev_hour"))}; that partition landed at ${late}, six hours late.`
          : "No partition gap found.",
      };
    },
    draft: "Hi Sam,\n\nThe 11:00 gap for store 305 is real data timing, not a broken chart. That hour's sales file arrived from the point of sale feed shortly after midnight, six hours after the dashboard refreshed. The numbers are complete now. We have added a late partition alert so the dashboard flags a pending hour instead of showing a hole.\n\nSupply Chain Support Engineering",
    bug: {
      key: "RG-105",
      title: "Dashboard renders missing feed partitions as zero instead of pending",
      team: "Data Platform",
      priority: "Medium",
      labels: ["sql-rca", "upstream_data", "late-partition"],
      body: "ST-305 partition 11 arrived 2026-12-07 00:12. The 18:00 snapshot had no row for it. Add a LAG() gap check to the freshness monitor and render gaps as pending rather than zero. No chart code change required.",
    },
  },
];

export const DEFECT_BY_ID = Object.fromEntries(DEFECTS.map((d) => [d.id, d])) as Record<RcaDefect["id"], RcaDefect>;

/** Markdown export of the internal ticket. */
export function bugMarkdown(d: RcaDefect, j: Judgement | null): string {
  return [
    `# ${d.bug.key} ${d.bug.title}`,
    "",
    `Team: ${d.bug.team} · Priority: ${d.bug.priority} · Labels: ${d.bug.labels.join(", ")}`,
    `Attribution: ${ATTRIBUTION[d.layer]} · ${d.layer}`,
    "",
    d.bug.body,
    "",
    j ? `Before: ${j.before}\nAfter: ${j.after}` : "",
    "",
    "Proof query:",
    "```sql",
    d.afterSql,
    "```",
  ].join("\n");
}
