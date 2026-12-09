import { App } from "@modelcontextprotocol/ext-apps";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, expectTypeOf, it } from "vitest";
import { callToolContract } from "../../../host/call-tool.contract.js";
import type { CallToolBridge, CallToolOptions } from "../../../host/call-tool.js";
import { ToolError, useCallTool } from "./index.js";

callToolContract("react", async (bridge, options?: CallToolOptions) => {
  const { result, rerender, unmount } = renderHook(
    ({ b }: { b: CallToolBridge | undefined }) => useCallTool(b, options),
    { initialProps: { b: bridge } },
  );
  return {
    current: () => result.current,
    act: async (fn) => {
      await act(async () => {
        await fn();
      });
    },
    setBridge: async (b) => {
      rerender({ b });
    },
    unmount: async () => {
      unmount();
    },
  };
});

/** A tool map declared as an INTERFACE (no index signature): the constraint must accept it. */
interface DemoTools {
  refresh: { args: { id: number }; structuredContent: { count: number } };
  ping: { args: Record<string, never> };
}

describe("useCallTool typing (react)", () => {
  it("accepts the real ext-apps App as its bridge", () => {
    const app = new App({ name: "t", version: "0" }, {});
    const bridge: CallToolBridge = app;
    const { result } = renderHook(() => useCallTool(app));
    expect(typeof bridge.callServerTool).toBe("function");
    expect(result.current.isPending).toBe(false);
  });

  it("types call(name, args) by the tool map; untyped use stays open", () => {
    // Never invoked: the assertions are the compiler's (tsc --noEmit over the test files).
    function typedView() {
      const tool = useCallTool<DemoTools>(undefined);
      void tool.call("refresh", { id: 1 });
      // @ts-expect-error wrong argument type for `refresh`
      void tool.call("refresh", { id: "1" });
      // @ts-expect-error unknown tool name
      void tool.call("nope", {});
      return async () => {
        const out = await tool.call("refresh", { id: 1 });
        if (out.ok)
          expectTypeOf(out.data.structuredContent).toEqualTypeOf<{ count: number } | undefined>();
        else expectTypeOf(out.error).toEqualTypeOf<ToolError>();
      };
    }
    function untypedView() {
      const tool = useCallTool(undefined);
      void tool.call("anything", { free: true });
    }
    expect(typeof typedView).toBe("function");
    expect(typeof untypedView).toBe("function");
  });

  it("ToolError is exported from react/host and is an Error", () => {
    const e = new ToolError({ toolName: "t", detail: "d", message: "m" });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("ToolError");
  });
});
