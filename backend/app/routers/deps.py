from __future__ import annotations

from fastapi import HTTPException, Request

from ..config import Settings
from ..db import Database
from ..services.profiles import UnknownProfile, resolve_profile_id


def get_db(request: Request) -> Database:
    return request.app.state.db


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def profile_or_404(profile_id: str | None, settings: Settings) -> str:
    try:
        return resolve_profile_id(profile_id, settings.default_profile)
    except UnknownProfile as exc:
        raise HTTPException(status_code=404, detail=f"Unknown profile '{exc.args[0]}'") from exc
