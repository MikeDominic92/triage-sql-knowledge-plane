# Editions and the competencies they demonstrate

One codebase, four declarative presets in `profiles/`. Each edition is a domain archetype; the slug is only a stable URL key (`?profile=<slug>`).

| Domain archetype | Preset slug | What the edition demonstrates | Where to look |
| :--- | :--- | :--- | :--- |
| Supply chain analytics support | `afresh-supply-chain-sql` | Multi table SQL root cause (`LEFT JOIN`, CTE, `ROW_NUMBER()`, `LAG()`), upstream feed against ETL against app attribution, frontline deflection through reusable guides. | Standfirst lineage check, SQL RCA Notebook, SQL Drawer |
| Enterprise AI skills enablement | `circana-ai-skills-desk` | Employee AI question triage, a governed skills library with named owners and a safety lint, guides written for both people and agents. | Skills & KB Factory linter, failure ledger |
| AI support operations | `15five-ai-support-ops` | Weekly AI support audit: quality adjusted automation, zero edit rate, reopens, stale help articles, release readiness. | AI Failure Triage & Ops, release checklist |
| Async developer product support | `linear-async-support` | Calm written answers, relational constraint and webhook lag diagnosis, turning repeat frontline questions into runbooks. | Triage Ledger, receipts, lineage checks |

Shared proof across every edition: 56/56 golden evals, never answer leak rate 0.00, ungrounded citation rate 0.00, Brier Skill Score 0.9619 (values from `claims.json`).
