import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import type { CallToolBridge } from "../../host/call-tool.js";
import { useCallTool } from "../../runtimes/react/host/use-call-tool.js";

// ── Demo ──────────────────────────────────────────────────────────────────────

/** The view's tool map: `call("refresh", …)` is typed by it. */
interface DemoTools {
  refresh: { args: { listId: string }; structuredContent: { count: number } };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Stands in for the ext-apps `App`: answers after a short delay. */
const okBridge: CallToolBridge = {
  callServerTool: async () => {
    await wait(800);
    return { content: [{ type: "text", text: "12 items" }], structuredContent: { count: 12 } };
  },
};

/** The tool answers `isError: true`: the hook surfaces a `ToolError`. */
const isErrorBridge: CallToolBridge = {
  callServerTool: async () => {
    await wait(800);
    return { isError: true, content: [{ type: "text", text: "The list is archived." }] };
  },
};

/** An action button with its loading and error states, as a view would write it. */
function RefreshAction({
  bridge,
  locale = "en",
}: {
  bridge: CallToolBridge | undefined;
  locale?: "en" | "fr";
}) {
  const { call, data, error, isPending } = useCallTool<DemoTools>(bridge, { locale });
  return (
    <div lang={locale}>
      <button
        type="button"
        className="mosaic-action"
        disabled={isPending}
        aria-busy={isPending}
        onClick={() => void call("refresh", { listId: "l1" })}
      >
        {isPending ? "Refreshing…" : "Refresh"}
      </button>
      <output>{data ? `${data.structuredContent?.count ?? 0} items` : ""}</output>
      {error ? <div role="alert">{error.message}</div> : null}
    </div>
  );
}

const meta: Meta<typeof RefreshAction> = {
  title: "Host/useCallTool",
  component: RefreshAction,
  parameters: {
    docs: {
      description: {
        component:
          "`useCallTool(app)` from `@vantageos/mosaic/react/host` (or `/preact/host`): call a server tool from the view with `isPending`, `data` and a typed `ToolError`.",
      },
    },
  },
};
export default meta;

type Story = StoryObj<typeof RefreshAction>;

/** Click: the button shows the loading state, then the result. */
export const Success: Story = { args: { bridge: okBridge } };

/** Click: the tool answers `isError`, the message is shown in an alert. */
export const ToolErrorResult: Story = { name: "Tool error", args: { bridge: isErrorBridge } };

/** No host bridge: the call fails visibly, never silently. */
export const NoBridge: Story = {
  name: "No host bridge (French)",
  args: { bridge: undefined, locale: "fr" },
};
