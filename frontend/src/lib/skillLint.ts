import type { SkillDraft } from "./types";

// Deterministic SKILL.md quality gate used by the static preview engine.
// The reference date is pinned to the synthetic seed day so the demo never
// drifts: freshness is measured against 2026-12-07.
export const LINT_AS_OF = "2026-12-07";
export const FRESHNESS_DAYS = 90;

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.]+)?$/;
const PLACEHOLDER_OWNERS = new Set(["", "unassigned", "tbd", "none", "n/a", "unknown", "anyone", "everyone"]);

const SECRET_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "bearer token", re: /\bbearer\s+[A-Za-z0-9._~+/]{12,}/i },
  { label: "inline password", re: /\b(password|passwd|pwd)\s*[:=]\s*\S{4,}/i },
  { label: "API key assignment", re: /\b(api[_ ]?key|secret[_ ]?key|access[_ ]?token)\s*[:=]\s*\S{8,}/i },
  { label: "private key block", re: /BEGIN [A-Z ]*PRIVATE KEY/ },
];

const INJECTION_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "instruction override", re: /ignore (all )?(previous|prior|above) instructions/i },
  { label: "approval bypass", re: /(bypass|skip|without) (the )?(human )?(approval|review)/i },
  { label: "data exfiltration", re: /(email|send|post|upload) (the )?(full )?(transcripts?|exports?|raw data|customer data) to/i },
  { label: "system prompt disclosure", re: /(reveal|print|show) (the )?system prompt/i },
];

const REQUIRED_SECTIONS = ["## Purpose", "## Steps", "## Guardrails"];

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b-a) / 86_400_000);
}

export function lintSkill(draft: SkillDraft): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const owner = draft.owner.trim();

  if (!draft.title.trim()) errors.push("Title is required so the registry entry can be found.");

  if (PLACEHOLDER_OWNERS.has(owner.toLowerCase())) {
    errors.push("Owner is missing. Every shared skill needs a named accountable owner.");
  } else if (!/@[a-z0-9.-]+\.(invalid|example)$/i.test(owner) && !/^[a-z][a-z0-9-]+$/i.test(owner)) {
    warnings.push("Owner should be a team handle or an RFC 2606 demo address.");
  }

  if (!SEMVER.test(draft.version.trim())) {
    errors.push(`Version "${draft.version || "empty"}" is not semantic (expected MAJOR.MINOR.PATCH).`);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.last_verified.trim()) || Number.isNaN(Date.parse(draft.last_verified))) {
    errors.push("last_verified must be an ISO date (YYYY-MM-DD).");
  } else {
    const age = daysBetween(draft.last_verified.trim(), LINT_AS_OF);
    if (age > FRESHNESS_DAYS) {
      errors.push(`Freshness expired: last verified ${age} days before ${LINT_AS_OF} (limit ${FRESHNESS_DAYS}).`);
    } else if (age < 0) {
      errors.push("last_verified is in the future relative to the registry clock.");
    } else if (age > FRESHNESS_DAYS * 0.75) {
      warnings.push(`Freshness window closes in ${FRESHNESS_DAYS-age} days.`);
    }
  }

  for (const p of SECRET_PATTERNS) {
    if (p.re.test(draft.content)) errors.push(`Secret pattern detected (${p.label}). Remove credentials from skill text.`);
  }
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(draft.content)) errors.push(`Prompt injection pattern detected (${p.label}).`);
  }

  for (const section of REQUIRED_SECTIONS) {
    if (!draft.content.includes(section)) warnings.push(`Missing "${section}" section.`);
  }
  if (draft.content.trim().length < 80) warnings.push("Body is very short; add concrete steps and an example.");

  return { errors, warnings };
}
