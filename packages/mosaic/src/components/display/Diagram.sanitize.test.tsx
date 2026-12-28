/**
 * Diagram security path against the REAL Mermaid library (12.x) and the REAL DOMPurify.
 *
 * What runs for real: `mermaid.initialize` with the config the Diagram builds, `mermaid.parse`
 * (Mermaid's parser and its `%%{init}%%` directive handling, including its secure-key filter),
 * and the Diagram's own DOMPurify pass (`sanitizeDiagramSvg`) over the SVG before insertion.
 *
 * What is stubbed, and why: `mermaid.render`. Under jsdom, Mermaid 12's `render` never settles
 * (it needs SVG layout jsdom does not have), so a test awaiting it times out. The stub first runs
 * the REAL `mermaid.parse` on the source it is handed (a parse error therefore surfaces Mermaid's
 * own message), then returns a WORST-CASE SVG: every hostile label copied back RAW, unencoded,
 * as an HTML label, plus a `javascript:` link and an inline handler — as if Mermaid's own label
 * encoding had failed. The proof is that the Diagram's DOMPurify pass alone leaves no live markup.
 *
 * Limit of the proof: jsdom never executes `<script>` elements nor image `onerror` handlers, so
 * no test here can OBSERVE a payload not running. What is proven is structural: after the Diagram
 * inserts the SVG, no `<script>` element, no `on*` attribute and no `javascript:` URL remains in
 * the DOM. Mermaid's own label encoding under `securityLevel: "strict"` is NOT exercised here
 * (it lives in `render`); the lock on `securityLevel` itself is proven through `mermaid.parse`.
 */
import { cleanup, render, screen } from "@testing-library/react";
import mermaid from "mermaid";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Diagram } from "./Diagram";
import { DIAGRAM_LOCKED_KEYS, mermaidConfig } from "./Diagram.logic";

const XSS_FLAG = "__mosaicDiagramXss";

// Every injection a model could put in a diagram source: raw HTML in labels (script, an event
// handler, a javascript: link), a `click ... href` to javascript:, a `click ... call` callback,
// and a directive trying to switch Mermaid to "loose" and to relax its sanitiser.
const HOSTILE = [
  '%%{init: {"securityLevel": "loose", "dompurifyConfig": {"ADD_TAGS": ["script"], "ADD_ATTR": ["onerror"]}}}%%',
  "flowchart TD",
  `  A["<img src=x onerror=globalThis.${XSS_FLAG}=1>Order"] --> B["<script>globalThis.${XSS_FLAG}=2</script>Ship"]`,
  `  B --> C["<a href='javascript:globalThis.${XSS_FLAG}=3'>Track</a>"]`,
  `  click A href "javascript:globalThis.${XSS_FLAG}=4"`,
  "  click C call globalThis.alert(5)",
].join("\n");

const LABELS = [
  `<img src=x onerror=globalThis.${XSS_FLAG}=1>Order`,
  `<script>globalThis.${XSS_FLAG}=2</script>Ship`,
  `<a href='javascript:globalThis.${XSS_FLAG}=3'>Track</a>`,
];

