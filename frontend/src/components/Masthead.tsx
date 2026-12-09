import { EVAL_GATE } from "../lib/claims";
import { useApp } from "../lib/context";
import { EDITIONS } from "../lib/editions";
import { PROFILES } from "../lib/seedData";
import type { Theme } from "../lib/theme";
import type { ProfileId } from "../lib/types";
import { IconMoon, IconSun } from "./Icons";

export function Masthead({ profile, onProfile, theme, onTheme, labOpen, onLab }: {
  profile: ProfileId;
  onProfile: (p: ProfileId) => void;
  theme: Theme;
  onTheme: () => void;
  labOpen: boolean;
  onLab: () => void;
}) {
  const { engine, engineError } = useApp();
  return (
    <header className="masthead" data-testid="masthead">
      <div className="mast-row">
        <h1 className="mast-title">ResolveGraph</h1>
        <div className="mast-tools">
          <button type="button" className="btn btn-icon" onClick={onTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} data-testid="theme-toggle">
            {theme === "dark" ? <IconSun /> : <IconMoon />}
          </button>
          <button type="button" className="btn btn-quiet" aria-expanded={labOpen} aria-controls="lab-popover" onClick={onLab} data-testid="lab-toggle">
            Lab &amp; State
          </button>
        </div>
      </div>
      <div className="dateline">
        <label className="dl-item dl-edition">
          <span>Edition:</span>
          <select value={profile} onChange={(e) => onProfile(e.target.value as ProfileId)} data-testid="edition-select">
            {PROFILES.map((p) => (
              <option key={p.id} value={p.id}>{EDITIONS[p.id].short}</option>
            ))}
          </select>
        </label>
        <span className="dl-sep" aria-hidden>·</span>
        <span className="dl-item" data-testid="engine-status" data-claim="sqlite_version">
          {engine ? `SQLite ${engine.version} Browser Engine` : engineError ? "SQLite engine failed to load" : "SQLite engine loading"}
        </span>
        <span className="dl-sep" aria-hidden>·</span>
        <span className="dl-item" data-claim="eval_pass">{EVAL_GATE} Eval Gate</span>
      </div>
      <div className="rule-double" aria-hidden />
    </header>
  );
}
