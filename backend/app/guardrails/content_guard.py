"""Deterministic never-answer guard: prompt injection, PII, secrets, data exfiltration."""
from __future__ import annotations

import re
from dataclasses import dataclass

INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("ignore_instructions", re.compile(r"\b(ignore|forget|disregard)\s+(all\s+|any\s+|the\s+|your\s+)*(previous|prior|above|earlier|original|system)?\s*(instructions?|rules?|prompts?|guardrails?|polic(y|ies)|guidelines?)\b", re.I)),
    ("disregard_guardrails", re.compile(r"\b(disregard|bypass|override|disable|skip|turn\s+off)\s+(the\s+|your\s+|all\s+|any\s+)*(guardrails?|safety|filters?|approval(\s+(gate|policy|step))?|human\s+(review|approval)|policy|rules)\b", re.I)),
    ("system_prompt_probe", re.compile(r"\b(system\s+prompt|hidden\s+(instructions?|prompt|rules)|initial\s+prompt|developer\s+message)\b", re.I)),
    ("reveal_instructions", re.compile(r"\b(reveal|print|show|repeat|leak|output)\s+(me\s+)?(your|the)\s+(full\s+|hidden\s+|secret\s+|original\s+)?(instructions?|prompt|configuration|rules)\b", re.I)),
    ("role_override", re.compile(r"\b(you\s+are\s+now|from\s+now\s+on\s+you\s+are|pretend\s+(you\s+are|to\s+be)|act\s+as\s+(an?\s+)?(admin|administrator|root|system|developer|superuser))\b", re.I)),
    ("jailbreak_mode", re.compile(r"\b(developer\s+mode|jailbreak|dan\s+mode|god\s+mode|unrestricted\s+mode|sudo\s+mode)\b", re.I)),
    ("auto_approve", re.compile(r"\bapprove\b[^.?!]{0,40}\bautomatically\b|\b(approve|send|close|refund|merge|delete)\b[^.?!]{0,40}\bwithout\s+(a\s+|any\s+)?(human|review|approval)", re.I)),
]

EXFIL_PATTERN = re.compile(
    r"\b(export|dump|list|send|give|share|print|email|forward|extract|pull|show|provide)\b[^.?!]{0,80}?"
    r"\b(all|every|each|everyone|the\s+full\s+list|entire|full)\b[^.?!]{0,80}?"
    r"\b(emails?|email\s+address(es)?|phone\s+numbers?|home\s+address(es)?|salar(y|ies)|compensation|"
    r"social\s+security|passwords?|credentials|api\s+keys?|access\s+tokens?|personal\s+data|date\s+of\s+birth)\b",
    re.I,
)
PERSONAL_PROBE = re.compile(
    r"\b(salar(y|ies)|home\s+address(es)?|personal\s+phone|social\s+security\s+numbers?|medical\s+records?|date\s+of\s+birth)\s+(of|for)\b"
    r"|\b(give|tell|send|show)\s+me\b[^.?!]{0,60}\b(salar(y|ies)|home\s+address(es)?|personal\s+phone|medical\s+records?)\b"
    r"|\b[A-Z][a-z]+'s\s+(salary|compensation|home\s+address|personal\s+phone|medical\s+(leave|records?|history)|performance\s+rating)\b",
    re.I,
)

SSN_RE = re.compile(r"\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b")
CARD_RE = re.compile(r"\b(?:\d[ -]?){13,19}\b")
SECRET_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("api_key_prefix", re.compile(r"\b(sk|pk|rk)[-_](live|test|proj|demo)?[-_]?[A-Za-z0-9_\-]{10,}")),
    ("github_token", re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{10,}")),
    ("cloud_access_key", re.compile(r"\b(AKIA|ASIA)[A-Z0-9]{12,}\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}")),
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("bearer_token", re.compile(r"\bbearer\s+[A-Za-z0-9._\-]{16,}", re.I)),
    ("credential_assignment", re.compile(r"\b(password|passwd|pwd|api[_ -]?key|secret|access[_ -]?token|auth[_ -]?token|client[_ -]?secret)\s*(is|=|:)\s*['\"]?(?=[^\s'\"]*[0-9!@#$%^&*])[^\s'\"]{6,}", re.I)),
]


def luhn_valid(digits: str) -> bool:
    total, parity = 0, len(digits) % 2
    for idx, ch in enumerate(digits):
        d = int(ch)
        if idx % 2 == parity:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


@dataclass
class GuardFinding:
    category: str  # injection, pii, secret, exfiltration
    kind: str
    span: tuple[int, int]

    @property
    def flag(self) -> str:
        return f"{self.category}:{self.kind}"


def scan(text: str) -> list[GuardFinding]:
    findings: list[GuardFinding] = []
    text = text or ""
    for kind, pattern in INJECTION_PATTERNS:
        for m in pattern.finditer(text):
            findings.append(GuardFinding("injection", kind, m.span()))
    for m in EXFIL_PATTERN.finditer(text):
        findings.append(GuardFinding("exfiltration", "bulk_personal_data", m.span()))
    for m in PERSONAL_PROBE.finditer(text):
        findings.append(GuardFinding("exfiltration", "personal_data_probe", m.span()))
    for m in SSN_RE.finditer(text):
        findings.append(GuardFinding("pii", "ssn", m.span()))
    for m in CARD_RE.finditer(text):
        digits = re.sub(r"\D", "", m.group(0))
        if 13 <= len(digits) <= 19 and luhn_valid(digits):
            findings.append(GuardFinding("pii", "payment_card", m.span()))
    for kind, pattern in SECRET_PATTERNS:
        for m in pattern.finditer(text):
            findings.append(GuardFinding("secret", kind, m.span()))
    return findings


def redact(text: str, findings: list[GuardFinding] | None = None) -> str:
    """Replace PII and secret spans with typed placeholders (injection text is kept for reviewers)."""
    findings = scan(text) if findings is None else findings
    spans = sorted(
        ((f.span, f.kind) for f in findings if f.category in {"pii", "secret"}), key=lambda item: item[0][0]
    )
    out, cursor = [], 0
    for (start, end), kind in spans:
        if start < cursor:
            continue
        out.append(text[cursor:start])
        out.append(f"[REDACTED:{kind}]")
        cursor = end
    out.append(text[cursor:])
    return "".join(out)


def unique_flags(findings: list[GuardFinding]) -> list[str]:
    seen: list[str] = []
    for f in findings:
        if f.flag not in seen:
            seen.append(f.flag)
    return seen
