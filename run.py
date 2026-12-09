"""ResolveGraph zero-key local launcher.

    python run.py

Seeds SQLite deterministically (seed=20261207) when the database is missing
or empty, then serves the API and the built frontend (frontend/dist) on
http://127.0.0.1:8000. Set PORT, HOST, or DATABASE_URL to override.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "backend"))

from app.config import Settings, load_dotenv  # noqa: E402
from app.main import create_app  # noqa: E402


def main() -> None:
    load_dotenv(ROOT / ".env")
    os.environ.setdefault("APP_LLM_MODE", "mock")
    settings = Settings.from_env()
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    app = create_app(settings)
    print(f"ResolveGraph ready on http://{host}:{port} (db={settings.db_engine}, llm={settings.llm_mode})", flush=True)
    import uvicorn

    uvicorn.run(app, host=host, port=port, log_level=os.environ.get("LOG_LEVEL", "info"))


if __name__ == "__main__":
    main()
