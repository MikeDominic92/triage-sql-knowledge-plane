import type { DemoKind, ViewId } from "./context";
import type { Layer, ProfileId } from "./types";

// Plain English summary for recruiters and hiring managers, one per preset.
// Every number below is a verified figure from the candidate's track record.

export interface ProofPoint {
  lead: string;
  rest: string;
}

export interface Glance {
  solves: string;
  proof: [ProofPoint, ProofPoint, ProofPoint];
  action: { label: string; kind: DemoKind };
}

const SATISFACTION: ProofPoint = { lead: "99%", rest: "satisfaction, 100% on time, 35 to 50 cases weekly" };
const TENURE: ProofPoint = { lead: "10+ years", rest: "of B2B support and integration engineering" };

export const GLANCE: Record<ProfileId, Glance> = {
  "afresh-supply-chain-sql": {
    solves: "When a store's stock numbers look wrong, this shows in seconds whether the supplier feed, the data processing step, or the dashboard caused it.",
    proof: [
      TENURE,
      { lead: "500+", rest: "logged defect fixes and 480+ Python automation scripts" },
      SATISFACTION,
    ],
    action: { label: "See Store Data Check", kind: "sql" },
  },
  "circana-ai-skills-desk": {
    solves: "Answers employee questions about the company's chat assistants and stops unsafe or ownerless shared instructions before anyone reuses them.",
    proof: [
      { lead: "40", rest: "reusable workflow skills behind 11 safety gates" },
      { lead: "942-page", rest: "knowledge library with 231 tamper-proof audit receipts" },
      { lead: "15,800+", rest: "agent runs and open-source VendorAuditAI" },
    ],
    action: { label: "See Unsafe Skill Blocked", kind: "lint" },
  },
  "15five-ai-support-ops": {
    solves: "Checks every week that the customer support chatbot gives correct, current answers and hands sensitive questions to a real person.",
    proof: [
      { lead: "122", rest: "live AI-assisted tickets, 47% approved with zero edits" },
      { lead: "5x", rest: "monthly ticket growth with only 3 reopened" },
      SATISFACTION,
    ],
    action: { label: "See Private Info Protected", kind: "blocked" },
  },
  "linear-async-support": {
    solves: "Drafts calm, sourced replies to developer questions, flags urgent problems for a person, and turns repeat questions into reusable guides.",
    proof: [
      TENURE,
      { lead: "Former", rest: "AWS Cloud Support Engineer, 10 active certifications" },
      { lead: "122", rest: "live AI-assisted tickets with only 3 reopened" },
    ],
    action: { label: "See Developer Question Answered", kind: "answer" },
  },
};

/** The view each showcase opens before it runs. */
export const DEMO_VIEW: Record<DemoKind, ViewId> = {
  sql: "sql",
  lint: "knowledge",
  blocked: "triage",
  answer: "triage",
};

/** Where a data problem started, in words a non engineer reads at a glance. */
export const LAYER_PLAIN: Record<Layer, string> = {
  upstream_data: "the incoming source data",
  etl_mapping: "the data processing step",
  ui_output: "the dashboard display",
  none: "no data stage",
};

export const TAKEAWAY = {
  sqlFault: (layer: Layer, ms: number) =>
    `Traced the mismatch to ${LAYER_PLAIN[layer]} in ${ms < 1000 ? "under a second" : `${(ms / 1000).toFixed(1)} seconds`}, so the right team fixes the real cause first and nobody loses a day guessing.`,
  sqlClean: "All three data stages match, so the team can rule out the data in seconds and look elsewhere.",
  lint: (n: number) =>
    `Stopped an unsafe shared skill with ${n} ${n === 1 ? "problem" : "problems"} before anyone could reuse it, so risky instructions never reach employees.`,
  blocked: "A request for someone else's private information was refused before any reply was written, so sensitive data stays protected without anyone catching it by hand.",
  answer: "The reply was drafted only from verified guides with every claim linked to its source, and nothing is sent until a person approves it.",
  failed: "The check could not finish this time. Open the view below to run it by hand.",
};
