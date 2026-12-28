import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { colors, typography } from "@vantageos/mosaic-tokens";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallToolBridge } from "../../host/call-tool";
import { type MosaicI18nKey, t as sharedT } from "../../i18n/strings";
import * as preactDiagram from "../../runtimes/preact/diagram/index.js";
import * as reactDiagram from "../../runtimes/react/diagram/index.js";
import { oklchToRgb } from "./Chart.logic";
import { Diagram } from "./Diagram";
import corpus from "./Diagram.eval-corpus.json";
import { type DiagramI18nKey, diagramT } from "./Diagram.i18n";
import {
  editedSource,
  mermaidConfig,
  presentSource,
  resolveDiagramThemeVariables,
  sanitizeDiagramSvg,
} from "./Diagram.logic";
import { diagramToMarkdown } from "./Diagram.markdown";
import {
  DIAGRAM_SOURCE_MAX_LENGTH,
  type DiagramProps,
  DiagramPropsSchema,
  validateDiagramProps,
} from "./Diagram.schema";

// ── Mermaid mock — jsdom has no SVG layout; this file asserts on what is HANDED to Mermaid.
//    Diagram.sanitize.test.tsx runs the real Mermaid renderer and the real DOMPurify. ──────────
type RenderOut = { svg: string; diagramType: string };
const mm = vi.hoisted(() => {
  const escapeXml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    /** Stands for `mermaid.mermaidAPI.defaultConfig.secure` (the keys a directive cannot change). */
    secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize"],
    initialize: vi.fn((_config: Record<string, unknown>) => undefined),
    render: vi.fn(
      async (id: string, text: string): Promise<RenderOut> => ({
        svg: `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"><text>${escapeXml(text)}</text></svg>`,
        diagramType: "flowchart-v2",
      }),
    ),
  };
});
vi.mock("mermaid", () => ({
  default: {
    initialize: mm.initialize,
    render: mm.render,
    mermaidAPI: {
      defaultConfig: { secure: mm.secure },
      getDiagramFromText: async () => ({ db: {} }),
    },
  },
}));

const XSS_FLAG = "__mosaicDiagramXss";
const flags = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
  mm.initialize.mockClear();
  mm.render.mockClear();
  delete flags[XSS_FLAG];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ── Fixtures ──────────────────────────────────────────────────────────────────────────────────
const FLOW = "flowchart TD\n  A[Order received] --> B{In stock?}\n  B -- yes --> C[Ship]";
const SEQ = "sequenceDiagram\n  Client->>Server: Request";
const BASE: DiagramProps = { source: FLOW, title: "Order process" };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type InitConfig = {
  securityLevel?: string;
  startOnLoad?: boolean;
  theme?: string;
  themeVariables?: Record<string, unknown>;
};
const lastInit = (): InitConfig => {
  const calls = mm.initialize.mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1]?.[0] as InitConfig;
};
const renderedTexts = () => mm.render.mock.calls.map((c) => c[1]);

function bridge(impl: CallToolBridge["callServerTool"]) {
  const callServerTool = vi.fn(impl);
  return { app: { callServerTool } as CallToolBridge, callServerTool };
}

async function ready(name = "Order process") {
  return screen.findByRole("img", { name });
}

