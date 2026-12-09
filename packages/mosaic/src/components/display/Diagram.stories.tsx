import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import type { CallToolBridge } from "../../host/call-tool.js";
import { Diagram } from "./Diagram.js";
import type { DiagramProps } from "./Diagram.schema.js";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const order: DiagramProps = {
  title: "Order process",
  source: [
    "flowchart TD",
    "  A[Order received] --> B{In stock?}",
    "  B -- yes --> C[Ship]",
    "  B -- no --> D[Back-order]",
    "  D --> C",
  ].join("\n"),
};

const handshake: DiagramProps = {
  title: "Tool call",
  source: [
    "sequenceDiagram",
    "  participant V as View",
    "  participant H as Host",
    "  participant S as Server",
    "  V->>H: tools/call",
    "  H->>S: tools/call",
    "  S-->>H: result",
    "  H-->>V: result",
  ].join("\n"),
};

/** A bridge that accepts the edit and echoes the source back in `structuredContent`. */
const acceptingBridge = {
  callServerTool: async ({ arguments: args }: { arguments?: Record<string, unknown> }) => ({
    content: [{ type: "text", text: "saved" }],
    structuredContent: { source: args?.source },
  }),
} as unknown as CallToolBridge;

/** A bridge whose call never settles: Save stays in its pending state. */
const pendingBridge = {
  callServerTool: () => new Promise(() => undefined),
} as unknown as CallToolBridge;

/** A bridge whose call fails at tool level (`isError: true`). */
const failingBridge = {
  callServerTool: async () => ({
    isError: true,
    content: [{ type: "text", text: "Diagram rejected by the server" }],
  }),
} as unknown as CallToolBridge;

// ── Meta ──────────────────────────────────────────────────────────────────────

const meta: Meta<typeof Diagram> = {
  title: "Display/Diagram",
  component: Diagram,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Diagram — process diagrams drawn by Mermaid from their source, always with " +
          '`securityLevel: "strict"` and a second DOMPurify pass over the SVG. Colours come ' +
          "from @vantageos/mosaic-tokens and follow the host theme. With `edit` and the host " +
          "`app`, the user edits the source and the view sends it to the server tool through " +
          "`useCallTool`. Import from `@vantageos/mosaic/react/diagram` (or `/preact/diagram`) " +
          "and install the optional peer `mermaid@^12`. Bilingual EN/FR.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof Diagram>;

// ── Stories ───────────────────────────────────────────────────────────────────

export const Default: Story = {
  name: "Default (flowchart)",
  render: () => <Diagram {...order} />,
};

export const Sequence: Story = {
  name: "Sequence diagram",
  render: () => <Diagram {...handshake} />,
};

export const Dark: Story = {
  name: "Dark theme",
  render: () => (
    <div data-theme="dark" style={{ background: "oklch(0.145 0 0)", padding: 8 }}>
      <Diagram {...order} theme="dark" />
    </div>
  ),
};

export const French: Story = {
  name: "French",
  render: () => <Diagram {...order} title="Traitement de commande" locale="fr" />,
};

export const EditMode: Story = {
  name: "Edit mode (click Edit, change the source, Save)",
  render: () => <Diagram {...order} edit={{ tool: "update_diagram" }} app={acceptingBridge} />,
};

export const EditPending: Story = {
  name: "Edit pending (click Edit, then Save: the call never settles)",
  render: () => <Diagram {...order} edit={{ tool: "update_diagram" }} app={pendingBridge} />,
};

export const EditError: Story = {
  name: "Edit error (click Edit, then Save: the tool returns isError)",
  render: () => <Diagram {...order} edit={{ tool: "update_diagram" }} app={failingBridge} />,
};

export const ParseError: Story = {
  name: "Error (Mermaid parse error)",
  render: () => <Diagram title="Broken" source={"flowchart TD\n  A -->"} />,
};

export const Loading: Story = {
  name: "Loading",
  render: () => <Diagram {...order} loading />,
};

export const Empty: Story = {
  name: "Empty ({} parses)",
  render: () => <Diagram />,
};

export const Invalid: Story = {
  name: "Invalid props (unknown key refused)",
  render: () => <Diagram {...({ ...order, securityLevel: "loose" } as unknown as DiagramProps)} />,
};
