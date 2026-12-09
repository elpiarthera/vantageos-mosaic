import { Component, type ComponentChildren, h, render } from "preact";
import { act } from "preact/test-utils";
import { type ViewToolProbe, viewToolContract } from "../../../host/view-tools.contract.js";
import type { ViewToolsAppLike } from "../../../host/view-tools.js";
import { useViewTool } from "./index.js";

class Boundary extends Component<
  { onError: (e: unknown) => void; children?: ComponentChildren },
  { failed: boolean }
> {
  override state = { failed: false };
  override componentDidCatch(error: unknown) {
    this.props.onError(error);
    this.setState({ failed: true });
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

// Real preact (h + preact/hooks), no React in the loop: the parity claim is proven on the
// preact runtime itself, by the SAME contract the React hook passes.
viewToolContract("preact", () => {
  const errors: unknown[] = [];
  const host = document.createElement("div");
  const tree = (probes: ViewToolProbe[]) =>
    h(
      "div",
      null,
      probes.map((p) =>
        h(
          Boundary,
          { key: p.k, onError: (e: unknown) => errors.push(e) },
          h(ToolProbe, { app: p.app, tool: p.tool }),
        ),
      ),
    );
  return {
    render: async (probes) => {
      await act(() => {
        render(tree(probes), host);
      });
    },
    errors: () => errors,
    unmount: async () => {
      await act(() => {
        render(null, host);
      });
    },
  };
});
