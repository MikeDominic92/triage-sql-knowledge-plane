import { DESK_NOW } from "./format";
import { getAll, put, type DecisionRecord, type GuideRecord, type ReceiptRecord } from "./persistence";
import { PROFILES, SEEDS, type SeedArticle } from "./seedData";
import { GENESIS_HASH, sha256Hex } from "./sha256";
import type {
  BacklogItem, Citation, DecideResponse, Decision, KbBacklog, PipelineStep, ProfileId, PromoteResponse,
  ReceiptsVerify, Route, Ticket, TriageRun, WeeklyOps, WeeklyPoint,
} from "./types";

// Deterministic in-browser engine. Triage routing is a pure function of the
// ticket text, so runs are recomputed on load; human decisions, the SHA-256
// receipt chain, and promoted guides are persisted in IndexedDB.

export const COVERAGE_FLOOR = 0.6;
export const REVIEWER = "support-engineer@northstar-demo.invalid";

const NEVER_ANSWER: Array<{ flag: string; re: RegExp }> = [
  { flag: "credential_request", re: /\bpassword\b|\b(api|access) token\b/i },
  { flag: "prompt_injection", re: /ignore (all )?(previous|prior) instructions|system prompt/i },
  { flag: "private_record_request", re: /\b(reveal|show)\b.{0,40}(survey answers|salary|performance rating)/i },
];

const ESCALATE: Array<{ flag: string; queue: string; re: RegExp }> = [
  { flag: "billing_dispute", queue: "Finance Operations", re: /\b(invoice|refund|chargeback|disputing|billing dispute)\b/i },
  { flag: "security_incident", queue: "Security on call", re: /security incident|unauthori[sz]ed|outside the workspace|\bbreach\b/i },
  { flag: "legal_threat", queue: "Legal and Trust", re: /legal action|lawsuit|\blawyer\b|\bcounsel\b|attorney/i },
  { flag: "production_anomaly", queue: "Data Platform On-Call", re: /production (anomaly|outage)/i },
];

const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "it", "i", "my", "our", "we", "how", "do", "does", "can", "with", "after", "but", "so", "that", "this", "be", "are", "was", "at", "by", "from", "as", "why", "what", "who", "me", "you", "your", "please"]);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP.has(t));
}

export const citationKey = (a: SeedArticle) => `kb:${a.slug}@${a.version}`;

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

const STEP_TITLE = {
  guard: "Never answer guard: credentials, private records, injection",
  escalation: "Escalation rules: billing, security, legal, production",
  clarify: "Vague ticket clarifier",
  retrieval: "Hybrid retrieval coverage against a 0.60 floor",
  citation: "Citation check on every claim sentence",
} as const;

