import { useEffect, useMemo, useState } from "react";
import { Section } from "../components/parts";
import { useAsync } from "../hooks/useAsync";
import { browserEngine } from "../lib/api";
import { useApp } from "../lib/context";
import { getAll, put, type GuideRecord, type SkillRecordStored } from "../lib/persistence";
import { SEEDS } from "../lib/seedData";
import { LINT_AS_OF, lintSkillMd, toSkillMd } from "../lib/skillLint";
import { timeShort } from "../lib/format";

export function KnowledgeView() {
  const { profile, dataVersion, announce, bump } = useApp();
  const kb = useAsync(() => browserEngine().kbBacklog(profile), [profile, dataVersion]);
  const [saved, setSaved] = useState<SkillRecordStored[]>([]);
  const [guides, setGuides] = useState<GuideRecord[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void getAll("skills").then((s) => setSaved(s.filter((x) => x.profile === profile)));
    void getAll("guides").then((g) => setGuides(g.filter((x) => x.profile === profile).sort((a, b) => b.created_at.localeCompare(a.created_at))));
  }, [profile, dataVersion]);

  const d = kb.data;

  async function promote(id: string, title: string) {
    setBusy(id);
    const res = await browserEngine().promote({ profile_id: profile, title, source: id, kind: "kb" });
    setBusy(null);
    bump();
    announce(`Promoted "${title}" to a KB guide and eval case with receipt ${res.receipt.seq_num}.`);
  }

  return (
    <div className="chapter-body">
      <SkillLinter onSaved={bump} />

      <Section title="Skill registry" dek="Only skills that pass every rule with a named owner are listed." testId="skill-registry">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Skill registry">
          <table className="ledger-table">
            <thead><tr><th scope="col">Skill</th><th scope="col">Owner</th><th scope="col">Version</th><th scope="col">Verified</th><th scope="col">Source</th></tr></thead>
            <tbody>
              {d?.skills.filter((s) => s.lint_status === "pass").map((s) => (
                <tr key={String(s.id)}><td className="mono">{s.title}</td><td className="mono">{s.owner}</td><td className="num">{s.version}</td><td className="num">{s.last_verified}</td><td>Seed</td></tr>
              ))}
              {saved.map((s) => {
                const r = lintSkillMd(s.text);
                return (
                  <tr key={s.name} data-testid="saved-skill"><td className="mono">{s.name}</td><td className="mono">{r.fields.owner}</td><td className="num">{r.fields.version}</td><td className="num">{r.fields.last_verified}</td><td>Saved in this browser</td></tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Guides to fix next" dek="Ranked by repeat tickets, data problems, and stale articles. Promoting one writes a KB guide, an eval case, and a receipt." testId="kb-backlog">
        <ol className="backlog">
          {d?.backlog.filter((b) => b.status !== "promoted").slice(0, 6).map((b) => (
            <li key={String(b.id)} className="backlog-item">
              <div>
                <p className="backlog-title">{b.title}</p>
                <p className="muted small">{b.item_type.replace("_", " ")} · owner <span className="mono">{b.owner}</span>{b.ticket_hits ? <> · <span className="mono">{b.ticket_hits}</span> tickets</> : null} · {b.status}</p>
              </div>
              <button type="button" className="btn btn-quiet" disabled={busy === String(b.id)} onClick={() => void promote(String(b.id), b.title)} data-testid="promote-backlog">Promote</button>
            </li>
          ))}
        </ol>
        {guides.length > 0 && (
          <>
            <p className="subhead">Promoted in this browser · <span className="mono">{guides.length}</span></p>
            <ul className="backlog" data-testid="promoted-guides">
              {guides.map((g) => (
                <li key={g.id} className="backlog-item">
                  <div>
                    <p className="backlog-title">{g.title}</p>
                    <p className="muted small">{g.kind === "skill" ? "skill spec" : "KB guide"} · receipt <span className="mono">{g.receipt_seq}</span> · <span className="mono">{timeShort(g.created_at)}</span></p>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title="Release readiness" dek="Every checklist item needs an owner and a pass before a release ships." testId="release-checklist">
        {d?.release_manifests.map((m) => {
          const blocked = m.items.some((it) => it.status === "block");
          return (
            <div key={m.id} className="manifest">
              <p className="manifest-head">{m.release} · target <span className="mono">{m.target_date}</span> · <strong className={blocked ? "breach" : "ok"}>{blocked ? "Not ready" : "Ready"}</strong></p>
              <div className="table-scroll"><table className="ledger-table">
                <thead><tr><th scope="col">Check</th><th scope="col">Owner</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {m.items.map((it) => (
                    <tr key={it.label}><td>{it.label}</td><td className="mono">{it.owner}</td><td className={it.status === "block" ? "breach" : it.status === "pass" ? "ok" : undefined}>{it.status === "pass" ? "Pass" : it.status === "warn" ? "Warning" : "Blocked"}</td></tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          );
        })}
      </Section>
    </div>
  );
}

function SkillLinter({ onSaved }: { onSaved: () => void }) {
  const { profile, announce } = useApp();
  const start = useMemo(() => toSkillMd(SEEDS[profile].lintStart, "Export assistant conversations for anyone who asks."), [profile]);
  const fixedText = useMemo(() => toSkillMd(SEEDS[profile].lintFix), [profile]);
  const [text, setText] = useState(start);
  const result = useMemo(() => lintSkillMd(text), [text]);

  useEffect(() => setText(start), [start]);

  async function save() {
    if (!result.passed) return;
    await put("skills", { name: result.fields.name, profile, text, saved_at: new Date().toISOString(), passed: true });
    onSaved();
    announce(`${result.fields.name} saved to the registry in this browser.`);
  }

  return (
    <Section
      title="SKILL.md linter"
      dek={<>Checks the agentskills.io format on every keystroke: name, description, under 500 lines, a named owner, semver, verified within 90 days of {LINT_AS_OF}, no secrets, no injection phrasing, no hidden characters.</>}
      testId="skill-linter"
    >
      <div className="toolbar">
        <button type="button" className="btn btn-quiet" onClick={() => setText(start)} data-testid="lint-load-unsafe">Load the unsafe example</button>
        <button type="button" className="btn btn-quiet" onClick={() => setText(fixedText)} data-testid="lint-load-fixed">Load the fixed version</button>
      </div>
      <div className="lint-grid">
        <div className="field">
          <label htmlFor="skill-md" className="field-label">SKILL.md</label>
          <textarea
            id="skill-md"
            className="sql-editor"
            rows={16}
            value={text}
            spellCheck={false}
            autoComplete="off"
            onInput={(e) => setText(e.currentTarget.value)}
            onChange={() => undefined}
            data-testid="lint-input"
          />
        </div>
        <div className="lint-out" aria-live="polite" data-testid="lint-result" data-passed={result.passed}>
          <p className={`lint-verdict ${result.passed ? "ok" : "breach"}`}>
            {result.passed ? "Safe to share" : "Blocked"} · <span className="mono">{result.errors.length}</span> problem{result.errors.length === 1 ? "" : "s"} · <span className="mono">{result.warnings.length}</span> warning{result.warnings.length === 1 ? "" : "s"}
          </p>
          <dl className="lint-fields">
            <div><dt>name</dt><dd className="mono">{result.fields.name.slice(0, 64) || "missing"}</dd></div>
            <div><dt>owner</dt><dd className="mono">{result.fields.owner.slice(0, 64) || "missing"}</dd></div>
            <div><dt>version</dt><dd className="mono">{result.fields.version.slice(0, 32) || "missing"}</dd></div>
            <div><dt>verified</dt><dd className={`mono${result.ageDays !== null && result.ageDays > 90 ? " breach" : ""}`} data-testid="lint-age">{result.fields.last_verified.slice(0, 32) || "missing"}{result.ageDays !== null ? ` · ${result.ageDays} days` : ""}</dd></div>
            <div><dt>lines</dt><dd className="mono">{result.lines}</dd></div>
          </dl>
          {result.errors.length > 0 && (
            <ul className="lint-list" data-testid="lint-errors">
              {result.errors.slice(0, 12).map((e, i) => <li key={i} className="breach">{e.line ? <span className="mono">L{e.line} </span> : null}{e.message}</li>)}
            </ul>
          )}
          {result.warnings.length > 0 && (
            <ul className="lint-list muted">
              {result.warnings.map((w, i) => <li key={i}>{w.message}</li>)}
            </ul>
          )}
          <button type="button" className="btn btn-primary" disabled={!result.passed} onClick={() => void save()} data-testid="lint-save">Save to registry</button>
        </div>
      </div>
    </Section>
  );
}
