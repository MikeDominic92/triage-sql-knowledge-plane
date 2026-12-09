import { useEffect, useRef, useState } from "react";
import { downloadJson } from "../lib/clipboard";
import { useApp } from "../lib/context";
import { exportState, importState, onStorageStatus, resetDemo, SEED, storageStatus, validateImport } from "../lib/persistence";
import { IconDownload, IconReset, IconUpload } from "./Icons";

export function useStateActions(after?: () => void) {
  const { bump, announce } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  async function reset() {
    await resetDemo();
    after?.();
    bump();
    announce(`Demo reset to seed ${SEED}. Decisions, receipts, saved queries, and drafts cleared.`);
  }
  async function doExport() {
    const state = await exportState();
    downloadJson(`resolvegraph-state-${SEED}.json`, state);
    announce(`Exported ${state.stores.receipts.length} receipts and ${state.stores.queries.length} saved queries.`);
  }
  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const v = validateImport(parsed);
      if (!v.ok) {
        announce(`Import rejected: ${v.reason}`);
        return;
      }
      await importState(v.state);
      after?.();
      bump();
      announce(`Imported state: ${v.state.stores.receipts.length} receipts, ${v.state.stores.decisions.length} decisions.`);
    } catch {
      announce("Import rejected: the file is not valid JSON.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  const input = (
    <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void onFile(e.target.files?.[0])} data-testid="import-file" />
  );
    // One hidden file input lives in the footer; the Lab popover reuses it.
  const pickImport = () => (fileRef.current ?? document.querySelector<HTMLInputElement>("[data-testid='import-file']"))?.click();
  return { reset, doExport, pickImport, input };
}

export function Footer({ onReset }: { onReset: () => void }) {
  const { mode } = useApp();
  const actions = useStateActions(onReset);
  const [notice, setNotice] = useState(storageStatus());
  useEffect(() => onStorageStatus(() => setNotice(storageStatus())), []);
  return (
    <footer className="colophon" data-testid="footer">
      <div className="rule-double" aria-hidden />
      <p className="colophon-text" data-testid="honest-footer">
        {mode === "live"
          ? "Connected to the FastAPI backend for tickets and receipts · SQL still runs locally in your browser · synthetic seed 20261207."
          : <>Runs locally in your browser · synthetic seed <span className="mono" data-testid="seed-value">{SEED}</span> · state persists in this browser profile until reset or evicted · full FastAPI + PostgreSQL 16 stack in repo.</>}
      </p>
      {notice && <p className="colophon-notice" role="status">{notice}</p>}
      <div className="colophon-actions">
        <button type="button" className="btn" onClick={() => void actions.reset()} data-testid="reset-demo"><IconReset /> Reset Demo</button>
        <button type="button" className="btn" onClick={() => void actions.doExport()} data-testid="export-state"><IconDownload /> Export State (.json)</button>
        <button type="button" className="btn" onClick={actions.pickImport} data-testid="import-state"><IconUpload /> Import State (.json)</button>
        {actions.input}
      </div>
    </footer>
  );
}
