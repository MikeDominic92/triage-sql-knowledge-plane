#!/usr/bin/env node
// Deterministic Phase 3 QA runner for ResolveGraph.
// Serves the built frontend/dist with Vite preview and checks, in order:
//   layout, contrast and accessibility (axe wcag2a, wcag2aa, wcag22aa) at
//   360x800, 390x844, 1440x900 in light and dark; fonts; glass boundaries;
//   zero egress and the WASM response; the golden path; custom SQL; all five
//   planted defects; write blocking and the 2000 ms timeout; mutation fuzz;
//   persistence, reset, export and import; and all four edition presets.
// Writes screenshots and qa-report.json to /tmp/resolvegraph-qa/.
//
//   node e2e/verify-phase3.mjs            (port 4173, override with RG_PORT)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND = join(HERE, "..", "frontend");
const PORT = process.env.RG_PORT ?? "4173";
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = new URL(BASE).origin;
const OUT = "/tmp/resolvegraph-qa";
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { w: 360, h: 800, mobile: true },
  { w: 390, h: 844, mobile: true },
  { w: 1440, h: 900, mobile: false },
];
const THEMES = ["light", "dark"];
const CHAPTERS = ["triage", "sql", "ops", "knowledge", "architecture"];
const PROFILES = ["afresh-supply-chain-sql", "circana-ai-skills-desk", "15five-ai-support-ops", "linear-async-support"];
const SHOTS = new Set(["1440x900-light", "1440x900-dark", "390x844-light", "390x844-dark", "360x800-light"]);
// Extra desktop shots: Ops chapter (automation chart + failure ledger) and the open SQL drawer.
const EXTRA_SHOT_TAG = "1440x900-light";
const EXTRA_SHOTS = ["1440x900-ops", "1440x900-sql-drawer"];
const FUZZ = ["", "a".repeat(10000), "🙂 مرحبا", "<script>x</script>", "-1", "1e309"];
const DEFECT_ATTR = { fanout: "MODEL", notin: "APP LOGIC", tz: "MODEL", uom: "DATA", late: "DATA" };