// ── Schema ─────────────────────────────────────────────────────────────────────────────────────
describe("Diagram schema — strict props", () => {
  it("accepts a source, a title and an edit config; edit.argument defaults to 'source'", () => {
    const parsed = DiagramPropsSchema.parse({ ...BASE, edit: { tool: "update_diagram" } });
    expect(parsed.source).toBe(FLOW);
    expect(parsed.edit).toEqual({ tool: "update_diagram", argument: "source" });
  });

  it("parses {} (ChatGPT entrypoint) with defaults", () => {
    expect(DiagramPropsSchema.parse({})).toMatchObject({
      theme: "light",
      loading: false,
      locale: "en",
    });
  });

  it("REFUSES an unknown key at the top level and inside edit (no Mermaid config pass-through)", () => {
    const cases: unknown[] = [
      { ...BASE, securityLevel: "loose" },
      { ...BASE, config: { securityLevel: "loose" } },
      { ...BASE, edit: { tool: "t", onSuccess: "javascript:alert(1)" } },
      { ...BASE, edit: { tool: "t", argument: "source", extra: 1 } },
    ];
    for (const c of cases) expect(DiagramPropsSchema.safeParse(c).success).toBe(false);
  });

  it("bounds the source length and refuses wrong types", () => {
    const max = "x".repeat(DIAGRAM_SOURCE_MAX_LENGTH);
    expect(DiagramPropsSchema.safeParse({ source: max }).success).toBe(true);
    const bad: unknown[] = [
      { source: `${max}x` },
      { source: 42 },
      { source: FLOW, title: 7 },
      { source: FLOW, edit: { tool: "" } },
      { source: FLOW, edit: { tool: "t", argument: "" } },
      { source: FLOW, theme: "neon" },
      { source: FLOW, locale: "de" },
    ];
    for (const c of bad) expect(DiagramPropsSchema.safeParse(c).success).toBe(false);
  });

  it("validateDiagramProps throws on invalid input and returns the parsed props otherwise", () => {
    expect(() => validateDiagramProps({ source: FLOW, securityLevel: "loose" })).toThrow();
    expect(validateDiagramProps(BASE).title).toBe("Order process");
  });
});

