from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from ..config import Settings
from ..db import Database
from ..receipts import list_receipts, verify_chain
from .deps import get_db, get_settings, profile_or_404

router = APIRouter(prefix="/api/receipts", tags=["receipts"])


@router.get("")
def receipts(
    profile: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    db: Database = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    pid = profile_or_404(profile, settings) if profile else None
    chain = verify_chain(db)
    rows = list_receipts(db, pid, limit)
    return {"profile_id": pid, "valid": chain["valid"], "count": chain["count"], "listed": len(rows), "head_hash": chain.get("head_hash"), "receipts": rows}


@router.get("/verify")
def verify(db: Database = Depends(get_db)) -> dict:
    chain = verify_chain(db)
    return {**chain, "receipts": list_receipts(db, None, 200)}
