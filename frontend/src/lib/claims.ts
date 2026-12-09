import raw from "../../../claims.json";

// claims.json at the repo root is the single source of truth for every metric
// in the README, this UI (data-claim attributes), and resumes.
export const CLAIMS = raw;
export const METRICS = raw.metrics;
export const EVAL_GATE = `${raw.metrics.passed_cases}/${raw.metrics.total_cases}`;
export const BSS = raw.metrics.brier_skill_score.toFixed(4);
