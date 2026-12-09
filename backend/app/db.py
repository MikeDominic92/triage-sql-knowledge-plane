"""Dual engine database access (SQLite default, PostgreSQL 16 + pgvector optional).

Internal queries use `?` placeholders; they are rewritten to `%s` for
psycopg. User supplied SQL never flows through `execute`: it only reaches the
database through `readonly_query`, which opens a read-only connection.
"""
from __future__ import annotations

import datetime as _dt
import decimal
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterable, Iterator, Sequence
from urllib.parse import quote

from .config import REPO_ROOT
from .models import ddl_statements, drop_statements


class SandboxTimeout(RuntimeError):
    """Raised when a read-only query exceeds the statement timeout."""


class ReadOnlyViolation(RuntimeError):
    """Raised when the database itself refuses a write inside a read-only session."""


def _jsonable(value: Any) -> Any:
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, (_dt.datetime, _dt.date)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value).hex()
    if isinstance(value, (int, float, str)) or value is None:
        return value
    return str(value)


def sqlite_path_from_url(url: str) -> Path:
    raw = url.split("sqlite:///", 1)[1] if url.startswith("sqlite:///") else url
    # sqlite:////abs and sqlite://///abs both mean an absolute path; POSIX keeps
    # a leading "//" verbatim, which later breaks file: URIs ("//home" parses
    # as a URI authority), so collapse any run of leading slashes to one.
    if raw.startswith("//"):
        raw = "/" + raw.lstrip("/")
    path = Path(raw)
    if not path.is_absolute():
        path = (REPO_ROOT / path).resolve()
    return path


class Tx:
    """A thin cursor wrapper used inside `Database.transaction()`."""

    def __init__(self, db: "Database", conn: Any) -> None:
        self.db = db
        self.conn = conn

    def execute(self, sql: str, params: Sequence[Any] = ()) -> int:
        cur = self.conn.cursor()
        cur.execute(self.db.prepare(sql), tuple(params))
        return cur.rowcount

    def executemany(self, sql: str, seq: Iterable[Sequence[Any]]) -> None:
        cur = self.conn.cursor()
        cur.executemany(self.db.prepare(sql), [tuple(p) for p in seq])

    def insert(self, sql: str, params: Sequence[Any] = ()) -> int:
        cur = self.conn.cursor()
        cur.execute(self.db.prepare(sql + " RETURNING id"), tuple(params))
        row = cur.fetchone()
        return int(row[0])

    def query(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        cur = self.conn.cursor()
        cur.execute(self.db.prepare(sql), tuple(params))
        if cur.description is None:
            return []
        cols = [d[0] for d in cur.description]
        return [{c: _jsonable(v) for c, v in zip(cols, row)} for row in cur.fetchall()]

    def query_one(self, sql: str, params: Sequence[Any] = ()) -> dict[str, Any] | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def scalar(self, sql: str, params: Sequence[Any] = ()) -> Any:
        row = self.query_one(sql, params)
        return None if row is None else next(iter(row.values()))


class Database:
    def __init__(self, url: str) -> None:
        self.url = url
        self.engine = "postgresql" if url.startswith(("postgresql://", "postgres://")) else "sqlite"
        self.write_lock = threading.RLock()
        if self.engine == "sqlite":
            self.path = sqlite_path_from_url(url)
            self.path.parent.mkdir(parents=True, exist_ok=True)
        else:
            self.path = None
            try:
                import psycopg  # noqa: F401
            except ImportError as exc:  # pragma: no cover - depends on optional extra
                raise RuntimeError(
                    "PostgreSQL DATABASE_URL requires the optional driver: pip install 'psycopg[binary]'"
                ) from exc

    # Connection helpers -------------------------------------------------
    def prepare(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.engine == "postgresql" else sql

    def _connect(self) -> Any:
        if self.engine == "sqlite":
            conn = sqlite3.connect(str(self.path), timeout=10, check_same_thread=False)
            conn.execute("PRAGMA busy_timeout = 10000")
            return conn
        import psycopg

        return psycopg.connect(self.url, autocommit=False)

    @contextmanager
    def transaction(self) -> Iterator[Tx]:
        with self.write_lock:
            conn = self._connect()
            try:
                yield Tx(self, conn)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def query(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = Tx(self, conn).query(sql, params)
            conn.rollback() if self.engine == "postgresql" else None
            return rows
        finally:
            conn.close()

    def query_one(self, sql: str, params: Sequence[Any] = ()) -> dict[str, Any] | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def scalar(self, sql: str, params: Sequence[Any] = ()) -> Any:
        row = self.query_one(sql, params)
        return None if row is None else next(iter(row.values()))

    # Schema -------------------------------------------------------------
    def init_schema(self) -> None:
        with self.transaction() as tx:
            for stmt in ddl_statements(self.engine):
                tx.execute(stmt)

    def drop_all(self) -> None:
        with self.transaction() as tx:
            for stmt in drop_statements():
                tx.execute(stmt)

    def table_exists(self, name: str) -> bool:
        if self.engine == "sqlite":
            sql = "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?"
        else:
            sql = "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = ?"
        return bool(self.scalar(sql, (name,)))

    def ticket_count(self) -> int:
        if not self.table_exists("tickets"):
            return 0
        return int(self.scalar("SELECT COUNT(*) AS n FROM tickets") or 0)

    # Read-only sandbox execution ---------------------------------------
    def readonly_query(self, sql: str, max_rows: int, timeout_ms: int) -> dict[str, Any]:
        """Execute an already validated SELECT on a read-only connection."""
        started = time.perf_counter()
        if self.engine == "sqlite":
            # file:///abs/path keeps the authority empty no matter how the path is spelled.
            uri = f"file://{quote(self.path.as_posix())}?mode=ro"
            conn = sqlite3.connect(uri, uri=True, timeout=2, check_same_thread=False)
            deadline = started + timeout_ms / 1000.0
            conn.set_progress_handler(lambda: 1 if time.perf_counter() > deadline else 0, 2000)
            try:
                conn.execute("PRAGMA query_only = ON")
                cur = conn.execute(sql)
                cols = [d[0] for d in (cur.description or [])]
                fetched = cur.fetchmany(max_rows + 1)
            except sqlite3.OperationalError as exc:
                msg = str(exc).lower()
                if "interrupted" in msg:
                    raise SandboxTimeout(f"Query exceeded the {timeout_ms}ms statement timeout") from exc
                if "readonly" in msg or "read-only" in msg or "attempt to write" in msg:
                    raise ReadOnlyViolation(str(exc)) from exc
                raise
            finally:
                conn.close()
        else:
            import psycopg
            from psycopg import errors as pg_errors

            conn = psycopg.connect(self.url, autocommit=False)
            try:
                conn.execute("SET TRANSACTION READ ONLY")
                conn.execute(f"SET LOCAL statement_timeout = {int(timeout_ms)}")
                cur = conn.execute(sql)  # type: ignore[arg-type]
                cols = [d[0] for d in (cur.description or [])]
                fetched = cur.fetchmany(max_rows + 1)
            except pg_errors.QueryCanceled as exc:
                raise SandboxTimeout(f"Query exceeded the {timeout_ms}ms statement timeout") from exc
            except pg_errors.ReadOnlySqlTransaction as exc:
                raise ReadOnlyViolation(str(exc)) from exc
            finally:
                conn.rollback()
                conn.close()
        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
        truncated = len(fetched) > max_rows
        rows = [[_jsonable(v) for v in row] for row in fetched[:max_rows]]
        return {"columns": cols, "rows": rows, "truncated": truncated, "elapsed_ms": elapsed_ms}
