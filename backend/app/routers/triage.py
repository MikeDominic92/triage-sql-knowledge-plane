from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query

from ..config import Settings
from ..db import Database
from ..guardrails import content_guard
from ..receipts import append_receipt, sha256
from ..schemas import TriageDecideRequest, TriageRunRequest
from ..services import triage_pipeline
from .deps import get_db, get_settings, profile_or_404

router = APIRouter(prefix="/api", tags=["triage"])


@router.get("/tickets")
def tickets(
    profile: str | None = Query(default=None),
    db: Database = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    pid = profile_or_404(profile, settings)
    rows = db.query(
        "SELECT id, profile_id, external_key, channel, requester_name, requester_email, subject, body, priority, status,"
        " week_index, reopened, zero_edit, csat_score, created_at FROM tickets WHERE profile_id = ? ORDER BY created_at, id",
        (pid,),
    )
    runs = db.query(
        "SELECT id, ticket_id, route_decision, human_decision, coverage_score, sql_layer_verdict, created_at"
        " FROM triage_runs WHERE profile_id = ? AND ticket_id IS NOT NULL ORDER BY created_at, id",
        (pid,),
    )
    latest: dict[int, dict] = {}
    for run in runs:
        latest[int(run["ticket_id"])] = run
    out = []
    for row in rows:
        run = latest.get(int(row["id"]))
        row["reopened"] = bool(row["reopened"])
        row["zero_edit"] = bool(row["zero_edit"])
        row["latest_triage"] = (
            {
                "triage_run_id": run["id"],
                "route_decision": run["route_decision"],
                "human_decision": run["human_decision"],
                "coverage_score": run["coverage_score"],
                "sql_layer_verdict": run["sql_layer_verdict"],
                "created_at": run["created_at"],
            }
            if run
            else None
        )
        out.append(row)
    return {"profile_id": pid, "tickets": out}


@router.post("/triage/run")
def triage_run(req: TriageRunRequest, db: Database = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict:
    if req.ticket_id is not None:
        ticket = db.query_one("SELECT * FROM tickets WHERE id = ?", (req.ticket_id,))
        if ticket is None:
            raise HTTPException(status_code=404, detail=f"Ticket {req.ticket_id} not found")
        if req.profile_id:
            pid = profile_or_404(req.profile_id, settings)
            if pid != ticket["profile_id"]:
                raise HTTPException(status_code=400, detail="ticket_id belongs to a different profile")
        return triage_pipeline.run_triage(
            db, settings, profile_id=ticket["profile_id"], subject=ticket["subject"], body=ticket["body"],
            ticket_id=int(ticket["id"]), requester_name=ticket["requester_name"],
        )
    if not (req.subject or "").strip() and not (req.body or "").strip():
        raise HTTPException(status_code=422, detail="Provide ticket_id, or profile_id with subject and body")
    pid = profile_or_404(req.profile_id, settings)
    return triage_pipeline.run_triage(
        db, settings, profile_id=pid, subject=req.subject or "", body=req.body or "", requester_name=req.requester_name
    )


@router.post("/triage/decide")
def triage_decide(req: TriageDecideRequest, db: Database = Depends(get_db)) -> dict:
    run = db.query_one("SELECT * FROM triage_runs WHERE id = ?", (req.triage_run_id,))
    if run is None:
        raise HTTPException(status_code=404, detail=f"Triage run {req.triage_run_id} not found")
    if run["human_decision"]:
        raise HTTPException(status_code=409, detail=f"Triage run already decided: {run['human_decision']}")
    edited = (req.edited_reply or "").strip()
    if edited:
        findings = [f for f in content_guard.scan(edited) if f.category in {"pii", "secret", "injection"}]
        if findings:
            raise HTTPException(
                status_code=422,
                detail=f"Edited reply blocked by the never-answer guard ({', '.join(content_guard.unique_flags(findings))}). Remove sensitive content.",
            )
    final_reply = edited or run["draft_reply"]
    was_edited = bool(edited) and edited != (run["draft_reply"] or "").strip()
    reviewer = (req.reviewer or "").strip() or "support-reviewer"
    citations = json.loads(run["citations_json"] or "[]")
    trace = json.loads(run["trace_json"] or "{}")
    with db.transaction() as tx:
        updated = tx.execute(
            "UPDATE triage_runs SET human_decision = ?, reviewer_role = ?, final_reply = ? WHERE id = ? AND human_decision IS NULL",
            (req.decision, reviewer, final_reply, run["id"]),
        )
        if updated != 1:
            raise HTTPException(status_code=409, detail="Triage run already decided")
        if run["ticket_id"] is not None:
            status = {"approve": "resolved", "reject": "pending", "escalate": "escalated"}[req.decision]
            if req.decision == "approve":
                tx.execute("UPDATE tickets SET status = ?, zero_edit = ? WHERE id = ?", (status, 0 if was_edited else 1, run["ticket_id"]))
            else:
                tx.execute("UPDATE tickets SET status = ? WHERE id = ?", (status, run["ticket_id"]))
        receipt = append_receipt(
            tx,
            profile_id=run["profile_id"],
            actor=reviewer,
            action_type="triage_decision",
            target_id=run["id"],
            details={
                "decision": req.decision,
                "route_decision": run["route_decision"],
                "ticket_id": run["ticket_id"],
                "citations": [c.get("citation_key") for c in citations],
                "sql_layer_verdict": run["sql_layer_verdict"],
                "sql_proof_hash": trace.get("sql_proof_hash"),
                "reply_sha256": sha256(final_reply),
                "edited": was_edited,
                "outbound_sent": False,
            },
        )
    return {
        "decision": req.decision,
        "triage_run_id": run["id"],
        "edited": was_edited,
        "outbound_sent": False,
        "delivery": "held_for_manual_send",
        "receipt": {
            "seq_num": receipt["seq_num"],
            "receipt_hash": receipt["receipt_hash"],
            "prev_hash": receipt["prev_hash"],
            "payload_hash": receipt["payload_hash"],
            "created_at": receipt["created_at"],
        },
    }