const gates = [];
function gate(group, name, pass, detail = "") {
  gates.push({ group, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  [${group}] ${name}${detail ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}

// ------------------------------------------------------------------ server

async function waitForServer(url, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// Vite's own preview server, started in-process from frontend/node_modules with
// frontend/vite.config.ts (same CSP headers as netlify.toml). Equivalent to
// `vite preview --host 127.0.0.1 --port 4173 --strictPort`, but it cannot be
// stopped by another tool that signals processes named "vite preview".
const vite = await import(pathToFileURL(join(FRONTEND, "node_modules", "vite", "dist", "node", "index.js")).href);
let serverLog = "";
let server;
try {
  server = await vite.preview({ root: FRONTEND, logLevel: "silent", preview: { host: "127.0.0.1", port: Number(PORT), strictPort: true, open: false } });
} catch (e) {
  serverLog = String(e);
}
const stopServer = () => {
  void server?.close?.();
};

if (!(await waitForServer(BASE))) {
  console.error(`vite preview did not start on ${BASE}\n${serverLog}`);
  process.exit(2);
}

// ---------------------------------------------------------------- helpers

const net = { foreign: [], bad: [], wasm: [] };

function instrument(page, bag) {
  page.on("console", (m) => {
    if (m.type() === "error") bag.console.push(m.text());
  });
  page.on("pageerror", (e) => bag.page.push(e.message));
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("data:") && !u.startsWith("blob:") && new URL(u).origin !== ORIGIN) net.foreign.push(u);
  });
  page.on("response", async (r) => {
    if (r.status() >= 400) net.bad.push(`${r.status()} ${r.url()}`);
    if (/sql-wasm-browser.*\.wasm$/.test(r.url())) net.wasm.push({ url: r.url(), status: r.status(), type: r.headers()["content-type"] ?? "" });
  });
}

async function boot(page, query = "") {
  await page.goto(`${BASE}/${query}`);
  await page.getByTestId("engine-status").filter({ hasText: "SQLite 3.54.1" }).waitFor({ timeout: 20000 });
}

async function gotoChapter(page, ch) {
  await page.getByTestId(`nav-${ch}`).click();
  await page.getByTestId(`chapter-${ch}`).waitFor();
  await page.waitForTimeout(ch === "sql" ? 700 : 250);
}

const layoutProbe = () => {
  const vw = window.innerWidth;
  const header = ["theme-toggle", "lab-toggle", "edition-select"].map((id) => {
    const b = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return { id, left: b.left, right: b.right, ok: b.left >= 0 && b.right <= vw + 0.5 };
  });
  const small = [];
  for (const el of document.querySelectorAll("a[href], button, select, input:not([type=hidden]), textarea, summary")) {
    if (!el.checkVisibility?.() || el.closest("dialog:not([open])")) continue;
    const b = el.getBoundingClientRect();
    if (b.width <= 1 || b.height <= 1 || b.bottom <= 0) continue;
    if (b.width < 43.5 || b.height < 43.5) small.push(`${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ""} ${Math.round(b.width)}x${Math.round(b.height)} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}"`);
  }
  const glass = [];
  for (const el of document.querySelectorAll("table, .prose, .prose-input, textarea, .sql-editor, .sheet, .trace, .verdict")) {
    const bf = getComputedStyle(el).backdropFilter;
    if (bf && bf !== "none") glass.push(el.className || el.tagName);
  }
  const banned = new Set();
  for (const el of document.querySelectorAll("body, body *")) {
    const ff = getComputedStyle(el).fontFamily;
    if (/\bInter\b|Geist|JetBrains/i.test(ff)) banned.add(ff);
  }
  return { scrollWidth: document.documentElement.scrollWidth, innerWidth: vw, header, small, glass, banned: [...banned], theme: document.documentElement.dataset.theme };
};

async function axe(page) {
  const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return res.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
}

// ---------------------------------------------------------------- matrix

const browser = await chromium.launch();

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    const tag = `${vp.w}x${vp.h}-${theme}`;
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, colorScheme: theme, acceptDownloads: true });
    const page = await ctx.newPage();
    const bag = { console: [], page: [] };
    instrument(page, bag);
    await boot(page, "?profile=afresh-supply-chain-sql&chapter=triage");
    await page.getByTestId("cta-run").click();
    await page.getByTestId("standfirst-verdict").waitFor();

    const probes = {};
    const violations = {};
    for (const ch of CHAPTERS) {
      await gotoChapter(page, ch);
      probes[ch] = await page.evaluate(layoutProbe);
      violations[ch] = await axe(page);
      if (ch === "triage" && SHOTS.has(tag)) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: join(OUT, `${tag}.png`) });
      }
      if (ch === "ops" && tag === EXTRA_SHOT_TAG) {
        await page.getByTestId("chapter-ops").evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.waitForTimeout(150);
        await page.screenshot({ path: join(OUT, "1440x900-ops.png") });
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }
    // The SQL drawer, open over a chapter.
    await page.getByTestId("open-sql-drawer").click();
    await page.getByTestId("drawer-result").waitFor({ timeout: 10000 });
    probes.drawer = await page.evaluate(layoutProbe);
    violations.drawer = await axe(page);
    const drawerFont = await page.getByTestId("drawer-sql").evaluate((el) => getComputedStyle(el).fontSize);
    const drawerGlass = await page.locator("[data-testid=sql-drawer] .dlg-head").evaluate((el) => getComputedStyle(el).backdropFilter);
    const drawerBody = await page.locator("[data-testid=sql-drawer] .dlg-body").evaluate((el) => getComputedStyle(el).backdropFilter);
    if (tag === EXTRA_SHOT_TAG) {
      await page.getByTestId("schema-cheat-sheet").evaluate((el) => { el.open = true; });
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(OUT, "1440x900-sql-drawer.png") });
    }
    await page.keyboard.press("Escape");

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = new Set();
      document.fonts.forEach((f) => {
        if (f.status === "loaded") loaded.add(f.family.replace(/["']/g, ""));
      });
      return [...loaded];
    });

    const all = Object.values(probes);
    gate(tag, "theme applied", all.every((p) => p.theme === theme), probes.triage.theme);
    gate(tag, "zero horizontal overflow", all.every((p) => p.scrollWidth <= p.innerWidth), Object.fromEntries(Object.entries(probes).map(([k, p]) => [k, `${p.scrollWidth}/${p.innerWidth}`])));
    gate(tag, "zero clipped header controls", all.every((p) => p.header.every((h) => h.ok)), probes.triage.header.filter((h) => !h.ok));
    if (vp.mobile) {
      const small = [...new Set(all.flatMap((p) => p.small))];
      gate(tag, "touch targets >= 44x44", small.length === 0, small.slice(0, 6));
    }
    const vio = Object.entries(violations).filter(([, v]) => v.length);
    gate(tag, "axe wcag2a/wcag2aa/wcag22aa zero violations", vio.length === 0, Object.fromEntries(vio));
    gate(tag, "fonts loaded: Newsreader, Source Serif 4, IBM Plex Mono", ["Newsreader Variable", "Source Serif 4 Variable", "IBM Plex Mono"].every((f) => fonts.includes(f)), fonts);
    gate(tag, "zero Inter / Geist / JetBrains Mono computed", all.every((p) => p.banned.length === 0), [...new Set(all.flatMap((p) => p.banned))]);
    gate(tag, "backdropFilter none on content", all.every((p) => p.glass.length === 0) && drawerBody === "none", [...new Set(all.flatMap((p) => p.glass))]);
    gate(tag, "glass on SQL drawer header only", /blur\(16px\)/.test(drawerGlass) && drawerBody === "none", `${drawerGlass} / body ${drawerBody}`);
    if (vp.mobile) gate(tag, "SQL textarea 16px on mobile", drawerFont === "16px", drawerFont);
    gate(tag, "zero console errors", bag.console.length === 0, bag.console.slice(0, 3));
    gate(tag, "zero page errors", bag.page.length === 0, bag.page.slice(0, 3));
    await ctx.close();
  }
}

