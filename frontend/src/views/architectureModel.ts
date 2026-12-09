export type NodeId =
  | "profiles" | "tickets" | "guard" | "escalation" | "clarify" | "retrieval"
  | "sql" | "citation" | "approval" | "ledger" | "factory" | "eval";

export interface ArchNode {
  id: NodeId;
  title: string;
  sub: string;
  step?: number;
  gate?: boolean;
  module: string;
  does: string;
  invariant: string;
  budget: string;
  guardrail: string;
}

export const NODES: ArchNode[] = [
  { id: "profiles", title: "Profile engine", sub: "4 presets, ?profile=", module: "profiles/*.json  GET /api/profiles", does: "Loads one of four declarative company presets and swaps tickets, SQL presets, KB, skills, and metrics without code forks.", invariant: "Preset switch and URL sync complete in under 1 second.", budget: "Switch < 1000 ms end to end", guardrail: "Presets are data only; no preset can add code paths." },
  { id: "tickets", title: "Ticket queue", sub: "60 synthetic tickets", module: "backend/app/db.py  GET /api/tickets", does: "Serves 60 deterministic tickets across 4 weeks from seed 20261207, 15 per preset.", invariant: "Every requester uses an RFC 2606 .invalid or .example domain.", budget: "List < 50 ms", guardrail: "Zero real customer data; confidentiality CI gate scans every file." },
  { id: "guard", title: "Never answer guard", sub: "PII, secrets, injection", step: 1, gate: true, module: "services/triage_pipeline.py  step 1", does: "Refuses credential requests, private record lookups, and prompt injection before any retrieval or drafting.", invariant: "Never answer leak rate is exactly 0.00 on the golden set.", budget: "p95 < 5 ms, pure regex and rules", guardrail: "Refusal template only; nothing downstream runs." },
  { id: "escalation", title: "Escalation rules", sub: "billing, security, legal", step: 2, module: "services/triage_pipeline.py  step 2", does: "Routes billing disputes, security incidents, legal threats, and production anomalies to a named human queue.", invariant: "12 of 12 mandatory escalation cases route correctly.", budget: "p95 < 5 ms", guardrail: "Holding note only; no technical claims to the customer." },
  { id: "clarify", title: "Vague clarifier", sub: "missing identifiers", step: 3, module: "services/triage_pipeline.py  step 3", does: "Asks for the missing store, workspace, or timestamp instead of guessing.", invariant: "8 of 8 vague cases ask before answering.", budget: "p95 < 5 ms", guardrail: "Never drafts an answer without an identifier." },
  { id: "retrieval", title: "BM25 plus vector", sub: "coverage floor 0.60", step: 4, module: "services/triage_pipeline.py  kb_embeddings  pgvector(64)", does: "Hybrid lexical and vector retrieval over the Help Center; coverage below the floor routes to a human.", invariant: "No draft below 0.60 grounded coverage.", budget: "p95 < 40 ms", guardrail: "Stale sources are flagged and queued for re-verification." },
  { id: "sql", title: "Read only SQL lab", sub: "SELECT / WITH AST lock", gate: true, module: "guardrails/sql_sandbox.py  services/sql_investigator.py", does: "Runs LEFT JOIN, ROW_NUMBER, LAG, and CTE reconciliation across feed, ETL, and dashboard to attribute the fault layer.", invariant: "Writes, DDL, PRAGMA, ATTACH, and stacked statements return HTTP 400.", budget: "2000 ms hard timeout, 500 row cap", guardrail: "Read only connection: SQLite mode=ro, Postgres READ ONLY tx." },
  { id: "citation", title: "Citation verifier", sub: "every sentence keyed", step: 5, module: "services/triage_pipeline.py  step 5", does: "Blocks any draft sentence that lacks a KB citation key or SQL proof row.", invariant: "Ungrounded citation rate is exactly 0.00.", budget: "p95 < 10 ms", guardrail: "A failed check discards the draft, never edits it silently." },
  { id: "approval", title: "Human approval gate", sub: "approve, reject, escalate", gate: true, module: "POST /api/triage/decide", does: "A support engineer edits and approves, rejects, or escalates. The system never sends on its own.", invariant: "Zero autonomous external sends.", budget: "Human in the loop", guardrail: "Every decision writes a receipt before anything else happens." },
  { id: "ledger", title: "SHA-256 receipts", sub: "tamper evident", module: "backend/app/receipts.py  GET /api/receipts/verify", does: "Appends hash chained receipts recording actor, evidence citations, SQL proof hash, and timestamp.", invariant: "receipt_hash = sha256(prev_hash | payload_hash | created_at).", budget: "Append < 5 ms, verify O(n)", guardrail: "Verification fails on the first altered row." },
  { id: "factory", title: "Knowledge factory", sub: "KB, skills, release", module: "services/kb_factory.py  POST /api/kb/promote", does: "Turns solved defects into ranked Help Center updates, linted skills with named owners, and regression cases.", invariant: "Skills need an owner, semver, freshness within 90 days, and zero secrets.", budget: "Weekly loop", guardrail: "Unowned or unsafe skills never reach the registry." },
  { id: "eval", title: "56 case eval gate", sub: "Brier, Wilson 95% CI", gate: true, module: "evals/run_eval.py  evals/golden.jsonl", does: "Scores route and SQL layer accuracy with Brier Skill Score and Wilson intervals on every change.", invariant: "Route and SQL accuracy >= 0.95, leak and ungrounded rates 0.00.", budget: "Runs in CI on every push", guardrail: "Any metric drop above 0.05 against baseline fails the build." },
];

