"""Deterministic synthetic seed (seed=20261207).

Generates, from the declarative profiles in `profiles/`:
* 60 tickets (15 per profile across 4 weeks)
* 28 KB articles (7 per profile) plus 64 dim token vectors (pgvector on PostgreSQL)
* 500 upstream_raw_events (125 per profile; 24 quarantined at the source)
* 485 etl_transformed_rows (476 loaded plus 4 orphan plus 5 duplicate UPC rows;
  15 planted ETL defects including 6 lag drift rows)
* 128 dashboard_metrics (8 entities x 4 weeks per profile; 8 stale UI weeks)
* 4 pre-release manifests, 8 SKILL.md registry candidates, seeded KB backlog
* a seeded SHA-256 receipt chain

Every value derives from `random.Random(20261207)` and fixed timestamps, so
two fresh seeds produce byte identical table dumps (see `dataset_hash`).
"""
from __future__ import annotations

import datetime as dt
import json
import random
import re
from typing import Any

from .config import SEED
from .db import Database
from .receipts import append_receipt, canonical_json, sha256
from .services import kb_factory
from .services.profiles import all_profiles
from .services.text import token_vector

BASE_DATE = dt.datetime(2026, 11, 9, 0, 0, 0)  # Monday of week 1
WEEK_STARTS = [BASE_DATE + dt.timedelta(days=7 * i) for i in range(4)]
SEEDED_AT = "2026-12-07T09:00:00Z"
EVENTS_PER_PROFILE = 125
EMAIL_SAFE = re.compile(r"\.(invalid|example)$")


def _iso(ts: dt.datetime) -> str:
    return ts.strftime("%Y-%m-%dT%H:%M:%SZ")


def _week_start(ts: dt.datetime) -> str:
    monday = ts - dt.timedelta(days=ts.weekday())
    return monday.strftime("%Y-%m-%d")


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", ".", name.lower()).strip(".") or "requester"


def _upc(rng: random.Random, style: str) -> str:
    if style == "numeric12":
        return "".join(str(rng.randint(0, 9)) for _ in range(12))
    prefix = style.split(":", 1)[1] if ":" in style else "KEY"
    return f"{prefix}-{rng.getrandbits(32):08x}"