// ── Mermaid security + rendering ───────────────────────────────────────────────────────────────
describe("Diagram — Mermaid in strict security mode", () => {
  it("initialises Mermaid with securityLevel 'strict' and startOnLoad false, before every render", async () => {
    render(<Diagram {...BASE} />);
    await ready();
    expect(mm.initialize).toHaveBeenCalled();
    for (const [config] of mm.initialize.mock.calls) {
      expect(config.securityLevel).toBe("strict");
      expect(config.startOnLoad).toBe(false);
    }
    expect(mm.initialize.mock.calls.length).toBe(mm.render.mock.calls.length);
  });

  it("never initialises Mermaid with any other security level, whatever the source says", async () => {
    const hostile = `%%{init: {"securityLevel": "loose"}}%%\n${FLOW}`;
    render(<Diagram source={hostile} title="Order process" theme="dark" />);
    await ready();
    const levels = mm.initialize.mock.calls.map(([config]) => config.securityLevel);
    expect(levels.length).toBeGreaterThan(0);
    expect(levels.every((l) => l === "strict")).toBe(true);
  });

  it("hands Mermaid exactly mermaidConfig(theme) and the source verbatim", async () => {
    render(<Diagram {...BASE} />);
    await ready();
    expect(lastInit()).toEqual(mermaidConfig("light", () => "", mm.secure));
    expect(renderedTexts()).toEqual([FLOW]);
  });

  it("inserts the rendered SVG in an image named by the title", async () => {
    render(<Diagram {...BASE} />);
    const img = await ready();
    expect(img.querySelector("svg")).not.toBeNull();
    expect(img.textContent).toContain("Order received");
  });

  it("uses a unique render id per render and per instance", async () => {
    const { rerender } = render(
      <>
        <Diagram source={FLOW} title="First" />
        <Diagram source={SEQ} title="Second" />
      </>,
    );
    await ready("First");
    await ready("Second");
    rerender(
      <>
        <Diagram source={`${FLOW}\n  C --> D`} title="First" />
        <Diagram source={SEQ} title="Second" />
      </>,
    );
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(3));
    const ids = mm.render.mock.calls.map((c) => c[0]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^mosaic-diagram-\d+$/);
  });

  it("re-renders when the source changes", async () => {
    const { rerender } = render(<Diagram {...BASE} />);
    await ready();
    rerender(<Diagram {...BASE} source={SEQ} />);
    await waitFor(() => expect(renderedTexts()).toEqual([FLOW, SEQ]));
    await waitFor(() => expect(screen.getByRole("img").textContent).toContain("Client"));
  });

  it("re-renders with token colours when the host theme changes (light -> dark -> light)", async () => {
    const { rerender } = render(<Diagram {...BASE} theme="light" />);
    await ready();
    const light = lastInit();
    expect(light.themeVariables).toEqual(resolveDiagramThemeVariables("light"));

    rerender(<Diagram {...BASE} theme="dark" />);
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(2));
    const dark = lastInit();
    expect(dark).toEqual(mermaidConfig("dark", () => "", mm.secure));
    expect(dark.themeVariables?.darkMode).toBe(true);
    expect(dark.themeVariables?.primaryTextColor).not.toBe(light.themeVariables?.primaryTextColor);
    expect(dark.securityLevel).toBe("strict");

    rerender(<Diagram {...BASE} theme="light" />);
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(3));
    expect(lastInit()).toEqual(light);
    expect(screen.getByRole("figure").getAttribute("data-theme")).toBe("light");
  });

  it("drops a stale render: an older result settling last never replaces the newer one", async () => {
    const slow = deferred<RenderOut>();
    mm.render.mockImplementationOnce(() => slow.promise);
    const { rerender } = render(<Diagram {...BASE} />);
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(1));
    rerender(<Diagram {...BASE} source={SEQ} />);
    await act(async () => {
      slow.resolve({ svg: "<svg><text>STALE</text></svg>", diagramType: "flowchart-v2" });
    });
    const img = await ready();
    expect(img.textContent).toContain("Client");
    expect(img.textContent).not.toContain("STALE");
  });

  it("an error from a stale render is dropped too", async () => {
    const slow = deferred<RenderOut>();
    mm.render.mockImplementationOnce(() => slow.promise);
    const { rerender } = render(<Diagram {...BASE} />);
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(1));
    rerender(<Diagram {...BASE} source={SEQ} />);
    await act(async () => {
      slow.reject(new Error("stale parse error"));
    });
    await ready();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  it("shows a rendering status while Mermaid works, then the image", async () => {
    const slow = deferred<RenderOut>();
    mm.render.mockImplementationOnce(() => slow.promise);
    render(<Diagram {...BASE} />);
    expect(screen.getByRole("status").textContent).toBe(diagramT("Diagram.rendering", "en"));
    expect(screen.getByRole("figure").getAttribute("aria-busy")).toBe("true");
    await act(async () => {
      slow.resolve({ svg: "<svg><text>done</text></svg>", diagramType: "flowchart-v2" });
    });
    expect((await ready()).textContent).toBe("done");
    expect(screen.getByRole("figure").getAttribute("aria-busy")).toBe("false");
  });

  it("stops quietly when unmounted while Mermaid works", async () => {
    const slow = deferred<RenderOut>();
    mm.render.mockImplementationOnce(() => slow.promise);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = render(<Diagram {...BASE} />);
    await waitFor(() => expect(mm.render).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => {
      slow.resolve({ svg: "<svg/>", diagramType: "flowchart-v2" });
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("a Mermaid parse error renders the error state with the parser message, never a blank", async () => {
    mm.render.mockRejectedValueOnce(
      new Error("Parse error on line 2: Expecting 'SEMI', got 'EOF'"),
    );
    render(<Diagram {...BASE} source="flowchart TD\n  A -->" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(diagramT("Diagram.error.render", "en"));
    expect(alert.textContent).toContain("Parse error on line 2");
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    // the source stays reachable
    expect(screen.getByText(diagramT("Diagram.source.label", "en"))).toBeDefined();
  });

  it("a non-Error rejection is shown as text, localised (FR)", async () => {
    mm.render.mockRejectedValueOnce("No diagram type detected");
    render(<Diagram source="nonsense" locale="fr" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(diagramT("Diagram.error.render", "fr"));
    expect(alert.textContent).toContain("No diagram type detected");
  });

  it("the next render after a failure succeeds (the render queue survives a rejection)", async () => {
    mm.render.mockRejectedValueOnce(new Error("Parse error"));
    const { rerender } = render(<Diagram {...BASE} source="flowchart TD\n  A -->" />);
    await screen.findByRole("alert");
    rerender(<Diagram {...BASE} />);
    expect((await ready()).textContent).toContain("Order received");
  });

  it("markup in a label is not live: the SVG goes through the sanitiser before insertion", async () => {
    mm.render.mockResolvedValueOnce({
      svg: [
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
        `<script>globalThis.${XSS_FLAG}=1</script>`,
        `<g onclick="globalThis.${XSS_FLAG}=2"><text>Ship</text></g>`,
        `<a href="javascript:globalThis.${XSS_FLAG}=3"><text>link</text></a>`,
        `<a xlink:href="javascript:globalThis.${XSS_FLAG}=4"><text>xlink</text></a>`,
        `<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="globalThis.${XSS_FLAG}=5"></div></foreignObject>`,
        "</svg>",
      ].join(""),
      diagramType: "flowchart-v2",
    });
    render(<Diagram {...BASE} />);
    const img = await ready();
    expect(img.textContent).toContain("Ship");
    expect(img.querySelectorAll("script")).toHaveLength(0);
    for (const el of img.querySelectorAll("*")) {
      for (const attr of el.getAttributeNames()) {
        expect(attr.toLowerCase().startsWith("on")).toBe(false);
        expect(el.getAttribute(attr)?.trim().toLowerCase().startsWith("javascript:")).toBe(false);
      }
    }
    for (const a of img.querySelectorAll("a")) a.dispatchEvent(new MouseEvent("click"));
    for (const g of img.querySelectorAll("g")) g.dispatchEvent(new MouseEvent("click"));
    expect(flags[XSS_FLAG]).toBeUndefined();
  });
});

// ── States + a11y ──────────────────────────────────────────────────────────────────────────────
describe("Diagram — states and a11y", () => {
  it("unknown key: error state with the i18n message, Mermaid never called", () => {
    render(<Diagram {...({ ...BASE, securityLevel: "loose" } as unknown as DiagramProps)} />);
    expect(screen.getByRole("alert").textContent).toBe(
      diagramT("Diagram.error.invalidProps", "en"),
    );
    expect(mm.initialize).not.toHaveBeenCalled();
    expect(mm.render).not.toHaveBeenCalled();
  });

  it("error state is localised (FR)", () => {
    render(<Diagram {...({ source: 1, locale: "fr" } as unknown as DiagramProps)} />);
    expect(screen.getByRole("alert").textContent).toBe(
      diagramT("Diagram.error.invalidProps", "fr"),
    );
  });

  it("empty args and a blank source show the empty state, Mermaid never called", () => {
    const { unmount } = render(<Diagram />);
    expect(screen.queryAllByText(diagramT("Diagram.empty.message", "en"))).toHaveLength(1);
    unmount();
    render(<Diagram source={"  \n "} locale="fr" />);
    expect(screen.queryAllByText(diagramT("Diagram.empty.message", "fr"))).toHaveLength(1);
    expect(mm.render).not.toHaveBeenCalled();
  });

  it("loading shows a skeleton, Mermaid never called", () => {
    render(<Diagram {...BASE} loading locale="fr" />);
    expect(screen.getByLabelText(diagramT("Diagram.loading", "fr"))).toBeDefined();
    expect(mm.render).not.toHaveBeenCalled();
  });

  it("figure is named by ariaLabel, else the title, else the generic name; the title is visible", async () => {
    const { unmount } = render(<Diagram {...BASE} ariaLabel="Order flow" />);
    expect(screen.getByRole("figure", { name: "Order flow" })).toBeDefined();
    expect(screen.getByText("Order process").tagName).toBe("FIGCAPTION");
    await ready("Order flow");
    unmount();
    const second = render(<Diagram {...BASE} />);
    expect(screen.getByRole("figure", { name: "Order process" })).toBeDefined();
    await ready();
    second.unmount();
    render(<Diagram source={SEQ} locale="fr" />);
    expect(screen.getByRole("figure", { name: "Diagramme" })).toBeDefined();
    expect(document.querySelector("figcaption")).toBeNull();
    await ready("Diagramme");
  });

  it("the source is reachable without the SVG: a labelled disclosure holding the exact text", async () => {
    render(<Diagram {...BASE} />);
    await ready();
    const summary = screen.getByText(diagramT("Diagram.source.label", "en"));
    expect(summary.tagName).toBe("SUMMARY");
    const code = summary.parentElement?.querySelector("pre code");
    expect(code?.textContent).toBe(FLOW);
  });
});

// ── Edit round-trip through useCallTool ────────────────────────────────────────────────────────
describe("Diagram — edit round-trip", () => {
  const EDITABLE: DiagramProps = { ...BASE, edit: { tool: "update_diagram" } };
  const NEXT = "flowchart TD\n  A[Order received] --> C[Ship now]";

  async function openEditor(locale: "en" | "fr" = "en") {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.open", locale) }));
    return screen.getByLabelText(diagramT("Diagram.edit.field", locale)) as HTMLTextAreaElement;
  }

  it("no edit config: no edit button", async () => {
    render(<Diagram {...BASE} />);
    await ready();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("the editor opens on the current source, localised (FR)", async () => {
    render(<Diagram {...EDITABLE} locale="fr" />);
    const field = await openEditor("fr");
    expect(field.value).toBe(FLOW);
    expect(field.maxLength).toBe(DIAGRAM_SOURCE_MAX_LENGTH);
    expect(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "fr") })).toBeDefined();
    expect(
      screen.getByRole("button", { name: diagramT("Diagram.edit.cancel", "fr") }),
    ).toBeDefined();
  });

  it("sends the new source to the configured tool, shows pending, re-renders from the returned source", async () => {
    const pending = deferred<{ structuredContent: { source: string } }>();
    const { app, callServerTool } = bridge(() => pending.promise);
    render(<Diagram {...EDITABLE} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));

    expect(callServerTool).toHaveBeenCalledWith({
      name: "update_diagram",
      arguments: { source: NEXT },
    });
    expect(await screen.findByText(diagramT("Diagram.edit.saving", "en"))).toBeDefined();
    const save = screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    const returned = `${NEXT}\n  C --> D[Delivered]`;
    await act(async () => {
      pending.resolve({ structuredContent: { source: returned } });
    });
    await waitFor(() => expect(renderedTexts().at(-1)).toBe(returned));
    expect(screen.queryByLabelText(diagramT("Diagram.edit.field", "en"))).toBeNull();
    expect((await ready()).textContent).toContain("Delivered");
  });

  it("re-renders from the submitted source when the tool returns none", async () => {
    const { app } = bridge(async () => ({ content: [{ type: "text", text: "saved" }] }));
    render(<Diagram {...EDITABLE} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    await waitFor(() => expect(renderedTexts().at(-1)).toBe(NEXT));
    expect(
      screen.getByText(diagramT("Diagram.source.label", "en")).parentElement?.textContent,
    ).toContain("Ship now");
  });

  it("uses the configured argument name both ways", async () => {
    const { app, callServerTool } = bridge(async () => ({
      structuredContent: { mermaid: "flowchart LR\n  X --> Y" },
    }));
    render(<Diagram {...BASE} edit={{ tool: "save_flow", argument: "mermaid" }} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    expect(callServerTool).toHaveBeenCalledWith({
      name: "save_flow",
      arguments: { mermaid: NEXT },
    });
    await waitFor(() => expect(renderedTexts().at(-1)).toBe("flowchart LR\n  X --> Y"));
  });

  it("a tool error is shown, the editor stays open and the diagram is unchanged", async () => {
    const { app } = bridge(async () => ({
      isError: true,
      content: [{ type: "text", text: "diagram rejected by server" }],
    }));
    render(<Diagram {...EDITABLE} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("diagram rejected by server");
    expect(screen.getByLabelText(diagramT("Diagram.edit.field", "en"))).toBeDefined();
    expect(renderedTexts()).toEqual([FLOW]);
  });

  it("no host bridge fails visibly, never silently", async () => {
    render(<Diagram {...EDITABLE} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(sharedT("ConfigView.error.noBridge", "en"));
  });

  it("cancel closes the editor without calling the tool, and clears a previous error", async () => {
    const { app, callServerTool } = bridge(async () => ({
      isError: true,
      content: [{ type: "text", text: "nope" }],
    }));
    render(<Diagram {...EDITABLE} app={app} />);
    let field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.cancel", "en") }));
    expect(screen.queryByLabelText(diagramT("Diagram.edit.field", "en"))).toBeNull();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    field = await openEditor();
    expect(field.value).toBe(FLOW);
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(callServerTool).toHaveBeenCalledTimes(1);
  });

  it("an empty draft cannot be saved", async () => {
    const { app, callServerTool } = bridge(async () => ({}));
    render(<Diagram {...EDITABLE} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: "   " } });
    const save = screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(callServerTool).not.toHaveBeenCalled();
  });

  it("a new source from the host replaces an edited one", async () => {
    const { app } = bridge(async () => ({}));
    const { rerender } = render(<Diagram {...EDITABLE} app={app} />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: NEXT } });
    fireEvent.click(screen.getByRole("button", { name: diagramT("Diagram.edit.save", "en") }));
    await waitFor(() => expect(renderedTexts().at(-1)).toBe(NEXT));
    rerender(<Diagram {...EDITABLE} app={app} source={SEQ} />);
    await waitFor(() => expect(renderedTexts().at(-1)).toBe(SEQ));
  });
});

// ── Logic ─────────────────────────────────────────────────────────────────────────────────────
describe("Diagram logic", () => {
  it("mermaidConfig: strict, no start on load, base theme, error rendering suppressed", () => {
    for (const theme of ["light", "dark"] as const) {
      const c = mermaidConfig(theme);
      expect(c.securityLevel).toBe("strict");
      expect(c.startOnLoad).toBe(false);
      expect(c.theme).toBe("base");
      expect(c.suppressErrorRendering).toBe(true);
      expect(c.themeVariables).toEqual(resolveDiagramThemeVariables(theme));
    }
  });

  it("mermaidConfig: secure keeps Mermaid's own keys and adds the sanitiser and every style key", () => {
    const secure = mermaidConfig("light", () => "", ["secure", "securityLevel", "maxEdges"]).secure;
    expect(secure).toEqual(
      expect.arrayContaining([
        "secure",
        "securityLevel",
        "maxEdges",
        "dompurifyConfig",
        "themeCSS",
        "themeVariables",
        "fontFamily",
        "altFontFamily",
      ]),
    );
    expect(new Set(secure).size).toBe(secure.length);
    // without Mermaid's list, the locked keys still include the security level
    expect(mermaidConfig("dark").secure).toEqual(
      expect.arrayContaining(["secure", "securityLevel", "dompurifyConfig", "themeCSS"]),
    );
  });

  it("light theme variables come from the @vantageos/mosaic-tokens JS values, as sRGB", () => {
    const v = resolveDiagramThemeVariables("light");
    expect(v.darkMode).toBe(false);
    expect(v.background).toBe(oklchToRgb(colors.background as string));
    expect(v.primaryTextColor).toBe(oklchToRgb(colors.foreground as string));
    expect(v.primaryBorderColor).toBe(oklchToRgb(colors.border as string));
    expect(v.fontFamily).toBe(String(typography["font-sans"]));
    for (const [k, value] of Object.entries(v)) {
      if (k === "darkMode" || k === "fontFamily") continue;
      expect(String(value)).not.toMatch(/oklch/i);
    }
  });

  it("dark theme reads the tokens.css [data-theme=dark] custom properties when present", () => {
    const read = (name: string) =>
      name === "foreground" ? "oklch(0.985 0 0)" : name === "border" ? "#123456" : "";
    const v = resolveDiagramThemeVariables("dark", read);
    expect(v.darkMode).toBe(true);
    expect(v.primaryTextColor).toBe(oklchToRgb("oklch(0.985 0 0)"));
    expect(v.primaryBorderColor).toBe("#123456");
  });

  it("dark theme without tokens.css falls back to light-on-dark token values", () => {
    const v = resolveDiagramThemeVariables("dark", () => "");
    expect(v.primaryTextColor).toBe(oklchToRgb(colors.background as string));
    expect(v.background).toBe(oklchToRgb(colors.foreground as string));
    expect(resolveDiagramThemeVariables("dark")).toEqual(v);
  });

  it("presentSource: a blank or missing source is absent", () => {
    expect(presentSource(undefined)).toBeUndefined();
    expect(presentSource(" \n\t")).toBeUndefined();
    expect(presentSource(FLOW)).toBe(FLOW);
  });

  it("editedSource: the returned source when it is a usable string, else the submitted one", () => {
    const ok = { structuredContent: { source: SEQ } };
    expect(editedSource(ok, "source", FLOW)).toBe(SEQ);
    expect(editedSource({}, "source", FLOW)).toBe(FLOW);
    expect(editedSource({ structuredContent: "text" }, "source", FLOW)).toBe(FLOW);
    expect(editedSource({ structuredContent: null }, "source", FLOW)).toBe(FLOW);
    expect(editedSource({ structuredContent: { source: 3 } }, "source", FLOW)).toBe(FLOW);
    expect(editedSource({ structuredContent: { source: "  " } }, "source", FLOW)).toBe(FLOW);
    const tooLong = "x".repeat(DIAGRAM_SOURCE_MAX_LENGTH + 1);
    expect(editedSource({ structuredContent: { source: tooLong } }, "source", FLOW)).toBe(FLOW);
    expect(editedSource(ok, "mermaid", FLOW)).toBe(FLOW);
  });

  it("sanitizeDiagramSvg removes script, event handlers and javascript: links, keeps labels", () => {
    const out = sanitizeDiagramSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
        "<style>.node{fill:red}</style><script>alert(1)</script>" +
        '<g class="node" onmouseover="alert(2)"><text dominant-baseline="middle">Ship</text></g>' +
        '<a href="javascript:alert(3)"><text>a</text></a>' +
        '<a xlink:href="javascript:alert(4)"><text>b</text></a>' +
        '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">' +
        '<span class="nodeLabel">Back-order</span><img src="x" onerror="alert(5)"></div></foreignObject>' +
        "</svg>",
    );
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/\son[a-z]+=/i);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).toContain("Ship");
    expect(out).toContain("Back-order");
    expect(out).toMatch(/foreignobject/i);
    expect(out).toContain("dominant-baseline");
    expect(out).toContain("<style>");
  });
});

