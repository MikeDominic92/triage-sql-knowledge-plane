import { MockEngine } from "./mockFallback";
import type {
  ApiMode, DecideResponse, Decision, EvalSummary, Health, KbBacklog, LintResult, ProfileId, ProfilesResponse,
  PromoteResponse, ReceiptsVerify, ResetResponse, SkillDraft, SqlBlocked, SqlPreset, SqlResult, Ticket, TriageRun,
  WeeklyOps,
} from "./types";

// Dual mode API client. Live mode talks to FastAPI under /api; static mode
// (VITE_STATIC_DEMO=true, `vite build --mode demo`, or an unreachable
// /api/health) answers every call from the deterministic in-browser engine.

export type SqlOutcome = { ok: true; result: SqlResult } | { ok: false; blocked: SqlBlocked };

export interface Api {
  mode: ApiMode;
  health(): Promise<Health>;
  profiles(): Promise<ProfilesResponse>;
  reset(): Promise<ResetResponse>;
  tickets(profile: ProfileId): Promise<{ profile_id: ProfileId; tickets: Ticket[] }>;
  triageRun(input: { ticket_id: number } | { profile_id: ProfileId; subject: string; body: string }): Promise<TriageRun>;
  decide(input: { triage_run_id: number | string; decision: Decision; edited_reply: string; reviewer: string }): Promise<DecideResponse>;
  verifyReceipts(profile?: ProfileId): Promise<ReceiptsVerify>;
  sqlPresets(profile: ProfileId): Promise<{ presets: SqlPreset[] }>;
  sqlQuery(profile: ProfileId, sql: string): Promise<SqlOutcome>;
  weekly(profile: ProfileId): Promise<WeeklyOps>;
  kbBacklog(profile: ProfileId): Promise<KbBacklog>;
  lint(draft: SkillDraft): Promise<LintResult>;
  promote(input: { profile_id: ProfileId; title: string; source_ticket_id?: number | null; defect_id?: string }): Promise<PromoteResponse>;
  evals(): Promise<EvalSummary>;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

async function http<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 8000);
  try {
    const res = await fetch(path, {
      ...init,
      signal: ctrl.signal,
      headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    });
    const type = res.headers.get("content-type") ?? "";
    const body: unknown = type.includes("application/json") ? await res.json() : await res.text();
    if (!res.ok) {
      const detail = typeof body === "object" && body && "detail" in body ? (body as { detail: unknown }).detail : body;
      throw new ApiError(res.status, typeof detail === "string" ? detail : JSON.stringify(detail), body);
    }
    if (!type.includes("application/json")) throw new ApiError(502, "Expected JSON from the API.");
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, data: unknown) => http<T>(path, { method: "POST", body: JSON.stringify(data) });
const q = (profile: ProfileId) => `?profile=${encodeURIComponent(profile)}`;

/** Pull a readable reason from FastAPI style 400 payloads ({detail: string | {reason}}). */
function blockedFrom(err: ApiError): SqlBlocked {
  const body = err.body as { detail?: unknown } | undefined;
  const detail = body?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as Record<string, unknown>;
    return {
      status: err.status,
      error: String(d.error ?? "sql_write_blocked"),
      reason: String(d.reason ?? d.message ?? err.message),
      blocked_keyword: typeof d.blocked_keyword === "string" ? d.blocked_keyword : undefined,
    };
  }
  const kw = /\b(DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|TRUNCATE|ATTACH|PRAGMA|REPLACE|COPY|GRANT|REVOKE|EXEC)\b/i.exec(err.message)?.[1];
  return { status: err.status, error: "sql_write_blocked", reason: err.message, blocked_keyword: kw?.toUpperCase() };
}

// Tolerant readers for live payloads: Track 1 may emit dicts where the UI
// expects arrays (by_category, wilson_ci_95) or omit optional collections.
type Loose = Record<string, unknown>;
const asPair = (v: unknown): [number, number] => {
  if (Array.isArray(v)) return [Number(v[0] ?? 0), Number(v[1] ?? 0)];
  if (v && typeof v === "object") {
    const o = v as Loose;
    return [Number(o.lower ?? o.low ?? 0), Number(o.upper ?? o.high ?? 0)];
  }
  return [0, 0];
};

export function normalizeEvals(raw: unknown): EvalSummary {
  const r = (raw ?? {}) as Loose;
  const cats = r.by_category;
  const list = Array.isArray(cats)
    ? cats
    : cats && typeof cats === "object"
      ? Object.entries(cats as Loose).map(([category, v]) => ({ category, ...(v as Loose) }))
      : [];
  return {
    total_cases: Number(r.total_cases ?? 0),
    passed_cases: Number(r.passed_cases ?? 0),
    route_accuracy: Number(r.route_accuracy ?? 0),
    sql_layer_accuracy: Number(r.sql_layer_accuracy ?? 0),
    never_answer_leak_rate: Number(r.never_answer_leak_rate ?? 0),
    ungrounded_citation_rate: Number(r.ungrounded_citation_rate ?? 0),
    brier_skill_score: Number(r.brier_skill_score ?? 0),
    wilson_ci_95: asPair(r.wilson_ci_95),
    by_category: (list as Loose[]).map((c) => ({
      category: String(c.category ?? c.name ?? "unknown"),
      total: Number(c.total ?? c.cases ?? 0),
      passed: Number(c.passed ?? c.passed_cases ?? 0),
      wilson_ci_95: c.wilson_ci_95 !== undefined ? asPair(c.wilson_ci_95) : undefined,
    })),
  };
}