def build_dataset(seed: int = SEED) -> dict[str, list[dict[str, Any]]]:
    rng = random.Random(seed)
    profiles = list(all_profiles().values())
    data: dict[str, list[dict[str, Any]]] = {
        "tickets": [], "kb_articles": [], "kb_embeddings": [], "upstream_raw_events": [],
        "etl_transformed_rows": [], "dashboard_metrics": [], "kb_backlog_items": [],
    }
    ticket_id = article_id = raw_id = etl_id = dash_id = 0
    orphan_seq = 0

    for profile in profiles:
        pid = profile["id"]
        domain = profile["requester_domain"]
        assert EMAIL_SAFE.search(domain), f"unsafe requester domain {domain}"

        # Tickets ---------------------------------------------------------
        for t in profile["tickets"]:
            ticket_id += 1
            week = int(t["week_index"])
            created = WEEK_STARTS[week - 1] + dt.timedelta(days=rng.randint(0, 4), hours=rng.randint(8, 17), minutes=rng.choice([0, 15, 30, 45]))
            data["tickets"].append({
                "id": ticket_id, "profile_id": pid, "external_key": t["external_key"], "channel": t["channel"],
                "requester_name": t["requester_name"], "requester_email": f"{_slug(t['requester_name'])}@{domain}",
                "subject": t["subject"], "body": t["body"], "priority": t["priority"], "status": t["status"],
                "expected_route": t["expected_route"], "expected_layer": t.get("expected_layer"), "week_index": week,
                "reopened": int(t.get("reopened", 0)), "zero_edit": int(t.get("zero_edit", 0)),
                "csat_score": float(t["csat_score"]) if t.get("csat_score") is not None else None,
                "created_at": _iso(created),
            })

        # KB articles + embeddings -----------------------------------------
        for art in profile["kb_articles"]:
            article_id += 1
            data["kb_articles"].append({
                "id": article_id, "profile_id": pid, "slug": art["slug"], "title": art["title"], "category": art["category"],
                "owner": art["owner"], "version": art["version"],
                "freshness_status": kb_factory.freshness_status(art["last_verified_at"]),
                "last_verified_at": art["last_verified_at"], "content_md": art["content_md"], "citation_key": art["citation_key"],
            })
            data["kb_embeddings"].append({
                "article_id": article_id, "profile_id": pid,
                "token_vector_json": json.dumps(token_vector(art["title"] + " " + art["content_md"])),
                "updated_at": SEEDED_AT,
            })

        # Lineage: upstream -> ETL -> dashboard ----------------------------
        lin = profile["lineage"]
        stores, skus = lin["stores"], lin["skus"]
        plan = lin["fault_plan"]
        sku_upc = {sku: _upc(rng, lin["upc_style"]) for sku in skus}
        lo, hi = lin["quantity_range"]
        events = []
        for i in range(EVENTS_PER_PROFILE):
            ts = BASE_DATE + dt.timedelta(days=rng.randint(0, 26), hours=rng.randint(0, 22), minutes=rng.randint(0, 59))
            sku = rng.choice(skus)
            events.append({"store_code": stores[i % len(stores)], "sku_code": sku, "upc_code": sku_upc[sku],
                           "event_ts": ts, "quantity": rng.randint(lo, hi)})
        events.sort(key=lambda e: (e["event_ts"], e["store_code"], e["sku_code"]))

        # Quarantine 3 source rows in each upstream fault entity.
        bad_statuses = lin["upstream_bad_statuses"]
        bad_index: dict[int, str] = {}
        n_bad = 0
        for store in plan["upstream_data"]:
            idxs = [i for i, e in enumerate(events) if e["store_code"] == store]
            for j in sorted(rng.sample(idxs, 3)):
                bad_index[j] = bad_statuses[n_bad % len(bad_statuses)]
                n_bad += 1

        raw_rows = []
        for i, e in enumerate(events):
            raw_id += 1
            status = bad_index.get(i, "ok")
            upc = e["upc_code"]
            payload: dict[str, Any] = {"source": lin["batch_prefix"].lower(), "uom": "unit", "line": i + 1}
            if status == "malformed_upc":
                upc = upc[:6] + "XX" + upc[8:]
                payload["error"] = "UPC failed check digit validation"
            elif status in ("missing_store_ref", "missing_workspace_ref"):
                payload["error"] = "store reference missing in source record"
                payload["store_ref"] = None
            elif status in ("unknown_employee_ref", "missing_manager_ref"):
                payload["error"] = f"{status.replace('_', ' ')} in HRIS record"
            elif status != "ok":
                payload["error"] = f"{status.replace('_', ' ')}"
            row = {
                "id": raw_id, "profile_id": pid, "batch_id": f"{lin['batch_prefix']}-{e['event_ts']:%m%d}",
                "store_code": e["store_code"], "sku_code": e["sku_code"], "upc_code": upc,
                "event_ts": _iso(e["event_ts"]), "quantity": e["quantity"], "source_status": status,
                "payload_json": canonical_json(payload),
                "_ts": e["event_ts"],
            }
            raw_rows.append(row)

        etl_rows = []
        for r in raw_rows:
            if r["source_status"] != "ok":
                continue
            t_ts = r["_ts"] + dt.timedelta(hours=rng.randint(1, 6))
            etl_rows.append({
                "profile_id": pid, "raw_event_id": r["id"], "store_code": r["store_code"], "sku_code": r["sku_code"],
                "upc_code": r["upc_code"], "normalized_qty": r["quantity"], "transform_ts": t_ts,
                "etl_status": "loaded", "defect_tag": None,
            })

        # Plant ETL defects only in the ETL fault entities.
        etl_stores = plan["etl_mapping"]
        defects = lin["etl_defects"]
        kinds = ["orphan"] * defects["orphan"] + ["duplicate_upc"] * defects["duplicate_upc"] + ["lag_drift"] * defects["lag_drift"]
        used: set[int] = set()
        extra_rows = []
        for k, kind in enumerate(kinds):
            store = etl_stores[k % len(etl_stores)]
            candidates = [
                idx for idx, row in enumerate(etl_rows)
                if row["store_code"] == store and idx not in used and row["transform_ts"] < WEEK_STARTS[3]
            ]
            pick = candidates[rng.randrange(len(candidates))]
            used.add(pick)
            base = etl_rows[pick]
            if kind == "orphan":
                orphan_seq += 1
                ts = base["transform_ts"] + dt.timedelta(hours=2)
                extra_rows.append({**base, "raw_event_id": 90000 + orphan_seq, "sku_code": rng.choice(skus),
                                   "upc_code": _upc(rng, lin["upc_style"]), "normalized_qty": rng.randint(lo, hi),
                                   "transform_ts": ts, "defect_tag": "orphan"})
            elif kind == "duplicate_upc":
                other = skus[(skus.index(base["sku_code"]) + 1) % len(skus)]
                extra_rows.append({**base, "sku_code": other, "transform_ts": base["transform_ts"] + dt.timedelta(minutes=5),
                                   "defect_tag": "duplicate_upc"})
            else:
                drift = max(1, round(base["normalized_qty"] * 0.25))
                base["transform_ts"] = base["transform_ts"] + dt.timedelta(days=3, hours=rng.randint(0, 6))
                base["normalized_qty"] = base["normalized_qty"] + drift
                base["etl_status"] = "late_load"
                base["defect_tag"] = "lag_drift"
        all_etl = sorted(etl_rows + extra_rows, key=lambda r: (r["transform_ts"], r["raw_event_id"], r["sku_code"]))
        for row in all_etl:
            etl_id += 1
            data["etl_transformed_rows"].append({
                "id": etl_id, **{k: v for k, v in row.items() if k != "transform_ts"},
                "transform_ts": _iso(row["transform_ts"]), "batch_week": _week_start(row["transform_ts"]),
            })

        for r in raw_rows:
            r.pop("_ts")
            data["upstream_raw_events"].append(r)

        # Dashboard: faithful weekly render of ETL except stale UI weeks.
        weekly: dict[tuple[str, str], int] = {}
        for row in all_etl:
            key = (row["store_code"], _week_start(row["transform_ts"]))
            weekly[key] = weekly.get(key, 0) + row["normalized_qty"]
        ui_store = plan["ui_output"][0]
        for store in stores:
            previous = None
            for w_idx, start in enumerate(WEEK_STARTS):
                week = start.strftime("%Y-%m-%d")
                actual = weekly.get((store, week), 0)
                displayed, status = actual, "ok"
                if store == ui_store and w_idx in (1, 2):
                    displayed = previous if previous is not None and previous != actual else actual + 7
                    status = lin["ui_fault_status"]
                forecast = max(1, round(actual * rng.uniform(0.9, 1.15)))
                dash_id += 1
                data["dashboard_metrics"].append({
                    "id": dash_id, "profile_id": pid, "store_code": store, "metric_date": week,
                    "displayed_qty": displayed, "forecast_qty": forecast,
                    "variance_pct": round((displayed - forecast) / forecast * 100.0, 2), "ui_status": status,
                })
                previous = actual

        # Knowledge Factory: skills, manifests, KB backlog -----------------
        for skill in profile["skills"]:
            lint = kb_factory.lint_skill(
                title=skill["title"], owner=skill["owner"], version=skill["version"],
                last_verified=skill["last_verified"], content=skill["content_md"], as_of=kb_factory.REFERENCE_DATE,
            )
            data["kb_backlog_items"].append({
                "profile_id": pid, "source_ticket_id": None, "item_type": "skill_registry", "title": skill["title"],
                "owner": skill["owner"] or None, "version": skill["version"], "last_verified": skill["last_verified"],
                "lint_status": "passed" if lint["passed"] else "failed", "lint_errors_json": json.dumps(lint["errors"]),
                "status": "approved" if lint["passed"] else "rejected", "rank_score": 0.0, "content_md": skill["content_md"],
                "payload_json": canonical_json({"warnings": lint["warnings"], "content_sha256": sha256(skill["content_md"]), "seeded": True}),
                "created_at": SEEDED_AT,
            })
        manifest = profile["release_manifest"]
        data["kb_backlog_items"].append({
            "profile_id": pid, "source_ticket_id": None, "item_type": "release_check", "title": manifest["title"],
            "owner": manifest["owner"], "version": None, "last_verified": None, "lint_status": "not_applicable",
            "lint_errors_json": "[]", "status": "ready" if all(c["status"] == "pass" for c in manifest["checks"]) else "blocked",
            "rank_score": 0.0, "content_md": "",
            "payload_json": canonical_json({"release": manifest["release"], "target_date": manifest["target_date"], "checks": manifest["checks"]}),
            "created_at": SEEDED_AT,
        })
        for art in profile["kb_articles"]:
            status = kb_factory.freshness_status(art["last_verified_at"])
            if status == "fresh":
                continue
            data["kb_backlog_items"].append({
                "profile_id": pid, "source_ticket_id": None, "item_type": "kb_update",
                "title": f"Re-verify {art['citation_key']}: {art['title']}", "owner": art["owner"], "version": art["version"],
                "last_verified": art["last_verified_at"], "lint_status": "not_applicable", "lint_errors_json": "[]",
                "status": "queued", "rank_score": 2.0 if status == "stale" else 1.5,
                "content_md": f"Article is {status.replace('_', ' ')} (last verified {art['last_verified_at']}). Confirm steps against the current release and bump the version.",
                "payload_json": canonical_json({"citation_key": art["citation_key"], "freshness_status": status, "seeded": True}),
                "created_at": SEEDED_AT,
            })
        reopened = [t for t in profile["tickets"] if t.get("reopened")]
        for t in reopened:
            data["kb_backlog_items"].append({
                "profile_id": pid, "source_ticket_id": next(x["id"] for x in data["tickets"] if x["external_key"] == t["external_key"]),
                "item_type": "kb_update", "title": f"Reopen review: {t['subject']}", "owner": profile["kb_articles"][0]["owner"],
                "version": None, "last_verified": None, "lint_status": "not_applicable", "lint_errors_json": "[]",
                "status": "queued", "rank_score": 1.75,
                "content_md": f"Ticket {t['external_key']} was reopened. Check whether the cited guidance or intake questions need an update.",
                "payload_json": canonical_json({"external_key": t["external_key"], "reason": "reopened", "seeded": True}),
                "created_at": SEEDED_AT,
            })
    return data


