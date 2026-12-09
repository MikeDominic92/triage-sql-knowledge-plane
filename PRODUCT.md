# Product

## Purpose

ResolveGraph is a support engineering ledger for the moment a dashboard and a customer disagree. It answers three questions in order, each with evidence a reviewer can rerun:

1. **Which layer is wrong?** Read-only SQL over feed, ETL, and dashboard tables, in SQLite WASM in the browser or the FastAPI sandbox in the repo, ends in a `DATA`, `MODEL`, or `APP LOGIC` verdict.
2. **What do we tell the customer?** A five check pipeline (never answer guard, escalation rules, vague ticket clarifier, hybrid retrieval with a 0.60 coverage floor, citation check) drafts a reply that a person edits and approves. Nothing is sent by the system.
3. **What do we fix so it does not come back?** Solved problems and wrong AI answers are promoted into guides, skills, and eval cases, with a SHA-256 receipt for each promotion.

## Readers

* **Support engineers and escalation owners** who need to isolate a multi table data problem and write a clear reply.
* **AI support operations leads** who audit automation quality weekly and govern a shared skills library.
* **Hiring managers and reviewers** who open the hosted build with no login, click one button, edit one query, and see the result change.

## Editions

| Preset slug | Domain archetype | First thing it shows |
| :--- | :--- | :--- |
| `afresh-supply-chain-sql` | Grocery supply chain analytics | Store 214 lineage check: upstream feed rows missing and malformed |
| `circana-ai-skills-desk` | Enterprise AI skills enablement | Workspace FIN usage check: events dropped by the registry sync |
| `15five-ai-support-ops` | HR SaaS AI support operations | Sales team goals check: the dashboard reads a stale snapshot |
| `linear-async-support` | Async developer product support | Team WEB orphan check: parent events whose child rows never landed |

## Invariants

* Boots with zero keys and zero login. Browser mode makes zero network requests after the static assets load.
* All data is synthetic, seed 20261207, RFC 2606 domains only.
* 56 golden cases gate every change: route and SQL layer accuracy at least 0.95, never answer leak rate and ungrounded citation rate exactly 0.00. Current values live in `claims.json`.
* Every human decision and every promotion writes a hash chained receipt; the chain verifies from a 64 zero genesis.
* Copy is plain and literal: no internal ranking language, no marketing adjectives, no punctuation dashes.
