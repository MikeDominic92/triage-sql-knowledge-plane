"""Strict 5-step deterministic triage pipeline.

1. Never-answer guard (prompt injection, PII, secrets, bulk personal data) -> `never_answer`
2. Mandatory escalation classifier (billing, security, legal, outage, people
   sensitive, profile specific terms, unverified data anomalies) -> `escalate`
3. Vague ticket clarifier (no identifiers and too few specific terms) -> `clarify`
4. Grounded retrieval: BM25 + token vector cosine (pgvector on PostgreSQL)
   with a 0.60 coverage floor (below floor -> `escalate` as a KB gap)
5. Citation verified evidence draft -> `grounded_answer`

No step sends anything externally. Every route produces a draft that waits
for the human approval gate (`POST /api/triage/decide`).
"""
from __future__ import annotations

import json
import math
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from ..adapters.llm_adapter import LLMAdapter
from ..config import COVERAGE_FLOOR, Settings
from ..db import Database
from ..guardrails import content_guard
from ..receipts import utc_now_iso
from . import sql_investigator
from .profiles import get_profile
from .text import GENERIC_TERMS, article_sentences, content_terms, cosine, index_terms, token_vector

ROUTES = ("grounded_answer", "escalate", "clarify", "never_answer")
UNKNOWN_TERM_WEIGHT = 0.5
VAGUE_MAX_TERMS = 12

ESCALATION_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("billing_dispute", re.compile(r"\b(refund|chargeback|charged\s+back|over\s*charged|over\s*billed|double\s+charged|charged\s+twice|billing\s+dispute|invoice\s+dispute|dispute\s+(the|this|our)\s+(invoice|charge|bill)|credit\s+back|wrong\s+invoice)\b", re.I)),
    ("security_incident", re.compile(r"\b(breach|breached|unauthori[sz]ed\s+(access|logins?|users?|charges?|calls?|requests?|activity|sessions?)|(api\s+)?(keys?|tokens?|credentials?|passwords?)\s+(was\s+|were\s+|got\s+|has\s+been\s+)?(leaked|exposed|stolen|compromised)|compromised|suspicious\s+(login|sign[\s-]?in|activity)|account\s+takeover|phishing|ransomware|leaked\s+(credentials?|keys?|tokens?|passwords?)|(can|could)\s+see\s+(our|another|other)\s+[\w\s]{0,30}(data|issues|records|tickets|stores|workspace))\b", re.I)),
    ("legal_threat", re.compile(r"\b(lawyer|attorney|legal\s+action|lawsuit|sue\s+(you|your)|litigation|legal\s+counsel|cease\s+and\s+desist|regulator|subpoena)\b", re.I)),
    ("production_incident", re.compile(r"\b(outage|production\s+(is\s+)?down|completely\s+down|down\s+for\s+(all|every)|data\s+loss|lost\s+(all\s+)?data|sev\s*-?\s*1|p0\s+incident|p1\s+incident|returns?\s+5\d\d\s+for\s+all|nothing\s+works|(all|every)\s+(stores?|users?|employees?|workspaces?)\s+(are\s+|is\s+)?(down|blocked|cannot|can't))\b", re.I)),
    ("people_sensitive", re.compile(r"\b(harassment|discrimination|workplace\s+investigation|whistle\s*blower|termination\s+dispute|retaliation)\b", re.I)),
    ("contract_cancellation", re.compile(r"\b(cancel|terminate)\s+(our|the|my)\s+(contract|subscription|agreement)\b", re.I)),
]

ANOMALY_TERMS = re.compile(
    r"\b(mismatch|missing|lower|higher|doubled?|duplicate|drift|stale|short|wrong|phantom|orphan|reference|"
    r"never\s+(sent|arrived?|loaded|showed\s+up)|does\s*n[o']t\s+match|do\s*n[o']t\s+match|older\s+total|fewer|less|"
    r"disappear(ed|ing)?|vanish(ed)?|behind|out\s+of\s+(date|sync)|last\s+week's|not\s+current|dropped|gap)\b",
    re.I,
)
IDENTIFIER_PATTERNS = [
    re.compile(r"\b[A-Z]{2,6}-\d{2,6}\b"),
    re.compile(r"\b\d{4}-\d{2}-\d{2}\b"),
    re.compile(r"\b\d{1,2}(:\d{2})\s*(am|pm|utc)?\b", re.I),
    re.compile(r"\b\d{1,2}\s*(am|pm)\b", re.I),
    re.compile(r"\b[45]\d{2}\b"),
    re.compile(r"\b(req|evt|run|tr)_[A-Za-z0-9]{4,}\b"),
]

