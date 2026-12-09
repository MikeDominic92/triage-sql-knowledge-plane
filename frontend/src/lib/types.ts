export type ProfileId =
  | "afresh-supply-chain-sql"
  | "circana-ai-skills-desk"
  | "15five-ai-support-ops"
  | "linear-async-support";

export type Route = "never_answer" | "escalate" | "clarify" | "grounded_answer";
export type Layer = "upstream_data" | "etl_mapping" | "ui_output" | "none";
export type Decision = "approve" | "reject" | "escalate";
export type ApiMode = "live" | "static";

export interface Profile {
  id: ProfileId;
  company_archetype: string;
  label: string;
  tagline: string;
  sample_queries: string[];
}

export interface ProfilesResponse {
  default_profile: ProfileId;
  profiles: Profile[];
}

export interface Health {
  status: string;
  db_engine: string;
  llm_mode: string;
  seeded_tickets: number;
  receipt_chain_valid: boolean;
}

export interface Ticket {
  id: number;
  profile_id: ProfileId;
  external_key: string;
  channel: string;
  requester_email: string;
  subject: string;
  body: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: string;
  expected_route?: Route;
  expected_layer?: Layer;
  week_index: number;
  created_at: string;
  latest_route?: Route | null;
  latest_decision?: Decision | null;
}

export interface Citation {
  citation_key: string;
  title: string;
  score: number;
  snippet?: string;
  freshness_status?: string;
}

export type StepStatus = "pass" | "stop" | "warn" | "skip";

export interface PipelineStep {
  step: number;
  key: "guard" | "escalation" | "clarify" | "retrieval" | "citation";
  title: string;
  status: StepStatus;
  detail: string;
}

export interface TriageRun {
  triage_run_id: number | string;
  route_decision: Route;
  guard_flags: string[];
  coverage_score: number;
  citations: Citation[];
  draft_reply: string;
  sql_layer_verdict: Layer | null;
  steps?: PipelineStep[];
}

export interface Receipt {
  seq_num: number;
  receipt_hash: string;
  prev_hash: string;
  payload_hash?: string;
  created_at: string;
  actor?: string;
  action_type?: string;
  target_id?: string;
}

export interface DecideResponse {
  decision: Decision;
  receipt: Receipt;
}

export interface ReceiptsVerify {
  valid: boolean;
  count: number;
  receipts?: Receipt[];
}

export interface SqlPreset {
  id: string;
  title: string;
  description: string;
  sql: string;
  expected_layer: Layer;
}

export interface SqlResult {
  columns: string[];
  rows: Array<Array<string | number | null>>;
  row_count: number;
  elapsed_ms: number;
  truncated: boolean;
  layer_verdict: Layer | null;
  proof_summary: string;
}

export interface SqlBlocked {
  status: number;
  error: string;
  reason: string;
  blocked_keyword?: string;
}

export interface WeeklyPoint {
  week: string;
  week_index: number;
  tickets: number;
  zero_edit_rate: number;
  reopened: number;
  grounded_coverage: number;
}

export interface DefectCluster {
  id: string;
  cluster: string;
  count: number;
  layer: Layer;
  route: Route;
  suggested_action: string;
  source_ticket_id?: number;
}

export interface WeeklyOps {
  zero_edit_rate: number;
  reopened_count: number;
  total_tickets: number;
  avg_csat: number;
  grounded_coverage: number;
  golden_pass?: { passed: number; total: number };
  weekly_series: WeeklyPoint[];
  top_defects: DefectCluster[];
}

export interface KbArticle {
  id: number;
  slug: string;
  title: string;
  category: string;
  owner: string;
  version: string;
  freshness_status: "fresh" | "stale" | "review";
  last_verified_at: string;
  citation_key: string;
  content_md?: string;
}

export interface BacklogItem {
  id: number | string;
  item_type: "kb_update" | "skill_registry" | "eval_case" | "release_check";
  title: string;
  owner: string;
  status: string;
  score?: number;
  ticket_hits?: number;
  source_ticket_id?: number | null;
  created_at?: string;
}

export interface SkillRecord {
  id: number | string;
  title: string;
  owner: string;
  version: string;
  last_verified: string;
  lint_status: "pass" | "fail" | "pending";
  lint_errors?: string[];
  content?: string;
}

export type CheckStatus = "pass" | "warn" | "block";

export interface ReleaseManifest {
  id: string;
  release: string;
  target_date: string;
  items: Array<{ label: string; status: CheckStatus; owner: string }>;
}

export interface KbBacklog {
  articles: KbArticle[];
  backlog: BacklogItem[];
  skills: SkillRecord[];
  release_manifests: ReleaseManifest[];
}

export interface SkillDraft {
  profile_id: ProfileId;
  title: string;
  owner: string;
  version: string;
  last_verified: string;
  content: string;
}

export interface LintResult {
  passed: boolean;
  errors: string[];
  warnings: string[];
  saved_item: SkillRecord | null;
}

export interface PromoteResponse {
  backlog_item: BacklogItem;
  receipt: Receipt;
}

export interface CategoryScore {
  category: string;
  total: number;
  passed: number;
  wilson_ci_95?: [number, number];
}

export interface EvalSummary {
  total_cases: number;
  passed_cases: number;
  route_accuracy: number;
  sql_layer_accuracy: number;
  never_answer_leak_rate: number;
  ungrounded_citation_rate: number;
  brier_skill_score: number;
  wilson_ci_95: [number, number];
  by_category: CategoryScore[];
}

export interface ResetResponse {
  reset: boolean;
  seed: number;
  ticket_count: number;
  receipt_count: number;
}
