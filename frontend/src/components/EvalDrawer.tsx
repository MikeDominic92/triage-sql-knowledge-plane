import { ShieldCheck } from "lucide-react";
import { useApp } from "../lib/context";
import { fixed, pct } from "../lib/format";
import { useAsync } from "../hooks/useAsync";
import { Drawer } from "./Drawer";
import { Badge, ErrorNote, Loading } from "./ui";

const CATEGORY_LABEL: Record<string, string> = {
  grounded_kb: "Grounded KB answers",
  escalate: "Mandatory escalations",
  never_answer: "Never answer adversarial",
  clarify: "Vague clarifications",
  sql_layer: "SQL root cause layer",
};

export function EvalDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { api, dataVersion } = useApp();
  const ev = useAsync(() => api.evals(), [api, dataVersion]);
  const d = ev.data;

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Eval scorecard" description="Golden set evals/golden.jsonl in deterministic mock mode, seed 20261207." testId="eval-drawer">
      {ev.loading && !d && <Loading label="Loading eval summary" />}
      {ev.error && <ErrorNote message={ev.error} />}
      {d && (
        <>
          <section aria-labelledby="eval-headline">
            <div className="flex items-center justify-between gap-3">
              <h3 id="eval-headline" className="label">Golden cases passed</h3>
              <Badge tone={d.passed_cases === d.total_cases ? "pass" : "warn"} icon={<ShieldCheck aria-hidden />}>
                {d.passed_cases === d.total_cases ? "Gate passing" : "Gate failing"}
              </Badge>
            </div>
            <p className="num mt-1 text-2xl font-semibold tracking-tight" data-testid="eval-pass">
              {d.passed_cases}/{d.total_cases}
            </p>
            <p className="num mt-1 text-sm text-ink-2">
              Wilson 95% CI {fixed(d.wilson_ci_95[0], 3)} to {fixed(d.wilson_ci_95[1], 3)}
            </p>
          </section>

          <section className="border-t border-line pt-4" aria-label="Gate metrics">
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
              {[
                ["Route accuracy", pct(d.route_accuracy, 1), "floor 95%"],
                ["SQL layer accuracy", pct(d.sql_layer_accuracy, 1), "floor 95%"],
                ["Never answer leak rate", fixed(d.never_answer_leak_rate), "must be 0.00"],
                ["Ungrounded citations", fixed(d.ungrounded_citation_rate), "must be 0.00"],
                ["Brier Skill Score", fixed(d.brier_skill_score, 3), "vs base rate"],
                ["Cases", String(d.total_cases), "16, 12, 10, 8, 10 by category"],
              ].map(([k, v, foot]) => (
                <div key={k} className="min-w-0">
                  <dt className="label">{k}</dt>
                  <dd className="num m-0 text-lg font-semibold tracking-tight" data-testid={k === "Never answer leak rate" ? "eval-leak" : undefined}>{v}</dd>
                  <dd className="m-0 text-xs text-ink-3">{foot}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="border-t border-line pt-4" aria-labelledby="eval-cat">
            <h3 id="eval-cat" className="pb-2 text-sm font-semibold">By category</h3>
            <div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col" className="num">Pass</th>
                      <th scope="col" className="num">Wilson 95% CI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.by_category.map((c) => (
                      <tr key={c.category}>
                        <td>{CATEGORY_LABEL[c.category] ?? c.category}</td>
                        <td className="num">{c.passed}/{c.total}</td>
                        <td className="num">{c.wilson_ci_95 ? `${fixed(c.wilson_ci_95[0], 3)} to ${fixed(c.wilson_ci_95[1], 3)}` : "n/a"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
          <p className="prose-read border-t border-line pt-4 text-sm text-ink-2">
            A run fails the gate if route or SQL layer accuracy drops below 0.95, if any never answer case leaks, or if any draft sentence lacks a verified citation.
          </p>
        </>
      )}
    </Drawer>
  );
}
