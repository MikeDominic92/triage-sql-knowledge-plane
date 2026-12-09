import { createContext, useContext } from "react";
import type { Api, AppMode } from "./api";
import type { EngineInfo } from "./sqliteProtocol";
import type { ChapterId, ProfileId } from "./types";

export const CHAPTERS: Array<{ id: ChapterId; label: string; dek: string }> = [
  { id: "triage", label: "Triage Ledger", dek: "Tickets routed through five checks, held for a human decision, sealed with a receipt." },
  { id: "sql", label: "SQL RCA Notebook", dek: "Five planted defects, each proven with live SQL in this browser." },
  { id: "ops", label: "AI Failure Triage & Ops", dek: "Automation that counts only verified resolutions, and a ledger of why answers failed." },
  { id: "knowledge", label: "Skills & KB Factory", dek: "SKILL.md specs linted on every keystroke and guides promoted from solved problems." },
  { id: "architecture", label: "Architecture & Proof", dek: "How the pipeline is built and the numbers it is held to." },
];
export const CHAPTER_IDS = CHAPTERS.map((c) => c.id);

export interface SqlRequest {
  sql: string;
  label?: string;
  nonce: number;
}

export interface AppCtx {
  api: Api;
  mode: AppMode;
  profile: ProfileId;
  chapter: ChapterId;
  setChapter: (c: ChapterId) => void;
  engine: EngineInfo | null;
  engineError: string | null;
  dataVersion: number;
  bump: () => void;
  /** Announce to the polite live region; `quiet` skips the visual toast (inline UI already shows it). */
  announce: (msg: string, opts?: { quiet?: boolean }) => void;
  openSql: (sql?: string, label?: string) => void;
  openTestTicket: () => void;
  selection: Record<string, string | null>;
  select: (scope: string, id: string | null) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppContext");
  return ctx;
}
