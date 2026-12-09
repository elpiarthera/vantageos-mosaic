/**
 * Behaviour contract of `useViewTool`, run against EACH runtime (React and Preact) by its own test
 * file: the same scenarios, the same assertions, so "the two hooks behave the same" is proven by
 * one suite passing twice, never by two suites that could drift apart.
 *
 * The host is a fake ext-apps `App` carrying the SDK's own member names (ext-apps 2.0.4,
 * `dist/src/app.d.ts`): the `onlisttools` / `oncalltool` handler slots the host's `tools/list` and
 * `tools/call` requests reach, `sendToolListChanged`, `getHostCapabilities` (defined once the
 * `ui/initialize` handshake is done) and `getHostContext`.
 *
 * Test helper only: not exported by any entry, not shipped.
 */
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ToolCallResult } from "./call-tool.js";
import type { ViewToolDefinition, ViewToolsAppLike } from "./view-tools.js";

/** One mounted component calling `useViewTool(app, tool)`. */
export interface ViewToolProbe {
  /** Stable element key. */
  k: string;
  app: ViewToolsAppLike | null | undefined;
  // biome-ignore lint/suspicious/noExplicitAny: a probe carries any tool's definition
  tool: ViewToolDefinition<any>;
}

export interface ViewToolHarness {
  /** Mounts, or re-renders, the view with these components (each in its own error boundary). */
  render(probes: ViewToolProbe[]): Promise<void>;
  /** Errors caught by the error boundaries, in order. */
  errors(): unknown[];
  unmount(): Promise<void>;
}

export type MountViewTools = () => ViewToolHarness;

type ListedTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
};

/** A fake ext-apps `App`: the SDK's handler slots, `sendToolListChanged` recorded. */
export function fakeToolsApp(opts: { locale?: string; connected?: boolean } = {}) {
  const connected = opts.connected ?? true;
  const app = {
    onlisttools: undefined as unknown,
    oncalltool: undefined as unknown,
    sendToolListChanged: vi.fn(async (_params?: Record<string, unknown>) => {}),
    getHostCapabilities: () => (connected ? {} : undefined),
    getHostContext: () => ({ locale: opts.locale ?? "en" }),
  };
  return app;
}

type FakeToolsApp = ReturnType<typeof fakeToolsApp>;

/** What the host receives for `tools/list`, through the handler the SDK would call. */
export async function listTools(app: FakeToolsApp): Promise<ListedTool[]> {
  const handler = app.onlisttools as
    | ((params: unknown, extra: unknown) => Promise<{ tools: ListedTool[] }>)
    | undefined;
  if (typeof handler !== "function") throw new Error("no onlisttools handler was set on the app");
  return (await handler({}, {})).tools;
}

/** What the host receives for `tools/call`, through the handler the SDK would call. */
export async function callTool(
  app: FakeToolsApp,
  name: string,
  args?: Record<string, unknown>,
): Promise<ToolCallResult> {
  const handler = app.oncalltool as
    | ((params: unknown, extra: unknown) => Promise<ToolCallResult>)
    | undefined;
  if (typeof handler !== "function") throw new Error("no oncalltool handler was set on the app");
  return handler(args === undefined ? { name } : { name, arguments: args }, {});
}

/** Lets microtasks and one macrotask run: a coalesced notification is sent by then. */
export const settle = () => new Promise<void>((r) => setTimeout(r, 0));

const text = (r: ToolCallResult) =>
  (r.content ?? []).map((b) => (b as { text?: string }).text ?? "").join("\n");

const GreetInput = z.object({
  name: z.string().min(1),
  times: z.number().int().positive().default(1),
});

function greetTool(
  handler: ViewToolDefinition<typeof GreetInput>["handler"],
  name = "greet",
): ViewToolDefinition<typeof GreetInput> {
  return {
    name,
    title: { en: "Greet", fr: "Saluer" },
    description: { en: "Greet someone in the view.", fr: "Salue quelqu'un dans la vue." },
    inputSchema: GreetInput,
    handler,
  };
}

// Compile-time proof that the handler input is inferred from the Zod schema (tsc --noEmit).
greetTool((input) => {
  const name: string = input.name;
  const times: number = input.times;
  // @ts-expect-error `nope` is not part of the inferred input
  input.nope;
  return `${name} x${times}`;
});

