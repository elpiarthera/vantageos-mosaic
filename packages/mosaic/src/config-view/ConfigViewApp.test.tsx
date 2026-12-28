import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wcagViolations } from "../__tests__/axe";
import { fakeToolApp } from "../host/tool-context.fake";
import { DETAIL_CONFIG, DETAIL_PAYLOAD, LIST_CONFIG, LIST_PAYLOAD } from "../view-config/fixtures";
import { type AppLike, ConfigViewApp, applyTheme, startConfigView } from "./ConfigViewApp";

afterEach(cleanup);

type MockApp = AppLike & {
  ontoolresult: (p: unknown) => void;
  ontoolinput: (p: unknown) => void;
  ontoolinputpartial: (p: unknown) => void;
  ontoolcancelled: (p: unknown) => void;
  onhostcontextchanged: (p: unknown) => void;
  callServerTool: ReturnType<typeof vi.fn>;
};
type Handler = (p: unknown) => void;
function mockApp(opts: { locale?: string; callResult?: unknown } = {}) {
  const calls: string[] = [];
  const app = {
    callServerTool: vi.fn(async () => opts.callResult ?? {}),
    getHostContext: () => (opts.locale ? { locale: opts.locale } : undefined),
    connect: vi.fn(async () => {
      calls.push("connect");
    }),
  };
  for (const prop of [
    "ontoolresult",
    "ontoolinput",
    "ontoolinputpartial",
    "ontoolcancelled",
    "onhostcontextchanged",
  ]) {
    let h: Handler | undefined;
    Object.defineProperty(app, prop, {
      get: () => h,
      set: (v) => {
        calls.push(`set:${prop}`);
        h = v;
      },
    });
  }
  return { app: app as unknown as MockApp, calls };
}

const listResult = {
  structuredContent: LIST_PAYLOAD,
  _meta: { viewConfig: LIST_CONFIG, locale: "en" },
};
const detailResult = {
  structuredContent: DETAIL_PAYLOAD,
  _meta: { viewConfig: DETAIL_CONFIG, locale: "en" },
};

describe("startConfigView (A-9: ontoolresult before connect)", () => {
  it("registers ontoolresult and ontoolinput BEFORE connect", async () => {
    const { app, calls } = mockApp();
    const root = document.createElement("div");
    document.body.appendChild(root);
    await act(async () => {
      await startConfigView(app, root);
    });
    expect(calls.indexOf("set:ontoolresult")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("set:ontoolresult")).toBeLessThan(calls.indexOf("connect"));
    expect(calls.indexOf("set:ontoolinput")).toBeLessThan(calls.indexOf("connect"));
    root.remove();
  });
});

