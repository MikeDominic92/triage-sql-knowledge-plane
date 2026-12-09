import { createContext, useContext, useEffect, useRef } from "react";
import type { Api } from "./api";
import type { Profile, ProfileId } from "./types";

export type ViewId = "triage" | "sql" | "ops" | "knowledge" | "architecture";
export const VIEW_IDS: ViewId[] = ["triage", "sql", "ops", "knowledge", "architecture"];

/** The one click showcase each preset runs from the At a glance strip. */
export type DemoKind = "sql" | "lint" | "blocked" | "answer";

export interface DemoRequest {
  kind: DemoKind;
  nonce: number;
}

export interface AppCtx {
  api: Api;
  profile: ProfileId;
  profileMeta: Profile | undefined;
  profiles: Profile[];
  setProfile: (p: ProfileId) => void;
  view: ViewId;
  setView: (v: ViewId) => void;
  /** Increments on Reset Demo Data and on any receipt minted, so views refetch. */
  dataVersion: number;
  bump: () => void;
  announce: (msg: string) => void;
  /** Pending showcase run, consumed by the view that owns it. */
  demo: DemoRequest | null;
  startDemo: (kind: DemoKind) => void;
  finishDemo: (nonce: number, takeaway: string) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppContext");
  return ctx;
}

/**
 * Run a pending showcase once its view has the data it needs. The runner
 * returns the plain English takeaway shown in the At a glance strip.
 */
export function useDemo(kind: DemoKind, ready: boolean, runner: () => Promise<string> | string) {
  const { demo, finishDemo } = useApp();
  const handled = useRef<number | null>(null);
  const run = useRef(runner);
  run.current = runner;
  useEffect(() => {
    if (!demo || demo.kind !== kind || !ready || handled.current === demo.nonce) return;
    handled.current = demo.nonce;
    const nonce = demo.nonce;
    void Promise.resolve(run.current()).then((text) => finishDemo(nonce, text));
  }, [demo, kind, ready, finishDemo]);
}
