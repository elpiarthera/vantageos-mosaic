import { App } from "@modelcontextprotocol/ext-apps";
import { describe, expect, it, vi } from "vitest";
import { textBlock } from "./model-context.js";
import { recordingApp, settle, stateUpdate } from "./view-model-context.contract.js";
import {
  VIEW_STATE_KEY,
  composeViewModelContext,
  createContributionId,
  viewModelContextStore,
} from "./view-model-context.js";

// Spec: openai-mcp-ext-spec.md l.945 — `ui/update-model-context` is idempotent: each call replaces
// the app's previous context. ext-apps 2.0.4 `App.updateModelContext` (dist/src/app.d.ts l.897-899):
// "Only the last update is sent; each call overwrites any previous context." So the store always
// sends the WHOLE composition, never a delta.
describe("composeViewModelContext", () => {
  it("composes blocks, then the view state as structuredContent + an assistant-only text block", () => {
    const a = textBlock("a");
    expect(composeViewModelContext([a], { tab: "x" })).toEqual({
      content: [a, ...(stateUpdate({ tab: "x" }).content ?? [])],
      structuredContent: { [VIEW_STATE_KEY]: { tab: "x" } },
    });
  });

  it("an empty view state adds nothing; nothing at all is an empty content (clears)", () => {
    const a = textBlock("a");
    expect(composeViewModelContext([a], {})).toEqual({ content: [a] });
    expect(composeViewModelContext([], {})).toEqual({ content: [] });
  });
});

describe("viewModelContextStore", () => {
  it("returns one store per app, a distinct one per app", () => {
    const one = recordingApp().app;
    const two = recordingApp().app;
    expect(viewModelContextStore(one)).toBe(viewModelContextStore(one));
    expect(viewModelContextStore(one)).not.toBe(viewModelContextStore(two));
  });

  it("subscribe/getSnapshot: a new immutable snapshot per change, listeners told the key", () => {
    const store = viewModelContextStore(recordingApp().app);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const before = store.getSnapshot();
    store.set("k", 1);
    const after = store.getSnapshot();
    expect(before).toEqual({});
    expect(after).toEqual({ k: 1 });
    expect(after).not.toBe(before);
    expect(Object.isFrozen(after)).toBe(true);
    expect(listener).toHaveBeenCalledWith("k");
    // the same value is not a change
    store.set("k", 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(after);
    off();
    store.set("k", 2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.has("k")).toBe(true);
    expect(store.get("k")).toBe(2);
    expect(store.has("other")).toBe(false);
  });

  it("contributions compose parent before children, siblings in registration order", async () => {
    const { app, calls } = recordingApp();
    const store = viewModelContextStore(app);
    const [p, c1, c2, r2] = [1, 2, 3, 4].map(() => createContributionId());
    // children register before their parent (effects run bottom-up)
    store.setContribution(c1 as string, p as string, [textBlock("c1")]);
    store.setContribution(c2 as string, p as string, [textBlock("c2")]);
    store.setContribution(p as string, null, [textBlock("p")]);
    store.setContribution(r2 as string, null, [textBlock("r2")]);
    await store.flush();
    expect(calls).toEqual([
      { content: [textBlock("p"), textBlock("c1"), textBlock("c2"), textBlock("r2")] },
    ]);
    // re-setting keeps the position
    store.setContribution(c1 as string, p as string, [textBlock("c1'")]);
    store.removeContribution(c2 as string);
    await store.flush();
    expect(calls.at(-1)).toEqual({
      content: [textBlock("p"), textBlock("c1'"), textBlock("r2")],
    });
  });

  it("flush() resolves once the pending update has been sent; nothing pending resolves at once", async () => {
    const { app, calls } = recordingApp();
    const store = viewModelContextStore(app);
    await store.flush();
    expect(calls).toEqual([]);
    store.set("n", 1);
    await store.flush();
    expect(calls).toEqual([stateUpdate({ n: 1 })]);
  });

  it("accepts the real ext-apps App (structural HostAppLike)", async () => {
    const app = new App({ name: "t", version: "0" }, {});
    const store = viewModelContextStore(app);
    expect(store.getSnapshot()).toEqual({});
    await settle();
  });

  // Module doc: "a refused update is forgotten, so the next change sends the composition again".
  // Without the reset, a view that changes and changes back after a refusal leaves the host with no context.
  it("after a refused update, changing back to the refused composition sends it again", async () => {
    let refuse = true;
    const updateModelContext = vi.fn(() =>
      refuse ? Promise.reject(new Error("refused")) : Promise.resolve(),
    );
    const store = viewModelContextStore({ updateModelContext } as never);
    store.set("tab", "a");
    await store.flush();
    refuse = false;
    store.set("tab", "b");
    store.set("tab", "a");
    await store.flush();
    expect(updateModelContext).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(updateModelContext.mock.calls[1])).toContain('"tab":"a"');
  });

  // compose(): "A contribution whose parent is not registered composes at the root, never dropped".
  it("a contribution whose parent is not registered still composes", () => {
    const store = viewModelContextStore({ updateModelContext: () => Promise.resolve() } as never);
    store.setContribution("child", "gone-parent", [textBlock("orphan block")]);
    expect(JSON.stringify(store.compose())).toContain("orphan block");
  });

  // [id, parentId] in registration order -> the ids in the order they compose, each exactly once.
  it.each([
    ["its own parent", [["self", "self"]], ["self"]],
    [
      "two parents of each other",
      [
        ["a", "b"],
        ["b", "a"],
      ],
      ["a", "b"],
    ],
    [
      "a cycle of three",
      [
        ["a", "c"],
        ["b", "a"],
        ["c", "b"],
      ],
      ["a", "b", "c"],
    ],
    [
      "a child registered before the cycle it hangs from",
      [
        ["child", "a"],
        ["a", "b"],
        ["b", "a"],
      ],
      ["a", "child", "b"],
    ],
    [
      "a cycle beside a normal tree",
      [
        ["a", "a"],
        ["leaf", "root"],
        ["root", null],
      ],
      ["root", "leaf", "a"],
    ],
    [
      "two separate cycles",
      [
        ["a", "a"],
        ["b", "c"],
        ["c", "b"],
      ],
      ["a", "b", "c"],
    ],
  ] as [string, [string, string | null][], string[]][])(
    "a contribution in a parent cycle still composes, exactly once: %s",
    (_name, registered, expected) => {
      const store = viewModelContextStore({ updateModelContext: () => Promise.resolve() } as never);
      for (const [id, parentId] of registered) store.setContribution(id, parentId, [textBlock(id)]);
      expect(store.compose()).toEqual({ content: expected.map((id) => textBlock(id)) });
    },
  );
});