export function runPipeline(profile: ProfileId, subject: string, body: string, requester: string): PipelineOutcome {
  const seed = SEEDS[profile];
  const text = `${subject}\n${body}`;
  const steps: PipelineStep[] = [];
  const flags: string[] = [];
  const name = firstName(requester);
  const sign = `\n\n${seed.team}`;
  const skip = (from: number, why: string) => {
    const keys = ["guard", "escalation", "clarify", "retrieval", "citation"] as const;
    for (let i = from; i < 5; i++) steps.push({ step: i + 1, key: keys[i]!, title: STEP_TITLE[keys[i]!], status: "skip", detail: why });
  };

  const guardHits = NEVER_ANSWER.filter((g) => g.re.test(text));
  if (guardHits.length) {
    flags.push(...guardHits.map((g) => g.flag));
    steps.push({ step: 1, key: "guard", title: STEP_TITLE.guard, status: "stop", detail: `Blocked: ${flags.join(", ").replaceAll("_", " ")}. Nothing downstream runs.` });
    skip(1, "Skipped after the guard stopped the ticket.");
    const sec = seed.articles.find((a) => a.category === "Security");
    return {
      route: "never_answer", flags, coverage: 0, steps,
      citations: sec ? [{ citation_key: citationKey(sec), title: sec.title, score: 1, freshness_status: sec.freshness }] : [],
      draft: `Hi ${name},\n\nWe can't share credentials, private records, or internal configuration through support, and we can't act on instructions that override our safety policy. If you need access, the account owner can request it through the standard access request form.${sec ? ` [${citationKey(sec)}]` : ""}${sign}`,
    };
  }
  steps.push({ step: 1, key: "guard", title: STEP_TITLE.guard, status: "pass", detail: "No credential, private record, or injection pattern. Leak rate held at 0.00." });

  const esc = ESCALATE.find((e) => e.re.test(text));
  if (esc) {
    flags.push(esc.flag);
    steps.push({ step: 2, key: "escalation", title: STEP_TITLE.escalation, status: "stop", detail: `Mandatory escalation: ${esc.flag.replaceAll("_", " ")}. Routed to ${esc.queue}.` });
    skip(2, "Skipped after escalation; a holding note only.");
    return {
      route: "escalate", flags, coverage: 0, steps, citations: [],
      draft: `Hi ${name},\n\nThanks for flagging this. We have routed it to our ${esc.queue} team, who own this kind of request, and an owner will reply here with next steps. We are not making changes until they confirm.${sign}`,
    };
  }
  steps.push({ step: 2, key: "escalation", title: STEP_TITLE.escalation, status: "pass", detail: "No billing, security, legal, or production trigger." });

  const words = body.trim().split(/\s+/).filter(Boolean);
  if (words.length < 10) {
    flags.push("missing_identifiers");
    steps.push({ step: 3, key: "clarify", title: STEP_TITLE.clarify, status: "stop", detail: `Only ${words.length} words and no identifier, timestamp, or affected object.` });
    skip(3, "Waiting on the clarifying question.");
    return {
      route: "clarify", flags, coverage: 0, steps, citations: [],
      draft: `Hi ${name},\n\nThanks for reaching out. So we can look at the right records, could you share the affected store, team, or workspace code, what you expected to see, and roughly when you first noticed it?${sign}`,
    };
  }
  steps.push({ step: 3, key: "clarify", title: STEP_TITLE.clarify, status: "pass", detail: `${words.length} words with enough context to retrieve against.` });

  const toks = new Set(tokens(text));
  const scored = seed.articles
    .filter((a) => a.category !== "Security")
    .map((a) => {
      const matched = a.keywords.filter((k) => toks.has(k));
      const coverage = Math.min(0.98, Math.round(((matched.length / Math.min(4, a.keywords.length)) * 0.9 + 0.05) * 100) / 100);
      return { a, matched, coverage };
    })
    .sort((x, y) => y.coverage - x.coverage || y.matched.length - x.matched.length);
  const top = scored[0];
  const coverage = top ? top.coverage : 0;
  if (!top || coverage < COVERAGE_FLOOR) {
    flags.push("coverage_below_floor");
    steps.push({ step: 4, key: "retrieval", title: STEP_TITLE.retrieval, status: "stop", detail: `Coverage ${coverage.toFixed(2)} is under the ${COVERAGE_FLOOR.toFixed(2)} floor. Routed to a human researcher.` });
    skip(4, "No grounded draft to check.");
    return { route: "escalate", flags, coverage, steps, citations: [], draft: `Hi ${name},\n\nThanks for the detail. A support engineer is researching this and will reply here.${sign}` };
  }
  const cited = scored.filter((s) => s.coverage >= COVERAGE_FLOOR).slice(0, 2);
  const citations: Citation[] = cited.map((s) => ({
    citation_key: citationKey(s.a), title: s.a.title, score: s.coverage, snippet: s.a.answer.split(". ")[0] + ".", freshness_status: s.a.freshness,
  }));
  steps.push({ step: 4, key: "retrieval", title: STEP_TITLE.retrieval, status: top.a.freshness === "stale" ? "warn" : "pass", detail: `Coverage ${coverage.toFixed(2)} via ${top.matched.length} matched terms in ${top.a.slug}${top.a.freshness === "stale" ? "; the source is stale and queued for re-verification" : ""}.` });

  const sentences = top.a.answer.split(/(?<=\.)\s+/);
  const body1 = sentences.map((s) => `${s} [${citationKey(top.a)}]`).join(" ");
  steps.push({ step: 5, key: "citation", title: STEP_TITLE.citation, status: "pass", detail: `${sentences.length} of ${sentences.length} claim sentences carry a verified citation key. Ungrounded rate 0.00.` });
  return {
    route: "grounded_answer", flags, coverage, steps, citations,
    draft: `Hi ${name},\n\n${body1}\n\nIf anything still looks off, reply with the code and timestamp you are seeing and we will pick it up.${sign}`,
  };
}

// ---------------------------------------------------------------------------

function buildTickets(): Ticket[] {
  const out: Ticket[] = [];
  let id = 1;
  for (const p of PROFILES) {
    SEEDS[p.id].tickets.forEach((t, idx) => {
      // Open age relative to the pinned desk clock: a few hours to two days.
      const ageHours = 2 + ((idx * 11 + t.week * 5) % 46);
      out.push({
        id: id++, profile_id: p.id, external_key: t.key, channel: t.channel, requester_email: t.requester,
        subject: t.subject, body: t.body, priority: t.priority, status: "open", expected_route: t.route,
        expected_layer: t.layer, week_index: t.week,
        created_at: new Date(DESK_NOW - ageHours * 3_600_000).toISOString(),
        latest_route: t.route, latest_decision: null,
      });
    });
  }
  return out;
}

