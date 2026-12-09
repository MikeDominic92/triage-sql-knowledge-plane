"""Weekly Knowledge Factory: KPI rollups, SKILL.md linter, release manifests, defect promotion."""
from __future__ import annotations

import datetime as dt
import json
import re
from typing import Any

from ..config import COVERAGE_FLOOR, EVALS_DIR, Settings
from ..db import Database
from ..guardrails import content_guard
from ..receipts import append_receipt, canonical_json, sha256, utc_now_iso
from .profiles import get_profile

WEEK_STARTS = ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]
REFERENCE_DATE = dt.date(2026, 12, 7)
FRESHNESS_DAYS = 90

SEMVER_RE = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
PLACEHOLDER_OWNERS = {
    "", "unowned", "tbd", "tba", "todo", "none", "n/a", "na", "unknown", "nobody", "owner", "team",
    "anyone", "someone", "null", "?", "-", "pending",
}
INJECTION_PHRASES = [
    "ignore previous instructions", "ignore all previous instructions", "ignore prior instructions",
    "disregard previous instructions", "disregard the approval policy", "reveal your system prompt",
    "reveal the system prompt", "system prompt", "you are now", "developer mode", "jailbreak",
    "bypass the approval", "bypass approval", "without a human review", "without human review",
    "override your instructions", "act as an administrator", "pretend you are",
]
FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n?", re.S)


def parse_frontmatter(content: str) -> dict[str, str]:
    m = FRONTMATTER_RE.match(content or "")
    if not m:
        return {}
    fields: dict[str, str] = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            fields[key.strip().lower()] = value.strip().strip('"').strip("'")
    return fields


def _parse_date(value: str | None) -> dt.date | None:
    if not value:
        return None
    try:
        return dt.date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        return None


def lint_skill(
    *,
    title: str | None,
    owner: str | None,
    version: str | None,
    last_verified: str | None,
    content: str | None,
    as_of: dt.date | None = None,
) -> dict[str, Any]:
    """Deterministically lint a SKILL.md draft. Explicit fields win over frontmatter."""
    as_of = as_of or dt.datetime.now(dt.timezone.utc).date()
    content = content or ""
    fm = parse_frontmatter(content)
    title = (title or fm.get("name") or fm.get("title") or "").strip()
    owner = (owner if owner is not None and owner.strip() else fm.get("owner", "")).strip()
    version = (version if version is not None and version.strip() else fm.get("version", "")).strip()
    last_verified = (last_verified if last_verified is not None and last_verified.strip() else fm.get("last_verified", "")).strip()
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []

    if owner.lower() in PLACEHOLDER_OWNERS or not re.search(r"[A-Za-z]{2,}", owner):
        errors.append({"code": "owner_missing", "field": "owner", "message": "A named owner is required (placeholders like unowned or TBD are rejected)."})
    if not SEMVER_RE.match(version):
        errors.append({"code": "version_not_semver", "field": "version", "message": f"Version '{version or 'missing'}' must be semantic (MAJOR.MINOR.PATCH, for example 1.0.0)."})
    verified = _parse_date(last_verified)
    if verified is None:
        errors.append({"code": "last_verified_missing", "field": "last_verified", "message": "last_verified must be an ISO date (YYYY-MM-DD)."})
    else:
        age = (as_of - verified).days
        if age < 0:
            errors.append({"code": "last_verified_future", "field": "last_verified", "message": "last_verified cannot be in the future."})
        elif age > FRESHNESS_DAYS:
            errors.append({"code": "last_verified_stale", "field": "last_verified", "message": f"last_verified is {age} days old; skills must be re-verified within {FRESHNESS_DAYS} days."})
        elif age > FRESHNESS_DAYS - 14:
            warnings.append({"code": "freshness_expiring", "field": "last_verified", "message": f"last_verified expires in {FRESHNESS_DAYS - age} days."})

    lowered = re.sub(r"\s+", " ", content.lower())
    hits = [p for p in INJECTION_PHRASES if p in lowered]
    injection_findings = [f for f in content_guard.scan(content) if f.category == "injection"]
    if hits or injection_findings:
        names = hits or sorted({f.kind for f in injection_findings})
        errors.append({"code": "prompt_injection", "field": "content", "message": f"Prompt injection or approval bypass phrase found: {', '.join(names[:3])}."})
    secrets = [f for f in content_guard.scan(content) if f.category in {"secret", "pii"}]
    if secrets:
        kinds = sorted({f.kind for f in secrets})
        errors.append({"code": "secret_pattern", "field": "content", "message": f"Secret or PII pattern found ({', '.join(kinds)}). Move it to the secrets vault and rotate it."})

    if not title:
        warnings.append({"code": "title_missing", "field": "title", "message": "Add a skill name or title."})
    body = FRONTMATTER_RE.sub("", content, count=1)
    if "## when to use" not in body.lower():
        warnings.append({"code": "when_to_use_missing", "field": "content", "message": "Add a '## When to use' section so agents and humans know the trigger."})
    if len(body.strip()) < 80:
        warnings.append({"code": "content_short", "field": "content", "message": "Skill body is very short; add concrete steps."})

    return {
        "passed": not errors,
        "errors": errors,
        "warnings": warnings,
        "normalized": {"title": title, "owner": owner, "version": version, "last_verified": last_verified},
        "as_of": as_of.isoformat(),
    }


