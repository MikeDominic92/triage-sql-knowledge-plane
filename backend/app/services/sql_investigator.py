"""Read-only SQL investigator with deterministic 3-layer fault attribution.

Lineage order: upstream_raw_events -> etl_transformed_rows -> dashboard_metrics.
The verdict is the FIRST layer in lineage order with failing rows inside the
query scope, because downstream symptoms inherit upstream defects.

* upstream_data: source rows whose `source_status` is not `ok` (quarantined).
* etl_mapping: orphan ETL rows (no parent source event), duplicate UPC
  mappings (`ROW_NUMBER() > 1` per source event and UPC), and lag drift
  (normalized quantity differs from the source quantity).
* ui_output: dashboard weeks whose displayed quantity differs from the
  recomputed weekly ETL total.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

from ..config import Settings
from ..db import Database, ReadOnlyViolation, SandboxTimeout
from ..guardrails.sql_sandbox import SqlSandboxError, validate_sql
from .profiles import all_profiles, get_profile

LAYERS = ("upstream_data", "etl_mapping", "ui_output")
LAYER_TABLES = {
    "upstream_raw_events": "upstream_data",
    "etl_transformed_rows": "etl_mapping",
    "dashboard_metrics": "ui_output",
}
LAYER_LABELS = {"upstream_data": "Upstream data", "etl_mapping": "ETL mapping", "ui_output": "UI output"}


def _scope_clause(alias: str, stores: list[str] | None, profile_id: str) -> tuple[str, list[Any]]:
    if stores:
        marks = ", ".join("?" for _ in stores)
        return f"{alias}.store_code IN ({marks})", list(stores)
    return f"{alias}.profile_id = ?", [profile_id]


def _by_store(rows: list[dict[str, Any]]) -> dict[str, int]:
    return {r["store_code"]: int(r["n"]) for r in rows if int(r["n"])}


def attribute(
    db: Database,
    profile_id: str,
    stores: list[str] | None = None,
    allowed_layers: tuple[str, ...] = LAYERS,
) -> dict[str, Any]:
    """Compute failing row counts per lineage layer inside the scope and pick a verdict."""
    stores = sorted(set(stores or [])) or None
    u_where, u_params = _scope_clause("u", stores, profile_id)
    e_where, e_params = _scope_clause("e", stores, profile_id)
    d_where, d_params = _scope_clause("d", stores, profile_id)

    upstream_rows = db.query(
        f"SELECT u.store_code, u.source_status, COUNT(*) AS n FROM upstream_raw_events u WHERE {u_where}"
        " GROUP BY u.store_code, u.source_status ORDER BY u.store_code, u.source_status",
        u_params,
    )
    upstream_checked = sum(int(r["n"]) for r in upstream_rows)
    upstream_bad = [r for r in upstream_rows if r["source_status"] != "ok"]
    upstream_failing = sum(int(r["n"]) for r in upstream_bad)
    upstream_status_counts: dict[str, int] = {}
    for r in upstream_bad:
        upstream_status_counts[r["source_status"]] = upstream_status_counts.get(r["source_status"], 0) + int(r["n"])
    upstream_stores: dict[str, int] = {}
    for r in upstream_bad:
        upstream_stores[r["store_code"]] = upstream_stores.get(r["store_code"], 0) + int(r["n"])

    etl_checked = int(
        db.scalar(f"SELECT COUNT(*) AS n FROM etl_transformed_rows e WHERE {e_where}", e_params) or 0
    )
    orphans = _by_store(
        db.query(
            "SELECT e.store_code, COUNT(*) AS n FROM etl_transformed_rows e"
            " LEFT JOIN upstream_raw_events u ON u.id = e.raw_event_id"
            f" WHERE {e_where} AND u.id IS NULL GROUP BY e.store_code ORDER BY e.store_code",
            e_params,
        )
    )
    duplicates = _by_store(
        db.query(
            "WITH ranked AS (SELECT e.store_code, ROW_NUMBER() OVER"
            " (PARTITION BY e.raw_event_id, e.upc_code ORDER BY e.id) AS rn"
            f" FROM etl_transformed_rows e WHERE {e_where})"
            " SELECT store_code, COUNT(*) AS n FROM ranked WHERE rn > 1 GROUP BY store_code ORDER BY store_code",
            e_params,
        )
    )
    drift = _by_store(
        db.query(
            "SELECT e.store_code, COUNT(*) AS n FROM etl_transformed_rows e"
            " JOIN upstream_raw_events u ON u.id = e.raw_event_id"
            f" WHERE {e_where} AND e.normalized_qty <> u.quantity GROUP BY e.store_code ORDER BY e.store_code",
            e_params,
        )
    )
    etl_kinds = {
        "orphan": sum(orphans.values()),
        "duplicate_upc": sum(duplicates.values()),
        "lag_drift": sum(drift.values()),
    }
    etl_failing = sum(etl_kinds.values())
    etl_stores: dict[str, int] = {}
    for bucket in (orphans, duplicates, drift):
        for store, n in bucket.items():
            etl_stores[store] = etl_stores.get(store, 0) + n

    ui_checked = int(db.scalar(f"SELECT COUNT(*) AS n FROM dashboard_metrics d WHERE {d_where}", d_params) or 0)
    w_where, w_params = _scope_clause("x", stores, profile_id)
    ui_rows = db.query(
        "WITH w AS (SELECT x.store_code, x.batch_week, SUM(x.normalized_qty) AS q"
        f" FROM etl_transformed_rows x WHERE {w_where} GROUP BY x.store_code, x.batch_week)"
        " SELECT d.store_code, COUNT(*) AS n FROM dashboard_metrics d"
        " LEFT JOIN w ON w.store_code = d.store_code AND w.batch_week = d.metric_date"
        f" WHERE {d_where} AND d.displayed_qty <> COALESCE(w.q, 0) GROUP BY d.store_code ORDER BY d.store_code",
        w_params + d_params,
    )
    ui_stores = _by_store(ui_rows)
    ui_failing = sum(ui_stores.values())

    breakdown = {
        "upstream_data": {
            "failing_rows": upstream_failing,
            "checked_rows": upstream_checked,
            "stores": sorted(upstream_stores),
            "detail": dict(sorted(upstream_status_counts.items())),
        },
        "etl_mapping": {
            "failing_rows": etl_failing,
            "checked_rows": etl_checked,
            "stores": sorted(etl_stores),
            "detail": etl_kinds,
        },
        "ui_output": {
            "failing_rows": ui_failing,
            "checked_rows": ui_checked,
            "stores": sorted(ui_stores),
            "detail": {"mismatched_weeks": ui_failing},
        },
    }

    verdict = "none"
    for layer in LAYERS:
        if layer in allowed_layers and breakdown[layer]["failing_rows"] > 0:
            verdict = layer
            break
    total_failing = sum(breakdown[layer]["failing_rows"] for layer in allowed_layers)
    probabilities = layer_probabilities(verdict, breakdown, allowed_layers)
    confidence = probabilities.get(verdict, 0.0) if verdict != "none" else 0.0

    scope_text = (
        f"{len(stores)} {'entity' if len(stores) == 1 else 'entities'} ({', '.join(stores)})" if stores else f"profile {profile_id}"
    )
    parts = [f"Scope: {scope_text}."]
    parts.append(
        f"Upstream data: {upstream_failing} of {upstream_checked} source rows quarantined"
        + (f" ({', '.join(f'{n} {k}' for k, n in sorted(upstream_status_counts.items()))})" if upstream_status_counts else "")
        + "."
    )
    etl_detail = ", ".join(f"{n} {k}" for k, n in etl_kinds.items() if n)
    parts.append(
        f"ETL mapping: {etl_failing} failing of {etl_checked} ETL rows" + (f" ({etl_detail})" if etl_detail else "") + "."
    )
    parts.append(f"UI output: {ui_failing} of {ui_checked} dashboard weeks mismatched against ETL totals.")
    if verdict == "none":
        parts.append("Verdict: none, no failing rows in any lineage layer for this scope.")
    else:
        parts.append(f"Verdict: {verdict}, the first failing layer in lineage order.")
    proof_summary = " ".join(parts)
    proof_payload = json.dumps(
        {"profile_id": profile_id, "stores": stores, "breakdown": breakdown, "verdict": verdict}, sort_keys=True
    )
    proof_hash = hashlib.sha256(proof_payload.encode("utf-8")).hexdigest()
    return {
        "verdict": verdict,
        "confidence": round(confidence, 4),
        "probabilities": probabilities,
        "breakdown": breakdown,
        "scope": {"profile_id": profile_id, "stores": stores or [], "layers": list(allowed_layers)},
        "total_failing_rows": total_failing,
        "proof_summary": proof_summary,
        "proof_hash": proof_hash,
    }


def layer_probabilities(verdict: str, breakdown: dict[str, Any], allowed: tuple[str, ...] = LAYERS) -> dict[str, float]:
    """Calibrated layer probabilities for Brier scoring (deterministic)."""
    if verdict == "none":
        return {layer: round(1.0 / 3.0, 4) for layer in LAYERS}
    failing = {layer: breakdown[layer]["failing_rows"] if layer in allowed else 0 for layer in LAYERS}
    total = sum(failing.values()) or 1
    share = failing[verdict] / total
    top = 0.6 + 0.35 * share
    rest = (1.0 - top) / 2.0
    return {layer: round(top if layer == verdict else rest, 4) for layer in LAYERS}


def _known_store_codes() -> dict[str, str]:
    codes: dict[str, str] = {}
    for pid, profile in all_profiles().items():
        for store in profile["lineage"]["stores"]:
            codes[store] = pid
    return codes


def scope_from_result(columns: list[str], rows: list[list[Any]]) -> list[str]:
    known = _known_store_codes()
    found: set[str] = set()
    for row in rows:
        for value in row:
            if isinstance(value, str) and value in known:
                found.add(value)
    return sorted(found)


def run_query(
    db: Database,
    settings: Settings,
    profile_id: str,
    sql: str,
    preset_id: str | None = None,
) -> dict[str, Any]:
    """Validate, execute read-only, and attribute. Raises SqlSandboxError for rejected SQL."""
    profile = get_profile(profile_id)
    decision = validate_sql(sql, max_rows=settings.sql_max_rows, timeout_ms=settings.sql_timeout_ms)
    try:
        result = db.readonly_query(decision.sql, decision.max_rows, decision.timeout_ms)
    except SandboxTimeout as exc:
        raise SqlSandboxError("timeout", str(exc)) from exc
    except ReadOnlyViolation as exc:
        raise SqlSandboxError("read_only_violation", f"Database refused a write on the read-only connection: {exc}") from exc
    except Exception as exc:  # syntax errors and unknown columns are user errors, not server faults
        raise SqlSandboxError("execution_error", f"Query failed: {exc}") from exc

    stores = scope_from_result(result["columns"], result["rows"])
    if not result["rows"]:
        attribution = {
            "verdict": "none",
            "confidence": 0.0,
            "probabilities": {layer: round(1.0 / 3.0, 4) for layer in LAYERS},
            "breakdown": None,
            "scope": {"profile_id": profile["id"], "stores": [], "layers": list(LAYERS)},
            "total_failing_rows": 0,
            "proof_summary": "Query returned zero rows, so no failing rows were found in scope. Verdict: none.",
            "proof_hash": hashlib.sha256(f"empty|{profile['id']}|{decision.sql}".encode()).hexdigest(),
        }
    elif stores:
        attribution = attribute(db, profile["id"], stores)
    else:
        layers = tuple(LAYER_TABLES[t] for t in decision.tables if t in LAYER_TABLES)
        ordered = tuple(layer for layer in LAYERS if layer in layers) or LAYERS
        attribution = attribute(db, profile["id"], None, ordered)

    return {
        "profile_id": profile["id"],
        "preset_id": preset_id,
        "columns": result["columns"],
        "rows": result["rows"],
        "row_count": len(result["rows"]),
        "elapsed_ms": result["elapsed_ms"],
        "truncated": result["truncated"],
        "layer_verdict": attribution["verdict"],
        "verdict_confidence": attribution["confidence"],
        "layer_probabilities": attribution["probabilities"],
        "layer_breakdown": attribution["breakdown"],
        "scope": attribution["scope"],
        "failing_row_count": attribution["total_failing_rows"],
        "proof_summary": attribution["proof_summary"],
        "proof_hash": attribution["proof_hash"],
        "sandbox": {
            "statement_type": decision.statement_type,
            "read_only": True,
            "max_rows": decision.max_rows,
            "timeout_ms": decision.timeout_ms,
            "tables": decision.tables,
            "engine": db.engine,
        },
    }


def presets_for(profile_id: str) -> list[dict[str, Any]]:
    profile = get_profile(profile_id)
    return [
        {
            "id": p["id"],
            "title": p["title"],
            "description": p["description"],
            "sql": p["sql"],
            "expected_layer": p["expected_layer"],
        }
        for p in profile["sql_presets"]
    ]
