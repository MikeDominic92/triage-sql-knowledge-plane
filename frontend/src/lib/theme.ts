export type Theme = "light" | "dark";
const KEY = "rg-theme";

export function readTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === "dark" ? "dark" : "light";
}

export function applyTheme(t: Theme, persist = true): void {
  document.documentElement.dataset.theme = t;
  if (persist) {
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* storage may be blocked; the toggle still works for this session */
    }
  }
}

export function hasStoredTheme(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark";
  } catch {
    return false;
  }
}
