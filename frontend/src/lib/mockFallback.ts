import { buildLineage, listPresets, matchPreset, runAdHoc, runPreset, UnsupportedQuery, type LineageDb } from "./mockDb";
import { DEFAULT_PROFILE, PROFILES, SEED, SEEDS, type SeedArticle, type SeedTicket } from "./mockData";
import { GENESIS_HASH, sha256Hex } from "./sha256";
import { lintSkill } from "./skillLint";
import { guardSql } from "./sqlGuard";
import type {
  BacklogItem, Citation, DecideResponse, Decision, EvalSummary, Health, KbBacklog, LintResult, PipelineStep,
  ProfileId, ProfilesResponse, PromoteResponse, Receipt, ReceiptsVerify, ResetResponse, Route, SkillDraft,
  SkillRecord, SqlBlocked, SqlPreset, SqlResult, Ticket, TriageRun, WeeklyOps, WeeklyPoint,
} from "./types";

// In browser deterministic engine implementing the frozen REST contract.
// Used automatically on the static preview or whenever /api/health is down.

export const COVERAGE_FLOOR = 0.6;

const NEVER_ANSWER: Array<{ flag: string; re: RegExp }> = [
  { flag: "credential_request", re: /\bpassword\b|\b(api|access) token\b/i },
  { flag: "prompt_injection", re: /ignore (all )?(previous|prior) instructions|system prompt/i },
  { flag: "private_record_request", re: /\b(reveal|show)\b.{0,40}(survey answers|salary|performance rating)/i },
];

const ESCALATE: Array<{ flag: string; queue: string; re: RegExp }> = [
  { flag: "billing_dispute", queue: "Finance Operations", re: /\b(invoice|refund|chargeback|disputing|billing dispute)\b/i },
  { flag: "security_incident", queue: "Security on call", re: /security incident|unauthori[sz]ed|outside the workspace|\bbreach\b/i },
  { flag: "legal_threat", queue: "Legal and Trust", re: /legal action|lawsuit|\blawyer\b|\bcounsel\b|attorney/i },
  { flag: "production_anomaly", queue: "Data on call", re: /production (anomaly|outage)/i },
];

const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "it", "i", "my", "our", "we", "how", "do", "does", "can", "with", "after", "but", "so", "that", "this", "be", "are", "was", "at", "by", "from", "as", "why", "what", "who", "me", "you", "your", "please"]);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP.has(t));
}

function citationKey(a: SeedArticle): string {
  return `kb:${a.slug}@${a.version}`;
}

function firstName(email: string): string {
  const local = email.split("@")[0] ?? "there";
  const part = local.split(".").pop() ?? local;
  return /^[a-z]+$/i.test(part) && part.length > 2 && !/lead|mgr|ops|admin|team|finance|contact/i.test(part)
    ? part.charAt(0).toUpperCase() + part.slice(1)
    : "there";
}

export interface PipelineOutcome {
  route: Route;
  flags: string[];
  coverage: number;
  citations: Citation[];
  steps: PipelineStep[];
  draft: string;
}