export function viewToolContract(runtime: string, mount: MountViewTools): void {
  describe(`useViewTool (${runtime})`, () => {
    it("registers the tool on mount: the host lists it with the JSON schema of its input", async () => {
      const app = fakeToolsApp();
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(() => "hi") }]);
      await settle();
      const tools = await listTools(app);
      expect(tools).toHaveLength(1);
      expect(tools[0]).toMatchObject({
        name: "greet",
        title: "Greet / Saluer",
        description: "Greet someone in the view. / Salue quelqu'un dans la vue.",
        inputSchema: {
          type: "object",
          properties: { name: { type: "string" }, times: { type: "integer" } },
          required: ["name"],
        },
      });
      await h.unmount();
    });

    it("unregisters on unmount and notifies the host that the list changed", async () => {
      const app = fakeToolsApp();
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(() => "hi") }]);
      await settle();
      const afterMount = app.sendToolListChanged.mock.calls.length;
      expect(afterMount).toBe(1);
      await h.render([]);
      await settle();
      expect(await listTools(app)).toEqual([]);
      expect(app.sendToolListChanged).toHaveBeenCalledTimes(afterMount + 1);
      const r = await callTool(app, "greet", { name: "Ada" });
      expect(r.isError).toBe(true);
      await h.unmount();
    });

    it("tools mounted in one render are announced by ONE coalesced notification", async () => {
      const app = fakeToolsApp();
      const h = mount();
      await h.render([
        { k: "a", app, tool: greetTool(() => "a", "tool_a") },
        { k: "b", app, tool: greetTool(() => "b", "tool_b") },
        { k: "c", app, tool: greetTool(() => "c", "tool_c") },
      ]);
      await settle();
      expect((await listTools(app)).map((t) => t.name)).toEqual(["tool_a", "tool_b", "tool_c"]);
      expect(app.sendToolListChanged).toHaveBeenCalledTimes(1);
      await h.unmount();
    });

    it("a valid call runs the handler with the parsed, typed input and returns its result", async () => {
      const app = fakeToolsApp();
      const handler = vi.fn(async (input: z.output<typeof GreetInput>) => ({
        content: [{ type: "text" as const, text: `Hello ${input.name} x${input.times}` }],
        structuredContent: { greeted: input.name },
      }));
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(handler) }]);
      await settle();
      const r = await callTool(app, "greet", { name: "Ada" });
      expect(handler).toHaveBeenCalledTimes(1);
      // `times` comes from the schema's default: the handler receives Zod's OUTPUT
      expect(handler.mock.calls[0]?.[0]).toEqual({ name: "Ada", times: 1 });
      expect(r).toEqual({
        content: [{ type: "text", text: "Hello Ada x1" }],
        structuredContent: { greeted: "Ada" },
      });
      // a string return is wrapped in one text block
      await h.render([{ k: "a", app, tool: greetTool((input) => `Hi ${input.name}`) }]);
      expect(await callTool(app, "greet", { name: "Bo" })).toEqual({
        content: [{ type: "text", text: "Hi Bo" }],
      });
      await h.unmount();
    });

    it("an invalid input is refused with isError naming the issues; the handler never runs", async () => {
      const app = fakeToolsApp();
      const handler = vi.fn(() => "never");
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(handler) }]);
      await settle();
      const r = await callTool(app, "greet", { name: 42, times: -1 });
      expect(r.isError).toBe(true);
      expect(text(r)).toContain("greet");
      expect(text(r)).toContain("name");
      expect(text(r)).toContain("times");
      expect(text(r)).toMatch(/^Invalid tool arguments/);
      const missing = await callTool(app, "greet");
      expect(missing.isError).toBe(true);
      expect(text(missing)).toContain("name");
      expect(handler).not.toHaveBeenCalled();
      await h.unmount();
    });

    it("the refusal is localized from the host locale", async () => {
      const app = fakeToolsApp({ locale: "fr-FR" });
      const handler = vi.fn(() => "never");
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(handler) }]);
      await settle();
      const r = await callTool(app, "greet", {});
      expect(r.isError).toBe(true);
      expect(text(r)).toMatch(/^Arguments d'outil invalides/);
      expect(text(r)).toContain("name");
      expect(handler).not.toHaveBeenCalled();
      await h.unmount();
    });

    it("a throwing handler yields an isError result, never an uncaught error", async () => {
      const app = fakeToolsApp();
      const h = mount();
      await h.render([
        {
          k: "a",
          app,
          tool: greetTool(() => {
            throw new Error("the view is busy");
          }),
        },
        {
          k: "b",
          app,
          tool: greetTool(async () => Promise.reject(new Error("async refusal")), "greet_async"),
        },
      ]);
      await settle();
      const r = await callTool(app, "greet", { name: "Ada" });
      expect(r.isError).toBe(true);
      expect(text(r)).toContain("the view is busy");
      const r2 = await callTool(app, "greet_async", { name: "Ada" });
      expect(r2.isError).toBe(true);
      expect(text(r2)).toContain("async refusal");
      await h.unmount();
    });

    it("a second registration of the same name is refused loudly; the first stays", async () => {
      const app = fakeToolsApp();
      const first = vi.fn(() => "first");
      const second = vi.fn(() => "second");
      const h = mount();
      await h.render([
        { k: "a", app, tool: greetTool(first) },
        { k: "b", app, tool: greetTool(second) },
      ]);
      await settle();
      expect(h.errors()).toHaveLength(1);
      expect(String((h.errors()[0] as Error).message)).toMatch(/"greet".*already registered/);
      expect((await listTools(app)).map((t) => t.name)).toEqual(["greet"]);
      expect(text(await callTool(app, "greet", { name: "Ada" }))).toBe("first");
      expect(second).not.toHaveBeenCalled();
      await h.unmount();
    });

    it("keeps the latest handler without re-registering on every render", async () => {
      const app = fakeToolsApp();
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(() => "v1") }]);
      await settle();
      expect(app.sendToolListChanged).toHaveBeenCalledTimes(1);
      await h.render([{ k: "a", app, tool: greetTool(() => "v2") }]);
      await h.render([{ k: "a", app, tool: greetTool(() => "v3") }]);
      await settle();
      expect(text(await callTool(app, "greet", { name: "Ada" }))).toBe("v3");
      expect(app.sendToolListChanged).toHaveBeenCalledTimes(1);
      await h.unmount();
    });

    it("before the handshake the host is not notified (it lists the tools once connected)", async () => {
      const app = fakeToolsApp({ connected: false });
      const h = mount();
      await h.render([{ k: "a", app, tool: greetTool(() => "hi") }]);
      await settle();
      expect((await listTools(app)).map((t) => t.name)).toEqual(["greet"]);
      expect(app.sendToolListChanged).not.toHaveBeenCalled();
      await h.unmount();
    });

    it("with no app the component renders and nothing is registered", async () => {
      const h = mount();
      await h.render([{ k: "a", app: undefined, tool: greetTool(() => "hi") }]);
      await h.render([{ k: "a", app: null, tool: greetTool(() => "hi") }]);
      await settle();
      expect(h.errors()).toEqual([]);
      await h.unmount();
    });
  });
}
