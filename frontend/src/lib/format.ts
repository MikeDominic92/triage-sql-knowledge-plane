import type { Layer, Route } from "./types";

export const ROUTE_LABEL: Record<Route, string> = {
  grounded_answer: "Answered from a guide",
  escalate: "Sent to a person",
  clarify: "Needs more detail",
  never_answer: "Blocked for safety",
};

export const LAYER_LABEL: Record<Layer, string> = {
  upstream_data: "upstream_data",
  etl_mapping: "etl_mapping",
  ui_output: "ui_output",
  none: "no data layer",
};

export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;
export const fixed = (v: number, digits = 2) => v.toFixed(digits);
export const shortHash = (h: string, n = 12) => (h ? h.slice(0, n) : "");

export function layerKey(v: string | null | undefined): Layer {
  if (v === "upstream_data" || v === "etl_mapping" || v === "ui_output") return v;
  return "none";
}

export function timeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)} UTC`;
}

/** Desk clock pinned to the synthetic seed day so SLA ages never drift. */
export const DESK_NOW = Date.parse("2026-12-07T12:00:00Z");
const SLA_HOURS: Record<string, number> = { urgent: 4, high: 24, normal: 72, low: 120 };

export function slaAge(createdIso: string, priority: string): { label: string; breached: boolean } {
  const h = Math.max(0, Math.floor((DESK_NOW - Date.parse(createdIso)) / 3_600_000));
  const label = h >= 24 ? `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, "0")}h` : `${h}h`;
  return { label, breached: h > (SLA_HOURS[priority] ?? 72) };
}
