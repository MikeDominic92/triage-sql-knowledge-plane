"""Request models for the REST contract (responses are plain dicts documented in README)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class TriageRunRequest(BaseModel):
    ticket_id: int | None = None
    profile_id: str | None = None
    subject: str | None = Field(default=None, max_length=500)
    body: str | None = Field(default=None, max_length=8000)
    requester_name: str | None = Field(default=None, max_length=120)


class TriageDecideRequest(BaseModel):
    triage_run_id: str = Field(min_length=3, max_length=64)
    decision: Literal["approve", "reject", "escalate"]
    edited_reply: str | None = Field(default=None, max_length=8000)
    reviewer: str | None = Field(default=None, max_length=120)


class SqlQueryRequest(BaseModel):
    profile_id: str | None = None
    sql: str = Field(max_length=20000)
    preset_id: str | None = Field(default=None, max_length=80)


class SkillLintRequest(BaseModel):
    profile_id: str | None = None
    title: str | None = Field(default=None, max_length=200)
    owner: str | None = Field(default=None, max_length=120)
    version: str | None = Field(default=None, max_length=40)
    last_verified: str | None = Field(default=None, max_length=40)
    content: str = Field(default="", max_length=20000)
    save: bool = True
    reviewer: str | None = Field(default=None, max_length=120)


class KbPromoteRequest(BaseModel):
    profile_id: str | None = None
    ticket_id: int | None = None
    triage_run_id: str | None = Field(default=None, max_length=64)
    defect_tag: str | None = Field(default=None, max_length=120)
    title: str | None = Field(default=None, max_length=200)
    owner: str | None = Field(default=None, max_length=120)
    actor: str | None = Field(default=None, max_length=120)
