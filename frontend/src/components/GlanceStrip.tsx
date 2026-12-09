import { Check, ChevronDown, ChevronUp, Loader2, Play } from "lucide-react";
import { useState } from "react";
import { useApp } from "../lib/context";
import { GLANCE } from "../lib/glance";

const STORE_KEY = "rg-glance";

function readOpen(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) !== "hidden";
  } catch {
    return true;
  }
}

/**
 * At a glance: what the workspace solves, why the candidate fits this preset's
 * role, and one button that runs the signature check with a plain takeaway.
 */
export function GlanceStrip({ takeaway }: { takeaway: string | null }) {
  const { profile, demo, startDemo } = useApp();
  const [open, setOpen] = useState(readOpen);
  const g = GLANCE[profile];
  const running = demo !== null;

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(STORE_KEY, next ? "shown" : "hidden");
    } catch {
      /* ignore */
    }
  }

  return (
    <section className="glance" aria-labelledby="glance-title" data-testid="glance" data-open={open}>
      <div className="glance-head">
        <h2 id="glance-title" className="label">At a glance</h2>
        <button type="button" className="btn btn-ghost glance-toggle" aria-expanded={open} aria-controls="glance-body" onClick={toggle} data-testid="glance-toggle">
          {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          {open ? "Hide summary" : "Show summary"}
        </button>
      </div>
      <div id="glance-body" className="glance-body" hidden={!open}>
        <div className="glance-cell">
          <h3 className="label">What this solves</h3>
          <p className="mt-1.5 text-sm text-ink [text-wrap:pretty]" data-testid="glance-solves">{g.solves}</p>
        </div>
        <div className="glance-cell">
          <h3 className="label">Why Michael Hoang fits this role</h3>
          <ul className="m-0 mt-1.5 grid list-none gap-1 p-0 text-sm" data-testid="glance-proof">
            {g.proof.map((p) => (
              <li key={p.lead + p.rest} className="flex items-start gap-2">
                <Check width={14} height={14} className="mt-[3px] text-pass" aria-hidden />
                <span className="min-w-0 [text-wrap:pretty]">
                  <strong className="num font-semibold text-ink">{p.lead}</strong> <span className="text-ink-2">{p.rest}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="glance-cell">
          <h3 className="label">See it work</h3>
          <button type="button" className="btn btn-primary btn-wrap mt-1.5" onClick={() => startDemo(g.action.kind)} disabled={running} data-testid="glance-action">
            {running ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />}
            {running ? "Running the check" : g.action.label}
          </button>
          <p className={`mt-2 text-sm [text-wrap:pretty] ${takeaway ? "text-ink" : "text-ink-2"}`} role="status" aria-live="polite" data-testid="glance-takeaway">
            {takeaway ? <><strong className="font-semibold">Takeaway:</strong> {takeaway}</> : "One click runs the real check on sample data."}
          </p>
        </div>
      </div>
    </section>
  );
}
