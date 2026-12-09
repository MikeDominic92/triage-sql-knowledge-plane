# DESIGN.md: ResolveGraph Visual, Interaction, and Accessibility Contract

## 1. Design Read: Precision Split-Pane Workbench

ResolveGraph is a daily operator tool, not a landing page. The visual reference is a **Linear plus Metabase precision workbench**: a quiet left workspace rail, flat white panes divided by 1px hairlines, monospaced identifiers, and dense but legible diagnostic tables. Structure comes from hairlines and alignment, never from heavy shadows, decorative gradients, or stacked rounded boxes. Depth is optical and restrained: a crisp translucent ring with a cobalt tinted ambient shadow on panes, and frosted glass only on chrome.

**Explicit Anti-Slop Bans (`REFLEX = 0`):**
* Zero warm cream or porcelain canvases. The canvas is cool zinc in light mode and graphite in dark mode.
* Zero rounded cards nested inside rounded cards. A pane holds rows divided by hairlines, not more cards.
* Zero eyebrow text above page titles. Each view gets ONE title and at most ONE single-line subtitle.
* Zero rounded pill clouds. Filters are a concentric segmented track (`6px` outer, `2px` padding, `4px` inner pills). Badges use `4px` corners.
* Zero demo chrome in the primary layout. Tour, eval proof, reset, connection mode, and seed live inside the single `Lab & Evals` popover.
* Zero decorative glows, hero gradients, or emoji. One ambient cobalt wash at the top edge of the canvas is the only gradient on the page background.
* **Glass is chrome, reading stays matte.** `backdrop-filter` never sits behind ticket bodies, tables, SQL editors, logs, forms, or dense reading panels, and glass never stacks inside glass.
* Zero punctuation dashes (`—`, `–`, ` - `) in visible UI copy.
* Zero unmapped raw hex colors in `frontend/src/**`. Every color resolves to a token in `tokens.json` and `frontend/src/styles/tokens.css`.

## 2. Stack Lock

* **Framework:** React `19.3` + Vite `8` + TypeScript strict.
* **Styling:** Tailwind CSS `4.3` with the default palette cleared (`--color-*: initial`) and remapped onto the semantic tokens below.
* **Headless primitives (single base only):** `@base-ui/react` (`Dialog`, `Popover`, `Select`). Never mix Radix or React Aria.
* **Icons:** `lucide-react`, 16px at 1.75 stroke in controls, aligned to the text baseline.
* **Typography (self hosted, zero CDN):**
  * Sans: `@fontsource-variable/geist` → `--font-sans: "Geist Variable", "Geist", system-ui, sans-serif;`
  * Mono: `@fontsource-variable/jetbrains-mono` → `--font-mono: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace;`
  * Both are imported once in `frontend/src/main.tsx`. No Google Fonts request is ever made.
* **Typographic rules:**
  * Body text is `14px / 1.5`. Secondary metadata is `13px`. Nothing renders below `12px`.
  * Ticket keys, SQL, citation keys, owners, and SHA-256 hashes use `--font-mono` with ligatures off.
  * `font-variant-numeric: tabular-nums` on every counter, latency, row count, eval score, and hash.
  * `text-wrap: balance` on headings; `text-wrap: pretty` and `max-width: 66ch` on ticket prose and drafts.
  * `flex-shrink: 0` on status dots, icons, and badges.

## 3. Palette and Materiality

Both themes share one token contract (`[data-theme="light"]`, `[data-theme="dark"]`), toggled instantly, persisted in `localStorage` (`rg-theme`), and synced to `prefers-color-scheme` until the user chooses.

| Role | Token | Light (cool zinc) | Dark (graphite obsidian) |
| --- | --- | --- | --- |
| Canvas and rail | `--surface-canvas` | `oklch(0.985 0.002 255)` | `oklch(0.138 0.008 260)` |
| Primary pane | `--surface-pane` | `oklch(1 0 0)` | `oklch(0.175 0.009 260)` |
| Recessed inset (SQL, hashes, wells) | `--surface-inset` | `oklch(0.962 0.004 255)` | `oklch(0.115 0.008 260)` |
| Structural hairline | `--border-subtle` | `oklch(0.885 0.006 255)` | `oklch(0.265 0.009 260)` |
| Strong rule | `--border-strong` | `oklch(0.78 0.008 255)` | `oklch(0.385 0.010 260)` |
| Pane top rim | `--border-rim` | `oklch(1 0 0 / 0)` | `oklch(1 0 0 / 0.08)` |
| Ink | `--ink-primary` | `oklch(0.185 0.012 255)` | `oklch(0.955 0.005 255)` |
| Secondary ink | `--ink-secondary` | `oklch(0.42 0.012 255)` | `oklch(0.785 0.008 255)` |
| Muted ink | `--ink-muted` | `oklch(0.49 0.010 255)` | `oklch(0.695 0.008 255)` |
| Cobalt accent | `--accent-primary` | `oklch(0.455 0.145 252)` | `oklch(0.585 0.145 252)` |

