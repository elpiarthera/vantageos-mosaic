/**
 * Behaviour contract of `useCallTool`, run against EACH runtime (React and Preact) by its own test
 * file: the same scenarios, the same assertions, so "the two hooks behave the same" is proven by
 * one suite passing twice, never by two suites that could drift apart.
 *
 * Test helper only: not exported by any entry, not shipped.
 */
import { describe, expect, it, vi } from "vitest";
import {
  type CallToolBridge,
  type CallToolOptions,
  type ToolCallOutcome,
  type ToolCallResult,
  ToolError,
  type UseCallToolResult,
} from "./call-tool.js";

export interface CallToolHarness {
  /** The hook's value at the last render. */
  current(): UseCallToolResult;
  /** Runs `fn` inside the runtime's `act`, awaiting it. */
  act(fn: () => unknown): Promise<void>;
  /** Re-renders the hook with another bridge. */
  setBridge(bridge: CallToolBridge | undefined): Promise<void>;
  unmount(): Promise<void>;
}

export type MountCallTool = (
  bridge: CallToolBridge | undefined,
  options?: CallToolOptions,
) => Promise<CallToolHarness>;

interface PendingCall {
  params: { name: string; arguments?: Record<string, unknown> };
  resolve(result: ToolCallResult): void;
  reject(reason: unknown): void;
}

/** A bridge whose every call stays pending until the test settles it, in any order. */
export function deferredBridge() {
  const calls: PendingCall[] = [];
  const bridge: CallToolBridge = {
    callServerTool: (params) =>
      new Promise<ToolCallResult>((resolve, reject) => {
        calls.push({ params, resolve, reject });
      }),
  };
  const at = (i: number): PendingCall => {
    const c = calls[i];
    if (!c) throw new Error(`no call #${i} reached the bridge (got ${calls.length})`);
    return c;
  };
  return { bridge, calls, at };
}

const OK_A: ToolCallResult = {
  content: [{ type: "text", text: "A" }],
  structuredContent: { n: 1 },
};
const OK_B: ToolCallResult = {
  content: [{ type: "text", text: "B" }],
  structuredContent: { n: 2 },
};
const IS_ERROR: ToolCallResult = {
  isError: true,
  content: [{ type: "text", text: "quota exceeded" }],
};

