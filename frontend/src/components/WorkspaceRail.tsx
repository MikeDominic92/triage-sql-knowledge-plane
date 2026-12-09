import { Popover } from "@base-ui/react/popover";
import { BookOpenCheck, Compass, Database, FlaskConical, Gauge, LineChart, ListChecks, Moon, Network, RotateCcw, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { useAsync } from "../hooks/useAsync";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useApp, type ViewId } from "../lib/context";
import { IS_MAC } from "../lib/keys";
import type { Theme } from "../lib/theme";
import { ProfileSwitcher } from "./ProfileSwitcher";

export const NAV: Array<{ id: ViewId; label: string; short: string; icon: ReactNode }> = [
  { id: "triage", label: "Triage Queue", short: "Triage", icon: <ListChecks aria-hidden /> },
  { id: "sql", label: "SQL Root-Cause Lab", short: "SQL Lab", icon: <Database aria-hidden /> },
  { id: "ops", label: "Weekly AI Ops", short: "AI Ops", icon: <LineChart aria-hidden /> },
  { id: "knowledge", label: "Knowledge Factory", short: "Knowledge", icon: <BookOpenCheck aria-hidden /> },
  { id: "architecture", label: "Architecture", short: "Architecture", icon: <Network aria-hidden /> },
];

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="7" fill="var(--action-solid)" />
      <circle cx="10" cy="11" r="2.6" fill="var(--ink-on-accent)" />
      <circle cx="22" cy="11" r="2.6" fill="var(--ink-on-accent)" />
      <circle cx="16" cy="22" r="2.6" fill="var(--ink-on-accent)" />
      <path d="M10 11 16 22 22 11M10 11h12" stroke="var(--ink-on-accent)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

interface LabProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onTour: () => void;
  onEvals: () => void;
  onReset: () => void;
  resetting: boolean;
}

export function WorkspaceRail({ theme, onTheme, lab }: { theme: Theme; onTheme: () => void; lab: LabProps }) {
  const { view, setView } = useApp();
  const night = theme === "dark";
  return (
    <aside className="rail" data-testid="workspace-rail" aria-label="Workspace">
      <a href="./" className="rail-brand flex min-h-11 min-w-11 items-center gap-2 rounded-md text-ink no-underline lg:min-h-8 lg:px-1" aria-label="ResolveGraph home">
        <BrandMark />
        <span className="hidden text-[0.9375rem] font-semibold tracking-tight md:inline">ResolveGraph</span>
      </a>
      <div className="rail-profile">
        <ProfileSwitcher />
      </div>
      <nav className="rail-nav" aria-label="Primary">
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            className="nav-item"
            aria-current={view === n.id ? "page" : undefined}
            onClick={() => setView(n.id)}
            data-testid={`tab-${n.id}`}
          >
            {n.icon}
            <span className="nav-full">{n.label}</span>
            <span className="nav-short">{n.short}</span>
          </button>
        ))}
      </nav>
      <div className="rail-tools">
        <LabPopover {...lab} />
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onTheme}
          aria-pressed={night}
          aria-label={night ? "Switch to light theme" : "Switch to dark theme"}
          title={night ? "Light theme" : "Dark theme"}
          data-testid="theme-toggle"
        >
          {night ? <Sun aria-hidden /> : <Moon aria-hidden />}
        </button>
      </div>
    </aside>
  );
}

const SHORTCUTS: Array<[string[], string]> = [
  [["j", "k"], "Next or previous ticket"],
  [["/"], "Search tickets"],
  [[IS_MAC ? "Cmd" : "Ctrl", "Enter"], "Run SQL"],
  [["?"], "Open this panel"],
];

function LabPopover({ open, onOpenChange, onTour, onEvals, onReset, resetting }: LabProps) {
  const { api, dataVersion } = useApp();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const ev = useAsync(() => (open ? api.evals() : Promise.resolve(null)), [api, dataVersion, open]);
  const live = api.mode === "live";
  const score = ev.data ? `${ev.data.passed_cases}/${ev.data.total_cases}` : "";

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger className="btn btn-ghost btn-icon lg:w-auto lg:flex-1 lg:justify-start lg:px-2" aria-label="Lab & Evals" data-testid="open-lab">
        <FlaskConical aria-hidden />
        <span className="hidden lg:inline">Lab &amp; Evals</span>
        <span className="kbd ml-auto hidden lg:inline-flex" aria-hidden>?</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="z-[60]" side={desktop ? "right" : "bottom"} align="end" sideOffset={desktop ? 14 : 6} collisionPadding={8}>
          <Popover.Popup className="pop" data-testid="lab-panel">
            <div className="pop-section">
              <Popover.Title className="text-sm font-semibold">Lab &amp; Evals</Popover.Title>
              <Popover.Description className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
                <span className={`inline-flex items-center gap-1.5 font-medium ${live ? "text-pass" : "text-ink-2"}`} data-testid="api-mode">
                  <span className="dot" aria-hidden />
                  {live ? "Live API" : "Browser Sandbox"}
                </span>
                <span>seed <span className="num">20261207</span></span>
              </Popover.Description>
            </div>
            <div className="pop-section grid gap-0.5 px-1.5 py-1.5">
              <button type="button" className="pop-item" onClick={() => { onOpenChange(false); onTour(); }} data-testid="open-tour">
                <Compass aria-hidden />
                <span className="flex-1">Guided tour</span>
                <span className="num text-xs text-ink-2">90s</span>
              </button>
              <button type="button" className="pop-item" onClick={() => { onOpenChange(false); onEvals(); }} data-testid="open-evals">
                <Gauge aria-hidden />
                <span className="flex-1">Eval suite</span>
                <span className="num text-xs font-semibold text-pass" data-testid="lab-eval-score">{score}</span>
              </button>
              <button type="button" className="pop-item" onClick={onReset} disabled={resetting} data-testid="reset-demo">
                <RotateCcw aria-hidden className={resetting ? "animate-spin" : ""} />
                <span className="flex-1">{resetting ? "Resetting workspace" : "Reset workspace"}</span>
              </button>
            </div>
            <div className="pop-section">
              <p className="label">Keyboard</p>
              <dl className="m-0 mt-1.5 grid gap-1.5 text-xs text-ink-2" data-testid="shortcut-hint">
                {SHORTCUTS.map(([keys, what]) => (
                  <div key={what} className="flex items-center justify-between gap-3">
                    <dt>{what}</dt>
                    <dd className="m-0 flex gap-1">{keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="pop-section text-xs text-ink-2">Synthetic data, RFC 2606 domains, no autonomous sends.</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
