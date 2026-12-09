import { ArrowUpRight, CheckCircle2, FileText, Link2, Search, ShieldCheck, ThumbsDown, UserCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Card, ErrorNote, LayerBadge, Loading, RouteBadge, StepIcon } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { useApp } from "../lib/context";
import { fixed, layerKey, ROUTE_LABEL, shortHash, timeShort } from "../lib/format";
import { COVERAGE_FLOOR } from "../lib/mockFallback";
import type { DecideResponse, Decision, PipelineStep, ReceiptsVerify, Route, Ticket, TriageRun } from "../lib/types";

const FILTERS: Array<{ id: "all" | Route; label: string }> = [
  { id: "all", label: "All" },
  { id: "grounded_answer", label: "Grounded" },
  { id: "escalate", label: "Escalate" },
  { id: "clarify", label: "Clarify" },
  { id: "never_answer", label: "Never answer" },
];

const ticketRoute = (t: Ticket): Route | undefined => t.latest_route ?? t.expected_route;

/** Derive a 5 step trace when the live API returns only the contract fields. */
function deriveSteps(run: TriageRun): PipelineStep[] {
  const r = run.route_decision;
  const flags = run.guard_flags.join(", ").replaceAll("_", " ");
  const guardStop = r === "never_answer";
  const escStop = r === "escalate";
  const clarifyStop = r === "clarify";
  const low = run.coverage_score < COVERAGE_FLOOR;
  return [
    { step: 1, key: "guard", title: "Never answer, PII and injection guard", status: guardStop ? "stop" : "pass", detail: guardStop ? `Blocked: ${flags || "policy match"}.` : "No credential, private record, or injection pattern." },
    { step: 2, key: "escalation", title: "Escalation rules", status: guardStop ? "skip" : escStop && !low ? "stop" : "pass", detail: escStop ? `Mandatory escalation${flags ? `: ${flags}` : ""}.` : "No escalation trigger." },
    { step: 3, key: "clarify", title: "Vague ticket clarifier", status: guardStop || escStop ? "skip" : clarifyStop ? "stop" : "pass", detail: clarifyStop ? "Missing identifiers or timestamps." : "Enough context to retrieve." },
    { step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: r === "grounded_answer" ? "pass" : low && escStop ? "stop" : "skip", detail: `Coverage ${fixed(run.coverage_score)} against the ${fixed(COVERAGE_FLOOR)} floor.` },
    { step: 5, key: "citation", title: "Citation check", status: r === "grounded_answer" ? "pass" : "skip", detail: r === "grounded_answer" ? `${run.citations.length} verified citation keys.` : "No grounded claims to verify." },
  ];
}

