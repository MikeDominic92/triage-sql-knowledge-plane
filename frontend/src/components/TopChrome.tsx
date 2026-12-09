import { Compass, Gauge, Moon, RotateCcw, Sun } from "lucide-react";
import { useApp } from "../lib/context";
import type { Theme } from "../lib/theme";
import { ProfileSwitcher } from "./ProfileSwitcher";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="8" fill="var(--action-solid)" />
      <circle cx="10" cy="11" r="2.6" fill="var(--ink-on-accent)" />
      <circle cx="22" cy="11" r="2.6" fill="var(--ink-on-accent)" />
      <circle cx="16" cy="22" r="2.6" fill="var(--ink-on-accent)" />
      <path d="M10 11 16 22 22 11M10 11h12" stroke="var(--ink-on-accent)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function TopChrome({ theme, onTheme, onTour, onEvals, onReset, resetting }: {
  theme: Theme;
  onTheme: () => void;
  onTour: () => void;
  onEvals: () => void;
  onReset: () => void;
  resetting: boolean;
}) {
  const { api } = useApp();
  const live = api.mode === "live";
  const night = theme === "dark";

  return (
    <header className="app-header surface-chrome" data-testid="top-chrome">
      <div className="page flex flex-wrap items-center gap-x-3 gap-y-2 py-2 lg:h-[var(--header-h)] lg:flex-nowrap lg:py-0">
        <a href="./" className="flex min-h-11 min-w-0 items-center gap-2 rounded-md text-ink no-underline" aria-label="ResolveGraph home">
          <BrandMark />
          <span className="text-base font-semibold tracking-tight 2xs:text-lg">ResolveGraph</span>
        </a>
        <span
          className={`badge ${live ? "badge-pass" : "badge-neutral"} hidden sm:inline-flex lg:hidden xl:inline-flex`}
          title={live ? "Connected to the FastAPI backend" : "Deterministic in-browser engine; no backend attached"}
          data-testid="api-mode"
        >
          <span className="dot" aria-hidden />
          {live ? "Live API" : "Static preview"}
        </span>

        <div className="ml-auto flex items-center gap-2 lg:order-last">
          <button type="button" className="btn btn-secondary px-3" onClick={onEvals} data-testid="open-evals" aria-label="56/56 Evals scorecard">
            <Gauge aria-hidden />
            <span className="num hidden 2xs:inline">56/56</span>
            <span className="hidden lg:inline">Evals</span>
          </button>
          <button type="button" className="btn btn-secondary btn-icon lg:w-auto lg:px-3" onClick={onTour} data-testid="open-tour" aria-label="90s Tour guide">
            <Compass aria-hidden />
            <span className="hidden lg:inline">90s Tour</span>
          </button>
        </div>

        <div className="flex w-full min-w-0 items-center gap-2 lg:ml-4 lg:w-auto lg:flex-1">
          <div className="min-w-0 flex-1 lg:flex-none">
            <ProfileSwitcher />
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon xl:w-auto xl:px-3"
            onClick={onReset}
            disabled={resetting}
            data-testid="reset-demo"
            aria-label="Reset demo data"
          >
            <RotateCcw aria-hidden className={resetting ? "animate-spin" : ""} />
            <span className="hidden xl:inline">Reset Demo Data</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onTheme}
            aria-pressed={night}
            aria-label={night ? "Switch to day theme" : "Switch to night theme"}
            data-testid="theme-toggle"
          >
            {night ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </button>
        </div>
      </div>
    </header>
  );
}
