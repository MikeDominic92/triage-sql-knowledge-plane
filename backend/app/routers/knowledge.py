from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from ..config import Settings
from ..db import Database
from ..schemas import KbPromoteRequest, SkillLintRequest
from ..services import kb_factory
from .deps import get_db, get_settings, profile_or_404

router = APIRouter(prefix="/api", tags=["knowledge"])


@router.get("/ops/weekly")
def ops_weekly(profile: str | None = Query(default=None), db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    pid = profile_or_404(profile, settings)
    return kb_factory.weekly_kpis(db, settings, pid)


@router.get("/kb/backlog")
def kb_backlog(profile: str | None = Query(default=None), db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    pid = profile_or_404(profile, settings)
    return kb_factory.backlog(db, pid)


@router.post("/skills/lint")
def skills_lint(req: SkillLintRequest, db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    pid = profile_or_404(req.profile_id, settings)
    lint = kb_factory.lint_skill(
        title=req.title, owner=req.owner, version=req.version, last_verified=req.last_verified, content=req.content
    )
    saved = None
    if req.save:
        saved = kb_factory.save_skill(db, pid, lint, req.content, (req.reviewer or "").strip() or "skills-registry-reviewer")
    return {
        "profile_id": pid,
        "passed": lint["passed"],
        "errors": lint["errors"],
        "warnings": lint["warnings"],
        "normalized": lint["normalized"],
        "as_of": lint["as_of"],
        "saved_item": saved,
    }


@router.post("/kb/promote")
def kb_promote(req: KbPromoteRequest, db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    pid = profile_or_404(req.profile_id, settings)
    try:
        return kb_factory.promote(
            db, pid, ticket_id=req.ticket_id, triage_run_id=req.triage_run_id, defect_tag=req.defect_tag,
            title=req.title, owner=req.owner, actor=(req.actor or "").strip() or "support-engineer",
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
