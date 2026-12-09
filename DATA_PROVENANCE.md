# Data Provenance

Every row ResolveGraph shows is generated, not collected.

| Data | Source | Size |
| :--- | :--- | :--- |
| Tickets, KB articles, skills, release manifests | `profiles/*.json` (backend) and `frontend/src/lib/seedData.ts` (browser), hand written synthetic content | 60 tickets, 4 editions plus default |
| Lineage tables `upstream_raw_events`, `etl_transformed_rows`, `dashboard_metrics` | `frontend/src/lib/lineage.ts` and `backend/app/seeding.py`, Mulberry32 seeded with 20261207 | 500, 485, and 20 rows in the browser build |
| RCA defect tables `sku_store_map`, `sku_exclusions`, `store_tz_calendar`, `uom_conversions`, `feed_partitions` | `buildRelational()` in `frontend/src/lib/lineage.ts`, same seed | 31, 2, 5, 6, 60 rows |
| AI failure ledger and automation series | `frontend/src/lib/failures.ts`, same seed | 6 failures and 8 weeks per edition |
| Golden eval cases | `evals/golden.jsonl` | 56 cases |

## Rules

* Addresses use RFC 2606 reserved domains only (`northstar-demo.invalid`, `harvest-ops.example`, and similar). `scripts/check_confidentiality.py` fails CI on anything else.
* Company names in edition labels are domain archetypes. Preset slugs such as `afresh-supply-chain-sql` are stable URL identifiers and carry no claim of affiliation.
* The SKILL.md format follows the public agentskills.io specification. No proprietary questionnaire, framework text, or licensed dataset is included.
* Determinism: `python scripts/seed_synthetic.py --verify-determinism` seeds twice and compares a SHA-256 of every table. The browser seeds from the same constants on every worker start, so Reset Demo always returns the same rows.
