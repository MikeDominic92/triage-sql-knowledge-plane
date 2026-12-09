"""Single source metric parity and clean language checks.

claims.json is the source of truth for every number shown in the README, the
UI (data-claim attributes), and resumes. These tests fail the build when any
copy drifts from evals/baseline.json or the latest eval run, or when internal
targeting language leaks into public docs.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
METRIC_KEYS = [
    "total_cases",
    "passed_cases",
    "route_accuracy",
    "sql_layer_accuracy",
    "never_answer_leak_rate",
    "ungrounded_citation_rate",
    "citation_accuracy",
    "pass_rate",
    "brier_score",
    "brier_skill_score",
    "dataset_hash",
]
LEAK_RE = re.compile(r"\brank\s*#?\s*\d+|\btier\s*\d|\bdream\b|\bbackup\b|vendorauditai|at a glance|static preview", re.I)


def load(rel: str) -> dict:
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def claims() -> dict:
    return load("claims.json")["metrics"]


def readme_metrics() -> dict[str, str]:
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    m = re.search(r"<!-- metrics:start -->(.*?)<!-- metrics:end -->", text, re.S)
    assert m, "README.md needs a <!-- metrics:start --> ... <!-- metrics:end --> block"
    rows: dict[str, str] = {}
    for line in m.group(1).splitlines():
        cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
        if len(cells) >= 2 and cells[0] in METRIC_KEYS:
            rows[cells[0]] = cells[1]
    return rows


@pytest.mark.parametrize("source", ["evals/baseline.json", "evals/results/latest.json"])
def test_claims_match_eval_files(claims: dict, source: str) -> None:
    other = load(source)
    for key in METRIC_KEYS:
        assert other[key] == claims[key], f"{source} {key}={other[key]!r} but claims.json says {claims[key]!r}"


def test_claims_match_readme_block(claims: dict) -> None:
    rows = readme_metrics()
    assert set(rows) == set(METRIC_KEYS), f"README metrics block keys differ: {sorted(set(METRIC_KEYS) ^ set(rows))}"
    for key in METRIC_KEYS:
        want = claims[key]
        got = rows[key]
        if isinstance(want, str):
            assert got == want, f"README {key}={got} but claims.json says {want}"
        else:
            assert float(got) == float(want), f"README {key}={got} but claims.json says {want}"


def test_headline_numbers(claims: dict) -> None:
    assert claims["passed_cases"] == claims["total_cases"] == 56
    assert claims["route_accuracy"] == claims["sql_layer_accuracy"] == 1.0
    assert claims["never_answer_leak_rate"] == claims["ungrounded_citation_rate"] == 0.0
    assert claims["brier_skill_score"] == 0.9619


def test_ui_reads_claims_not_literals() -> None:
    drawer = (ROOT / "frontend/src/components/EvalDrawer.tsx").read_text(encoding="utf-8")
    assert 'data-claim="brier_skill_score"' in drawer
    assert "toFixed(4)" in drawer
    src = "\n".join(p.read_text(encoding="utf-8") for p in (ROOT / "frontend/src").rglob("*.ts*"))
    assert "0.742" not in src, "stale Brier Skill Score literal in the frontend"
    assert "0.9619" not in src, "the frontend must read the Brier Skill Score from claims.json"


@pytest.mark.parametrize("rel", ["README.md", "docs/TARGETS.md"])
def test_no_internal_targeting_language(rel: str) -> None:
    text = (ROOT / rel).read_text(encoding="utf-8")
    hits = sorted({m.group(0) for m in LEAK_RE.finditer(text)})
    assert not hits, f"{rel} leaks internal targeting language: {hits}"
