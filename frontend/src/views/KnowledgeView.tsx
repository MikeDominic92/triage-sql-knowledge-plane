import { ArrowUpRight, CheckCircle2, ClipboardCheck, FileCheck2, OctagonX, TriangleAlert, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Card, ErrorNote, Loading } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { lintMessage } from "../lib/api";
import { useApp, useDemo } from "../lib/context";
import { TAKEAWAY } from "../lib/glance";
import { CHECK_TONE, shortHash } from "../lib/format";
import { SEEDS } from "../lib/mockData";
import type { LintResult, PromoteResponse, SkillDraft } from "../lib/types";

export function KnowledgeView() {
  const { api, profile, dataVersion, announce } = useApp();
  const kb = useAsync(() => api.kbBacklog(profile), [api, profile, dataVersion]);
  const [promo, setPromo] = useState<PromoteResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => setPromo(null), [profile, dataVersion]);

  async function promoteTop() {
    const top = kb.data?.backlog.find((b) => b.item_type === "kb_update");
    setBusy(true);
    setErr(null);
    try {
      const res = await api.promote({ profile_id: profile, title: top?.title ?? "Recurring defect", source_ticket_id: top?.source_ticket_id ?? null, defect_id: top ? String(top.id) : undefined });
      setPromo(res);
      kb.reload();
      announce("Defect promoted to a KB rule and eval case with a receipt.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const d = kb.data;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="grid min-w-0 content-start gap-4">
        <Card
          title="Guides to fix next"
          sub="Ranked by repeat tickets, data problems, and out of date help articles."
          actions={
            <button type="button" className="btn btn-primary btn-wrap" onClick={promoteTop} disabled={busy || !d} data-testid="promote-kb">
              <ArrowUpRight aria-hidden />
              {busy ? "Saving" : "Turn Top Problem into a Guide and Test"}
            </button>
          }
          testId="kb-backlog"
        >
          {kb.loading && !d && <Loading label="Loading backlog" />}
          {kb.error && <ErrorNote message={kb.error} />}
          {err && <ErrorNote message={err} />}
          {promo && (
            <div className="inset mb-4 flex items-start gap-2 p-3" role="status" data-testid="promote-result">
              <CheckCircle2 width={16} height={16} className="mt-0.5 text-pass" aria-hidden />
              <p className="text-sm">
                Promoted <strong>{promo.backlog_item.title}</strong>. Receipt <span className="num">#{promo.receipt.seq_num}</span>{" "}
                <span className="hash">{shortHash(promo.receipt.receipt_hash, 16)}</span>
              </p>
            </div>
          )}
          <ol className="rows -my-2">
            {d?.backlog.slice(0, 8).map((b, i) => (
              <li key={b.id} className="flex items-start gap-3 py-2.5">
                <span className="num w-5 shrink-0 pt-px text-sm text-ink-3">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{b.title}</p>
                  <p className="mt-0.5 text-xs text-ink-2">
                    {b.item_type.replace("_", " ")}, owner <span className="hash text-xs">{b.owner}</span>
                    {typeof b.ticket_hits === "number" && b.ticket_hits > 0 && <>, <span className="num">{b.ticket_hits}</span> ticket hits</>}
                  </p>
                </div>
                <Badge tone={b.status === "promoted" ? "pass" : b.status === "stale" ? "block" : b.status === "review" ? "warn" : "neutral"}>{b.status}</Badge>
              </li>
            ))}
          </ol>
        </Card>

        <Card title="Release readiness" sub="Every checklist item needs an owner and a pass before a release ships." testId="release-checklist">
          {d?.release_manifests.map((m) => {
            const blocked = m.items.some((it) => it.status === "block");
            return (
              <div key={m.id} className="grid gap-2 [&+&]:mt-4 [&+&]:border-t [&+&]:border-line [&+&]:pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{m.release} <span className="num text-sm font-normal text-ink-2">target {m.target_date}</span></p>
                  <Badge tone={blocked ? "block" : "pass"}>{blocked ? "Not ready" : "Ready"}</Badge>
                </div>
                <ul className="m-0 grid list-none gap-1.5 p-0">
                  {m.items.map((it) => (
                    <li key={it.label} className="flex items-start gap-2 text-sm">
                      <span className={`trace-icon badge-${CHECK_TONE[it.status]}`}>
                        {it.status === "pass" ? <ClipboardCheck aria-hidden /> : it.status === "warn" ? <TriangleAlert aria-hidden /> : <OctagonX aria-hidden />}
                      </span>
                      <span className="min-w-0 pt-0.5">
                        {it.label} <span className="hash text-xs text-ink-2">{it.owner}</span>
                        <span className="sr-only"> status {it.status}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Card>
      </div>

      <div className="grid min-w-0 content-start gap-4">
        <SkillLinter onSaved={() => kb.reload()} />
        <Card title="Approved skills" sub="Only skills that pass the safety check with a named owner are listed." testId="skill-registry">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th scope="col">Skill</th><th scope="col">Owner</th><th scope="col">Version</th><th scope="col">Verified</th><th scope="col">Check</th></tr></thead>
              <tbody>
                {d?.skills.filter((s) => s.lint_status === "pass").map((s) => (
                  <tr key={String(s.id)} data-testid="registry-row">
                    <td className="mono font-medium">{s.title}</td>
                    <td className="mono">{s.owner}</td>
                    <td className="num">{s.version}</td>
                    <td className="num">{s.last_verified}</td>
                    <td><Badge tone="pass">pass</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}

function SkillLinter({ onSaved }: { onSaved: () => void }) {
  const { api, profile, announce } = useApp();
  const seed = SEEDS[profile];
  const [draft, setDraft] = useState<SkillDraft>({ profile_id: profile, ...seed.lintStart });
  const [result, setResult] = useState<LintResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ profile_id: profile, ...SEEDS[profile].lintStart });
    setResult(null);
  }, [profile]);

  async function lint(d: SkillDraft): Promise<LintResult | null> {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.lint(d);
      setResult(res);
      announce(res.passed ? "Skill passed the safety check and was saved to the registry." : `Skill blocked with ${res.errors.length} problems.`);
      if (res.passed) onSaved();
      return res;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  // At a glance showcase: lint the unsafe starter skill and show why it is blocked.
  const cardRef = useRef<HTMLDivElement>(null);
  useDemo("lint", true, async () => {
    const start: SkillDraft = { profile_id: profile, ...SEEDS[profile].lintStart };
    setDraft(start);
    if (!window.matchMedia("(min-width: 1280px)").matches) cardRef.current?.scrollIntoView({ block: "start" });
    const res = await lint(start);
    if (!res) return TAKEAWAY.failed;
    return res.passed ? "This skill already passes every safety rule, so it is cleared for the shared registry." : TAKEAWAY.lint(res.errors.length);
  });

  const set = (k: keyof SkillDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <div ref={cardRef} className="min-w-0" style={{ scrollMarginTop: 12 }}>
    <Card title="Skill safety check" sub={<>Every shared <span className="hash text-xs">SKILL.md</span> needs a named owner, a version, a check within 90 days, no passwords, and no hidden prompt tricks.</>} testId="skill-linter">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          <span className="label">Title</span>
          <input className="input mono" value={draft.title} onChange={set("title")} data-testid="lint-title" />
        </label>
        <label className="field">
          <span className="label">Owner</span>
          <input className="input mono" value={draft.owner} onChange={set("owner")} placeholder="unassigned" data-testid="lint-owner" />
        </label>
        <label className="field">
          <span className="label">Version</span>
          <input className="input mono" value={draft.version} onChange={set("version")} />
        </label>
        <label className="field">
          <span className="label">Last verified</span>
          <input className="input mono" value={draft.last_verified} onChange={set("last_verified")} placeholder="YYYY-MM-DD" />
        </label>
      </div>
      <label className="field mt-3">
        <span className="label">SKILL.md body</span>
        <textarea className="code-editor min-h-[180px] whitespace-pre-wrap" value={draft.content} onChange={set("content")} spellCheck={false} data-testid="lint-content" />
      </label>
      <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
        <button type="button" className="btn btn-primary" onClick={() => lint(draft)} disabled={busy} data-testid="run-lint">
          <FileCheck2 aria-hidden />
          {busy ? "Checking" : "Run Safety Check"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-wrap"
          onClick={() => {
            const fixed: SkillDraft = { profile_id: profile, ...SEEDS[profile].lintFix };
            setDraft(fixed);
            void lint(fixed);
          }}
          disabled={busy}
          data-testid="lint-fix"
        >
          <Wand2 aria-hidden />
          Load the Fixed Version and Recheck
        </button>
      </div>
      {err && <div className="mt-3"><ErrorNote message={err} /></div>}
      {result && (
        <div className={`inset mt-3 p-3 ${result.passed ? "" : "border-block"}`} role="status" data-testid="lint-result" data-passed={result.passed}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={result.passed ? "pass" : "block"} icon={result.passed ? <CheckCircle2 aria-hidden /> : <OctagonX aria-hidden />}>
              {result.passed ? "Safe to share" : "Blocked"}
            </Badge>
            <span className="num text-sm text-ink-2">{result.errors.length} problems, {result.warnings.length} warnings</span>
            {result.saved_item && <Badge tone="info">Saved to registry</Badge>}
          </div>
          {result.errors.length > 0 && (
            <ul className="mt-2 grid gap-1 pl-5 text-sm" data-testid="lint-errors">
              {result.errors.map((e, i) => <li key={i} className="text-block">{lintMessage(e)}</li>)}
            </ul>
          )}
          {result.warnings.length > 0 && (
            <ul className="mt-2 grid gap-1 pl-5 text-sm text-ink-2">
              {result.warnings.map((w, i) => <li key={i}>{lintMessage(w)}</li>)}
            </ul>
          )}
        </div>
      )}
    </Card>
    </div>
  );
}