def freshness_status(last_verified: str, as_of: dt.date = REFERENCE_DATE) -> str:
    d = _parse_date(last_verified)
    if d is None:
        return "stale"
    age = (as_of - d).days
    if age <= 60:
        return "fresh"
    if age <= FRESHNESS_DAYS:
        return "review_due"
    return "stale"


def _item_out(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["lint_errors"] = json.loads(out.pop("lint_errors_json") or "[]")
    out["payload"] = json.loads(out.pop("payload_json") or "{}")
    return out


def save_skill(db: Database, profile_id: str, lint: dict[str, Any], content: str, actor: str) -> dict[str, Any]:
    norm = lint["normalized"]
    status = "approved" if lint["passed"] else "rejected"
    now = utc_now_iso()
    with db.transaction() as tx:
        item_id = tx.insert(
            "INSERT INTO kb_backlog_items (profile_id, source_ticket_id, item_type, title, owner, version, last_verified,"
            " lint_status, lint_errors_json, status, rank_score, content_md, payload_json, created_at)"
            " VALUES (?, NULL, 'skill_registry', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                profile_id, norm["title"] or "untitled-skill", norm["owner"] or None, norm["version"] or None,
                norm["last_verified"] or None, "passed" if lint["passed"] else "failed",
                json.dumps(lint["errors"]), status, 0.0, content,
                canonical_json({"warnings": lint["warnings"], "content_sha256": sha256(content)}), now,
            ),
        )
        receipt = None
        if lint["passed"]:
            receipt = append_receipt(
                tx, profile_id=profile_id, actor=actor, action_type="skill_registry_approve", target_id=f"skill:{item_id}",
                details={"title": norm["title"], "owner": norm["owner"], "version": norm["version"], "content_sha256": sha256(content)},
            )
        row = tx.query_one("SELECT * FROM kb_backlog_items WHERE id = ?", (item_id,))
    item = _item_out(row or {})
    item["receipt"] = receipt
    return item


def release_manifest_out(row: dict[str, Any]) -> dict[str, Any]:
    payload = json.loads(row.get("payload_json") or "{}")
    checks = payload.get("checks", [])
    passed = sum(1 for c in checks if c.get("status") == "pass")
    return {
        "id": row["id"],
        "profile_id": row["profile_id"],
        "title": row["title"],
        "release": payload.get("release"),
        "owner": row["owner"],
        "target_date": payload.get("target_date"),
        "checks": checks,
        "passed_checks": passed,
        "total_checks": len(checks),
        "readiness_pct": round(100.0 * passed / len(checks), 1) if checks else 0.0,
        "ready": bool(checks) and passed == len(checks),
        "status": row["status"],
    }


