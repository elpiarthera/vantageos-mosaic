#!/usr/bin/env node
/**
 * config-view-smoke: runs the BUILT single file (dist/config-view.html) in a real Chromium, inside a
 * sandboxed iframe, against a minimal host that speaks the MCP Apps bridge (ui/initialize,
 * tool-input, tool-result, tools/call). Two runs: a host that sends no theme (light), and a host that
 * sends the dark theme. Each proves, on the artefact and not on its sources:
 *   - the handshake completes and the first view renders from the initial tool result;
 *   - the list shows formatted FR cells; axe-core (WCAG A/AA) reports 0 violations on the list and on
 *     the detail, and its color-contrast rule measured text and left none undecided;
 *   - the table frame scrolls sideways and the header cells are sticky, read from the computed style:
 *     what the browser's cascade gives, specificity and shorthands included, which jsdom ignores;
 *   - a row action reaches the host as a tools/call with the arguments resolved from the row;
 *   - the returned detail renders, and Back returns to the list.
 *
 * Then each MUTATION below is applied to the rendered view: the check it names must fail. A check
 * that stays green on its mutation fails this script.
 *
 * Needs: the build (dist/config-view.html), a Playwright Chromium (CHROMIUM_PATH to point at one),
 * Node >= 22.6 for --experimental-strip-types (the fixtures are TypeScript):
 *   node --experimental-strip-types scripts/config-view-smoke.mjs
 * Exit 0 = every assertion held; exit 1 = one failed (named); a crash is a failure too.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(PKG, "package.json"));
const { chromium } = require("@playwright/test");
const axeSrc = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const F = await import(resolve(PKG, "src/view-config/fixtures.ts"));
const html = readFileSync(resolve(PKG, "dist/config-view.html"), "utf8");
const listResult = {
  content: [{ type: "text", text: "md" }],
  structuredContent: F.LIST_PAYLOAD,
  _meta: { viewConfig: F.LIST_CONFIG, locale: "fr" },
};
const detailResult = {
  content: [{ type: "text", text: "md" }],
  structuredContent: F.DETAIL_PAYLOAD,
  _meta: { viewConfig: F.DETAIL_CONFIG, locale: "fr" },
};
const hostPage = (
  theme,
) => `<!doctype html><body><iframe id="f" sandbox="allow-scripts" style="width:1280px;height:700px"></iframe>
<script>
window.__log = [];
const f = document.getElementById("f");
f.srcdoc = ${JSON.stringify(html).replaceAll("</", "<\\/")};
const send = (m) => f.contentWindow.postMessage({ jsonrpc: "2.0", ...m }, "*");
window.addEventListener("message", (e) => {
  if (e.source !== f.contentWindow) return;
  const m = e.data; window.__log.push(m.method || ("resp" + m.id));
  if (m.method === "ui/initialize") {
    send({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "h", version: "1" }, hostCapabilities: { serverTools: {} }, hostContext: ${JSON.stringify({ locale: "fr-FR", theme })} } });
  } else if (m.method === "ui/notifications/initialized") {
    send({ method: "ui/notifications/tool-input", params: { arguments: { q: "dupont" } } });
    send({ method: "ui/notifications/tool-result", params: ${JSON.stringify(listResult)} });
  } else if (m.method === "tools/call") {
    window.__call = m.params;
    send({ id: m.id, result: ${JSON.stringify(detailResult)} });
  }
});
</script></body>`;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const FRAME_SCROLLS = "the table frame computes overflow-x auto";
const HEADER_STICKS = "every header cell computes position sticky";
const LIST_CONTRAST = "color-contrast measured on the list, none failed or undecided";

/** One rule each, appended to the rendered view. `reds` is the check that must fail on it. */
const MUTATIONS = [
  {
    name: "a dark token with too little contrast",
    css: '[data-theme="dark"] { --mosaic-color-foreground: oklch(0.35 0 0); }',
    reds: LIST_CONTRAST,
  },
  {
    name: "a more specific rule sets overflow-x back to visible",
    css: ".mosaic-list .mosaic-table-frame { overflow-x: visible; }",
    reds: FRAME_SCROLLS,
  },
  {
    name: "the overflow shorthand overrides overflow-x",
    css: ".mosaic-table-frame { overflow: hidden; }",
    reds: FRAME_SCROLLS,
  },
  {
    name: "a more specific rule makes the header static",
    css: "table th { position: static; }",
    reds: HEADER_STICKS,
  },
];

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);

/** The view, rendered by a host that sends `theme` (undefined: the host sends none). */
async function openView(theme) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setContent(hostPage(theme));
  const fr = await (await page.waitForSelector("#f")).contentFrame();
  try {
    await fr.waitForSelector("h2", { timeout: 8000 });
  } catch (e) {
    const log = JSON.stringify(await page.evaluate(() => window.__log));
    throw new Error(
      `no heading rendered. Host log ${log}. Body ${(await fr.content()).slice(-600)}`,
    );
  }
  // The theme is applied when connect() resolves, just after the first render. A theme that never
  // arrives is reported by the "theme reached the document" check, not by this wait.
  await fr
    .waitForFunction((t) => document.documentElement.dataset.theme === t, theme ?? "light", {
      timeout: 8000,
    })
    .catch(() => {});
  // The view's own background is transparent: the host's surface shows through. axe reads one
  // document and takes a transparent page as white, so the surface is stated with the theme's token.
  await fr.addStyleTag({ content: ":root:root { background: var(--mosaic-color-background); }" });
  await fr.evaluate(axeSrc);
  return { page, fr, errors };
}

