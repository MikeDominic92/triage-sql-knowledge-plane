import { test as base, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ResolveGraph flagship suite. Every test runs in all 8 projects
// (320, 390, 768, 1440 widths x light and dark themes) and fails on any
// console error, page error, or horizontal overflow it observes.

export interface FlagshipOptions {
  theme: "light" | "dark";
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, "screenshots");
const ARCH_CARD_OUT = process.env.ARCH_CARD_OUT ?? path.join(HERE, "..", "docs", "architecture-card.png");

// Titles are the canonical labels from profiles/*.json. Ticket keys differ by
// mode (live seed AF-2044, static demo AFR-1041), so each profile accepts its
// own two prefixes and nothing else.
const PROFILES = [
  { id: "afresh-supply-chain-sql", title: "Fresh Grocery Supply Chain", key: /\b(?:AF|AFR)-\d+/ },
  { id: "circana-ai-skills-desk", title: "Enterprise AI Skills Desk", key: /\b(?:CI|CIR)-\d+/ },
  { id: "15five-ai-support-ops", title: "HR SaaS AI Support Ops", key: /\b(?:FF|FIV)-\d+/ },
  { id: "linear-async-support", title: "Async Developer Product Support", key: /\b(?:LN|LIN)-\d+/ },
] as const;

const VIEWS = ["triage", "sql", "ops", "knowledge", "architecture"] as const;

/**
 * A console error the test deliberately provokes. Each registration absorbs
 * exactly `times` matching messages; anything else still fails the test.
 */
interface ExpectedConsoleError {
  status: number;
  path: string;
  times?: number;
}

interface ConsoleLog {
  errors: string[];
  expected: Array<Required<ExpectedConsoleError>>;
}

const test = base.extend<
  FlagshipOptions & { consoleLog: ConsoleLog; errors: string[]; expectConsoleError: (e: ExpectedConsoleError) => void }
>({
  theme: ["light", { option: true }],
  consoleLog: async ({ page, theme }, use) => {
    const log: ConsoleLog = { errors: [], expected: [] };
    const { errors, expected } = log;
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      const url = msg.location().url ?? "";
      // Chromium logs every non-2xx fetch as "Failed to load resource: the
      // server responded with a status of N". Only absorb the exact status on
      // the exact endpoint the test registered, and only as many times as asked.
      const hit = expected.find(
        (e) => e.times > 0 && text.includes(`status of ${e.status}`) && (url.includes(e.path) || text.includes(e.path)),
      );
      if (hit) {
        hit.times -= 1;
        return;
      }
      errors.push(`console: ${text}${url ? ` (${url})` : ""}`);
    });
    page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
    await page.addInitScript((t) => {
      try {
        localStorage.setItem("rg-theme", t);
      } catch {
        /* ignore */
      }
    }, theme);
    await use(log);
    expect(errors, "console and page errors").toEqual([]);
  },
  errors: async ({ consoleLog }, use) => {
    await use(consoleLog.errors);
  },
  expectConsoleError: async ({ consoleLog }, use) => {
    await use((e) => consoleLog.expected.push({ times: 1, ...e }));
  },
});

/** Sequence number shown as "Audit receipt #N" on the receipt card. */
async function receiptSeq(page: Page): Promise<number> {
  const text = (await page.getByTestId("receipt-card").textContent()) ?? "";
  const m = /#(\d+)/.exec(text);
  return m ? Number(m[1]) : Number.NaN;
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) <= 390;

async function open(page: Page, query = "") {
  await page.goto(`/?${query}`);
  await expect(page.getByTestId("workspace-rail")).toBeVisible();
  await expect(page.getByTestId("profile-title")).not.toBeEmpty();
}

async function gotoView(page: Page, view: (typeof VIEWS)[number]) {
  await page.getByTestId(`tab-${view}`).click();
  await expect(page.getByTestId(`panel-${view}`)).toBeVisible();
}

async function expectNoOverflow(page: Page, label: string) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `horizontal overflow on ${label}`).toBeLessThanOrEqual(clientWidth);
}

