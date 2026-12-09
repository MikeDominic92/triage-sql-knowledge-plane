// Read-only SQL guard. Runs on the main thread before any statement reaches
// the SQLite worker, and again inside the worker as a second lock.
//
// Contract: exactly one statement, led by SELECT or WITH (whose body must be
// a SELECT), with no write, DDL, transaction, or admin keyword anywhere outside
// string literals, no comment smuggling a keyword, and no reference to the
// sqlite_master / sqlite_schema catalog (the Schema Cheat Sheet lists tables).

export const DENY_KEYWORDS = [
  "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "ATTACH", "DETACH", "PRAGMA", "VACUUM", "CREATE",
  "REPLACE", "REINDEX", "ANALYZE", "TRIGGER", "BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE",
  "EXPLAIN", "TRUNCATE", "UPSERT", "GRANT", "REVOKE", "COPY", "MERGE", "CALL", "EXEC", "EXECUTE",
  "LOAD_EXTENSION", "READFILE", "WRITEFILE", "EDIT", "FTS3_TOKENIZER",
] as const;

/** REPLACE is also SQLite's string function; it is allowed only as a call: replace(x, y, z). */
const FUNCTION_ALLOWED = new Set(["REPLACE"]);

const CATALOG = /^(sqlite_master|sqlite_schema|sqlite_temp_master|sqlite_temp_schema|sqlite_sequence|sqlite_stat\d)$/i;

export const MAX_SQL_CHARS = 20_000;

export interface GuardToken {
  kind: "word" | "number" | "string" | "ident" | "symbol";
  value: string;
}

export type GuardResult =
  | { ok: true; statement: string }
  | { ok: false; code: "empty" | "too_long" | "write_keyword" | "multi_statement" | "not_select" | "catalog" | "comment_keyword" | "unterminated"; reason: string; blocked_keyword?: string };

/** Tokenise SQL, dropping comments and keeping string literals opaque. */
export function tokenize(sql: string): { tokens: GuardToken[]; comments: string[]; unterminated: boolean } {
  const tokens: GuardToken[] = [];
  const comments: string[] = [];
  let unterminated = false;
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
      if (end === -1) unterminated = true;
      comments.push(sql.slice(i + 2, end === -1 ? sql.length : end));
      i = end === -1 ? sql.length : end + 2;
    } else if (ch === "'") {
      let j = i + 1;
      let value = "";
      let closed = false;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          value += "'";
          j += 2;
        } else if (sql[j] === "'") {
          closed = true;
          break;
        } else {
          value += sql[j];
          j++;
        }
      }
      if (!closed) unterminated = true;
      tokens.push({ kind: "string", value });
      i = j + 1;
    } else if (ch === '"' || ch === "`" || ch === "[") {
      const close = ch === "[" ? "]" : ch;
      const end = sql.indexOf(close, i + 1);
      if (end === -1) unterminated = true;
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
      if (["<=", ">=", "<>", "!=", "||", "==", "->"].includes(two)) {
        tokens.push({ kind: "symbol", value: two });
        i += 2;
      } else {
        tokens.push({ kind: "symbol", value: ch });
        i++;
      }
    }
  }
  return { tokens, comments, unterminated };
}

const isDenied = (w: string) => (DENY_KEYWORDS as readonly string[]).includes(w);

export function guardSql(sql: string): GuardResult {
  const trimmed = sql.trim();
  if (!trimmed) return { ok: false, code: "empty", reason: "Empty statement. Write one SELECT or WITH query." };
  if (trimmed.length > MAX_SQL_CHARS) {
    return { ok: false, code: "too_long", reason: `Statement is ${trimmed.length.toLocaleString("en-US")} characters; the sandbox accepts up to ${MAX_SQL_CHARS.toLocaleString("en-US")}.` };
  }

  const { tokens, comments, unterminated } = tokenize(trimmed);
  if (unterminated) return { ok: false, code: "unterminated", reason: "Unterminated string, identifier, or comment. Close it and run again." };

  for (const comment of comments) {
    const hit = (comment.toUpperCase().match(/[A-Z_]+/g) ?? []).find((w) => isDenied(w) && !FUNCTION_ALLOWED.has(w));
    if (hit) return { ok: false, code: "comment_keyword", reason: `A comment carries the ${hit} keyword. Comments that hide write verbs are rejected.`, blocked_keyword: hit };
  }

  // Trailing semicolons are tolerated; any other semicolon starts a second statement.
  while (tokens.length && tokens[tokens.length - 1]!.value === ";") tokens.pop();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.kind === "word") {
      const upper = t.value.toUpperCase();
      if (isDenied(upper)) {
        if (FUNCTION_ALLOWED.has(upper) && tokens[i + 1]?.value === "(") continue;
        return { ok: false, code: "write_keyword", reason: `${upper} is a write, schema, or admin keyword. This sandbox only runs SELECT and WITH.`, blocked_keyword: upper };
      }
    }
    if ((t.kind === "word" || t.kind === "ident") && CATALOG.test(t.value)) {
      return { ok: false, code: "catalog", reason: `${t.value} is the SQLite catalog and stays off limits. Open the Schema Cheat Sheet for tables and columns.`, blocked_keyword: t.value };
    }
  }

  if (tokens.some((t) => t.kind === "symbol" && t.value === ";")) {
    return { ok: false, code: "multi_statement", reason: "More than one statement. Exactly one statement runs per request.", blocked_keyword: ";" };
  }

  const first = tokens[0];
  const firstWord = first && first.kind === "word" ? first.value.toUpperCase() : "";
  if (firstWord !== "SELECT" && firstWord !== "WITH") {
    return { ok: false, code: "not_select", reason: `Statement starts with ${firstWord || (first ? first.value : "nothing")}. Only SELECT or WITH may lead a query.`, blocked_keyword: firstWord || undefined };
  }
  if (firstWord === "WITH" && !tokens.some((t) => t.kind === "word" && t.value.toUpperCase() === "SELECT")) {
    return { ok: false, code: "not_select", reason: "A WITH query must end in a SELECT." };
  }

  return { ok: true, statement: trimmed.replace(/;+\s*$/, "") };
}
