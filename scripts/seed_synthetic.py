#!/usr/bin/env python3
"""Deterministic synthetic seed for ResolveGraph (seed=20261207).

    python scripts/seed_synthetic.py                       # seed DATABASE_URL (default SQLite demo DB)
    python scripts/seed_synthetic.py --verify-determinism  # two fresh seeds must hash identically
    python scripts/seed_synthetic.py --database-url postgresql://user:pass@localhost:5432/resolvegraph

The generator lives in backend/app/seeding.py so the API reset endpoint and
this CLI share one code path.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import SEED, load_dotenv  # noqa: E402
from app.db import Database  # noqa: E402
from app.seeding import seed_database  # noqa: E402

EXPECTED_COUNTS = {
    "tickets": 60,
    "kb_articles": 28,
    "kb_embeddings": 28,
    "upstream_raw_events": 500,
    "etl_transformed_rows": 485,
    "dashboard_metrics": 128,
}
SAFE_EMAIL = re.compile(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.(invalid|example)$")


def validate(db: Database, summary: dict) -> list[str]:
    problems = []
    for table, expected in EXPECTED_COUNTS.items():
        got = summary["counts"].get(table)
        if got != expected:
            problems.append(f"{table}: expected {expected} rows, got {got}")
    defects = int(db.scalar("SELECT COUNT(*) AS n FROM etl_transformed_rows WHERE defect_tag IS NOT NULL") or 0)
    if defects != 15:
        problems.append(f"etl defects: expected 15, got {defects}")
    per_profile = db.query("SELECT profile_id, COUNT(*) AS n FROM tickets GROUP BY profile_id")
    if len(per_profile) != 4 or any(int(r["n"]) != 15 for r in per_profile):
        problems.append(f"tickets per profile must be 15 across 4 profiles: {per_profile}")
    weeks = db.query("SELECT DISTINCT week_index FROM tickets ORDER BY week_index")
    if [int(w["week_index"]) for w in weeks] != [1, 2, 3, 4]:
        problems.append("tickets must span 4 weeks")
    manifests = int(db.scalar("SELECT COUNT(*) AS n FROM kb_backlog_items WHERE item_type = 'release_check'") or 0)
    skills = db.query("SELECT lint_status, COUNT(*) AS n FROM kb_backlog_items WHERE item_type = 'skill_registry' GROUP BY lint_status")
    if manifests != 4:
        problems.append(f"release manifests: expected 4, got {manifests}")
    skill_counts = {r["lint_status"]: int(r["n"]) for r in skills}
    if sum(skill_counts.values()) != 8 or not skill_counts.get("failed"):
        problems.append(f"skills: expected 8 including failing examples, got {skill_counts}")
    for row in db.query("SELECT requester_email FROM tickets"):
        if not SAFE_EMAIL.match(row["requester_email"]):
            problems.append(f"unsafe email {row['requester_email']}")
    return problems


def fresh_hash() -> tuple[str, dict]:
    with tempfile.TemporaryDirectory(prefix="resolvegraph-seed-") as tmp:
        db = Database(f"sqlite:///{Path(tmp) / 'seed.db'}")
        summary = seed_database(db)
        problems = validate(db, summary)
        if problems:
            raise SystemExit("seed validation failed:\n  " + "\n  ".join(problems))
        return summary["dataset_hash"], summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--database-url", default=None, help="target DB (default: DATABASE_URL or sqlite:///./resolvegraph_demo.db)")
    parser.add_argument("--verify-determinism", action="store_true", help="seed two fresh databases and compare hashes")
    parser.add_argument("--emit-hash", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()

    if args.emit_hash:
        print(fresh_hash()[0])
        return 0

    if args.verify_determinism:
        # Run each seed in its own interpreter with a different hash seed so set or
        # dict ordering differences between processes would surface as a mismatch.
        def subprocess_hash(hash_seed: str) -> str:
            env = {**os.environ, "PYTHONHASHSEED": hash_seed}
            out = subprocess.run(
                [sys.executable, str(Path(__file__).resolve()), "--emit-hash"],
                env=env, capture_output=True, text=True, check=False,
            )
            if out.returncode != 0:
                raise SystemExit(out.stderr or out.stdout)
            return out.stdout.strip().splitlines()[-1]

        _, summary = fresh_hash()
        first = subprocess_hash("1")
        second = subprocess_hash("2026")
        print(f"seed={SEED}")
        for table, n in summary["counts"].items():
            print(f"  {table:<22} {n}")
        print(f"run 1 dataset_hash={first}")
        print(f"run 2 dataset_hash={second}")
        if first != second:
            print("DETERMINISM CHECK FAILED: hashes differ", file=sys.stderr)
            return 1
        print("determinism verified: identical hashes across two fresh seeds")
        return 0

    load_dotenv(ROOT / ".env")
    url = args.database_url or os.environ.get("DATABASE_URL", "sqlite:///./resolvegraph_demo.db")
    db = Database(url)
    summary = seed_database(db)
    problems = validate(db, summary)
    print(f"seeded {db.engine} database (seed={SEED}) dataset_hash={summary['dataset_hash']}")
    for table, n in summary["counts"].items():
        print(f"  {table:<22} {n}")
    if problems:
        print("validation problems:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