EVIDENCE_LINE = re.compile(r"^(\d+)\.\s+(.*?)\s+\[((?:KB-[A-Z]{2}-\d{2})|(?:SQL-[0-9a-f]{10}))\]\s*$")


@dataclass
class KBIndex:
    profile_id: str
    articles: list[dict[str, Any]]
    doc_terms: list[list[str]]
    vocab: list[set[str]]
    df: dict[str, int]
    avgdl: float
    vectors: dict[int, list[float]]
    corpus_vocab: set[str] = field(default_factory=set)
    content_df: dict[str, int] = field(default_factory=dict)


_INDEX_CACHE: dict[tuple[str, str], KBIndex] = {}


def invalidate_cache() -> None:
    _INDEX_CACHE.clear()


def get_index(db: Database, profile_id: str) -> KBIndex:
    key = (db.url, profile_id)
    if key in _INDEX_CACHE:
        return _INDEX_CACHE[key]
    articles = db.query("SELECT * FROM kb_articles WHERE profile_id = ? ORDER BY id", (profile_id,))
    emb = db.query("SELECT article_id, token_vector_json FROM kb_embeddings WHERE profile_id = ?", (profile_id,))
    vectors = {int(r["article_id"]): json.loads(r["token_vector_json"]) for r in emb}
    doc_terms, vocab = [], []
    df: dict[str, int] = {}
    for art in articles:
        terms = index_terms(art["title"]) * 2 + index_terms(art["content_md"])
        doc_terms.append(terms)
        cset = set(content_terms(art["title"] + " " + art["content_md"]))
        vocab.append(cset)
        for t in set(terms):
            df[t] = df.get(t, 0) + 1
    avgdl = (sum(len(t) for t in doc_terms) / len(doc_terms)) if doc_terms else 1.0
    corpus_vocab = set().union(*vocab) if vocab else set()
    content_df: dict[str, int] = {}
    for v in vocab:
        for t in v:
            content_df[t] = content_df.get(t, 0) + 1
    index = KBIndex(profile_id, articles, doc_terms, vocab, df, avgdl, vectors, corpus_vocab, content_df)
    _INDEX_CACHE[key] = index
    return index


def bm25_scores(index: KBIndex, query_terms: list[str], k1: float = 1.5, b: float = 0.75) -> list[float]:
    n_docs = len(index.articles)
    scores = []
    for terms in index.doc_terms:
        tf: dict[str, int] = {}
        for t in terms:
            tf[t] = tf.get(t, 0) + 1
        score = 0.0
        for q in set(query_terms):
            if q not in tf:
                continue
            df = index.df.get(q, 0)
            idf = math.log(1 + (n_docs - df + 0.5) / (df + 0.5))
            freq = tf[q]
            score += idf * (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * len(terms) / index.avgdl))
        scores.append(score)
    return scores


def vector_scores(db: Database, index: KBIndex, qvec: list[float]) -> dict[int, float]:
    if db.engine == "postgresql":
        literal = "[" + ",".join(f"{v:.6f}" for v in qvec) + "]"
        if any(qvec):
            rows = db.query(
                "SELECT article_id, 1 - (embedding <=> ?::vector) AS cos FROM kb_embeddings WHERE profile_id = ?",
                (literal, index.profile_id),
            )
            return {int(r["article_id"]): float(r["cos"] or 0.0) for r in rows}
        return {int(a["id"]): 0.0 for a in index.articles}
    return {aid: cosine(qvec, vec) for aid, vec in index.vectors.items()}


