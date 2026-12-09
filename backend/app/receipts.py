"""SHA-256 hash-chained audit receipts.

payload_hash = sha256(canonical_json({seq_num, profile_id, actor, action_type, target_id, details}))
receipt_hash = sha256(prev_hash + "|" + payload_hash + "|" + created_at)

Every column that matters is folded into the payload, so editing any stored
row (actor, target, details, timestamps, hashes) breaks verification.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
from typing import Any

from .db import Database, Tx

GENESIS_HASH = "0" * 64


def canonical_json(data: Any) -> str:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def payload_hash_for(seq_num: int, profile_id: str, actor: str, action_type: str, target_id: str, details: dict) -> str:
    return sha256(
        canonical_json(
            {
                "seq_num": seq_num,
                "profile_id": profile_id,
                "actor": actor,
                "action_type": action_type,
                "target_id": target_id,
                "details": details,
            }
        )
    )


def receipt_hash_for(prev_hash: str, payload_hash: str, created_at: str) -> str:
    return sha256(f"{prev_hash}|{payload_hash}|{created_at}")


def append_receipt(
    tx: Tx,
    *,
    profile_id: str,
    actor: str,
    action_type: str,
    target_id: str,
    details: dict[str, Any],
    created_at: str | None = None,
) -> dict[str, Any]:
    """Append one receipt inside an open write transaction (caller holds the write lock)."""
    last = tx.query_one("SELECT seq_num, receipt_hash FROM audit_receipts ORDER BY seq_num DESC LIMIT 1")
    seq_num = int(last["seq_num"]) + 1 if last else 1
    prev_hash = last["receipt_hash"] if last else GENESIS_HASH
    created_at = created_at or utc_now_iso()
    details = json.loads(canonical_json(details))
    p_hash = payload_hash_for(seq_num, profile_id, actor, action_type, str(target_id), details)
    r_hash = receipt_hash_for(prev_hash, p_hash, created_at)
    tx.execute(
        "INSERT INTO audit_receipts (seq_num, profile_id, actor, action_type, target_id, details_json,"
        " payload_hash, prev_hash, receipt_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (seq_num, profile_id, actor, action_type, str(target_id), canonical_json(details), p_hash, prev_hash, r_hash, created_at),
    )
    return {
        "seq_num": seq_num,
        "profile_id": profile_id,
        "actor": actor,
        "action_type": action_type,
        "target_id": str(target_id),
        "payload_hash": p_hash,
        "receipt_hash": r_hash,
        "prev_hash": prev_hash,
        "created_at": created_at,
    }


def _row_to_receipt(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["details"] = json.loads(out.pop("details_json") or "{}")
    return out


def list_receipts(db: Database, profile_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    if profile_id:
        rows = db.query(
            "SELECT * FROM audit_receipts WHERE profile_id = ? ORDER BY seq_num DESC LIMIT ?", (profile_id, int(limit))
        )
    else:
        rows = db.query("SELECT * FROM audit_receipts ORDER BY seq_num DESC LIMIT ?", (int(limit),))
    return [_row_to_receipt(r) for r in rows]


def verify_chain(db: Database) -> dict[str, Any]:
    rows = db.query("SELECT * FROM audit_receipts ORDER BY seq_num ASC")
    prev = GENESIS_HASH
    for idx, row in enumerate(rows, start=1):
        try:
            details = json.loads(row["details_json"])
        except (TypeError, ValueError):
            return {"valid": False, "count": len(rows), "broken_at_seq": row["seq_num"], "reason": "details_json is not valid JSON"}
        if int(row["seq_num"]) != idx:
            return {"valid": False, "count": len(rows), "broken_at_seq": row["seq_num"], "reason": "sequence gap or reorder"}
        if row["prev_hash"] != prev:
            return {"valid": False, "count": len(rows), "broken_at_seq": row["seq_num"], "reason": "prev_hash does not link to previous receipt"}
        p_hash = payload_hash_for(
            int(row["seq_num"]), row["profile_id"], row["actor"], row["action_type"], row["target_id"], details
        )
        if p_hash != row["payload_hash"]:
            return {"valid": False, "count": len(rows), "broken_at_seq": row["seq_num"], "reason": "payload_hash mismatch (row content altered)"}
        r_hash = receipt_hash_for(row["prev_hash"], p_hash, row["created_at"])
        if r_hash != row["receipt_hash"]:
            return {"valid": False, "count": len(rows), "broken_at_seq": row["seq_num"], "reason": "receipt_hash mismatch"}
        prev = row["receipt_hash"]
    return {"valid": True, "count": len(rows), "head_hash": prev, "broken_at_seq": None, "reason": None}