INSERT_COLUMNS = {
    "tickets": ["id", "profile_id", "external_key", "channel", "requester_name", "requester_email", "subject", "body", "priority",
                "status", "expected_route", "expected_layer", "week_index", "reopened", "zero_edit", "csat_score", "created_at"],
    "kb_articles": ["id", "profile_id", "slug", "title", "category", "owner", "version", "freshness_status", "last_verified_at",
                    "content_md", "citation_key"],
    "upstream_raw_events": ["id", "profile_id", "batch_id", "store_code", "sku_code", "upc_code", "event_ts", "quantity",
                            "source_status", "payload_json"],
    "etl_transformed_rows": ["id", "profile_id", "raw_event_id", "store_code", "sku_code", "upc_code", "normalized_qty",
                             "transform_ts", "batch_week", "etl_status", "defect_tag"],
    "dashboard_metrics": ["id", "profile_id", "store_code", "metric_date", "displayed_qty", "forecast_qty", "variance_pct", "ui_status"],
    "kb_backlog_items": ["profile_id", "source_ticket_id", "item_type", "title", "owner", "version", "last_verified", "lint_status",
                         "lint_errors_json", "status", "rank_score", "content_md", "payload_json", "created_at"],
}


def _seed_receipts(tx: Any, data: dict[str, list[dict[str, Any]]]) -> None:
    """Historical approvals: 2 resolved tickets per profile plus each approved registry skill."""
    by_profile: dict[str, list[dict[str, Any]]] = {}
    for t in data["tickets"]:
        by_profile.setdefault(t["profile_id"], []).append(t)
    profiles = all_profiles()
    for pid, tickets in by_profile.items():
        resolved = [t for t in tickets if t["status"] == "resolved" and t["expected_route"] == "grounded_answer"][:2]
        for t in resolved:
            created = dt.datetime.strptime(t["created_at"], "%Y-%m-%dT%H:%M:%SZ") + dt.timedelta(hours=2)
            append_receipt(
                tx, profile_id=pid, actor=f"{profiles[pid]['support_team']} reviewer", action_type="triage_decision",
                target_id=f"ticket:{t['external_key']}",
                details={"decision": "approve", "edited": not bool(t["zero_edit"]), "reply_sha256": sha256(t["subject"] + t["body"]),
                         "outbound_sent": False, "seeded": True},
                created_at=_iso(created),
            )
        for item in data["kb_backlog_items"]:
            if item["profile_id"] == pid and item["item_type"] == "skill_registry" and item["status"] == "approved":
                append_receipt(
                    tx, profile_id=pid, actor="AI Governance reviewer", action_type="skill_registry_approve",
                    target_id=f"skill:{item['title']}",
                    details={"title": item["title"], "owner": item["owner"], "version": item["version"],
                             "content_sha256": sha256(item["content_md"]), "seeded": True},
                    created_at="2026-12-06T16:00:00Z",
                )


