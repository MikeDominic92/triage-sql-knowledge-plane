"""Deterministic read-only SQL sandbox.

The guard tokenizes the statement itself (string literals, quoted
identifiers, line and block comments) instead of trusting regular
expressions over raw text. A statement is allowed only when ALL hold:

1. exactly one statement (a single trailing `;` is tolerated),
2. the first significant keyword is `SELECT` or `WITH`,
3. no denylisted DDL/DML/admin keyword or dangerous function appears as a
   bare word outside string literals,
4. no comment contains a denylisted keyword (comments hiding writes),
5. no executable or optimizer comment (`/*!` or `/*+`) and no `SELECT INTO`.

Defense in depth: even an allowed statement then runs on a read-only
connection (`file:<path>?mode=ro` plus `PRAGMA query_only` on SQLite,
`SET TRANSACTION READ ONLY` on PostgreSQL) with a row cap and timeout.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

MAX_SQL_CHARS = 20_000
MAX_ROWS = 500
TIMEOUT_MS = 2000

DENYLIST_KEYWORDS = frozenset(
    {
        "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "REPLACE",
        "TRUNCATE", "ATTACH", "DETACH", "PRAGMA", "VACUUM", "COPY", "GRANT",
        "REVOKE", "EXEC", "EXECUTE", "LOAD_EXTENSION", "MERGE", "UPSERT",
        "REINDEX", "CALL", "LOCK", "UNLISTEN", "LISTEN", "NOTIFY", "PREPARE",
        "DEALLOCATE", "SAVEPOINT", "RELEASE", "ROLLBACK", "COMMIT", "BEGIN",
        "RETURNING", "DO", "REFRESH", "IMPORT", "LOAD", "SHUTDOWN",
    }
)
DENYLIST_FUNCTIONS = frozenset(
    {
        "PG_READ_FILE", "PG_READ_BINARY_FILE", "PG_LS_DIR", "PG_STAT_FILE",
        "LO_IMPORT", "LO_EXPORT", "LO_UNLINK", "DBLINK", "DBLINK_EXEC",
        "PG_TERMINATE_BACKEND", "PG_CANCEL_BACKEND", "PG_RELOAD_CONF",
        "SET_CONFIG", "SETVAL", "NEXTVAL", "PG_SLEEP", "PG_SLEEP_FOR",
        "PG_SLEEP_UNTIL", "READFILE", "WRITEFILE", "EDIT", "FTS3_TOKENIZER",
        "PG_ADVISORY_LOCK", "QUERY_TO_XML", "CURRENTVAL",
    }
)
ALLOWED_LEADING = frozenset({"SELECT", "WITH"})

_WORD_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_$]*")


class SqlSandboxError(ValueError):
    """Raised for any statement the sandbox refuses. Maps to HTTP 400."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message

    def as_dict(self) -> dict[str, str]:
        return {"code": self.code, "message": self.message}


@dataclass
class Token:
    kind: str  # word, string, qident, comment, semicolon, symbol, number
    value: str


@dataclass
class SandboxDecision:
    sql: str
    statement_type: str
    tables: list[str] = field(default_factory=list)
    comments: int = 0
    max_rows: int = MAX_ROWS
    timeout_ms: int = TIMEOUT_MS


