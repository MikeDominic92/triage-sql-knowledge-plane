#!/usr/bin/env python3
"""Clean-room confidentiality gate for ResolveGraph.

Scans every tracked (and untracked, not ignored) file plus commit messages and
exits 1 on any finding:

* email addresses outside RFC 2606 / RFC 6761 reserved domains
  (.invalid, .example, .test, .localhost, example.com/.net/.org)
* secret token shapes: sk- keys, AIza keys, ghp_ tokens, AKIA access keys,
  private key headers
* banned names (employer, employer vendor, hidden personal domains). Banned
  terms are stored only as SHA-256 hashes of lowercase 1 to 3 word n-grams,
  so this file never contains the plaintext. Extra private terms can be
  supplied in an untracked newline file via CONFIDENTIALITY_BANLIST.
* AI attribution footers in files or commit messages

Usage: python scripts/check_confidentiality.py [--no-git-log]
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_BYTES = 3_000_000
SKIP_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".pdf", ".zip", ".gz", ".db", ".sqlite", ".sqlite3"}

EMAIL_RE = re.compile(r"(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b")
SAFE_EMAIL_DOMAIN = re.compile(r"(^|\.)(example\.(com|net|org)|[a-z0-9-]+\.(invalid|example|test|localhost)|invalid|example|test|localhost)$", re.I)

SECRET_PATTERNS = {
    "openai_style_key": re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}"),
    "google_api_key": re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b"),
    "github_pat": re.compile(r"\bghp_[A-Za-z0-9]{36}\b"),
    "aws_access_key": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "private_key_block": re.compile(r"-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----"),
}
FOOTER_PATTERNS = {
    "ai_coauthor_trailer": re.compile(r"^\s*co-authored-by\s*:", re.I | re.M),
    "ai_generated_footer": re.compile(r"generated\s+with\s+\[?claude\s+code|\U0001F916\s*generated\s+with", re.I),
}
# SHA-256 of banned lowercase n-grams (employer and employer vendor names, personal slugs).
BANNED_HASHES = {
    "cbdd10d72000b3a4068a0ea6c99aec6b306c0d49beb065c105143ee2e815256f",
}
WORD_RE = re.compile(r"[a-z0-9]+(?:[.\-][a-z0-9]+)*")


def load_banned_hashes() -> set[str]:
    hashes = set(BANNED_HASHES)
    extra = os.environ.get("CONFIDENTIALITY_BANLIST")
    if extra and Path(extra).is_file():
        for line in Path(extra).read_text(encoding="utf-8").splitlines():
            term = line.strip().lower()
            if term and not term.startswith("#"):
                hashes.add(hashlib.sha256(term.encode("utf-8")).hexdigest())
    return hashes


def list_files() -> list[Path]:
    try:
        out = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout.decode("utf-8", "replace")
        files = [ROOT / p for p in out.split("\0") if p]
    except (OSError, subprocess.CalledProcessError):
        skip_dirs = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", ".pytest_cache"}
        files = [p for p in ROOT.rglob("*") if p.is_file() and not (set(p.relative_to(ROOT).parts) & skip_dirs)]
    return sorted(p for p in files if p.is_file())


def mask(text: str) -> str:
    text = text.strip()
    return text[:4] + "..." + text[-2:] if len(text) > 8 else "***"


def scan_text(label: str, text: str, banned: set[str]) -> list[str]:
    findings: list[str] = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        for m in EMAIL_RE.finditer(line):
            domain = m.group(2).lower()
            if not SAFE_EMAIL_DOMAIN.search(domain):
                findings.append(f"{label}:{lineno}: non RFC 2606 email ({mask(m.group(0))})")
        for name, pattern in SECRET_PATTERNS.items():
            for m in pattern.finditer(line):
                findings.append(f"{label}:{lineno}: secret pattern {name} ({mask(m.group(0))})")
        if banned:
            words = WORD_RE.findall(line.lower())
            for n in (1, 2, 3):
                for i in range(len(words) - n + 1):
                    gram = " ".join(words[i : i + n])
                    if hashlib.sha256(gram.encode("utf-8")).hexdigest() in banned:
                        findings.append(f"{label}:{lineno}: banned term ({mask(gram)})")
    for name, pattern in FOOTER_PATTERNS.items():
        for m in pattern.finditer(text):
            lineno = text.count("\n", 0, m.start()) + 1
            findings.append(f"{label}:{lineno}: {name}")
    return findings


def scan_commit_messages(banned: set[str]) -> list[str]:
    try:
        out = subprocess.run(
            ["git", "log", "--format=%H%x00%B%x01"], cwd=ROOT, capture_output=True, check=True
        ).stdout.decode("utf-8", "replace")
    except (OSError, subprocess.CalledProcessError):
        return []
    findings = []
    for chunk in out.split("\x01"):
        if "\x00" not in chunk:
            continue
        sha, body = chunk.strip().split("\x00", 1)
        findings.extend(scan_text(f"commit {sha[:10]}", body, banned))
    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description="ResolveGraph confidentiality gate")
    parser.add_argument("--no-git-log", action="store_true", help="skip commit message scan")
    args = parser.parse_args()

    banned = load_banned_hashes()
    findings: list[str] = []
    files = list_files()
    scanned = 0
    for path in files:
        if path.suffix.lower() in SKIP_SUFFIXES or path.stat().st_size > MAX_BYTES:
            continue
        raw = path.read_bytes()
        if b"\x00" in raw[:4096]:
            continue
        scanned += 1
        findings.extend(scan_text(str(path.relative_to(ROOT)), raw.decode("utf-8", "replace"), banned))
    if not args.no_git_log:
        findings.extend(scan_commit_messages(banned))

    if findings:
        print(f"confidentiality check FAILED: {len(findings)} finding(s) in {scanned} files")
        for f in findings:
            print(f"  {f}")
        return 1
    print(f"confidentiality check passed: {scanned} files and commit messages clean "
          f"(emails RFC 2606 only, 0 secret patterns, 0 banned terms, 0 AI footers)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