def seed_database(db: Database, seed: int = SEED) -> dict[str, Any]:
    """Drop, recreate, and seed every table. Returns counts plus the dataset hash."""
    from .services import triage_pipeline

    data = build_dataset(seed)
    db.drop_all()
    db.init_schema()
    with db.transaction() as tx:
        for table, cols in INSERT_COLUMNS.items():
            rows = data[table]
            if not rows:
                continue
            sql = f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)})"
            tx.executemany(sql, [[row.get(c) for c in cols] for row in rows])
        if db.engine == "postgresql":
            tx.executemany(
                "INSERT INTO kb_embeddings (article_id, profile_id, token_vector_json, embedding, updated_at)"
                " VALUES (?, ?, ?, ?::vector, ?)",
                [[e["article_id"], e["profile_id"], e["token_vector_json"],
                  "[" + ",".join(f"{v:.6f}" for v in json.loads(e["token_vector_json"])) + "]", e["updated_at"]]
                 for e in data["kb_embeddings"]],
            )
        else:
            tx.executemany(
                "INSERT INTO kb_embeddings (article_id, profile_id, token_vector_json, updated_at) VALUES (?, ?, ?, ?)",
                [[e["article_id"], e["profile_id"], e["token_vector_json"], e["updated_at"]] for e in data["kb_embeddings"]],
            )
        _seed_receipts(tx, data)
    triage_pipeline.invalidate_cache()
    counts = table_counts(db)
    return {"seed": seed, "counts": counts, "dataset_hash": dataset_hash(db)}


