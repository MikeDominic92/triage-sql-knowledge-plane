import { useEffect, useState } from "react";
import { CHAPTERS, useApp } from "../lib/context";
import { MOD } from "../lib/keys";
import { IconDrawer } from "./Icons";

export interface IndexItem {
  id: string;
  key: string;
  text: string;
  mark?: string;
}

function useWide() {
  const q = "(min-width: 900px)";
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

export function EditionIndex({ index, onOpenSql }: { index: { scope: string; label: string; items: IndexItem[] } | null; onOpenSql: () => void }) {
  const { chapter, setChapter, profile, selection, select } = useApp();
  const wide = useWide();
  const [openMobile, setOpenMobile] = useState(false);

  const list = index && (
    <ol className="qi-list" aria-label={index.label}>
      {index.items.map((it) => (
        <li key={it.id}>
          <button
            type="button"
            className="qi-item"
            aria-current={selection[index.scope] === it.id ? "true" : undefined}
            data-index-id={it.id}
            data-testid={`index-${it.id}`}
            onClick={() => {
              select(index.scope, it.id);
              if (!wide) document.getElementById("sheet")?.scrollIntoView({ block: "start" });
            }}
          >
            <span className="qi-key mono">{it.key}</span>
            <span className="qi-text">{it.text}</span>
            {it.mark && <span className="qi-mark">{it.mark === "approve" ? "approved" : it.mark === "reject" ? "rejected" : it.mark === "escalate" ? "escalated" : it.mark}</span>}
          </button>
        </li>
      ))}
    </ol>
  );

  return (
    <nav className="index" aria-label="Edition index" data-testid="edition-index">
      <ol className="chapters">
        {CHAPTERS.map((c, i) => (
          <li key={c.id}>
            <a
              href={`?profile=${profile}&chapter=${c.id}`}
              className="chapter-link"
              aria-current={chapter === c.id ? "page" : undefined}
              data-testid={`nav-${c.id}`}
              onClick={(e) => {
                e.preventDefault();
                setChapter(c.id);
              }}
            >
              <span className="chapter-n mono">{i + 1}</span>
              <span>{c.label}</span>
            </a>
          </li>
        ))}
      </ol>

      {index && index.items.length > 0 && (
        <div className="quick-index">
          {wide ? (
            <>
              <h2 className="index-label">{index.label}</h2>
              {list}
            </>
          ) : (
            <details open={openMobile} onToggle={(e) => setOpenMobile(e.currentTarget.open)}>
              <summary className="index-summary">{index.label} · <span className="mono">{index.items.length}</span></summary>
              {list}
            </details>
          )}
        </div>
      )}

      <div className="index-foot">
        <button type="button" className="btn btn-block" onClick={onOpenSql} data-testid="open-sql-drawer">
          <IconDrawer /> Open SQL Drawer
        </button>
        <p className="kbd-hints">
          <kbd>j</kbd> <kbd>k</kbd> navigate · <kbd>{MOD}</kbd>+<kbd>K</kbd> quick jump · <kbd>?</kbd> Lab &amp; Evals
        </p>
      </div>
    </nav>
  );
}