Status pairs (`--status-pass-*`, `--status-warn-*`, `--status-block-*`) keep foreground on background at `>= 4.5:1` in both themes. Derived roles (`--action-solid`, `--accent-ink`, `--control-border`, chart series) are defined only as mixes of the tokens above.

**Materials:**
1. **Panes** (`.pane`): `--surface-pane`, `1px --border-subtle`, `--radius-lg` (8px), no drop shadow in light mode, a `1px` inset top rim in dark mode. A pane header is separated from its body by a hairline, never by a nested box.
2. **Insets** (`.inset`): recessed `--surface-inset` wells for SQL editors, hashes, and evidence. Insets never contain other insets.
3. **Rows** (`.row`): list items inside a pane are divided by `border-bottom: 1px --border-subtle`. No per row rounding, no per row shadow.
4. **Popovers and drawers**: the `Lab & Evals` popover, select menus, and toasts are frosted glass. Drawers (`Test Ticket`, `Guided Tour`, `Eval Suite`) have a sticky frosted head over a matte `--surface-popover` body that scrolls beneath it.
5. **Solid primary actions** (`.btn-primary`): `--action-solid` cobalt with `>= 4.5:1` label contrast, a top inner rim (`inset 0 1px 0 --press-rim`), a 5% brighter top tone via `color-mix`, and a `translateY(1px)` press in `90ms` with a constant length shadow list. Never `scale()` on wide buttons.
6. **Leading icon buttons** tighten the icon side padding by `2px` versus the text side so icon and label read optically centered.

### 3.1 Optical Glass (chrome layer only)

Glass applies to exactly these surfaces, all through ONE shared material rule in `app.css`:

| Surface | Where |
| --- | --- |
| Top bar (`.rail` below `1024px`) | sticky frosted cobalt chrome; the desktop rail stays a matte column |
| `Lab & Evals` popover (`.pop`), select menus, toast | floating chrome |
| Drawer heads (`.drawer-head`) | `Test Ticket`, `Guided Tour`, `Eval Suite`; body stays matte |
| Inline SQL head (`.sql-head`) | pins at `>= 1024px` while the editor scrolls beneath |
| Active segmented pill | tint, sheen, and rim only (no blur: nothing scrolls behind it) |

Stack, per theme:

| Token | Light | Dark |
| --- | --- | --- |
| `--glass-tint` | `oklch(0.982 0.006 252 / 0.82)` | `oklch(0.178 0.012 258 / 0.78)` |
| `--glass-blur` | `blur(16px) saturate(175%)` | same |
| `--glass-rim-hi` (Fresnel top edge) | `oklch(1 0 0 / 0.78)` | `oklch(1 0 0 / 0.1)` |
| `--glass-rim-lo` | `oklch(0.455 0.06 252 / 0.12)` | `oklch(0 0 0 / 0.32)` |
| `--glass-sheen` (`linear-gradient(180deg, sheen 0%, transparent 55%)`) | `oklch(1 0 0 / 0.24)` | `oklch(1 0 0 / 0.06)` |
| `--glass-shadow` | cobalt tinted, never pure black | ring plus deep shadow |
| `--ambient-wash` (`radial-gradient(ellipse 80% 220px at 50% -40px, wash, transparent 72%)` on `body`) | cobalt `5%` | cobalt `6%` |
| `--surface-chrome-solid` (fallback) | `oklch(0.985 0.002 255)` | `oklch(0.175 0.009 260)` |

Tint alpha keeps every label on glass above `4.5:1` over any scrolled content. Under `prefers-reduced-transparency: reduce` and `prefers-contrast: more`, every glass surface swaps to opaque `--surface-chrome-solid` with `backdrop-filter: none`.

### 3.2 Elevation