HASH_TABLES = [
    ("tickets", "id"), ("kb_articles", "id"), ("kb_embeddings", "article_id"), ("upstream_raw_events", "id"),
    ("etl_transformed_rows", "id"), ("dashboard_metrics", "id"), ("kb_backlog_items", "id"), ("audit_receipts", "seq_num"),
]


def table_counts(db: Database) -> dict[str, int]:
    return {t: int(db.scalar(f"SELECT COUNT(*) AS n FROM {t}") or 0) for t, _ in HASH_TABLES + [("triage_runs", "id")]}


def dataset_hash(db: Database) -> str:
    parts = []
    for table, key in HASH_TABLES:
        rows = db.query(f"SELECT * FROM {table} ORDER BY {key}")
        if table == "kb_embeddings":
            rows = [{k: v for k, v in r.items() if k != "embedding"} for r in rows]
        for r in rows:
            for k, v in list(r.items()):
                if isinstance(v, float):
                    r[k] = round(v, 6)
        parts.append(f"{table}:{sha256(canonical_json(rows))}")
    return sha256("\n".join(parts))


def ensure_seeded(db: Database) -> bool:
    """Seed when the database is missing or empty. Returns True when a seed ran."""
    if db.ticket_count() > 0:
        db.init_schema()
        return False
    seed_database(db)
    return True
