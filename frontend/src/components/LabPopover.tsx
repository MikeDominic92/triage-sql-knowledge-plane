import { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/context";
import { MOD } from "../lib/keys";
import type { ReceiptsVerify } from "../lib/types";
import { useStateActions } from "./Footer";
import { IconClose, IconDownload, IconReset, IconUpload } from "./Icons";

export function LabPopover({ open, onClose, onEvals, onTest, onSql, onJump }: {
  open: boolean;
  onClose: () => void;
  onEvals: () => void;
  onTest: () => void;
  onSql: () => void;
  onJump: () => void;
}) {
  const { api, engine, dataVersion, select } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [chain, setChain] = useState<ReceiptsVerify | null>(null);
  const actions = useStateActions(() => {
    select("ticket", null);
    onClose();
  });

  useEffect(() => {
    if (!open) return;
    void api.verifyReceipts().then(setChain, () => setChain(null));
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("button")?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        document.querySelector<HTMLElement>("[data-testid='lab-toggle']")?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || document.querySelector("[data-testid='lab-toggle']")?.contains(t)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, api, dataVersion, onClose]);

  return (
    <>
      {open && (
        <div id="lab-popover" ref={ref} className="popover glass" role="dialog" aria-label="Lab and state" data-testid="lab-popover">
          <div className="popover-head">
            <p className="popover-title">Lab &amp; State</p>
            <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close Lab and State"><IconClose /></button>
          </div>
          <dl className="popover-facts">
            <div><dt>Engine</dt><dd className="mono">{engine ? `SQLite ${engine.version} · sql.js 1.17.0` : "loading"}</dd></div>
            <div><dt>Receipts</dt><dd className="mono" data-testid="lab-receipts">{chain ? `${chain.count} · ${chain.valid ? "chain verified" : "chain broken"}` : "checking"}</dd></div>
          </dl>
          <div className="popover-group">
            <button type="button" className="btn btn-block" onClick={onTest} data-testid="lab-test-ticket">Test a ticket</button>
            <button type="button" className="btn btn-block" onClick={onEvals} data-testid="lab-evals">Eval scorecard</button>
            <button type="button" className="btn btn-block" onClick={onSql}>Open SQL Drawer</button>
            <button type="button" className="btn btn-block" onClick={onJump}>Quick jump</button>
          </div>
          <div className="popover-group">
            <button type="button" className="btn btn-block" onClick={() => void actions.reset()} data-testid="lab-reset"><IconReset /> Reset Demo</button>
            <button type="button" className="btn btn-block" onClick={() => void actions.doExport()}><IconDownload /> Export State (.json)</button>
            <button type="button" className="btn btn-block" onClick={actions.pickImport}><IconUpload /> Import State (.json)</button>
          </div>
          <p className="popover-keys"><kbd>j</kbd> <kbd>k</kbd> navigate · <kbd>{MOD}</kbd>+<kbd>K</kbd> jump · <kbd>{MOD}</kbd>+<kbd>Enter</kbd> run SQL · <kbd>?</kbd> this panel</p>
        </div>
      )}
    </>
  );
}