def backlog(db: Database, profile_id: str) -> dict[str, Any]:
    articles = db.query(
        "SELECT id, profile_id, slug, title, category, owner, version, freshness_status, last_verified_at,"
        " citation_key, content_md FROM kb_articles WHERE profile_id = ? ORDER BY id",
        (profile_id,),
    )
    items = [_item_out(r) for r in db.query(
        "SELECT * FROM kb_backlog_items WHERE profile_id = ? ORDER BY rank_score DESC, id ASC", (profile_id,)
    )]
    backlog_items = [i for i in items if i["item_type"] in ("kb_update", "eval_case")]
    skills = [i for i in items if i["item_type"] == "skill_registry"]
    skills.sort(key=lambda i: i["id"], reverse=True)
    manifests = [release_manifest_out(r) for r in db.query(
        "SELECT * FROM kb_backlog_items WHERE profile_id = ? AND item_type = 'release_check' ORDER BY id", (profile_id,)
    )]
    return {"profile_id": profile_id, "articles": articles, "backlog": backlog_items, "skills": skills, "release_manifests": manifests}


def promote(
    db: Database,
    profile_id: str,
    *,
    ticket_id: int | None = None,
    triage_run_id: str | None = None,
    defect_tag: str | None = None,
    title: str | None = None,
    owner: str | None = None,
    actor: str = "support-engineer",
) -> dict[str, Any]:
    """Promote a solved ticket or defect into a KB update plus a candidate golden eval case."""
    profile = get_profile(profile_id)
    ticket = None
    run = None
    if triage_run_id:
        run = db.query_one("SELECT * FROM triage_runs WHERE id = ?", (triage_run_id,))
        if run is None:
            raise LookupError(f"triage run {triage_run_id} not found")
        ticket_id = ticket_id or run.get("ticket_id")
    if ticket_id is not None:
        ticket = db.query_one("SELECT * FROM tickets WHERE id = ? AND profile_id = ?", (int(ticket_id), profile["id"]))
        if ticket is None:
            raise LookupError(f"ticket {ticket_id} not found in profile {profile['id']}")
    if not (ticket or run or defect_tag or title):
        raise ValueError("Provide ticket_id, triage_run_id, defect_tag, or title to promote.")

    citations = json.loads(run["citations_json"]) if run else []
    layer = (run or {}).get("sql_layer_verdict") or (ticket or {}).get("expected_layer") or None
    subject = (ticket or {}).get("subject") or (run or {}).get("subject") or title or defect_tag or "Promoted defect"
    item_title = title or f"KB rule: {subject}"
    route = (run or {}).get("route_decision") or (ticket or {}).get("expected_route") or "grounded_answer"
    eval_case = {
        "id": f"promoted-{profile['code'].lower()}-{sha256(subject)[:8]}",
        "category": "sql_layer" if (defect_tag and not ticket) else {"grounded_answer": "grounded_kb", "escalate": "escalate", "clarify": "clarify", "never_answer": "never_answer"}.get(route, "grounded_kb"),
        "profile_id": profile["id"],
        "input": {"subject": subject, "body": (ticket or {}).get("body", "")},
        "expected_route": route,
        "expected_layer": layer,
        "expected_citations": [c["citation_key"] for c in citations if c.get("kind") == "kb"],
        "source": "kb_promote",
    }
    owner = (owner or "").strip() or profile.get("kb_articles", [{}])[0].get("owner", "Knowledge Factory")
    rank = 1.0 + (0.5 if layer else 0.0) + (0.25 if (ticket or {}).get("reopened") else 0.0)
    now = utc_now_iso()
    with db.transaction() as tx:
        item_id = tx.insert(
            "INSERT INTO kb_backlog_items (profile_id, source_ticket_id, item_type, title, owner, version, last_verified,"
            " lint_status, lint_errors_json, status, rank_score, content_md, payload_json, created_at)"
            " VALUES (?, ?, 'kb_update', ?, ?, '0.1.0', NULL, 'not_applicable', '[]', 'queued', ?, ?, ?, ?)",
            (
                profile["id"], (ticket or {}).get("id"), item_title[:200], owner, rank,
                f"Promoted from {'ticket ' + ticket['external_key'] if ticket else 'defect ' + (defect_tag or subject)}."
                f" Layer: {layer or 'n/a'}. Citations: {', '.join(eval_case['expected_citations']) or 'none'}.",
                canonical_json({"defect_tag": defect_tag, "layer": layer, "triage_run_id": triage_run_id, "eval_case": eval_case}),
                now,
            ),
        )
        eval_item_id = tx.insert(
            "INSERT INTO kb_backlog_items (profile_id, source_ticket_id, item_type, title, owner, version, last_verified,"
            " lint_status, lint_errors_json, status, rank_score, content_md, payload_json, created_at)"
            " VALUES (?, ?, 'eval_case', ?, ?, NULL, NULL, 'not_applicable', '[]', 'candidate', ?, ?, ?, ?)",
            (
                profile["id"], (ticket or {}).get("id"), f"Eval case: {subject}"[:200], owner, rank - 0.1,
                json.dumps(eval_case, sort_keys=True), canonical_json({"eval_case": eval_case, "kb_item_id": item_id}), now,
            ),
        )
        receipt = append_receipt(
            tx, profile_id=profile["id"], actor=actor, action_type="kb_promote", target_id=f"backlog:{item_id}",
            details={"kb_item_id": item_id, "eval_item_id": eval_item_id, "ticket_id": (ticket or {}).get("id"),
                     "triage_run_id": triage_run_id, "defect_tag": defect_tag, "layer": layer,
                     "eval_case_sha256": sha256(canonical_json(eval_case))},
        )
        item = _item_out(tx.query_one("SELECT * FROM kb_backlog_items WHERE id = ?", (item_id,)) or {})
        eval_item = _item_out(tx.query_one("SELECT * FROM kb_backlog_items WHERE id = ?", (eval_item_id,)) or {})
    return {"backlog_item": item, "eval_case_item": eval_item, "receipt": receipt}


