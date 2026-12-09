import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  type ViewNode,
  viewModelContextContract,
} from "../../../host/view-model-context.contract.js";
import type { ViewStateAction } from "../../../host/view-model-context.js";
import { ModelContext, useViewState } from "./index.js";

type Probe = readonly [unknown, (action: ViewStateAction<unknown>) => void];

viewModelContextContract("react", () => {
  const probes = new Map<string, Probe>();
  let view: ReturnType<typeof render> | undefined;

  function StateProbe({ node }: { node: Extract<ViewNode, { type: "state" }> }) {
    probes.set(node.id, useViewState(node.app, node.stateKey, node.initial));
    return null;
  }

  const tree = (nodes: ViewNode[]): ReactNode =>
    nodes.map((n, i) =>
      n.type === "context" ? (
        <ModelContext key={n.k ?? i} app={n.app ?? undefined} blocks={n.blocks}>
          {tree(n.children ?? [])}
        </ModelContext>
      ) : (
        <StateProbe key={n.k ?? i} node={n} />
      ),
    );

  return {
    render: async (nodes) => {
      await act(async () => {
        if (view) view.rerender(<div>{tree(nodes)}</div>);
        else view = render(<div>{tree(nodes)}</div>);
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
      await act(async () => {
        view?.unmount();
      });
    },
  };
});
