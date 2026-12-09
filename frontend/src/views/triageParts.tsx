import { Download, ShieldCheck } from "lucide-react";
import { Badge } from "../components/ui";
import { downloadJson } from "../lib/clipboard";
import { fixed, LAYER_LABEL, layerKey, ROUTE_LABEL, shortHash, timeShort } from "../lib/format";
import { COVERAGE_FLOOR } from "../lib/mockFallback";
import type { DecideResponse, PipelineStep, ReceiptsVerify, Route, SqlResult, Ticket, TriageRun } from "../lib/types";

/** Derive a 5 step trace when the live API returns only the contract fields. */
export function deriveSteps(run: TriageRun): PipelineStep[] {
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

/** Plain text summary formatted for a Slack thread. */
export function slackSummary(t: Ticket, run: TriageRun | null, opts: { edited: boolean; receipt: DecideResponse | null; sql: SqlResult | null }): string {
  const layer = layerKey(run?.sql_layer_verdict ?? opts.sql?.layer_verdict ?? t.expected_layer);
  const route: Route | undefined = run?.route_decision ?? t.latest_route ?? t.expected_route;
  const draft = opts.receipt
    ? `${opts.receipt.decision} recorded, receipt #${opts.receipt.receipt.seq_num} ${shortHash(opts.receipt.receipt.receipt_hash, 12)}`
    : `${opts.edited ? "edited" : "zero edit"}, awaiting human approval`;
  const lines = [
    `*${t.external_key}* ${t.subject}`,
    `• Route: ${route ? ROUTE_LABEL[route] : "pending"}`,
    `• Root cause layer: ${LAYER_LABEL[layer]}`,
    `• Draft: ${draft}`,
  ];
  if (run) lines.push(`• Coverage ${fixed(run.coverage_score)}${run.citations.length ? `, cites ${run.citations.map((c) => c.citation_key).join(", ")}` : ""}`);
  if (opts.sql) lines.push(`• SQL proof: ${opts.sql.row_count} rows, ${opts.sql.proof_summary}`);
  return lines.join("\n");
}

export function ReceiptBlock({ result, chain, context, testPrefix = "" }: {
  result: DecideResponse;
  chain: ReceiptsVerify | null;
  context: Record<string, unknown>;
  testPrefix?: string;
}) {
  const r = result.receipt;
  return (
    <div className="grid gap-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Audit receipt <span className="num">#{r.seq_num}</span></h3>
          <p className="mt-0.5 text-sm text-ink-2">
            Decision <strong className="font-medium text-ink">{result.decision}</strong>, recorded <span className="num">{timeShort(r.created_at)}</span>. External send: none.
          </p>
        </div>
        {chain && (
          <Badge tone={chain.valid ? "pass" : "block"} icon={<ShieldCheck aria-hidden />} testId={`${testPrefix}chain-badge`}>
            {chain.valid ? "Chain verified" : "Chain broken"} <span className="num">{chain.count}</span>
          </Badge>
        )}
      </div>
      <dl className="inset m-0 grid gap-2 p-3">
        <div>
          <dt className="label">receipt_hash (SHA-256)</dt>
          <dd className="hash m-0 mt-0.5" data-testid={`${testPrefix}receipt-hash`}>{r.receipt_hash}</dd>
        </div>
        <div className="grid gap-2 border-t border-line pt-2 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="label">prev_hash</dt>
            <dd className="hash m-0 mt-0.5">{shortHash(r.prev_hash, 16)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="label">payload_hash</dt>
            <dd className="hash m-0 mt-0.5">{r.payload_hash ? shortHash(r.payload_hash, 16) : "server side"}</dd>
          </div>
        </div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hash text-xs text-ink-2">receipt_hash = sha256(prev_hash | payload_hash | created_at)</p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => downloadJson(`resolvegraph-receipt-${r.seq_num}-${shortHash(r.receipt_hash, 8)}.json`, {
            kind: "resolvegraph.receipt",
            ...context,
            decision: result.decision,
            receipt: r,
            chain: chain ? { valid: chain.valid, count: chain.count } : null,
            hash_formula: "sha256(prev_hash | payload_hash | created_at)",
          })}
          data-testid={`${testPrefix}export-receipt`}
        >
          <Download aria-hidden />
          Export Receipt JSON
        </button>
      </div>
    </div>
  );
}
