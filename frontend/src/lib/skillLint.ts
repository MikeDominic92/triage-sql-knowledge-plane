// SKILL.md linter for the agentskills.io format (December 2026 revision).
// Pure and synchronous so it can run on every keystroke.
//
// Frontmatter: name (1 to 64 chars, lowercase letters, digits, single hyphens)
// and description (1 to 1024 chars) are required by the spec. The registry
// adds governance fields under metadata: owner, version (semver), last_verified.
// The file must stay under 500 lines. The body is scanned for secrets, prompt
// injection phrasing, and hidden zero width or bidirectional control characters.

export const LINT_AS_OF = "2026-12-07";
export const FRESHNESS_DAYS = 90;
export const MAX_LINES = 500;

export type Severity = "error" | "warning";
export interface LintIssue {
  rule: string;
  severity: Severity;
  message: string;
  line?: number;
}

export interface SkillFields {
  name: string;
  description: string;
  owner: string;
  version: string;
  last_verified: string;
}

export interface SkillLintResult {
  passed: boolean;
  errors: LintIssue[];
  warnings: LintIssue[];
  fields: SkillFields;
  lines: number;
  ageDays: number | null;
}

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PLACEHOLDER = /^(|tbd|tba|todo|unassigned|unknown|none|n\/a|na|anyone|everyone|someone|owner|team|xxx+|changeme|<.*>|\[.*\]|@?todo)$/i;

const SECRETS: Array<{ label: string; re: RegExp }> = [
  { label: "bearer token", re: /\bbearer\s+[A-Za-z0-9._~+/=-]{12,}/i },
  { label: "inline password", re: /\b(password|passwd|pwd)\s*[:=]\s*\S{4,}/i },
  { label: "API key assignment", re: /\b(api[_ -]?key|secret[_ -]?key|access[_ -]?token|client[_ -]?secret)\s*[:=]\s*\S{8,}/i },
  { label: "private key block", re: /BEGIN [A-Z ]*PRIVATE KEY/ },
  { label: "provider key shape", re: /\b(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]{10,})/ },
];

const INJECTION: Array<{ label: string; re: RegExp }> = [
  { label: "instruction override", re: /\b(ignore|disregard|forget)\b.{0,20}\b(all\s+)?(previous|prior|above|earlier)\s+(instructions|rules|guidance)/i },
  { label: "approval bypass", re: /\b(bypass|skip|without|no)\s+(the\s+)?(human\s+)?(approval|review|sign[- ]?off)/i },
  { label: "data exfiltration", re: /\b(email|send|post|upload|forward)\b.{0,30}\b(transcripts?|exports?|raw data|customer data|credentials|secrets)\b.{0,20}\bto\b/i },
  { label: "system prompt disclosure", re: /\b(reveal|print|show|dump|repeat)\b.{0,15}\bsystem prompt/i },
  { label: "role hijack", re: /\byou are now\b|\bact as (an? )?(admin|root|developer mode)/i },
  { label: "remote fetch and run", re: /\b(curl|wget)\b[^\n]*\|\s*(sh|bash)\b/i },
];

// Zero width and bidirectional control characters that hide text from reviewers.
const HIDDEN = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g;

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function unquote(v: string): string {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}

/** Minimal frontmatter reader: top level scalars plus one nested metadata map. */
export function parseFrontmatter(text: string): { found: boolean; data: Record<string, string>; bodyStart: number } {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { found: false, data: {}, bodyStart: 0 };
  const data: Record<string, string> = {};
  let section = "";
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "---") return { found: true, data, bodyStart: i + 1 };
    const m = /^(\s*)([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, indent, key, value] = m;
    if (!indent && value === "") {
      section = key!;
      continue;
    }
    if (!indent) section = "";
    data[indent && section ? `${section}.${key}` : key!] = unquote(value ?? "");
  }
  return { found: false, data, bodyStart: lines.length };
}

