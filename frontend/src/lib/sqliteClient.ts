import { guardSql } from "./sqlGuard";
import type { Cell, EngineInfo, RunResult, WorkerRequest, WorkerResponse } from "./sqliteProtocol";

// Main thread client for the SQLite WASM worker.
// * every statement passes the read-only guard before it is posted
// * results are capped at 500 rows
// * each statement races a hard 2000 ms timer; on timeout the worker is
//   terminated and a clean, freshly seeded worker replaces it
// * statements are serialised so the timer only measures the statement itself

export const ROW_CAP = 500;
export const TIMEOUT_MS = 2000;

export type QueryOutcome =
  | { ok: true; columns: string[]; rows: Cell[][]; row_count: number; truncated: boolean; elapsed_ms: number }
  | { ok: false; kind: "blocked" | "timeout" | "error"; reason: string; blocked_keyword?: string };

type RequestBody = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, "id"> : never) : never;
type Pending = { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void };

class SqliteClient {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<number, Pending>();
  private seq = 1;
  private chain: Promise<unknown> = Promise.resolve();
  private infoCache: Promise<EngineInfo> | null = null;
  restarts = 0;

  private spawn(): Promise<void> {
    const worker = new Worker(new URL("../workers/sqlite.worker.ts", import.meta.url), { type: "module", name: "resolvegraph-sqlite" });
    this.worker = worker;
    this.ready = new Promise<void>((resolve, reject) => {
      const fail = (msg: string) => {
        reject(new Error(msg));
        for (const p of this.pending.values()) p.reject(new Error(msg));
        this.pending.clear();
      };
      worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        if (msg.id === 0 && msg.ok && "ready" in msg) {
          resolve();
          return;
        }
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          p.resolve(msg);
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        fail(`SQLite worker failed to start: ${e.message || "unknown error"}`);
      };
    });
    return this.ready;
  }

  private ensure(): Promise<void> {
    return this.ready ?? this.spawn();
  }

  private post(req: RequestBody): { id: number; done: Promise<WorkerResponse> } {
    const id = this.seq++;
    const done = new Promise<WorkerResponse>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.worker!.postMessage({ ...req, id } as WorkerRequest);
    return { id, done };
  }

  /** Boot the engine and confirm `SELECT sqlite_version()` answers. */
  info(): Promise<EngineInfo> {
    this.infoCache ??= (async () => {
      await this.ensure();
      const res = await this.post({ type: "info" }).done;
      if (!res.ok) throw new Error(res.error);
      if (!("info" in res)) throw new Error("SQLite worker returned no engine info.");
      return res.info;
    })();
    this.infoCache.catch(() => {
      this.infoCache = null;
    });
    return this.infoCache;
  }

  private restart(): void {
    this.worker?.terminate();
    for (const p of this.pending.values()) p.reject(new Error("terminated"));
    this.pending.clear();
    this.worker = null;
    this.ready = null;
    this.restarts += 1;
    void this.ensure().catch(() => undefined);
  }

  query(sql: string, opts: { maxRows?: number; timeoutMs?: number } = {}): Promise<QueryOutcome> {
    const guard = guardSql(sql);
    if (!guard.ok) return Promise.resolve({ ok: false, kind: "blocked", reason: guard.reason, blocked_keyword: guard.blocked_keyword });
    const maxRows = Math.min(opts.maxRows ?? ROW_CAP, ROW_CAP);
    const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
    const job = this.chain.then(() => this.execute(guard.statement, maxRows, timeoutMs));
    this.chain = job.catch(() => undefined);
    return job;
  }

  private async execute(statement: string, maxRows: number, timeoutMs: number): Promise<QueryOutcome> {
    try {
      await this.ensure();
    } catch (e) {
      return { ok: false, kind: "error", reason: e instanceof Error ? e.message : String(e) };
    }
    const { done } = this.post({ type: "run", sql: statement, maxRows });
    let timer: number | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = window.setTimeout(() => resolve("timeout"), timeoutMs);
    });
    try {
      const res = await Promise.race([done, timeout]);
      if (res === "timeout") {
        this.restart();
        return {
          ok: false, kind: "timeout",
          reason: `Stopped after ${timeoutMs.toLocaleString("en-US")} ms. The SQLite worker was terminated and a clean engine started from seed 20261207. Nothing was written.`,
        };
      }
      if (!res.ok) return { ok: false, kind: "error", reason: res.error };
      if (!("result" in res)) return { ok: false, kind: "error", reason: "Unexpected worker reply." };
      const r: RunResult = res.result;
      if (r.kind === "blocked") return { ok: false, kind: "blocked", reason: r.reason, blocked_keyword: r.blocked_keyword };
      return { ok: true, columns: r.columns, rows: r.rows, row_count: r.rows.length, truncated: r.truncated, elapsed_ms: r.elapsed_ms };
    } catch (e) {
      return { ok: false, kind: "error", reason: e instanceof Error ? e.message : String(e) };
    } finally {
      window.clearTimeout(timer);
    }
  }
}

export const sqlite = new SqliteClient();

/** Column lookup helper for result rows. */
export function col(result: { columns: string[]; rows: Cell[][] }, row: number, name: string): Cell {
  const i = result.columns.indexOf(name);
  return i < 0 ? null : (result.rows[row]?.[i] ?? null);
}

export function num(v: Cell): number {
  return typeof v === "number" ? v : v === null ? 0 : Number(v) || 0;
}
