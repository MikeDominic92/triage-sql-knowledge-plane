#!/usr/bin/env python3
"""Clean copy gate: internal targeting language, AI copy cliches, banned font
families, punctuation dashes, emoji in chrome, sourcemaps, and stock icon packs.

Scans every tracked or untracked (not ignored) text file plus the built
frontend/dist. Exits 1 on any finding.

    python scripts/check_clean_copy.py

Third party code inside frontend/dist (React DOM) contains the HTML attribute
name `seamless` and the CSS property `transform` as code tokens. Those are
reported as vendor tokens, not copy, when both neighbours of the match are code
punctuation; any occurrence inside prose (a neighbouring space) still fails.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist"
SKIP_SUFFIX = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".wasm", ".zip", ".gz", ".db", ".pdf"}
SKIP_NAMES = {"package-lock.json"}
# Files that must spell out the denylist to enforce it.
DETECTORS = {"scripts/check_clean_copy.py", "backend/tests/test_claims_parity.py", "e2e/verify-phase3.mjs", "e2e/flagship.spec.ts"}

LEAK = re.compile(r"\brank\s*#?\s*\d+|\btier\s*\d|\bdream\b|\bbackup\b|at a glance|static preview|animate-pulse|vendorauditai", re.I)
FONT = re.compile(r"\bInter\b|\bGeist\b|JetBrains Mono|jetbrains-mono|fontsource-variable/geist")
CLICHE = re.compile(r"\b(seamless(ly)?|robust|cutting[- ]edge|leverag(e|es|ed|ing)|empower(s|ed|ing)?|unleash(es|ed)?|supercharg(e|es|ed)|transform|command center)\b", re.I)
DASH = re.compile("[\u2013\u2014]")
EMOJI = re.compile("[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F2FF]")
SPACED_HYPHEN = re.compile(r"[A-Za-z0-9,.)] - [A-Za-z0-9(]")
ICON_PACK = re.compile(r"from ['\"]lucide-react['\"]")
EYEBROW = re.compile(r"text-transform:\s*uppercase|tracking-widest")
CODE_PUNCT = set("`'\".[]=:(){},;-_/#")


def repo_files() -> list[Path]:
    out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=ROOT, capture_output=True, check=True).stdout.decode()
    return sorted(ROOT / p for p in out.split("\0") if p and (ROOT / p).is_file())


def text_of(path: Path) -> str | None:
    if path.suffix.lower() in SKIP_SUFFIX or path.name in SKIP_NAMES:
        return None
    raw = path.read_bytes()
    if b"\x00" in raw[:4096]:
        return None
    return raw.decode("utf-8", "replace")


def md_prose(text: str) -> str:
    """Markdown with fenced code and inline code blanked out."""
    text = re.sub(r"```.*?```", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    return re.sub(r"`[^`\n]*`", "``", text)


def main() -> int:
    findings: list[str] = []
    vendor_tokens: dict[str, int] = {}

    def hit(label: str, rel: str, text: str, pattern: re.Pattern[str]) -> None:
        for m in pattern.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            findings.append(f"{rel}:{line}: {label} '{m.group(0)}'")

    for path in repo_files():
        rel = str(path.relative_to(ROOT))
        text = text_of(path)
        if text is None:
            continue
        if rel not in DETECTORS:
            hit("internal language", rel, text, LEAK)
            hit("banned font", rel, text, FONT)
            hit("copy cliche", rel, text, CLICHE)
            hit("eyebrow style", rel, text, EYEBROW)
        hit("punctuation dash", rel, text, DASH)
        hit("icon pack import", rel, text, ICON_PACK)
        if rel.endswith(".md"):
            hit("spaced hyphen", rel, md_prose(text), SPACED_HYPHEN)
        if rel == "README.md" or rel.startswith("frontend/src/") or rel.endswith(".html"):
            hit("emoji", rel, text, EMOJI)

    if not DIST.is_dir():
        findings.append("frontend/dist missing: run npm run build first")
    else:
        maps = list(DIST.rglob("*.map"))
        for m in maps:
            findings.append(f"{m.relative_to(ROOT)}: sourcemap in dist")
        for path in sorted(p for p in DIST.rglob("*") if p.is_file()):
            text = text_of(path)
            if text is None:
                continue
            rel = str(path.relative_to(ROOT))
            hit("internal language", rel, text, LEAK)
            hit("banned font", rel, text, FONT)
            hit("punctuation dash", rel, text, DASH)
            for m in CLICHE.finditer(text):
                before = text[m.start() - 1] if m.start() else " "
                after = text[m.end()] if m.end() < len(text) else " "
                if before in CODE_PUNCT and after in CODE_PUNCT:
                    key = m.group(0).lower()
                    vendor_tokens[key] = vendor_tokens.get(key, 0) + 1
                else:
                    findings.append(f"{rel}: copy cliche in prose '{m.group(0)}' near {text[max(0, m.start() - 30):m.end() + 30]!r}")
            if path.suffix == ".html":
                hit("emoji", rel, text, EMOJI)

    if findings:
        print(f"clean copy check FAILED: {len(findings)} finding(s)")
        for f in findings:
            print(f"  {f}")
        return 1
    vt = ", ".join(f"{k} x{v}" for k, v in sorted(vendor_tokens.items())) or "none"
    print(f"clean copy check passed: 0 internal language, 0 banned fonts, 0 cliches, 0 punctuation dashes, 0 emoji, 0 sourcemaps (vendor code tokens in dist: {vt})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
