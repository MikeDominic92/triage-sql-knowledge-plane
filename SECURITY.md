# Security

## Scope

ResolveGraph is a clean room demonstration. It contains no customer data, no employer material, and no credentials. Every person, store, workspace, and address is synthetic, generated from seed 20261207 on RFC 2606 reserved domains (`.invalid`, `.example`).

## What the browser build enforces

* **Read-only SQL.** A token guard runs before and inside the SQLite worker: one `SELECT` or `WITH` statement, no write, schema, transaction, or admin keywords, no catalog access, 500 row cap. See `docs/DECISIONS.md` section 1.
* **Bounded runtime.** Statements race a 2000 ms timer; on timeout the worker is terminated and replaced.
* **No egress.** Browser mode makes no network requests after the static assets load. `netlify.toml` sets `connect-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `frame-ancestors 'none'`, HSTS, `nosniff`, and `no-referrer`. There is no inline script.
* **Human gate.** No reply is ever sent. Approve, reject, and escalate write a receipt whose hash is `sha256(prev_hash | payload_hash | created_at)` starting from 64 zeros; verification stops at the first altered row.
* **Skill linting.** `SKILL.md` specs are checked for secrets, prompt injection phrasing, and zero width or bidirectional control characters before they can be saved.

## What the backend enforces

The FastAPI sandbox (`backend/app/guardrails/sql_sandbox.py`) applies the same allow list and opens SQLite with `mode=ro` or PostgreSQL inside a `READ ONLY` transaction with a statement timeout. `scripts/check_confidentiality.py` scans every tracked file and commit message for non reserved email domains, secret shaped strings, banned names stored only as SHA-256 hashes, and AI attribution footers.

## Reporting

Open a private security advisory on this repository. Please include the build mode (browser or live), the steps, and what you expected. There is no bounty; reports are acknowledged within five working days.