export function TriageView() {
  const { api, profile, dataVersion, announce } = useApp();
  const list = useAsync(() => api.tickets(profile), [api, profile, dataVersion]);
  const [filter, setFilter] = useState<"all" | Route>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);

  const tickets = useMemo(() => list.data?.tickets ?? [], [list.data]);
  useEffect(() => {
    if (!tickets.length) return;
    if (selected === null || !tickets.some((t) => t.id === selected)) setSelected(tickets[0]!.id);
  }, [tickets, selected]);
  useEffect(() => {
    setSelected(null);
    setFilter("all");
    setQuery("");
  }, [profile]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tickets.length };
    for (const t of tickets) {
      const r = ticketRoute(t);
      if (r) c[r] = (c[r] ?? 0) + 1;
    }
    return c;
  }, [tickets]);

  const visible = tickets.filter((t) => {
    if (filter !== "all" && ticketRoute(t) !== filter) return false;
    const q = query.trim().toLowerCase();
    return !q || `${t.external_key} ${t.subject} ${t.body}`.toLowerCase().includes(q);
  });

  const ticket = tickets.find((t) => t.id === selected) ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
      <section className="card flex min-w-0 flex-col" aria-labelledby="rail-title">
        <div className="card-head">
          <div>
            <h2 id="rail-title" className="card-title">Triage queue</h2>
            <p className="card-sub num">{tickets.length} synthetic tickets across 4 weeks</p>
          </div>
        </div>
        <div className="grid gap-3 px-4 pt-3">
          <label className="relative block">
            <span className="sr-only">Search tickets</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" width={16} height={16} aria-hidden />
            <input className="input pl-9" type="search" placeholder="Search key, subject, or body" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2 pb-1" role="group" aria-label="Filter by route">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
                <span className="num">{counts[f.id] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 max-h-[340px] overflow-y-auto px-2 pb-3 lg:max-h-[calc(100dvh+-260px)]" data-testid="ticket-rail">
          {list.loading && !list.data && <Loading label="Loading tickets" />}
          {list.error && <ErrorNote message={list.error} />}
          <ul className="m-0 grid list-none gap-1 p-0">
            {visible.map((t) => {
              const r = ticketRoute(t);
              return (
                <li key={t.id}>
                  <button type="button" className="row-button" aria-current={t.id === selected} onClick={() => setSelected(t.id)} data-testid="ticket-row">
                    <span className="flex items-center justify-between gap-2">
                      <span className="hash text-xs text-ink-2">{t.external_key}</span>
                      <span className="flex items-center gap-1.5">
                        {t.latest_decision && <Badge tone="neutral">{t.latest_decision}</Badge>}
                        {r && <span className="text-xs font-semibold text-ink-2">{ROUTE_LABEL[r]}</span>}
                      </span>
                    </span>
                    <span className="mt-1 block text-sm font-semibold leading-snug text-ink">{t.subject}</span>
                    <span className="mt-0.5 block text-xs text-ink-3">
                      <span className="capitalize">{t.priority}</span> priority, {t.channel}, week <span className="num">{t.week_index}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {!list.loading && visible.length === 0 && <li className="px-3 py-6 text-sm text-ink-2">No tickets match this filter.</li>}
          </ul>
        </div>
      </section>

      {ticket ? <EvidencePanel key={`${profile}:${ticket.id}`} ticket={ticket} onDecided={(d) => {
        list.setData((prev) => prev && { ...prev, tickets: prev.tickets.map((t) => (t.id === ticket.id ? { ...t, latest_decision: d } : t)) });
        announce(`Decision ${d} recorded with a SHA-256 receipt.`);
      }} /> : <Card title="Evidence and approval desk"><Loading label="Select a ticket" /></Card>}
    </div>
  );
}

function EvidencePanel({ ticket, onDecided }: { ticket: Ticket; onDecided: (d: Decision) => void }) {
  const { api, profile } = useApp();
  const run = useAsync(() => api.triageRun({ ticket_id: ticket.id }), [api, ticket.id]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<Decision | null>(null);
  const [result, setResult] = useState<DecideResponse | null>(null);
  const [chain, setChain] = useState<ReceiptsVerify | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (run.data) setDraft(run.data.draft_reply);
  }, [run.data]);

  const r = run.data;
  const steps = r ? (r.steps?.length ? r.steps : deriveSteps(r)) : [];
  const edited = r ? draft.trim() !== r.draft_reply.trim() : false;

  async function decide(decision: Decision) {
    if (!r) return;
    setBusy(decision);
    setErr(null);
    try {
      const res = await api.decide({ triage_run_id: r.triage_run_id, decision, edited_reply: draft, reviewer: "support-engineer@northstar-demo.invalid" });
      setResult(res);
      setChain(await api.verifyReceipts(profile));
      onDecided(decision);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
      <div className="grid min-w-0 content-start gap-4">
        <Card
          title={ticket.subject}
          sub={<span><span className="hash">{ticket.external_key}</span> from <span className="hash">{ticket.requester_email}</span></span>}
          actions={r && <RouteBadge route={r.route_decision} />}
          testId="ticket-detail"
        >
          <p className="prose-read whitespace-pre-line">{ticket.body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="neutral"><span className="capitalize">{ticket.priority}</span> priority</Badge>
            <Badge tone="neutral">{ticket.channel}</Badge>
            {r?.sql_layer_verdict && <LayerBadge layer={layerKey(r.sql_layer_verdict)} />}
          </div>
        </Card>

        <Card title="Draft reply" sub="Editable. Nothing leaves this desk until a human approves, and approval only records a receipt." actions={r && <Badge tone={edited ? "warn" : "pass"}>{edited ? "Edited" : "Zero edit"}</Badge>}>
          {run.loading && !r && <Loading label="Running the five step pipeline" />}
          {run.error && <ErrorNote message={run.error} />}
          {r && (
            <>
              <label className="sr-only" htmlFor="draft-reply">Draft reply</label>
              <textarea id="draft-reply" className="textarea prose-read min-h-[200px]" value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="draft-reply" />
              <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
                <button type="button" className="btn btn-primary btn-wrap" onClick={() => decide("approve")} disabled={!!busy} data-testid="approve-receipt">
                  <UserCheck aria-hidden />
                  {busy === "approve" ? "Recording receipt" : "Approve and Record Receipt"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => decide("reject")} disabled={!!busy} data-testid="reject">
                  <ThumbsDown aria-hidden />
                  Reject
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => decide("escalate")} disabled={!!busy} data-testid="escalate">
                  <ArrowUpRight aria-hidden />
                  Escalate
                </button>
              </div>
              {err && <div className="mt-3"><ErrorNote message={err} /></div>}
            </>
          )}
        </Card>

        {result && (
          <section className="card" aria-live="polite" data-testid="receipt-card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Audit receipt <span className="num">#{result.receipt.seq_num}</span></h2>
                <p className="card-sub">Decision <strong className="text-ink">{result.decision}</strong>, recorded {timeShort(result.receipt.created_at)}. External send: none.</p>
              </div>
              {chain && (
                <Badge tone={chain.valid ? "pass" : "block"} icon={<ShieldCheck aria-hidden />} testId="chain-badge">
                  {chain.valid ? "Chain verified" : "Chain broken"} <span className="num">{chain.count}</span>
                </Badge>
              )}
            </div>
            <div className="card-body grid gap-2">
              <div className="inset p-3">
                <div className="label">receipt_hash (SHA-256)</div>
                <div className="hash mt-1" data-testid="receipt-hash">{result.receipt.receipt_hash}</div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="inset p-3">
                  <div className="label">prev_hash</div>
                  <div className="hash mt-1">{shortHash(result.receipt.prev_hash, 16)}</div>
                </div>
                <div className="inset p-3">
                  <div className="label">payload_hash</div>
                  <div className="hash mt-1">{result.receipt.payload_hash ? shortHash(result.receipt.payload_hash, 16) : "server side"}</div>
                </div>
              </div>
              <p className="text-xs text-ink-2">receipt_hash = sha256(prev_hash | payload_hash | created_at)</p>
            </div>
          </section>
        )}
      </div>

      <div className="grid min-w-0 content-start gap-4">
        <Card title="Deterministic pipeline trace" sub="Five checks run in order before any draft exists." testId="pipeline-trace">
          {run.loading && !r && <Loading label="Tracing" />}
          {r && (
            <ol className="trace m-0 list-none p-0">
              {steps.map((s) => (
                <li key={s.step} className="trace-step" data-testid={`step-${s.step}`}>
                  <StepIcon status={s.status} />
                  <div className="min-w-0 pt-0.5">
                    <p className="text-sm font-semibold">Step <span className="num">{s.step}</span>: {s.title}</p>
                    <p className="mt-0.5 text-sm text-ink-2 [text-wrap:pretty]">{s.detail}</p>
                    {s.key === "retrieval" && s.status !== "skip" && <CoverageBar value={r.coverage_score} />}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title="Grounded citations" sub="Every claim sentence must map to a knowledge base key.">
          {r && r.citations.length === 0 && <p className="text-sm text-ink-2">No citations: this route does not make knowledge claims.</p>}
          <ul className="m-0 grid list-none gap-2 p-0">
            {r?.citations.map((c) => (
              <li key={c.citation_key} className="inset p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex min-w-0 items-start gap-2">
                    <FileText width={16} height={16} className="mt-0.5 text-ink-3" aria-hidden />
                    <span className="text-sm font-semibold">{c.title}</span>
                  </span>
                  {c.freshness_status && <Badge tone={c.freshness_status === "fresh" ? "pass" : c.freshness_status === "stale" ? "block" : "warn"}>{c.freshness_status}</Badge>}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-2">
                  <Link2 width={13} height={13} aria-hidden />
                  <span className="hash text-xs">{c.citation_key}</span>
                  <span className="num">score {fixed(c.score)}</span>
                </div>
                {c.snippet && <p className="prose-read mt-1.5 text-sm text-ink-2">{c.snippet}</p>}
              </li>
            ))}
          </ul>
          {r && r.route_decision === "grounded_answer" && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
              <CheckCircle2 width={14} height={14} className="text-pass" aria-hidden />
              Citation check passed, ungrounded rate <span className="num">0.00</span>
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

function CoverageBar({ value }: { value: number }) {
  const pctVal = Math.max(0, Math.min(1, value));
  return (
    <div className="mt-2" data-testid="coverage-bar">
      <div className="flex items-center justify-between text-xs text-ink-2">
        <span>Coverage <span className="num font-semibold text-ink">{fixed(value)}</span></span>
        <span>floor <span className="num">{fixed(COVERAGE_FLOOR)}</span></span>
      </div>
      <div className="meter mt-1" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label="Retrieval coverage">
        <span style={{ width: `${pctVal * 100}%` }} />
        <i className="meter-floor" style={{ left: `${COVERAGE_FLOOR * 100}%` }} aria-hidden />
      </div>
    </div>
  );
}
