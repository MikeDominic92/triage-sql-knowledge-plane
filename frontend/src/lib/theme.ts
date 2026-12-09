import { readLocal, writeLocal } from "./persistence";

export type Theme = "light" | "dark";

export function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyTheme(t: Theme, persist = true): void {
  document.documentElement.dataset.theme = t;
  if (persist) writeLocal({ theme: t });
}

export function hasStoredTheme(): boolean {
  return !!readLocal().theme;
}
