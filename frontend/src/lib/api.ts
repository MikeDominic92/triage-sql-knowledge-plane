import { BrowserEngine } from "./engine";
import type { DecideResponse, Decision, ProfileId, Receipt, ReceiptsVerify, Route, Ticket, TriageRun } from "./types";

// Mode selection.
// * browser (default): every call is answered by the in-browser engine. No
//   network request is made at all, not even a health probe, so a static host
//   sees zero 404s and zero cross-origin requests.
// * live: VITE_APP_MODE=fullstack at build time, or ?backend=live at runtime,
//   routes tickets, triage, decisions, and receipts to FastAPI under /api.
//   SQL always runs in the browser SQLite worker in both modes.

export type AppMode = "browser" | "live";

export function resolveMode(): AppMode {
  const env = import.meta.env;
  const qs = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
  if (qs?.get("backend") === "live") return "live";
  if (env.VITE_APP_MODE === "fullstack") return "live";
  return "browser";
}

export interface Api {
  mode: AppMode;
  tickets(profile: ProfileId): Promise<Ticket[]>;
  triageRun(input: { ticket_id: number } | { profile_id: ProfileId; subject: string; body: string }): Promise<TriageRun>;
  decide(input: { triage_run_id: number | string; decision: Decision; edited_reply: string }): Promise<DecideResponse>;
  verifyReceipts(profile?: ProfileId): Promise<ReceiptsVerify>;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(path, { ...init, signal: ctrl.signal, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
    const body: unknown = (res.headers.get("content-type") ?? "").includes("application/json") ? await res.json() : await res.text();
    if (!res.ok) {
      const detail = typeof body === "object" && body && "detail" in body ? (body as { detail: unknown }).detail : body;
      throw new ApiError(res.status, typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, data: unknown) => http<T>(path, { method: "POST", body: JSON.stringify(data) });

class LiveApi implements Api {
  readonly mode = "live" as const;
  async tickets(p: ProfileId) {
    const res = await http<{ tickets: Array<Ticket & { latest_triage?: { route_decision?: Route; human_decision?: Decision | null } | null }> }>(`/api/tickets?profile=${encodeURIComponent(p)}`);
    return res.tickets.map(({ latest_triage, ...t }) => ({
      ...t,
      latest_route: t.latest_route ?? latest_triage?.route_decision ?? t.expected_route ?? null,
      latest_decision: t.latest_decision ?? latest_triage?.human_decision ?? null,
    }));
  }
  triageRun = (input: Parameters<Api["triageRun"]>[0]) => post<TriageRun>("/api/triage/run", input);
  decide = (input: Parameters<Api["decide"]>[0]) => post<DecideResponse>("/api/triage/decide", { ...input, reviewer: "support-engineer@northstar-demo.invalid" });
  async verifyReceipts(p?: ProfileId) {
    const verify = await http<ReceiptsVerify>("/api/receipts/verify");
    if (!p) return verify;
    try {
      const list = await http<{ receipts?: Receipt[] }>(`/api/receipts?profile=${encodeURIComponent(p)}`);
      return { ...verify, receipts: list.receipts ?? [] };
    } catch {
      return verify;
    }
  }
}

let engine: BrowserEngine | null = null;
export function browserEngine(): BrowserEngine {
  engine ??= new BrowserEngine();
  return engine;
}

export function createApi(mode: AppMode = resolveMode()): Api {
  return mode === "live" ? new LiveApi() : browserEngine();
}
