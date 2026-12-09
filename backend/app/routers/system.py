from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException

from ..config import EVALS_DIR, SEED, Settings
from ..db import Database
from ..receipts import verify_chain
from ..seeding import seed_database
from ..services.profiles import all_profiles, profile_summary, resolve_profile_id
from .deps import get_db, get_settings

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health(db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    chain = verify_chain(db)
    return {
        "status": "ok",
        "db_engine": db.engine,
        "llm_mode": settings.llm_mode,
        "seeded_tickets": db.ticket_count(),
        "receipt_chain_valid": chain["valid"],
        "receipt_count": chain["count"],
        "seed": SEED,
        "profiles": len(all_profiles()),
        "version": "1.0.0",
    }


@router.get("/profiles")
def profiles(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "default_profile": resolve_profile_id(None, settings.default_profile),
        "profiles": [profile_summary(p) for p in all_profiles().values()],
    }


@router.post("/demo/reset")
def demo_reset(db: Database = Depends(get_db)) -> dict:
    summary = seed_database(db)
    return {
        "reset": True,
        "seed": summary["seed"],
        "ticket_count": summary["counts"]["tickets"],
        "receipt_count": summary["counts"]["audit_receipts"],
        "dataset_hash": summary["dataset_hash"],
        "counts": summary["counts"],
    }


@router.get("/evals/latest")
def evals_latest() -> dict:
    path = EVALS_DIR / "results" / "latest.json"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="No eval results yet. Run: python evals/run_eval.py")
    data = json.loads(path.read_text(encoding="utf-8"))
    keys = [
        "generated_at", "total_cases", "passed_cases", "pass_rate", "route_accuracy", "sql_layer_accuracy",
        "never_answer_leak_rate", "ungrounded_citation_rate", "citation_accuracy", "brier_score", "brier_skill_score",
        "wilson_ci_95", "by_category", "per_route", "thresholds", "gates", "all_gates_passed", "regression",
        "dataset_hash", "seed", "db_engine",
    ]
    return {k: data.get(k) for k in keys}
