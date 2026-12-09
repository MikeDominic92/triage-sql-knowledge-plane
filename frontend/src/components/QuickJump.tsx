import { useMemo, useRef, useState } from "react";
import { CHAPTERS } from "../lib/context";
import { DEFECTS } from "../lib/rcaDefects";
import type { Ticket } from "../lib/types";
import { Dialog } from "./Dialog";

export interface JumpAction {
  kind: "chapter" | "ticket" | "defect" | "action";
  id: string;
  label: string;
  hint: string;
}

const ACTIONS: JumpAction[] = [
  { kind: "action", id: "sql", label: "Open SQL Drawer", hint: "action" },
  { kind: "action", id: "test", label: "Test a ticket", hint: "action" },
  { kind: "action", id: "evals", label: "Eval scorecard", hint: "action" },
  { kind: "action", id: "lab", label: "Lab & State", hint: "action" },
];

export function QuickJump({ open, onClose, tickets, onAction }: { open: boolean; onClose: () => void; tickets: Ticket[]; onAction: (a: JumpAction) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const all = useMemo<JumpAction[]>(
    () => [
      ...CHAPTERS.map((c) => ({ kind: "chapter" as const, id: c.id, label: c.label, hint: "chapter" })),
      ...DEFECTS.map((d) => ({ kind: "defect" as const, id: d.id, label: `${d.key} ${d.title}`, hint: "defect" })),
      ...tickets.map((t) => ({ kind: "ticket" as const, id: t.external_key, label: `${t.external_key} ${t.subject}`, hint: "ticket" })),
      ...ACTIONS,
    ],
    [tickets],
  );
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((a) => words.every((w) => `${a.label} ${a.hint}`.toLowerCase().includes(w))).slice(0, 12);
  }, [all, q]);
  const cur = Math.min(active, Math.max(0, results.length - 1));

  return (
    <Dialog open={open} onClose={() => { setQ(""); onClose(); }} title="Quick jump" variant="palette" testId="quick-jump" initialFocus={inputRef}>
      <label className="sr-only" htmlFor="jump-input">Search chapters, tickets, defects, and actions</label>
      <input
        id="jump-input"
        ref={inputRef}
        className="input"
        value={q}
        autoComplete="off"
        spellCheck={false}
        placeholder="Type a ticket key, defect, or chapter"
        role="combobox"
        aria-expanded="true"
        aria-controls="jump-list"
        aria-activedescendant={results[cur] ? `jump-${results[cur]!.kind}-${results[cur]!.id}` : undefined}
        onInput={(e) => { setQ(e.currentTarget.value); setActive(0); }}
        onChange={() => undefined}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter" && results[cur]) { e.preventDefault(); setQ(""); onAction(results[cur]!); }
        }}
        data-testid="jump-input"
      />
      <ul id="jump-list" role="listbox" aria-label="Results" className="jump-list">
        {results.map((r, i) => (
          <li
            key={`${r.kind}-${r.id}`}
            id={`jump-${r.kind}-${r.id}`}
            role="option"
            aria-selected={i === cur}
            className="jump-item"
            onPointerMove={() => setActive(i)}
            onClick={() => { setQ(""); onAction(r); }}
          >
            <span className="jump-label">{r.label}</span>
            <span className="jump-hint">{r.hint}</span>
          </li>
        ))}
        {results.length === 0 && <li className="jump-empty" role="option" aria-selected="false" aria-disabled="true">No match.</li>}
      </ul>
    </Dialog>
  );
}