export function callToolContract(runtime: string, mount: MountCallTool): void {
  describe(`useCallTool (${runtime})`, () => {
    it("routes the tool name and arguments to callServerTool", async () => {
      const { bridge, calls } = deferredBridge();
      const h = await mount(bridge);
      await h.act(() => {
        void h.current().call("refresh", { id: 7 });
      });
      expect(calls.map((c) => c.params)).toEqual([{ name: "refresh", arguments: { id: 7 } }]);
    });

    it("isPending is true during the call and false after; success sets data", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      expect(h.current().isPending).toBe(false);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        p = h.current().call("refresh", {});
      });
      expect(h.current().isPending).toBe(true);
      await h.act(async () => {
        at(0).resolve(OK_A);
        await p;
      });
      expect(h.current().isPending).toBe(false);
      expect(h.current().data).toEqual(OK_A);
      expect(h.current().error).toBeUndefined();
      await expect(p).resolves.toEqual({ ok: true, data: OK_A });
    });

    it("an isError result surfaces a ToolError naming the tool, carrying the raw result", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        p = h.current().call("refresh", {});
      });
      await h.act(async () => {
        at(0).resolve(IS_ERROR);
        await p;
      });
      const e = h.current().error;
      expect(e).toBeInstanceOf(ToolError);
      expect(e?.toolName).toBe("refresh");
      expect(e?.result).toBe(IS_ERROR);
      expect(e?.detail).toBe("quota exceeded");
      expect(e?.message).toBe("The tool call failed: quota exceeded");
      expect(h.current().data).toBeUndefined();
      expect(h.current().isPending).toBe(false);
      const out = await p;
      expect(out?.ok).toBe(false);
      expect(out && !out.ok ? out.error : undefined).toBe(e);
    });

    it("a thrown error surfaces a ToolError naming the tool, with the cause", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      const boom = new Error("request timed out");
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        p = h.current().call("save", { x: 1 });
      });
      await h.act(async () => {
        at(0).reject(boom);
        await p;
      });
      const e = h.current().error;
      expect(e).toBeInstanceOf(ToolError);
      expect(e?.toolName).toBe("save");
      expect(e?.result).toBeUndefined();
      expect(e?.cause).toBe(boom);
      expect(e?.message).toBe("The tool call failed: request timed out");
    });

    it("no bridge: the call fails visibly with the localized message, never silently", async () => {
      const en = await mount(undefined);
      await en.act(async () => {
        await en.current().call("refresh", {});
      });
      expect(en.current().error?.message).toBe("The tool call failed: no host bridge");
      expect(en.current().error?.toolName).toBe("refresh");
      const fr = await mount(undefined, { locale: "fr" });
      await fr.act(async () => {
        await fr.current().call("refresh", {});
      });
      expect(fr.current().error?.message).toBe(
        "L'appel de l'outil a échoué: aucun pont vers l'hôte",
      );
    });

    it("out of order: a later call resolving first is never overwritten by an earlier one", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let first: Promise<ToolCallOutcome> | undefined;
      let second: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        first = h.current().call("a", {});
        second = h.current().call("b", {});
      });
      await h.act(async () => {
        at(1).resolve(OK_B);
        await second;
      });
      expect(h.current().data).toEqual(OK_B);
      expect(h.current().isPending).toBe(false);
      await h.act(async () => {
        at(0).reject(new Error("late failure"));
        await first;
      });
      expect(h.current().data).toEqual(OK_B);
      expect(h.current().error).toBeUndefined();
      // Each caller still gets ITS OWN outcome.
      await expect(first).resolves.toMatchObject({ ok: false });
      await expect(second).resolves.toEqual({ ok: true, data: OK_B });
    });

    it("in order: an earlier call resolving first leaves the later call pending, data untouched", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let first: Promise<ToolCallOutcome> | undefined;
      let second: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        first = h.current().call("a", {});
        second = h.current().call("b", {});
      });
      await h.act(async () => {
        at(0).resolve(OK_A);
        await first;
      });
      expect(h.current().isPending).toBe(true);
      expect(h.current().data).toBeUndefined();
      await h.act(async () => {
        at(1).resolve(OK_B);
        await second;
      });
      expect(h.current().isPending).toBe(false);
      expect(h.current().data).toEqual(OK_B);
    });

    it("keeps the previous data while a new call is pending", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(async () => {
        p = h.current().call("a", {});
        at(0).resolve(OK_A);
        await p;
      });
      await h.act(() => {
        p = h.current().call("a", {});
      });
      expect(h.current().isPending).toBe(true);
      expect(h.current().data).toEqual(OK_A);
    });

    it("unmounted: the call still settles for its caller, the hook state is left alone", async () => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(() => {
        p = h.current().call("a", {});
      });
      await h.unmount();
      at(0).resolve(OK_A);
      await expect(p).resolves.toEqual({ ok: true, data: OK_A });
      expect(h.current().isPending).toBe(true);
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });

    it("reset clears data and error, and drops the state of a call in flight", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(async () => {
        p = h.current().call("a", {});
        at(0).resolve(IS_ERROR);
        await p;
      });
      expect(h.current().error).toBeInstanceOf(ToolError);
      await h.act(() => {
        p = h.current().call("a", {});
        h.current().reset();
      });
      expect(h.current().error).toBeUndefined();
      expect(h.current().isPending).toBe(false);
      await h.act(async () => {
        at(1).resolve(OK_A);
        await p;
      });
      expect(h.current().data).toBeUndefined();
      expect(h.current().isPending).toBe(false);
    });

    it("quiet: a failure is returned to the caller but not stored in error", async () => {
      const { bridge, at } = deferredBridge();
      const h = await mount(bridge);
      let p: Promise<ToolCallOutcome> | undefined;
      await h.act(async () => {
        p = h.current().call("a", {}, { quiet: true });
        at(0).resolve(IS_ERROR);
        await p;
      });
      expect(h.current().error).toBeUndefined();
      expect(h.current().isPending).toBe(false);
      const out = await p;
      expect(out && !out.ok ? out.error.toolName : undefined).toBe("a");
    });

    it("call is stable across renders and always uses the latest bridge", async () => {
      const one = deferredBridge();
      const two = deferredBridge();
      const h = await mount(one.bridge);
      const call = h.current().call;
      await h.setBridge(two.bridge);
      expect(h.current().call).toBe(call);
      await h.act(() => {
        void h.current().call("a", {});
      });
      expect(one.calls).toHaveLength(0);
      expect(two.calls).toHaveLength(1);
    });
  });
}
