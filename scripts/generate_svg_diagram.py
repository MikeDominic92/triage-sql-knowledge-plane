#!/usr/bin/env python3
"""Generate the ResolveGraph architecture diagram offline.

Writes docs/architecture.svg (Warm Newsprint) and docs/architecture-dark.svg
(Archival Ink). No scripts, no external fonts or images; the font stacks name
the same self-hosted families the app ships and fall back to system serifs.
Output is byte for byte deterministic, so CI runs:

    python scripts/generate_svg_diagram.py
    git diff --exit-code docs/architecture.svg docs/architecture-dark.svg

PNG renders for the README live in docs/arch-light.png and docs/arch-dark.png
(scripts/render_arch_png.mjs, 1520 px wide at 2x).
"""
from __future__ import annotations

import json
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
W, H = 760, 540
M = 24
GAP = 18

DISPLAY = "'Newsreader Variable', Newsreader, Georgia, serif"
UI = "'Libre Franklin Variable', 'Libre Franklin', Arial, sans-serif"
MONO = "'IBM Plex Mono', Menlo, Consolas, monospace"


def palettes() -> dict[str, dict[str, str]]:
    tokens = json.loads((ROOT / "tokens.json").read_text(encoding="utf-8"))
    out = {}
    for mode in ("light", "dark"):
        c = tokens["color"][mode]
        out[mode] = {k: c[k]["$value"] for k in ("bg", "sheet", "ink", "muted", "rule", "rule-strong", "accent", "ok")}
    return out


def text(x: float, y: float, s: str, *, font: str, size: float, fill: str, weight: int = 400, anchor: str = "start", italic: bool = False) -> str:
    style = " font-style=\"italic\"" if italic else ""
    if font == UI:
        style += ' word-spacing="1.5"'
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="{font}" font-size="{size}" font-weight="{weight}" '
        f'fill="{fill}" text-anchor="{anchor}"{style}>{escape(s)}</text>'
    )


def band(p: dict[str, str], y: float, label: str, note: str, boxes: list[tuple[str, list[str], bool]]) -> list[str]:
    parts = [
        f'<line x1="{M}" y1="{y:.1f}" x2="{W - M}" y2="{y:.1f}" stroke="{p["ink"]}" stroke-width="1"/>',
        text(M, y + 18, label, font=DISPLAY, size=15, fill=p["ink"], weight=600),
        text(W - M, y + 18, note, font=UI, size=11, fill=p["muted"], anchor="end"),
    ]
    n = len(boxes)
    bw = (W - 2 * M - (n - 1) * GAP) / n
    bh = 74
    top = y + 32
    for i, (title, lines, gate) in enumerate(boxes):
        x = M + i * (bw + GAP)
        stroke = p["accent"] if gate else p["rule-strong"]
        parts.append(f'<rect x="{x:.1f}" y="{top:.1f}" width="{bw:.1f}" height="{bh}" fill="{p["sheet"]}" stroke="{stroke}" stroke-width="{1.5 if gate else 1}"/>')
        parts.append(text(x + 10, top + 22, title, font=DISPLAY, size=13.5, fill=p["ink"], weight=600))
        for j, line in enumerate(lines):
            font = MONO if line.startswith("`") else UI
            parts.append(text(x + 10, top + 40 + j * 14, line.strip("`"), font=font, size=10.5, fill=p["muted"]))
        if gate:
            parts.append(text(x + bw - 8, top + 22, "gate", font=UI, size=10, fill=p["accent"], weight=600, anchor="end"))
        if i < n - 1:
            ax = x + bw + 3
            ay = top + bh / 2
            parts.append(f'<path d="M{ax:.1f},{ay:.1f} h{GAP - 7:.1f}" stroke="{p["ink"]}" stroke-width="1.2" fill="none"/>')
            parts.append(f'<path d="M{ax + GAP - 10:.1f},{ay - 3.5:.1f} l4,3.5 l-4,3.5" stroke="{p["ink"]}" stroke-width="1.2" fill="none"/>')
    return parts


def render(p: dict[str, str]) -> str:
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" '
        f'aria-label="ResolveGraph data flow: triage checks, human approval with SHA-256 receipts, and read-only SQL proof in a SQLite WASM worker">',
        f'<rect width="{W}" height="{H}" fill="{p["bg"]}"/>',
        text(M, 40, "ResolveGraph", font=DISPLAY, size=26, fill=p["ink"], weight=600),
        text(M, 60, "Data flow and safety boundaries. Everything above the last rule runs in the browser tab.", font=DISPLAY, size=13.5, fill=p["muted"], italic=True),
        f'<line x1="{M}" y1="72" x2="{W - M}" y2="72" stroke="{p["ink"]}" stroke-width="1"/>',
        f'<line x1="{M}" y1="76" x2="{W - M}" y2="76" stroke="{p["ink"]}" stroke-width="2"/>',
    ]
    out += band(p, 96, "Triage", "five checks in order, a stop ends the run", [
        ("Ticket", ["subject and body", "4 edition presets"], False),
        ("Guard", ["credentials, private", "records, injection"], True),
        ("Route", ["escalate or clarify", "before any draft"], False),
        ("Retrieve", ["hybrid coverage", "floor 0.60"], False),
        ("Cite", ["every claim keyed", "ungrounded 0.00"], True),
    ])
    out += band(p, 222, "Decision", "nothing is sent without a person", [
        ("Draft reply", ["editable, cited", "Source Serif column"], False),
        ("Human approval", ["approve, reject,", "or escalate"], True),
        ("Receipt chain", ["sha256(prev | payload", "| created_at)"], False),
        ("Local state", ["IndexedDB, strict tx", "export and import JSON"], False),
    ])
    out += band(p, 348, "SQL proof", "500 row cap, 2000 ms terminate and respawn", [
        ("Notebook, Drawer", ["5 planted defects", "custom WITH queries"], False),
        ("Read-only guard", ["one SELECT or WITH", "no DDL, PRAGMA, ;"], True),
        ("SQLite WASM", ["`sql.js 1.17.0`", "`SQLite 3.54.1 worker`"], False),
        ("Seeded tables", ["10 tables", "`seed 20261207`"], False),
    ])
    y = 478
    out += [
        f'<line x1="{M}" y1="{y}" x2="{W - M}" y2="{y}" stroke="{p["ink"]}" stroke-width="1"/>',
        f'<line x1="{M}" y1="{y + 4}" x2="{W - M}" y2="{y + 4}" stroke="{p["ink"]}" stroke-width="2"/>',
        text(M, y + 26, "In the repo", font=DISPLAY, size=15, fill=p["ink"], weight=600),
        text(M + 96, y + 26, "FastAPI on SQLite or PostgreSQL 16 · same guard and pipeline rules · 56/56 golden evals · BSS 0.9619", font=UI, size=11, fill=p["muted"]),
        text(M + 96, y + 44, "claims.json keeps README, UI, and eval output in step; CI fails on any drift", font=UI, size=11, fill=p["muted"]),
    ]
    out.append("</svg>")
    return "\n".join(out) + "\n"


def main() -> int:
    pals = palettes()
    targets = {"architecture.svg": pals["light"], "architecture-dark.svg": pals["dark"]}
    for name, pal in targets.items():
        path = ROOT / "docs" / name
        path.write_text(render(pal), encoding="utf-8")
        print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
