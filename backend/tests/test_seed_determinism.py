"""Seed determinism: two fresh runs of scripts/seed_synthetic.py must agree byte for byte."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED_SCRIPT = ROOT / "scripts" / "seed_synthetic.py"

from app.db import Database  # noqa: E402
from app.seeding import seed_database  # noqa: E402


def _emit_hash(hash_seed: str) -> str:
    """Run the seed CLI in a fresh interpreter and return its dataset hash."""
    env = {**os.environ, "PYTHONHASHSEED": hash_seed}
    out = subprocess.run(
        [sys.executable, str(SEED_SCRIPT), "--emit-hash"],
        env=env, capture_output=True, text=True, check=False, cwd=ROOT,
    )
    assert out.returncode == 0, out.stderr or out.stdout
    digest = out.stdout.strip().splitlines()[-1]
    assert len(digest) == 64 and all(c in "0123456789abcdef" for c in digest), digest
    return digest


def test_two_fresh_seed_runs_hash_identically() -> None:
    first = _emit_hash("1")
    second = _emit_hash("2026")
    assert first == second


def test_verify_determinism_cli_exits_zero() -> None:
    out = subprocess.run(
        [sys.executable, str(SEED_SCRIPT), "--verify-determinism"],
        capture_output=True, text=True, check=False, cwd=ROOT,
    )
    assert out.returncode == 0, out.stderr or out.stdout
    assert "determinism verified" in out.stdout


def test_seed_row_counts_and_defects(tmp_path: Path) -> None:
    db = Database(f"sqlite:///{tmp_path / 'seed.db'}")
    summary = seed_database(db)
    counts = summary["counts"]
    assert counts["tickets"] == 60
    assert counts["kb_articles"] == 28
    assert counts["upstream_raw_events"] == 500
    assert counts["etl_transformed_rows"] == 485
    defects = db.scalar("SELECT COUNT(*) AS n FROM etl_transformed_rows WHERE defect_tag IS NOT NULL")
    assert int(defects) == 15
    # Same seed into a second fresh database reproduces the same dataset hash.
    again = seed_database(Database(f"sqlite:///{tmp_path / 'seed2.db'}"))
    assert again["dataset_hash"] == summary["dataset_hash"]
    assert again["counts"] == counts