describe("ConfigViewApp switches on _meta.viewConfig.kind", () => {
  it("waits, then renders a list from the first tool result", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    expect(screen.queryAllByText("Waiting for data")).toHaveLength(1);
    await act(async () => app.ontoolresult(listResult));
    expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
    expect(screen.queryAllByRole("table")).toHaveLength(1);
  });

  it("renders a detail for a detail config", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult(detailResult));
    expect(screen.getByRole("heading", { name: "Condominium" })).toBeTruthy();
  });

  it("refuses visibly when the result has no view config", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult({ structuredContent: {} }));
    expect(screen.getByRole("alert").textContent).toContain("View configuration is invalid");
  });

  it("refuses visibly on an invalid view config", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult({ structuredContent: {}, _meta: { viewConfig: { kind: "x" } } }),
    );
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  // The host knows the person's language; a server that cannot see it (no locale header from the host)
  // echoes its default "en". Measured live: Lojii in claude.ai for a French user rendered English headers.
  it("locale: the host context first, then the result _meta, then en", async () => {
    const a = mockApp({ locale: "fr-FR" });
    render(<ConfigViewApp app={a.app} />);
    await act(async () =>
      a.app.ontoolresult({ structuredContent: LIST_PAYLOAD, _meta: { viewConfig: LIST_CONFIG } }),
    );
    expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
    cleanup();
    const b = mockApp({ locale: "fr" });
    render(<ConfigViewApp app={b.app} />);
    await act(async () => b.app.ontoolresult(listResult));
    expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
    cleanup();
    const e = mockApp();
    render(<ConfigViewApp app={e.app} />);
    await act(async () =>
      e.app.ontoolresult({
        structuredContent: LIST_PAYLOAD,
        _meta: { viewConfig: LIST_CONFIG, locale: "fr" },
      }),
    );
    expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
    cleanup();
    const c = mockApp({ locale: "de" });
    render(<ConfigViewApp app={c.app} />);
    await act(async () =>
      c.app.ontoolresult({ structuredContent: LIST_PAYLOAD, _meta: { viewConfig: LIST_CONFIG } }),
    );
    expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
  });

  // A client deployment holds its staff's language as data: the server may opt in to be authoritative.
  describe("locale authority (_meta.localeAuthority)", () => {
    const AUTH_PAYLOAD = {
      ...LIST_PAYLOAD,
      contracts: [{ ...LIST_PAYLOAD.contracts[0], end: "2026-12-31", rent_ttc: 70852.72 }],
    };
    const result = (meta: Record<string, unknown>) => ({
      structuredContent: AUTH_PAYLOAD,
      _meta: { viewConfig: LIST_CONFIG, ...meta },
    });

    it("server authority: _meta.locale fr beats an English host (labels, date, number)", async () => {
      const { app } = mockApp({ locale: "en-US" });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolresult(result({ locale: "fr", localeAuthority: "server" })));
      expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
      expect(document.body.textContent).toContain("31/12/2026");
      expect(document.body.textContent).toContain("70\u202f852,72");
    });

    it("server authority: _meta.locale en beats a French host", async () => {
      const { app } = mockApp({ locale: "fr-FR" });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolresult(result({ locale: "en", localeAuthority: "server" })));
      expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
    });

    it("no authority: the host stays first (default unchanged)", async () => {
      const { app } = mockApp({ locale: "en-US" });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolresult(result({ locale: "fr" })));
      expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
    });

    it("authority 'host' and unknown values behave as the default", async () => {
      for (const authority of ["host", "bogus"]) {
        const { app } = mockApp({ locale: "en-US" });
        render(<ConfigViewApp app={app} />);
        await act(async () =>
          app.ontoolresult(result({ locale: "fr", localeAuthority: authority })),
        );
        expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
        cleanup();
      }
    });

    it("server authority without a valid _meta.locale falls back to the host locale", async () => {
      for (const meta of [{}, { locale: "de" }]) {
        const { app } = mockApp({ locale: "fr-FR" });
        render(<ConfigViewApp app={app} />);
        await act(async () => app.ontoolresult(result({ ...meta, localeAuthority: "server" })));
        expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
        cleanup();
      }
    });
  });

  it("a host context change updates the locale", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult({ structuredContent: LIST_PAYLOAD, _meta: { viewConfig: LIST_CONFIG } }),
    );
    await act(async () => app.onhostcontextchanged({ locale: "fr-CA" }));
    expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
    await act(async () => app.onhostcontextchanged({ theme: "dark" }));
    expect(screen.getByRole("heading", { name: "Contrats locataires" })).toBeTruthy();
  });
});

