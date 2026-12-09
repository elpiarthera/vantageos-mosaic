import { act, render } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { type ViewToolProbe, viewToolContract } from "../../../host/view-tools.contract.js";
import type { ViewToolsAppLike } from "../../../host/view-tools.js";
import { useViewTool } from "./index.js";

class Boundary extends Component<
  { onError: (e: unknown) => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function ToolProbe({
  app,
  tool,
}: { app: ViewToolsAppLike | null | undefined; tool: ViewToolProbe["tool"] }) {
  useViewTool(app, tool);
  return null;
}

viewToolContract("react", () => {
  const errors: unknown[] = [];
  let view: ReturnType<typeof render> | undefined;
  const tree = (probes: ViewToolProbe[]) => (
    <div>
      {probes.map((p) => (
        <Boundary key={p.k} onError={(e) => errors.push(e)}>
          <ToolProbe app={p.app} tool={p.tool} />
        </Boundary>
      ))}
    </div>
  );
  return {
    render: async (probes) => {
      await act(async () => {
        if (view) view.rerender(tree(probes));
        else view = render(tree(probes));
      });
    },
    errors: () => errors,
    unmount: async () => {
      await act(async () => {
        view?.unmount();
      });
    },
  };
});
