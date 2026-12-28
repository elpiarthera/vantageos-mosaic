/**
 * Diagram under the REAL Preact runtime.
 *
 * The other Diagram tests render through React. Here every `react` specifier the shared
 * implementation imports is mapped to its Preact equivalent, exactly as the tsup preact pass does
 * (react -> preact/compat, react/jsx-runtime -> preact/jsx-runtime), and the component is mounted
 * with Preact's own `render`. Same contract as the React tests: strict Mermaid, theme re-render,
 * parse error state, edit round-trip through useCallTool with pending and error states.
 */
import { type FunctionComponent, h, render as preactRender } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallToolBridge } from "../../host/call-tool";
import * as preactDiagram from "../../runtimes/preact/diagram/index.js";
import { diagramT } from "./Diagram.i18n";
import { mermaidConfig } from "./Diagram.logic";

vi.mock("react", async () => {
  const compat = await vi.importActual<Record<string, unknown>>("preact/compat");
  return { ...compat, default: compat.default };
});
vi.mock("react/jsx-runtime", async () => vi.importActual("preact/jsx-runtime"));
vi.mock("react/jsx-dev-runtime", async () => vi.importActual("preact/jsx-runtime"));

type RenderOut = { svg: string; diagramType: string };
const mm = vi.hoisted(() => ({
  secure: ["secure", "securityLevel"],
  initialize: vi.fn((_config: Record<string, unknown>) => undefined),
  render: vi.fn(
    async (id: string, text: string): Promise<RenderOut> => ({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"><text>${text.replace(/</g, "&lt;")}</text></svg>`,
      diagramType: "flowchart-v2",
    }),
  ),
}));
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

const Diagram = preactDiagram.Diagram as unknown as FunctionComponent<Record<string, unknown>>;
const FLOW = "flowchart TD\n  A[Order received] --> B[Ship]";
const NEXT = "flowchart TD\n  A[Order received] --> C[Ship now]";

let container: HTMLElement;

beforeEach(() => {
  mm.initialize.mockClear();
  mm.render.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  preactRender(null, container);
  container.remove();
});

async function mount(props: Record<string, unknown>) {
  await act(() => {
    preactRender(h(Diagram, props), container);
  });
}

/** Lets pending promises (the Mermaid queue, the tool call) settle, inside act, until `check`. */
async function until(check: () => boolean) {
  for (let i = 0; i < 50 && !check(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  expect(check()).toBe(true);
}

const q = (selector: string) => container.querySelector(selector);
const byText = (selector: string, text: string) =>
  [...container.querySelectorAll(selector)].find((el) => el.textContent === text) as
    | HTMLElement
    | undefined;
const img = () => q('[role="img"]');

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("Diagram — Preact runtime (react mapped to preact/compat)", () => {
  it("the react specifier really resolves to preact/compat in this file", async () => {
    const reactMod = (await import("react")) as unknown as Record<string, unknown>;
    const compat = (await vi.importActual("preact/compat")) as Record<string, unknown>;
    expect(reactMod.useState).toBe(compat.useState);
  });

  it("mounts with Preact, initialises Mermaid strict, inserts the SVG, keeps the source reachable", async () => {
    await mount({ source: FLOW, title: "Order process" });
    // Preact keeps its vnode tree on the container it rendered into (`_children`, mangled `__k`);
    // React would have left a `__reactContainer$<id>` key instead.
    expect((container as unknown as Record<string, unknown>).__k).toBeDefined();
    expect(Object.keys(container).some((k) => k.startsWith("__reactContainer"))).toBe(false);
    await until(() => img()?.querySelector("svg") != null);
    expect(img()?.getAttribute("aria-label")).toBe("Order process");
    expect(mm.initialize.mock.calls.every(([c]) => c.securityLevel === "strict")).toBe(true);
    expect(mm.render.mock.calls.map((c) => c[1])).toEqual([FLOW]);
    expect(q("figcaption")?.textContent).toBe("Order process");
    expect(q("details pre code")?.textContent).toBe(FLOW);
  });

  it("re-renders on a theme change with the dark token config", async () => {
    await mount({ source: FLOW, theme: "light" });
    await until(() => img() != null);
    await mount({ source: FLOW, theme: "dark" });
    await until(() => mm.render.mock.calls.length === 2);
    const calls = mm.initialize.mock.calls;
    expect(calls[calls.length - 1]?.[0]).toEqual(mermaidConfig("dark", () => "", mm.secure));
  });

  it("a parse error renders the error state with the parser message", async () => {
    mm.render.mockRejectedValueOnce(new Error("Parse error on line 2"));
    await mount({ source: "flowchart TD\n  A -->", locale: "fr" });
    await until(() => q('[role="alert"]') != null);
    expect(q('[role="alert"]')?.textContent).toContain(diagramT("Diagram.error.render", "fr"));
    expect(q('[role="alert"]')?.textContent).toContain("Parse error on line 2");
  });

  it("edit round-trip: the new source goes to the tool, pending shows, the diagram re-renders", async () => {
    const pending = deferred<{ structuredContent: { source: string } }>();
    const callServerTool = vi.fn(() => pending.promise);
    const app = { callServerTool } as unknown as CallToolBridge;
    await mount({ source: FLOW, title: "Order process", edit: { tool: "update_diagram" }, app });
    await until(() => img() != null);

    await act(() => {
      byText("button", diagramT("Diagram.edit.open", "en"))?.click();
    });
    const field = q("textarea") as HTMLTextAreaElement;
    expect(field.value).toBe(FLOW);
    await act(() => {
      field.value = NEXT;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(() => {
      byText("button", diagramT("Diagram.edit.save", "en"))?.click();
    });
    expect(callServerTool).toHaveBeenCalledWith({
      name: "update_diagram",
      arguments: { source: NEXT },
    });
    await until(() => byText("output", diagramT("Diagram.edit.saving", "en")) != null);

    await act(async () => {
      pending.resolve({ structuredContent: { source: NEXT } });
    });
    await until(() => mm.render.mock.calls.at(-1)?.[1] === NEXT);
    await until(() => q("textarea") == null && img() != null);
  });

  it("a tool error is visible and the editor stays open", async () => {
    const callServerTool = vi.fn(async () => ({
      isError: true,
      content: [{ type: "text", text: "diagram rejected by server" }],
    }));
    const app = { callServerTool } as unknown as CallToolBridge;
    await mount({ source: FLOW, edit: { tool: "update_diagram" }, app });
    await until(() => img() != null);
    await act(() => {
      byText("button", diagramT("Diagram.edit.open", "en"))?.click();
    });
    await act(() => {
      byText("button", diagramT("Diagram.edit.save", "en"))?.click();
    });
    await until(() => q('[role="alert"]') != null);
    expect(q('[role="alert"]')?.textContent).toContain("diagram rejected by server");
    expect(q("textarea")).not.toBeNull();
  });
});
