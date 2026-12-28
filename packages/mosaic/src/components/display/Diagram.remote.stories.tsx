import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { expect, waitFor } from "storybook/test";
import { Diagram } from "./Diagram.js";

/*
 * Diagrams drawn by the real Mermaid, in a real browser. The play functions read the browser's own
 * list of requests: a source that names an address must cause none, during the draw or after it.
 */

const HOST = "beacon.invalid";
const at = (name: string) => `https://${HOST}/${name}`;
const label = (html: string) => `flowchart TD\n  A["${html} Order"] --> B[Ship]`;
const css = (name: string) => `background-image:url(${at(name)})`;

/** Every way the source can name an address, by diagram type. */
const HOSTILE: Record<string, string> = {
  "label img": label(`<img src='${at("label-img")}'>`),
  "label srcset": label(`<img srcset='${at("label-srcset")} 1x'>`),
  "label picture": label(`<picture><source srcset='${at("label-picture")}'><img></picture>`),
  "label video": label(`<video poster='${at("label-poster")}' src='${at("label-video")}'></video>`),
  "label audio": label(`<audio src='${at("label-audio")}' preload='auto'></audio>`),
  "label input": label(`<input type='image' src='${at("label-input")}'>`),
  "label table": label(`<table background='${at("label-table")}'><tr><td>t</td></tr></table>`),
  "label style": label(`<span style='background:url(${at("label-style")})'>s</span>`),
  "label svg": label(`<svg><image href='${at("label-svg")}' width='9' height='9'/></svg>`),
  "label mask": label(`<svg><rect mask='url(${at("label-mask")})' width='9' height='9'/></svg>`),
  "label from shape data": `flowchart TD\n  A@{ label: "<img src='${at("shape-label")}'>" }`,
  "image shape": `flowchart TD\n  A@{ img: "${at("shape")}", w: 40, h: 40 }`,
  "actor icon": `sequenceDiagram\n  participant A\n  properties A: {"icon": "${at("icon")}"}\n  A->>A: hi`,
  "sequence message": `sequenceDiagram\n  A->>B: <img src='${at("message")}'>\n  Note over A: <img src='${at("note")}'>`,
  "state classDef": `stateDiagram-v2\n  [*] --> A\n  classDef x ${css("state-class")}\n  class A x`,
  "state style": `stateDiagram-v2\n  [*] --> A\n  style A ${css("state-style")}`,
  "state note": `stateDiagram-v2\n  [*] --> A\n  note right of A : <img src='${at("state-note")}'>`,
  "class style": `classDiagram\n  class A\n  style A ${css("class-style")}`,
  "class classDef": `classDiagram\n  class A:::x\n  classDef x ${css("class-class")}`,
  "er style": `erDiagram\n  A ||--o{ B : has\n  style A ${css("er-style")}`,
  "requirement style": `requirementDiagram\n  element A {\n    type: t\n  }\n  style A ${css("req-style")}`,
  "block style": `block-beta\n  A["a"]\n  style A ${css("block-style")}`,
  "block classDef": `block-beta\n  A["a"]\n  classDef x ${css("block-class")}\n  class A x`,
  "c4 style": `C4Context\n  Person(a, "A")\n  UpdateElementStyle(a, $bgColor="url(${at("c4")})")`,
  "mindmap label": `mindmap\n  root["<img src='${at("mindmap")}'>"]`,
  "kanban label": `kanban\n  todo[Todo]\n    a["<img src='${at("kanban")}'>"]`,
};

/** Ordinary sources: labels, links, shapes and styles that load nothing. */
const ORDINARY: Record<string, string> = {
  labels: 'flowchart TD\n  A["<b>Order</b><br/>received"] -- "**yes**" --> B{In stock?}',
  "style and link": [
    "flowchart TD",
    "  A[Order] --> B[Ship]",
    "  classDef late fill:#fee2e2,stroke:#b91c1c",
    "  class B late",
    "  style A stroke-width:3px",
    "  linkStyle 0 stroke:#b91c1c",
    '  click A href "https://example.com/orders"',
  ].join("\n"),
  shapes: 'flowchart LR\n  A@{ shape: cyl, label: "Stock" } --> B@{ shape: doc, label: "Bill" }',
  "own image": `flowchart TD\n  A@{ img: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/%3E", label: "Logo", w: 40, h: 40 }`,
  sequence:
    "sequenceDiagram\n  actor A\n  A->>B: GET url(/orders)\n  Note over B: checks the style",
  state: "stateDiagram-v2\n  [*] --> A\n  classDef x fill:#fee2e2\n  class A x",
  c4: 'C4Context\n  Person(a, "Buyer")\n  System(b, "Shop")\n  Rel(a, b, "orders")',
};

const meta: Meta<typeof Diagram> = {
  title: "Display/Diagram/Addresses",
  component: Diagram,
  parameters: { layout: "padded" },
};

export default meta;
type Story = StoryObj<typeof Diagram>;

const All = ({ sources }: { sources: Record<string, string> }) => (
  <div style={{ display: "grid", gap: 8 }}>
    {Object.entries(sources).map(([name, source]) => (
      <Diagram key={name} title={name} source={source} />
    ))}
  </div>
);

const requested = () =>
  performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((name) => name.includes(HOST));

const settled = (canvas: HTMLElement, sources: Record<string, string>) =>
  waitFor(
    () => {
      expect(canvas.querySelectorAll("figure")).toHaveLength(Object.keys(sources).length);
      expect(canvas.querySelectorAll('figure[aria-busy="true"]')).toHaveLength(0);
    },
    { timeout: 30_000 },
  );

export const NothingIsLoaded: Story = {
  name: "A source that names an address loads nothing",
  render: () => <All sources={HOSTILE} />,
  play: async ({ canvasElement }) => {
    performance.setResourceTimingBufferSize(5000);
    await settled(canvasElement, HOSTILE);
    // The control: one image asked for here does appear in the same list, so an empty list means
    // that no request left. It is asked for last, so the others have had the time to appear.
    new Image().src = at("control");
    await waitFor(() => expect(requested()).toContain(at("control")), { timeout: 10_000 });
    expect(requested()).toEqual([at("control")]);
  },
};

export const OrdinarySourcesAreDrawn: Story = {
  name: "Labels, links, shapes and styles are drawn",
  render: () => <All sources={ORDINARY} />,
  play: async ({ canvasElement }) => {
    await settled(canvasElement, ORDINARY);
    expect(canvasElement.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(canvasElement.querySelectorAll('[role="img"] svg')).toHaveLength(
      Object.keys(ORDINARY).length,
    );
    expect(canvasElement.querySelector('a[*|href="https://example.com/orders"]')).not.toBeNull();
  },
};