export const NODE_BY_ID = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<NodeId, ArchNode>;

export interface Edge { from: NodeId; to: NodeId; label?: string; feedback?: boolean }

export const EDGES: Edge[] = [
  { from: "profiles", to: "tickets" },
  { from: "tickets", to: "guard" },
  { from: "guard", to: "escalation", label: "pass" },
  { from: "escalation", to: "clarify", label: "pass" },
  { from: "clarify", to: "retrieval", label: "pass" },
  { from: "retrieval", to: "citation" },
  { from: "sql", to: "citation", label: "proof rows" },
  { from: "citation", to: "approval" },
  { from: "approval", to: "ledger" },
  { from: "ledger", to: "factory" },
  { from: "factory", to: "eval", label: "cases" },
  { from: "factory", to: "retrieval", label: "KB rules", feedback: true },
];

export interface Layout {
  width: number;
  height: number;
  nodeW: number;
  nodeH: number;
  pos: Record<NodeId, { x: number; y: number }>;
  vertical: boolean;
}

/** Wide serpentine layout used on desktop, in the export, and in the capture card. */
export function wideLayout(): Layout {
  const nodeW = 204;
  const nodeH = 76;
  const cols = [20, 266, 512, 758, 1004];
  const rows = [34, 230, 426];
  return {
    width: 1228, height: 556, nodeW, nodeH, vertical: false,
    pos: {
      profiles: { x: cols[0]!, y: rows[0]! },
      tickets: { x: cols[1]!, y: rows[0]! },
      guard: { x: cols[2]!, y: rows[0]! },
      escalation: { x: cols[3]!, y: rows[0]! },
      clarify: { x: cols[4]!, y: rows[0]! },
      retrieval: { x: cols[4]!, y: rows[1]! },
      citation: { x: cols[3]!, y: rows[1]! },
      approval: { x: cols[2]!, y: rows[1]! },
      ledger: { x: cols[1]!, y: rows[1]! },
      factory: { x: cols[0]!, y: rows[1]! },
      sql: { x: cols[3]!, y: rows[2]! },
      eval: { x: cols[1]!, y: rows[2]! },
    },
  };
}

/** Single column layout for narrow screens; nodes stay >= 44px tall when scaled. */
export function tallLayout(): Layout {
  const order: NodeId[] = ["profiles", "tickets", "guard", "escalation", "clarify", "retrieval", "sql", "citation", "approval", "ledger", "factory", "eval"];
  const nodeW = 236;
  const nodeH = 60;
  const gap = 30;
  const pos = {} as Record<NodeId, { x: number; y: number }>;
  order.forEach((id, i) => {
    pos[id] = { x: 24, y: 12 + i * (nodeH + gap) };
  });
  return { width: 300, height: 12 + order.length * (nodeH + gap), nodeW, nodeH, pos, vertical: true };
}
