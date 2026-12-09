import { mulberry32 } from "./lineage";
import { PROFILES, SEED } from "./seedData";
import type { ProfileId } from "./types";

// AI answer failure ledger and weekly automation series, generated per edition
// from seed 20261207. Each failure is classed as one of three root causes:
//   retrieval      the right guide exists but was not retrieved
//   content        the guide was retrieved but is wrong, stale, or missing a step
//   product_truth  the product itself behaves differently from what docs say

export type FailureClass = "retrieval" | "content" | "product_truth";
export const FAILURE_CLASSES: FailureClass[] = ["retrieval", "content", "product_truth"];
export const FAILURE_LABEL: Record<FailureClass, string> = {
  retrieval: "Retrieval",
  content: "Content",
  product_truth: "Product truth",
};
export const FAILURE_HINT: Record<FailureClass, string> = {
  retrieval: "Right guide exists, wrong one retrieved. Fix the index or synonyms.",
  content: "Guide retrieved but wrong or stale. Fix the article.",
  product_truth: "Product behaves differently than documented. File with engineering.",
};

export interface Failure {
  id: string;
  question: string;
  answer: string;
  evidence: string;
  seeded: FailureClass;
  week: string;
}

type Raw = [string, string, string, FailureClass];

const RAW: Record<ProfileId, Raw[]> = {
  "afresh-supply-chain-sql": [
    ["How do I resync the forecast after a late shipment file?", "Told the user to rerun the nightly job manually.", "Guide late-shipment-resync exists with the self serve button; retrieval ranked an old ops note first.", "retrieval"],
    ["Why does store 412 variance show 140 percent?", "Said the ETL rows were wrong.", "SQL proof shows ETL matches receipts; the dashboard reads a stale snapshot.", "product_truth"],
    ["What is the cutoff for same day order changes?", "Quoted 14:00 local.", "Help article still says 14:00; policy moved to 12:00 in November.", "content"],
    ["How do I confirm a duplicate UPC mapping?", "Answered with the orphan shipment check.", "Duplicate UPC guide exists under item data; synonyms for UPC missing from the index.", "retrieval"],
    ["Can store leads override order quantities?", "Said overrides are disabled.", "Override is available to store leads since release 4.2; docs never updated.", "content"],
    ["Why did the forecast drop on Saturday at store 412?", "Recommended retraining the model.", "Daily rollup buckets by UTC; product groups days wrong for Pacific stores.", "product_truth"],
  ],
  "circana-ai-skills-desk": [
    ["Can the assistant summarize a panel export over 50 MB?", "Said any size works.", "Guide states the 50 MB limit; answer ignored the retrieved passage.", "content"],
    ["Who owns the pricing elasticity skill?", "Named a team that was reorganized.", "Registry owner field updated last week; the cached article lists the old team.", "content"],
    ["How do I share a skill with another workspace?", "Answered with the export steps.", "Sharing guide exists; query terms matched the export article instead.", "retrieval"],
    ["Does the deck helper keep client names out of slides?", "Said yes, always.", "Product redacts only in the approved template; free form slides keep names.", "product_truth"],
    ["Where do I report a skill that gives wrong numbers?", "Pointed to the general help form.", "Skill defect intake guide exists; it was not in the retrieval index.", "retrieval"],
    ["Why does usage for WS-FIN not match the registry?", "Blamed the assistant client.", "Five usage events were dropped by the registry sync before ETL.", "product_truth"],
  ],
  "15five-ai-support-ops": [
    ["How do I reopen a closed review cycle?", "Gave steps from the old admin panel.", "Article describes the previous UI; the button moved in the November release.", "content"],
    ["Why does the Sales goals dashboard show 42 percent?", "Said managers had not entered check-ins.", "Check-ins are complete; the dashboard reads a stale snapshot.", "product_truth"],
    ["Can employees see their manager's private notes?", "Answered from the sharing settings guide.", "Private notes guide exists; retrieval ranked a general privacy page first.", "retrieval"],
    ["How long are survey answers retained?", "Quoted 24 months.", "Retention moved to 18 months; help center article is stale.", "content"],
    ["How do I export goals for one team?", "Explained a full company export.", "Team filtered export guide exists but uses the word segment, not team.", "retrieval"],
    ["Why do kudos counts differ between web and mobile?", "Said it was a caching delay.", "Mobile counts exclude archived users; product behavior, not docs.", "product_truth"],
  ],
  "linear-async-support": [
    ["Why are webhook retries arriving hours late?", "Said retries are instant.", "Retry backoff guide documents exponential delay; answer used an old FAQ.", "content"],
    ["Why are team WEB issues missing in the reporting view?", "Blamed the client filter.", "Five parent events have no child rows after ETL; dropped by ETL.", "product_truth"],
    ["How do I bulk move issues between cycles?", "Answered with project moves.", "Cycle move guide exists; retrieval matched project instead of cycle.", "retrieval"],
    ["Do archived labels still sync to the API?", "Said archived labels are deleted.", "API returns archived labels with a flag; article predates the change.", "content"],
    ["How do I rotate a webhook signing secret?", "Gave the personal token steps.", "Signing secret guide exists under integrations; not indexed for rotate.", "retrieval"],
    ["Why does the external id map to two issues?", "Said external ids are unique.", "ETL maps one external id to two records in TEAM-IOS; product bug.", "product_truth"],
  ],
};

export function failuresFor(profile: ProfileId): Failure[] {
  const prefix = { "afresh-supply-chain-sql": "AF", "circana-ai-skills-desk": "SK", "15five-ai-support-ops": "HR", "linear-async-support": "DV" }[profile];
  return RAW[profile].map(([question, answer, evidence, seeded], i) => ({
    id: `${prefix}-${301 + i}`,
    question, answer, evidence, seeded,
    week: `W${49 + (i % 4)}`,
  }));
}

export interface AutomationPoint {
  week: string;
  conversations: number;
  quiet_closed: number;
  verified: number;
  reopened: number;
  takeovers: number;
  raw_rate: number;
  verified_rate: number;
}

/**
 * Raw automation rate counts every conversation the bot closed, including
 * conversations that simply went quiet for 24 hours. Quality adjusted rate
 * counts only verified resolutions: no reopen and no human takeover.
 */
export function automationSeries(profile: ProfileId): AutomationPoint[] {
  const idx = PROFILES.findIndex((p) => p.id === profile);
  const rand = mulberry32(SEED + 101 * (idx + 1));
  const out: AutomationPoint[] = [];
  for (let w = 0; w < 8; w++) {
    const conversations = 180 + Math.floor(rand() * 60);
    const verified = Math.round(conversations * (0.36 + w * 0.012 + rand() * 0.04));
    const quiet_closed = Math.round(conversations * (0.2 + rand() * 0.05));
    const reopened = Math.round(quiet_closed * (0.25 + rand() * 0.1));
    const takeovers = Math.round(conversations * (0.06 + rand() * 0.03));
    out.push({
      week: `W${45 + w}`,
      conversations, quiet_closed, verified, reopened, takeovers,
      raw_rate: (verified + quiet_closed) / conversations,
      verified_rate: verified / conversations,
    });
  }
  return out;
}