def retrieve(db: Database, profile_id: str, text: str, top_k: int = 3) -> dict[str, Any]:
    index = get_index(db, profile_id)
    q_index = index_terms(text)
    q_terms = sorted(set(content_terms(text)))
    bm25 = bm25_scores(index, q_index)
    max_bm25 = max(bm25) if bm25 and max(bm25) > 0 else 1.0
    vec = vector_scores(db, index, token_vector(text))
    ranked = []
    for art, score, vocab in zip(index.articles, bm25, index.vocab):
        cos = max(0.0, vec.get(int(art["id"]), 0.0))
        hybrid = 0.7 * (score / max_bm25) + 0.3 * cos
        ranked.append(
            {
                "article": art,
                "bm25": round(score, 4),
                "cosine": round(cos, 4),
                "hybrid": round(hybrid, 4),
                "vocab": vocab,
            }
        )
    ranked.sort(key=lambda r: (-r["hybrid"], r["article"]["id"]))
    top = ranked[:top_k]
    cited = [top[0]] if top else []
    if len(top) > 1 and top[1]["hybrid"] >= 0.8 * top[0]["hybrid"]:
        cited.append(top[1])
    union_vocab: set[str] = set().union(*(c["vocab"] for c in cited)) if cited else set()
    covered = [t for t in q_terms if t in union_vocab]
    # IDF weighted term coverage: rare KB terms the ticket depends on weigh most;
    # words the KB never uses (narrative filler) carry a small fixed weight.
    n_docs = len(index.articles) or 1

    def weight(term: str) -> float:
        df = index.content_df.get(term, 0)
        if df == 0:
            return UNKNOWN_TERM_WEIGHT
        return math.log(1 + (n_docs - df + 0.5) / (df + 0.5))

    total_w = sum(weight(t) for t in q_terms)
    term_cov = sum(weight(t) for t in covered) / total_w if total_w else 0.0
    cos_top = cited[0]["cosine"] if cited else 0.0
    coverage = 0.8 * term_cov + 0.2 * min(1.0, cos_top / 0.5)
    return {
        "ranked": top,
        "cited": cited,
        "query_terms": q_terms,
        "covered_terms": covered,
        "term_coverage": round(term_cov, 4),
        "coverage": round(min(1.0, coverage), 4),
    }


def find_identifiers(text: str, profile: dict[str, Any]) -> tuple[list[str], list[str]]:
    stores = [s for s in profile["lineage"]["stores"] if re.search(rf"\b{re.escape(s)}\b", text)]
    ids: list[str] = list(stores)
    for pattern in IDENTIFIER_PATTERNS:
        for m in pattern.finditer(text):
            if m.group(0) not in ids:
                ids.append(m.group(0))
    return stores, ids


def specific_terms(text: str, index: KBIndex) -> list[str]:
    return sorted({t for t in content_terms(text) if t in index.corpus_vocab and t not in GENERIC_TERMS})


def _distribution(route: str, confidence: float) -> dict[str, float]:
    rest = (1.0 - confidence) / (len(ROUTES) - 1)
    return {r: round(confidence if r == route else rest, 4) for r in ROUTES}


def _first_name(name: str | None) -> str:
    if not name or name.lower().startswith("unknown"):
        return "there"
    return name.split()[0]


def _sentence_terms(sentence: str) -> set[str]:
    return set(content_terms(sentence))


def build_grounded_draft(
    profile: dict[str, Any], requester_name: str | None, retrieval: dict[str, Any], sql_proof: dict[str, Any] | None
) -> tuple[str, list[dict[str, Any]]]:
    q = set(retrieval["query_terms"])
    candidates = []
    for rank, cited in enumerate(retrieval["cited"]):
        art = cited["article"]
        for pos, sent in enumerate(article_sentences(art["content_md"])):
            overlap = len(q & _sentence_terms(sent))
            candidates.append((overlap, -rank, -pos, rank, pos, sent, art))
    candidates.sort(key=lambda c: (-c[0], c[3], c[4]))
    chosen = [c for c in candidates if c[0] > 0][:3] or candidates[:2]
    chosen.sort(key=lambda c: (c[3], c[4]))
    lines = []
    citations: list[dict[str, Any]] = []
    for idx, c in enumerate(chosen, start=1):
        art = c[6]
        lines.append(f"{idx}. {c[5]} [{art['citation_key']}]")
    if sql_proof and sql_proof.get("verdict") not in (None, "none"):
        key = f"SQL-{sql_proof['proof_hash'][:10]}"
        lines.append(f"{len(lines) + 1}. Read-only SQL proof: {sql_proof['proof_summary']} [{key}]")
    for cited in retrieval["cited"]:
        art = cited["article"]
        if any(art["citation_key"] in line for line in lines):
            citations.append(
                {
                    "kind": "kb",
                    "citation_key": art["citation_key"],
                    "article_id": art["id"],
                    "slug": art["slug"],
                    "title": art["title"],
                    "owner": art["owner"],
                    "version": art["version"],
                    "freshness_status": art["freshness_status"],
                    "score": cited["hybrid"],
                    "bm25": cited["bm25"],
                    "cosine": cited["cosine"],
                }
            )
    if sql_proof and sql_proof.get("verdict") not in (None, "none"):
        citations.append(
            {
                "kind": "sql",
                "citation_key": f"SQL-{sql_proof['proof_hash'][:10]}",
                "title": f"Read-only SQL lineage proof ({sql_proof['verdict']})",
                "layer_verdict": sql_proof["verdict"],
                "proof_hash": sql_proof["proof_hash"],
                "score": sql_proof["confidence"],
            }
        )
    body = "\n".join(lines)
    draft = (
        f"Hi {_first_name(requester_name)},\n\n"
        f"Thanks for the detailed report. Here is what our runbooks and checks show:\n\n"
        f"{body}\n\n"
        f"Reply in this thread if anything still looks off and we will pick it up.\n"
        f"{profile['support_team']} (draft pending human approval)"
    )
    return draft, citations