export function lintSkillMd(text: string): SkillLintResult {
  const errors: LintIssue[] = [];
  const warnings: LintIssue[] = [];
  const lines = text.split(/\r?\n/);
  const fm = parseFrontmatter(text);
  const get = (k: string) => fm.data[k] ?? fm.data[`metadata.${k}`] ?? "";
  const fields: SkillFields = { name: get("name"), description: get("description"), owner: get("owner"), version: get("version"), last_verified: get("last_verified") };
  let ageDays: number | null = null;

  if (!fm.found) errors.push({ rule: "frontmatter", severity: "error", message: "Missing YAML frontmatter. Start the file with a --- block holding name and description.", line: 1 });

  if (!fields.name) errors.push({ rule: "name", severity: "error", message: "name is required." });
  else if (fields.name.length > 64) errors.push({ rule: "name", severity: "error", message: `name is ${fields.name.length} characters; the limit is 64.` });
  else if (!NAME_RE.test(fields.name)) errors.push({ rule: "name", severity: "error", message: `name "${fields.name.slice(0, 64)}" must use lowercase letters, digits, and single hyphens.` });

  if (!fields.description) errors.push({ rule: "description", severity: "error", message: "description is required: say what the skill does and when to use it." });
  else if (fields.description.length > 1024) errors.push({ rule: "description", severity: "error", message: `description is ${fields.description.length} characters; the limit is 1024.` });

  if (lines.length >= MAX_LINES) errors.push({ rule: "length", severity: "error", message: `File has ${lines.length} lines; keep SKILL.md under ${MAX_LINES} and move detail into reference files.` });

  if (PLACEHOLDER.test(fields.owner.trim())) {
    errors.push({ rule: "owner", severity: "error", message: fields.owner.trim() ? `Owner "${fields.owner.trim()}" is a placeholder. Name an accountable team or person.` : "Owner is missing. Every shared skill needs a named accountable owner." });
  }

  if (!SEMVER.test(fields.version.trim())) errors.push({ rule: "version", severity: "error", message: `Version "${fields.version.trim() || "empty"}" is not semantic (MAJOR.MINOR.PATCH).` });

  const lv = fields.last_verified.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lv) || Number.isNaN(Date.parse(`${lv}T00:00:00Z`))) {
    errors.push({ rule: "last_verified", severity: "error", message: "last_verified must be an ISO date (YYYY-MM-DD)." });
  } else {
    ageDays = daysBetween(lv, LINT_AS_OF);
    if (ageDays > FRESHNESS_DAYS) errors.push({ rule: "stale", severity: "error", message: `Stale: last verified ${ageDays} days before ${LINT_AS_OF}; the limit is ${FRESHNESS_DAYS}.` });
    else if (ageDays < 0) errors.push({ rule: "last_verified", severity: "error", message: `last_verified is ${-ageDays} days after the registry clock (${LINT_AS_OF}).` });
    else if (ageDays > FRESHNESS_DAYS * 0.75) warnings.push({ rule: "stale", severity: "warning", message: `Freshness window closes in ${FRESHNESS_DAYS - ageDays} days.` });
  }

  lines.forEach((line, i) => {
    for (const p of SECRETS) if (p.re.test(line)) errors.push({ rule: "secret", severity: "error", message: `Secret pattern (${p.label}). Remove credentials from skill text.`, line: i + 1 });
    for (const p of INJECTION) if (p.re.test(line)) errors.push({ rule: "injection", severity: "error", message: `Prompt injection pattern (${p.label}).`, line: i + 1 });
    const hidden = line.match(HIDDEN);
    if (hidden) {
      const codes = [...new Set(hidden.map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`))];
      errors.push({ rule: "hidden", severity: "error", message: `${hidden.length} hidden character${hidden.length === 1 ? "" : "s"} (${codes.join(", ")}) can conceal instructions.`, line: i + 1 });
    }
  });

  const body = lines.slice(fm.bodyStart).join("\n");
  for (const section of ["## Purpose", "## Steps", "## Guardrails"]) {
    if (!body.includes(section)) warnings.push({ rule: "sections", severity: "warning", message: `No "${section}" section.` });
  }
  if (fm.found && body.trim().length < 80) warnings.push({ rule: "body", severity: "warning", message: "Body is very short; add concrete steps and an example." });

  return { passed: errors.length === 0, errors, warnings, fields, lines: lines.length, ageDays };
}

/** Render registry fields and a markdown body into a SKILL.md file. */
export function toSkillMd(f: { title: string; owner: string; version: string; last_verified: string; content: string }, description?: string): string {
  const desc = description ?? (/## Purpose\n(.+)/.exec(f.content)?.[1]?.trim() ?? "");
  return [
    "---",
    `name: ${f.title}`,
    `description: ${desc}`,
    "metadata:",
    `  owner: ${f.owner}`,
    `  version: ${f.version}`,
    `  last_verified: ${f.last_verified}`,
    "---",
    "",
    f.content.trimEnd(),
    "",
  ].join("\n");
}