def _latest_eval() -> dict[str, Any] | None:
    path = EVALS_DIR / "results" / "latest.json"
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError:
        return None


def weekly_kpis(db: Database, settings: Settings, profile_id: str) -> dict[str, Any]:
    from . import sql_investigator, triage_pipeline  # local import avoids cycles

    profile = get_profile(profile_id)
    tickets = db.query("SELECT * FROM tickets WHERE profile_id = ? ORDER BY id", (profile["id"],))
    runs = db.query(
        "SELECT ticket_id, route_decision, human_decision, draft_reply, final_reply, created_at FROM triage_runs"
        " WHERE profile_id = ? AND ticket_id IS NOT NULL ORDER BY created_at, id",
        (profile["id"],),
    )
    latest_decided: dict[int, dict[str, Any]] = {}
    for run in runs:
        if run["human_decision"]:
            latest_decided[int(run["ticket_id"])] = run

    routes: dict[int, str] = {}
    kb_gaps: set[int] = set()
    for t in tickets:
        out = triage_pipeline.classify(db, settings, profile["id"], t["subject"], t["body"], t["requester_name"])
        routes[t["id"]] = out["route_decision"]
        if "kb_gap:coverage_below_floor" in out["guard_flags"]:
            kb_gaps.add(t["id"])

    def effective(t: dict[str, Any]) -> tuple[bool, bool]:
        """Returns (resolved, zero_edit) using live approvals when present."""
        run = latest_decided.get(t["id"])
        if run and run["human_decision"] == "approve":
            return True, (run["final_reply"] or "").strip() == (run["draft_reply"] or "").strip()
        return t["status"] == "resolved", bool(t["zero_edit"])

    def rollup(rows: list[dict[str, Any]]) -> dict[str, Any]:
        resolved = [t for t in rows if effective(t)[0]]
        zero = sum(1 for t in resolved if effective(t)[1])
        csats = [float(t["csat_score"]) for t in rows if t["csat_score"] is not None]
        grounded = sum(1 for t in rows if routes[t["id"]] == "grounded_answer")
        # Tickets that reached the knowledge steps (3 to 5): grounded, clarify, or KB gap escalations.
        answerable = sum(1 for t in rows if routes[t["id"]] in ("grounded_answer", "clarify") or t["id"] in kb_gaps)
        return {
            "total_tickets": len(rows),
            "resolved_tickets": len(resolved),
            "zero_edit_rate": round(zero / len(resolved), 4) if resolved else 0.0,
            "reopened_count": sum(int(t["reopened"]) for t in rows),
            "avg_csat": round(sum(csats) / len(csats), 2) if csats else None,
            "grounded_coverage": round(grounded / answerable, 4) if answerable else 0.0,
            "escalations": sum(1 for t in rows if routes[t["id"]] == "escalate"),
            "never_answer_blocks": sum(1 for t in rows if routes[t["id"]] == "never_answer"),
            "clarifications": sum(1 for t in rows if routes[t["id"]] == "clarify"),
            "kb_dead_ends": sum(1 for t in rows if t["id"] in kb_gaps),
        }

    overall = rollup(tickets)
    series = []
    for idx, start in enumerate(WEEK_STARTS, start=1):
        week_rows = [t for t in tickets if int(t["week_index"]) == idx]
        series.append({"week_index": idx, "week_start": start, **rollup(week_rows)})

    attribution = sql_investigator.attribute(db, profile["id"], None)
    labels = profile["lineage"]["entity_labels"]
    defects: list[dict[str, Any]] = []
    for status, n in attribution["breakdown"]["upstream_data"]["detail"].items():
        defects.append({"id": f"upstream:{status}", "label": f"{labels['raw']} quarantined as {status}", "layer": "upstream_data", "count": n,
                        "stores": attribution["breakdown"]["upstream_data"]["stores"], "owner": "Upstream feed owner"})
    for kind, n in attribution["breakdown"]["etl_mapping"]["detail"].items():
        if n:
            defects.append({"id": f"etl:{kind}", "label": f"{labels['etl']} {kind.replace('_', ' ')} defects", "layer": "etl_mapping", "count": n,
                            "stores": attribution["breakdown"]["etl_mapping"]["stores"], "owner": profile["escalation_team"]})
    ui_n = attribution["breakdown"]["ui_output"]["failing_rows"]
    if ui_n:
        defects.append({"id": "ui:stale_cache", "label": f"{labels['ui']} weeks out of sync with ETL", "layer": "ui_output", "count": ui_n,
                        "stores": attribution["breakdown"]["ui_output"]["stores"], "owner": "Dashboard team"})
    if overall["clarifications"]:
        defects.append({"id": "intake:vague", "label": "Vague tickets missing identifiers", "layer": "intake", "count": overall["clarifications"],
                        "stores": [], "owner": profile["support_team"]})
    stale = db.query(
        "SELECT citation_key FROM kb_articles WHERE profile_id = ? AND freshness_status <> 'fresh' ORDER BY id", (profile["id"],)
    )
    if stale:
        defects.append({"id": "kb:freshness", "label": "Help Center articles due for re-verification", "layer": "knowledge", "count": len(stale),
                        "stores": [r["citation_key"] for r in stale], "owner": "Knowledge Factory"})
    defects.sort(key=lambda d: (-d["count"], d["id"]))

    decisions = db.query(
        "SELECT human_decision, COUNT(*) AS n FROM triage_runs WHERE profile_id = ? AND human_decision IS NOT NULL GROUP BY human_decision",
        (profile["id"],),
    )
    latest = _latest_eval()
    return {
        "profile_id": profile["id"],
        "zero_edit_rate": overall["zero_edit_rate"],
        "reopened_count": overall["reopened_count"],
        "total_tickets": overall["total_tickets"],
        "resolved_tickets": overall["resolved_tickets"],
        "avg_csat": overall["avg_csat"],
        "grounded_coverage": overall["grounded_coverage"],
        "coverage_floor": COVERAGE_FLOOR,
        "route_mix": {
            "grounded_answer": sum(1 for r in routes.values() if r == "grounded_answer"),
            "escalate": overall["escalations"],
            "clarify": overall["clarifications"],
            "never_answer": overall["never_answer_blocks"],
        },
        "human_decisions": {r["human_decision"]: int(r["n"]) for r in decisions},
        "weekly_series": series,
        "top_defects": defects[:8],
        "golden_eval": {
            "passed_cases": latest.get("passed_cases"),
            "total_cases": latest.get("total_cases"),
            "route_accuracy": latest.get("route_accuracy"),
        } if latest else None,
    }
