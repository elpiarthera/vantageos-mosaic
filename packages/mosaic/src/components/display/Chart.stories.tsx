import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { Chart } from "./Chart.js";
import type { ChartProps } from "./Chart.schema.js";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const revenue: ChartProps = {
  option: {
    title: { text: "Monthly revenue", subtext: "EUR, 2026" },
    xAxis: { type: "category", name: "Month", data: ["Jan", "Feb", "Mar", "Apr", "May", "Jun"] },
    yAxis: { type: "value" },
    series: [
      { type: "line", name: "Revenue", data: [120, 200, 150, 80, 70, 110], smooth: true },
      { type: "line", name: "Costs", data: [90, 110, 100, 95, 60, 85] },
    ],
  },
};

const quarters: ChartProps = {
  option: {
    title: { text: "Sales by quarter" },
    xAxis: { type: "category", data: ["Q1", "Q2", "Q3", "Q4"] },
    yAxis: { type: "value" },
    series: [
      { type: "bar", name: "Online", data: [30, 42, 51, 64], stack: "total" },
      { type: "bar", name: "Retail", data: [22, 25, 21, 30], stack: "total" },
    ],
  },
};

const traffic: ChartProps = {
  option: {
    title: { text: "Traffic sources" },
    series: [
      {
        type: "pie",
        name: "Sources",
        data: [
          { name: "Search", value: 48 },
          { name: "Direct", value: 27 },
          { name: "Referral", value: 15 },
          { name: "Social", value: 10 },
        ],
      },
    ],
  },
};

// ── Meta ──────────────────────────────────────────────────────────────────────

const meta: Meta<typeof Chart> = {
  title: "Display/Chart",
  component: Chart,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Chart — line, bar and pie charts drawn by Apache ECharts from a strictly validated " +
          "option subset (unknown keys are refused, never passed through). Colours come from " +
          "@vantageos/mosaic-tokens and follow the host theme; the data is also in a visually " +
          "hidden table. Import from `@vantageos/mosaic/react/chart` (or `/preact/chart`) and " +
          "install the optional peer `echarts@^6`. Bilingual EN/FR.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof Chart>;

// ── Stories ───────────────────────────────────────────────────────────────────

export const Line: Story = {
  name: "Line (two series, legend)",
  render: () => <Chart {...revenue} />,
};

export const Bar: Story = {
  name: "Bar (stacked)",
  render: () => <Chart {...quarters} />,
};

export const Pie: Story = {
  name: "Pie",
  render: () => <Chart {...traffic} />,
};

export const Dark: Story = {
  name: "Dark theme",
  render: () => (
    <div data-theme="dark" style={{ background: "oklch(0.145 0 0)", padding: 8 }}>
      <Chart {...revenue} theme="dark" />
    </div>
  ),
};

export const Fullscreen: Story = {
  name: "Fullscreen button (host display mode)",
  render: () => <Chart {...quarters} onRequestFullscreen={() => undefined} />,
};

export const French: Story = {
  name: "French",
  render: () => <Chart {...quarters} locale="fr" />,
};

export const Loading: Story = {
  name: "Loading",
  render: () => <Chart {...revenue} loading />,
};

export const Empty: Story = {
  name: "Empty ({} parses)",
  render: () => <Chart />,
};

export const Invalid: Story = {
  name: "Invalid props (unknown option key refused)",
  render: () => (
    <Chart
      {...({
        option: { ...quarters.option, dataZoom: [{ type: "inside" }] },
      } as unknown as ChartProps)}
    />
  ),
};