describe("ConfigViewApp drill-down through the bridge", () => {
  it("a row action calls the tool via app.callServerTool and shows the returned detail, with a way back", async () => {
    const { app } = mockApp({ callResult: detailResult });
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult(listResult));
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole("button", { name: /Rental situation/ })[0] as HTMLElement,
      );
    });
    expect(app.callServerTool).toHaveBeenCalledWith({
      name: "get_rental_situation",
      arguments: { lease_id: "c2" },
    });
    await waitFor(() => expect(screen.getByRole("heading", { name: "Condominium" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
  });

  it("paging uses the original tool input captured from ontoolinput", async () => {
    const { app } = mockApp({
      callResult: { structuredContent: { contracts: [], exhausted: true } },
    });
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolinput({ arguments: { q: "dupont" } }));
    await act(async () => app.ontoolresult(listResult));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    expect(app.callServerTool).toHaveBeenCalledWith({
      name: "list_tenant_contracts",
      arguments: { q: "dupont", cursor: "cur-2", limit: 20 },
    });
  });

  describe("Load more resends the args of the list it pages (every list in the history)", () => {
    const pagedConfig = {
      ...LIST_CONFIG,
      tool: "list_lots",
      rowActions: [],
    };
    const pagedResult = {
      structuredContent: { contracts: LIST_PAYLOAD.contracts.slice(0, 1), nextCursor: "cur-9" },
      _meta: { viewConfig: pagedConfig, locale: "en" },
    };
    const lastPage = { structuredContent: { contracts: [], exhausted: true } };

    it("a list reached by a row action pages with that action's tool + args + cursor", async () => {
      const { app } = mockApp();
      app.callServerTool.mockResolvedValueOnce(pagedResult).mockResolvedValueOnce(lastPage);
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolinput({ arguments: { q: "dupont" } }));
      await act(async () => app.ontoolresult(listResult));
      await act(async () => {
        fireEvent.click(
          screen.getAllByRole("button", { name: /Rental situation/ })[0] as HTMLElement,
        );
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
      });
      expect(app.callServerTool).toHaveBeenLastCalledWith({
        name: "list_lots",
        arguments: { lease_id: "c2", cursor: "cur-9", limit: 20 },
      });
    });

    it("ontoolinput arriving AFTER the result still feeds Load more", async () => {
      const { app } = mockApp({
        callResult: { structuredContent: { contracts: [], exhausted: true } },
      });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolresult(listResult));
      await act(async () => app.ontoolinput({ arguments: { q: "dupont" } }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
      });
      expect(app.callServerTool).toHaveBeenCalledWith({
        name: "list_tenant_contracts",
        arguments: { q: "dupont", cursor: "cur-2", limit: 20 },
      });
    });

    it("a refused page restarts the list without the cursor, with a localized notice and no raw error", async () => {
      const { app } = mockApp({ locale: "fr" });
      app.callServerTool
        .mockResolvedValueOnce({
          isError: true,
          content: [{ type: "text", text: "invalid_cursor: RAW-TOOL-ERROR" }],
        })
        .mockResolvedValueOnce({
          structuredContent: { contracts: [LIST_PAYLOAD.contracts[0]], nextCursor: "cur-fresh" },
        });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolinput({ arguments: { q: "dupont" } }));
      await act(async () => app.ontoolresult(listResult));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Voir la suite" }));
      });
      expect(app.callServerTool).toHaveBeenCalledTimes(2);
      expect(app.callServerTool).toHaveBeenLastCalledWith({
        name: "list_tenant_contracts",
        arguments: { q: "dupont" },
      });
      expect(screen.getByText("La liste a été rechargée depuis le début.")).toBeTruthy();
      expect(document.body.textContent).not.toContain("RAW-TOOL-ERROR");
      expect(screen.getAllByRole("row")).toHaveLength(2);
    });

    it("a failed restart shows the localized error, never the raw text", async () => {
      const { app } = mockApp({ locale: "en" });
      app.callServerTool.mockResolvedValue({
        isError: true,
        content: [{ type: "text", text: "RAW-TOOL-ERROR" }],
      });
      render(<ConfigViewApp app={app} />);
      await act(async () => app.ontoolresult(listResult));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
      });
      expect(screen.getByRole("alert").textContent).toBe("The tool call failed");
      expect(document.body.textContent).not.toContain("RAW-TOOL-ERROR");
    });
  });

  it("a new tool result from the host replaces the view and clears the history", async () => {
    const { app } = mockApp({ callResult: detailResult });
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult(listResult));
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole("button", { name: /Rental situation/ })[0] as HTMLElement,
      );
    });
    await act(async () => app.ontoolresult(listResult));
    expect(screen.queryAllByRole("button", { name: "Back" })).toHaveLength(0);
  });

  it("axe finds 0 WCAG A/AA violations on the shell (waiting, list, detail)", async () => {
    const { app } = mockApp();
    const { container } = render(<ConfigViewApp app={app} />);
    expect(await wcagViolations(container)).toEqual([]);
    await act(async () => app.ontoolresult(listResult));
    expect(await wcagViolations(container)).toEqual([]);
    await act(async () => app.ontoolresult(detailResult));
    expect(await wcagViolations(container)).toEqual([]);
  });
});

describe("sandbox hygiene of the authored view source (A-2, A-3)", () => {
  const dir = import.meta.dirname;
  const files = readdirSync(dir)
    .filter((f) => /\.(tsx?|css|html)$/.test(f) && !f.endsWith(".test.tsx"))
    .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

  it("scans real files (positive control)", () => {
    expect(files.map(([f]) => f)).toContain("ConfigViewApp.tsx");
  });

  for (const [needle, why] of [
    ["window.parent", "A-3 sandbox"],
    ["localStorage", "A-3 sandbox"],
    ["sessionStorage", "A-3 sandbox"],
    ["fetch(", "A-2 no network"],
    ["XMLHttpRequest", "A-2 no network"],
    ["WebSocket", "A-2 no network"],
    ["eval(", "CSP"],
  ] as const) {
    it(`no ${needle} (${why})`, () => {
      const hits = files.filter(([, src]) => src.includes(needle)).map(([f]) => f);
      expect(hits).toEqual([]);
    });
  }
});

