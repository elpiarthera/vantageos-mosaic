import type { Meta, StoryObj } from "@storybook/react";
import React, { useState } from "react";
import type { HostAppLike, ModelContextParams } from "../../host/host-context.js";
import { textBlock } from "../../host/model-context.js";
import { ModelContext, useViewState } from "../../runtimes/react/host/view-model-context.js";

// ── Demo ──────────────────────────────────────────────────────────────────────

const ORDERS = {
  open: ["#1042 Desk lamp", "#1043 Monitor arm", "#1047 Cable tray"],
  shipped: ["#1031 Standing desk", "#1036 Chair mat"],
} as const;
type Tab = keyof typeof ORDERS;

/** Stands in for the ext-apps `App`: shows each `ui/update-model-context` it receives. */
function useRecordingApp() {
  const [seen, setSeen] = useState<{ count: number; last?: ModelContextParams }>({ count: 0 });
  const [app] = useState<HostAppLike>(() => ({
    getHostContext: () => ({}),
    requestDisplayMode: async ({ mode }) => ({ mode }),
    updateModelContext: async (params) => {
      setSeen((s) => ({ count: s.count + 1, last: params }));
      return {};
    },
  }));
  return { app, seen };
}

function OrderList({ app }: { app: HostAppLike }) {
  const [tab, setTab] = useViewState<Tab>(app, "tab", "open");
  const rows = ORDERS[tab];
  return (
    <ModelContext blocks={[textBlock(rows.join("\n"), { title: `${rows.length} ${tab} orders` })]}>
      <fieldset aria-label="Order status">
        {(Object.keys(ORDERS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            className="mosaic-action"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </fieldset>
      <ul>
        {rows.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </ModelContext>
  );
}

/** A view whose screen is described to the model: what it sends is printed below. */
function OrdersView() {
  const { app, seen } = useRecordingApp();
  return (
    <div>
      <ModelContext app={app} blocks={[textBlock("Orders dashboard", { background: true })]}>
        <OrderList app={app} />
      </ModelContext>
      <h2>What the model sees ({seen.count} updates)</h2>
      <pre>{seen.last ? JSON.stringify(seen.last, null, 2) : ""}</pre>
    </div>
  );
}

const meta: Meta<typeof OrdersView> = {
  title: "Host/useViewState + ModelContext",
  component: OrdersView,
  parameters: {
    docs: {
      description: {
        component:
          "`useViewState(app, key, initial)` and `<ModelContext blocks>` from `@vantageos/mosaic/react/host` (or `/preact/host`): the view state and the blocks each part of the view declares are composed in tree order and sent to the host as ONE `ui/update-model-context` per burst of changes.",
      },
    },
  },
};
export default meta;

type Story = StoryObj<typeof OrdersView>;

/** Switch tabs: one update per click, carrying the new blocks and `viewState.tab`. */
export const Default: Story = {};
