import { act, renderHook } from "@testing-library/react";
import { h, render } from "preact";
import * as preactHooks from "preact/hooks";
import { act as preactAct } from "preact/test-utils";
import * as React from "react";
import { describe, expect, it } from "vitest";
import { deferredBridge } from "./call-tool.contract.js";
import {
  type CallToolBridge,
  type CallToolHookPrimitives,
  type ToolCallOutcome,
  ToolError,
  createUseCallTool,
  runToolCall,
} from "./call-tool.js";
import * as hostEntry from "./host-context.js";

describe("ToolError", () => {
  it("is an Error carrying the tool name, the detail, the raw result and the cause", () => {
    const result = { isError: true, content: [] };
    const cause = new Error("x");
    const e = new ToolError({ toolName: "t", detail: "d", message: "m", result, cause });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("ToolError");
    expect(e.message).toBe("m");
    expect(e.toolName).toBe("t");
    expect(e.detail).toBe("d");
    expect(e.result).toBe(result);
    expect(e.cause).toBe(cause);
  });
});

describe("runToolCall (framework-neutral)", () => {
  it("returns the result of a successful call", async () => {
    const bridge: CallToolBridge = { callServerTool: async () => ({ content: [] }) };
    await expect(runToolCall(bridge, "t", { a: 1 })).resolves.toEqual({
      ok: true,
      data: { content: [] },
    });
  });

  it("an isError result is a failure; its text blocks are the detail", async () => {
    const res = {
      isError: true,
      content: [
        { type: "text", text: "one" },
        { type: "image", data: "x" },
        { type: "text", text: "two" },
      ],
    };
    const out = await runToolCall({ callServerTool: async () => res }, "t", {}, "fr");
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.detail).toBe("one\ntwo");
    expect(out.error.message).toBe("L'appel de l'outil a échoué: one\ntwo");
    expect(out.error.result).toBe(res);
  });

  it("a bridge throwing synchronously, or rejecting with a non-Error, is a failure", async () => {
    const sync: CallToolBridge = {
      callServerTool: () => {
        throw new Error("sync");
      },
    };
    const a = await runToolCall(sync, "t", {});
    expect(a.ok ? undefined : a.error.detail).toBe("sync");
    const b = await runToolCall({ callServerTool: () => Promise.reject("plain") }, "t", {});
    expect(b.ok ? undefined : b.error.detail).toBe("plain");
  });

  it("no bridge: a failure with the localized no-bridge detail", async () => {
    const out = await runToolCall(undefined, "t", {});
    expect(out.ok ? undefined : out.error.message).toBe("The tool call failed: no host bridge");
    const nul = await runToolCall(null, "t", {});
    expect(nul.ok).toBe(false);
  });

  it("the framework-neutral parts are exported by the /host entry (host-context.ts)", () => {
    expect(hostEntry.runToolCall).toBe(runToolCall);
    expect(hostEntry.ToolError).toBe(ToolError);
    expect(hostEntry.createUseCallTool).toBe(createUseCallTool);
  });
});

/**
 * "No state update after unmount", proven at the setter: every runtime's useState is wrapped so
 * each setter call is recorded. Neither React 19 nor Preact warns on such an update, so a render
 * count cannot see it; the recorded setter calls can.
 */
function spiedPrimitives(base: {
  useState: CallToolHookPrimitives["useState"];
  useRef: CallToolHookPrimitives["useRef"];
  useEffect: CallToolHookPrimitives["useEffect"];
}) {
  const sets: unknown[] = [];
  const primitives = {
    useRef: base.useRef,
    useEffect: base.useEffect,
    useState: ((init: unknown) => {
      const [s, set] = base.useState(init);
      return [
        s,
        (next: unknown) => {
          sets.push(next);
          set(next);
        },
      ];
    }) as CallToolHookPrimitives["useState"],
  };
  return { sets, primitives };
}

describe("createUseCallTool: no state update after unmount", () => {
  it("react", async () => {
    const { sets, primitives } = spiedPrimitives(React);
    const useCallTool = createUseCallTool(primitives);
    const { bridge, at } = deferredBridge();
    const { result, unmount } = renderHook(() => useCallTool(bridge));
    let p: Promise<ToolCallOutcome> | undefined;
    act(() => {
      p = result.current.call("t", {});
    });
    const before = sets.length;
    expect(before).toBeGreaterThan(0);
    unmount();
    at(0).resolve({ content: [] });
    await p;
    expect(sets.length).toBe(before);
  });

  it("preact", async () => {
    const { sets, primitives } = spiedPrimitives(preactHooks);
    const useCallTool = createUseCallTool(primitives);
    const { bridge, at } = deferredBridge();
    const host = document.createElement("div");
    let call: ReturnType<typeof useCallTool>["call"] | undefined;
    function View() {
      call = useCallTool(bridge).call;
      return null;
    }
    await preactAct(() => {
      render(h(View, null), host);
    });
    let p: Promise<ToolCallOutcome> | undefined;
    await preactAct(() => {
      p = call?.("t", {});
    });
    const before = sets.length;
    expect(before).toBeGreaterThan(0);
    await preactAct(() => {
      render(null, host);
    });
    at(0).resolve({ content: [] });
    await p;
    expect(sets.length).toBe(before);
  });
});
