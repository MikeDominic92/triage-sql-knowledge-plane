// Craft QA capture: renders the key screens, saves PNGs into qa-craft/, and
// writes qa-craft/audit.json with console errors, horizontal overflow,
// right edge clipped header controls, and sub 44px mobile touch targets.
//
//   BASE_URL=http://127.0.0.1:8000 node e2e/qa-craft.mjs
//
// Defaults to the live stack on :8000. Exits non zero when any count is above 0.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, "..", "qa-craft");
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8000";
const PROFILE = "afresh-supply-chain-sql";

const SHOTS = [
  { file: "1440x900-light-triage.png", width: 1440, height: 900, theme: "light", view: "triage" },
  { file: "1440x900-dark-triage.png", width: 1440, height: 900, theme: "dark", view: "triage" },
  { file: "1440x900-light-sql.png", width: 1440, height: 900, theme: "light", view: "sql" },
  { file: "390x844-light-triage.png", width: 390, height: 844, theme: "light", view: "triage" },
  { file: "390x844-dark-triage.png", width: 390, height: 844, theme: "dark", view: "triage" },
];

// Extra interactive states audited (not saved) at every mobile and tablet width.
const STATES = ["default", "lab", "inline-sql", "test-ticket"];
const AUDIT_VIEWPORTS = [
  { width: 320, height: 728 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

function audit(page, mobile) {
  return page.evaluate((isMobile) => {
    const de = document.documentElement;
    const vw = de.clientWidth;
    const overflow = Math.max(0, de.scrollWidth - vw);
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="button"], [role="checkbox"], [role="combobox"], [role="switch"]';
    const visible = (el) => {
      if (el.closest("[hidden]") || el.closest(".sr-only")) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.display !== "none";
    };
    const name = (el) => (el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName).replace(/\s+/g, " ");
    // Header controls: everything in the rail or page header that is not inside
    // an intentionally scrollable strip (the mobile nav strip scrolls by design).
    const clipped = [];
    document.querySelectorAll('[data-testid="workspace-rail"], .page-head').forEach((root) => {
      root.querySelectorAll(sel).forEach((el) => {
        if (!visible(el) || el.closest(".rail-nav, .seg-scroll")) return;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 0.5 || r.left < -0.5) clipped.push(`${name(el)} [${Math.round(r.left)}, ${Math.round(r.right)}] of ${vw}`);
      });
    });
    const nav = document.querySelector(".rail-nav");
    if (nav) {
      const r = nav.getBoundingClientRect();
      if (r.right > vw + 0.5 || r.left < -0.5) clipped.push(`nav strip [${Math.round(r.left)}, ${Math.round(r.right)}] of ${vw}`);
    }
    const small = [];
    if (isMobile) {
      document.querySelectorAll(sel).forEach((el) => {
        if (!visible(el)) return;
        if (el.tagName === "INPUT" && (el.getAttribute("aria-hidden") === "true" || el.tabIndex < 0)) return;
        const r = el.getBoundingClientRect();
        if (r.width < 44 || r.height < 44) small.push(`${el.tagName.toLowerCase()} "${name(el)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      });
    }
    return { overflow, clipped, small };
  }, mobile);
}

async function openPage(browser, { width, height, theme }) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, deviceScaleFactor: width <= 390 ? 2 : 1 });
  await context.addInitScript((t) => localStorage.setItem("rg-theme", t), theme);
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}

async function settle(page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

async function goto(page, view) {
  await page.goto(`${BASE}/?profile=${PROFILE}&view=${view}`);
  await page.getByTestId("profile-title").waitFor();
  await page.getByTestId(`panel-${view}`).waitFor();
  if (view === "triage") await page.getByTestId("step-5").waitFor();
  await settle(page);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const health = await fetch(`${BASE}/api/health`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const report = { base_url: BASE, mode: health?.status ? "live" : "static", shots: [], states: [], totals: {} };

  for (const shot of SHOTS) {
    const { context, page, errors } = await openPage(browser, shot);
    await goto(page, shot.view);
    if (shot.view === "triage") {
      await page.getByTestId("ticket-row").nth(1).click();
      await page.getByTestId("step-5").waitFor();
      if (shot.width >= 1024 && shot.theme === "dark") {
        await page.getByTestId("inspect-sql").click();
        await page.getByTestId("inline-run-sql").click();
        await page.getByTestId("inline-sql-result").waitFor();
      }
      await settle(page);
      await page.evaluate(() => window.scrollTo(0, 0));
    } else if (shot.view === "sql") {
      await page.getByTestId("run-sql").click();
      await page.getByTestId("fault-attribution").waitFor();
      await settle(page);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    const a = await audit(page, shot.width <= 390);
    await page.screenshot({ path: path.join(OUT, shot.file) });
    report.shots.push({ file: `qa-craft/${shot.file}`, viewport: `${shot.width}x${shot.height}`, theme: shot.theme, view: shot.view, console_errors: errors, horizontal_overflow_px: a.overflow, clipped_header_controls: a.clipped, small_touch_targets: a.small });
    await context.close();
  }

  for (const vp of AUDIT_VIEWPORTS) {
    for (const theme of ["light", "dark"]) {
      for (const state of STATES) {
        const { context, page, errors } = await openPage(browser, { ...vp, theme });
        await goto(page, "triage");
        if (state === "lab") {
          await page.getByTestId("open-lab").click();
          await page.getByTestId("lab-panel").waitFor();
        } else if (state === "inline-sql") {
          await page.getByTestId("inspect-sql").click();
          await page.getByTestId("inline-run-sql").click();
          await page.getByTestId("inline-sql-result").waitFor();
        } else if (state === "test-ticket") {
          await page.getByTestId("open-test-ticket").click();
          await page.getByTestId("snippet-injection").click();
          await page.getByTestId("run-test-ticket").click();
          await page.getByTestId("test-route").waitFor();
        }
        await settle(page);
        const a = await audit(page, vp.width <= 390);
        report.states.push({ viewport: `${vp.width}x${vp.height}`, theme, state, console_errors: errors, horizontal_overflow_px: a.overflow, clipped_header_controls: a.clipped, small_touch_targets: a.small });
        await context.close();
      }
    }
  }
  await browser.close();

  const all = [...report.shots, ...report.states];
  report.totals = {
    screens_audited: all.length,
    console_errors: all.reduce((n, s) => n + s.console_errors.length, 0),
    horizontal_overflow: all.filter((s) => s.horizontal_overflow_px > 0).length,
    clipped_header_controls: all.reduce((n, s) => n + s.clipped_header_controls.length, 0),
    small_touch_targets: all.reduce((n, s) => n + s.small_touch_targets.length, 0),
  };
  fs.writeFileSync(path.join(OUT, "audit.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report.totals));
  const failed = Object.entries(report.totals).some(([k, v]) => k !== "screens_audited" && v > 0);
  if (failed) {
    for (const s of all) {
      const bad = s.console_errors.length || s.horizontal_overflow_px || s.clipped_header_controls.length || s.small_touch_targets.length;
      if (bad) console.log(JSON.stringify(s));
    }
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