def tokenize(sql: str) -> list[Token]:
    tokens: list[Token] = []
    i, n = 0, len(sql)
    while i < n:
        ch = sql[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "-" and sql.startswith("--", i):
            end = sql.find("\n", i)
            end = n if end == -1 else end
            tokens.append(Token("comment", sql[i + 2 : end]))
            i = end
            continue
        if ch == "/" and sql.startswith("/*", i):
            if sql.startswith(("/*!", "/*+"), i):
                raise SqlSandboxError(
                    "executable_comment", "Executable or optimizer hint comments (/*! or /*+) are not allowed."
                )
            depth, j = 1, i + 2
            while j < n and depth:
                if sql.startswith("/*", j):
                    depth += 1
                    j += 2
                elif sql.startswith("*/", j):
                    depth -= 1
                    j += 2
                else:
                    j += 1
            if depth:
                raise SqlSandboxError("unterminated_comment", "Unterminated block comment.")
            tokens.append(Token("comment", sql[i + 2 : j - 2]))
            i = j
            continue
        if ch in ("'", '"', "`"):
            j = i + 1
            buf = []
            while True:
                if j >= n:
                    raise SqlSandboxError("unterminated_literal", "Unterminated quoted string or identifier.")
                if sql[j] == ch:
                    if j + 1 < n and sql[j + 1] == ch:  # escaped quote
                        buf.append(ch)
                        j += 2
                        continue
                    break
                buf.append(sql[j])
                j += 1
            tokens.append(Token("string" if ch == "'" else "qident", "".join(buf)))
            i = j + 1
            continue
        if ch == "$":
            raise SqlSandboxError(
                "dollar_quote", "Dollar quoting and positional parameters are not allowed in the sandbox."
            )
        if ch == "\\":
            raise SqlSandboxError("backslash", "Backslash meta commands are not allowed.")
        if ch == ";":
            tokens.append(Token("semicolon", ";"))
            i += 1
            continue
        m = _WORD_RE.match(sql, i)
        if m:
            tokens.append(Token("word", m.group(0)))
            i = m.end()
            continue
        if ch.isdigit() or (ch == "." and i + 1 < n and sql[i + 1].isdigit()):
            j = i + 1
            while j < n and (sql[j].isalnum() or sql[j] == "."):
                j += 1
            tokens.append(Token("number", sql[i:j]))
            i = j
            continue
        tokens.append(Token("symbol", ch))
        i += 1
    return tokens


def _comment_hides_write(text: str) -> str | None:
    for word in _WORD_RE.findall(text):
        upper = word.upper()
        if upper in DENYLIST_KEYWORDS or upper in DENYLIST_FUNCTIONS:
            return upper
    if ";" in text:
        return ";"
    return None


def validate_sql(sql: str, *, max_rows: int = MAX_ROWS, timeout_ms: int = TIMEOUT_MS) -> SandboxDecision:
    """Validate a statement or raise `SqlSandboxError`."""
    if sql is None or not str(sql).strip():
        raise SqlSandboxError("empty_statement", "SQL statement is empty.")
    sql = str(sql)
    if len(sql) > MAX_SQL_CHARS:
        raise SqlSandboxError("too_long", f"SQL statement exceeds {MAX_SQL_CHARS} characters.")
    if "\x00" in sql:
        raise SqlSandboxError("null_byte", "Null bytes are not allowed.")

    tokens = tokenize(sql)
    comments = [t for t in tokens if t.kind == "comment"]
    for comment in comments:
        hidden = _comment_hides_write(comment.value)
        if hidden:
            raise SqlSandboxError(
                "comment_hides_write",
                f"Comment contains a blocked keyword or separator ({hidden}). Remove comments that hide writes.",
            )

    significant = [t for t in tokens if t.kind != "comment"]
    # Single statement: only one trailing semicolon is tolerated.
    semis = [idx for idx, t in enumerate(significant) if t.kind == "semicolon"]
    if semis:
        if len(semis) > 1 or semis[0] != len(significant) - 1:
            raise SqlSandboxError(
                "multi_statement", "Multiple statements are not allowed. Submit exactly one SELECT or WITH query."
            )
        significant = significant[:-1]
    if not significant:
        raise SqlSandboxError("empty_statement", "SQL statement is empty.")

    first = significant[0]
    if first.kind != "word" or first.value.upper() not in ALLOWED_LEADING:
        raise SqlSandboxError(
            "not_select", "Only read-only SELECT or WITH ... SELECT statements are allowed."
        )

    words = [t.value.upper() for t in significant if t.kind == "word"]
    for word in words:
        if word in DENYLIST_KEYWORDS:
            raise SqlSandboxError(
                "denylisted_keyword", f"Blocked keyword {word}: the SQL Lab is strictly read-only."
            )
        if word in DENYLIST_FUNCTIONS:
            raise SqlSandboxError(
                "denylisted_function", f"Blocked function {word}: file, sequence, and session functions are disabled."
            )
    if "INTO" in words:
        raise SqlSandboxError("select_into", "SELECT INTO creates tables and is not allowed.")
    if first.value.upper() == "WITH" and "SELECT" not in words:
        raise SqlSandboxError("not_select", "WITH queries must end in a SELECT.")

    tables: list[str] = []
    for idx, tok in enumerate(significant[:-1]):
        if tok.kind == "word" and tok.value.upper() in {"FROM", "JOIN"}:
            nxt = significant[idx + 1]
            if nxt.kind in {"word", "qident"} and nxt.value.upper() != "SELECT":
                name = nxt.value.lower()
                if name not in tables:
                    tables.append(name)

    clean = sql.strip()
    if semis:
        # Comments containing ';' were rejected above and literals precede the
        # terminator, so the last raw ';' is the single trailing terminator.
        clean = clean[: clean.rfind(";")].rstrip()
    return SandboxDecision(
        sql=clean,
        statement_type=first.value.upper(),
        tables=tables,
        comments=len(comments),
        max_rows=min(max_rows, MAX_ROWS),
        timeout_ms=min(timeout_ms, TIMEOUT_MS),
    )