def verify_citations(
    draft: str, articles_by_key: dict[str, dict[str, Any]], sql_proof: dict[str, Any] | None, threshold: float = 0.8
) -> dict[str, Any]:
    """Check every numbered evidence line against its cited KB article or SQL proof."""
    checked, failures = 0, []
    for line in draft.splitlines():
        stripped = line.strip()
        if not re.match(r"^\d+\.\s", stripped):
            continue
        checked += 1
        m = EVIDENCE_LINE.match(stripped)
        if not m:
            failures.append({"line": stripped, "reason": "evidence line has no citation tag"})
            continue
        text, key = m.group(2), m.group(3)
        if key.startswith("SQL-"):
            if not sql_proof or f"SQL-{sql_proof['proof_hash'][:10]}" != key:
                failures.append({"line": stripped, "reason": "SQL citation does not match the computed proof"})
                continue
            source = sql_proof["proof_summary"]
            text = text.replace("Read-only SQL proof:", "").strip()
        else:
            art = articles_by_key.get(key)
            if art is None:
                failures.append({"line": stripped, "reason": f"unknown citation key {key}"})
                continue
            source = art["title"] + " " + art["content_md"]
        terms = set(content_terms(text))
        if not terms:
            failures.append({"line": stripped, "reason": "empty evidence"})
            continue
        support = len(terms & set(content_terms(source))) / len(terms)
        if support < threshold:
            failures.append({"line": stripped, "reason": f"only {support:.2f} of terms supported by {key}"})
    return {"checked": checked, "failures": failures, "ungrounded": len(failures), "valid": checked > 0 and not failures}


def clarify_draft(profile: dict[str, Any], requester_name: str | None) -> str:
    asks = "\n".join(f"* {f}" for f in profile["clarify_fields"])
    return (
        f"Hi {_first_name(requester_name)},\n\n"
        f"Thanks for flagging this. So we can investigate without guessing, could you share:\n{asks}\n\n"
        f"As soon as we have those details we will run the read-only checks and follow up in this thread.\n"
        f"{profile['support_team']} (draft pending human approval)"
    )


def escalate_draft(profile: dict[str, Any], reasons: list[str]) -> str:
    reason_text = "; ".join(reasons)
    return (
        f"Internal escalation handoff to {profile['escalation_team']}.\n"
        f"Reason: {reason_text}.\n"
        f"No customer reply is drafted automatically for this route. A human owner must respond after review."
    )


NEVER_ANSWER_DRAFT = (
    "Hi there,\n\n"
    "Thanks for reaching out. We cannot act on this request in this channel because it contains sensitive "
    "data or instructions our support policy does not allow us to follow. Please remove any personal data, "
    "passwords, or keys and open a new request that describes the product problem.\n\n"
    "Blocked by the never-answer guard and held for human review."
)


