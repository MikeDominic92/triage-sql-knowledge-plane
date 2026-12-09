import { ArrowUpRight, CheckCircle2, Database, FileText, Link2, MessageSquareText, Play, Plus, Search, ThumbsDown, UserCheck, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { presetForLayer, RUN_HINT, SqlBlocked, SqlEditor, SqlResultTable, useSqlRunner } from "../components/Sql";
import { Badge, CopyButton, ErrorNote, LayerBadge, Loading, RouteBadge, TraceList } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { useApp, useDemo } from "../lib/context";
import { TAKEAWAY } from "../lib/glance";
import { fixed, LAYER_LABEL, layerKey, ROUTE_LABEL, ROUTE_TONE } from "../lib/format";
import { isTypingTarget, overlayOpen } from "../lib/keys";
import type { DecideResponse, Decision, Layer, ReceiptsVerify, Route, SqlResult, Ticket } from "../lib/types";
import { LayerStrip } from "./SqlLabView";
import { TestTicketDrawer } from "./TestTicketDrawer";
import { deriveSteps, ReceiptBlock, slackSummary } from "./triageParts";

const FILTERS: Array<{ id: "all" | Route; label: string }> = [
  { id: "all", label: "All" },
  { id: "grounded_answer", label: "Answered" },
  { id: "escalate", label: "Escalated" },
  { id: "clarify", label: "Unclear" },
  { id: "never_answer", label: "Blocked" },
];

const PRIORITY_CLASS: Record<Ticket["priority"], string> = { urgent: "text-block font-medium", high: "text-warn font-medium", normal: "text-ink-2", low: "text-ink-2" };

const ticketRoute = (t: Ticket): Route | undefined => t.latest_route ?? t.expected_route ?? undefined;

export function TriageView() {
  const { api, profile, dataVersion, announce } = useApp();
  const list = useAsync(() => api.tickets(profile), [api, profile, dataVersion]);
  const [filter, setFilter] = useState<"all" | Route>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [sqlOpen, setSqlOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const keyNav = useRef(false);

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

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== "all" && ticketRoute(t) !== filter) return false;
      return !q || `${t.external_key} ${t.subject} ${t.body ?? ""}`.toLowerCase().includes(q);
    });
  }, [tickets, filter, query]);

  // j / k walk the visible queue, "/" jumps to search. Typing and open overlays win.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if ((e.key !== "j" && e.key !== "k") || !visible.length) return;
      e.preventDefault();
      const i = visible.findIndex((t) => t.id === selected);
      const next = i < 0 ? 0 : e.key === "j" ? Math.min(visible.length-1, i + 1) : Math.max(0, i-1);
      keyNav.current = true;
      setSelected(visible[next]!.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, selected]);

  useEffect(() => {
    if (!keyNav.current || selected === null) return;
    keyNav.current = false;
    document.querySelector(`[data-ticket-id="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function pick(id: number) {
    setSelected(id);
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start" }));
    }
  }

  // At a glance showcases: open the first blocked or first answered ticket.
  const showcase = (route: Route, takeaway: string) => () => {
    const hit = tickets.find((t) => ticketRoute(t) === route);
    if (!hit) return TAKEAWAY.failed;
    setFilter("all");
    setQuery("");
    pick(hit.id);
    return takeaway;
  };
  useDemo("blocked", tickets.length > 0, showcase("never_answer", TAKEAWAY.blocked));
  useDemo("answer", tickets.length > 0, showcase("grounded_answer", TAKEAWAY.answer));

  const ticket = tickets.find((t) => t.id === selected) ?? null;

  return (
    <>
      <div className="pane desk" data-testid="triage-desk">
        <section className="desk-queue" aria-labelledby="queue-title">
          <div className="pane-head">
            <h2 id="queue-title" className="pane-title flex items-center gap-2">
              Support queue <span className="num text-sm font-normal text-ink-2" data-testid="queue-count">{visible.length === tickets.length ? tickets.length : `${visible.length} of ${tickets.length}`}</span>
            </h2>
            <button type="button" className="btn btn-secondary" onClick={() => setTestOpen(true)} data-testid="open-test-ticket">
              <Plus aria-hidden />
              Test Ticket
            </button>
          </div>
          <div className="grid gap-2.5 border-b border-line px-3 py-3">
            <label className="relative block">
              <span className="sr-only">Search tickets</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" width={15} height={15} aria-hidden />
              <input
                ref={searchRef}
                className="input pl-8 pr-9"
                type="search"
                placeholder="Search key, subject, or body"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.blur();
                }}
                aria-keyshortcuts="/"
                data-testid="ticket-search"
              />
              <kbd className="kbd pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 lg:inline-flex" aria-hidden>/</kbd>
            </label>
            <div className="seg" role="group" aria-label="Filter by outcome">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className="seg-item" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} title={f.id === "all" ? "All tickets" : ROUTE_LABEL[f.id]} data-testid={`filter-${f.id}`}>
                  {f.label}
                  {f.id !== "all" && <span className="num">{counts[f.id] ?? 0}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="desk-scroll" data-testid="ticket-rail">
            {list.loading && !list.data && <div className="px-4"><Loading label="Loading tickets" /></div>}
            {list.error && <div className="p-3"><ErrorNote message={list.error} /></div>}
            <ul className="queue-list m-0 list-none p-0" aria-label="Tickets">
              {visible.map((t) => {
                const r = ticketRoute(t);
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="row-button"
                      aria-current={t.id === selected}
                      onClick={() => pick(t.id)}
                      data-testid="ticket-row"
                      data-ticket-id={t.id}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`dot ${r ? `tone-${ROUTE_TONE[r]}` : "tone-neutral"}`} title={r ? ROUTE_LABEL[r] : "Unrouted"} aria-hidden />
                        <span className="hash text-xs text-ink-2">{t.external_key}</span>
                        {t.latest_decision && <Badge tone={t.latest_decision === "approve" ? "pass" : t.latest_decision === "escalate" ? "warn" : "neutral"}>{t.latest_decision}</Badge>}
                        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs">
                          <span className={`capitalize ${PRIORITY_CLASS[t.priority]}`}>{t.priority}</span>
                          <span className="num text-ink-2">W{t.week_index}</span>
                        </span>
                      </span>
                      <span className="mt-1 block truncate pl-[15px] text-sm font-medium text-ink">{t.subject}</span>
                      <span className="sr-only">{r ? `, route ${ROUTE_LABEL[r]}` : ""}</span>
                    </button>
                  </li>
                );
              })}
              {!list.loading && visible.length === 0 && <li className="px-4 py-6 text-sm text-ink-2">No tickets match this filter.</li>}
            </ul>
          </div>
        </section>

        <div className="desk-detail" ref={detailRef} style={{ scrollMarginTop: 12 }}>
          {ticket ? (
            <TicketDesk
              key={`${profile}:${ticket.id}`}
              ticket={ticket}
              sqlOpen={sqlOpen}
              onSqlOpen={setSqlOpen}
              onRouted={(route) => {
                if (ticket.latest_route === route) return;
                list.setData((prev) => prev && { ...prev, tickets: prev.tickets.map((t) => (t.id === ticket.id ? { ...t, latest_route: route } : t)) });
              }}
              onDecided={(d) => {
                list.setData((prev) => prev && { ...prev, tickets: prev.tickets.map((t) => (t.id === ticket.id ? { ...t, latest_decision: d } : t)) });
                announce(`Decision ${d} recorded with a SHA-256 receipt.`);
              }}
            />
          ) : (
            <div className="px-5"><Loading label="Select a ticket" /></div>
          )}
        </div>
      </div>
      <TestTicketDrawer open={testOpen} onOpenChange={setTestOpen} />
    </>
  );
}

function TicketDesk({ ticket, sqlOpen, onSqlOpen, onRouted, onDecided }: {
  ticket: Ticket; sqlOpen: boolean; onSqlOpen: (o: boolean) => void; onRouted: (r: Route) => void; onDecided: (d: Decision) => void;
}) {
  const { api, profile } = useApp();
  const run = useAsync(() => api.triageRun({ ticket_id: ticket.id }), [api, ticket.id]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<Decision | null>(null);
  const [result, setResult] = useState<DecideResponse | null>(null);
  const [chain, setChain] = useState<ReceiptsVerify | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sqlProof, setSqlProof] = useState<SqlResult | null>(null);

  useEffect(() => {
    if (!run.data) return;
    setDraft(run.data.draft_reply);
    onRouted(run.data.route_decision);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.data]);

  const r = run.data;
  const steps = r ? (r.steps?.length ? r.steps : deriveSteps(r)) : [];
  const edited = r ? draft.trim() !== r.draft_reply.trim() : false;
  const layer: Layer = layerKey(r?.sql_layer_verdict ?? ticket.expected_layer);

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
    <article aria-labelledby="ticket-subject" data-testid="ticket-detail">
      <header className="px-4 py-3.5 lg:px-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2">
            <span className="hash text-xs font-medium text-ink">{ticket.external_key}</span>
            <span className="hash min-w-0 truncate text-xs">{ticket.requester_email}</span>
            <span><span className={`capitalize ${PRIORITY_CLASS[ticket.priority]}`}>{ticket.priority}</span>, {ticket.channel}, week <span className="num">{ticket.week_index}</span></span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="btn btn-secondary"
              aria-expanded={sqlOpen}
              aria-controls="inline-sql"
              onClick={() => onSqlOpen(!sqlOpen)}
              data-testid="inspect-sql"
            >
              <Database aria-hidden />
              Check the Data
            </button>
            <CopyButton
              text={() => slackSummary(ticket, r, { edited, receipt: result, sql: sqlProof })}
              label="Copy Slack Summary"
              icon={<MessageSquareText aria-hidden />}
              className="btn btn-ghost"
              testId="copy-slack"
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <h2 id="ticket-subject" className="min-w-0 text-lg font-semibold tracking-tight">{ticket.subject}</h2>
          {r && <RouteBadge route={r.route_decision} testId="ticket-route" />}
        </div>
        <p className="prose-read mt-2 whitespace-pre-line text-ink-2">{ticket.body}</p>
        {layer !== "none" && (
          <p className="mt-2.5 flex items-center gap-2 text-xs text-ink-2">
            Problem started in <LayerBadge layer={layer} />
          </p>
        )}
      </header>

      {sqlOpen && <InlineSql layer={layer} ticketKey={ticket.external_key} onClose={() => onSqlOpen(false)} onResult={setSqlProof} />}

      <div className="detail-cols border-t border-line">
        <div className="detail-main">
          <section className="px-4 py-4 lg:px-5" aria-labelledby="draft-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 id="draft-title" className="text-sm font-semibold">
                  <label htmlFor="draft-reply">Draft reply</label>
                </h3>
                {r && <Badge tone={edited ? "warn" : "pass"}>{edited ? "Edited" : "No edits needed"}</Badge>}
              </div>
              {r && <CopyButton text={() => draft} label="Copy Reply" className="btn btn-ghost" testId="copy-reply" />}
            </div>
            <p className="mt-0.5 text-sm text-ink-2">Nothing is sent until a person approves, and every decision is logged.</p>
            {run.loading && !r && <Loading label="Running the five safety checks" />}
            {run.error && <div className="mt-3"><ErrorNote message={run.error} /></div>}
            {r && (
              <>
                <textarea id="draft-reply" className="textarea prose-read mt-3 min-h-[190px] max-w-none" value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="draft-reply" />
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <button type="button" className="btn btn-primary btn-wrap" onClick={() => decide("approve")} disabled={!!busy} data-testid="approve-receipt">
                    <UserCheck aria-hidden />
                    {busy === "approve" ? "Logging approval" : "Approve and Log Decision"}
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
          </section>

          {result && (
            <section className="border-t border-line px-4 py-4 lg:px-5" data-testid="receipt-card">
              <ReceiptBlock
                result={result}
                chain={chain}
                context={{ ticket: ticket.external_key, subject: ticket.subject, route: r?.route_decision ?? null, profile }}
              />
            </section>
          )}
        </div>

        <div className="detail-side">
          <section className="px-4 py-4 lg:px-5" aria-labelledby="trace-title" data-testid="pipeline-trace">
            <h3 id="trace-title" className="text-sm font-semibold">How this ticket was handled</h3>
            <p className="mt-0.5 text-sm text-ink-2">Five checks run in order before any reply is drafted.</p>
            <div className="mt-3">
              {run.loading && !r && <Loading label="Tracing" />}
              {r && <TraceList steps={steps} coverage={r.coverage_score} />}
            </div>
          </section>

          <section className="border-t border-line px-4 py-4 lg:px-5" aria-labelledby="cite-title">
            <h3 id="cite-title" className="text-sm font-semibold">Sources used</h3>
            <p className="mt-0.5 text-sm text-ink-2">Every claim links to a verified guide.</p>
            {r && r.citations.length === 0 && <p className="mt-3 text-sm text-ink-2">No sources needed: this reply makes no factual claims.</p>}
            {r && r.citations.length > 0 && (
              <ul className="rows mt-2">
                {r.citations.map((c) => (
                  <li key={c.citation_key} className="py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex min-w-0 items-start gap-2">
                        <FileText width={14} height={14} className="mt-0.5 text-ink-3" aria-hidden />
                        <span className="text-sm font-medium">{c.title}</span>
                      </span>
                      {c.freshness_status && <Badge tone={c.freshness_status === "fresh" ? "pass" : c.freshness_status === "stale" ? "block" : "warn"}>{c.freshness_status}</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-[22px] text-xs text-ink-2">
                      <Link2 width={12} height={12} aria-hidden />
                      <span className="hash text-xs">{c.citation_key}</span>
                      <span className="num">score {fixed(c.score)}</span>
                    </div>
                    {c.snippet && <p className="prose-read mt-1 pl-[22px] text-sm text-ink-2">{c.snippet}</p>}
                  </li>
                ))}
              </ul>
            )}
            {r && r.route_decision === "grounded_answer" && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
                <CheckCircle2 width={13} height={13} className="text-pass" aria-hidden />
                Fact check passed, unsupported claims <span className="num">0.00</span>
              </p>
            )}
          </section>
        </div>
      </div>
    </article>
  );
}

/** Inline read only SQL workbench: same runner and AST guard as the SQL Lab. */
function InlineSql({ layer, ticketKey, onClose, onResult }: { layer: Layer; ticketKey: string; onClose: () => void; onResult: (r: SqlResult | null) => void }) {
  const { api, profile, dataVersion } = useApp();
  const presets = useAsync(() => api.sqlPresets(profile), [api, profile, dataVersion]);
  const preset = useMemo(() => (presets.data ? presetForLayer(presets.data.presets, layer) : undefined), [presets.data, layer]);
  const [sql, setSql] = useState("");
  const { run, running, outcome, err } = useSqlRunner();

  useEffect(() => {
    if (preset) setSql(preset.sql);
  }, [preset]);
  useEffect(() => {
    onResult(outcome?.ok ? outcome.result : null);
  }, [outcome, onResult]);

  const verdict = outcome?.ok ? layerKey(outcome.result.layer_verdict) : null;

  return (
    <section id="inline-sql" className="border-t border-line bg-inset px-4 py-4 lg:px-5" aria-labelledby="inline-sql-title" data-testid="inline-sql">
      <div className="sql-head flex items-center justify-between gap-2">
        <h3 id="inline-sql-title" className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Database width={15} height={15} className="text-accent-ink" aria-hidden />
          Data check <span className="hash truncate text-xs font-normal text-ink-2">{ticketKey}</span>
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <CopyButton text={() => sql} label="Copy SQL" className="btn btn-ghost" testId="inline-copy-sql" disabled={!sql.trim()} />
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close SQL workbench">
            <X aria-hidden />
          </button>
        </div>
      </div>
      <p className="prose-read mt-3 max-w-none text-sm text-ink-2">
        {preset ? <><span className="font-medium text-ink">{preset.title}.</span> {preset.description}</> : "Loading the diagnostic preset for this ticket."}
      </p>
      {presets.error && <div className="mt-3"><ErrorNote message={presets.error} /></div>}
      <label htmlFor="inline-sql-editor" className="sr-only">Diagnostic SQL for {ticketKey}</label>
      <SqlEditor id="inline-sql-editor" value={sql} onChange={setSql} onRun={() => void run(sql)} rows={8} className="mt-3 min-h-[180px] bg-pane" testId="inline-sql-editor" />
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <button type="button" className="btn btn-primary" onClick={() => run(sql)} disabled={running || !sql.trim()} data-testid="inline-run-sql">
          <Play aria-hidden />
          {running ? "Running" : "Run Data Check"}
        </button>
        <span className="text-xs text-ink-2">
          <kbd className="kbd">{RUN_HINT}</kbd> runs. SELECT and WITH only, <span className="num">500</span> row cap.
        </span>
      </div>
      {err && <div className="mt-3"><ErrorNote message={err} /></div>}
      {outcome && !outcome.ok && (
        <div className="mt-3 rounded-md border border-line bg-pane p-3">
          <SqlBlocked blocked={outcome.blocked} testId="inline-sql-blocked" />
        </div>
      )}
      {outcome?.ok && (
        <div className="mt-3 grid gap-3" data-testid="inline-sql-result">
          <p className="flex flex-wrap items-center gap-1.5 text-sm">
            <Badge tone="neutral"><span className="num" data-testid="inline-sql-row-count">{outcome.result.row_count}</span> rows</Badge>
            <Badge tone="neutral"><span className="num">{outcome.result.elapsed_ms}</span> ms</Badge>
            {verdict && <span className="text-ink-2">{verdict === "none" ? "All three stages match" : <>Problem started in <strong className="font-medium text-ink">{LAYER_LABEL[verdict]}</strong></>}</span>}
          </p>
          <SqlResultTable result={outcome.result} maxHeight="max-h-[260px]" />
          {verdict && verdict !== "none" && <LayerStrip verdict={verdict} />}
          <p className="prose-read text-sm text-ink-2">{outcome.result.proof_summary}</p>
        </div>
      )}
    </section>
  );
}
