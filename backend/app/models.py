"""Portable table definitions for SQLite and PostgreSQL 16 + pgvector.

The nine ResolveGraph tables are declared once with engine neutral type
tokens. `ddl_statements(engine)` renders them for the active engine.
"""
from __future__ import annotations

EMBEDDING_DIM = 64

TABLE_ORDER = [
    "tickets",
    "kb_articles",
    "kb_embeddings",
    "upstream_raw_events",
    "etl_transformed_rows",
    "dashboard_metrics",
    "triage_runs",
    "kb_backlog_items",
    "audit_receipts",
]

# {AUTO_PK} -> auto increment integer primary key, {REAL} -> floating point.
TABLES: dict[str, str] = {
    "tickets": """
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        external_key TEXT NOT NULL,
        channel TEXT NOT NULL,
        requester_name TEXT NOT NULL,
        requester_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        priority TEXT NOT NULL,
        status TEXT NOT NULL,
        expected_route TEXT NOT NULL,
        expected_layer TEXT,
        week_index INTEGER NOT NULL,
        reopened INTEGER NOT NULL DEFAULT 0,
        zero_edit INTEGER NOT NULL DEFAULT 0,
        csat_score {REAL},
        created_at TEXT NOT NULL
    """,
    "kb_articles": """
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        owner TEXT NOT NULL,
        version TEXT NOT NULL,
        freshness_status TEXT NOT NULL,
        last_verified_at TEXT NOT NULL,
        content_md TEXT NOT NULL,
        citation_key TEXT NOT NULL UNIQUE
    """,
    "kb_embeddings": """
        article_id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        token_vector_json TEXT NOT NULL,
        {EMBEDDING_COL}
        updated_at TEXT NOT NULL
    """,
    "upstream_raw_events": """
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        store_code TEXT NOT NULL,
        sku_code TEXT NOT NULL,
        upc_code TEXT,
        event_ts TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        source_status TEXT NOT NULL,
        payload_json TEXT NOT NULL
    """,
    "etl_transformed_rows": """
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        raw_event_id INTEGER NOT NULL,
        store_code TEXT NOT NULL,
        sku_code TEXT NOT NULL,
        upc_code TEXT,
        normalized_qty INTEGER NOT NULL,
        transform_ts TEXT NOT NULL,
        batch_week TEXT NOT NULL,
        etl_status TEXT NOT NULL,
        defect_tag TEXT
    """,
    "dashboard_metrics": """
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        store_code TEXT NOT NULL,
        metric_date TEXT NOT NULL,
        displayed_qty INTEGER NOT NULL,
        forecast_qty INTEGER NOT NULL,
        variance_pct {REAL} NOT NULL,
        ui_status TEXT NOT NULL
    """,
    "triage_runs": """
        id TEXT PRIMARY KEY,
        ticket_id INTEGER,
        profile_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        route_decision TEXT NOT NULL,
        guard_flags_json TEXT NOT NULL,
        sql_layer_verdict TEXT,
        coverage_score {REAL} NOT NULL,
        citations_json TEXT NOT NULL,
        draft_reply TEXT NOT NULL,
        trace_json TEXT NOT NULL,
        human_decision TEXT,
        reviewer_role TEXT,
        final_reply TEXT,
        created_at TEXT NOT NULL
    """,
    "kb_backlog_items": """
        id {AUTO_PK},
        profile_id TEXT NOT NULL,
        source_ticket_id INTEGER,
        item_type TEXT NOT NULL,
        title TEXT NOT NULL,
        owner TEXT,
        version TEXT,
        last_verified TEXT,
        lint_status TEXT NOT NULL,
        lint_errors_json TEXT NOT NULL,
        status TEXT NOT NULL,
        rank_score {REAL} NOT NULL DEFAULT 0,
        content_md TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
    """,
    "audit_receipts": """
        id {AUTO_PK},
        seq_num INTEGER NOT NULL UNIQUE,
        profile_id TEXT NOT NULL,
        actor TEXT NOT NULL,
        action_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        receipt_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
    """,
}

INDEXES = [
    "CREATE INDEX IF NOT EXISTS ix_tickets_profile ON tickets (profile_id)",
    "CREATE INDEX IF NOT EXISTS ix_kb_profile ON kb_articles (profile_id)",
    "CREATE INDEX IF NOT EXISTS ix_raw_profile_store ON upstream_raw_events (profile_id, store_code)",
    "CREATE INDEX IF NOT EXISTS ix_etl_profile_store ON etl_transformed_rows (profile_id, store_code)",
    "CREATE INDEX IF NOT EXISTS ix_etl_raw ON etl_transformed_rows (raw_event_id)",
    "CREATE INDEX IF NOT EXISTS ix_dash_profile_store ON dashboard_metrics (profile_id, store_code)",
    "CREATE INDEX IF NOT EXISTS ix_runs_ticket ON triage_runs (ticket_id)",
    "CREATE INDEX IF NOT EXISTS ix_backlog_profile ON kb_backlog_items (profile_id, item_type)",
]


def ddl_statements(engine: str) -> list[str]:
    is_pg = engine == "postgresql"
    tokens = {
        "{AUTO_PK}": "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT",
        "{REAL}": "DOUBLE PRECISION" if is_pg else "REAL",
        "{EMBEDDING_COL}": f"embedding vector({EMBEDDING_DIM})," if is_pg else "",
    }
    statements: list[str] = []
    if is_pg:
        statements.append("CREATE EXTENSION IF NOT EXISTS vector")
    for name in TABLE_ORDER:
        body = TABLES[name]
        for token, value in tokens.items():
            body = body.replace(token, value)
        statements.append(f"CREATE TABLE IF NOT EXISTS {name} ({body.rstrip().rstrip(',')}\n)")
    statements.extend(INDEXES)
    return statements


def drop_statements() -> list[str]:
    return [f"DROP TABLE IF EXISTS {name}" for name in reversed(TABLE_ORDER)]
