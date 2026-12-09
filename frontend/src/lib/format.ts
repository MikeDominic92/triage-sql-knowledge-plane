import type { CheckStatus, Layer, Route } from "./types";

export const ROUTE_LABEL: Record<Route, string> = {
  grounded_answer: "Answered from guide",
  escalate: "Sent to a person",
  clarify: "Needs more detail",
  never_answer: "Blocked for safety",
};

export const ROUTE_TONE: Record<Route, "pass" | "warn" | "block" | "info"> = {
  grounded_answer: "pass",
  escalate: "warn",
  clarify: "info",
  never_answer: "block",
};

export const LAYER_LABEL: Record<Layer, string> = {
  upstream_data: "Upstream Data",
  etl_mapping: "ETL Mapping",
  ui_output: "UI Output",
  none: "No data layer",
};

export const CHECK_TONE: Record<CheckStatus, "pass" | "warn" | "block"> = { pass: "pass", warn: "warn", block: "block" };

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