// ── Markdown fallback ─────────────────────────────────────────────────────────────────────────
describe("Diagram — markdown fallback (the source in a mermaid fence)", () => {
  it("title as heading, source in a ```mermaid fenced block", () => {
    expect(diagramToMarkdown(BASE, "en")).toBe(
      `# Order process\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n`,
    );
  });

  it("generic heading when there is no title, localised (FR)", () => {
    expect(diagramToMarkdown({ source: SEQ }, "fr")).toBe(
      `# ${diagramT("Diagram.title", "fr")}\n\n\`\`\`mermaid\n${SEQ}\n\`\`\`\n`,
    );
  });

  it("escapes an untrusted title (the model reads the markdown)", () => {
    const md = diagramToMarkdown({ source: FLOW, title: "[x](https://evil.example)\n# h" }, "en");
    expect(md.split("\n")[0]).not.toContain("[x](https://evil.example)");
    expect(md.split("\n")[1]).toBe("");
  });

  it("a source holding a backtick fence gets a longer fence, so it cannot close the block", () => {
    const src = 'flowchart TD\n  A["```"] --> B["````"]';
    const md = diagramToMarkdown({ source: src }, "en");
    expect(md).toContain(`\`\`\`\`\`mermaid\n${src}\n\`\`\`\`\`\n`);
  });

  it("empty, blank and invalid props give a meaningful message", () => {
    expect(diagramToMarkdown({}, "en")).toContain(diagramT("Diagram.empty.message", "en"));
    expect(diagramToMarkdown({ source: "  " }, "en")).toContain(
      diagramT("Diagram.empty.message", "en"),
    );
    expect(diagramToMarkdown({ source: FLOW, securityLevel: "loose" }, "fr")).toContain(
      diagramT("Diagram.empty.message", "fr"),
    );
  });

  it("defaults to EN", () => {
    expect(diagramToMarkdown({ source: SEQ })).toContain("# Diagram\n");
  });
});