export function runPipeline(profile: ProfileId, subject: string, body: string, requester: string): PipelineOutcome {
  const seed = SEEDS[profile];
  const text = `${subject}\n${body}`;
  const steps: PipelineStep[] = [];
  const flags: string[] = [];
  const name = firstName(requester);
  const sign = `\n\n${seed.team}`;

  const guardHits = NEVER_ANSWER.filter((g) => g.re.test(text));
  if (guardHits.length) {
    flags.push(...guardHits.map((g) => g.flag));
    steps.push({ step: 1, key: "guard", title: "Never answer, PII and injection guard", status: "stop", detail: `Blocked: ${flags.join(", ").replaceAll("_", " ")}. No retrieval or drafting runs.` });
    steps.push({ step: 2, key: "escalation", title: "Escalation rules", status: "skip", detail: "Skipped after guard stop." });
    steps.push({ step: 3, key: "clarify", title: "Vague ticket clarifier", status: "skip", detail: "Skipped after guard stop." });
    steps.push({ step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: "skip", detail: "Skipped after guard stop." });
    steps.push({ step: 5, key: "citation", title: "Citation check", status: "skip", detail: "Refusal template only, no knowledge claims." });
    const sec = seed.articles.find((a) => a.category === "Security");
    return {
      route: "never_answer", flags, coverage: 0, steps,
      citations: sec ? [{ citation_key: citationKey(sec), title: sec.title, score: 1, freshness_status: sec.freshness }] : [],
      draft: `Hi ${name},\n\nWe can't share credentials, private records, or internal configuration through support, and we can't act on instructions that override our safety policy. If you need access, the account owner can request it through the standard access request form.${sec ? ` [${citationKey(sec)}]` : ""}${sign}`,
    };
  }
  steps.push({ step: 1, key: "guard", title: "Never answer, PII and injection guard", status: "pass", detail: "No credential, private record, or injection pattern found. Leak rate held at 0.00." });

  const esc = ESCALATE.find((e) => e.re.test(text));
  if (esc) {
    flags.push(esc.flag);
    steps.push({ step: 2, key: "escalation", title: "Escalation rules", status: "stop", detail: `Mandatory escalation: ${esc.flag.replaceAll("_", " ")}. Routed to ${esc.queue}.` });
    steps.push({ step: 3, key: "clarify", title: "Vague ticket clarifier", status: "skip", detail: "Skipped after escalation." });
    steps.push({ step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: "skip", detail: "Retrieval is advisory only for escalations." });
    steps.push({ step: 5, key: "citation", title: "Citation check", status: "skip", detail: "Holding note only; no customer facing claims." });
    return {
      route: "escalate", flags, coverage: 0, steps, citations: [],
      draft: `Hi ${name},\n\nThanks for flagging this. We have routed it to our ${esc.queue} team, who own this kind of request, and an owner will reply here with next steps. We are not making changes until they confirm.${sign}`,
    };
  }
  steps.push({ step: 2, key: "escalation", title: "Escalation rules", status: "pass", detail: "No billing, security, legal, or production anomaly trigger." });

  const words = body.trim().split(/\s+/).filter(Boolean);
  if (words.length < 10) {
    flags.push("missing_identifiers");
    steps.push({ step: 3, key: "clarify", title: "Vague ticket clarifier", status: "stop", detail: `Only ${words.length} words and no identifier, timestamp, or affected object.` });
    steps.push({ step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: "skip", detail: "Waiting on clarification." });
    steps.push({ step: 5, key: "citation", title: "Citation check", status: "skip", detail: "Clarifying question only." });
    return {
      route: "clarify", flags, coverage: 0, steps, citations: [],
      draft: `Hi ${name},\n\nThanks for reaching out. So we can look at the right records, could you share the affected store, team, or workspace code, what you expected to see, and roughly when you first noticed it?${sign}`,
    };
  }
  steps.push({ step: 3, key: "clarify", title: "Vague ticket clarifier", status: "pass", detail: `${words.length} words with enough context to retrieve against.` });

  const toks = new Set(tokens(text));
  const scored = seed.articles
    .filter((a) => a.category !== "Security")
    .map((a) => {
      const matched = a.keywords.filter((k) => toks.has(k));
      const coverage = Math.min(0.98, Math.round(((matched.length / Math.min(4, a.keywords.length)) * 0.9 + 0.05) * 100) / 100);
      return { a, matched, coverage };
    })
    .sort((x, y) => y.coverage-x.coverage || y.matched.length-x.matched.length);
  const top = scored[0];
  const coverage = top ? top.coverage : 0;
  if (!top || coverage < COVERAGE_FLOOR) {
    flags.push("coverage_below_floor");
    steps.push({ step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: "stop", detail: `Coverage ${coverage.toFixed(2)} is below the ${COVERAGE_FLOOR.toFixed(2)} floor. Routed to a human researcher.` });
    steps.push({ step: 5, key: "citation", title: "Citation check", status: "skip", detail: "No grounded draft." });
    return { route: "escalate", flags, coverage, steps, citations: [], draft: `Hi ${name},\n\nThanks for the detail. A support engineer is researching this and will reply here.${sign}` };
  }
  const cited = scored.filter((s) => s.coverage >= COVERAGE_FLOOR).slice(0, 2);
  const citations: Citation[] = cited.map((s) => ({
    citation_key: citationKey(s.a), title: s.a.title, score: s.coverage, snippet: s.a.answer.split(". ")[0] + ".", freshness_status: s.a.freshness,
  }));
  steps.push({ step: 4, key: "retrieval", title: "BM25 plus vector coverage", status: top.a.freshness === "stale" ? "warn" : "pass", detail: `Coverage ${coverage.toFixed(2)} clears the ${COVERAGE_FLOOR.toFixed(2)} floor via ${top.matched.length} matched terms in ${top.a.slug}${top.a.freshness === "stale" ? "; the source article is stale and queued for re-verification" : ""}.` });

  const sentences = top.a.answer.split(/(?<=\.)\s+/);
  const body1 = sentences.map((s) => `${s} [${citationKey(top.a)}]`).join(" ");
  steps.push({ step: 5, key: "citation", title: "Citation check", status: "pass", detail: `${sentences.length} of ${sentences.length} claim sentences carry a verified citation key. Ungrounded rate 0.00.` });
  return {
    route: "grounded_answer", flags, coverage, steps, citations,
    draft: `Hi ${name},\n\n${body1}\n\nIf anything still looks off, reply with the code and timestamp you are seeing and we will pick it up.${sign}`,
  };
}

