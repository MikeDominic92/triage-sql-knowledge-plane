import { useEffect, useState } from "react";
import { CopyButton, Section, TraceRows } from "../components/parts";
import { useAsync } from "../hooks/useAsync";
import { downloadJson } from "../lib/clipboard";
import { useApp } from "../lib/context";
import { browserEngine } from "../lib/api";
import { LAYER_LABEL, layerKey, ROUTE_LABEL, shortHash, slaAge, timeShort } from "../lib/format";
import { focusLineageSql, listPresets } from "../lib/lineage";
import { ATTRIBUTION } from "../lib/rcaDefects";
import type { DecideResponse, Decision, ReceiptsVerify, Ticket } from "../lib/types";

const DECISION_WORD: Record<Decision, string> = { approve: "Approved", reject: "Rejected", escalate: "Escalated" };

export function TriageView() {
  const { api, profile, dataVersion, selection, openTestTicket } = useApp();
  const list = useAsync(() => api.tickets(profile), [api, profile, dataVersion]);
  const tickets = list.data ?? [];
  const ticket = tickets.find((t) => t.external_key === selection.ticket) ?? tickets[0] ?? null;

  return (
    <div className="chapter-body">
      <div className="ledger-summary">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Ticket ledger"><table className="ledger-table ticket-table" data-testid="ticket-table">
          <caption className="sr-only">Tickets in this edition</caption>
          <thead>
            <tr>
              <th scope="col">Ticket</th>
              <th scope="col">Route</th>
              <th scope="col" className="num">SLA age</th>
              <th scope="col">Decision</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => {
              const sla = slaAge(t.created_at, t.priority);
              return (
                <tr key={t.id} aria-current={t.external_key === ticket?.external_key ? "true" : undefined}>
                  <td className="mono">{t.external_key}</td>
                  <td>{t.latest_route ? ROUTE_LABEL[t.latest_route] : "Pending"}</td>
                  <td className={`num${sla.breached ? " breach" : ""}`}>{sla.label}{sla.breached && <span className="sr-only"> breached</span>}</td>
                  <td data-testid={`decision-${t.external_key}`}>{t.latest_decision ? DECISION_WORD[t.latest_decision] : "Open"}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <button type="button" className="btn" onClick={openTestTicket} data-testid="open-test-ticket">Test your own ticket</button>
      </div>
      {list.error && <div className="alert" role="alert">{list.error}</div>}
      {ticket && <TicketArticle key={`${profile}:${ticket.external_key}`} ticket={ticket} onDecided={list.reload} />}
    </div>
  );
}

function TicketArticle({ ticket, onDecided }: { ticket: Ticket; onDecided: () => void }) {
  const { api, profile, announce, openSql, mode, bump } = useApp();
  const run = useAsync(() => api.triageRun({ ticket_id: ticket.id }), [api, ticket.id]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<Decision | null>(null);
  const [result, setResult] = useState<DecideResponse | null>(null);
  const [chain, setChain] = useState<ReceiptsVerify | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!run.data) return;
    let cancelled = false;
    // A persisted decision restores the edited draft and its receipt after reload.
    void (async () => {
      const saved = mode === "browser" ? await browserEngine().decisionFor(ticket.external_key) : undefined;
      if (cancelled) return;
      setDraft(saved?.draft ?? run.data!.draft_reply);
      if (saved && saved.receipt_seq) {
        const v = await api.verifyReceipts();
        const r = v.receipts?.find((x) => x.seq_num === saved.receipt_seq);
        if (!cancelled && r) {
          setResult({ decision: saved.decision, receipt: r });
          setChain(v);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [run.data, ticket.external_key, api, mode]);

  const r = run.data;
  const layer = layerKey(r?.sql_layer_verdict ?? ticket.expected_layer);
  const sla = slaAge(ticket.created_at, ticket.priority);
  const edited = r ? draft.trim() !== r.draft_reply.trim() : false;

  async function decide(decision: Decision) {
    if (!r) return;
    setBusy(decision);
    setErr(null);
    try {
      const res = await api.decide({ triage_run_id: r.triage_run_id, decision, edited_reply: draft });
      setResult(res);
      setChain(await api.verifyReceipts());
      onDecided();
      bump();
      announce(`Decision ${decision} recorded with SHA-256 receipt ${res.receipt.seq_num}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function checkData() {
    const presets = listPresets(profile);
    const pick = layer === "upstream_data" ? presets.find((p) => p.id === "orphan") : layer === "etl_mapping" ? presets.find((p) => p.id === "dup") : undefined;
    openSql(pick?.sql ?? focusLineageSql(profile), pick ? `${pick.title} for ${ticket.external_key}` : `Lineage check for ${ticket.external_key}`);
  }

  const hypothesis = r
    ? r.route_decision === "never_answer"
      ? "The request asks for something support never hands out, so the only safe reply is a refusal with a pointer to the access process."
      : r.route_decision === "escalate"
        ? "This belongs to a named human queue; the draft is a holding note that promises nothing technical."
        : r.route_decision === "clarify"
          ? "There is not enough here to look anything up, so the draft asks for the store, team, or timestamp."
          : layer !== "none"
            ? `The symptom points at ${LAYER_LABEL[layer]}, so the reply cites the guide and the data check carries the proof.`
            : "A verified guide answers this directly, and every sentence in the draft carries its citation."
    : "";

  return (
    <article className="article" aria-labelledby="ticket-title" data-testid="ticket-article">
      <p className="article-meta">
        <span className="mono">{ticket.external_key}</span> · {ticket.channel} · {ticket.priority} priority · SLA age{" "}
        <span className={`mono${sla.breached ? " breach" : ""}`}>{sla.label}{sla.breached ? " breached" : ""}</span> · <span className="mono">{ticket.requester_email}</span>
      </p>
      <h3 id="ticket-title" className="article-title">{ticket.subject}</h3>
      {hypothesis && <p className="hypothesis" data-testid="ticket-hypothesis">{hypothesis}</p>}
      <div className="prose"><p>{ticket.body}</p></div>

      {r && (
        <p className="route-line" data-testid="ticket-route" data-route={r.route_decision}>
          Routed: <strong>{ROUTE_LABEL[r.route_decision]}</strong>
          {layer !== "none" && <> · attribution <strong>{ATTRIBUTION[layer]}</strong> <span className="mono">{layer}</span></>}
          {r.guard_flags.length > 0 && <> · flags <span className="mono">{r.guard_flags.join(", ")}</span></>}
        </p>
      )}

      <Section title="How this ticket was handled" dek="Five checks run in order before any reply exists.">
        {run.loading && !r && <p className="muted">Running the five checks.</p>}
        {r && <TraceRows steps={r.steps ?? []} />}
      </Section>

      <Section
        title="Customer reply draft"
        dek="Nothing is sent. A person approves, rejects, or escalates, and the decision is sealed in a hash chained receipt."
        actions={
          <>
            <button type="button" className="btn" onClick={checkData} data-testid="check-data">Check the Data</button>
            {r && <CopyButton text={() => draft} label="Copy reply" testId="copy-reply" />}
          </>
        }
      >
        {r && (
          <>
            <label htmlFor="draft-reply" className="field-label">Reply to {ticket.requester_email} {edited && <span className="muted">· edited</span>}</label>
            <textarea id="draft-reply" className="prose-input" rows={9} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} onChange={() => undefined} data-testid="draft-reply" />
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={() => void decide("approve")} disabled={!!busy} data-testid="approve">
                {busy === "approve" ? "Sealing receipt" : "Approve and seal receipt"}
              </button>
              <button type="button" className="btn" onClick={() => void decide("reject")} disabled={!!busy} data-testid="reject">Reject</button>
              <button type="button" className="btn" onClick={() => void decide("escalate")} disabled={!!busy} data-testid="escalate">Escalate</button>
            </div>
            {err && <div className="alert" role="alert">{err}</div>}
          </>
        )}
      </Section>

      {result && <ReceiptBlock result={result} chain={chain} ticket={ticket} />}

      {r && (
        <Section title="Sources" dek="Every claim sentence links to a verified guide.">
          {r.citations.length === 0 ? (
            <p className="muted">No sources: this reply makes no factual claims.</p>
          ) : (
            <ul className="sources">
              {r.citations.map((c) => (
                <li key={c.citation_key}>
                  <p className="source-title">{c.title} <span className="muted">· {c.freshness_status ?? "fresh"}</span></p>
                  <p className="source-key mono">{c.citation_key} · score {c.score.toFixed(2)}</p>
                  {c.snippet && <p className="source-snippet">{c.snippet}</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </article>
  );
}

export function ReceiptBlock({ result, chain, ticket, testPrefix = "" }: { result: DecideResponse; chain: ReceiptsVerify | null; ticket: Ticket | null; testPrefix?: string }) {
  const rc = result.receipt;
  return (
    <section className="receipt" aria-live="polite" data-testid={`${testPrefix}receipt`}>
      <div className="receipt-row">
        <p className="receipt-title">Receipt <span className="mono">{rc.seq_num}</span> · {result.decision} · <span className="mono">{timeShort(rc.created_at)}</span></p>
        {chain && <p className={`receipt-chain${chain.valid ? " ok" : " breach"}`} data-testid={`${testPrefix}chain`}>{chain.valid ? "Chain verified" : "Chain broken"} · <span className="mono">{chain.count}</span></p>}
      </div>
      <dl className="receipt-hashes">
        <div><dt>receipt_hash</dt><dd className="mono hash" data-testid={`${testPrefix}receipt-hash`}>{rc.receipt_hash}</dd></div>
        <div><dt>prev_hash</dt><dd className="mono hash">{shortHash(rc.prev_hash, 24)}</dd></div>
        <div><dt>payload_hash</dt><dd className="mono hash">{rc.payload_hash ? shortHash(rc.payload_hash, 24) : "server side"}</dd></div>
      </dl>
      <div className="toolbar">
        <p className="muted mono small">receipt_hash = sha256(prev_hash | payload_hash | created_at)</p>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => downloadJson(`resolvegraph-receipt-${rc.seq_num}.json`, { kind: "resolvegraph.receipt", ticket: ticket?.external_key ?? "test ticket", decision: result.decision, receipt: rc, chain })}
        >
          Export receipt JSON
        </button>
      </div>
    </section>
  );
}