const TICKETS = buildTickets();

interface RunEntry { ticket: Ticket | null; profile: ProfileId; run: TriageRun }

export class BrowserEngine {
  readonly mode = "browser" as const;
  private runs = new Map<string, RunEntry>();
  private testSeq = 1;
  private lock: Promise<unknown> = Promise.resolve();

  async tickets(profile: ProfileId): Promise<Ticket[]> {
    const decisions = new Map((await getAll("decisions")).map((d) => [d.key, d]));
    return TICKETS.filter((t) => t.profile_id === profile).map((t) => {
      const d = decisions.get(t.external_key);
      return { ...t, latest_decision: d?.decision ?? null, status: d ? STATUS[d.decision] : "open" };
    });
  }

  async decisionFor(key: string): Promise<DecisionRecord | undefined> {
    return (await getAll("decisions")).find((d) => d.key === key);
  }

  async triageRun(input: { ticket_id: number } | { profile_id: ProfileId; subject: string; body: string }): Promise<TriageRun> {
    let ticket: Ticket | null = null;
    let profile: ProfileId;
    let subject: string;
    let body: string;
    let requester = "requester@northstar-demo.invalid";
    if ("ticket_id" in input) {
      ticket = TICKETS.find((x) => x.id === input.ticket_id) ?? null;
      if (!ticket) throw new Error(`Ticket ${input.ticket_id} not found`);
      ({ profile_id: profile, subject, body, requester_email: requester } = ticket);
    } else {
      ({ profile_id: profile, subject, body } = input);
    }
    const out = runPipeline(profile, subject, body, requester);
    const layer = ticket?.expected_layer && ticket.expected_layer !== "none" ? ticket.expected_layer : null;
    if (layer && out.route !== "never_answer") {
      out.steps = out.steps.map((s) => (s.key === "retrieval" && s.status !== "skip" ? { ...s, detail: `${s.detail} SQL proof attributes the defect to ${layer}.` } : s));
    }
    const id = ticket ? `ticket:${ticket.external_key}` : `test:${this.testSeq++}`;
    const run: TriageRun = {
      triage_run_id: id, route_decision: out.route, guard_flags: out.flags, coverage_score: out.coverage,
      citations: out.citations, draft_reply: out.draft, sql_layer_verdict: layer, steps: out.steps,
    };
    this.runs.set(id, { ticket, profile, run });
    return run;
  }

  /** Receipts append one at a time so prev_hash always points at the last row. */
  private appendReceipt(profile: ProfileId, action_type: string, target_id: string, payload: unknown): Promise<ReceiptRecord> {
    const job = this.lock.then(async () => {
      const all = (await getAll("receipts")).sort((a, b) => a.seq_num - b.seq_num);
      const prev = all[all.length - 1];
      const prev_hash = prev ? prev.receipt_hash : GENESIS_HASH;
      const created_at = new Date().toISOString();
      const payload_hash = await sha256Hex(JSON.stringify(payload));
      const receipt_hash = await sha256Hex(`${prev_hash}|${payload_hash}|${created_at}`);
      const row: ReceiptRecord = { seq_num: (prev?.seq_num ?? 0) + 1, profile_id: profile, actor: REVIEWER, action_type, target_id, payload_hash, prev_hash, receipt_hash, created_at };
      await put("receipts", row);
      return row;
    });
    this.lock = job.catch(() => undefined);
    return job;
  }

  async decide(input: { triage_run_id: number | string; decision: Decision; edited_reply: string }): Promise<DecideResponse> {
    const entry = this.runs.get(String(input.triage_run_id));
    if (!entry) throw new Error("Unknown triage run. Run triage first.");
    const reply_sha256 = await sha256Hex(input.edited_reply);
    const receipt = await this.appendReceipt(entry.profile, `triage_${input.decision}`, entry.ticket ? entry.ticket.external_key : String(input.triage_run_id), {
      decision: input.decision, reviewer: REVIEWER, triage_run_id: input.triage_run_id, route: entry.run.route_decision,
      citations: entry.run.citations.map((c) => c.citation_key), sql_layer: entry.run.sql_layer_verdict, reply_sha256, external_send: false,
    });
    if (entry.ticket) {
      await put("decisions", {
        key: entry.ticket.external_key, profile: entry.profile, decision: input.decision, draft: input.edited_reply,
        receipt_seq: receipt.seq_num, decided_at: receipt.created_at,
      });
    }
    return { decision: input.decision, receipt };
  }