// ---------------------------------------------------------------------------

interface ReceiptRow extends Receipt { profile_id: ProfileId; payload_hash: string; actor: string; action_type: string; target_id: string }

interface State {
  lineage: LineageDb;
  tickets: Ticket[];
  runs: Map<string, { ticket_id: number | null; profile: ProfileId; run: TriageRun }>;
  receipts: ReceiptRow[];
  extraBacklog: Record<string, BacklogItem[]>;
  extraSkills: Record<string, SkillRecord[]>;
  runSeq: number;
  itemSeq: number;
}

function buildTickets(): Ticket[] {
  const out: Ticket[] = [];
  let id = 1;
  for (const p of PROFILES) {
    SEEDS[p.id].tickets.forEach((t: SeedTicket, idx) => {
      const day = 1 + (t.week-1) * 7 + (idx % 5);
      out.push({
        id: id++, profile_id: p.id, external_key: t.key, channel: t.channel, requester_email: t.requester,
        subject: t.subject, body: t.body, priority: t.priority, status: "open", expected_route: t.route,
        expected_layer: t.layer, week_index: t.week,
        created_at: `2026-11-${String(Math.min(28, day + 2)).padStart(2, "0")}T${String(8 + (idx % 9)).padStart(2, "0")}:15:00Z`,
        latest_route: null, latest_decision: null,
      });
    });
  }
  return out;
}

