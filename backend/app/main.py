"""ResolveGraph FastAPI application factory."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from .config import FRONTEND_DIST, SEED, Settings, load_dotenv
from .db import Database
from .routers import knowledge, receipts, sql, system, triage
from .seeding import ensure_seeded


def create_app(settings: Settings | None = None, *, auto_seed: bool = True, frontend_dist: Path | None = None) -> FastAPI:
    if settings is None:
        load_dotenv()
        settings = Settings.from_env()
    db = Database(settings.database_url)
    if auto_seed:
        ensure_seeded(db)
    else:
        db.init_schema()

    app = FastAPI(
        title="ResolveGraph API",
        version="1.0.0",
        description="Deterministic AI triage, read-only SQL root-cause lab, human approval gate, and SHA-256 audit receipts.",
    )
    app.state.settings = settings
    app.state.db = db
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )
    for module in (system, triage, sql, knowledge, receipts):
        app.include_router(module.router)

    dist = frontend_dist if frontend_dist is not None else FRONTEND_DIST
    index_html = dist / "index.html"

    @app.get("/", include_in_schema=False)
    def root():
        if index_html.is_file():
            return FileResponse(index_html)
        return JSONResponse(
            {
                "name": "ResolveGraph",
                "status": "api_ready",
                "frontend": "not_built",
                "message": "API is running. Build the UI with: cd frontend && npm ci && npm run build, then restart python run.py.",
                "db_engine": db.engine,
                "llm_mode": settings.llm_mode,
                "seed": SEED,
                "endpoints": ["/api/health", "/api/profiles", "/api/tickets", "/api/sql/presets", "/api/evals/latest", "/docs"],
            }
        )

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="Not found")
        if not index_html.is_file():
            raise HTTPException(status_code=404, detail="Frontend not built")
        candidate = (dist / full_path).resolve()
        if candidate.is_file() and dist.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(index_html)

    return app