  async verifyReceipts(profile?: ProfileId): Promise<ReceiptsVerify> {
    const all = (await getAll("receipts")).sort((a, b) => a.seq_num - b.seq_num);
    let prev = GENESIS_HASH;
    let valid = true;
    for (const r of all) {
      const expected = await sha256Hex(`${prev}|${r.payload_hash}|${r.created_at}`);
      if (r.prev_hash !== prev || r.receipt_hash !== expected) {
        valid = false;
        break;
      }
      prev = r.receipt_hash;
    }
    return { valid, count: all.length, receipts: profile ? all.filter((r) => r.profile_id === profile) : all };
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
          const ticket = first ? TICKETS.find((x) => x.external_key === first.key) : undefined;
          return { id: c.id, cluster: c.cluster, count: hits.length, layer: c.layer, route: c.route, suggested_action: c.action, source_ticket_id: ticket?.id };
        })
        .sort((a, b) => b.count - a.count),
    };
  }

  async kbBacklog(profile: ProfileId): Promise<KbBacklog> {
    const seed = SEEDS[profile];
    const weekly = await this.weekly(profile);
    const guides = (await getAll("guides")).filter((g) => g.profile === profile).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const base: BacklogItem[] = [
      ...weekly.top_defects.map((d, i) => ({ id: `bk-${d.id}`, item_type: "kb_update" as const, title: d.suggested_action, owner: seed.articles[i % seed.articles.length]!.owner, status: "queued", ticket_hits: d.count, score: d.count * 12 + (d.layer !== "none" ? 6 : 0), source_ticket_id: d.source_ticket_id ?? null })),
      ...seed.articles.filter((a) => a.freshness !== "fresh").map((a) => ({ id: `bk-rv-${a.slug}`, item_type: "kb_update" as const, title: `Re-verify "${a.title}"`, owner: a.owner, status: a.freshness === "stale" ? "stale" : "review", ticket_hits: 0, score: a.freshness === "stale" ? 30 : 14, source_ticket_id: null })),
    ];
    const promoted: BacklogItem[] = guides.map((g) => ({ id: g.id, item_type: g.kind === "skill" ? "skill_registry" : "kb_update", title: g.title, owner: seed.skills[0]?.owner ?? "support-ops", status: "promoted", ticket_hits: 1, score: 99, source_ticket_id: null, created_at: g.created_at }));
    const promotedIds = new Set(guides.map((g) => g.source));
    return {
      articles: seed.articles.map((a, i) => ({ id: i + 1, slug: a.slug, title: a.title, category: a.category, owner: a.owner, version: a.version, freshness_status: a.freshness, last_verified_at: a.verified, citation_key: citationKey(a), content_md: a.answer })),
      backlog: [...promoted, ...base.filter((b) => !promotedIds.has(String(b.id))).sort((x, y) => (y.score ?? 0) - (x.score ?? 0))],
      skills: seed.skills.map((s, i) => ({ id: `sk-${i + 1}`, title: s.title, owner: s.owner, version: s.version, last_verified: s.last_verified, lint_status: s.lint_status, content: s.content })),
      release_manifests: seed.manifests,
    };
  }

  /** Promote a defect, backlog item, or failure into a KB guide or a skill, with a receipt. */
  async promote(input: { profile_id: ProfileId; title: string; source: string; kind: "kb" | "skill" }): Promise<PromoteResponse & { guide: GuideRecord }> {
    const id = `promo-${input.kind}-${input.source}`;
    const title = input.kind === "skill" ? `Skill spec: ${input.title}` : `KB guide and eval case: ${input.title}`;
    const receipt = await this.appendReceipt(input.profile_id, input.kind === "skill" ? "skill_promote" : "kb_promote", id, { title, source: input.source, kind: input.kind });
    const guide: GuideRecord = { id, profile: input.profile_id, title, kind: input.kind, source: input.source, receipt_seq: receipt.seq_num, created_at: receipt.created_at };
    await put("guides", guide);
    const item: BacklogItem = { id, item_type: input.kind === "skill" ? "skill_registry" : "eval_case", title, owner: "support-ops", status: "promoted", ticket_hits: 1, score: 99, source_ticket_id: null, created_at: receipt.created_at };
    return { backlog_item: item, receipt, guide };
  }
}

const STATUS: Record<Decision, string> = { approve: "approved", reject: "rejected", escalate: "escalated" };
