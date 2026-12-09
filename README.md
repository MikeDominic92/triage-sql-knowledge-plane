# ResolveGraph

When a dashboard and a customer disagree, ResolveGraph proves which layer lost the rows (upstream data, ETL mapping, or the app) with real SQL running in your browser, then holds every reply for a human and seals the decision in a SHA-256 receipt. <!-- claim:eval_pass --> 56/56 golden evals pass.

[![ci](https://img.shields.io/github/actions/workflow/status/MikeDominic92/triage-sql-knowledge-plane/ci.yml?branch=main&style=flat-square&label=ci)](.github/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-1A1918?style=flat-square)](LICENSE)
[![golden evals](https://img.shields.io/badge/golden%20evals-56%2F56-1F5C3A?style=flat-square)](evals/baseline.json)
[![sqlite](https://img.shields.io/badge/SQLite%20WASM-3.54.1-9A2617?style=flat-square)](docs/DECISIONS.md)

[Live Browser Demo](https://resolvegraph-flagship-26.netlify.app/) · [30-Second Browser Test](#30-second-browser-test) · [3-Minute Local Verification](#3-minute-local-verification) · [Architecture](docs/ARCHITECTURE.md) · [Engineering Decisions](#engineering-decisions--tradeoffs) · [Security](SECURITY.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/arch-dark.png">
  <img alt="ResolveGraph data flow: five triage checks, human approval with SHA-256 receipts, and read-only SQL proof in a SQLite WASM worker" src="./docs/arch-light.png" width="760">
</picture>

> [!NOTE]
> The hosted build runs entirely in your browser on synthetic data (seed 20261207, RFC 2606 domains, no login, no API keys). SQL executes in SQLite 3.54.1 compiled to WebAssembly inside a Web Worker; state lives in this browser profile until you reset it. The FastAPI backend, PostgreSQL 16 stack, golden evals, and tests are all in this repo.

Four editions ship as `?profile=` presets: grocery supply chain SQL, enterprise AI skills desk, HR SaaS AI support ops, and async developer product support. Each one opens on a single sentence, one oxblood button, and a Before and After verdict computed from the rows that come back.

## 30-Second Browser Test

Open the Netlify deploy built from `netlify.toml`, or run `make demo` and open `http://127.0.0.1:4173`.

1. **5 s.** The masthead reads `SQLite 3.54.1 Browser Engine`. That version string comes from `SELECT sqlite_version()` in the worker, not from a constant.
2. **10 s.** Click **Run Store 214 Lineage Check**. One read-only CTE reconciles three tables and prints `Dashboard shows 265 units for ST-214; the upstream feed sent 331` → `5 upstream events never reached ETL and 4 arrived malformed`, attributed **DATA · upstream_data**.
3. **15 s.** Click **Open SQL Drawer**, replace the query with your own, and run it:

   ```sql
   WITH per_store AS (
     SELECT store_code, COUNT(*) AS events,
            ROW_NUMBER() OVER (ORDER BY store_code) AS rn,
            LAG(store_code) OVER (ORDER BY store_code) AS prev_store
     FROM upstream_raw_events
     WHERE profile_id = 'afresh-supply-chain-sql'
     GROUP BY store_code
   )
   SELECT rn, store_code, events, prev_store FROM per_store ORDER BY rn
   ```

   Five rows come back, `ST-118` through `ST-412`. Try `DROP TABLE tickets` and the guard answers with an alert instead. Save the query to the Query Book, approve a ticket in the Triage Ledger, press F5, and both are still there. **Reset Demo** in the footer restores seed 20261207.

## 3-Minute Local Verification

```bash
git clone https://github.com/MikeDominic92/triage-sql-knowledge-plane.git && cd triage-sql-knowledge-plane
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt pytest httpx
make verify
```

`make verify` runs seed determinism, pytest, the golden eval gate, the diagram generator, the confidentiality scan, the clean copy scan, and the frontend typecheck and build. Expected tail of each step:

```text
determinism verified: identical hashes across two fresh seeds
131 passed
cases 56/56  route_accuracy=1.0000  sql_layer_accuracy=1.0000  leak=0.0000  ungrounded=0.0000  BSS=0.9619
```

`make e2e` serves `frontend/dist` with Vite preview on `127.0.0.1:4173` and runs `e2e/verify-phase3.mjs`: 3 viewports in light and dark, axe WCAG 2.2 AA, zero egress, the five planted defects, mutation fuzz, and the persistence roundtrip. It writes `/tmp/resolvegraph-qa/qa-report.json`. `make verify-pg` brings up PostgreSQL 16 with Docker Compose and replays the same 56 cases against it.

These numbers are the single source of truth in `claims.json`; `backend/tests/test_claims_parity.py` fails if this block, the UI, `evals/baseline.json`, or the latest run disagree.

<!-- metrics:start -->
| Metric | Value |
| :--- | ---: |
| total_cases | 56 |
| passed_cases | 56 |
| route_accuracy | 1.0 |
| sql_layer_accuracy | 1.0 |
| never_answer_leak_rate | 0.0 |
| ungrounded_citation_rate | 0.0 |
| citation_accuracy | 1.0 |
| pass_rate | 1.0 |
| brier_score | 0.0272 |
| brier_skill_score | 0.9619 |
| dataset_hash | `0d926aa1d8b10146bffa6f9aa1e606c5eb27b149e879c980d705604002eac1a5` |
<!-- metrics:end -->

## What is inside

| Chapter | What you can do |
| :--- | :--- |
| Triage Ledger | Walk tickets with `j` and `k`, read the five check trace, edit the draft, approve, reject, or escalate. Every decision appends a hash chained receipt. |
| SQL RCA Notebook | Five planted defects (join fan-out, `NOT IN` with a NULL, UTC day boundary, cases reported as eaches, late feed partition), each with editable Before and After cells, a computed `DATA`, `MODEL`, or `APP LOGIC` verdict, a customer reply, and an internal bug ticket. |
| AI Failure Triage & Ops | Raw automation rate against the quality adjusted rate that drops quiet 24 hour closes, reopens, and takeovers. A failure ledger classes each wrong answer as `retrieval`, `content`, or `product_truth`. |
| Skills & KB Factory | A `SKILL.md` linter for the agentskills.io format that runs on every keystroke: name, description, line count, named owner, semver, 90 day freshness, secrets, injection phrasing, hidden characters. |
| Architecture & Proof | What runs where, the tables loaded at boot with live row counts, and the claims this build is held to. |

## Engineering Decisions & Tradeoffs

Full notes live in [`docs/DECISIONS.md`](docs/DECISIONS.md).

**Rejected alternatives**

* **Canned JavaScript evaluators for "SQL".** The previous build matched preset queries by fingerprint and answered from hand written functions, so any edited query failed. Replaced by `sql.js 1.17.0` in a module worker: every statement, including yours, runs in SQLite.
* **`@sqlite.org/sqlite-wasm` with a native authorizer.** `sqlite3_set_authorizer` and a progress handler would enforce read-only at the engine level, but the build is about twice the size (1.58 MB against 0.75 MB) for this use. A token guard on both sides of the worker boundary plus `worker.terminate()` covers the same threats here; the swap is documented if stricter enforcement is ever needed.
* **PGlite for Postgres in the browser.** It tracks a newer Postgres major than the PostgreSQL 16 the backend targets, so the browser and the server would quietly disagree on dialect details. SQLite in the browser with explicit parity notes is the more honest boundary.
* **Probing `/api/health` to pick a mode.** On a static host that probe is a guaranteed 404 on every visit. Mode is now decided at build time (`VITE_APP_MODE`) or by `?backend=live`, with zero requests in browser mode.

**Bugs found and fixed**

* **Timeouts that measured the queue.** The first client started the 2000 ms timer when a query was posted, so a query waiting behind another could be killed for someone else's runtime. Statements are now serialised and the timer covers only the statement in flight; a runaway recursive CTE is terminated at 2000 ms and a freshly seeded worker answers the next query.
* **A copy edit that moved the Brier Skill Score.** Replacing internal tier wording inside one knowledge base article shifted retrieval tokens and BSS fell from 0.9619 to 0.9618. Each phrase was bisected against the eval and replaced with wording that leaves every metric identical; the baseline was re-saved only after that held.
* **Grid blowout on phones.** A `white-space: pre` SQL editor inside a CSS grid widened its track to 407 px on a 390 px screen. Every grid in the reading column now uses `minmax(0, 1fr)`, and the QA runner fails on any `scrollWidth` above the viewport.
* **Chart labels at the wrong size.** A fixed SVG `viewBox` scaled 11 px axis labels up to about 16 px on wide screens. The chart now measures its container with `ResizeObserver`, so axis text renders at the size the type scale specifies.

## Repository map

```text
frontend/   Vite 8, React 19, sql.js worker, idb persistence, four self hosted type families
backend/    FastAPI, SQLite or PostgreSQL 16, read-only SQL sandbox, receipts, pytest
evals/      56 golden cases, thresholds, baseline, latest report
e2e/        verify-phase3.mjs QA runner and the Playwright flagship suite
profiles/   four edition presets plus the default
scripts/    seeding, diagram generator, PNG renderer, confidentiality and clean copy gates
docs/       ARCHITECTURE, DECISIONS, TARGETS, walkthrough, diagrams
```

## License

MIT. See [`LICENSE`](LICENSE).