/** Every visible control must be at least 44x44 CSS px on phone widths. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="button"], [role="checkbox"], [role="combobox"], [role="switch"]';
    const out: string[] = [];
    document.querySelectorAll<HTMLElement | SVGElement>(sel).forEach((el) => {
      if (el.closest("[hidden]") || el.closest(".sr-only")) return;
      // Headless primitives keep a visually hidden native input for form submission.
      if (el.tagName === "INPUT" && (el.getAttribute("aria-hidden") === "true" || (el as HTMLElement).tabIndex < 0)) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none") return;
      if (r.width < 44 || r.height < 44) {
        const name = el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName;
        out.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    });
    return out;
  });
}

/** WCAG 2.2 AA text contrast over every visible text node, resolved to sRGB via canvas. */
async function contrastFailures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const cache = new Map<string, [number, number, number, number]>();
    const rgba = (css: string): [number, number, number, number] => {
      const hit = cache.get(css);
      if (hit) return hit;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      const v: [number, number, number, number] = [d[0]!, d[1]!, d[2]!, d[3]! / 255];
      cache.set(css, v);
      return v;
    };
    const over = (top: [number, number, number, number], under: [number, number, number]): [number, number, number] => [
      top[0] * top[3] + under[0] * (1-top[3]),
      top[1] * top[3] + under[1] * (1-top[3]),
      top[2] * top[3] + under[2] * (1-top[3]),
    ];
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const backdrop = (el: Element): [number, number, number] => {
      const chain: Element[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) chain.push(e);
      let base: [number, number, number] = [255, 255, 255];
      for (const e of chain.reverse()) {
        const bg = rgba(getComputedStyle(e).backgroundColor);
        if (bg[3] > 0) base = over(bg, base);
      }
      return base;
    };
    const fails: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent?.trim()) continue;
      seen.add(el);
      if (el.closest("svg, [hidden], .sr-only, [aria-hidden='true'], button:disabled, option")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) < 1) continue;
      let faded = false;
      for (let e: Element | null = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 1) faded = true;
      if (faded) continue;
      const bg = backdrop(el);
      const fg = over(rgba(cs.color), bg);
      const L1 = lum(fg);
      const L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
      if (ratio + 0.01 < need) fails.push(`${ratio.toFixed(2)} < ${need}: "${n.textContent.trim().slice(0, 40)}"`);
    }
    return fails;
  });
}

// ---------------------------------------------------------------------------

