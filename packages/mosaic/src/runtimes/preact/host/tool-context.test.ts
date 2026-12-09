import { h, render } from "preact";
import { act } from "preact/test-utils";
import { describe, expect, it, vi } from "vitest";
import { fakeToolApp } from "../../../host/tool-context.fake.js";
import { createToolContextStore, getToolContextStore, useToolContext } from "./index.js";

// Real preact (h + preact/hooks), no React in the loop: the parity claim is proven on the
// preact runtime itself, with the same scenarios as the react hook test.
type App = ReturnType<typeof fakeToolApp>;

function mount(app: App | undefined) {
  const host = document.createElement("div");
  let last: ReturnType<typeof useToolContext<{ city: string }>> | undefined;
  function View() {
    const tool = useToolContext<{ city: string }>(app);
    last = tool;
    return h(
      "p",
      null,
      `${tool.status}|${tool.partialInput?.city ?? "-"}|${tool.input?.city ?? "-"}|${String(
        tool.result?.structuredContent?.temp ?? "-",
      )}`,
    );
  }
  return {
    host,
    current: () => last,
    async render() {
      await act(() => {
        render(h(View, null), host);
      });
    },
  };
}

describe.each(["listeners", "setters"] as const)("useToolContext, preact (%s app)", (mode) => {
  it("follows partial input, input, result through a rendered view", async () => {
    const app = fakeToolApp(mode);
    const view = mount(app);
    await view.render();
    expect(view.host.textContent).toBe("pending|-|-|-");
    await act(() => app.fire("toolinputpartial", { arguments: { city: "Pa" } }));
    expect(view.host.textContent).toBe("pending|Pa|-|-");
    await act(() => app.fire("toolinput", { arguments: { city: "Paris" } }));
    expect(view.host.textContent).toBe("pending|Pa|Paris|-");
    await act(() => app.fire("toolresult", { content: [], structuredContent: { temp: 12 } }));
    expect(view.host.textContent).toBe("ready|Pa|Paris|12");
  });

  it("reports an isError result and a cancellation as their own states", async () => {
    const app = fakeToolApp(mode);
    const view = mount(app);
    await view.render();
    await act(() => app.fire("toolinput", { arguments: { first: true } }));
    await act(() =>
      app.fire("toolresult", { content: [{ type: "text", text: "boom" }], isError: true }),
    );
    expect(view.current()?.status).toBe("error");
    expect(view.current()?.error).toEqual({ kind: "tool-error", message: "boom" });
    await act(() => app.fire("toolinput", { arguments: { again: true } }));
    expect(view.current()?.status).toBe("pending");
    await act(() => app.fire("toolcancelled", { reason: "timeout" }));
    expect(view.current()?.status).toBe("cancelled");
    expect(view.current()?.error).toEqual({ kind: "cancelled", message: "timeout" });
  });

  it("keeps a handler set on the app before the hook", async () => {
    const app = fakeToolApp(mode);
    const previous = vi.fn();
    app.ontoolresult = previous;
    const view = mount(app);
    await view.render();
    await act(() => app.fire("toolresult", { content: [] }));
    expect(previous).toHaveBeenCalledTimes(1);
    expect(view.current()?.status).toBe("ready");
  });

  it("reads the store created for the app before render (registered before connect)", async () => {
    const app = fakeToolApp(mode);
    const store = getToolContextStore(app);
    app.fire("toolinputpartial", { arguments: { city: "early" } });
    const view = mount(app);
    await view.render();
    expect(view.host.textContent).toBe("pending|early|-|-");
    expect(store).toBe(getToolContextStore(app));
  });

  // The effect subscribes, then re-checks once (sync()): a notification fired after render
  // but before the effect subscribed must not be lost. Removing that re-check turns this red.
  it("a notification between render and subscription is shown once the effect subscribes", async () => {
    const app = fakeToolApp(mode);
    const host = document.createElement("div");
    function View2() {
      const tool = useToolContext<{ city: string }>(app);
      return h("p", null, `${tool.status}|${tool.input?.city ?? "-"}`);
    }
    await act(() => {
      render(h(View2, null), host);
      app.fire("toolinput", { arguments: { city: "Lyon" } });
    });
    expect(host.textContent).toBe("pending|Lyon");
  });
});

describe("useToolContext, preact: absent app", () => {
  it("renders pending with no app at all", async () => {
    const view = mount(undefined);
    await view.render();
    expect(view.host.textContent).toBe("pending|-|-|-");
  });

  it("exports the framework-neutral store from preact/host", () => {
    expect(typeof createToolContextStore).toBe("function");
  });
});