describe("theme and design (operator: the view looked plain)", () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });
  it("the host theme is applied to the document, and follows a host context change", async () => {
    const { app } = mockApp();
    (app as unknown as { getHostContext: () => unknown }).getHostContext = () => ({
      theme: "dark",
    });
    const root = document.createElement("div");
    document.body.appendChild(root);
    await act(async () => {
      await startConfigView(app, root);
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    await act(async () => app.onhostcontextchanged({ theme: "light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("the host theme known only once connected (the real ext-apps App) is applied right after connect", async () => {
    // The real App holds the host context only after the ui/initialize handshake: before connect()
    // resolves, getHostContext() is undefined, and connect() fires no onhostcontextchanged.
    const { app } = mockApp();
    let connected = false;
    (app as unknown as { getHostContext: () => unknown }).getHostContext = () =>
      connected ? { theme: "dark" } : undefined;
    (app as unknown as { connect: () => Promise<void> }).connect = async () => {
      connected = true;
    };
    const root = document.createElement("div");
    document.body.appendChild(root);
    await act(async () => {
      await startConfigView(app, root);
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  const css = readFileSync(join(import.meta.dirname, "config-view.css"), "utf8");
  it("the stylesheet carries the mosaic tokens (light and dark) into the single file", () => {
    expect(css).toMatch(/@import\s+["']@vantageos\/mosaic-tokens\/css["']/);
  });
  it.each([
    ["the table header", /\bth\b[^{]*\{[^}]*var\(--mosaic-color-muted/],
    ["row separators", /\btd\b[^{]*\{[^}]*border-bottom:[^;]*var\(--mosaic-color-border/],
    ["the text colour", /var\(--mosaic-color-foreground/],
    ["the table frame radius", /var\(--mosaic-radius-/],
    ["row hover", /tr:hover[^{]*\{[^}]*var\(--mosaic-color-/],
    ["the font", /var\(--mosaic-font-sans/],
  ])("%s is drawn from a mosaic token", (_part, rx) => {
    expect(css).toMatch(rx);
  });
  it("a narrow viewport keeps the table readable (horizontal scroll inside the frame, never the page)", () => {
    expect(css).toMatch(/\.mosaic-table-frame\s*\{[^}]*overflow-x:\s*auto/);
  });
});

// The assertions above read config-view.css as TEXT: they hold whatever the components render.
// These read the RENDER: the view's real stylesheet is loaded into the document and the rendered
// elements are measured through getComputedStyle, so a dropped wrapper, or a changed or removed
// declaration on these selectors, turns them red. jsdom ignores specificity and shorthands: a rule
// that OVERRIDES them is caught in Chromium by scripts/config-view-smoke.mjs. The single file inlines this same stylesheet at build time
// (main.tsx imports it, vite inlines it); the @import of the tokens is not resolved in jsdom and
// is not needed for these layout declarations.
describe("design, read on the rendered view (config-view.css loaded in the document)", () => {
  let sheet: HTMLStyleElement | undefined;
  // Earlier blocks run startConfigView, which applies a theme: every test here starts with none.
  beforeEach(() => {
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => {
    sheet?.remove();
    sheet = undefined;
    delete document.documentElement.dataset.theme;
  });
  const loadViewStylesheet = () => {
    sheet = document.createElement("style");
    sheet.setAttribute("data-test-config-view-css", "");
    sheet.textContent = readFileSync(join(import.meta.dirname, "config-view.css"), "utf8");
    document.head.appendChild(sheet);
    // Landing: the stylesheet is in the document and parsed into rules, or nothing below proves anything.
    expect(sheet.sheet?.cssRules.length ?? 0).toBeGreaterThan(0);
  };
  const renderList = async () => {
    const { app } = mockApp();
    const view = render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult(listResult));
    const table = within(view.container).getByRole("table");
    // Positive control: the list rendered rows, so a table is there to be framed.
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(1);
    return table;
  };

  it("ConfigList frames its table: the rendered <table> sits inside .mosaic-table-frame, which scrolls sideways", async () => {
    loadViewStylesheet();
    const table = await renderList();
    const frame = table.closest(".mosaic-table-frame");
    expect(frame, "the rendered table has no .mosaic-table-frame ancestor").not.toBeNull();
    expect(getComputedStyle(frame as Element).overflowX).toBe("auto");
  });

  it("the rendered table header cells resolve to position: sticky from the view stylesheet", async () => {
    const table = await renderList();
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.length).toBeGreaterThan(0);
    // Control: without the stylesheet the header is not sticky, so the value below comes from it.
    for (const th of headers) expect(getComputedStyle(th).position).not.toBe("sticky");
    loadViewStylesheet();
    for (const th of headers) expect(getComputedStyle(th).position).toBe("sticky");
  });

  it("applyTheme applies only the host contract's two values: an unknown value leaves data-theme as it was", () => {
    expect(document.documentElement.dataset.theme).toBeUndefined();
    for (const bad of ["purple", "", "DARK", undefined]) {
      expect(() => applyTheme(bad)).not.toThrow();
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    }
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    applyTheme("purple");
    expect(document.documentElement.dataset.theme).toBe("dark");
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("a host context change to an unknown theme keeps the applied theme", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () => app.onhostcontextchanged({ theme: "dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await act(async () => app.onhostcontextchanged({ theme: "purple" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("per-deployment theme (_meta.theme)", () => {
  const styleEls = () => document.head.querySelectorAll("style[data-mosaic-theme]");
  const themed = (theme: unknown) => ({ ...listResult, _meta: { ...listResult._meta, theme } });
  afterEach(() => {
    for (const el of styleEls()) el.remove();
    vi.restoreAllMocks();
  });

  it("writes ONE style element with the light custom properties and a dark block", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult(
        themed({
          schemaVersion: 1,
          light: { "--mosaic-radius-md": "9px" },
          dark: { "--mosaic-color-accent": "#112233" },
        }),
      ),
    );
    expect(styleEls()).toHaveLength(1);
    const css = styleEls()[0]?.textContent;
    expect(css).toContain(':root:not([data-theme="dark"]){--mosaic-radius-md:9px;}');
    expect(css).toContain(':root[data-theme="dark"]{--mosaic-color-accent:#112233;}');
  });

  it("a second result with another theme replaces it, never accumulates", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult(themed({ schemaVersion: 1, light: { "--mosaic-radius-md": "9px" } })),
    );
    await act(async () =>
      app.ontoolresult(themed({ schemaVersion: 1, light: { "--mosaic-radius-md": "2px" } })),
    );
    expect(styleEls()).toHaveLength(1);
    expect(styleEls()[0]?.textContent).toContain("2px");
    expect(styleEls()[0]?.textContent).not.toContain("9px");
  });

  it("a result without a theme removes the element (default look)", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult(themed({ schemaVersion: 1, light: { "--mosaic-radius-md": "9px" } })),
    );
    await act(async () => app.ontoolresult(listResult));
    expect(styleEls()).toHaveLength(0);
  });

  it("no theme at all: nothing is written to the head", async () => {
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolresult(listResult));
    expect(styleEls()).toHaveLength(0);
  });

  it("an invalid theme applies nothing, logs the bad token, shows nothing raw", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app } = mockApp();
    const { container } = render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult(
        themed({
          schemaVersion: 1,
          light: { "--mosaic-color-nope": "red;x", "--mosaic-radius-md": "1px" },
        }),
      ),
    );
    expect(styleEls()).toHaveLength(0);
    expect(err.mock.calls.flat().join(" ")).toContain("--mosaic-color-nope");
    expect(container.textContent).not.toContain("--mosaic-color-nope");
    expect(screen.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
  });

  it("an invalid theme after a valid one removes the previous theme (default tokens)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { app } = mockApp();
    render(<ConfigViewApp app={app} />);
    await act(async () =>
      app.ontoolresult(themed({ schemaVersion: 1, light: { "--mosaic-radius-md": "9px" } })),
    );
    await act(async () => app.ontoolresult(themed({ schemaVersion: 1, light: { "--x": "1" } })));
    expect(styleEls()).toHaveLength(0);
  });
});

// The view follows the tool call it renders (useToolContext store, the SDK handler names):
// pending while the assistant streams arguments, the result once ready, an error otherwise.
// Earlier tests leave startConfigView roots in <body>: every query runs inside this render only.
describe("ConfigViewApp follows the tool call (pending, ready, error, cancelled)", () => {
  it("registers the tool-call handlers BEFORE connect", async () => {
    const { app, calls } = mockApp();
    const root = document.createElement("div");
    document.body.appendChild(root);
    await act(async () => {
      await startConfigView(app, root);
    });
    for (const prop of ["ontoolinputpartial", "ontoolcancelled"]) {
      expect(calls.indexOf(`set:${prop}`)).toBeGreaterThanOrEqual(0);
      expect(calls.indexOf(`set:${prop}`)).toBeLessThan(calls.indexOf("connect"));
    }
    root.remove();
  });

  it("a partial input after load shows the running state, then the result shows the list", async () => {
    const { app } = mockApp();
    const view = within(render(<ConfigViewApp app={app} />).container);
    expect(view.getByRole("status").getAttribute("aria-busy")).toBe("true");
    expect(view.getByRole("status").textContent).toBe("Waiting for data");
    await act(async () => app.ontoolinputpartial({ arguments: { tenant: "Dup" } }));
    expect(view.getByRole("status").textContent).toBe("The tool is running");
    expect(view.queryAllByRole("table")).toHaveLength(0);
    await act(async () => app.ontoolinput({ arguments: { tenant: "Dupont" } }));
    expect(view.getByRole("status").textContent).toBe("The tool is running");
    await act(async () => app.ontoolresult(listResult));
    expect(view.queryAllByRole("status")).toHaveLength(0);
    expect(view.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
    expect(view.queryAllByRole("table")).toHaveLength(1);
  });

  it("an isError result renders the error state, not the list", async () => {
    const { app } = mockApp();
    const view = within(render(<ConfigViewApp app={app} />).container);
    await act(async () => app.ontoolinput({ arguments: {} }));
    await act(async () =>
      app.ontoolresult({ content: [{ type: "text", text: "raw upstream 500" }], isError: true }),
    );
    expect(view.getByRole("alert").textContent).toBe("The tool call failed");
    expect(view.queryAllByText(/raw upstream 500/)).toHaveLength(0);
    expect(view.queryAllByRole("table")).toHaveLength(0);
  });

  it("a cancellation renders the cancelled state, localized", async () => {
    const { app } = mockApp({ locale: "fr-FR" });
    const view = within(render(<ConfigViewApp app={app} />).container);
    await act(async () => app.ontoolinputpartial({ arguments: { q: "x" } }));
    await act(async () => app.ontoolcancelled({ reason: "user action" }));
    expect(view.getByRole("alert").textContent).toBe("L'appel de l'outil a été annulé");
    expect(view.queryAllByRole("status")).toHaveLength(0);
  });

  it("a new input after an error starts a new run, and its result renders", async () => {
    const { app } = mockApp();
    const view = within(render(<ConfigViewApp app={app} />).container);
    await act(async () => app.ontoolinput({ arguments: { n: 1 } }));
    await act(async () => app.ontoolresult({ content: [], isError: true }));
    expect(view.getByRole("alert")).toBeTruthy();
    await act(async () => app.ontoolinput({ arguments: { n: 2 } }));
    expect(view.getByRole("status").textContent).toBe("The tool is running");
    await act(async () => app.ontoolresult(listResult));
    expect(view.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
  });

  it("with the real App shape (addEventListener), the shell's own handlers and the tool state both run", async () => {
    const app = fakeToolApp("listeners", {
      callServerTool: vi.fn(async () => ({})),
      getHostContext: () => undefined,
      connect: vi.fn(async () => {}),
    }) as unknown as AppLike & ReturnType<typeof fakeToolApp>;
    const view = within(render(<ConfigViewApp app={app} />).container);
    await act(async () => app.fire("toolinputpartial", { arguments: { a: 1 } }));
    expect(view.getByRole("status").textContent).toBe("The tool is running");
    await act(async () => app.fire("toolresult", listResult));
    expect(view.getByRole("heading", { name: "Tenant contracts" })).toBeTruthy();
    await act(async () => app.fire("toolinput", { arguments: { b: 2 } }));
    await act(async () => app.fire("toolcancelled", {}));
    expect(view.getByRole("alert").textContent).toBe("The tool call was cancelled");
  });

  it("axe finds 0 WCAG A/AA violations on the running, error and cancelled states", async () => {
    const { app } = mockApp();
    const { container } = render(<ConfigViewApp app={app} />);
    await act(async () => app.ontoolinputpartial({ arguments: {} }));
    expect(await wcagViolations(container)).toEqual([]);
    await act(async () => app.ontoolresult({ content: [], isError: true }));
    expect(await wcagViolations(container)).toEqual([]);
    await act(async () => app.ontoolinput({ arguments: { again: 1 } }));
    await act(async () => app.ontoolcancelled({}));
    expect(await wcagViolations(container)).toEqual([]);
  });
});
