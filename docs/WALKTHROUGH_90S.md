# WALKTHROUGH_90S.md: Timed 90-Second Demo Script and 3-Minute Whiteboard Story

## Part 1: 90-Second Live Walkthrough Script

1. **0 to 20s (Context and Instant Profile Switch):**
   * Open `http://127.0.0.1:8000` (zero login, zero API keys).
   * Select `afresh-supply-chain-sql` in the workspace switcher at the top of the left rail (or `circana-ai-skills-desk` for Circana interviews).
   * Point out the escalated store inventory mismatch ticket loaded from deterministic zero-PII synthetic data (`seed=20261207`).
2. **20 to 45s (Read-Only SQL Root-Cause Isolation):**
   * Switch to **SQL Root-Cause Lab** in the left rail, or click **Inspect in SQL** on the ticket header to run the same read only check inline without leaving the desk.
   * Run the 3-step `CTE` reconciliation query across `upstream_raw_events`, `etl_transformed_rows`, and `dashboard_metrics`.
   * Show the sandbox badge (`SELECT`/`WITH` only, 500-row cap, 2000ms timeout) and the deterministic verdict proving bad upstream source rows rather than an application bug.
3. **45 to 70s (Human Approval Gate and Weekly Knowledge Factory):**
   * Return to the **Triage Queue** (`j` / `k` move through tickets), review the grounded citation-checked draft reply, and click **Approve and Record Receipt** to mint a SHA-256 hash-chained audit entry. **Export Receipt JSON** downloads it; **Copy Slack Summary** formats the ticket for a thread.
   * Optional: click **+ Test Ticket** and run the `Prompt Injection Attempt` snippet to show the guard stopping at step 1.
   * Open **Weekly AI Ops** and **Knowledge Factory**, show zero-edit rate and reopen metrics, and click **Promote Defect to KB Rule and Eval Case** (or lint and reject an unowned skill on the Circana preset).
4. **70 to 90s (Statistical Evaluation Proof and Career Anchor):**
   * Open **Lab & Evals** at the bottom of the rail (or press `?`), then **Eval suite**, showing `56/56` golden eval cases, `0.00` never-answer leak rate, `0.00` ungrounded citation rate, Brier Skill Score, and Wilson 95% confidence intervals.
   * Anchor cleanly to verified real-world outcomes: 122 live B2B tickets, 5x monthly volume growth, 47% zero-edit rate, only 3 reopened, 942-page knowledge base, 40 modular skills, 231 audit receipts, and a 1,170-run evaluation lab (`BSS 0.708`) with zero stored customer data.

## Part 2: Three-Minute Zero-Confidentiality Whiteboard Story

* **Minute 1 (The Problem):** High-volume B2B support teams lose hours checking separate databases, logs, and stale Help Center articles while naïve AI bots hallucinate fixes or skip human oversight.
* **Minute 2 (The Architecture):** Separate deterministic safety from generative drafting. Put never-answer blocks, PII redaction, read-only SQL checks, and 60% retrieval coverage floors in deterministic Python before any draft exists. Place every external action behind a human approval gate that writes an immutable SHA-256 receipt.
* **Minute 3 (The Flywheel and Proof):** Run a weekly audit loop converting every miss into a canonical Help Center update, a linted reusable skill with a named owner, and a regression case in a golden evaluation suite so accuracy climbs steadily without leaking customer data.