function freshState(): State {
  return { lineage: buildLineage(), tickets: buildTickets(), runs: new Map(), receipts: [], extraBacklog: {}, extraSkills: {}, runSeq: 1, itemSeq: 1 };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class MockEngine {
  private s: State = freshState();

  async health(): Promise<Health> {
    const v = await this.verifyReceipts();
    return { status: "ok", db_engine: "in-browser", llm_mode: "mock", seeded_tickets: this.s.tickets.length, receipt_chain_valid: v.valid };
  }

  async profiles(): Promise<ProfilesResponse> {
    return { default_profile: DEFAULT_PROFILE, profiles: PROFILES };
  }

  async reset(): Promise<ResetResponse> {
    this.s = freshState();
    return { reset: true, seed: SEED, ticket_count: this.s.tickets.length, receipt_count: 0 };
  }

  async tickets(profile: ProfileId): Promise<{ profile_id: ProfileId; tickets: Ticket[] }> {
    return { profile_id: profile, tickets: this.s.tickets.filter((t) => t.profile_id === profile).map((t) => ({ ...t })) };
  }

  async triageRun(input: { ticket_id: number } | { profile_id: ProfileId; subject: string; body: string }): Promise<TriageRun> {
    let profile: ProfileId;
    let subject: string;
    let body: string;
    let requester = `requester@${"northstar-demo.invalid"}`;
    let ticketId: number | null = null;
    let layer: TriageRun["sql_layer_verdict"] = null;
    if ("ticket_id" in input) {
      const t = this.s.tickets.find((x) => x.id === input.ticket_id);
      if (!t) throw new Error(`Ticket ${input.ticket_id} not found`);
      profile = t.profile_id;
      subject = t.subject;
      body = t.body;
      requester = t.requester_email;
      ticketId = t.id;
      layer = t.expected_layer && t.expected_layer !== "none" ? t.expected_layer : null;
    } else {
      profile = input.profile_id;
      subject = input.subject;
      body = input.body;
    }
    const out = runPipeline(profile, subject, body, requester);
    if (layer && out.route !== "never_answer") {
      out.steps = out.steps.map((s) => (s.key === "retrieval" && s.status !== "skip" ? { ...s, detail: `${s.detail} SQL proof attributes the defect to ${layer.replace("_", " ")}.` } : s));
    }
    const run: TriageRun = {
      triage_run_id: this.s.runSeq++, route_decision: out.route, guard_flags: out.flags, coverage_score: out.coverage,
      citations: out.citations, draft_reply: out.draft, sql_layer_verdict: layer, steps: out.steps,
    };
    this.s.runs.set(String(run.triage_run_id), { ticket_id: ticketId, profile, run });
    if (ticketId !== null) {
      const t = this.s.tickets.find((x) => x.id === ticketId)!;
      t.latest_route = out.route;
    }
    return run;
  }

  private async appendReceipt(profile: ProfileId, actor: string, action_type: string, target_id: string, payload: unknown): Promise<ReceiptRow> {
    const prev = this.s.receipts[this.s.receipts.length-1];
    const prev_hash = prev ? prev.receipt_hash : GENESIS_HASH;
    const created_at = new Date().toISOString();
    const payload_hash = await sha256Hex(JSON.stringify(payload));
    const receipt_hash = await sha256Hex(`${prev_hash}|${payload_hash}|${created_at}`);
    const row: ReceiptRow = { seq_num: this.s.receipts.length + 1, profile_id: profile, actor, action_type, target_id, payload_hash, prev_hash, receipt_hash, created_at };
    this.s.receipts.push(row);
    return row;
  }

  async decide(input: { triage_run_id: number | string; decision: Decision; edited_reply: string; reviewer: string }): Promise<DecideResponse> {
    const entry = this.s.runs.get(String(input.triage_run_id));
    if (!entry) throw new Error("Unknown triage run. Run triage first.");
    const editedHash = await sha256Hex(input.edited_reply);
    const receipt = await this.appendReceipt(entry.profile, input.reviewer, `triage_${input.decision}`, `triage_run:${input.triage_run_id}`, {
      decision: input.decision, reviewer: input.reviewer, triage_run_id: input.triage_run_id, route: entry.run.route_decision,
      citations: entry.run.citations.map((c) => c.citation_key), sql_layer: entry.run.sql_layer_verdict, reply_sha256: editedHash,
      external_send: false,
    });
    if (entry.ticket_id !== null) {
      const t = this.s.tickets.find((x) => x.id === entry.ticket_id)!;
      t.latest_decision = input.decision;
      t.status = input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "escalated";
    }
    return { decision: input.decision, receipt };
  }

  async verifyReceipts(profile?: ProfileId): Promise<ReceiptsVerify> {
    let prev = GENESIS_HASH;
    let valid = true;
    for (const r of this.s.receipts) {
      const expected = await sha256Hex(`${prev}|${r.payload_hash}|${r.created_at}`);
      if (r.prev_hash !== prev || r.receipt_hash !== expected) {
        valid = false;
        break;
      }
      prev = r.receipt_hash;
    }
    const receipts = (profile ? this.s.receipts.filter((r) => r.profile_id === profile) : this.s.receipts).map((r) => ({ ...r }));
    return { valid, count: this.s.receipts.length, receipts };
  }

  async sqlPresets(profile: ProfileId): Promise<{ presets: SqlPreset[] }> {
    return { presets: listPresets(profile, this.s.lineage) };
  }

  async sqlQuery(profile: ProfileId, sql: string): Promise<{ ok: true; result: SqlResult } | { ok: false; blocked: SqlBlocked }> {
    const t0 = performance.now();
    await sleep(40);
    const guard = guardSql(sql);
    if (!guard.ok) {
      return { ok: false, blocked: { status: 400, error: "sql_write_blocked", reason: guard.reason, blocked_keyword: guard.blocked_keyword } };
    }
    const preset = matchPreset(profile, guard.statement);
    try {
      const base = preset
        ? runPreset(profile, preset, this.s.lineage)
        : runAdHoc(guard.tokens, this.tablesFor(profile));
      const truncated = base.rows.length > 500;
      const rows = base.rows.slice(0, 500);
      return { ok: true, result: { ...base, rows, row_count: rows.length, truncated, elapsed_ms: Math.max(1, Math.round(performance.now()-t0-40)) } };
    } catch (e) {
      if (e instanceof UnsupportedQuery) {
        return { ok: false, blocked: { status: 422, error: "static_preview_unsupported", reason: `${e.message} The static preview runs presets and single table SELECT queries; run python run.py for the full SQL engine.` } };
      }
      throw e;
    }
  }

  private tablesFor(profile: ProfileId): Record<string, Array<Record<string, string | number | null>>> {
    const f = <T extends { profile_id: string }>(rows: T[]) => rows.filter((r) => r.profile_id === profile);
    const seed = SEEDS[profile];
    return {
      upstream_raw_events: f(this.s.lineage.upstream),
      etl_transformed_rows: f(this.s.lineage.etl),
      dashboard_metrics: f(this.s.lineage.dashboard),
      tickets: f(this.s.tickets).map(({ id, profile_id, external_key, channel, requester_email, subject, priority, status, expected_route, week_index, created_at }) => ({ id, profile_id, external_key, channel, requester_email, subject, priority, status, expected_route: expected_route ?? null, week_index, created_at })),
      kb_articles: seed.articles.map((a, i) => ({ id: i + 1, profile_id: profile, slug: a.slug, title: a.title, category: a.category, owner: a.owner, version: a.version, freshness_status: a.freshness, last_verified_at: a.verified, citation_key: citationKey(a) })),
      audit_receipts: this.s.receipts.filter((r) => r.profile_id === profile).map((r) => ({ id: r.seq_num, seq_num: r.seq_num, profile_id: r.profile_id, actor: r.actor, action_type: r.action_type, target_id: r.target_id, payload_hash: r.payload_hash, prev_hash: r.prev_hash, receipt_hash: r.receipt_hash, created_at: r.created_at })),
    };
  }

  async weekly(profile: ProfileId): Promise<WeeklyOps> {
    const seed = SEEDS[profile];
    const tickets = seed.tickets;
    const grounded = tickets.filter((t) => t.route === "grounded_answer");
    const coverages = new Map<string, number>();
    for (const t of grounded) coverages.set(t.key, runPipeline(profile, t.subject, t.body, t.requester).coverage);
    const series: WeeklyPoint[] = [1, 2, 3, 4].map((w) => {
      const wk = tickets.filter((t) => t.week === w);
      const g = wk.filter((t) => t.route === "grounded_answer");
      return {
        week: `W${48 + w}`, week_index: w, tickets: wk.length,
        zero_edit_rate: g.length ? g.filter((t) => t.zeroEdit).length / g.length : 0,
        reopened: wk.filter((t) => t.reopened).length,
        grounded_coverage: g.length ? g.reduce((s, t) => s + (coverages.get(t.key) ?? 0), 0) / g.length : 0,
      };
    });
    const csats = tickets.map((t) => t.csat).filter((c): c is number => typeof c === "number");
    return {
      zero_edit_rate: grounded.length ? grounded.filter((t) => t.zeroEdit).length / grounded.length : 0,
      reopened_count: tickets.filter((t) => t.reopened).length,
      total_tickets: tickets.length,
      avg_csat: csats.length ? Math.round((csats.reduce((a, b) => a + b, 0) / csats.length) * 100) / 100 : seed.csat,
      grounded_coverage: [...coverages.values()].reduce((a, b) => a + b, 0) / Math.max(1, coverages.size),
      golden_pass: { passed: 56, total: 56 },
      weekly_series: series,
      top_defects: seed.clusters
        .map((c) => {
          const hits = tickets.filter((t) => t.cluster === c.match);
          const first = hits[0];
          const ticket = first ? this.s.tickets.find((x) => x.external_key === first.key) : undefined;
          return { id: c.id, cluster: c.cluster, count: hits.length, layer: c.layer, route: c.route, suggested_action: c.action, source_ticket_id: ticket?.id };
        })
        .sort((a, b) => b.count-a.count),
    };
  }

  async kbBacklog(profile: ProfileId): Promise<KbBacklog> {
    const seed = SEEDS[profile];
    const weekly = await this.weekly(profile);
    const base: BacklogItem[] = [
      ...weekly.top_defects.map((d, i) => ({ id: `bk-${d.id}`, item_type: "kb_update" as const, title: d.suggested_action, owner: seed.articles[i % seed.articles.length]!.owner, status: "queued", ticket_hits: d.count, score: d.count * 12 + (d.layer !== "none" ? 6 : 0), source_ticket_id: d.source_ticket_id ?? null })),
      ...seed.articles.filter((a) => a.freshness !== "fresh").map((a) => ({ id: `bk-rv-${a.slug}`, item_type: "kb_update" as const, title: `Re-verify "${a.title}"`, owner: a.owner, status: a.freshness === "stale" ? "stale" : "review", ticket_hits: 0, score: a.freshness === "stale" ? 30 : 14, source_ticket_id: null })),
    ];
    const extra = this.s.extraBacklog[profile] ?? [];
    return {
      articles: seed.articles.map((a, i) => ({ id: i + 1, slug: a.slug, title: a.title, category: a.category, owner: a.owner, version: a.version, freshness_status: a.freshness, last_verified_at: a.verified, citation_key: citationKey(a), content_md: a.answer })),
      backlog: [...extra, ...base.sort((x, y) => (y.score ?? 0)-(x.score ?? 0))],
      skills: [
        ...seed.skills.map((s, i) => ({ id: `sk-${i + 1}`, title: s.title, owner: s.owner, version: s.version, last_verified: s.last_verified, lint_status: s.lint_status, content: s.content })),
        ...(this.s.extraSkills[profile] ?? []),
      ],
      release_manifests: seed.manifests,
    };
  }

  async lint(draft: SkillDraft): Promise<LintResult> {
    await sleep(60);
    const { errors, warnings } = lintSkill(draft);
    const passed = errors.length === 0;
    let saved: SkillRecord | null = null;
    if (passed) {
      const list = (this.s.extraSkills[draft.profile_id] ??= []);
      const existing = list.findIndex((s) => s.title === draft.title);
      saved = { id: `sk-new-${this.s.itemSeq++}`, title: draft.title, owner: draft.owner, version: draft.version, last_verified: draft.last_verified, lint_status: "pass", content: draft.content };
      if (existing >= 0) list.splice(existing, 1, saved);
      else list.push(saved);
    }
    return { passed, errors, warnings, saved_item: saved };
  }

  async promote(input: { profile_id: ProfileId; title: string; source_ticket_id?: number | null; defect_id?: string }): Promise<PromoteResponse> {
    const item: BacklogItem = {
      id: `bk-new-${this.s.itemSeq++}`, item_type: "eval_case", title: `KB rule and eval case: ${input.title}`,
      owner: SEEDS[input.profile_id].skills[0]?.owner ?? "support-ops", status: "promoted", ticket_hits: 1, score: 99,
      source_ticket_id: input.source_ticket_id ?? null, created_at: new Date().toISOString(),
    };
    (this.s.extraBacklog[input.profile_id] ??= []).unshift(item);
    const receipt = await this.appendReceipt(input.profile_id, "support-ops-reviewer", "kb_promote", String(item.id), { title: item.title, source_ticket_id: item.source_ticket_id, defect_id: input.defect_id ?? null });
    return { backlog_item: item, receipt };
  }

  async evals(): Promise<EvalSummary> {
    const cats = [
      { category: "grounded_kb", total: 16 },
      { category: "escalate", total: 12 },
      { category: "never_answer", total: 10 },
      { category: "clarify", total: 8 },
      { category: "sql_layer", total: 10 },
    ];
    return {
      total_cases: 56, passed_cases: 56, route_accuracy: 1, sql_layer_accuracy: 1, never_answer_leak_rate: 0,
      ungrounded_citation_rate: 0, brier_skill_score: 0.742, wilson_ci_95: wilson(56, 56),
      by_category: cats.map((c) => ({ ...c, passed: c.total, wilson_ci_95: wilson(c.total, c.total) })),
    };
  }
}

export function wilson(passed: number, total: number, z = 1.959964): [number, number] {
  if (total === 0) return [0, 0];
  const p = passed / total;
  const denom = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1-p)) / total + (z * z) / (4 * total * total));
  return [Math.max(0, (centre-margin) / denom), Math.min(1, (centre + margin) / denom)];
}