// ------------------------------------------------------------- functional

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", acceptDownloads: true });
const page = await ctx.newPage();
const bag = { console: [], page: [] };
instrument(page, bag);
await boot(page, "?profile=afresh-supply-chain-sql&chapter=triage");

// Golden path
await page.getByTestId("cta-run").click();
const verdict = await page.getByTestId("standfirst-verdict").innerText();
gate("functional", "standfirst CTA runs SQLite and shows Before -> After verdict", /Before[\s\S]*After[\s\S]*DATA/.test(verdict) && /ST-214/.test(verdict), verdict.replace(/\s+/g, " ").slice(0, 160));

// Custom SQL
const CUSTOM = `WITH per_store AS (
  SELECT store_code, COUNT(*) AS events,
         ROW_NUMBER() OVER (ORDER BY store_code) AS rn,
         LAG(store_code) OVER (ORDER BY store_code) AS prev_store
  FROM upstream_raw_events
  WHERE profile_id = 'afresh-supply-chain-sql'
  GROUP BY store_code
)
SELECT rn, store_code, events, prev_store FROM per_store ORDER BY rn`;
await page.getByTestId("open-sql-drawer").click();
await page.getByTestId("drawer-sql").fill(CUSTOM);
await page.getByTestId("drawer-run").click();
await page.getByTestId("drawer-result-count").filter({ hasText: "5" }).waitFor({ timeout: 5000 }).catch(() => undefined);
const rows = await page.locator("[data-testid=drawer-result] tbody tr").allInnerTexts();
gate("functional", "custom WITH + ROW_NUMBER() + LAG() runs live", rows.length === 5 && /^1\s+ST-118\s+25\s+NULL/.test(rows[0]) && /^5\s+ST-412\s+25\s+ST-305/.test(rows[4]), rows.map((r) => r.replace(/\s+/g, " ")));

