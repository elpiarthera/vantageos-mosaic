import { act, render, renderHook } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fakeToolApp } from "../../../host/tool-context.fake.js";
import { createToolContextStore, getToolContextStore, useToolContext } from "./index.js";

describe.each(["listeners", "setters"] as const)("useToolContext, react (%s app)", (mode) => {
  it("follows partial input, input, result through a rendered view", () => {
    const app = fakeToolApp(mode);
    function View() {
      const tool = useToolContext<{ city: string }>(app);
      return (
        <p>
          {tool.status}|{tool.partialInput?.city ?? "-"}|{tool.input?.city ?? "-"}|
          {String(tool.result?.structuredContent?.temp ?? "-")}
        </p>
      );
    }
    const { container } = render(<View />);
    expect(container.textContent).toBe("pending|-|-|-");
    act(() => app.fire("toolinputpartial", { arguments: { city: "Pa" } }));
    expect(container.textContent).toBe("pending|Pa|-|-");
    act(() => app.fire("toolinput", { arguments: { city: "Paris" } }));
    expect(container.textContent).toBe("pending|Pa|Paris|-");
    act(() => app.fire("toolresult", { content: [], structuredContent: { temp: 12 } }));
    expect(container.textContent).toBe("ready|Pa|Paris|12");
  });

  it("reports an isError result and a cancellation as their own states", () => {
    const app = fakeToolApp(mode);
    const { result } = renderHook(() => useToolContext(app));
    act(() => app.fire("toolinput", { arguments: { first: true } }));
    act(() => app.fire("toolresult", { content: [{ type: "text", text: "boom" }], isError: true }));
    expect(result.current.status).toBe("error");
    expect(result.current.error).toEqual({ kind: "tool-error", message: "boom" });
    act(() => app.fire("toolinput", { arguments: { again: true } }));
    expect(result.current.status).toBe("pending");
    act(() => app.fire("toolcancelled", { reason: "timeout" }));
    expect(result.current.status).toBe("cancelled");
    expect(result.current.error).toEqual({ kind: "cancelled", message: "timeout" });
  });

  it("keeps a handler set on the app before the hook", () => {
    const app = fakeToolApp(mode);
    const previous = vi.fn();
    app.ontoolresult = previous;
    const { result } = renderHook(() => useToolContext(app));
    act(() => app.fire("toolresult", { content: [] }));
    expect(previous).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("ready");
  });

  it("reads the store created for the app before render (registered before connect)", () => {
    const app = fakeToolApp(mode);
    const store = getToolContextStore(app);
    app.fire("toolinputpartial", { arguments: { early: 1 } });
    const { result } = renderHook(() => useToolContext(app));
    expect(result.current.partialInput).toEqual({ early: 1 });
    expect(store).toBe(getToolContextStore(app));
  });
});

describe("useToolContext, react: absent app", () => {
  it("renders pending with no app at all", () => {
    const { result } = renderHook(() => useToolContext(undefined));
    expect(result.current.status).toBe("pending");
    expect(result.current.input).toBeUndefined();
  });

  it("exports the framework-neutral store from react/host", () => {
    expect(typeof createToolContextStore).toBe("function");
  });
});
