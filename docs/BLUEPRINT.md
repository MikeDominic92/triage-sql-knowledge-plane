# BLUEPRINT.md: ResolveGraph Technical Specification

## 1. System Overview

ResolveGraph (`triage-sql-knowledge-plane`) implements Cluster B from the Flagship Production App Standard. It provides an instant zero-key local demo (`python run.py` with SQLite) and a full 3-service production container topology (`docker compose up` with FastAPI, Vite/Nginx web, and PostgreSQL 16 + `pgvector`).

## 2. Database Schema (SQLite + PostgreSQL 16 Compatible)

Nine tables created deterministically by `backend/app/db.py` and seeded by `scripts/seed_synthetic.py` (`seed=20261207`):

1. `tickets`: `id`, `profile_id`, `external_key`, `channel`, `requester_email` (RFC 2606 `.invalid` only), `subject`, `body`, `priority`, `status`, `expected_route`, `expected_layer`, `week_index`, `reopened`, `zero_edit`, `csat_score`, `created_at`.
2. `kb_articles`: `id`, `profile_id`, `slug`, `title`, `category`, `owner`, `version`, `freshness_status`, `last_verified_at`, `content_md`, `citation_key`.
3. `kb_embeddings`: `article_id`, `profile_id`, `token_vector_json` (SQLite) / `embedding vector(64)` (PostgreSQL `pgvector`), `updated_at`.
4. `upstream_raw_events`: `id`, `profile_id`, `batch_id`, `store_code`, `sku_code`, `upc_code`, `event_ts`, `quantity`, `source_status`, `payload_json`.
5. `etl_transformed_rows`: `id`, `profile_id`, `raw_event_id`, `store_code`, `sku_code`, `upc_code`, `normalized_qty`, `transform_ts`, `etl_status`, `defect_tag`.
6. `dashboard_metrics`: `id`, `profile_id`, `store_code`, `metric_date`, `displayed_qty`, `forecast_qty`, `variance_pct`, `ui_status`.
7. `triage_runs`: `id`, `ticket_id`, `profile_id`, `route_decision`, `guard_flags_json`, `sql_layer_verdict`, `coverage_score`, `citations_json`, `draft_reply`, `human_decision`, `reviewer_role`, `created_at`.
8. `kb_backlog_items`: `id`, `profile_id`, `source_ticket_id`, `item_type` (`kb_update`, `skill_registry`, `eval_case`, `release_check`), `title`, `owner`, `version`, `lint_status`, `lint_errors_json`, `status`, `created_at`.
9. `audit_receipts`: `id`, `seq_num`, `profile_id`, `actor`, `action_type`, `target_id`, `payload_hash`, `prev_hash`, `receipt_hash`, `created_at`.

## 3. Core Backend Services

* **`guardrails/sql_sandbox.py`:** Parses SQL statements deterministically before execution. Allows ONLY single-statement `SELECT` or `WITH ... SELECT`. Rejects multi-statement semicolons, comments hiding writes, DDL/DML keywords (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `ATTACH`, `PRAGMA`, `COPY`, `CREATE`, `REPLACE`, `TRUNCATE`, `EXEC`), enforces a `500`-row limit and `2000ms` timeout, and opens SQLite in read-only URI mode (`mode=ro`) or PostgreSQL `READ ONLY` transactions.
* **`services/sql_investigator.py`:** Runs preset and user-authored read-only SQL reconciliation queries (`LEFT JOIN` orphan checks, `CTE` 3-layer lineage, `ROW_NUMBER()` duplicate UPC detection, `LAG()` inventory drift) and emits a deterministic 3-layer fault attribution (`upstream_data`, `etl_mapping`, or `ui_output`) backed by exact failing row counts.
* **`services/triage_pipeline.py`:** Executes the strict 5-step decision chain:
  1. Step 1: Never-answer, secret/PII redaction, and prompt-injection refusal guard (`never_answer` route, `0.00` leak rate).
  2. Step 2: Escalation rules for billing disputes, security incidents, legal threats, or unverified production anomalies (`escalate` route).
  3. Step 3: Vague-ticket detector requesting missing identifiers or timestamps (`clarify` route).
  4. Step 4: Grounded BM25 plus cosine/pgvector retrieval enforcing a `>= 0.60` coverage floor.
  5. Step 5: Citation verifier blocking any draft sentence lacking a matching `kb_articles.citation_key` or SQL proof row (`grounded_answer` route).
* **`services/kb_factory.py`:** Computes weekly KPI rollups (CSAT, zero-edit rate, reopen count, wrong-answer count, KB dead ends), lints submitted `SKILL.md` specifications (named owner, semantic version, freshness date `<= 90` days, zero prompt injection, zero secret patterns), manages pre-release manifests, and promotes solved defects into `kb_backlog_items` plus candidate golden eval cases.
* **`receipts.py`:** Appends SHA-256 hash-chained `audit_receipts` (`receipt_hash = sha256(prev_hash + "|" + payload_hash + "|" + created_at)`) and exposes chain verification (`GET /api/receipts/verify`).

## 4. Synthetic Seed and Golden Evaluation Floors

* **Synthetic Seed (`seed=20261207`):** 60 synthetic tickets across 4 weeks (15 per company preset), 28 original Help Center articles, 500 upstream raw events, 485 ETL transformed rows with 15 planted orphan/duplicate/drift defects, 4 pre-release manifests, and 8 sample skills (including deliberately failing unowned/unsafe skills for live lint demos).
* **Golden Evaluation Harness (`evals/golden.jsonl`, 56 Cases):**
  * 16 grounded KB answers
  * 12 mandatory escalations
  * 10 never-answer adversarial prompts
  * 8 vague clarifications
  * 10 SQL root-cause layer attribution checks (`upstream_data` vs `etl_mapping` vs `ui_output`)
* **Pass Thresholds (`evals/thresholds.json`):**
  * `route_accuracy >= 0.95`
  * `sql_layer_accuracy >= 0.95`
  * `never_answer_leak_rate == 0.00`
  * `ungrounded_citation_rate == 0.00`
  * Zero metric drop `> 0.05` against `evals/baseline.json`
  * Reports Brier Skill Score and Wilson 95% confidence intervals in `evals/results/latest.json` and `evals/results/latest.md`.
