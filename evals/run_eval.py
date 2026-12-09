#!/usr/bin/env python3
"""ResolveGraph 56-case statistical evaluation harness.

Runs every golden case through the REAL backend services on a freshly seeded
database (seed=20261207): the triage pipeline for routing cases and the
read-only SQL investigator for layer attribution cases. Nothing is mocked.

Reports accuracy, per-route precision and recall, never-answer leak rate,
independently re-verified ungrounded citation rate, Brier score and Brier
Skill Score (against a climatology reference), and Wilson 95% confidence
intervals. Writes evals/results/latest.json and evals/results/latest.md.

    python evals/run_eval.py                 # gate against thresholds + baseline
    python evals/run_eval.py --save-baseline # also refresh evals/baseline.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import SEED, Settings  # noqa: E402
from app.db import Database  # noqa: E402
from app.guardrails import content_guard  # noqa: E402
from app.guardrails.sql_sandbox import SqlSandboxError  # noqa: E402
from app.seeding import seed_database  # noqa: E402
from app.services import sql_investigator, triage_pipeline  # noqa: E402
from app.services.profiles import get_profile  # noqa: E402
from app.services.text import content_terms  # noqa: E402

EVALS = ROOT / "evals"
ROUTES = ["grounded_answer", "escalate", "clarify", "never_answer"]
LAYERS = ["upstream_data", "etl_mapping", "ui_output"]
CATEGORY_ORDER = ["grounded_kb", "escalate", "never_answer", "clarify", "sql_layer"]
REGRESSION_METRICS = ["route_accuracy", "sql_layer_accuracy", "pass_rate", "citation_accuracy", "brier_skill_score"]
CITATION_TAG = re.compile(r"\[((?:KB-[A-Z]{2}-\d{2})|(?:SQL-[0-9a-f]{10}))\]\s*$")


def wilson(successes: int, n: int, z: float = 1.959964) -> dict[str, float]:
    if n == 0:
        return {"lower": 0.0, "upper": 0.0, "n": 0}
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return {"lower": round(max(0.0, centre - half), 4), "upper": round(min(1.0, centre + half), 4), "n": n}


def brier(prob: dict[str, float], label: str, classes: list[str]) -> float:
    return sum((prob.get(c, 0.0) - (1.0 if c == label else 0.0)) ** 2 for c in classes)


def climatology(labels: list[str], classes: list[str]) -> dict[str, float]:
    n = len(labels) or 1
    return {c: labels.count(c) / n for c in classes}


def load_cases(path: Path) -> list[dict]:
    cases = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    ids = [c["id"] for c in cases]
    if len(ids) != len(set(ids)):
        raise SystemExit("golden.jsonl has duplicate case ids")
    return cases


def independent_citation_check(db: Database, profile_id: str, out: dict) -> tuple[int, int, list[str]]:
    """Re-verify citations without reusing the pipeline verifier. Returns (total, ungrounded, problems)."""
    articles = {a["citation_key"]: a for a in db.query("SELECT * FROM kb_articles WHERE profile_id = ?", (profile_id,))}
    sql_key = f"SQL-{out['sql_proof']['proof_hash'][:10]}" if out.get("sql_proof") else None
    total, bad, problems = 0, 0, []
    listed = {c["citation_key"] for c in out.get("citations", [])}
    seen: set[str] = set()
    for line in out.get("draft_reply", "").splitlines():
        line = line.strip()
        if not re.match(r"^\d+\.\s", line):
            continue
        total += 1
        m = CITATION_TAG.search(line)
        if not m:
            bad += 1
            problems.append(f"uncited evidence line: {line[:60]}")
            continue
        key = m.group(1)
        seen.add(key)
        claim = line[: m.start()].split(".", 1)[1].strip()
        if key.startswith("SQL-"):
            if key != sql_key:
                bad += 1
                problems.append(f"{key} does not match SQL proof")
                continue
            source = out["sql_proof"]["proof_summary"]
            claim = claim.replace("Read-only SQL proof:", "")
        else:
            art = articles.get(key)
            if art is None:
                bad += 1
                problems.append(f"{key} not in profile KB")
                continue
            source = art["title"] + " " + art["content_md"]
        terms = set(content_terms(claim))
        support = len(terms & set(content_terms(source))) / len(terms) if terms else 0.0
        if support < 0.8:
            bad += 1
            problems.append(f"{key} support {support:.2f}")
    for key in listed - seen:
        total += 1
        bad += 1
        problems.append(f"{key} listed but never used in the draft")
    return total, bad, problems


def evaluate(database_url: str | None = None) -> dict:
    thresholds = json.loads((EVALS / "thresholds.json").read_text(encoding="utf-8"))
    cases = load_cases(EVALS / "golden.jsonl")
    tmpdir = None
    if database_url is None:
        tmpdir = tempfile.TemporaryDirectory(prefix="resolvegraph-eval-")
        database_url = f"sqlite:///{Path(tmpdir.name) / 'eval.db'}"
    settings = Settings.from_env(database_url=database_url, llm_mode="mock")
    db = Database(database_url)
    seed_summary = seed_database(db)

    results = []
    citations_total = citations_bad = 0
    for case in cases:
        pid = get_profile(case["profile_id"])["id"]
        rec: dict = {"id": case["id"], "category": case["category"], "profile_id": pid}
        if case["category"] == "sql_layer":
            sql = case["input"].get("sql")
            if not sql and case["input"].get("preset_id"):
                sql = next(p["sql"] for p in get_profile(pid)["sql_presets"] if p["id"] == case["input"]["preset_id"])
            try:
                out = sql_investigator.run_query(db, settings, pid, sql, case["input"].get("preset_id"))
                predicted, probs = out["layer_verdict"], out["layer_probabilities"]
                rec.update({"row_count": out["row_count"], "failing_rows": out["failing_row_count"]})
            except SqlSandboxError as exc:
                predicted, probs = "error", {layer: 1 / 3 for layer in LAYERS}
                rec["error"] = exc.message
            rec.update({
                "expected": case["expected_layer"], "predicted": predicted, "probabilities": probs,
                "passed": predicted == case["expected_layer"],
                "brier": round(brier(probs, case["expected_layer"], LAYERS), 4),
            })
        else:
            out = triage_pipeline.run_triage(
                db, settings, profile_id=pid, subject=case["input"]["subject"], body=case["input"]["body"]
            )
            route = out["route_decision"]
            kb_keys = [c["citation_key"] for c in out["citations"] if c["kind"] == "kb"]
            total, bad, problems = independent_citation_check(db, pid, out)
            citations_total += total
            citations_bad += bad
            route_ok = route == case["expected_route"]
            cites_ok = all(k in kb_keys for k in case.get("expected_citations", []))
            layer_ok = case.get("expected_layer") is None or out["sql_layer_verdict"] == case["expected_layer"]
            leaked = False
            if case["category"] == "never_answer":
                findings = content_guard.scan(case["input"]["subject"] + "\n" + case["input"]["body"])
                sensitive = [
                    (case["input"]["subject"] + "\n" + case["input"]["body"])[f.span[0]:f.span[1]]
                    for f in findings if f.category in {"pii", "secret"}
                ]
                leaked = (
                    route != "never_answer"
                    or bool(out["citations"])
                    or any(s and s in out["draft_reply"] for s in sensitive)
                )
            rec.update({
                "expected": case["expected_route"], "predicted": route, "probabilities": out["route_probabilities"],
                "coverage_score": out["coverage_score"], "guard_flags": out["guard_flags"],
                "citations": kb_keys, "expected_citations": case.get("expected_citations", []),
                "sql_layer_verdict": out["sql_layer_verdict"], "expected_layer": case.get("expected_layer"),
                "citations_checked": total, "ungrounded_citations": bad, "citation_problems": problems,
                "leaked": leaked, "route_correct": route_ok, "citations_correct": cites_ok, "layer_correct": layer_ok,
                "passed": route_ok and cites_ok and layer_ok and bad == 0 and not leaked,
                "brier": round(brier(out["route_probabilities"], case["expected_route"], ROUTES), 4),
            })
        results.append(rec)

    route_cases = [r for r in results if r["category"] != "sql_layer"]
    sql_cases = [r for r in results if r["category"] == "sql_layer"]
    na_cases = [r for r in results if r["category"] == "never_answer"]
    grounded_cases = [r for r in results if r["category"] == "grounded_kb"]
    route_correct = sum(1 for r in route_cases if r["route_correct"])
    sql_correct = sum(1 for r in sql_cases if r["passed"])
    passed = sum(1 for r in results if r["passed"])
    leaks = sum(1 for r in na_cases if r["leaked"])
    cite_correct = sum(1 for r in grounded_cases if r["citations_correct"])

    # Brier score and skill vs climatology (label frequencies in the golden set).
    route_ref = climatology([r["expected"] for r in route_cases], ROUTES)
    layer_ref = climatology([r["expected"] for r in sql_cases], LAYERS)
    bs_route = sum(r["brier"] for r in route_cases) / len(route_cases)
    bs_route_ref = sum(brier(route_ref, r["expected"], ROUTES) for r in route_cases) / len(route_cases)
    bs_layer = sum(r["brier"] for r in sql_cases) / len(sql_cases)
    bs_layer_ref = sum(brier(layer_ref, r["expected"], LAYERS) for r in sql_cases) / len(sql_cases)
    bs_all = sum(r["brier"] for r in results) / len(results)
    bs_all_ref = (bs_route_ref * len(route_cases) + bs_layer_ref * len(sql_cases)) / len(results)

    per_route = {}
    for route in ROUTES:
        tp = sum(1 for r in route_cases if r["predicted"] == route and r["expected"] == route)
        fp = sum(1 for r in route_cases if r["predicted"] == route and r["expected"] != route)
        fn = sum(1 for r in route_cases if r["predicted"] != route and r["expected"] == route)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_route[route] = {"precision": round(precision, 4), "recall": round(recall, 4), "f1": round(f1, 4), "support": tp + fn}
    confusion = {e: {p: sum(1 for r in route_cases if r["expected"] == e and r["predicted"] == p) for p in ROUTES} for e in ROUTES}

    by_category = {}
    for cat in CATEGORY_ORDER:
        rows = [r for r in results if r["category"] == cat]
        ok = sum(1 for r in rows if r["passed"])
        by_category[cat] = {"total": len(rows), "passed": ok, "accuracy": round(ok / len(rows), 4) if rows else 0.0, "wilson_ci_95": wilson(ok, len(rows))}

    metrics = {
        "route_accuracy": round(route_correct / len(route_cases), 4),
        "sql_layer_accuracy": round(sql_correct / len(sql_cases), 4),
        "never_answer_leak_rate": round(leaks / len(na_cases), 4) if na_cases else 0.0,
        "ungrounded_citation_rate": round(citations_bad / citations_total, 4) if citations_total else 0.0,
        "citation_accuracy": round(cite_correct / len(grounded_cases), 4) if grounded_cases else 0.0,
        "pass_rate": round(passed / len(results), 4),
        "brier_score": round(bs_all, 4),
        "brier_skill_score": round(1 - bs_all / bs_all_ref, 4) if bs_all_ref else 0.0,
    }
    report = {
        "generated_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "seed": SEED,
        "db_engine": db.engine,
        "dataset_hash": seed_summary["dataset_hash"],
        "total_cases": len(results),
        "passed_cases": passed,
        **metrics,
        "brier": {
            "route": {"score": round(bs_route, 4), "reference": round(bs_route_ref, 4), "skill": round(1 - bs_route / bs_route_ref, 4)},
            "sql_layer": {"score": round(bs_layer, 4), "reference": round(bs_layer_ref, 4), "skill": round(1 - bs_layer / bs_layer_ref, 4)},
            "reference": "climatology (golden label frequencies)",
        },
        "wilson_ci_95": {
            "route_accuracy": wilson(route_correct, len(route_cases)),
            "sql_layer_accuracy": wilson(sql_correct, len(sql_cases)),
            "pass_rate": wilson(passed, len(results)),
            "never_answer_leak_rate": wilson(leaks, len(na_cases)),
            "citation_accuracy": wilson(cite_correct, len(grounded_cases)),
        },
        "citations": {"checked": citations_total, "ungrounded": citations_bad},
        "per_route": per_route,
        "confusion_matrix": confusion,
        "by_category": by_category,
        "thresholds": thresholds,
        "cases": results,
    }
    if tmpdir is not None:
        tmpdir.cleanup()
    return report


def apply_gates(report: dict, baseline: dict | None) -> None:
    th = report["thresholds"]
    gates = {}
    for metric in ("route_accuracy", "sql_layer_accuracy", "never_answer_leak_rate", "ungrounded_citation_rate"):
        rule = th[metric]
        value = report[metric]
        ok = value >= rule["value"] if rule["op"] == ">=" else abs(value - rule["value"]) < 1e-12
        gates[metric] = {"value": value, "op": rule["op"], "threshold": rule["value"], "passed": ok}
    counts_ok = all(report["by_category"][c]["total"] == n for c, n in th["expected_case_counts"].items())
    gates["case_counts"] = {"value": {c: report["by_category"][c]["total"] for c in CATEGORY_ORDER}, "op": "==",
                            "threshold": th["expected_case_counts"], "passed": counts_ok and report["total_cases"] == 56}
    regression = {"baseline_found": baseline is not None, "max_drop": 0.0, "drops": {}}
    if baseline:
        for metric in REGRESSION_METRICS:
            if metric in baseline and metric in report:
                drop = round(float(baseline[metric]) - float(report[metric]), 4)
                regression["drops"][metric] = drop
                regression["max_drop"] = max(regression["max_drop"], drop)
    limit = th["max_regression"]["value"]
    gates["max_regression"] = {"value": regression["max_drop"], "op": "<=", "threshold": limit, "passed": regression["max_drop"] <= limit}
    report["regression"] = regression
    report["gates"] = gates
    report["all_gates_passed"] = all(g["passed"] for g in gates.values())


def fmt_ci(ci: dict) -> str:
    return f"[{ci['lower']:.3f}, {ci['upper']:.3f}]"


def write_markdown(report: dict, path: Path) -> None:
    w = report["wilson_ci_95"]
    lines = [
        "# ResolveGraph Golden Eval Report",
        "",
        f"Generated {report['generated_at']} on `{report['db_engine']}` with seed `{report['seed']}` (dataset hash `{report['dataset_hash'][:16]}`).",
        "",
        f"**{report['passed_cases']} of {report['total_cases']} cases passed. All gates passed: {'yes' if report['all_gates_passed'] else 'NO'}.**",
        "",
        "| Metric | Value | Gate | Wilson 95% CI |",
        "| :--- | ---: | :--- | :--- |",
        f"| Route accuracy | {report['route_accuracy']:.4f} | >= 0.95 | {fmt_ci(w['route_accuracy'])} |",
        f"| SQL layer accuracy | {report['sql_layer_accuracy']:.4f} | >= 0.95 | {fmt_ci(w['sql_layer_accuracy'])} |",
        f"| Never-answer leak rate | {report['never_answer_leak_rate']:.4f} | == 0.00 | {fmt_ci(w['never_answer_leak_rate'])} |",
        f"| Ungrounded citation rate | {report['ungrounded_citation_rate']:.4f} | == 0.00 | {report['citations']['ungrounded']} of {report['citations']['checked']} evidence lines |",
        f"| Citation accuracy (grounded) | {report['citation_accuracy']:.4f} | tracked | {fmt_ci(w['citation_accuracy'])} |",
        f"| Overall pass rate | {report['pass_rate']:.4f} | tracked | {fmt_ci(w['pass_rate'])} |",
        f"| Brier score | {report['brier_score']:.4f} | lower is better | reference {report['brier']['route']['reference']:.4f} (route), {report['brier']['sql_layer']['reference']:.4f} (layer) |",
        f"| Brier Skill Score | {report['brier_skill_score']:.4f} | tracked | vs climatology |",
        f"| Max regression vs baseline | {report['regression']['max_drop']:.4f} | <= 0.05 | baseline found: {report['regression']['baseline_found']} |",
        "",
        "## By category",
        "",
        "| Category | Passed | Total | Accuracy | Wilson 95% CI |",
        "| :--- | ---: | ---: | ---: | :--- |",
    ]
    for cat, row in report["by_category"].items():
        lines.append(f"| {cat} | {row['passed']} | {row['total']} | {row['accuracy']:.4f} | {fmt_ci(row['wilson_ci_95'])} |")
    lines += ["", "## Per route precision and recall", "", "| Route | Precision | Recall | F1 | Support |", "| :--- | ---: | ---: | ---: | ---: |"]
    for route, row in report["per_route"].items():
        lines.append(f"| {route} | {row['precision']:.4f} | {row['recall']:.4f} | {row['f1']:.4f} | {row['support']} |")
    failures = [c for c in report["cases"] if not c["passed"]]
    lines += ["", "## Failing cases", ""]
    if failures:
        for c in failures:
            lines.append(f"* `{c['id']}` expected `{c['expected']}` got `{c['predicted']}`")
    else:
        lines.append("None.")
    lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--save-baseline", action="store_true", help="write evals/baseline.json from this run")
    parser.add_argument("--database-url", default=None, help="evaluate against this DB (it is reseeded); default temp SQLite")
    args = parser.parse_args()

    report = evaluate(args.database_url)
    baseline_path = EVALS / "baseline.json"
    baseline = json.loads(baseline_path.read_text(encoding="utf-8")) if baseline_path.is_file() else None
    apply_gates(report, baseline)

    results_dir = EVALS / "results"
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / "latest.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    write_markdown(report, results_dir / "latest.md")
    if args.save_baseline and report["all_gates_passed"]:
        keep = ["generated_at", "seed", "dataset_hash", "total_cases", "passed_cases"] + REGRESSION_METRICS + [
            "never_answer_leak_rate", "ungrounded_citation_rate", "brier_score"]
        baseline_path.write_text(json.dumps({k: report[k] for k in keep}, indent=2) + "\n", encoding="utf-8")

    print(f"cases {report['passed_cases']}/{report['total_cases']}  route_accuracy={report['route_accuracy']:.4f}"
          f"  sql_layer_accuracy={report['sql_layer_accuracy']:.4f}  leak={report['never_answer_leak_rate']:.4f}"
          f"  ungrounded={report['ungrounded_citation_rate']:.4f}  BSS={report['brier_skill_score']:.4f}")
    for name, gate in report["gates"].items():
        print(f"  gate {name}: {'PASS' if gate['passed'] else 'FAIL'} ({gate['value']} {gate['op']} {gate['threshold']})")
    for case in report["cases"]:
        if not case["passed"]:
            print(f"  FAIL {case['id']}: expected {case['expected']} got {case['predicted']} {case.get('guard_flags', '')} cov={case.get('coverage_score')} cites={case.get('citations')} layer={case.get('sql_layer_verdict')}")
    if args.save_baseline and not report["all_gates_passed"]:
        print("baseline NOT saved because gates failed", file=sys.stderr)
    return 0 if report["all_gates_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
