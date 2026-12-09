#!/usr/bin/env python3
"""Generate docs/architecture.svg offline (no CDN fonts, no scripts, inline styles).

Colors are derived from the light theme in tokens.json (OKLCH converted to
sRGB hex) so the diagram matches the product UI. Output is deterministic.

    python scripts/generate_svg_diagram.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "architecture.svg"
W, H = 1280, 620
SANS = "'Geist Variable', Geist, system-ui, -apple-system, Helvetica, Arial, sans-serif"
MONO = "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, monospace"


def oklch_to_hex(l: float, c: float, h: float) -> str:
    a = c * math.cos(math.radians(h))
    b = c * math.sin(math.radians(h))
    l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = (
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
    )

    def gamma(x: float) -> int:
        x = min(1.0, max(0.0, x))
        v = 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055
        return round(v * 255)

    return "#" + "".join(f"{gamma(v):02x}" for v in rgb)


def load_palette() -> dict[str, str]:
    tokens = json.loads((ROOT / "tokens.json").read_text(encoding="utf-8"))
    light = tokens["color"]["light"]
    pal: dict[str, str] = {}

    def walk(node: dict, prefix: str) -> None:
        for key, val in node.items():
            if isinstance(val, dict) and "$value" in val:
                if not isinstance(val["$value"], dict):
                    continue  # alias such as {color.light.surface.canvas}
                comp = val["$value"].get("components")
                if comp and val["$value"].get("colorSpace") == "oklch":
                    pal[f"{prefix}{key}"] = oklch_to_hex(*comp)
            elif isinstance(val, dict):
                walk(val, f"{prefix}{key}.")

    walk(light, "")
    return pal


P = load_palette()


def c(name: str, fallback: str) -> str:
    return P.get(name, fallback)


CANVAS = c("surface.canvas", "#f9fafb")
CARD = c("surface.pane", "#ffffff")
INSET = c("surface.inset", "#eef1f5")
INK = c("ink.primary", "#151a22")
INK2 = c("ink.secondary", "#47505c")
MUTED = c("ink.muted", "#5a626d")
BORDER = c("border.subtle", "#d3d7de")
STRONG = c("border.strong", "#a9b0bb")
ACCENT = c("accent.primary", "#2a5ca8")
ACCENT_SOFT = c("accent.primarySoft", "#e3ecf8")
PASS_FG, PASS_BG = c("status.passFg", "#1f6b3a"), c("status.passBg", "#e3f4e8")
WARN_FG, WARN_BG = c("status.warnFg", "#7a5410"), c("status.warnBg", "#fbefd5")
BLOCK_FG, BLOCK_BG = c("status.blockFg", "#a3312a"), c("status.blockBg", "#fbe7e4")

parts: list[str] = []


def text(x: float, y: float, s: str, size: int = 13, weight: int = 400, fill: str = INK, family: str = SANS, anchor: str = "start") -> None:
    parts.append(
        f'<text x="{x}" y="{y}" font-family="{escape(family)}" font-size="{size}" font-weight="{weight}" '
        f'fill="{fill}" text-anchor="{anchor}">{escape(s)}</text>'
    )


def rect(x: float, y: float, w: float, h: float, fill: str = CARD, stroke: str = BORDER, rx: int = 6, dash: str | None = None, sw: float = 1) -> None:
    d = f' stroke-dasharray="{dash}"' if dash else ""
    parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')


def box(x: float, y: float, w: float, h: float, title: str, lines: list[str], num: str | None = None, fill: str = CARD, stroke: str = BORDER, title_fill: str = INK, mono_title: bool = False) -> None:
    rect(x, y, w, h, fill=fill, stroke=stroke)
    tx = x + 14
    if num:
        parts.append(f'<circle cx="{x + 24}" cy="{y + 24}" r="11" fill="{ACCENT}"/>')
        text(x + 24, y + 28.5, num, size=12, weight=700, fill="#ffffff", anchor="middle")
        tx = x + 42
    if mono_title:
        text(tx, y + 29, title, size=12.5, weight=700, fill=title_fill, family=MONO)
    else:
        text(tx, y + 29, title, size=14, weight=650, fill=title_fill)
    for i, line in enumerate(lines):
        text(x + 14, y + 52 + i * 18, line, size=11.5, fill=INK2)


def chip(x: float, y: float, w: float, label: str, fg: str, bg: str) -> None:
    rect(x, y, w, 22, fill=bg, stroke=bg, rx=4)
    text(x + w / 2, y + 15.5, label, size=11.5, weight=600, fill=fg, family=MONO, anchor="middle")


def arrow(points: list[tuple[float, float]], color: str = STRONG, dash: str | None = None) -> None:
    d = " ".join(("M" if i == 0 else "L") + f"{x},{y}" for i, (x, y) in enumerate(points))
    da = f' stroke-dasharray="{dash}"' if dash else ""
    parts.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.6"{da} marker-end="url(#arrow)"/>')


def line(points: list[tuple[float, float]], color: str = STRONG) -> None:
    d = " ".join(("M" if i == 0 else "L") + f"{x},{y}" for i, (x, y) in enumerate(points))
    parts.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.6"/>')


def section(x: float, y: float, label: str) -> None:
    text(x, y, label.upper(), size=11, weight=700, fill=MUTED)


def build() -> str:
    parts.clear()
    parts.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="{CANVAS}"/>')
    text(32, 42, "ResolveGraph control plane", size=22, weight=700)
    text(32, 66, "Deterministic 5-step triage, read-only SQL lineage, human approval gate, SHA-256 receipts, 56-case eval loop", size=13, fill=INK2)
    chip(1000, 30, 120, "APP_LLM_MODE=mock", ACCENT, ACCENT_SOFT)
    chip(1128, 30, 120, "seed 20261207", ACCENT, ACCENT_SOFT)

    # Row A: triage pipeline
    section(32, 104, "Triage pipeline")
    box(32, 116, 140, 92, "Ticket intake", ["4 profiles", "60 tickets"])
    steps = [
        ("1", "Never-answer", ["PII and secrets", "prompt injection"], "never_answer", BLOCK_FG, BLOCK_BG),
        ("2", "Escalation", ["billing, security", "legal, outages"], "escalate", WARN_FG, WARN_BG),
        ("3", "Clarifier", ["no identifiers", "too few specifics"], "clarify", WARN_FG, WARN_BG),
        ("4", "Retrieval", ["BM25 + pgvector", "coverage >= 0.60"], "escalate: KB gap", WARN_FG, WARN_BG),
        ("5", "Citations", ["KB or SQL proof", "on every line"], "grounded_answer", PASS_FG, PASS_BG),
    ]
    xs = [190 + i * 176 for i in range(5)]
    arrow([(172, 162), (188, 162)])
    for i, (num, title, lines_, route, fg, bg) in enumerate(steps):
        x = xs[i]
        box(x, 116, 164, 92, title, lines_, num=num)
        chip(x + 12, 220, 140, route, fg, bg)
        line([(x + 82, 242), (x + 82, 258)])
        if i < 4:
            arrow([(x + 164, 162), (x + 174, 162)])
    line([(xs[0] + 82, 258), (1120, 258)])
    arrow([(1120, 258), (1120, 210)], color=ACCENT)
    text(xs[0] + 92, 276, "Every route waits for a human decision. Nothing is sent autonomously.", size=11.5, fill=MUTED)
    box(1074, 116, 174, 92, "Approval gate", ["human approve, reject,", "or escalate; 0 sends"], fill=ACCENT_SOFT, stroke=ACCENT)

    # Row B: SQL lineage inside sandbox
    section(32, 304, "Read-only SQL lineage lab")
    rect(32, 314, 640, 150, fill=INSET, stroke=STRONG, dash="5 4")
    text(48, 336, "Sandbox: single SELECT/WITH, write denylist, 500 rows, 2000 ms, read-only connection", size=11.5, fill=INK2)
    lineage = [
        ("upstream_raw_events", ["500 source rows", "24 quarantined upstream"]),
        ("etl_transformed_rows", ["485 ETL rows", "15 planted ETL defects"]),
        ("dashboard_metrics", ["128 weekly tiles", "8 stale UI weeks"]),
    ]
    for i, (title, lines_) in enumerate(lineage):
        x = 48 + i * 208
        box(x, 352, 192, 96, title, lines_, mono_title=True)
        if i < 2:
            arrow([(x + 192, 400), (x + 206, 400)])
    arrow([(672, 400), (694, 400)])
    box(696, 352, 200, 96, "3-layer verdict", ["upstream, ETL, or UI", "first failing layer wins"], fill=ACCENT_SOFT, stroke=ACCENT)
    arrow([(896, 400), (918, 400)])

    # Receipt chain
    rect(920, 314, 328, 150, fill=CARD, stroke=BORDER)
    text(934, 342, "SHA-256 receipt chain", size=14, weight=650)
    for i in range(3):
        bx = 934 + i * 104
        rect(bx, 356, 92, 46, fill=INSET, stroke=STRONG, rx=6)
        text(bx + 46, 375, f"seq {12 + i}", size=11, weight=600, fill=INK, family=MONO, anchor="middle")
        text(bx + 46, 392, ["a41f..9c", "7d02..e1", "c3b8..54"][i], size=10.5, fill=INK2, family=MONO, anchor="middle")
        if i < 2:
            arrow([(bx + 92, 379), (bx + 102, 379)], color=ACCENT)
    text(934, 424, "receipt = sha256(prev | payload | created_at)", size=11, fill=INK2, family=MONO)
    text(934, 444, "GET /api/receipts/verify recomputes the chain", size=11.5, fill=MUTED)
    arrow([(1200, 208), (1200, 312)], color=ACCENT)

    # Row C: Knowledge Factory loop (flows right to left)
    section(32, 488, "Weekly knowledge factory loop")
    box(960, 498, 288, 96, "Weekly Knowledge Factory", ["zero-edit rate, reopens, coverage", "promote defect to KB rule + eval"])
    box(656, 498, 284, 96, "SKILL.md linter", ["named owner, semver, verified", "within 90 days, 0 injection, 0 secrets"])
    box(344, 498, 292, 96, "56-case golden eval gate", ["route and SQL layer >= 0.95, leak 0.00", "Brier Skill Score, Wilson 95% CI"])
    box(32, 498, 292, 96, "KB articles + token vectors", ["28 articles, 64 dim pgvector", "read by step 4 retrieval"], fill=ACCENT_SOFT, stroke=ACCENT)
    arrow([(1104, 464), (1104, 496)], color=ACCENT)
    arrow([(960, 546), (942, 546)])
    arrow([(656, 546), (638, 546)])
    arrow([(344, 546), (326, 546)])
    text(W - 32, 612, "Generated offline by scripts/generate_svg_diagram.py from tokens.json. No external fonts or scripts.", size=10.5, fill=MUTED, anchor="end")

    defs = (
        '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
        f'<path d="M0,0 L10,5 L0,10 z" fill="{STRONG}"/></marker></defs>'
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
        'aria-labelledby="rg-title rg-desc">\n'
        '<title id="rg-title">ResolveGraph architecture</title>\n'
        '<desc id="rg-desc">Five step deterministic triage pipeline feeding a human approval gate, a read-only SQL lineage lab '
        'with 3-layer fault attribution, a SHA-256 hash chained receipt ledger, and the weekly knowledge factory and '
        '56-case evaluation loop.</desc>\n'
        f"{defs}\n" + "\n".join(parts) + "\n</svg>\n"
    )


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    svg = build()
    OUT.write_text(svg, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({len(svg)} bytes, viewBox 0 0 {W} {H})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
