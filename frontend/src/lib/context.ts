import { createContext, useContext } from "react";
import type { Api } from "./api";
import type { Profile, ProfileId } from "./types";

export type ViewId = "triage" | "sql" | "ops" | "knowledge" | "architecture";
export const VIEW_IDS: ViewId[] = ["triage", "sql", "ops", "knowledge", "architecture"];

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
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppContext");
  return ctx;
}