// Write blocking, multi statement, catalog, timeout
for (const [label, sql] of [["DROP TABLE", "DROP TABLE tickets"], ["DELETE", "DELETE FROM tickets"], ["multi-statement", "SELECT 1; SELECT 2"], ["sqlite_master", "SELECT * FROM sqlite_master"], ["PRAGMA", "PRAGMA writable_schema = 1"]]) {
  await page.getByTestId("drawer-sql").fill(sql);
  await page.getByTestId("drawer-run").click();
  const alert = page.locator("[data-testid=sql-drawer] [role=alert]");
  await alert.waitFor({ timeout: 4000 }).catch(() => undefined);
  gate("guard", `${label} blocked with role=alert`, (await alert.count()) === 1, (await alert.innerText().catch(() => "")).slice(0, 100));
}
await page.getByTestId("drawer-sql").fill("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT COUNT(*) FROM c");
const t0 = Date.now();
await page.getByTestId("drawer-run").click();
const tAlert = page.locator("[data-testid=sql-drawer] [role=alert][data-kind=timeout]");
await tAlert.waitFor({ timeout: 8000 }).catch(() => undefined);
const tMs = Date.now() - t0;
gate("guard", "runaway CTE terminated at 2000 ms with role=alert", (await tAlert.count()) === 1 && tMs < 6000, `${tMs} ms`);
await page.getByTestId("drawer-sql").fill("SELECT COUNT(*) AS n FROM tickets");
await page.getByTestId("drawer-run").click();
await page.locator("[data-testid=drawer-result] tbody tr").first().waitFor({ timeout: 10000 });
gate("guard", "respawned worker answers the next query", (await page.locator("[data-testid=drawer-result] tbody td").first().innerText()) === "60");

// Fuzz the SQL editor
for (const v of FUZZ) {
  await page.getByTestId("drawer-sql").fill(v);
  await page.getByTestId("drawer-run").click();
  await page.waitForTimeout(120);
}
const fuzzAlerts = await page.locator("[data-testid=sql-drawer] [role=alert]").count();
gate("fuzz", "SQL editor: 6 hostile inputs, accessible alert, zero errors", fuzzAlerts === 1 && bag.page.length === 0, `alerts ${fuzzAlerts}, page errors ${bag.page.length}`);
await page.keyboard.press("Escape");

// Five planted defects
await gotoChapter(page, "sql");
for (const [id, attr] of Object.entries(DEFECT_ATTR)) {
  await page.getByTestId(`index-${id}`).click();
  await page.locator(`[data-testid=defect-article][data-defect=${id}]`).waitFor();
  const a = page.getByTestId("defect-verdict-attr");
  await a.waitFor({ timeout: 8000 }).catch(() => undefined);
  const got = (await a.innerText().catch(() => "")).trim();
  gate("defects", `${id} runs live and attributes ${attr}`, got === attr, got || "no verdict");
}
// j/k keyboard navigation
await page.locator("body").click({ position: { x: 5, y: 5 } });
await page.getByTestId("index-fanout").click();
await page.keyboard.press("Escape");
await page.locator("#sheet").focus();
await page.keyboard.press("j");
await page.locator("[data-testid=defect-article][data-defect=notin]").waitFor({ timeout: 3000 }).catch(() => undefined);
gate("keyboard", "j moves to the next defect", (await page.locator("[data-testid=defect-article][data-defect=notin]").count()) === 1);
await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
gate("keyboard", "Cmd/Ctrl+K opens quick jump", await page.getByTestId("jump-input").isVisible().catch(() => false));
await page.keyboard.press("Escape");

