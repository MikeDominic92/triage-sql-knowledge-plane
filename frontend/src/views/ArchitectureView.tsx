import { Section } from "../components/parts";
import { CLAIMS, METRICS } from "../lib/claims";
import { useApp } from "../lib/context";
import { fixed } from "../lib/format";

const PIPELINE: Array<{ name: string; does: string; holds: string }> = [
  { name: "Never answer guard", does: "Refuses credential requests, private record lookups, and prompt injection before retrieval or drafting.", holds: "Leak rate exactly 0.00 on 10 adversarial cases." },
  { name: "Escalation rules", does: "Sends billing, security, legal, and production cases to a named human queue with a holding note.", holds: "12 of 12 mandatory escalations route correctly." },
  { name: "Vague ticket clarifier", does: "Asks for the store, team, or timestamp instead of guessing.", holds: "8 of 8 vague cases ask first." },
  { name: "Hybrid retrieval", does: "Lexical plus vector retrieval over the help center; coverage under 0.60 goes to a person.", holds: "No draft below the coverage floor." },
  { name: "Citation check", does: "Every claim sentence carries a KB citation key or SQL proof row, or the draft is discarded.", holds: "Ungrounded citation rate exactly 0.00." },
  { name: "Human approval and receipts", does: "A person approves, rejects, or escalates; each decision appends a SHA-256 hash chained receipt.", holds: "Zero autonomous sends; verification fails on the first altered row." },
];

export function ArchitectureView() {
  const { engine, mode } = useApp();
  const m = METRICS;
  return (
    <div className="chapter-body">
      <Section title="What runs where" dek="This page is a static build. Everything you click runs inside this tab." testId="arch-where">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="What runs where">
        <table className="ledger-table">
          <thead><tr><th scope="col">Part</th><th scope="col">In this browser</th><th scope="col">In the repo</th></tr></thead>
          <tbody>
            <tr><td>SQL</td><td><span className="mono">{engine ? `SQLite ${engine.version}` : "SQLite"}</span> via <span className="mono">sql.js 1.17.0</span> in a module Web Worker; read-only guard, 500 row cap, 2000 ms terminate and respawn</td><td>FastAPI sandbox on SQLite (mode=ro) or PostgreSQL 16 (READ ONLY transaction)</td></tr>
            <tr><td>Triage</td><td>Deterministic five check pipeline, recomputed from ticket text</td><td>Same rules in <span className="mono">services/triage_pipeline.py</span></td></tr>
            <tr><td>State</td><td><span className="mono">localStorage</span> preferences and IndexedDB (<span className="mono">idb 8.0.4</span>, strict durability) for decisions, receipts, queries, drafts</td><td>Receipts table with the same hash formula</td></tr>
            <tr><td>Mode</td><td colSpan={2}>{mode === "live" ? "Live: tickets and receipts come from FastAPI under /api." : "Browser: no network calls after the page loads. Add ?backend=live with the FastAPI stack running to switch."}</td></tr>
          </tbody>
        </table>
        </div>
      </Section>

      <Section title="Tables loaded at boot" dek="Seeded from seed 20261207 inside the worker. Counts are read back from SQLite, not hard coded." testId="arch-tables">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Seeded tables">
          <table className="ledger-table">
            <thead><tr><th scope="col">Table</th><th scope="col" className="num">Rows</th><th scope="col">Columns</th></tr></thead>
            <tbody>
              {(engine?.tables ?? []).map((t) => (
                <tr key={t.name} data-testid={`table-${t.name}`}><td className="mono">{t.name}</td><td className="num">{t.rows}</td><td className="mono small">{t.columns.map((c) => c.name).join(", ")}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="The pipeline, in order" dek="Gates stop a ticket; nothing downstream of a stop runs.">
        <ol className="pipeline">
          {PIPELINE.map((p, i) => (
            <li key={p.name} className="trace-row">
              <div className="trace-main">
                <span className="trace-n mono">{i + 1}</span>
                <div>
                  <p className="trace-title">{p.name}</p>
                  <p className="trace-detail">{p.does}</p>
                </div>
              </div>
              <div className="trace-status trace-status-wide">{p.holds}</div>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Numbers this build is held to" dek={<>Read from <span className="mono">claims.json</span>, which CI checks against <span className="mono">evals/baseline.json</span>, the latest eval run, and the README.</>} testId="arch-claims">
        <table className="ledger-table">
          <thead><tr><th scope="col">Claim</th><th scope="col" className="num">Value</th></tr></thead>
          <tbody>
            <tr><td>Golden eval cases passing</td><td className="num" data-claim="eval_pass">{m.passed_cases}/{m.total_cases}</td></tr>
            <tr><td>Route accuracy</td><td className="num" data-claim="route_accuracy">{fixed(m.route_accuracy, 4)}</td></tr>
            <tr><td>SQL layer accuracy</td><td className="num" data-claim="sql_layer_accuracy">{fixed(m.sql_layer_accuracy, 4)}</td></tr>
            <tr><td>Never answer leak rate</td><td className="num" data-claim="never_answer_leak_rate">{fixed(m.never_answer_leak_rate, 4)}</td></tr>
            <tr><td>Ungrounded citation rate</td><td className="num" data-claim="ungrounded_citation_rate">{fixed(m.ungrounded_citation_rate, 4)}</td></tr>
            <tr><td>Brier Skill Score</td><td className="num" data-claim="brier_skill_score">{m.brier_skill_score.toFixed(4)}</td></tr>
            <tr><td>Planted SQL RCA defects</td><td className="num" data-claim="planted_rca_defects">{CLAIMS.engine.planted_rca_defects}</td></tr>
          </tbody>
        </table>
      </Section>

      <Section title="Practitioner record behind the skills edition" dek="Verified facts from the author's own support knowledge work.">
        <ul className="facts">
          <li><span className="mono" data-claim="kb_pages">{CLAIMS.proof.kb_pages}</span> page knowledge base written for both human readers and agents</li>
          <li><span className="mono" data-claim="curated_skills">{CLAIMS.proof.curated_skills}</span> curated, owned skills</li>
          <li><span className="mono" data-claim="safety_hooks">{CLAIMS.proof.safety_hooks}</span> safety hooks guarding agent actions</li>
        </ul>
      </Section>
    </div>
  );
}
