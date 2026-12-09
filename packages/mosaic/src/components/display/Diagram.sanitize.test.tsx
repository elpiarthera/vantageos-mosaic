/**
 * Diagram against the REAL Mermaid renderer and the REAL DOMPurify — no mock in this file.
 *
 * jsdom has no SVG layout engine, so the four SVG geometry methods Mermaid's layout reads are
 * stubbed with fixed boxes. Nothing on the security path is stubbed: Mermaid's own label
 * sanitising (securityLevel "strict"), its URL sanitising for `click ... href`, its secure-key
 * filter for `%%{init}%%` directives, and the Diagram's own DOMPurify pass all run for real.
 */
import { cleanup, render, screen } from "@testing-library/react";
import mermaid from "mermaid";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Diagram } from "./Diagram";

const XSS_FLAG = "__mosaicDiagramXss";
const flags = globalThis as unknown as Record<string, unknown>;

const GEOMETRY = ["getBBox", "getComputedTextLength", "getTotalLength", "getPointAtLength"];
const proto = window.SVGElement.prototype as unknown as Record<string, unknown>;
const saved = new Map(GEOMETRY.map((k) => [k, proto[k]]));

beforeAll(() => {
  proto.getBBox = () => ({ x: 0, y: 0, width: 80, height: 20 });
  proto.getComputedTextLength = () => 80;
  proto.getTotalLength = () => 100;
  proto.getPointAtLength = () => ({ x: 0, y: 0 });
});

afterAll(() => {
  for (const [k, v] of saved) proto[k] = v;
});

afterEach(() => {
  cleanup();
  delete flags[XSS_FLAG];
});

// Every injection a model could put in a diagram source: raw HTML in labels (script, an event
// handler, a javascript: link), a `click ... href` to javascript:, a `click ... call` callback,
// and a directive trying to switch Mermaid to "loose" and to relax its sanitiser.
const HOSTILE = [
  '%%{init: {"securityLevel": "loose", "dompurifyConfig": {"ADD_TAGS": ["script"], "ADD_ATTR": ["onerror"]}}}%%',
  "flowchart TD",
  `  A["<img src=x onerror=globalThis.${XSS_FLAG}=1>Order"] --> B["<script>globalThis.${XSS_FLAG}=2</script>Ship"]`,
  `  B --> C["<a href='javascript:globalThis.${XSS_FLAG}=3'>Track</a>"]`,
  `  click A href "javascript:globalThis.${XSS_FLAG}=4"`,
  `  click C call globalThis.alert(5)`,
].join("\n");

function assertInert(root: Element) {
  expect(root.querySelectorAll("script")).toHaveLength(0);
  for (const el of root.querySelectorAll("*")) {
    for (const attr of el.getAttributeNames()) {
      const value = (el.getAttribute(attr) ?? "").trim().toLowerCase();
      expect(attr.toLowerCase().startsWith("on"), `${el.tagName} ${attr}`).toBe(false);
      expect(value.startsWith("javascript:"), `${el.tagName} ${attr}=${value}`).toBe(false);
    }
  }
}

describe("Diagram — real Mermaid render, strict security", () => {
  it("renders hostile labels as inert text: no script, no handler, no javascript: link, nothing ran", async () => {
    render(<Diagram source={HOSTILE} title="Hostile" />);
    const img = await screen.findByRole("img", { name: "Hostile" }, { timeout: 10_000 });
    const svg = img.querySelector("svg");
    expect(svg).not.toBeNull();
    // the labels are there, as text
    expect(img.textContent).toContain("Order");
    expect(img.textContent).toContain("Ship");
    assertInert(img);
    for (const el of img.querySelectorAll("a, g, img, span, div")) {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
    expect(flags[XSS_FLAG]).toBeUndefined();
  });

  it("Mermaid's site config is strict and locks the sanitiser keys against directives", async () => {
    render(<Diagram source={HOSTILE} title="Hostile" />);
    await screen.findByRole("img", { name: "Hostile" }, { timeout: 10_000 });
    const site = mermaid.mermaidAPI.getSiteConfig();
    expect(site.securityLevel).toBe("strict");
    expect(site.secure).toEqual(expect.arrayContaining(["securityLevel", "dompurifyConfig"]));
    expect(site.dompurifyConfig).toBeUndefined();
  });

  it("a real Mermaid syntax error renders the error state with Mermaid's own message", async () => {
    render(<Diagram source={"flowchart TD\n  A -->"} title="Broken" />);
    const alert = await screen.findByRole("alert", {}, { timeout: 10_000 });
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(0);
    expect(alert.textContent).toMatch(/error/i);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });
});