test.describe("ResolveGraph flagship", () => {
  test("every view renders with zero overflow, AA contrast, and saved screenshots", async ({ page, errors, theme }, info) => {
    void errors;
    await open(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const dir = path.join(SHOTS, info.project.name);
    fs.mkdirSync(dir, { recursive: true });
    for (const view of VIEWS) {
      await gotoView(page, view);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(250);
      await expectNoOverflow(page, `${view} ${info.project.name}`);
      const contrast = await contrastFailures(page);
      expect(contrast, `contrast failures on ${view}`).toEqual([]);
      if (isMobile(page)) {
        expect(await smallTargets(page), `touch targets below 44px on ${view}`).toEqual([]);
      }
      await page.screenshot({ path: path.join(dir, `${view}.png`), fullPage: true });
    }
  });

  test("At a glance strip runs each preset's showcase with a plain English takeaway and collapses", async ({ page, errors }) => {
    void errors;
    const SHOWCASE = [
      { id: "afresh-supply-chain-sql", label: "See Store Data Check", panel: "sql", proof: "sql-result", text: "Upstream Data" },
      { id: "circana-ai-skills-desk", label: "See Unsafe Skill Blocked", panel: "knowledge", proof: "lint-result", text: "Blocked" },
      { id: "15five-ai-support-ops", label: "See Private Info Protected", panel: "triage", proof: "ticket-route", text: "Blocked for safety" },
      { id: "linear-async-support", label: "See Developer Question Answered", panel: "triage", proof: "ticket-route", text: "Answered from guide" },
    ] as const;
    for (const s of SHOWCASE) {
      await open(page, `profile=${s.id}&view=architecture`);
      const strip = page.getByTestId("glance");
      await expect(strip).toContainText("What this solves");
      await expect(strip).toContainText("Why Michael Hoang fits this role");
      await expect(page.getByTestId("glance-proof").locator("li")).toHaveCount(3);
      const action = page.getByTestId("glance-action");
      await expect(action).toHaveText(s.label);
      await action.click();
      await expect(page.getByTestId(`panel-${s.panel}`)).toBeVisible();
      await expect(page.getByTestId(s.proof)).toBeVisible();
      await expect(s.panel === "sql" ? page.getByTestId("fault-attribution") : page.getByTestId(s.proof)).toContainText(s.text);
      await expect(page.getByTestId("glance-takeaway")).toContainText("Takeaway:");
      await expectNoOverflow(page, `showcase ${s.id}`);
    }

    const toggle = page.getByTestId("glance-toggle");
    await expect(toggle).toHaveText("Hide summary");
    await toggle.click();
    await expect(toggle).toHaveText("Show summary");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("glance-action")).toBeHidden();
    await page.reload();
    await expect(page.getByTestId("glance-toggle")).toHaveText("Show summary");
    await page.getByTestId("glance-toggle").click();
    await expect(page.getByTestId("glance-action")).toBeVisible();
    if (isMobile(page)) expect(await smallTargets(page), "touch targets in the glance strip").toEqual([]);
  });

  test("theme toggle switches day and night instantly and persists", async ({ page, errors, theme }) => {
    void errors;
    await open(page);
    const other = theme === "light" ? "dark" : "light";
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    expect(await page.evaluate(() => localStorage.getItem("rg-theme"))).toBe(other);
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  });

  test("profile switcher swaps all 4 presets and syncs ?profile= in under a second", async ({ page, errors }) => {
    void errors;
    await open(page);
    for (const p of [...PROFILES.slice(1), PROFILES[0]]) {
      await page.getByTestId("profile-switcher").click();
      const option = page.getByTestId(`profile-option-${p.id}`);
      await expect(option).toBeVisible();
      const t0 = Date.now();
      await option.click();
      await expect(page.getByTestId("profile-title")).toHaveText(p.title);
      await expect(page.getByTestId("ticket-row").first()).toContainText(p.key);
      expect(Date.now()-t0, `switch to ${p.id} (ms)`).toBeLessThan(1000);
      await expect(page).toHaveURL(new RegExp(`profile=${p.id}`));
      await expectNoOverflow(page, `profile ${p.id}`);
    }
    // Deep link loads the preset directly.
    await page.goto("/?profile=linear-async-support&view=sql");
    await expect(page.getByTestId("profile-title")).toHaveText("Async Developer Product Support");
    await expect(page.getByTestId("panel-sql")).toBeVisible();
  });

  test("SQL lab runs a read only query and deterministically rejects DROP TABLE", async ({ page, errors, expectConsoleError }) => {
    void errors;
    await open(page, "profile=afresh-supply-chain-sql&view=sql");
    await expect(page.getByTestId("sql-editor")).toHaveValue(/^WITH /);
    await page.getByTestId("run-sql").click();
    await expect(page.getByTestId("sql-result")).toBeVisible();
    expect(Number(await page.getByTestId("sql-row-count").textContent())).toBeGreaterThan(0);
    await expect(page.getByTestId("fault-attribution")).toContainText("Upstream Data");

    // Live preset id is orphan_rows, the static engine calls it orphan.
    await page.locator('[data-testid="preset-orphan"], [data-testid="preset-orphan_rows"]').click();
    await page.getByTestId("run-sql").click();
    await expect(page.getByTestId("sql-result")).toBeVisible();
    expect(Number(await page.getByTestId("sql-row-count").textContent())).toBeGreaterThan(0);

    // The live AST sandbox answers DROP TABLE with HTTP 400 by design, and
    // Chromium logs that response as a console error. Absorb exactly that one.
    expectConsoleError({ status: 400, path: "/api/sql/query" });
    await page.getByTestId("test-write-block").click();
    const blocked = page.getByTestId("sql-blocked");
    await expect(blocked).toBeVisible();
    await expect(blocked).toContainText("HTTP 400");
    await expect(blocked).toContainText("DROP");
    await expect(page.getByTestId("sql-editor")).toHaveValue("DROP TABLE tickets;");
    await expectNoOverflow(page, "sql lab with results");
  });

  test("human approval desk mints a SHA-256 receipt and verifies the chain", async ({ page, errors }) => {
    void errors;
    await open(page, "profile=afresh-supply-chain-sql&view=triage");
    await page.getByTestId("ticket-row").nth(1).click();
    await expect(page.getByTestId("step-5")).toBeVisible();
    await expect(page.getByTestId("coverage-bar")).toBeVisible();
    await page.getByTestId("approve-receipt").click();
    const hash = page.getByTestId("receipt-hash");
    await expect(hash).toHaveText(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId("chain-badge")).toContainText("Chain verified");
    const seq1 = await receiptSeq(page);
    expect(seq1, "receipt #N on decision 1").toBeGreaterThan(0);

    await page.getByTestId("ticket-row").nth(2).click();
    await page.getByTestId("reject").click();
    // The live backend starts with seeded receipts and parallel workers append
    // to the same chain, so only strict growth is deterministic.
    await expect.poll(() => receiptSeq(page)).toBeGreaterThan(seq1);
    await expect(page.getByTestId("chain-badge")).toContainText("Chain verified");
  });

  test("knowledge factory linter rejects an unsafe skill and passes after the fix", async ({ page, errors }) => {
    void errors;
    await open(page, "profile=circana-ai-skills-desk&view=knowledge");
    await page.getByTestId("run-lint").click();
    const result = page.getByTestId("lint-result");
    await expect(result).toHaveAttribute("data-passed", "false");
    await expect(page.getByTestId("lint-errors")).toContainText("Owner");
    await expect(page.getByTestId("lint-errors")).toContainText("Prompt injection");
    await expect(page.getByTestId("lint-errors")).toContainText("Secret");

    await page.getByTestId("lint-fix").click();
    await expect(result).toHaveAttribute("data-passed", "true");
    await expect(page.getByTestId("skill-registry")).toContainText("bulk-chat-exporter");

    await page.getByTestId("promote-kb").click();
    await expect(page.getByTestId("promote-result")).toContainText("Receipt");
  });

  test("eval scorecard drawer shows 56/56 and a 0.00 leak rate", async ({ page, errors }) => {
    void errors;
    await open(page);
    await page.getByTestId("open-lab").click();
    await expect(page.getByTestId("lab-panel")).toBeVisible();
    await page.getByTestId("open-evals").click();
    const drawer = page.getByTestId("eval-drawer");
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("eval-pass")).toHaveText("56/56");
    await expect(page.getByTestId("eval-leak")).toHaveText("0.00");
    await expect(drawer).toContainText("Brier Skill Score");
    await expect(drawer).toContainText("Wilson 95% CI");
    expect(await contrastFailures(page), "contrast inside eval drawer").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    await page.getByTestId("open-lab").click();
    await page.getByTestId("open-tour").click();
    await expect(page.getByTestId("tour-drawer")).toContainText("90 second guided tour");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tour-drawer")).toBeHidden();
  });

  test("Lab & Evals popover holds connection mode, seed, reset, and the shortcut hint", async ({ page, errors }) => {
    void errors;
    await open(page);
    const trigger = page.getByTestId("open-lab");
    await expect(trigger).toHaveAccessibleName("Lab & Evals");
    await trigger.click();
    const panel = page.getByTestId("lab-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("api-mode")).toHaveText(/^(Live API|Browser Sandbox)$/);
    await expect(panel).toContainText("20261207");
    await expect(page.getByTestId("lab-eval-score")).toHaveText("56/56");
    await expect(page.getByTestId("reset-demo")).toBeEnabled();
    await expect(page.getByTestId("shortcut-hint")).toContainText("Next or previous ticket");
    await expectNoOverflow(page, "lab popover");
    expect(await contrastFailures(page), "contrast inside lab popover").toEqual([]);
    if (isMobile(page)) expect(await smallTargets(page), "touch targets in lab popover").toEqual([]);
    // No demo chrome or boilerplate footer outside the popover.
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(page.getByText(/Static preview|Synthetic data only/)).toHaveCount(0);
    await expect(page.getByTestId("profile-archetype")).toHaveCount(0);
  });

  test("inline SQL workbench proves a ticket root cause without leaving the desk", async ({ page, errors, expectConsoleError }) => {
    void errors;
    await open(page, "profile=afresh-supply-chain-sql&view=triage");
    await page.getByTestId("ticket-row").nth(1).click();
    await expect(page.getByTestId("step-5")).toBeVisible();
    const inspect = page.getByTestId("inspect-sql");
    await expect(inspect).toHaveAttribute("aria-expanded", "false");
    await inspect.click();
    await expect(inspect).toHaveAttribute("aria-expanded", "true");
    const editor = page.getByTestId("inline-sql-editor");
    await expect(editor).toHaveValue(/^\s*(WITH|SELECT)\b/i);
    // Cmd/Ctrl+Enter runs through the same read only runner as the SQL Lab.
    await editor.focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByTestId("inline-sql-result")).toBeVisible();
    expect(Number(await page.getByTestId("inline-sql-row-count").textContent())).toBeGreaterThanOrEqual(0);
    await expectNoOverflow(page, "inline sql with results");

    expectConsoleError({ status: 400, path: "/api/sql/query" });
    await editor.fill("DROP TABLE tickets;");
    await page.getByTestId("inline-run-sql").click();
    const blocked = page.getByTestId("inline-sql-blocked");
    await expect(blocked).toBeVisible();
    await expect(blocked).toContainText("HTTP 400");
    await expect(blocked).toContainText("DROP");
    if (isMobile(page)) expect(await smallTargets(page), "touch targets with inline sql").toEqual([]);
  });

  test("test ticket drawer runs custom tickets through the five step engine and mints a receipt", async ({ page, errors }) => {
    void errors;
    await open(page, "profile=afresh-supply-chain-sql&view=triage");
    await page.getByTestId("open-test-ticket").click();
    const drawer = page.getByTestId("test-ticket-drawer");
    await expect(drawer).toBeVisible();

    const cases = [
      { snippet: "injection", route: "Blocked for safety", step1: "stop" },
      { snippet: "pii", route: "Blocked for safety", step1: "stop" },
      { snippet: "vague", route: "Needs more detail", step1: "pass" },
    ] as const;
    for (const c of cases) {
      await page.getByTestId(`snippet-${c.snippet}`).click();
      await page.getByTestId("run-test-ticket").click();
      await expect(page.getByTestId("test-route")).toHaveText(c.route);
      await expect(page.getByTestId("test-step-1")).toHaveAttribute("data-status", c.step1);
      await expect(page.getByTestId("test-step-5")).toBeVisible();
    }

    // Free text works too, and approval records a hash chained receipt.
    await page.getByTestId("test-subject").fill("Numbers look wrong");
    await page.getByTestId("test-body").fill("The numbers look wrong again. Please check.");
    await page.getByTestId("run-test-ticket").click();
    await expect(page.getByTestId("test-route")).toHaveText("Needs more detail");
    await page.getByTestId("test-approve").click();
    await expect(page.getByTestId("test-receipt-hash")).toHaveText(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId("test-chain-badge")).toContainText("Chain verified");
    await expectNoOverflow(page, "test ticket drawer");
    expect(await contrastFailures(page), "contrast inside test ticket drawer").toEqual([]);
    if (isMobile(page)) expect(await smallTargets(page), "touch targets in test ticket drawer").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("operator copy and export actions confirm instantly", async ({ page, errors }) => {
    void errors;
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, "profile=afresh-supply-chain-sql&view=triage");
    await page.getByTestId("ticket-row").nth(1).click();
    await expect(page.getByTestId("step-5")).toBeVisible();
    const key = (await page.getByTestId("ticket-row").nth(1).locator(".hash").textContent())!.trim();
    const clip = () => page.evaluate(() => navigator.clipboard.readText());

    await page.getByTestId("copy-reply").click();
    await expect(page.getByTestId("copy-reply")).toHaveText("Copied");
    expect(await clip()).toBe(await page.getByTestId("draft-reply").inputValue());

    await page.getByTestId("copy-slack").click();
    await expect(page.getByTestId("copy-slack")).toHaveText("Copied");
    const slack = await clip();
    expect(slack).toContain(`*${key}*`);
    expect(slack).toMatch(/Route: \w+/);
    expect(slack).toContain("Root cause layer:");
    expect(slack).toContain("Draft:");

    await page.getByTestId("inspect-sql").click();
    await page.getByTestId("inline-copy-sql").click();
    await expect(page.getByTestId("inline-copy-sql")).toHaveText("Copied");
    expect(await clip()).toBe(await page.getByTestId("inline-sql-editor").inputValue());

    await page.getByTestId("approve-receipt").click();
    const hash = (await page.getByTestId("receipt-hash").textContent())!;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-receipt").click()]);
    expect(download.suggestedFilename()).toMatch(/^resolvegraph-receipt-\d+-[0-9a-f]{8}\.json$/);
    const doc = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
    expect(doc.receipt.receipt_hash).toBe(hash);
    expect(doc.ticket).toBe(key);
    expect(doc.decision).toBe("approve");

    await gotoView(page, "sql");
    await expect(page.getByTestId("sql-editor")).toHaveValue(/^WITH /);
    await page.getByTestId("copy-sql").click();
    await expect(page.getByTestId("copy-sql")).toHaveText("Copied");
    expect(await clip()).toBe(await page.getByTestId("sql-editor").inputValue());
  });

  test("keyboard: j and k walk the queue, slash focuses search, Ctrl+Enter runs SQL, ? opens Lab", async ({ page, errors }) => {
    void errors;
    await open(page, "profile=afresh-supply-chain-sql&view=triage");
    const rows = page.getByTestId("ticket-row");
    await expect(rows.first()).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("j");
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("j");
    await expect(rows.nth(2)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("k");
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");

    await page.keyboard.press("/");
    await expect(page.getByTestId("ticket-search")).toBeFocused();
    // Typing j inside the search box filters instead of navigating.
    await page.keyboard.type("j");
    await expect(page.getByTestId("ticket-search")).toHaveValue("j");
    await page.getByTestId("ticket-search").fill("");
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Escape");

    await page.keyboard.press("?");
    await expect(page.getByTestId("lab-panel")).toBeVisible();
    await page.keyboard.press("Escape");

    await gotoView(page, "sql");
    await page.getByTestId("sql-editor").focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByTestId("sql-result")).toBeVisible();
  });

  test("architecture graph inspects nodes and downloads a standalone SVG", async ({ page, errors }) => {
    void errors;
    await open(page, "view=architecture");
    await expect(page.locator("#architecture-showcase-card")).toBeVisible();
    await page.getByTestId("arch-node-sql").click();
    await expect(page.getByTestId("arch-inspector-title")).toHaveText("Read only SQL lab");
    await page.getByTestId("arch-node-ledger").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("arch-inspector-title")).toHaveText("SHA-256 receipts");
    await expect(page.getByTestId("proof-badges")).toContainText("56/56 golden evals");

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-svg").click()]);
    expect(download.suggestedFilename()).toBe("resolvegraph-architecture.svg");
    const file = await download.path();
    const svg = fs.readFileSync(file, "utf8");
    expect(svg.startsWith("<?xml")).toBe(true);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("var(--");
    await expectNoOverflow(page, "architecture");
  });

  test("captures the 1440x900 architecture showcase card", async ({ page, errors, theme }, info) => {
    void errors;
    test.skip(!info.project.name.startsWith("desktop-1440"), "card capture runs on the 1440 projects only");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?capture=architecture&profile=afresh-supply-chain-sql");
    const card = page.locator("#architecture-showcase-card");
    await expect(card).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const box = await card.boundingBox();
    expect(Math.round(box!.width)).toBe(1440);
    expect(Math.round(box!.height)).toBe(900);
    const out = theme === "light" ? ARCH_CARD_OUT : path.join(SHOTS, info.project.name, "architecture-card-dark.png");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await card.screenshot({ path: out });
    expect(fs.statSync(out).size).toBeGreaterThan(20_000);
  });
});