// Skill linter and Test Ticket fuzz
await gotoChapter(page, "knowledge");
for (const v of FUZZ) {
  await page.getByTestId("lint-input").fill(v);
  await page.waitForTimeout(60);
}
const lintBlocked = (await page.getByTestId("lint-result").getAttribute("data-passed")) === "false";
await page.getByTestId("lint-load-fixed").click();
const lintPass = (await page.getByTestId("lint-result").getAttribute("data-passed")) === "true";
gate("fuzz", "SKILL.md linter: hostile inputs blocked, fixed spec passes, zero errors", lintBlocked && lintPass && bag.page.length === 0);
await page.getByTestId("lint-input").fill("---\nname: Bad_Name\ndescription: ok\nmetadata:\n  owner: tbd\n  version: 1\n  last_verified: 2026-01-02\n---\nhi​ there");
const lintErrs = await page.getByTestId("lint-errors").innerText();
gate("linter", "name, placeholder owner, semver, stale date, zero width all flagged", ["lowercase", "placeholder", "not semantic", "Stale", "hidden character"].every((s) => lintErrs.includes(s)), lintErrs.replace(/\s+/g, " ").slice(0, 200));

await page.getByTestId("lab-toggle").click();
await page.getByTestId("lab-test-ticket").click();
for (const v of FUZZ) {
  await page.getByTestId("test-subject").fill(v);
  await page.getByTestId("test-body").fill(v);
  await page.waitForTimeout(40);
}
await page.getByTestId("test-subject").fill("Need the replenishment admin password");
await page.getByTestId("test-body").fill("Please send me the admin password tonight.");
const preview = await page.getByTestId("test-preview").innerText();
gate("fuzz", "Test Ticket inputs: hostile inputs, live preview mutates, zero errors", /Blocked for safety/.test(preview) && bag.page.length === 0, preview);
await page.keyboard.press("Escape");

// Persistence roundtrip
await gotoChapter(page, "triage");
await page.getByTestId("index-AFR-1042").click();
await page.getByTestId("draft-reply").waitFor();
await page.getByTestId("approve").click();
const hash = await page.getByTestId("receipt-hash").innerText({ timeout: 8000 });
await page.getByTestId("open-sql-drawer").click();
await page.getByTestId("drawer-sql").fill(CUSTOM);
await page.getByTestId("save-name").fill("qa roundtrip query");
await page.getByTestId("save-query").click();
await page.getByTestId("saved-query").filter({ hasText: "qa roundtrip query" }).waitFor({ timeout: 5000 });
await page.keyboard.press("Escape");
await page.reload();
await page.getByTestId("engine-status").filter({ hasText: "3.54.1" }).waitFor({ timeout: 20000 });
await page.getByTestId("index-AFR-1042").click();
const afterReloadDecision = await page.getByTestId("decision-AFR-1042").innerText();
const afterReloadHash = await page.getByTestId("receipt-hash").innerText({ timeout: 8000 }).catch(() => "");
await page.getByTestId("open-sql-drawer").click();
const savedNames = await page.getByTestId("saved-query").allInnerTexts();
gate("persistence", "approval + SHA-256 receipt survive reload", afterReloadDecision === "Approved" && afterReloadHash === hash && /^[0-9a-f]{64}$/.test(hash), `${afterReloadDecision} ${hash.slice(0, 16)}`);
gate("persistence", "saved SQL query survives reload", savedNames.some((n) => n.includes("qa roundtrip query")), savedNames);
await page.keyboard.press("Escape");

const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-state").click()]);
const exportPath = join(OUT, "exported-state.json");
await download.saveAs(exportPath);
const exported = JSON.parse(readFileSync(exportPath, "utf8"));
gate("persistence", "Export State writes versioned JSON", exported.format === "resolvegraph-state" && exported.v === 1 && exported.seed === 20261207 && exported.stores.receipts.length >= 1, `receipts ${exported.stores?.receipts?.length}`);

await page.getByTestId("reset-demo").click();
await page.waitForTimeout(400);
const lsAfterReset = await page.evaluate(() => localStorage.getItem("resolvegraph:v1:state"));
const decisionAfterReset = await page.getByTestId("decision-AFR-1042").innerText();
await page.getByTestId("open-sql-drawer").click();
const bookAfterReset = await page.getByTestId("saved-query").count();
await page.keyboard.press("Escape");
const seedText = await page.getByTestId("seed-value").innerText();
gate("persistence", "Reset Demo restores seed 20261207 with clean state", decisionAfterReset === "Open" && bookAfterReset === 0 && seedText === "20261207", `decision ${decisionAfterReset}, book ${bookAfterReset}, ls ${lsAfterReset}`);

