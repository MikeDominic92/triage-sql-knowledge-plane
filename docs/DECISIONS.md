# Engineering Decisions

Each entry records what was chosen, what was rejected, and the evidence. Dates are 2026-12-09 unless noted.

## 1. Browser SQL engine: `sql.js 1.17.0` over `@sqlite.org/sqlite-wasm 3.55.0-build1`

**Chosen.** `sql.js 1.17.0` (SQLite 3.54.1) loaded from `sql.js/dist/sql-wasm-browser.js` with the `.wasm` imported through Vite's `?url` suffix, so the binary is a hashed same origin asset and `WebAssembly.instantiateStreaming` works. No CDN, no Node polyfills, no `sql-wasm-inline.js`.

**Rejected for now.** `@sqlite.org/sqlite-wasm 3.55.0-build1` exposes `sqlite3_set_authorizer` (allow only `SQLITE_SELECT`, `SQLITE_READ`, `SQLITE_FUNCTION`, `SQLITE_RECURSIVE`) and `sqlite3_progress_handler`, which would enforce read-only and bound runtime inside the engine. It costs about 1.58 MB against 0.75 MB and a lower level API. Both run in the same dedicated module worker and neither needs COOP or COEP headers, because neither uses OPFS or `SharedArrayBuffer` here. If engine level enforcement becomes a requirement, the worker swaps its import and keeps the same message protocol.

**What covers the gap today.** `sql.js` has no authorizer, so:

1. `frontend/src/lib/sqlGuard.ts` tokenises every statement before it is posted and again inside the worker. Exactly one statement, led by `SELECT` or `WITH` (which must end in a `SELECT`). Blocked anywhere outside string literals: `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `ATTACH`, `DETACH`, `PRAGMA`, `VACUUM`, `CREATE`, `REPLACE` (except the `replace(x, y, z)` string function), `REINDEX`, `ANALYZE`, `TRIGGER`, `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `EXPLAIN`, plus `load_extension`, `readfile`, `writefile`. Comments carrying any of those words, a second statement after `;`, and any reference to `sqlite_master` or `sqlite_schema` are rejected.
2. The worker checks `getRowsModified()` after every statement and reopens the database from the seeded bytes if anything changed.
3. Results stop at 500 rows.

## 2. Runaway queries: `worker.terminate()` at 2000 ms

A recursive CTE without a bound runs forever inside SQLite and would freeze the tab if it ran on the main thread. The client in `frontend/src/lib/sqliteClient.ts` races each statement against a 2000 ms timer. On timeout it calls `worker.terminate()`, rejects anything pending, spawns a fresh worker that reseeds from seed 20261207, and returns an accessible `role="alert"` message. Statements are serialised, so the timer only measures the statement in flight; an early version started the timer at post time and could kill a query that was only waiting in line.

## 3. No Postgres in the browser: PGlite rejected

PGlite would let the browser speak Postgres, but it embeds a newer Postgres major than the PostgreSQL 16 that `docker-compose.yml` and the backend target, at several megabytes of WASM. A browser engine that silently differs from the server on dialect details is worse than one that is plainly SQLite with documented differences. The backend still runs on both SQLite and PostgreSQL 16 (`make verify-pg`).

## 4. SQLite and PostgreSQL 16 parity notes

| Topic | SQLite (browser and default backend) | PostgreSQL 16 | What the code does |
| :--- | :--- | :--- | :--- |
| Foreign keys | Off unless `PRAGMA foreign_keys = ON` per connection | Always enforced | The worker runs `PRAGMA foreign_keys = ON` before seeding; the backend schema declares the same references. |
| NULL ordering | `ORDER BY x` puts NULLs first | `ORDER BY x` puts NULLs last | Queries that sort nullable columns say `NULLS LAST` explicitly (SQLite 3.30 and later support it). |
| Day bucketing | `date(ts, '-8 hours')` | `(ts AT TIME ZONE ...)::date` | The timezone defect proves the bug in SQLite; the backend fix uses the store calendar table on either engine. |
| Read only | Token guard plus `mode=ro` connection | Token guard plus `SET TRANSACTION READ ONLY` | Both sides share the same allow list. |

## 5. Mode selection without a probe

Earlier builds called `fetch("/api/health")` on boot and fell back to an in-browser mock when it failed. On any static host that is a 404 on every visit and a hidden network dependency. Now `VITE_APP_MODE=browser` (the Netlify default) or an unset mode boots straight into the browser engine with zero requests; `VITE_APP_MODE=fullstack` or `?backend=live` routes tickets, decisions, and receipts to FastAPI. SQL runs in the browser worker in both modes. `netlify.toml` sets `connect-src 'self'` so any accidental cross origin call fails loudly.

## 6. Persistence: `localStorage` plus `idb 8.0.4`

Small preferences live under `resolvegraph:v1:state` as `{ v: 1, seed: 20261207, ... }` and are validated on read; a parse error or version mismatch falls back to defaults. Decisions, the receipt chain, saved queries, promoted guides, failure triage, saved skills, and edited drafts live in IndexedDB `resolvegraph-db` with `{ durability: "strict" }` writes. Every write degrades to an in-memory session with a visible notice on `QuotaExceededError` or blocked storage. `BroadcastChannel("resolvegraph-sync")` keeps tabs in step, and Reset Demo closes the connection before `deleteDB` so it never stalls on another tab.

## 7. Copy edits are eval changes

Knowledge base article text feeds retrieval. Replacing internal tier wording in one article moved the Brier Skill Score from 0.9619 to 0.9618. Each replacement was bisected against `evals/run_eval.py` (0.5 s per run) and the final wording keeps all metrics identical. The baseline was re-saved only when every metric matched; `claims.json` carries the new dataset hash.
