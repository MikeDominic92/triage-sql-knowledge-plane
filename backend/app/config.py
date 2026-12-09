"""Runtime configuration for ResolveGraph.

Every setting comes from environment variables so the app boots with zero
API keys. Values mirror `.env.example` at the repository root.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PROFILES_DIR = REPO_ROOT / "profiles"
EVALS_DIR = REPO_ROOT / "evals"
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

SEED = 20261207
DEFAULT_PROFILE = "afresh-supply-chain-sql"
COVERAGE_FLOOR = 0.60


def load_dotenv(path: Path | None = None) -> None:
    """Minimal `.env` loader (no dependency). Existing env vars always win."""
    env_path = path or (REPO_ROOT / ".env")
    if not env_path.is_file():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class Settings:
    app_env: str = "development"
    llm_mode: str = "mock"
    default_profile: str = DEFAULT_PROFILE
    database_url: str = "sqlite:///./resolvegraph_demo.db"
    sql_max_rows: int = 500
    sql_timeout_ms: int = 2000
    llm_api_base_url: str = ""
    llm_api_key: str = field(default="", repr=False)
    llm_model: str = "local-model"
    ollama_base_url: str = ""
    cors_origins: tuple[str, ...] = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    )

    @classmethod
    def from_env(cls, **overrides: object) -> "Settings":
        values: dict[str, object] = {
            "app_env": os.environ.get("APP_ENV", "development"),
            "llm_mode": os.environ.get("APP_LLM_MODE", "mock").strip().lower() or "mock",
            "default_profile": os.environ.get("APP_DEFAULT_PROFILE", DEFAULT_PROFILE),
            "database_url": os.environ.get("DATABASE_URL", "sqlite:///./resolvegraph_demo.db"),
            "sql_max_rows": min(_int_env("SQL_SANDBOX_MAX_ROWS", 500), 500),
            "sql_timeout_ms": min(_int_env("SQL_SANDBOX_TIMEOUT_MS", 2000), 2000),
            "llm_api_base_url": os.environ.get("LLM_API_BASE_URL", ""),
            "llm_api_key": os.environ.get("LLM_API_KEY", ""),
            "llm_model": os.environ.get("LLM_MODEL", "local-model"),
            "ollama_base_url": os.environ.get("OLLAMA_BASE_URL", ""),
        }
        values.update({k: v for k, v in overrides.items() if v is not None})
        return cls(**values)  # type: ignore[arg-type]

    @property
    def db_engine(self) -> str:
        return "postgresql" if self.database_url.startswith(("postgresql://", "postgres://")) else "sqlite"
