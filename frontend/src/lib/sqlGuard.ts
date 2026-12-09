// Deterministic read-only SQL guard used by the static preview engine.
// It mirrors the backend sandbox contract: a single SELECT or WITH statement,
// no DDL or DML keywords anywhere outside string literals, and no comments
// hiding a second statement.

export const DENY_KEYWORDS = [
  "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "REPLACE", "TRUNCATE",
  "ATTACH", "DETACH", "PRAGMA", "VACUUM", "COPY", "GRANT", "REVOKE", "EXEC",
  "EXECUTE", "LOAD_EXTENSION", "MERGE", "CALL",
] as const;

export interface GuardToken {
  kind: "word" | "number" | "string" | "ident" | "symbol";
  value: string;
}

export type GuardResult =
  | { ok: true; tokens: GuardToken[]; statement: string }
  | { ok: false; reason: string; blocked_keyword?: string };

/** Tokenise SQL, dropping comments and keeping string literals opaque. */
export function tokenize(sql: string): { tokens: GuardToken[]; comments: string[] } {
  const tokens: GuardToken[] = [];
  const comments: string[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      comments.push(sql.slice(i + 2, stop));
      i = stop;
    } else if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      comments.push(sql.slice(i + 2, end === -1 ? sql.length : end));
      i = stop;
    } else if (ch === "'") {
      let j = i + 1;
      let value = "";
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          value += "'";
          j += 2;
        } else if (sql[j] === "'") {
          break;
        } else {
          value += sql[j];
          j++;
        }
      }
      tokens.push({ kind: "string", value });
      i = j + 1;
    } else if (ch === '"') {
      const end = sql.indexOf('"', i + 1);
      const stop = end === -1 ? sql.length : end;
      tokens.push({ kind: "ident", value: sql.slice(i + 1, stop) });
      i = stop + 1;
    } else if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(next ?? ""))) {
      const m = /^[0-9]*\.?[0-9]+(e[+-]?[0-9]+)?/i.exec(sql.slice(i));
      const v = m ? m[0] : ch;
      tokens.push({ kind: "number", value: v });
      i += v.length;
    } else if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(sql.slice(i))!;
      tokens.push({ kind: "word", value: m[0] });
      i += m[0].length;
    } else {
      const two = sql.slice(i, i + 2);
      if (["<=", ">=", "<>", "!=", "||", "::"].includes(two)) {
        tokens.push({ kind: "symbol", value: two });
        i += 2;
      } else {
        tokens.push({ kind: "symbol", value: ch });
        i++;
      }
    }
  }
  return { tokens, comments };
}

export function guardSql(sql: string): GuardResult {
  const trimmed = sql.trim();
  if (!trimmed) return { ok: false, reason: "Empty statement. Provide one SELECT or WITH query." };

  const { tokens, comments } = tokenize(trimmed);

  for (const comment of comments) {
    const words = comment.toUpperCase().match(/[A-Z_]+/g) ?? [];
    const hit = words.find((w) => (DENY_KEYWORDS as readonly string[]).includes(w));
    if (hit) {
      return { ok: false, reason: `Comment hides a ${hit} keyword. Comments carrying write verbs are rejected.`, blocked_keyword: hit };
    }
  }

  // Drop trailing semicolons only; any other semicolon means multiple statements.
  while (tokens.length && tokens[tokens.length-1]!.value === ";") tokens.pop();

  for (const t of tokens) {
    if (t.kind === "word") {
      const upper = t.value.toUpperCase();
      if ((DENY_KEYWORDS as readonly string[]).includes(upper)) {
        return { ok: false, reason: `${upper} is a write or admin keyword. The sandbox only executes SELECT and WITH.`, blocked_keyword: upper };
      }
    }
  }

  if (tokens.some((t) => t.kind === "symbol" && t.value === ";")) {
    return { ok: false, reason: "Multiple statements detected. Exactly one statement is allowed per run.", blocked_keyword: ";" };
  }

  const first = tokens[0];
  const firstWord = first && first.kind === "word" ? first.value.toUpperCase() : "";
  if (firstWord !== "SELECT" && firstWord !== "WITH") {
    return {
      ok: false,
      reason: `Statement starts with ${firstWord || (first?.value ?? "nothing")}. Only SELECT or WITH may lead a query.`,
      blocked_keyword: firstWord || undefined,
    };
  }

  return { ok: true, tokens, statement: trimmed.replace(/;+\s*$/, "") };
}

/** Whitespace, case, and comment insensitive fingerprint for matching presets. */
export function fingerprint(sql: string): string {
  const { tokens } = tokenize(sql);
  while (tokens.length && tokens[tokens.length-1]!.value === ";") tokens.pop();
  return tokens
    .map((t) => (t.kind === "word" ? t.value.toLowerCase() : t.kind === "string" ? `'${t.value}'` : t.value))
    .join(" ");
}
