import { App } from "@modelcontextprotocol/ext-apps";
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { describe, expect, it } from "vitest";
import { callToolContract } from "../../../host/call-tool.contract.js";
import type { CallToolBridge, UseCallToolResult } from "../../../host/call-tool.js";
import { ToolError, useCallTool } from "./index.js";

// Real preact (h + preact/hooks), no React in the loop: the parity claim is proven on the
// preact runtime itself, by the SAME contract the React hook passes.
callToolContract("preact", async (bridge, options) => {
  const host = document.createElement("div");
  let latest: UseCallToolResult | undefined;
  function View({ b }: { b: CallToolBridge | undefined }) {
    latest = useCallTool(b, options);
    return null;
  }
  await act(() => {
    render(h(View, { b: bridge }), host);
  });
  return {
    current: () => {
      if (!latest) throw new Error("the preact view never rendered");
      return latest;
    },
    act: async (fn) => {
      await act(async () => {
        await fn();
      });
    },
    setBridge: async (b) => {
      await act(() => {
        render(h(View, { b }), host);
      });
    },
    unmount: async () => {
      await act(() => {
        render(null, host);
      });
    },
  };
});

describe("useCallTool (preact) with the real ext-apps App", () => {
  it("accepts the App as its bridge", async () => {
    const app = new App({ name: "t", version: "0" }, {});
    const host = document.createElement("div");
    let pending: boolean | undefined;
    function View() {
      pending = useCallTool(app).isPending;
      return null;
    }
    await act(() => {
      render(h(View, null), host);
    });
    expect(pending).toBe(false);
    expect(new ToolError({ toolName: "t", detail: "d", message: "m" })).toBeInstanceOf(Error);
  });
});