const runAxe = (fr) =>
  fr.evaluate(async (tags) => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags } });
    // axe leaves a lone symbol undecided ("nonBmp"). The sort arrow is one, hidden from assistive
    // technology and drawn in the header's colour, whose own text is measured.
    const isSymbol = (n) => n.any[0]?.data?.messageKey === "nonBmp";
    const nodes = (results) =>
      results
        .filter((x) => x.id === "color-contrast")
        .flatMap((x) => x.nodes)
        .filter((n) => !isSymbol(n))
        .map((n) => `${n.target}: ${n.any[0]?.message ?? ""}`);
    return {
      violations: r.violations.map((v) => `${v.id}: ${v.nodes.length} nodes`),
      contrast: {
        measured: nodes(r.passes).length,
        failed: nodes(r.violations),
        undecided: nodes(r.incomplete),
      },
    };
  }, AXE_TAGS);

const contrastHolds = ({ contrast }) =>
  contrast.measured > 0 && contrast.failed.length === 0 && contrast.undecided.length === 0;

const readLayout = (fr) =>
  fr.evaluate(() => {
    const frame = document.querySelector("table")?.closest(".mosaic-table-frame");
    return {
      overflowX: frame ? getComputedStyle(frame).overflowX : "no frame around the table",
      headers: [...document.querySelectorAll("th")].map((th) => getComputedStyle(th).position),
    };
  });

const listChecks = (axe, layout) => [
  ["axe: 0 violations on the list", axe.violations.length === 0],
  [LIST_CONTRAST, contrastHolds(axe)],
  [FRAME_SCROLLS, layout.overflowX === "auto"],
  [HEADER_STICKS, layout.headers.length > 0 && layout.headers.every((p) => p === "sticky")],
];

async function journey(label, theme) {
  const { page, fr, errors } = await openView(theme);
  const out = {};
  out.theme = await fr.evaluate(() => document.documentElement.dataset.theme);
  out.h2 = await fr.locator("h2").first().innerText();
  out.cells = await fr.locator("tbody tr").first().innerText();
  out.hostLog = await page.evaluate(() => window.__log);
  out.axeList = await runAxe(fr);
  out.layout = await readLayout(fr);
  await fr
    .getByRole("button", { name: /Situation locative/ })
    .first()
    .click();
  await fr.getByRole("heading", { name: "Copropriété" }).waitFor();
  out.call = await page.evaluate(() => window.__call);
  out.detailDt = await fr.locator("dt").allInnerTexts();
  out.axeDetail = await runAxe(fr);
  await fr.getByRole("button", { name: "Retour" }).click();
  out.backToList = await fr.locator("h2").first().innerText();
  out.pageErrors = errors;
  await page.close();
  const checks = [
    ["the theme reached the document", out.theme === (theme ?? "light")],
    ["list title in FR", out.h2 === "Contrats locataires"],
    [
      "first row formatted (date, money, boolean)",
      /15\/01\/2025/.test(out.cells) && /800,00/.test(out.cells) && /Non/.test(out.cells),
    ],
    [
      "handshake reached the host",
      out.hostLog.includes("ui/initialize") && out.hostLog.includes("ui/notifications/initialized"),
    ],
    ...listChecks(out.axeList, out.layout),
    [
      "row action sent get_rental_situation with lease_id c2",
      out.call?.name === "get_rental_situation" && out.call.arguments.lease_id === "c2",
    ],
    ["detail rendered in FR", out.detailDt.includes("Solde de trésorerie")],
    ["axe: 0 violations on the detail", out.axeDetail.violations.length === 0],
    [
      "color-contrast measured on the detail, none failed or undecided",
      contrastHolds(out.axeDetail),
    ],
    ["Back returns to the list", out.backToList === "Contrats locataires"],
    ["no page error", out.pageErrors.length === 0],
  ];
  return { label, checks, out };
}

/** Applies one mutation to a fresh dark view; holds when it landed and turned its own check red. */
async function bite({ name, css, reds }) {
  const { page, fr } = await openView("dark");
  const landed = await fr.evaluate((text) => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = text;
    return style.sheet?.cssRules.length === 1;
  }, css);
  const axe = await runAxe(fr);
  const layout = await readLayout(fr);
  await page.close();
  const red = listChecks(axe, layout).find(([check]) => check === reds)?.[1] === false;
  return {
    label: "mutation",
    checks: [[`${name} -> "${reds}" fails`, landed && red]],
    out: { landed, axe, layout },
  };
}

let runs;
try {
  runs = await Promise.all([
    journey("light", undefined),
    journey("dark", "dark"),
    ...MUTATIONS.map(bite),
  ]);
} finally {
  await browser.close();
}
let failed = 0;
for (const { label, checks, out } of runs) {
  for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} [${label}] ${name}`);
  if (checks.every(([, ok]) => ok)) continue;
  failed++;
  console.error(`[${label}] ${JSON.stringify(out, null, 1)}`);
}
if (failed > 0) process.exit(1);
