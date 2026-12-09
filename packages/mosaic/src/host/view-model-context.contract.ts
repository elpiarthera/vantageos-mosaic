/**
 * Behaviour contract of `useViewState` and `<ModelContext>`, run against EACH runtime (React and
 * Preact) by its own test file: the same scenarios, the same assertions, so "the two runtimes
 * behave the same" is proven by one suite passing twice, never by two suites that could drift.
 *
 * A scenario describes the view as a runtime-neutral tree (`ViewNode[]`); each runtime renders it
 * with its own `ModelContext` and `useViewState`. The host is a fake app that records every
 * `updateModelContext` call.
 *
 * Test helper only: not exported by any entry, not shipped.
 */
import { describe, expect, it } from "vitest";
import type { HostAppLike, ModelContextParams } from "./host-context.js";
import { type ModelContextBlock, textBlock } from "./model-context.js";
import type { ViewStateAction } from "./view-model-context.js";

export type ViewNode =
  | {
      type: "context";
      /** Stable element key (defaults to the index among siblings). */
      k?: string;
      app?: HostAppLike | null;
      blocks: ModelContextBlock[];
      children?: ViewNode[];
    }
  | {
      type: "state";
      k?: string;
      /** Name under which the harness exposes this hook's `[state, setState]`. */
      id: string;
      app: HostAppLike | null | undefined;
      stateKey: string;
      initial: unknown;
    };

export interface ViewHarness {
  /** Mounts, or re-renders, the view with this tree. */
  render(nodes: ViewNode[]): Promise<void>;
  /** `[state, setState]` of the `state` node named `id`, at its last render. */
  state(id: string): readonly [unknown, (action: ViewStateAction<unknown>) => void];
  /** Runs `fn` inside the runtime's `act`, awaiting it. */
  act(fn: () => unknown): Promise<void>;
  unmount(): Promise<void>;
}

export type MountView = () => ViewHarness;

interface Pending {
  params: ModelContextParams;
  resolve(): void;
  reject(reason: unknown): void;
}

/**
 * A host recording every `updateModelContext` call. `auto` answers at once; `deferred` keeps each
 * call pending until the test settles it; `failOnce` rejects the first call, then answers.
 */
export function recordingApp(mode: "auto" | "deferred" | "failOnce" = "auto") {
  const calls: ModelContextParams[] = [];
  const pending: Pending[] = [];
  let failed = false;
  const app: HostAppLike = {
    getHostContext: () => ({}),
    requestDisplayMode: async ({ mode: m }) => ({ mode: m }),
    updateModelContext: (params) => {
      calls.push(params);
      if (mode === "deferred") {
        return new Promise<unknown>((resolve, reject) => {
          pending.push({ params, resolve: () => resolve({}), reject });
        });
      }
      if (mode === "failOnce" && !failed) {
        failed = true;
        return Promise.reject(new Error("host refused the context"));
      }
      return Promise.resolve({});
    },
  };
  return { app, calls, pending };
}

/** Lets microtasks and one macrotask run: a coalesced update is sent by then. */
export const settle = () => new Promise<void>((r) => setTimeout(r, 0));

/** The model-context update the store sends for a view state and no contributed block. */
export function stateUpdate(viewState: Record<string, unknown>): ModelContextParams {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ viewState }),
        annotations: { audience: ["assistant"] },
      },
    ],
    structuredContent: { viewState },
  };
}

const A = textBlock("Dashboard");
const B = textBlock("Revenue section", { title: "Revenue" });
const C = textBlock("Costs section");
const D = textBlock("Footer: 3 alerts", { background: true });

const ctx = (blocks: ModelContextBlock[], children?: ViewNode[], k?: string): ViewNode => ({
  type: "context",
  blocks,
  ...(children ? { children } : {}),
  ...(k ? { k } : {}),
});