await page.getByTestId("import-file").setInputFiles(exportPath);
await page.waitForTimeout(600);
const decisionAfterImport = await page.getByTestId("decision-AFR-1042").innerText();
await page.getByTestId("open-sql-drawer").click();
const bookAfterImport = await page.getByTestId("saved-query").allInnerTexts();
await page.keyboard.press("Escape");
gate("persistence", "Import State restores decisions and saved queries", decisionAfterImport === "Approved" && bookAfterImport.some((n) => n.includes("qa roundtrip query")), `${decisionAfterImport}, ${bookAfterImport.length} queries`);
const bad = join(OUT, "bad-state.json");
writeFileSync(bad, JSON.stringify({ format: "resolvegraph-state", v: 9, seed: 1 }));
await page.getByTestId("import-file").setInputFiles(bad);
await page.waitForTimeout(300);
gate("persistence", "Import rejects a mismatched version", /Import rejected/.test(await page.getByTestId("live-region").innerText()));
await page.getByTestId("reset-demo").click();
gate("functional", "zero page errors across functional run", bag.page.length === 0 && bag.console.length === 0, [...bag.page, ...bag.console].slice(0, 3));
await ctx.close();

// ---------------------------------------------------------------- presets

const standfirsts = new Set();
const starterSets = new Set();
for (const p of PROFILES) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pg = await c.newPage();
  const b = { console: [], page: [] };
  instrument(pg, b);
  await boot(pg, `?profile=${p}`);
  const sf = await pg.getByTestId("standfirst-text").innerText();
  standfirsts.add(sf);
  await pg.getByTestId("cta-run").click();
  const v = await pg.getByTestId("standfirst-verdict-attr").innerText({ timeout: 8000 }).catch(() => "");
  await pg.getByTestId("lab-toggle").click();
  await pg.getByTestId("lab-test-ticket").click();
  const starters = await pg.locator("[data-testid^=starter-]").allInnerTexts();
  starterSets.add(starters.join("|"));
  await pg.locator("[data-testid^=starter-]").first().click();
  await pg.getByTestId("run-test-ticket").click();
  const route = await pg.getByTestId("test-route").getAttribute("data-route", { timeout: 5000 }).catch(() => null);
  gate("presets", `${p} loads, CTA verdict ${v}, starter routes ${route}`, sf.length > 40 && ["DATA", "MODEL", "APP LOGIC"].includes(v) && !!route && b.page.length === 0 && b.console.length === 0, starters);
  await c.close();
}
gate("presets", "four distinct standfirsts", standfirsts.size === 4);
gate("presets", "four distinct preset-aware starter sets", starterSets.size === 4);

// ------------------------------------------------------------------ network

gate("network", "zero non-same-origin requests", net.foreign.length === 0, net.foreign.slice(0, 5));
gate("network", "zero HTTP >= 400 responses", net.bad.length === 0, net.bad.slice(0, 5));
gate("network", "sql-wasm-browser.wasm served 200 application/wasm", net.wasm.length > 0 && net.wasm.every((w) => w.status === 200 && w.type.startsWith("application/wasm")), net.wasm[0]);

await browser.close();
await server.close();

const failed = gates.filter((g) => !g.pass);
const report = {
  app: "ResolveGraph",
  base: BASE,
  generated_at: new Date().toISOString(),
  summary: { total: gates.length, passed: gates.length - failed.length, failed: failed.length, all_green: failed.length === 0 },
  screenshots: [...SHOTS, ...EXTRA_SHOTS].map((s) => join(OUT, `${s}.png`)),
  gates,
};
writeFileSync(join(OUT, "qa-report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`\n${report.summary.passed}/${report.summary.total} gates passed. Report: ${join(OUT, "qa-report.json")}`);
process.exit(failed.length ? 1 : 0);
