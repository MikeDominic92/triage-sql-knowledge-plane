export type Cell = string | number | null;

export interface TableInfo {
  name: string;
  rows: number;
  columns: Array<{ name: string; type: string }>;
}

export interface EngineInfo {
  version: string;
  tables: TableInfo[];
}

export type RunResult =
  | { kind: "rows"; columns: string[]; rows: Cell[][]; truncated: boolean; elapsed_ms: number }
  | { kind: "blocked"; reason: string; blocked_keyword?: string; code: string };

export type WorkerRequest =
  | { id: number; type: "info" }
  | { id: number; type: "run"; sql: string; maxRows: number };

export type WorkerResponse =
  | { id: number; ok: true; ready: true }
  | { id: number; ok: true; info: EngineInfo }
  | { id: number; ok: true; result: RunResult }
  | { id: number; ok: false; error: string };