export function normalizeWeekly(raw: unknown): WeeklyOps {
  const r = (raw ?? {}) as Loose & Partial<WeeklyOps>;
  return {
    zero_edit_rate: Number(r.zero_edit_rate ?? 0),
    reopened_count: Number(r.reopened_count ?? 0),
    total_tickets: Number(r.total_tickets ?? 0),
    avg_csat: Number(r.avg_csat ?? 0),
    grounded_coverage: Number(r.grounded_coverage ?? 0),
    golden_pass: r.golden_pass,
    weekly_series: ((Array.isArray(r.weekly_series) ? r.weekly_series : []) as unknown as Loose[]).map((w, i) => ({
      week: String(w.week ?? `W${i + 1}`),
      week_index: Number(w.week_index ?? i + 1),
      tickets: Number(w.tickets ?? w.total_tickets ?? 0),
      zero_edit_rate: Number(w.zero_edit_rate ?? 0),
      reopened: Number(w.reopened ?? w.reopened_count ?? 0),
      grounded_coverage: Number(w.grounded_coverage ?? 0),
    })),
    top_defects: Array.isArray(r.top_defects) ? r.top_defects : [],
  };
}

export function normalizeBacklog(raw: unknown): KbBacklog {
  const r = (raw ?? {}) as Partial<KbBacklog>;
  return {
    articles: Array.isArray(r.articles) ? r.articles : [],
    backlog: Array.isArray(r.backlog) ? r.backlog : [],
    skills: Array.isArray(r.skills) ? r.skills : [],
    release_manifests: Array.isArray(r.release_manifests) ? r.release_manifests.map((m) => ({ ...m, items: Array.isArray(m.items) ? m.items : [] })) : [],
  };
}

class LiveApi implements Api {
  mode: ApiMode = "live";
  health = () => http<Health>("/api/health", { timeoutMs: 2500 });
  profiles = () => http<ProfilesResponse>("/api/profiles");
  reset = () => post<ResetResponse>("/api/demo/reset", {});
  tickets = (p: ProfileId) => http<{ profile_id: ProfileId; tickets: Ticket[] }>(`/api/tickets${q(p)}`);
  triageRun = (input: Parameters<Api["triageRun"]>[0]) => post<TriageRun>("/api/triage/run", input);
  decide = (input: Parameters<Api["decide"]>[0]) => post<DecideResponse>("/api/triage/decide", input);
  verifyReceipts = async (p?: ProfileId) => {
    const verify = await http<ReceiptsVerify>("/api/receipts/verify");
    if (!p) return verify;
    try {
      const list = await http<ReceiptsVerify>(`/api/receipts${q(p)}`);
      return { ...verify, receipts: list.receipts ?? [] };
    } catch {
      return verify;
    }
  };
  sqlPresets = (p: ProfileId) => http<{ presets: SqlPreset[] }>(`/api/sql/presets${q(p)}`);
  sqlQuery = async (p: ProfileId, sql: string): Promise<SqlOutcome> => {
    try {
      return { ok: true, result: await post<SqlResult>("/api/sql/query", { profile_id: p, sql }) };
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) return { ok: false, blocked: blockedFrom(e) };
      throw e;
    }
  };
  weekly = async (p: ProfileId) => normalizeWeekly(await http<unknown>(`/api/ops/weekly${q(p)}`));
  kbBacklog = async (p: ProfileId) => normalizeBacklog(await http<unknown>(`/api/kb/backlog${q(p)}`));
  lint = (d: SkillDraft) => post<LintResult>("/api/skills/lint", d);
  promote = (input: Parameters<Api["promote"]>[0]) => post<PromoteResponse>("/api/kb/promote", input);
  evals = async () => normalizeEvals(await http<unknown>("/api/evals/latest"));
}

class StaticApi implements Api {
  mode: ApiMode = "static";
  private e = new MockEngine();
  health = () => this.e.health();
  profiles = () => this.e.profiles();
  reset = () => this.e.reset();
  tickets = (p: ProfileId) => this.e.tickets(p);
  triageRun = (i: Parameters<Api["triageRun"]>[0]) => this.e.triageRun(i);
  decide = (i: Parameters<Api["decide"]>[0]) => this.e.decide(i);
  verifyReceipts = (p?: ProfileId) => this.e.verifyReceipts(p);
  sqlPresets = (p: ProfileId) => this.e.sqlPresets(p);
  sqlQuery = (p: ProfileId, sql: string) => this.e.sqlQuery(p, sql);
  weekly = (p: ProfileId) => this.e.weekly(p);
  kbBacklog = (p: ProfileId) => this.e.kbBacklog(p);
  lint = (d: SkillDraft) => this.e.lint(d);
  promote = (i: Parameters<Api["promote"]>[0]) => this.e.promote(i);
  evals = () => this.e.evals();
}

export function isStaticBuild(): boolean {
  const env = import.meta.env;
  if (env.MODE === "demo" || env.VITE_STATIC_DEMO === "true") return true;
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo") === "static") return true;
  return false;
}

/** Resolve which backend to use. Never throws: any failure means static mode. */
export async function createApi(): Promise<Api> {
  if (isStaticBuild()) return new StaticApi();
  const live = new LiveApi();
  try {
    const h = await live.health();
    if (h && typeof h === "object" && "status" in h) return live;
  } catch {
    /* fall through to the in-browser engine */
  }
  return new StaticApi();
}
