# PRODUCT.md: ResolveGraph

## 1. Product Purpose

ResolveGraph (`triage-sql-knowledge-plane`) is a standalone production control plane for B2B Support Engineering and AI Support Operations teams. It unites four capabilities into one calm, evidence-backed workspace:

1. **Deterministic AI Triage Pipeline:** Runs a strict 5-step chain (never-answer and PII guard, escalation classifier, vague-ticket clarifier, grounded BM25 plus `pgvector` knowledge retrieval with a 60% coverage floor, and citation verification) before drafting any reply.
2. **Read-Only SQL Root-Cause Lab:** Executes parameterized read-only SQL diagnostics (`SELECT` and `WITH` AST allowlist, 500-row cap, 2000ms timeout) across upstream raw events, ETL transformed rows, and dashboard metrics to prove whether a defect belongs to upstream customer data, ETL mapping, or UI rendering.
3. **Human Approval Gate and Immutable Audit Receipts:** Blocks every autonomous external send. Every approved or rejected draft writes a SHA-256 hash-chained audit receipt recording actor, evidence citations, SQL proof hash, and timestamp.
4. **Weekly Knowledge Factory and Skill Registry:** Converts solved escalations, repeat-ticket misses, and pre-release manifests into ranked Help Center updates, linted reusable agent skills (with named owner and freshness date), and regression evaluation cases.

## 2. Target Users and 90-Second Demo Audience

* **Support Engineers and Escalation Owners:** Isolate multi-table data anomalies quickly and produce clear, evidence-cited customer updates.
* **AI Support Operations Managers:** Audit AI triage precision, zero-edit rate, reopen counts, Help Center gaps, and shared skill quality gates weekly.
* **Technical Hiring Managers (Live Demo Mode):** Open the workspace with zero login and zero API keys, switch between 4 realistic industry presets in under 1 second, run live read-only SQL reconciliation, approve a cited reply, promote a solved defect to the Knowledge Factory, and verify the 56-case golden evaluation scorecard.

## 3. Declarative Scenario Profile Engine (Zero Code Forks)

A top-bar Profile Switcher and URL parameter (`?profile=<preset-id>`) load 4 synthetic company presets dynamically from `profiles/<preset-id>.json`:

| Preset ID | Domain Archetype | Primary Demo Workflow |
| :--- | :--- | :--- |
| `afresh-supply-chain-sql` | Fresh Grocery Supply-Chain AI | Inject or inspect duplicate UPC mappings and orphan store shipments; run 3-step CTE reconciliation proving upstream feed vs ETL vs UI defect ownership. |
| `circana-ai-skills-desk` | Enterprise AI Enablement and Skills Registry | Triage employee AI how-do-I tickets; run the `SKILL.md` lint gate to reject an unsafe unowned skill, fix ownership, and approve into the trusted registry. |
| `15five-ai-support-ops` | B2B HR SaaS AI Support Ops | Audit stale Help Center articles causing wrong bot guidance, track weekly zero-edit and reopen metrics, and verify pre-release staging checklists. |
| `linear-async-support` | Async Developer Product Support | Diagnose relational foreign-key and webhook retry failures cleanly, promote solved Tier 1 patterns into reusable runbooks, and maintain async SLA clarity. |

## 4. Non-Negotiable Product Invariants

* **Zero-Key Instant Boot:** Runs locally via `python run.py` (SQLite) or `docker compose up` (PostgreSQL 16 + `pgvector`) in deterministic `mock` mode with zero paid API keys.
* **Zero Customer Data or Confidential Leakage:** All synthetic rows use RFC 2606 safe domains (`@northstar-demo.invalid`, `@harvest-ops.example`) generated from deterministic `seed=20261207`. Zero real employer data, zero real employer vendor names, and zero hidden personal URLs exist anywhere in the repository.
* **Statistical Evaluation Gate:** `evals/golden.jsonl` holds 56 labeled cases with mandatory `0.00` never-answer leak rate, `0.00` ungrounded citation rate, `>= 0.95` route accuracy, `>= 0.95` SQL root-cause layer accuracy, Brier Skill Score, and Wilson 95% confidence intervals.
