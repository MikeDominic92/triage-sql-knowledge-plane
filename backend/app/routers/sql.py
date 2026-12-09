from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from ..config import Settings
from ..db import Database
from ..guardrails.sql_sandbox import MAX_ROWS, TIMEOUT_MS, SqlSandboxError
from ..schemas import SqlQueryRequest
from ..services import sql_investigator
from .deps import get_db, get_settings, profile_or_404

router = APIRouter(prefix="/api/sql", tags=["sql"])


@router.get("/presets")
def presets(profile: str | None = Query(default=None), settings: Settings = Depends(get_settings)) -> dict:
    pid = profile_or_404(profile, settings)
    return {
        "profile_id": pid,
        "sandbox": {"allowed": ["SELECT", "WITH"], "max_rows": MAX_ROWS, "timeout_ms": TIMEOUT_MS, "read_only": True},
        "presets": sql_investigator.presets_for(pid),
    }


@router.post("/query")
def query(req: SqlQueryRequest, db: Database = Depends(get_db), settings: Settings = Depends(get_settings)):
    pid = profile_or_404(req.profile_id, settings)
    try:
        return sql_investigator.run_query(db, settings, pid, req.sql, req.preset_id)
    except SqlSandboxError as exc:
        return JSONResponse(
            status_code=400,
            content={
                "detail": exc.message,
                "code": exc.code,
                "blocked": exc.code not in {"execution_error"},
                "sandbox": {"allowed": ["SELECT", "WITH"], "max_rows": MAX_ROWS, "timeout_ms": TIMEOUT_MS, "read_only": True},
            },
        )
