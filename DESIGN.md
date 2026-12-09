# DESIGN.md: ResolveGraph Visual, Interaction, and Accessibility Contract

## 1. Visual Direction and Anti-Slop Stance

ResolveGraph adopts an **Editorial Technical Instrument** aesthetic inspired by precision observability desks and clean engineering notebooks. Dense diagnostic work (SQL queries, lineage tables, citation diffs, and audit hashes) sits on calm matte surfaces with high legibility, crisp 1px structural hairlines, generous measure, and tabular numeric alignment.

**Explicit Anti-Slop Bans (`REFLEX = 0`):**
* Zero decorative neon glows, zero purple/cyan hero gradients, zero rainbow pill clouds, and zero eyebrow badges repeated above every heading.
* Zero blurred glass behind SQL code, ticket prose, Help Center articles, or data tables.
* Zero stacked glass-on-glass overlays.
* Zero unmapped raw hex colors, arbitrary spacing values, or ad-hoc shadows outside semantic tokens in `tokens.json` and `frontend/src/styles/tokens.css`.

## 2. Verified Late-2026 Stack Lock

* **Framework:** React `19.3.1` + Vite `8.3.8` + TypeScript (strict mode).
* **Styling:** Tailwind CSS `4.3.5` mapped directly to W3C DTCG `2025.10` semantic tokens in `tokens.json` and `frontend/src/styles/tokens.css`.
* **Headless Primitives (Single Base Only):** `@base-ui/react` (`Tabs`, `Dialog`, `Select`, `Switch`, `Popover`, `Tooltip`). Never mix Radix or React Aria into the tree.
* **Icons and Typography:** `lucide-react` (1.5px stroke, aligned with text baseline). Display and UI font: `Inter` (fallback system sans). Code, SQL, and SHA-256 receipts: `JetBrains Mono` (fallback system monospace).
* **Typographic Rules:**
  * Enforce `font-variant-numeric: tabular-nums` on every KPI counter, latency readout, SQL row count, eval score, confidence interval, and receipt hash prefix.
  * Enforce `text-wrap: balance` on all `h1`, `h2`, and `h3` headings.
  * Enforce `text-wrap: pretty` and `max-width: 66ch` on long-form Help Center articles, ticket prose, and draft replies.
  * Enforce `flex-shrink: 0` on status dots, icons, and badges so flex rows never compress them.

## 3. Three-Layer Material System (Light/Day and Dark/Night)

Both Day (Light) and Night (Dark) themes share one semantic token contract (`[data-theme="light"]` and `[data-theme="dark"]` with instant toggle persisted in `localStorage` and synced to `prefers-color-scheme`):

1. **Layer 1: Calm Matte Content Surfaces (`backdrop-filter: none`).**
   * Day mode uses warm porcelain canvas (`--surface-canvas`) paired with crisp white elevated paper cards (`--surface-card`) and soft parchment inset panels (`--surface-inset`) for SQL editors and evidence boxes.
   * Night mode uses deep slate-obsidian canvas (`--surface-canvas`) paired with raised charcoal matte panels (`--surface-card`) and recessed ink wells (`--surface-inset`) topped with a subtle `1px` top directional rim (`--border-rim`).
2. **Layer 2: Optical Frosted Chrome (Strictly Scoped).**
   * Applied ONLY to the sticky top Workspace Chrome bar (brand mark, Profile Switcher, Day/Night toggle, Reset Demo Data, 90s Guided Tour trigger) and the slide-over 90-Second Tour / Eval Drawer.
   * Uses `backdrop-filter: blur(18px) saturate(165%)`, `1px` specular top/bottom hairline, and degrades cleanly to opaque matte `--surface-card` under `@media (prefers-reduced-transparency: reduce)`.
3. **Layer 3: Tactile Solid Primary Actions.**
   * Primary CTAs (`Run SQL Check`, `Approve and Record Receipt`, `Promote to KB and Eval`) use solid high-contrast deep cobalt-teal (`--accent-primary`) with guaranteed `>= 4.5:1` foreground contrast, subtle `140ms` `cubic-bezier(0.23, 1, 0.32, 1)` press feedback (`scale(0.985)`), and `>= 44x44px` hit areas on mobile.

## 4. Navigation Hierarchy and Primary Views

One clean top bar (height 60px desktop, compact wrapping below 768px with zero overflow) plus 4 focused workspace tabs:

1. **Triage Queue:** Left filterable ticket rail + right Evidence and Approval Desk showing deterministic 5-step decision trace, grounded KB citations, human draft editor, explicit Approve / Reject / Escalate buttons, and live SHA-256 receipt preview.
2. **Read-Only SQL Lab:** Preset diagnostic query library (orphan check, duplicate UPC window check, ETL lag drift check), syntax-clear SQL editor, `SELECT`/`WITH` sandbox guard badge (500 rows max, 2000ms timeout), tabular result grid, and deterministic 3-layer fault attribution card (`Upstream Data` vs `ETL Mapping` vs `UI Output`).
3. **Weekly AI Ops Review:** Clean 4-card KPI strip (`Zero-Edit Rate`, `Reopened Tickets`, `Grounded Coverage`, `Golden Eval Pass`), weekly trend chart (inline accessible SVG, zero CDN), and recurring defect cluster table.
4. **Knowledge Factory and Skill Registry:** Ranked Help Center update backlog, `SKILL.md` quality linter (owner, version, freshness date, secret/injection scan), pre-release readiness checklist, and one-click `Promote Defect to KB Rule and Eval Case` workflow.

An accessible collapsible **90-Second Guided Tour** checklist and **Eval Status Drawer** (`56/56` cases, Brier Skill Score, Wilson 95% CI, `0.00` leak rate) open smoothly without obstructing underlying reading panels.

## 5. Motion, Accessibility, and Viewport Floor (`FLOOR = 0`)

* **Contrast Floor:** WCAG 2.2 AA minimum `4.5:1` for all body text and button labels, `3:1` for icons, focus rings, and form borders in BOTH Light and Dark modes.
* **Touch Target Floor:** Minimum `44x44px` interactive controls across mobile (`320px`, `390px`, `768px`) with clear spacing (`>= 8px`).
* **Zero Horizontal Overflow:** `document.documentElement.scrollWidth <= document.documentElement.clientWidth` verified at `320x728`, `390x844`, `768x1024`, and `1440x900` in Light and Dark modes across all 4 company presets.
* **Keyboard and Focus:** Visible `2px` high-contrast `:focus-visible` outline (`outline-offset: 2px`) on every interactive element, logical tab order, Escape closes drawers/dialogs.
* **Motion Hygiene:** GPU-only `transform` and `opacity`, `0ms` on high-frequency tab/SQL actions, `<= 220ms` `cubic-bezier(0.23, 1, 0.32, 1)` on drawers/modals, hover effects gated behind `@media (hover: hover) and (pointer: fine)`, full `@media (prefers-reduced-motion: reduce)` override removing spatial motion.
