import { App } from "@modelcontextprotocol/ext-apps";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callTool, fakeToolsApp, listTools, settle } from "./view-tools.contract.js";
import { createViewToolRegistry, getViewToolRegistry } from "./view-tools.js";

const Input = z.object({ q: z.string() });
const tool = (name: string, handler = vi.fn((i: { q: string }) => `found ${i.q}`)) => ({
  name,
  description: "Search the open view. / Cherche dans la vue ouverte.",
  inputSchema: Input,
  handler,
});

describe("view tool registry (framework-neutral)", () => {
  it("one registry per app; it answers tools/list and tools/call through the SDK slots", async () => {
    const app = fakeToolsApp();
    const registry = getViewToolRegistry(app);
    expect(getViewToolRegistry(app)).toBe(registry);
    expect(registry.attached).toBe(true);
    expect(typeof app.onlisttools).toBe("function");
    expect(typeof app.oncalltool).toBe("function");
    const off = registry.register(tool("search"));
    expect((await listTools(app)).map((t) => t.name)).toEqual(["search"]);
    expect(await callTool(app, "search", { q: "x" })).toEqual({
      content: [{ type: "text", text: "found x" }],
    });
    off();
    expect(await listTools(app)).toEqual([]);
  });

  it("subscribe/getSnapshot: a new frozen snapshot per change, listeners told", () => {
    const registry = createViewToolRegistry(fakeToolsApp());
    const seen: number[] = [];
    const unsubscribe = registry.subscribe(() => seen.push(registry.getSnapshot().length));
    const empty = registry.getSnapshot();
    expect(empty).toEqual([]);
    expect(Object.isFrozen(empty)).toBe(true);
    const off = registry.register(tool("a"));
    expect(registry.getSnapshot()).not.toBe(empty);
    expect(registry.getSnapshot().map((t) => t.name)).toEqual(["a"]);
    off();
    off(); // a second unregister is a no-op
    unsubscribe();
    registry.register(tool("b"));
    expect(seen).toEqual([1, 0]);
  });

  it("a duplicate name is refused loudly, and the first registration is kept", () => {
    const registry = createViewToolRegistry(fakeToolsApp());
    registry.register(tool("dup"));
    expect(() => registry.register(tool("dup"))).toThrow(/"dup".*already registered/);
    expect(registry.getSnapshot()).toHaveLength(1);
  });

  it("refuses a definition it cannot advertise: empty name, input schema not an object", () => {
    const registry = createViewToolRegistry(fakeToolsApp());
    expect(() => registry.register({ ...tool(""), name: "" })).toThrow(/name/);
    expect(() =>
      registry.register({ ...tool("s"), inputSchema: z.string() as never, handler: () => "" }),
    ).toThrow(/object/);
    expect(registry.getSnapshot()).toEqual([]);
  });

  it("an explicit JSON schema is advertised as given; Zod still validates", async () => {
    const app = fakeToolsApp();
    const registry = createViewToolRegistry(app);
    const handler = vi.fn(() => "ok");
    const jsonSchema = { type: "object", properties: { q: { type: "string" } }, required: ["q"] };
    registry.register({ ...tool("explicit"), jsonSchema, handler });
    expect((await listTools(app))[0]?.inputSchema).toEqual(jsonSchema);
    expect((await callTool(app, "explicit", { q: 1 })).isError).toBe(true);
    expect(handler).not.toHaveBeenCalled();
  });

  it("an unknown tool is an isError result, not a throw", async () => {
    const app = fakeToolsApp();
    createViewToolRegistry(app);
    const r = await callTool(app, "nope", {});
    expect(r).toEqual({ isError: true, content: [{ type: "text", text: "Unknown tool: nope" }] });
  });

  it("changes in one tick are coalesced; a change and its undo in one tick notify nothing", async () => {
    const app = fakeToolsApp();
    const registry = createViewToolRegistry(app);
    const offA = registry.register(tool("a"));
    registry.register(tool("b"));
    await settle();
    expect(app.sendToolListChanged).toHaveBeenCalledTimes(1);
    offA();
    registry.register(tool("a"));
    await settle();
    expect(app.sendToolListChanged).toHaveBeenCalledTimes(1);
    await registry.flush();
  });

  it("a refused notification is swallowed and sent again on the next change", async () => {
    const app = fakeToolsApp();
    app.sendToolListChanged.mockRejectedValueOnce(new Error("host gone"));
    const registry = createViewToolRegistry(app);
    registry.register(tool("a"));
    await settle();
    registry.register(tool("b"));
    await settle();
    expect(app.sendToolListChanged).toHaveBeenCalledTimes(2);
  });

  it("a host that refuses the handlers leaves a working, detached registry", () => {
    const app: Record<string, unknown> = {};
    for (const prop of ["onlisttools", "oncalltool"]) {
      Object.defineProperty(app, prop, {
        set: () => {
          throw new Error("host has no tools capability");
        },
      });
    }
    const registry = createViewToolRegistry(app);
    expect(registry.attached).toBe(false);
    expect(() => registry.register(tool("a"))).not.toThrow();
    expect(registry.getSnapshot()).toHaveLength(1);
  });

  it("the real ext-apps App takes the handlers when it declares the tools capability", async () => {
    const real = new App({ name: "t", version: "0" }, { tools: { listChanged: true } });
    const registry = createViewToolRegistry(real);
    expect(registry.attached).toBe(true);
    registry.register(tool("search"));
    const list = await (
      real.onlisttools as unknown as (p: unknown, e: unknown) => Promise<{ tools: unknown[] }>
    )({}, {});
    expect(list.tools).toHaveLength(1);
    // not connected: no list_changed is attempted (getHostCapabilities() is undefined)
    await settle();
  });
});
