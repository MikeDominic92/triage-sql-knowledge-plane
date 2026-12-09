# ARCHITECTURE.md: ResolveGraph System Architecture

## 1. End-to-End Control Plane Diagram

```mermaid
flowchart TD
    A["Profile Switcher (Afresh / Circana / 15Five / Linear)"] --> B["Incoming Ticket Queue (60 Synthetic Tickets)"]
    B --> C["Step 1: Never-Answer, PII and Injection Guard"]
    C --> D["Step 2 and 3: Escalation and Clarification Router"]
    D --> E["Read-Only SQL Lab (AST Sandbox: SELECT and WITH Only)"]
    D --> F["Grounded KB Retrieval (BM25 + pgvector, >= 60% Floor)"]
    E --> G["Citation-Verified Evidence Draft"]
    F --> G
    G --> H["Mandatory Human Approval Gate (Zero Autonomous Sends)"]
    H --> I["SHA-256 Hash-Chained Audit Receipt Ledger"]
    I --> J["Weekly Knowledge Factory, Skill Linter and 56-Case Eval Gate"]
    J --> F
```

## 2. Three-Layer SQL Lineage Model

```mermaid
flowchart LR
    U["upstream_raw_events (500 Rows)"] --> E["etl_transformed_rows (485 Rows, 15 Planted Defects)"]
    E --> D["dashboard_metrics (Store UI Aggregates)"]
    U --> Q["Read-Only CTE and Window Reconciliation"]
    E --> Q
    D --> Q
    Q --> V["Deterministic Verdict (Upstream vs ETL vs UI)"]
```

## 3. Runtime Deployment Modes

1. **Zero-Key Local Demo Mode (`python run.py`):** Seeds SQLite deterministically (`seed=20261207`), serves FastAPI REST endpoints and built frontend static assets on `http://127.0.0.1:8000` with `APP_LLM_MODE=mock`.
2. **Docker Compose Production Mode (`docker compose up`):** Launches 3 services (`db` running PostgreSQL 16 + `pgvector`, `api` running Uvicorn/FastAPI with health check, and `web` running Vite/Nginx).
3. **Static Preview Mode (Netlify Draft Preview):** Builds the React frontend with deterministic in-browser mock API fallback when no backend server is attached, enabling zero-backend phone preview of every preset, SQL lab verdict, approval receipt, and eval scorecard.

## 4. Offline Architecture Asset

`docs/architecture.svg` is generated deterministically by `scripts/generate_svg_diagram.py` with zero external CDN fonts or scripts so offline HTML and local previews render cleanly.