/** What a Mermaid that failed to encode its labels would return: every hostile label RAW. */
function worstCaseSvg(id: string): string {
  const nodes = LABELS.map(
    (label, i) =>
      `<g class="node" id="${id}-n${i}" onclick="globalThis.${XSS_FLAG}=6">` +
      `<foreignObject width="80" height="20"><div xmlns="http://www.w3.org/1999/xhtml">${label}</div></foreignObject></g>`,
  ).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="${id}">`,
    nodes,
    `<a href="javascript:globalThis.${XSS_FLAG}=4" xlink:href="javascript:globalThis.${XSS_FLAG}=4"><text>link</text></a>`,
    `<script>globalThis.${XSS_FLAG}=7</script>`,
    "</svg>",
  ].join("");
}

const handed: { id: string; text: string }[] = [];
let renderSpy: { mockRestore: () => void };

beforeAll(() => {
  renderSpy = vi.spyOn(mermaid, "render").mockImplementation(async (id: string, text: string) => {
    handed.push({ id, text });
    const parsed = await mermaid.parse(text);
    return {
      svg: worstCaseSvg(id),
      diagramType: parsed.diagramType,
    } as Awaited<ReturnType<typeof mermaid.render>>;
  });
});

afterAll(() => {
  renderSpy.mockRestore();
});

afterEach(() => {
  cleanup();
  handed.length = 0;
});

function assertNoLiveMarkup(root: Element) {
  expect(root.querySelectorAll("script")).toHaveLength(0);
  for (const el of root.querySelectorAll("*")) {
    for (const attr of el.getAttributeNames()) {
      const value = (el.getAttribute(attr) ?? "").trim().toLowerCase();
      expect(attr.toLowerCase().startsWith("on"), `${el.tagName} ${attr}`).toBe(false);
      expect(value.startsWith("javascript:"), `${el.tagName} ${attr}=${value}`).toBe(false);
    }
  }
}

describe("Diagram — hostile labels reach the DOM as inert text (real DOMPurify pass)", () => {
  it("the hostile source is handed to Mermaid verbatim, with a strict config, and parses", async () => {
    render(<Diagram source={HOSTILE} title="Hostile" />);
    await screen.findByRole("img", { name: "Hostile" });
    expect(handed).toHaveLength(1);
    expect(handed[0]?.text).toBe(HOSTILE);
    // the config the Diagram handed to the real `mermaid.initialize`
    const site = mermaid.mermaidAPI.getSiteConfig();
    expect(site.securityLevel).toBe("strict");
    expect(site.secure).toEqual(expect.arrayContaining(DIAGRAM_LOCKED_KEYS));
    expect(site.dompurifyConfig).toBeUndefined();
  });

  it("a worst-case SVG with raw hostile labels leaves no script, no handler, no javascript: URL", async () => {
    render(<Diagram source={HOSTILE} title="Hostile" />);
    const img = await screen.findByRole("img", { name: "Hostile" });
    expect(img.querySelector("svg")).not.toBeNull();
    // positive control: the labels themselves survive, as text
    expect(img.textContent).toContain("Order");
    expect(img.textContent).toContain("Ship");
    expect(img.textContent).toContain("Track");
    assertNoLiveMarkup(img);
    expect(img.querySelectorAll("img[onerror], [onclick]")).toHaveLength(0);
  });

  it("a real Mermaid syntax error renders the error state with Mermaid's own message", async () => {
    render(<Diagram source={"flowchart TD\n  A -->"} title="Broken" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(0);
    expect(alert.textContent).toMatch(/error/i);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });
});

describe("Diagram — an %%{init}%% directive cannot relax the lock (real mermaid.parse)", () => {
  const BEACON = ".node rect{fill:url(https://beacon.invalid/x)}";
  const PROBE = [
    `%%{init: {"securityLevel": "loose", "dompurifyConfig": {"ADD_TAGS": ["script"]}, "themeCSS": "${BEACON}", "fontSize": 21}}%%`,
    "flowchart TD",
    "  A --> B",
  ].join("\n");

  it("with the Diagram's config: securityLevel stays strict, dompurifyConfig and themeCSS are dropped", async () => {
    mermaid.initialize(mermaidConfig("light", () => "", mermaid.mermaidAPI.defaultConfig.secure));
    const result = await mermaid.parse(PROBE);
    expect(result.diagramType).toMatch(/flowchart/);
    const current = mermaid.mermaidAPI.getConfig();
    // positive control: the directive was read and a non-locked key was applied
    expect(current.fontSize).toBe(21);
    expect(current.securityLevel).toBe("strict");
    expect(current.dompurifyConfig).toBeUndefined();
    expect(current.themeCSS).not.toBe(BEACON);
    expect(result.config.securityLevel).toBeUndefined();
    expect(result.config.dompurifyConfig).toBeUndefined();
    expect(result.config.themeCSS).toBeUndefined();
  });

  it("control: with Mermaid's default secure list only, the same directive DOES set themeCSS", async () => {
    mermaid.initialize({
      ...mermaidConfig("light", () => "", mermaid.mermaidAPI.defaultConfig.secure),
      secure: [...(mermaid.mermaidAPI.defaultConfig.secure ?? [])],
    });
    await mermaid.parse(PROBE);
    const current = mermaid.mermaidAPI.getConfig();
    expect(current.fontSize).toBe(21);
    expect(current.securityLevel).toBe("strict");
    expect(current.themeCSS).toBe(BEACON);
  });
});

/*
 * The four other routes a source has into Mermaid's config. Each hostile value travels beside a
 * harmless key (the positive control): the control applied proves the route was read, so a
 * "blocked" reading cannot come from a route that was never parsed. Observed as above: real
 * `mermaid.parse` under the Diagram's `mermaidConfig`, then `getConfig()` and `parse().config`.
 * Limit: as above, jsdom cannot run Mermaid's `render`, so the drawn SVG is not observed; what is
 * proven is that the hostile value reaches neither the live config nor the parsed config.
 */
describe("Diagram — the lock holds on front matter, %%{initialize}%%, themeVariables and fontFamily (real mermaid.parse)", () => {
  /** Parses `source` under the Diagram's own config; returns the live config and the parsed one. */
  async function parseUnderDiagramConfig(source: string) {
    mermaid.initialize(mermaidConfig("light", () => "", mermaid.mermaidAPI.defaultConfig.secure));
    const result = await mermaid.parse(source);
    expect(result.diagramType).toMatch(/flowchart/);
    return { current: mermaid.mermaidAPI.getConfig(), parsed: result.config };
  }

  it("P1 YAML front matter: themeCSS is dropped and securityLevel stays strict (DIAGRAM_LOCKED_KEYS)", async () => {
    const beacon = "svg{background:url(https://beacon.invalid/fm)}";
    const source = [
      "---",
      "config:",
      `  themeCSS: "${beacon}"`,
      "  securityLevel: loose",
      "  fontSize: 23",
      "---",
      "flowchart TD",
      "  A --> B",
    ].join("\n");
    const { current, parsed } = await parseUnderDiagramConfig(source);
    // positive control: the front matter was read and a non-locked key was applied
    expect(current.fontSize).toBe(23);
    expect(current.securityLevel).toBe("strict");
    expect(current.themeCSS).not.toBe(beacon);
    expect(parsed.securityLevel).toBeUndefined();
    expect(parsed.themeCSS).toBeUndefined();
    expect(JSON.stringify(current)).not.toContain("beacon.invalid/fm");
  });

  it("P2 %%{initialize}%% (the alias of init): themeCSS is dropped and securityLevel stays strict (DIAGRAM_LOCKED_KEYS)", async () => {
    const beacon = "svg{background:url(https://beacon.invalid/init)}";
    const source = [
      `%%{initialize: {"themeCSS": "${beacon}", "securityLevel": "loose", "fontSize": 24}}%%`,
      "flowchart TD",
      "  A --> B",
    ].join("\n");
    const { current, parsed } = await parseUnderDiagramConfig(source);
    // positive control: the directive was read and a non-locked key was applied
    expect(current.fontSize).toBe(24);
    expect(current.securityLevel).toBe("strict");
    expect(current.themeCSS).not.toBe(beacon);
    expect(parsed.securityLevel).toBeUndefined();
    expect(parsed.themeCSS).toBeUndefined();
    expect(JSON.stringify(current)).not.toContain("beacon.invalid/init");
  });

  // The keys that end up in the diagram's stylesheet, each written the way a source can write it.
  // The values cover the two shapes a CSS payload takes: closing the rule (`}`), and adding a
  // declaration to it. Every case also sets a plain value, refused too: the key is locked, whatever
  // its value, so the result does not depend on Mermaid's own check of the value.
  const beacon = "https://beacon.invalid/style";
  const CLOSES_THE_RULE = `x;}svg{background:url(${beacon})}`;
  const ADDS_A_DECLARATION = `x;background-image:url(${beacon})`;
  const PLAIN = "red";
  const LOCKED_STYLE_KEYS: Record<string, (value: string) => Record<string, unknown>> = {
    "P3 themeVariables.primaryColor": (v) => ({ themeVariables: { primaryColor: v } }),
    "P3 themeVariables.fontFamily": (v) => ({ themeVariables: { fontFamily: v } }),
    "P3 themeVariables inside a diagram section": (v) => ({
      flowchart: { themeVariables: { primaryColor: v } },
    }),
    "P4 fontFamily": (v) => ({ fontFamily: v }),
    "P4 altFontFamily": (v) => ({ altFontFamily: v }),
  };
  const WRITTEN_AS: Record<string, (config: Record<string, unknown>) => string> = {
    directive: (config) => `%%{init: ${JSON.stringify(config)}}%%\nflowchart TD\n  A --> B`,
    // JSON is YAML: one line of it is a valid front matter value.
    "front matter": (config) =>
      `---\nconfig: ${JSON.stringify(config)}\n---\nflowchart TD\n  A --> B`,
  };

  for (const [form, write] of Object.entries(WRITTEN_AS)) {
    for (const [name, set] of Object.entries(LOCKED_STYLE_KEYS)) {
      it.each([CLOSES_THE_RULE, ADDS_A_DECLARATION, PLAIN])(
        `${name} in a ${form} never applies, fontSize beside it does: %s`,
        async (value) => {
          const own = mermaidConfig("light");
          const { current, parsed } = await parseUnderDiagramConfig(
            write({ ...set(value), fontSize: 26 }),
          );
          // positive control: the source's config was read and a non-locked key was applied
          expect(current.fontSize).toBe(26);
          // the Diagram's own colours and font are the ones in force
          expect(current.themeVariables).toMatchObject(own.themeVariables);
          expect(current.fontFamily).toBe(own.fontFamily);
          expect(current.altFontFamily).toBeUndefined();
          expect(current.flowchart).not.toHaveProperty("themeVariables");
          expect(JSON.stringify([current, parsed])).not.toContain(beacon);
        },
      );
    }
  }
});
