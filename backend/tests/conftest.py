from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.db import Database  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def db_url(tmp_path: Path) -> str:
    return f"sqlite:///{tmp_path / 'resolvegraph_test.db'}"


@pytest.fixture()
def settings(db_url: str) -> Settings:
    return Settings.from_env(database_url=db_url, llm_mode="mock")


@pytest.fixture()
def app(settings: Settings, tmp_path: Path):
    return create_app(settings, frontend_dist=tmp_path / "no-dist")


@pytest.fixture()
def client(app) -> TestClient:
    return TestClient(app)


@pytest.fixture()
def db(app) -> Database:
    return app.state.db
