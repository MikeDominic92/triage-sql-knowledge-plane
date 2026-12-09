"""Declarative scenario profile engine: loads `profiles/<id>.json`."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from ..config import DEFAULT_PROFILE, PROFILES_DIR

PROFILE_ORDER = [
    "afresh-supply-chain-sql",
    "circana-ai-skills-desk",
    "15five-ai-support-ops",
    "linear-async-support",
]


class UnknownProfile(KeyError):
    pass


@lru_cache(maxsize=1)
def _load_all(profiles_dir: str = str(PROFILES_DIR)) -> dict[str, dict[str, Any]]:
    profiles: dict[str, dict[str, Any]] = {}
    for path in sorted(Path(profiles_dir).glob("*.json")):
        if path.stem == "default":
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        profiles[data["id"]] = data
    return {pid: profiles[pid] for pid in PROFILE_ORDER if pid in profiles} | {
        pid: p for pid, p in profiles.items() if pid not in PROFILE_ORDER
    }


def all_profiles() -> dict[str, dict[str, Any]]:
    return _load_all()


def profile_ids() -> list[str]:
    return list(_load_all().keys())


def resolve_profile_id(profile_id: str | None, default: str = DEFAULT_PROFILE) -> str:
    pid = (profile_id or "").strip() or default
    if pid == "default":
        default_path = PROFILES_DIR / "default.json"
        pid = json.loads(default_path.read_text(encoding="utf-8"))["id"] if default_path.is_file() else default
    if pid not in _load_all():
        raise UnknownProfile(pid)
    return pid


def get_profile(profile_id: str | None) -> dict[str, Any]:
    return _load_all()[resolve_profile_id(profile_id)]


def profile_summary(profile: dict[str, Any]) -> dict[str, Any]:
    lineage = profile["lineage"]
    return {
        "id": profile["id"],
        "company_archetype": profile["company_archetype"],
        "label": profile["label"],
        "tagline": profile["tagline"],
        "sample_queries": profile["sample_queries"],
        "primary_workflow": profile["primary_workflow"],
        "org_name": profile["org_name"],
        "support_team": profile["support_team"],
        "default_view": profile.get("default_view", "triage"),
        "entity_labels": lineage["entity_labels"],
        "stores": lineage["stores"],
    }