* **Light:** `--elev-ring` = `0 0 0 1px --ring-subtle, 0 1px 2px -1px --shadow-tint-sm, 0 4px 14px -4px --shadow-tint-md, inset 0 1px 0 --specular-top`. Panes, the At a glance strip, and the active desktop nav item use it; the pane border is transparent so nothing shifts.
* **Dark:** OKLCH lightness ladder (`--surface-canvas`, `--surface-card` about `+3%`, `--surface-popover` `+6%` via `color-mix(in oklch, canvas, white 7%)`) with `0 0 0 1px oklch(1 0 0 / 0.08), inset 0 1px 0 oklch(1 0 0 / 0.08)` and no drop shadow.
* **Concentric radii:** `outer = inner + padding`. Segment track `6 = 4 + 2`; select menu `8 = 4 + 4`.

**Geometry:** `--radius-sm: 4px` (badges, segmented tabs, inputs inside dense rows), `--radius-md: 6px` (buttons, inputs, insets), `--radius-lg: 8px` (panes, popovers). No radius above 8px except the round status dot.

## 4. Layout and Navigation

* **Desktop (`>= 1024px`):** a 220px left workspace rail on the canvas, separated from content by a hairline. Top: ResolveGraph mark and the workspace profile switcher. Middle: primary navigation (`Triage Queue`, `SQL Root-Cause Lab`, `Weekly AI Ops`, `Knowledge Factory`, `Architecture`) with a 2px cobalt active bar. Bottom: ONE quiet `Lab & Evals` trigger and the theme toggle.
* **Below `1024px` (320, 390, 768):** the same rail element collapses into one compact top bar row (mark, profile switcher, `Lab & Evals`, theme) plus a horizontally scrollable nav strip. Every control is `>= 44x44px` and the document never scrolls horizontally.
* **Page header:** one `h1` (the workspace name) and one single-line subtitle, truncated with an ellipsis. Contextual actions sit on the right of the same row.
* **Lab & Evals popover:** connection mode (`Live API` or `Browser Sandbox`) with the seed, `Guided Tour (90s)`, `Eval Suite` with the live pass count, `Reset Workspace`, the keyboard shortcut list, and one quiet synthetic data line.

## 5. Primary Views

1. **Triage Queue (split pane desk):** left queue pane with search, rectangular segmented route filters, and hairline rows (status dot, mono key, subject, priority, week). Right desk with the ticket header (`Inspect in SQL`, `Copy Slack Summary`), an inline collapsible SQL workbench that uses the same read only guard as the SQL Lab, the editable draft (`Copy Reply`, `Approve and Record Receipt`, `Reject`, `Escalate`), the receipt (`Export Receipt JSON`), the five step deterministic trace, and grounded citations. `+ Test Ticket` opens a drawer that runs any custom ticket through the same five step engine.
2. **SQL Root-Cause Lab:** preset library, read only editor (`Cmd/Ctrl+Enter` runs, `Copy SQL`), write block test, result grid, and three layer fault attribution.
3. **Weekly AI Ops:** one KPI strip divided by hairlines, two small inline SVG charts, and the defect cluster table.
4. **Knowledge Factory:** ranked backlog rows, `SKILL.md` linter, readiness checklist, trusted registry, and `Promote Defect to KB Rule and Eval Case`.
5. **Architecture:** interactive proof graph with inspector and SVG download.

## 6. Keyboard

| Key | Action |
| --- | --- |
| `j` / `k` | Next or previous ticket in the queue (ignored while typing) |
| `/` | Focus ticket search |
| `Cmd/Ctrl + Enter` | Run SQL in any SQL editor |
| `?` | Open `Lab & Evals` |
| `Esc` | Close popovers and drawers |

## 7. Motion, Accessibility, and Viewport Floor (`FLOOR = 0`)

* **Contrast:** WCAG 2.2 AA `4.5:1` for text and labels, `3:1` for icons, focus rings, and form borders, in both themes.
* **Touch targets:** `>= 44x44px` for every control below `1024px`. Dense `32px` controls are allowed only at `>= 1024px` with a fine pointer layout.
* **Zero horizontal overflow** at `320x728`, `390x844`, `768x1024`, and `1440x900` in both themes across all 4 company presets, and zero header controls clipped at the right edge.
* **Focus:** visible `2px` `--accent-focus-ring` outline with `2px` offset; Escape closes every overlay; logical tab order.
* **Motion:** interruptible CSS transitions on `transform, opacity, box-shadow, background-color, border-color` only (never `transition: all`), `140ms` to `180ms` `cubic-bezier(0.23, 1, 0.32, 1)`, `90ms` press, `0ms` on navigation and SQL actions, hover gated behind `(hover: hover) and (pointer: fine)`, full `prefers-reduced-motion` override.
* **Spacing rhythm:** `>= 20px` between major groups, `6px` to `12px` inside related controls.
