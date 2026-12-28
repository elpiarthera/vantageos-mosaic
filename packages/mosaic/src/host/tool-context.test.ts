import { describe, expect, it, vi } from "vitest";
import { fakeToolApp } from "./tool-context.fake.js";
import { createToolContextStore, getToolContextStore } from "./tool-context.js";

// Both shapes a view meets: the real ext-apps App (on* slot + addEventListener) and an AppLike
// with the on* slots only. Every lifecycle assertion runs against both.
const MODES = ["listeners", "setters"] as const;

const okResult = { content: [{ type: "text", text: "done" }], structuredContent: { rows: 3 } };
const errorResult = { content: [{ type: "text", text: "quota exceeded" }], isError: true };

describe.each(MODES)("tool-context store (%s app)", (mode) => {
  it("starts pending with nothing received", () => {
    const store = createToolContextStore(fakeToolApp(mode));
    expect(store.getSnapshot()).toEqual({
      status: "pending",
      partialInput: undefined,
      input: undefined,
      result: undefined,
      error: undefined,
    });
  });

  it("a partial input keeps the status pending and exposes the latest partial arguments", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().status));
    app.fire("toolinputpartial", { arguments: { city: "Par" } });
    app.fire("toolinputpartial", { arguments: { city: "Paris" } });
    expect(store.getSnapshot().status).toBe("pending");
    expect(store.getSnapshot().partialInput).toEqual({ city: "Paris" });
    expect(store.getSnapshot().input).toBeUndefined();
    expect(seen).toEqual(["pending", "pending"]);
  });

  it("input then result: pending, then ready with the input and the result", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolinput", { arguments: { city: "Paris" } });
    expect(store.getSnapshot()).toMatchObject({ status: "pending", input: { city: "Paris" } });
    app.fire("toolresult", okResult);
    expect(store.getSnapshot()).toMatchObject({
      status: "ready",
      input: { city: "Paris" },
      result: okResult,
      error: undefined,
    });
  });

  it("a result carrying isError moves to error, with the text of the result as message", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolinput", { arguments: {} });
    app.fire("toolresult", errorResult);
    expect(store.getSnapshot()).toMatchObject({
      status: "error",
      result: errorResult,
      error: { kind: "tool-error", message: "quota exceeded" },
    });
  });

  it("an isError result with no text content still moves to error, message undefined", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolresult", { content: [], isError: true });
    expect(store.getSnapshot().error).toEqual({ kind: "tool-error", message: undefined });
  });

  it("a cancellation moves to cancelled, with the host's reason", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolinputpartial", { arguments: { q: "x" } });
    app.fire("toolcancelled", { reason: "user action" });
    expect(store.getSnapshot()).toMatchObject({
      status: "cancelled",
      partialInput: { q: "x" },
      error: { kind: "cancelled", message: "user action" },
    });
  });

  it("a new input after a terminal state starts a new pending cycle", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolinput", { arguments: { n: 1 } });
    app.fire("toolresult", okResult);
    app.fire("toolinput", { arguments: { n: 2 } });
    expect(store.getSnapshot()).toEqual({
      status: "pending",
      partialInput: undefined,
      input: { n: 2 },
      result: undefined,
      error: undefined,
    });
    app.fire("toolcancelled", {});
    app.fire("toolinputpartial", { arguments: { n: 3 } });
    expect(store.getSnapshot()).toEqual({
      status: "pending",
      partialInput: { n: 3 },
      input: undefined,
      result: undefined,
      error: undefined,
    });
  });

  // The host may deliver the complete input AFTER the result of the same call (see ConfigViewApp):
  // a cycle that never received its complete input takes it without leaving its terminal state.
  it("a complete input arriving after the result of a cycle that had none attaches to that cycle", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    app.fire("toolresult", okResult);
    app.fire("toolinput", { arguments: { late: true } });
    expect(store.getSnapshot()).toMatchObject({
      status: "ready",
      input: { late: true },
      result: okResult,
    });
  });

  it("a handler set on the app before the store is still called, before the store's", () => {
    const app = fakeToolApp(mode);
    const order: string[] = [];
    const previous = vi.fn(() => order.push("previous"));
    app.ontoolresult = previous;
    app.ontoolinputpartial = previous;
    const store = createToolContextStore(app);
    store.subscribe(() => order.push("store"));
    app.fire("toolinputpartial", { arguments: { a: 1 } });
    app.fire("toolresult", okResult);
    expect(previous).toHaveBeenCalledTimes(2);
    expect(previous).toHaveBeenCalledWith(okResult);
    expect(order).toEqual(["previous", "store", "previous", "store"]);
    expect(store.getSnapshot().status).toBe("ready");
  });

  it("keeps the same snapshot object while nothing changes, and unsubscribes", () => {
    const app = fakeToolApp(mode);
    const store = createToolContextStore(app);
    const first = store.getSnapshot();
    expect(store.getSnapshot()).toBe(first);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    app.fire("toolresult", okResult);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).not.toBe(first);
  });
});

describe("tool-context store registration", () => {
  it("uses addEventListener when the app has it, leaving the on* slots untouched", () => {
    const app = fakeToolApp("listeners");
    const add = vi.fn(app.addEventListener);
    app.addEventListener = add;
    createToolContextStore(app);
    expect(add.mock.calls.map((c) => c[0])).toEqual([
      "toolinputpartial",
      "toolinput",
      "toolresult",
      "toolcancelled",
    ]);
    expect(app.ontoolresult).toBeUndefined();
  });

  it("registers synchronously at creation: a notification fired right after is not lost", () => {
    for (const mode of MODES) {
      const app = fakeToolApp(mode);
      const store = createToolContextStore(app);
      app.fire("toolinputpartial", { arguments: { x: 1 } });
      expect(store.getSnapshot().partialInput).toEqual({ x: 1 });
    }
  });

  it("getToolContextStore returns one store per app", () => {
    const a = fakeToolApp("listeners");
    const b = fakeToolApp("listeners");
    expect(getToolContextStore(a)).toBe(getToolContextStore(a));
    expect(getToolContextStore(a)).not.toBe(getToolContextStore(b));
  });
});