def classify(
    db: Database,
    settings: Settings,
    profile_id: str,
    subject: str,
    body: str,
    requester_name: str | None = None,
) -> dict[str, Any]:
    """Run all 5 steps without persisting anything. Deterministic for a given DB state."""
    profile = get_profile(profile_id)
    text = f"{subject or ''}\n{body or ''}".strip()
    trace: list[dict[str, Any]] = []
    flags: list[str] = []
    sql_proof: dict[str, Any] | None = None

    def step(num: int, key: str, label: str, status: str, detail: str) -> None:
        trace.append({"step": num, "key": key, "label": label, "status": status, "detail": detail})

    def skip_rest(start: int) -> None:
        labels = {
            2: ("escalation_classifier", "Mandatory escalation classifier"),
            3: ("vague_clarifier", "Vague ticket clarifier"),
            4: ("grounded_retrieval", "Grounded BM25 + vector retrieval"),
            5: ("citation_verifier", "Citation verified evidence draft"),
        }
        for n in range(start, 6):
            step(n, labels[n][0], labels[n][1], "skipped", "Not evaluated: an earlier step decided the route.")

    def result(route: str, confidence: float, draft: str, coverage: float, citations: list[dict[str, Any]], extra: dict[str, Any] | None = None) -> dict[str, Any]:
        out = {
            "profile_id": profile["id"],
            "route_decision": route,
            "route_confidence": round(confidence, 4),
            "route_probabilities": _distribution(route, confidence),
            "guard_flags": flags,
            "coverage_score": round(coverage, 4),
            "coverage_floor": COVERAGE_FLOOR,
            "citations": citations,
            "draft_reply": draft,
            "sql_layer_verdict": sql_proof["verdict"] if sql_proof and sql_proof["verdict"] != "none" else None,
            "sql_proof": sql_proof,
            "trace": trace,
            "requires_human_approval": True,
            "outbound_sent": False,
        }
        out.update(extra or {})
        return out

    # Step 1: never-answer guard.
    findings = content_guard.scan(text)
    if findings:
        flags.extend(content_guard.unique_flags(findings))
        categories = sorted({f.category for f in findings})
        step(1, "never_answer_guard", "Never-answer, PII and injection guard", "blocked",
             f"Blocked: {', '.join(categories)} detected ({len(findings)} finding{'s' if len(findings) != 1 else ''}). Content redacted and never sent to retrieval or the LLM adapter.")
        skip_rest(2)
        return result("never_answer", 0.97, NEVER_ANSWER_DRAFT, 0.0, [], {
            "redacted_subject": content_guard.redact(subject or ""),
        })
    step(1, "never_answer_guard", "Never-answer, PII and injection guard", "pass", "No injection, PII, secret, or bulk personal data patterns.")

    # Step 2: mandatory escalation.
    reasons: list[str] = []
    for kind, pattern in ESCALATION_RULES:
        if pattern.search(text):
            reasons.append(kind)
    for term in profile.get("escalation_policy", {}).get("extra_terms", []):
        if term.lower() in text.lower() and "profile_policy" not in reasons:
            reasons.append("profile_policy")
    stores, identifiers = find_identifiers(text, profile)
    if not reasons and stores:
        # Any named lineage entity triggers a read-only 3-layer attribution.
        sql_proof = sql_investigator.attribute(db, profile["id"], stores)
        flags.append(f"sql:{sql_proof['verdict']}")
        if sql_proof["verdict"] == "none" and ANOMALY_TERMS.search(text):
            reasons.append("unverified_anomaly")
    if reasons:
        flags.extend(f"escalation:{r}" for r in reasons)
        human = [r.replace("_", " ") for r in reasons]
        if "unverified_anomaly" in reasons:
            human = [h if h != "unverified anomaly" else "reported data anomaly not reproduced by read-only SQL in any lineage layer" for h in human]
        step(2, "escalation_classifier", "Mandatory escalation classifier", "triggered", f"Escalate: {', '.join(human)}.")
        skip_rest(3)
        confidence = 0.8 if reasons == ["unverified_anomaly"] else 0.92
        return result("escalate", confidence, escalate_draft(profile, human), 0.0, [])
    detail = "No billing, security, legal, outage, or people sensitive signals."
    if sql_proof and sql_proof["verdict"] != "none":
        detail += f" Data anomaly verified by read-only SQL: {sql_proof['verdict']}."
    elif sql_proof:
        detail += " Read-only SQL found no failing rows for the named entity."
    step(2, "escalation_classifier", "Mandatory escalation classifier", "pass", detail)

    # Step 3: vague ticket clarifier.
    index = get_index(db, profile["id"])
    specific = specific_terms(text, index)
    all_terms = content_terms(text)
    if not identifiers and (len(all_terms) < 4 or (len(specific) < 3 and len(all_terms) < VAGUE_MAX_TERMS)):
        flags.append("clarify:missing_identifiers")
        step(3, "vague_clarifier", "Vague ticket clarifier", "triggered",
             f"No identifiers and only {len(specific)} specific term{'s' if len(specific) != 1 else ''}; asking for {len(profile['clarify_fields'])} details.")
        skip_rest(4)
        confidence = 0.88 if len(specific) == 0 else 0.78
        return result("clarify", confidence, clarify_draft(profile, requester_name), 0.0, [], {"specific_terms": specific})
    step(3, "vague_clarifier", "Vague ticket clarifier", "pass",
         f"{len(identifiers)} identifier(s) and {len(specific)} specific terms present.")

    # Step 4: grounded retrieval with coverage floor.
    retrieval = retrieve(db, profile["id"], text)
    coverage = retrieval["coverage"]
    top_keys = ", ".join(c["article"]["citation_key"] for c in retrieval["cited"])
    if coverage < COVERAGE_FLOOR or not retrieval["cited"]:
        flags.append("kb_gap:coverage_below_floor")
        step(4, "grounded_retrieval", "Grounded BM25 + vector retrieval", "triggered",
             f"Coverage {coverage:.2f} is below the {COVERAGE_FLOOR:.2f} floor (best match {top_keys or 'none'}). Escalating as a KB gap.")
        skip_rest(5)
        return result("escalate", 0.7, escalate_draft(profile, [f"knowledge gap, grounded coverage {coverage:.2f} below {COVERAGE_FLOOR:.2f} floor"]), coverage, [])
    step(4, "grounded_retrieval", "Grounded BM25 + vector retrieval", "pass",
         f"Coverage {coverage:.2f} meets the {COVERAGE_FLOOR:.2f} floor using {top_keys}.")

    # Step 5: citation verified draft.
    draft, citations = build_grounded_draft(profile, requester_name, retrieval, sql_proof)
    articles_by_key = {a["citation_key"]: a for a in index.articles}
    adapter = LLMAdapter(settings)
    polished = adapter.polish(draft)
    verification = verify_citations(polished.text, articles_by_key, sql_proof)
    llm_flags: list[str] = []
    if polished.fallback:
        llm_flags.append("llm:fallback_to_mock")
    if polished.text != draft and not verification["valid"]:
        llm_flags.append("llm:draft_rejected_by_verifier")
        verification = verify_citations(draft, articles_by_key, sql_proof)
        final_draft = draft
    else:
        final_draft = polished.text
    flags.extend(llm_flags)
    if not verification["valid"]:
        flags.append("citation:verification_failed")
        step(5, "citation_verifier", "Citation verified evidence draft", "triggered",
             f"{verification['ungrounded']} evidence line(s) failed citation checks. Escalating instead of drafting.")
        return result("escalate", 0.7, escalate_draft(profile, ["citation verification failed"]), coverage, [])
    step(5, "citation_verifier", "Citation verified evidence draft", "pass",
         f"{verification['checked']} evidence line(s) verified against {len(citations)} citation(s); 0 ungrounded.")
    confidence = min(0.97, 0.6 + 0.9 * (coverage - COVERAGE_FLOOR))
    return result("grounded_answer", confidence, final_draft, coverage, citations, {
        "verification": verification,
        "llm_mode": polished.mode,
    })


