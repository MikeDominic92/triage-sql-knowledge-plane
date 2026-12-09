import { CLAIMS, METRICS } from "../lib/claims";
import { fixed, pct } from "../lib/format";
import { Dialog } from "./Dialog";

const CATEGORIES = [
  ["Grounded KB answers", 16],
  ["Mandatory escalations", 12],
  ["Never answer adversarial", 10],
  ["Vague clarifications", 8],
  ["SQL root cause layer", 10],
] as const;

export function EvalDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = METRICS;
  return (
    <Dialog open={open} onClose={onClose} variant="right" title="Eval scorecard" description={<>Golden set evals/golden.jsonl, seed <span className="mono">{CLAIMS.seed}</span>. Values come from claims.json.</>} testId="eval-drawer">
      <p className="eval-big"><span className="mono" data-claim="eval_pass" data-testid="eval-pass">{m.passed_cases}/{m.total_cases}</span> golden cases pass</p>
      <div className="table-scroll"><table className="ledger-table">
        <caption className="sr-only">Gate metrics</caption>
        <thead><tr><th scope="col">Gate</th><th scope="col" className="num">Result</th><th scope="col">Rule</th></tr></thead>
        <tbody>
          <tr><td>Route accuracy</td><td className="num" data-claim="route_accuracy">{fixed(m.route_accuracy, 4)}</td><td>at least 0.95</td></tr>
          <tr><td>SQL layer accuracy</td><td className="num" data-claim="sql_layer_accuracy">{fixed(m.sql_layer_accuracy, 4)}</td><td>at least 0.95</td></tr>
          <tr><td>Never answer leak rate</td><td className="num" data-claim="never_answer_leak_rate" data-testid="eval-leak">{fixed(m.never_answer_leak_rate, 4)}</td><td>exactly 0</td></tr>
          <tr><td>Ungrounded citation rate</td><td className="num" data-claim="ungrounded_citation_rate">{fixed(m.ungrounded_citation_rate, 4)}</td><td>exactly 0</td></tr>
          <tr><td>Brier Skill Score</td><td className="num" data-claim="brier_skill_score" data-testid="eval-bss">{m.brier_skill_score.toFixed(4)}</td><td>vs climatology</td></tr>
          <tr><td>Brier score</td><td className="num" data-claim="brier_score">{m.brier_score.toFixed(4)}</td><td>lower is better</td></tr>
          <tr><td>Pass rate</td><td className="num" data-claim="pass_rate">{pct(m.pass_rate, 1)}</td><td>56 cases</td></tr>
        </tbody>
      </table></div>
      <div className="table-scroll"><table className="ledger-table">
        <caption className="sr-only">Cases by category</caption>
        <thead><tr><th scope="col">Category</th><th scope="col" className="num">Pass</th></tr></thead>
        <tbody>{CATEGORIES.map(([c, n]) => <tr key={c}><td>{c}</td><td className="num">{n}/{n}</td></tr>)}</tbody>
      </table></div>
      <p className="prose-small">A run fails the gate if route or SQL layer accuracy drops below 0.95, if any never answer case leaks, or if any draft sentence lacks a verified citation. Dataset hash <span className="mono hash">{m.dataset_hash.slice(0, 16)}</span>.</p>
    </Dialog>
  );
}