export function viewModelContextContract(runtime: string, mount: MountView): void {
  describe(`useViewState + ModelContext (${runtime})`, () => {
    it("mounting a view state sends its initial value to the model", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([{ type: "state", id: "s", app, stateKey: "count", initial: 0 }]);
      await settle();
      expect(h.state("s")[0]).toBe(0);
      expect(calls).toEqual([stateUpdate({ count: 0 })]);
      await h.unmount();
    });

    it("a state change re-renders and emits a model-context update containing the state", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([{ type: "state", id: "s", app, stateKey: "count", initial: 0 }]);
      await settle();
      await h.act(() => h.state("s")[1](1));
      await settle();
      expect(h.state("s")[0]).toBe(1);
      expect(calls.at(-1)).toEqual(stateUpdate({ count: 1 }));
      expect(calls).toHaveLength(2);
      // functional updater reads the current value
      await h.act(() => h.state("s")[1]((n: unknown) => (n as number) + 10));
      await settle();
      expect(h.state("s")[0]).toBe(11);
      expect(calls.at(-1)).toEqual(stateUpdate({ count: 11 }));
      await h.unmount();
    });

    it("rapid changes in one burst coalesce into ONE update carrying the last value", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([{ type: "state", id: "s", app, stateKey: "q", initial: "" }]);
      await settle();
      calls.length = 0;
      await h.act(() => {
        const set = h.state("s")[1];
        set("h");
        set("he");
        set("hel");
        set("hello");
      });
      await settle();
      expect(calls).toEqual([stateUpdate({ q: "hello" })]);
      expect(h.state("s")[0]).toBe("hello");
      await h.unmount();
    });

    it("changes made while an update is in flight coalesce into ONE follow-up with the latest value", async () => {
      const { app, calls, pending } = recordingApp("deferred");
      const h = mount();
      await h.render([{ type: "state", id: "s", app, stateKey: "q", initial: "a" }]);
      await settle();
      expect(calls).toEqual([stateUpdate({ q: "a" })]);
      await h.act(() => h.state("s")[1]("b"));
      await settle();
      await h.act(() => h.state("s")[1]("c"));
      await settle();
      // the first update is still pending: nothing else reached the host
      expect(calls).toHaveLength(1);
      pending[0]?.resolve();
      await settle();
      expect(calls).toEqual([stateUpdate({ q: "a" }), stateUpdate({ q: "c" })]);
      pending[1]?.resolve();
      await settle();
      expect(calls).toHaveLength(2);
      await h.unmount();
    });

    it("an unchanged composition emits nothing (same value, change-and-back, equal blocks re-rendered)", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      const tree = (blocks: ModelContextBlock[]): ViewNode[] => [
        { type: "context", app, blocks },
        { type: "state", id: "s", app, stateKey: "n", initial: 1 },
      ];
      await h.render(tree([textBlock("x")]));
      await settle();
      expect(calls).toHaveLength(1);
      await h.act(() => h.state("s")[1](1));
      await settle();
      await h.act(() => {
        h.state("s")[1](2);
        h.state("s")[1](1);
      });
      await settle();
      // a new array with equal blocks
      await h.render(tree([textBlock("x")]));
      await settle();
      expect(calls).toHaveLength(1);
      await h.unmount();
    });

    it("nested ModelContext blocks compose in tree order, followed by the view state", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([
        { type: "context", app, blocks: [A], children: [ctx([B]), ctx([C])] },
        { type: "context", app, blocks: [D] },
        { type: "state", id: "s", app, stateKey: "tab", initial: "revenue" },
      ]);
      await settle();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual({
        content: [A, B, C, D, ...(stateUpdate({ tab: "revenue" }).content ?? [])],
        structuredContent: { viewState: { tab: "revenue" } },
      });
      await h.unmount();
    });

    it("a nested ModelContext inherits the app of its nearest ancestor", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([{ type: "context", app, blocks: [], children: [ctx([], [ctx([B])])] }]);
      await settle();
      expect(calls).toEqual([{ content: [B] }]);
      await h.unmount();
    });

    it("unmounting a nested ModelContext re-emits the composition without its blocks", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([
        { type: "context", app, blocks: [A], children: [ctx([B], [ctx([C])], "b")] },
        { type: "context", app, blocks: [D], k: "d" },
      ]);
      await settle();
      expect(calls).toEqual([{ content: [A, B, C, D] }]);
      // B (and its child C) leave the tree
      await h.render([
        { type: "context", app, blocks: [A], children: [] },
        { type: "context", app, blocks: [D], k: "d" },
      ]);
      await settle();
      expect(calls).toEqual([{ content: [A, B, C, D] }, { content: [A, D] }]);
      await h.unmount();
      await settle();
      // nothing left on screen: an empty content clears the context (idempotent replace)
      expect(calls.at(-1)).toEqual({ content: [] });
    });

    it("changing a ModelContext's blocks re-emits with the new blocks in the same position", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      const tree = (mid: ModelContextBlock[]): ViewNode[] => [
        { type: "context", app, blocks: [A], children: [ctx(mid), ctx([C])] },
      ];
      await h.render(tree([B]));
      await settle();
      const B2 = textBlock("Revenue section, Q3 filter", { title: "Revenue" });
      await h.render(tree([B2]));
      await settle();
      expect(calls).toEqual([{ content: [A, B, C] }, { content: [A, B2, C] }]);
      await h.unmount();
    });

    it("view state survives an unmount/remount of its component (store lives with the app)", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      const probe: ViewNode = { type: "state", id: "s", app, stateKey: "page", initial: 1 };
      await h.render([probe]);
      await h.act(() => h.state("s")[1](5));
      await settle();
      await h.render([]);
      await settle();
      await h.render([probe]);
      await settle();
      // the initial value is not re-applied, and the model still sees page 5
      expect(h.state("s")[0]).toBe(5);
      expect(calls.at(-1)).toEqual(stateUpdate({ page: 5 }));
      await h.unmount();
    });

    it("two components reading the same key share one state", async () => {
      const { app, calls } = recordingApp();
      const h = mount();
      await h.render([
        { type: "state", id: "a", app, stateKey: "filter", initial: "all" },
        { type: "state", id: "b", app, stateKey: "filter", initial: "ignored" },
      ]);
      await settle();
      expect(h.state("b")[0]).toBe("all");
      await h.act(() => h.state("b")[1]("open"));
      await settle();
      expect(h.state("a")[0]).toBe("open");
      expect(calls.at(-1)).toEqual(stateUpdate({ filter: "open" }));
      await h.unmount();
    });

    it("a failed update is retried with the next change", async () => {
      const { app, calls } = recordingApp("failOnce");
      const h = mount();
      await h.render([{ type: "state", id: "s", app, stateKey: "n", initial: 1 }]);
      await settle();
      expect(calls).toEqual([stateUpdate({ n: 1 })]); // refused by the host
      await h.act(() => h.state("s")[1](2));
      await settle();
      expect(calls).toEqual([stateUpdate({ n: 1 }), stateUpdate({ n: 2 })]);
      await h.unmount();
    });

    it("with no app the view still works and nothing is sent", async () => {
      const h = mount();
      await h.render([
        {
          type: "context",
          blocks: [A],
          children: [
            { type: "state", id: "s", app: undefined, stateKey: `local-${runtime}`, initial: 3 },
          ],
        },
      ]);
      await h.act(() => h.state("s")[1](4));
      await settle();
      expect(h.state("s")[0]).toBe(4);
      await h.unmount();
    });
  });
}