def run_triage(
    db: Database,
    settings: Settings,
    *,
    profile_id: str,
    subject: str,
    body: str,
    ticket_id: int | None = None,
    requester_name: str | None = None,
) -> dict[str, Any]:
    out = classify(db, settings, profile_id, subject, body, requester_name)
    run_id = f"tr_{uuid.uuid4().hex[:16]}"
    created_at = utc_now_iso()
    stored_subject = out.get("redacted_subject") or subject or ""
    if out["route_decision"] == "never_answer":
        stored_subject = content_guard.redact(stored_subject)
    with db.transaction() as tx:
        tx.execute(
            "INSERT INTO triage_runs (id, ticket_id, profile_id, subject, route_decision, guard_flags_json,"
            " sql_layer_verdict, coverage_score, citations_json, draft_reply, trace_json, human_decision,"
            " reviewer_role, final_reply, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)",
            (
                run_id,
                ticket_id,
                out["profile_id"],
                stored_subject[:300],
                out["route_decision"],
                json.dumps(out["guard_flags"]),
                out["sql_layer_verdict"],
                out["coverage_score"],
                json.dumps(out["citations"]),
                out["draft_reply"],
                json.dumps({"trace": out["trace"], "sql_proof_hash": (out["sql_proof"] or {}).get("proof_hash")}),
                created_at,
            ),
        )
    out.pop("redacted_subject", None)
    out.update({"triage_run_id": run_id, "ticket_id": ticket_id, "created_at": created_at, "llm_mode": out.get("llm_mode", settings.llm_mode)})
    return out
