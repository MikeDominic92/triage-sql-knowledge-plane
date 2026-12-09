import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../components/Dialog";
import { TraceRows } from "../components/parts";
import { useApp } from "../lib/context";
import { EDITIONS, type Starter } from "../lib/editions";
import { runPipeline } from "../lib/engine";
import { ROUTE_LABEL } from "../lib/format";
import type { DecideResponse, ReceiptsVerify, TriageRun } from "../lib/types";
import { ReceiptBlock } from "./TriageView";

const MAX_SUBJECT = 500;
const MAX_BODY = 8000;

export function TestTicketDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { api, profile, announce, bump } = useApp();
  const ed = EDITIONS[profile];
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [run, setRun] = useState<TriageRun | null>(null);
  const [draft, setDraft] = useState("");
  const [receipt, setReceipt] = useState<DecideResponse | null>(null);
  const [chain, setChain] = useState<ReceiptsVerify | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSubject("");
    setBody("");
    setRun(null);
    setReceipt(null);
  }, [profile]);

  // Live, side effect free preview: the same pure pipeline on every keystroke.
  const preview = useMemo(() => (subject.trim() || body.trim() ? runPipeline(profile, subject, body, "requester@northstar-demo.invalid") : null), [profile, subject, body]);

  function load(s: Starter) {
    setSubject(s.subject);
    setBody(s.body);
    setRun(null);
    setReceipt(null);
    setErr(null);
  }

  async function triage() {
    setErr(null);
    setReceipt(null);
    try {
      const r = await api.triageRun({ profile_id: profile, subject: subject.trim().slice(0, MAX_SUBJECT), body: body.trim().slice(0, MAX_BODY) });
      setRun(r);
      setDraft(r.draft_reply);
      announce(`Test ticket routed: ${ROUTE_LABEL[r.route_decision]}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function approve() {
    if (!run) return;
    setBusy(true);
    try {
      const res = await api.decide({ triage_run_id: run.triage_run_id, decision: "approve", edited_reply: draft });
      setReceipt(res);
      setChain(await api.verifyReceipts());
      bump();
      announce(`Receipt ${res.receipt.seq_num} sealed for the test ticket.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} variant="right" title="Test your own ticket" description={`${ed.short} edition. Nothing is sent; approving only seals a receipt.`} testId="test-ticket-drawer" initialFocus={subjectRef}>
      <div className="starters" role="group" aria-label="Starter tickets">
        {ed.starters.map((s) => (
          <button key={s.id} type="button" className="btn btn-quiet" onClick={() => load(s)} data-testid={`starter-${s.id}`}>{s.label}</button>
        ))}
      </div>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void triage();
        }}
      >
        <label className="field">
          <span className="field-label">Subject</span>
          <input ref={subjectRef} className="input" value={subject} maxLength={MAX_SUBJECT} autoComplete="off" onInput={(e) => setSubject(e.currentTarget.value.slice(0, MAX_SUBJECT))} onChange={() => undefined} data-testid="test-subject" />
        </label>
        <label className="field">
          <span className="field-label">Message</span>
          <textarea className="prose-input" rows={6} value={body} maxLength={MAX_BODY} autoComplete="off" onInput={(e) => setBody(e.currentTarget.value.slice(0, MAX_BODY))} onChange={() => undefined} data-testid="test-body" />
        </label>
        <p className="live-preview" aria-live="polite" data-testid="test-preview">
          {preview ? <>Live route: <strong>{ROUTE_LABEL[preview.route]}</strong>{preview.flags.length ? <> · <span className="mono">{preview.flags.join(", ")}</span></> : null}</> : "Type or pick a starter to see the route update live."}
        </p>
        <button type="submit" className="btn btn-primary" disabled={!subject.trim() && !body.trim()} data-testid="run-test-ticket">Run triage and draft</button>
      </form>
      {err && <div className="alert" role="alert">{err}</div>}
      {run && (
        <div className="test-result" data-testid="test-result">
          <p className="route-line" data-testid="test-route" data-route={run.route_decision}>Routed: <strong>{ROUTE_LABEL[run.route_decision]}</strong></p>
          <TraceRows steps={run.steps ?? []} testPrefix="test-step" />
          <label htmlFor="test-draft" className="field-label">Draft reply</label>
          <textarea id="test-draft" className="prose-input" rows={7} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} onChange={() => undefined} data-testid="test-draft" />
          {!receipt && <button type="button" className="btn btn-primary" onClick={() => void approve()} disabled={busy} data-testid="test-approve">{busy ? "Sealing receipt" : "Approve and seal receipt"}</button>}
          {receipt && <ReceiptBlock result={receipt} chain={chain} ticket={null} testPrefix="test-" />}
        </div>
      )}
    </Dialog>
  );
}