// ── i18n ──────────────────────────────────────────────────────────────────────────────────────
describe("Diagram — i18n EN + FR", () => {
  const flatten = (o: unknown, prefix = ""): Record<string, string> => {
    const out: Record<string, string> = {};
    if (o && typeof o === "object") {
      for (const [k, v] of Object.entries(o)) {
        const p = prefix ? `${prefix}.${k}` : k;
        if (typeof v === "string") out[p] = v;
        else Object.assign(out, flatten(v, p));
      }
    }
    return out;
  };
  const own = JSON.parse(readFileSync(join(import.meta.dirname, "Diagram.i18n.json"), "utf8")) as {
    en: unknown;
    fr: unknown;
  };
  const LOCALES = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "mosaic-i18n",
    "src",
    "locales",
  );
  const en = flatten(JSON.parse(readFileSync(join(LOCALES, "en.json"), "utf8")));
  const fr = flatten(JSON.parse(readFileSync(join(LOCALES, "fr.json"), "utf8")));
  const ownEn = flatten(own.en);
  const ownFr = flatten(own.fr);
  const keys = Object.keys(ownEn).sort();

  it("declares keys (positive control) with EN and FR parity", () => {
    expect(keys.length).toBeGreaterThanOrEqual(12);
    expect(Object.keys(ownFr).sort()).toEqual(keys);
    for (const k of keys) expect(k.startsWith("Diagram.")).toBe(true);
  });

  it("every key is in mosaic-i18n en.json and fr.json, verbatim", () => {
    for (const k of keys) {
      expect(en[k]).toBe(ownEn[k]);
      expect(fr[k]).toBe(ownFr[k]);
      expect(fr[k]).not.toBe("");
      expect(fr[k]).not.toBe(en[k]);
    }
  });

  it("diagramT resolves every key in both languages; the shared root table stays Diagram-free", () => {
    for (const k of keys) {
      expect(diagramT(k as DiagramI18nKey, "en")).toBe(ownEn[k]);
      expect(diagramT(k as DiagramI18nKey, "fr")).toBe(ownFr[k]);
      expect(sharedT(k as MosaicI18nKey, "en")).toBeUndefined();
    }
  });

  it("registry.yaml declares exactly these keys for Diagram", () => {
    const registry = readFileSync(
      join(import.meta.dirname, "..", "..", "..", "registry.yaml"),
      "utf8",
    );
    const block = registry.split(/\n\s*- name: /).find((b) => b.startsWith("Diagram\n"));
    expect(block).toBeDefined();
    const declared = [
      ...(block?.match(/i18nKeys: \[(.*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g),
    ].map((m) => m[1]);
    expect(declared.sort()).toEqual(keys);
    expect(block).toContain("category: display");
    expect(block).toContain("zodExport: DiagramPropsSchema");
    expect(block).toContain("a11yLevel: WCAG-AA");
  });
});

// ── Runtime barrels + eval corpus ─────────────────────────────────────────────────────────────
describe("Diagram — react and preact subpath barrels", () => {
  for (const [runtime, barrel] of [
    ["react", reactDiagram],
    ["preact", preactDiagram],
  ] as const) {
    it(`${runtime}/diagram exports Diagram, its schema, validator, sanitiser and markdown fallback`, () => {
      const b = barrel as unknown as Record<string, unknown>;
      expect(b.Diagram).toBe(Diagram);
      expect(b.DiagramPropsSchema).toBe(DiagramPropsSchema);
      expect(b.validateDiagramProps).toBe(validateDiagramProps);
      expect(b.diagramToMarkdown).toBe(diagramToMarkdown);
      expect(b.sanitizeDiagramSvg).toBe(sanitizeDiagramSvg);
      expect(b.mermaidConfig).toBe(mermaidConfig);
      expect(b.DIAGRAM_SOURCE_MAX_LENGTH).toBe(DIAGRAM_SOURCE_MAX_LENGTH);
    });
  }
});

describe("Diagram — Diagram.eval-corpus.json", () => {
  it("has happy, edge and failure cases", () => {
    const kinds = new Set(corpus.map((c) => c.case.split("-")[0]));
    expect([...kinds].sort()).toEqual(["edge", "failure", "happy"]);
  });
  for (const entry of corpus) {
    it(`corpus case: ${entry.case} — ${entry.expect}`, async () => {
      render(<Diagram {...(entry.input as unknown as DiagramProps)} />);
      if (entry.case.startsWith("failure")) {
        expect(screen.queryAllByRole("alert")).toHaveLength(1);
        expect(mm.render).not.toHaveBeenCalled();
      } else if (entry.case.startsWith("edge")) {
        expect(screen.queryAllByRole("alert")).toHaveLength(0);
        expect(mm.render).not.toHaveBeenCalled();
      } else {
        const input = entry.input as { source: string };
        await screen.findByRole("img");
        expect(screen.queryAllByRole("alert")).toHaveLength(0);
        expect(lastInit().securityLevel).toBe("strict");
        expect(renderedTexts()).toEqual([input.source]);
      }
    });
  }
});
