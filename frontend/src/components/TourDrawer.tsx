import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { useApp, type ViewId } from "../lib/context";
import { Drawer } from "./Drawer";

interface Step { id: string; window: string; title: string; body: string; view?: ViewId; evals?: boolean; cta: string }

const STEPS: Step[] = [
  { id: "profile", window: "0 to 20s", title: "Switch the company preset", body: "Pick a preset from the workspace switcher. Tickets, SQL presets, KB articles, skills, and metrics reload from one engine with zero code forks.", view: "triage", cta: "Open Triage Queue" },
  { id: "sql", window: "20 to 45s", title: "Prove the root cause layer", body: "Run the three layer CTE reconciliation, then fire the DROP TABLE test to watch the read only sandbox refuse it with HTTP 400.", view: "sql", cta: "Open SQL Lab" },
  { id: "approve", window: "45 to 60s", title: "Approve a cited reply", body: "Review the five step trace, open Inspect in SQL for the root cause, then Approve and Record Receipt to mint a SHA-256 hash chained entry. Nothing is sent automatically.", view: "triage", cta: "Open Approval Desk" },
  { id: "factory", window: "60 to 70s", title: "Close the weekly loop", body: "Check zero edit rate and reopens, then promote a recurring defect into a KB rule and an eval case, or lint an unsafe skill.", view: "knowledge", cta: "Open Knowledge Factory" },
  { id: "evals", window: "70 to 90s", title: "Show the statistical gate", body: "Open the eval scorecard: 56 of 56 golden cases, 0.00 leak rate, Brier Skill Score, and Wilson 95% intervals.", evals: true, cta: "Open Eval Scorecard" },
  { id: "arch", window: "Whiteboard", title: "Walk the architecture", body: "Click each pipeline node for its module, invariant, and latency budget, and download the diagram as SVG.", view: "architecture", cta: "Open Architecture" },
];

export function TourDrawer({ open, onOpenChange, onOpenEvals }: { open: boolean; onOpenChange: (o: boolean) => void; onOpenEvals: () => void }) {
  const { setView } = useApp();
  const [done, setDone] = useState<Record<string, boolean>>({});
  const count = STEPS.filter((s) => done[s.id]).length;

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="90 second guided tour" description={`${count} of ${STEPS.length} steps checked. Each step opens the view it describes.`} testId="tour-drawer">
      <ol className="rows -mt-2">
        {STEPS.map((s, i) => (
          <li key={s.id} className="py-3.5">
            <div className="flex items-start gap-3">
              <button
                type="button"
                role="checkbox"
                aria-checked={!!done[s.id]}
                aria-label={`Mark step ${i + 1} done`}
                onClick={() => setDone((d) => ({ ...d, [s.id]: !d[s.id] }))}
                className={`btn btn-icon ${done[s.id] ? "btn-primary" : "btn-secondary"}`}
              >
                {done[s.id] ? <Check aria-hidden /> : <span className="num text-sm">{i + 1}</span>}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">{s.title}</h3>
                  <span className="num shrink-0 text-xs text-ink-2">{s.window}</span>
                </div>
                <p className="prose-read mt-1 text-sm text-ink-2">{s.body}</p>
                <button
                  type="button"
                  className="btn btn-secondary mt-2.5"
                  onClick={() => {
                    setDone((d) => ({ ...d, [s.id]: true }));
                    onOpenChange(false);
                    if (s.evals) onOpenEvals();
                    else if (s.view) setView(s.view);
                  }}
                >
                  {s.cta}
                  <ArrowRight aria-hidden />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Drawer>
  );
}
