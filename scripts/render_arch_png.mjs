#!/usr/bin/env node
// Render docs/architecture.svg and docs/architecture-dark.svg to the README
// PNGs at 2x (760 css px, 1520 px wide) with the app's self-hosted fonts.
//   node scripts/render_arch_png.mjs   (needs e2e/ and frontend/ npm installs)
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(pathToFileURL(join(ROOT, "e2e/node_modules/playwright/index.mjs")).href);
const fontDir = join(ROOT, "frontend/node_modules");
const face = (family, file, style = "normal", weight = "200 800") =>
  `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${readFileSync(join(fontDir, file)).toString("base64")}) format('woff2');font-style:${style};font-weight:${weight};}`;
const css = [
  face("Newsreader Variable", "@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2"),
  face("Newsreader Variable", "@fontsource-variable/newsreader/files/newsreader-latin-opsz-italic.woff2", "italic"),
  face("Libre Franklin Variable", "@fontsource-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2", "normal", "100 900"),
  face("IBM Plex Mono", "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2", "normal", "400"),
].join("");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 760, height: 540 }, deviceScaleFactor: 2 });
for (const [svg, png] of [["architecture.svg", "arch-light.png"], ["architecture-dark.svg", "arch-dark.png"]]) {
  const body = readFileSync(join(ROOT, "docs", svg), "utf8");
  await page.setContent(`<!doctype html><html><head><style>${css}html,body{margin:0}svg{display:block}</style></head><body>${body}</body></html>`);
  const loaded = await page.evaluate(async () => {
    await Promise.all(["Newsreader Variable", "Libre Franklin Variable", "IBM Plex Mono"].map((f) => document.fonts.load(`14px '${f}'`)));
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
  });
  if (loaded.length < 3) throw new Error(`fonts did not load: ${loaded.join(", ")}`);
  await page.waitForTimeout(150);
  const out = join(ROOT, "docs", png);
  await page.locator("svg").screenshot({ path: out });
  console.log(`wrote docs/${png} (${Math.round(statSync(out).size / 1024)} KB)`);
}
await browser.close();
