import { type ComponentChildren, h, render } from "preact";
import { act } from "preact/test-utils";
import {
  type ViewNode,
  viewModelContextContract,
} from "../../../host/view-model-context.contract.js";
import type { ViewStateAction } from "../../../host/view-model-context.js";
import { ModelContext, useViewState } from "./index.js";

type Probe = readonly [unknown, (action: ViewStateAction<unknown>) => void];

// Real preact (h + preact/hooks), no React in the loop: the parity claim is proven on the
// preact runtime itself, by the SAME contract the React runtime passes.
viewModelContextContract("preact", () => {
  const probes = new Map<string, Probe>();
  const host = document.createElement("div");

  function StateProbe({ node }: { node: Extract<ViewNode, { type: "state" }> }) {
    probes.set(node.id, useViewState(node.app, node.stateKey, node.initial));
    return null;
  }

  const tree = (nodes: ViewNode[]): ComponentChildren =>
    nodes.map((n, i) =>
      n.type === "context"
        ? h(
            ModelContext,
            { key: n.k ?? i, app: n.app ?? undefined, blocks: n.blocks },
            tree(n.children ?? []),
          )
        : h(StateProbe, { key: n.k ?? i, node: n }),
    );

  return {
    render: async (nodes) => {
      await act(() => {
        render(h("div", null, tree(nodes)), host);
      });
    },
    state: (id) => {
      const p = probes.get(id);
      if (!p) throw new Error(`no state node "${id}" rendered`);
      return p;
    },
    act: async (fn) => {
      await act(async () => {
        await fn();
      });
    },
    unmount: async () => {
      await act(() => {
        render(null, host);
      });
    },
  };
});
