# Design: Editorial Broadsheet & Analytical Ledger

ResolveGraph reads like a broadsheet edition about one data problem. The reference points are Stripe Press tables, NYT Upshot explainers, and Readwise reading columns. The design is light first, sharp cornered, and carried by type and hairlines rather than boxes and shadows. `tokens.json` and `frontend/src/styles/tokens.css` are the source of truth.

## Type

Four self hosted families and nothing else; no other family is loaded or named in a stack.

| Role | Family (package) | Use |
| :--- | :--- | :--- |
| Display | Newsreader Variable (`@fontsource-variable/newsreader@5.3.1`) | Masthead 30 to 32px at 600, chapter titles 26px, article titles 22px, list titles 16px, italic standfirst 18 to 20px, italic hypothesis 15px. Optical sizing auto, tracking -0.015em. |
| Reading | Source Serif 4 Variable (`@fontsource-variable/source-serif-4@5.3.2`) | RCA prose and customer drafts at 17 to 18px, line height 1.5, max width 65ch. |
| Chrome | Libre Franklin Variable (`@fontsource-variable/libre-franklin@5.3.1`) | Chart axes, buttons, table headers, field labels. 11 to 12px, sentence case, never uppercase tracking. |
| Data | IBM Plex Mono (`@fontsource/ibm-plex-mono@5.3.2`) | SQL, ticket ids, SLA ages, numeric cells. 12 to 13px, `tabular-nums slashed-zero`, `"calt" 0, "liga" 0, "zero" 1`. |

## Color

| Token | Light (Warm Newsprint) | Dark (Archival Ink) | Use |
| :--- | :--- | :--- | :--- |
| `--bg` | `#F7F5F0` | `#131210` | Page |
| `--sheet` | `#FFFFFF` | `#1B1917` | Reading column only |
| `--ink` | `#1A1918` | `#F0EDE8` | Text, rules |
| `--muted` | `#57534E` | `#ABA59D` | Secondary text |
| `--rule` | `#DEDAD2` | `#2F2B27` | Hairlines |
| `--rule-strong` | `#C2BCB2` | `#46403A` | Bordered rows, inputs |
| `--accent` | `#9A2617` | `#F28478` | Breached SLA and the edition CTA only |
| `--ok` | `#1F5C3A` | `#6AD396` | Passing state |

Every text pair passes WCAG 2.2 AA; the QA runner checks with axe at 360, 390, and 1440 px in both themes.

## Layout

1. **Edition masthead.** `ResolveGraph` in Newsreader, then a dateline in Libre Franklin: edition selector, the live SQLite version, the eval gate, theme toggle, and the Lab & State popover. A double rule (1px over 2px) closes it.
2. **Standfirst.** One italic sentence naming the edition's problem, one oxblood button that runs a real query, and the Before and After verdict directly beneath. There is no three column summary card.
3. **Ledger.** Above 900px: a 26% Edition Index (chapters as a vertical hairline list, the active ticket or defect index, the SQL Drawer button, keyboard hints) beside a 74% sheet. Below 900px: one column, chapters in a two column hairline grid, the item index folded into a disclosure.
4. **Dockable SQL Drawer.** Slides up from the bottom of any chapter. Desktop height `min(62vh, 640px)` with the page padded so nothing hides beneath it; phones get the full `100svh`. Editor text is 16px on phones to stop iOS zoom.
5. **Colophon.** The honest browser mode sentence and the Reset, Export, and Import actions.

## Surface rules

* Corners are 0 to 2px. Content never has a drop shadow, a rounded card, a nested card, or a thick colored left border.
* Shared 1px hairlines separate everything. Trace rows are square, unfilled, and stacked with a divided status cell on the right.
* Glass (`backdrop-filter: blur(16px) saturate(170%)`, 1px top rim) is allowed only on floating chrome: the SQL Drawer header, side drawer headers, the Lab & State popover, and the toast. It is never behind prose, SQL, tables, or logs and never stacked; it turns solid under `prefers-reduced-transparency` or `prefers-contrast: more`.

## Motion and input

* Chapter switches are instant. Hover and drawer changes use `150ms cubic-bezier(0.23, 1, 0.32, 1)`; `prefers-reduced-motion` removes them. Pressed buttons sink 1px with `translate`.
* `:focus-visible` draws a 2px accent outline offset 2px. Every target is at least 44 by 44 px below 900px.
* Keyboard: `j` and `k` walk the active index, `Cmd` or `Ctrl` + `K` opens quick jump, `?` opens Lab & State, `Cmd` or `Ctrl` + `Enter` runs SQL.

## Charts

One y axis. The quality adjusted automation rate is the story and uses the accent as a solid line; the raw rate is context, warm gray and dashed, so identity never rests on color. Legend, direct end labels, a crosshair tooltip, and a table view are always present. Axis text is Libre Franklin 11px at true size because the SVG viewBox tracks its container width.

## Copy

Plain verbs (run, prove, approve, export), sentence case labels, no marketing adjectives, no emoji, and no punctuation dashes; use colons, commas, periods, or middots.
