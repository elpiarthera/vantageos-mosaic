import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { colors } from "@vantageos/mosaic-tokens";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MosaicI18nKey, t as sharedT } from "../../i18n/strings";
import * as preactChart from "../../runtimes/preact/chart/index.js";
import * as reactChart from "../../runtimes/react/chart/index.js";
import { Chart } from "./Chart";
import corpus from "./Chart.eval-corpus.json";
import { type ChartI18nKey, chartT } from "./Chart.i18n";
import { chartTable, oklchToRgb, resolveChartPalette, toEChartsOption } from "./Chart.logic";
import { chartToMarkdown } from "./Chart.markdown";
import { type ChartProps, ChartPropsSchema, validateChartProps } from "./Chart.schema";

// ── ECharts mock — jsdom has no canvas; the test asserts on what is HANDED to ECharts. ─────────
const ec = vi.hoisted(() => {
  const instance = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
  return {
    instance,
    init: vi.fn((_host: HTMLElement, _theme: unknown, _opts: unknown) => instance),
    use: vi.fn(),
  };
});
vi.mock("echarts/core", () => ({ init: ec.init, use: ec.use }));
vi.mock("echarts/charts", () => ({
  LineChart: { m: "line" },
  BarChart: { m: "bar" },
  PieChart: { m: "pie" },
}));
vi.mock("echarts/components", () => ({
  GridComponent: { m: "grid" },
  LegendComponent: { m: "legend" },
  TitleComponent: { m: "title" },
  TooltipComponent: { m: "tooltip" },
}));
vi.mock("echarts/renderers", () => ({ CanvasRenderer: { m: "canvas" } }));

// The modules registered at import time (captured before any mockClear).
const registered = ec.use.mock.calls.flat(2);

// ── ResizeObserver stub ────────────────────────────────────────────────────────────────────────
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly callback: () => void;
  observe = vi.fn();
  disconnect = vi.fn();
  constructor(callback: () => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }
}

beforeEach(() => {
  ec.init.mockClear();
  ec.instance.setOption.mockClear();
  ec.instance.resize.mockClear();
  ec.instance.dispose.mockClear();
  FakeResizeObserver.instances = [];
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ── Fixtures ──────────────────────────────────────────────────────────────────────────────────
const LINE: ChartProps = {
  option: {
    title: { text: "Monthly revenue", subtext: "EUR" },
    tooltip: { trigger: "axis" },
    legend: { show: true },
    xAxis: { type: "category", name: "Month", data: ["Jan", "Feb", "Mar"] },
    yAxis: { type: "value", name: "EUR" },
    series: [{ type: "line", name: "Revenue", data: [120, 200, 150], smooth: true }],
  },
};

const BAR: ChartProps = {
  option: {
    xAxis: { type: "category", data: ["Q1", "Q2"] },
    yAxis: { type: "value" },
    series: [
      { type: "bar", name: "Sales", data: [10, { name: "Q2", value: 20 }], stack: "total" },
      { type: "bar", data: [5, 7], stack: "total" },
    ],
  },
};

const PIE: ChartProps = {
  option: {
    title: { text: "Traffic sources" },
    series: [
      {
        type: "pie",
        name: "Sources",
        data: [
          { name: "Search", value: 60 },
          { name: "Direct", value: 40 },
        ],
      },
    ],
  },
};

type HandedOption = Record<string, unknown> & {
  series: Array<Record<string, unknown>>;
  textStyle: { color: string };
  color: string[];
  animation: boolean;
};
const lastHanded = (): HandedOption => {
  const calls = ec.instance.setOption.mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1]?.[0] as HandedOption;
};

// ── Schema: a strict SUBSET, never a pass-through ─────────────────────────────────────────────
describe("Chart schema — strict ECharts option subset", () => {
  it("accepts line, bar and pie", () => {
    for (const p of [LINE, BAR, PIE]) expect(ChartPropsSchema.safeParse(p).success).toBe(true);
  });

  it("parses {} (ChatGPT entrypoint) with defaults", () => {
    expect(ChartPropsSchema.parse({})).toMatchObject({
      height: 320,
      theme: "light",
      displayMode: "inline",
      loading: false,
      locale: "en",
    });
  });

  it("REFUSES an unknown option key at every level (top, option, title, axis, series)", () => {
    const base = LINE.option as Record<string, unknown>;
    const series0 = (base.series as Array<Record<string, unknown>>)[0];
    const cases: unknown[] = [
      { ...LINE, renderer: "svg" },
      { option: { ...base, dataZoom: [{ type: "inside" }] } },
      { option: { ...base, title: { text: "x", link: "https://evil.example" } } },
      {
        option: {
          ...base,
          xAxis: { type: "category", data: ["a"], axisLabel: { formatter: "x" } },
        },
      },
      { option: { ...base, series: [{ ...series0, markLine: { data: [] } }] } },
      { option: { ...base, legend: { show: true, formatter: "{name}" } } },
      { option: { ...base, tooltip: { formatter: "<img src=x onerror=alert(1)>" } } },
    ];
    for (const c of cases) expect(ChartPropsSchema.safeParse(c).success).toBe(false);
  });

  it("REFUSES a wrong series type and wrong data", () => {
    const axes = { xAxis: { type: "category", data: ["a"] }, yAxis: { type: "value" } };
    const bad: unknown[] = [
      { option: { ...axes, series: [{ type: "scatter", data: [1] }] } },
      { option: { ...axes, series: [{ type: "line", data: ["1"] }] } },
      { option: { ...axes, series: [{ type: "line", data: [Number.NaN] }] } },
      { option: { ...axes, series: [{ type: "line", data: [{ name: "a" }] }] } },
      { option: { ...axes, series: [] } },
      // pie slices need names (a number alone cannot be labelled)
      { option: { series: [{ type: "pie", data: [1, 2] }] } },
      // cartesian series need both axes, one of them a category axis
      { option: { series: [{ type: "bar", data: [1] }] } },
      { option: { xAxis: axes.xAxis, series: [{ type: "bar", data: [1] }] } },
      { option: { ...axes, series: [{ type: "line", data: [Number.POSITIVE_INFINITY] }] } },
      {
        option: {
          xAxis: { type: "value" },
          yAxis: { type: "value" },
          series: [{ type: "bar", data: [1] }],
        },
      },
      // pie and cartesian series are not mixed; pie takes no axes
      {
        option: {
          ...axes,
          series: [
            { type: "line", data: [1] },
            { type: "pie", data: [{ name: "a", value: 1 }] },
          ],
        },
      },
      { option: { ...axes, series: [{ type: "pie", data: [{ name: "a", value: 1 }] }] } },
    ];
    for (const c of bad) expect(ChartPropsSchema.safeParse(c).success).toBe(false);
  });

  it("validateChartProps throws on invalid input and returns the parsed props otherwise", () => {
    expect(() => validateChartProps({ option: { series: [{ type: "radar" }] } })).toThrow();
    expect(validateChartProps(PIE).option?.series[0]?.type).toBe("pie");
  });
});

// ── Component ─────────────────────────────────────────────────────────────────────────────────
describe("Chart — rendering through ECharts", () => {
  it("registers only the ECharts modules it uses (echarts/core, tree-shaken)", () => {
    expect(registered).toEqual(
      expect.arrayContaining([
        { m: "line" },
        { m: "bar" },
        { m: "pie" },
        { m: "grid" },
        { m: "legend" },
        { m: "title" },
        { m: "tooltip" },
        { m: "canvas" },
      ]),
    );
  });

  it("line: one instance on the canvas host, the validated series handed over", () => {
    render(<Chart {...LINE} />);
    expect(ec.init).toHaveBeenCalledTimes(1);
    const host = ec.init.mock.calls[0]?.[0] as unknown as HTMLElement;
    expect(host.getAttribute("aria-hidden")).toBe("true");
    const o = lastHanded();
    expect(o.series).toEqual([
      expect.objectContaining({
        type: "line",
        name: "Revenue",
        data: [120, 200, 150],
        smooth: true,
      }),
    ]);
    expect(o.xAxis).toEqual(
      expect.objectContaining({ type: "category", name: "Month", data: ["Jan", "Feb", "Mar"] }),
    );
    expect(o.yAxis).toEqual(expect.objectContaining({ type: "value", name: "EUR" }));
    expect(o.title).toEqual(expect.objectContaining({ text: "Monthly revenue", subtext: "EUR" }));
    expect(o.tooltip).toEqual(expect.objectContaining({ trigger: "axis" }));
    expect(ec.instance.setOption.mock.calls[0]?.[1]).toEqual({ notMerge: true });
  });

  it("bar: stacked series with number and {name,value} data", () => {
    render(<Chart {...BAR} />);
    const o = lastHanded();
    expect(o.series).toEqual([
      expect.objectContaining({
        type: "bar",
        name: "Sales",
        data: [10, { name: "Q2", value: 20 }],
        stack: "total",
      }),
      expect.objectContaining({ type: "bar", data: [5, 7], stack: "total" }),
    ]);
    expect(o.legend).toEqual(expect.objectContaining({ show: true }));
  });

  it("pie: no axes, item tooltip by default", () => {
    render(<Chart {...PIE} />);
    const o = lastHanded();
    expect(o.series[0]).toEqual(
      expect.objectContaining({
        type: "pie",
        data: [
          { name: "Search", value: 60 },
          { name: "Direct", value: 40 },
        ],
      }),
    );
    expect(o.xAxis).toBeUndefined();
    expect(o.yAxis).toBeUndefined();
    expect(o.tooltip).toEqual(expect.objectContaining({ trigger: "item" }));
  });

  it("hands over exactly toEChartsOption(option, palette) — nothing from the props is passed raw", () => {
    render(<Chart {...LINE} />);
    const parsed = ChartPropsSchema.parse(LINE);
    expect(lastHanded()).toEqual(
      toEChartsOption(
        parsed.option as NonNullable<typeof parsed.option>,
        resolveChartPalette("light"),
        {
          animation: true,
        },
      ),
    );
  });

  it("re-applies colours when the host theme changes (light -> dark -> light), on the same instance", () => {
    const { rerender } = render(<Chart {...LINE} theme="light" />);
    const light = resolveChartPalette("light");
    expect(lastHanded().textStyle.color).toBe(light.text);
    expect(lastHanded().color).toEqual(light.series);

    rerender(<Chart {...LINE} theme="dark" />);
    const dark = resolveChartPalette("dark", () => "");
    expect(lastHanded().textStyle.color).toBe(dark.text);
    expect(dark.text).not.toBe(light.text);

    rerender(<Chart {...LINE} theme="light" />);
    expect(lastHanded().textStyle.color).toBe(light.text);
    expect(ec.init).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("figure").getAttribute("data-theme")).toBe("light");
  });

  it("updates the same instance when the option changes", () => {
    const { rerender } = render(<Chart {...LINE} />);
    rerender(<Chart {...BAR} />);
    expect(ec.init).toHaveBeenCalledTimes(1);
    expect(lastHanded().series[0]).toEqual(expect.objectContaining({ type: "bar" }));
  });

  it("observes the host for resize and resizes the instance", () => {
    render(<Chart {...LINE} />);
    const ro = FakeResizeObserver.instances[0];
    expect(ro).toBeDefined();
    expect(ro?.observe).toHaveBeenCalledWith(ec.init.mock.calls[0]?.[0]);
    act(() => ro?.callback());
    expect(ec.instance.resize).toHaveBeenCalledTimes(1);
  });

  it("disposes the ResizeObserver AND the ECharts instance on unmount", () => {
    const { unmount } = render(<Chart {...LINE} />);
    const ro = FakeResizeObserver.instances[0];
    unmount();
    expect(ro?.disconnect).toHaveBeenCalledTimes(1);
    expect(ec.instance.dispose).toHaveBeenCalledTimes(1);
  });

  it("works without ResizeObserver (older host) and still disposes", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { unmount } = render(<Chart {...LINE} />);
    expect(ec.init).toHaveBeenCalledTimes(1);
    unmount();
    expect(ec.instance.dispose).toHaveBeenCalledTimes(1);
  });

  it("disposes the instance when the chart leaves the canvas state (loading)", () => {
    const { rerender } = render(<Chart {...LINE} />);
    rerender(<Chart {...LINE} loading />);
    expect(ec.instance.dispose).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("turns animation off under prefers-reduced-motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    render(<Chart {...LINE} />);
    expect(lastHanded().animation).toBe(false);
  });

  it("uses the fullscreen height in fullscreen display mode", () => {
    render(<Chart {...LINE} displayMode="fullscreen" />);
    const host = ec.init.mock.calls[0]?.[0] as unknown as HTMLElement;
    expect(host.style.height).toBe("calc(100vh - 4rem)");
  });

  it("uses the height prop inline", () => {
    render(<Chart {...LINE} height={240} />);
    const host = ec.init.mock.calls[0]?.[0] as unknown as HTMLElement;
    expect(host.style.height).toBe("240px");
  });
});

describe("Chart — states, fullscreen, a11y", () => {
  it("unknown key: error state with the i18n message, ECharts never initialised", () => {
    render(<Chart {...({ option: { ...LINE.option, dataZoom: [] } } as unknown as ChartProps)} />);
    expect(screen.getByRole("alert").textContent).toBe(chartT("Chart.error.invalidProps", "en"));
    expect(ec.init).not.toHaveBeenCalled();
  });

  it("error state is localised (FR)", () => {
    render(
      <Chart
        {...({ option: { series: [{ type: "scatter" }] }, locale: "fr" } as unknown as ChartProps)}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Graphique : propriétés invalides");
  });

  it("empty args show the empty state, no instance", () => {
    render(<Chart />);
    expect(screen.queryAllByText(chartT("Chart.empty.message", "en"))).toHaveLength(1);
    expect(ec.init).not.toHaveBeenCalled();
  });

  it("loading shows a skeleton, no instance", () => {
    render(<Chart {...LINE} loading locale="fr" />);
    expect(screen.getByLabelText(chartT("Chart.loading", "fr"))).toBeDefined();
    expect(ec.init).not.toHaveBeenCalled();
  });

  it("figure is named by ariaLabel, else the title, else the generic name", () => {
    const { unmount } = render(<Chart {...LINE} ariaLabel="Revenue chart" />);
    expect(screen.getByRole("figure", { name: "Revenue chart" })).toBeDefined();
    unmount();
    const second = render(<Chart {...LINE} />);
    expect(screen.getByRole("figure", { name: "Monthly revenue" })).toBeDefined();
    second.unmount();
    render(<Chart {...BAR} locale="fr" />);
    expect(screen.getByRole("figure", { name: "Graphique" })).toBeDefined();
  });

  it("the data is reachable without the canvas: a table with caption, headers and every value", () => {
    render(<Chart {...LINE} />);
    const table = screen.getByRole("table");
    expect(table.querySelector("caption")?.textContent).toBe(
      chartT("Chart.table.caption", "en").replace("{name}", "Monthly revenue"),
    );
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Month", "Revenue"]);
    const cells = screen.getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(["Jan", "120", "Feb", "200", "Mar", "150"]);
  });

  it("caption keeps a title holding $-replacement patterns verbatim ($&, $', $`, $$)", () => {
    const title = "Q1 $& $' $` $$ revenue";
    render(
      <Chart
        option={{
          title: { text: title },
          xAxis: { type: "category", data: ["Jan"] },
          yAxis: { type: "value" },
          series: [{ type: "line", name: "Revenue", data: [1] }],
        }}
      />,
    );
    const caption = screen.getByRole("table").querySelector("caption")?.textContent ?? "";
    expect(caption).toContain(title);
    expect(caption).not.toContain("{name}");
  });

  it("fullscreen button asks the host (onRequestFullscreen), localised; hidden once fullscreen", () => {
    const onRequestFullscreen = vi.fn();
    const { rerender } = render(<Chart {...LINE} onRequestFullscreen={onRequestFullscreen} />);
    fireEvent.click(screen.getByRole("button", { name: chartT("Chart.fullscreen", "en") }));
    expect(onRequestFullscreen).toHaveBeenCalledTimes(1);
    rerender(
      <Chart {...LINE} displayMode="fullscreen" onRequestFullscreen={onRequestFullscreen} />,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("no fullscreen button without a host callback", () => {
    render(<Chart {...LINE} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

// ── Logic ─────────────────────────────────────────────────────────────────────────────────────
describe("Chart logic — tokens to ECharts colours", () => {
  it("converts OKLCH tokens to sRGB that ECharts can parse", () => {
    expect(oklchToRgb("oklch(1 0 0)")).toBe("rgb(255, 255, 255)");
    expect(oklchToRgb("oklch(0 0 0)")).toBe("rgb(0, 0, 0)");
    expect(oklchToRgb("oklch(0.145 0 0)")).toBe("rgb(10, 10, 10)");
    expect(oklchToRgb("oklch(100% 0 0)")).toBe("rgb(255, 255, 255)");
    expect(oklchToRgb("oklch(1 0 0 / 10%)")).toBe("rgba(255, 255, 255, 0.1)");
    expect(oklchToRgb("oklch(1 0 0 / 0.5)")).toBe("rgba(255, 255, 255, 0.5)");
    expect(oklchToRgb("oklch(0.7 0.15 240deg)")).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    // out of gamut clamps into 0..255
    expect(oklchToRgb("oklch(0.9 0.4 145)")).toMatch(/^rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)$/);
  });

  it("passes a non-OKLCH colour through unchanged (host override in hex/rgb)", () => {
    expect(oklchToRgb("#ff0000")).toBe("#ff0000");
    expect(oklchToRgb("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  });

  it("light palette is derived from the @vantageos/mosaic-tokens JS values", () => {
    const p = resolveChartPalette("light");
    expect(p.series).toEqual(
      ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"].map((k) =>
        oklchToRgb(colors[k] as string),
      ),
    );
    expect(p.text).toBe(oklchToRgb(colors.foreground as string));
  });

  it("dark palette reads the tokens.css [data-theme=dark] custom properties when present", () => {
    const read = (name: string) =>
      name === "foreground" ? "oklch(0.985 0 0)" : name === "chart-1" ? "#123456" : "";
    const p = resolveChartPalette("dark", read);
    expect(p.text).toBe(oklchToRgb("oklch(0.985 0 0)"));
    expect(p.series[0]).toBe("#123456");
  });

  it("dark palette without tokens.css falls back to light-on-dark token values", () => {
    const p = resolveChartPalette("dark", () => "");
    expect(p.text).toBe(oklchToRgb(colors.background as string));
    expect(p.tooltipBg).toBe(oklchToRgb(colors.foreground as string));
  });

  it("dark palette with no reader at all uses the fallback", () => {
    expect(resolveChartPalette("dark")).toEqual(resolveChartPalette("dark", () => ""));
  });

  it("legend: off for a single cartesian series unless asked, on for pie, honours show:false", () => {
    const palette = resolveChartPalette("light");
    const single = ChartPropsSchema.parse({
      option: {
        xAxis: { type: "category", data: ["a"] },
        yAxis: { type: "value" },
        series: [{ type: "line", data: [1] }],
      },
    }).option;
    expect(
      toEChartsOption(single as NonNullable<typeof single>, palette, { animation: true }).legend,
    ).toBeUndefined();
    const pie = ChartPropsSchema.parse(PIE).option;
    expect(
      toEChartsOption(pie as NonNullable<typeof pie>, palette, { animation: true }).legend,
    ).toBeDefined();
    const hidden = ChartPropsSchema.parse({
      option: { ...PIE.option, legend: { show: false } },
    }).option;
    expect(
      toEChartsOption(hidden as NonNullable<typeof hidden>, palette, { animation: true }).legend,
    ).toBeUndefined();
  });

  it("tooltip trigger none removes the tooltip", () => {
    const o = ChartPropsSchema.parse({
      option: { ...PIE.option, tooltip: { trigger: "none" } },
    }).option;
    expect(
      toEChartsOption(o as NonNullable<typeof o>, resolveChartPalette("light"), { animation: true })
        .tooltip,
    ).toBeUndefined();
  });

  it("table: horizontal bars use the y category axis; missing labels fall back to datum name, then index", () => {
    const o = ChartPropsSchema.parse({
      option: {
        xAxis: { type: "value" },
        yAxis: { type: "category", data: ["first"] },
        series: [{ type: "bar", data: [1, { name: "named", value: 2 }, 3] }],
      },
    }).option;
    const table = chartTable(o as NonNullable<typeof o>, "en");
    expect(table.headers).toEqual([chartT("Chart.table.category", "en"), "Series 1"]);
    expect(table.rows).toEqual([
      ["first", "1"],
      ["named", "2"],
      ["3", "3"],
    ]);
  });

  it("table: a category axis without data labels rows by position", () => {
    const o = ChartPropsSchema.parse({
      option: {
        xAxis: { type: "category" },
        yAxis: { type: "value" },
        series: [{ type: "line", name: "n", data: [4, 5] }],
      },
    }).option;
    expect(chartTable(o as NonNullable<typeof o>, "en").rows).toEqual([
      ["1", "4"],
      ["2", "5"],
    ]);
  });

  it("table: a shorter series leaves its cell empty", () => {
    const o = ChartPropsSchema.parse(BAR).option;
    const short = { ...o, series: [o?.series[0], { type: "bar", data: [5] }] };
    const table = chartTable(
      ChartPropsSchema.parse({ option: short }).option as NonNullable<typeof o>,
      "en",
    );
    expect(table.rows[1]).toEqual(["Q2", "20", ""]);
  });

  it("table: pie lists name and value", () => {
    const o = ChartPropsSchema.parse(PIE).option;
    expect(chartTable(o as NonNullable<typeof o>, "fr")).toEqual({
      headers: [chartT("Chart.table.category", "fr"), chartT("Chart.table.value", "fr")],
      rows: [
        ["Search", "60"],
        ["Direct", "40"],
      ],
    });
  });
});

// ── Markdown fallback ─────────────────────────────────────────────────────────────────────────
describe("Chart — markdown fallback (series as a table)", () => {
  it("line chart as a markdown table, EN", () => {
    const md = chartToMarkdown(LINE, "en");
    expect(md).toContain("# Monthly revenue");
    expect(md).toContain("| Month | Revenue |");
    expect(md).toContain("| --- | --- |");
    expect(md).toContain("| Jan | 120 |");
    expect(md).toContain("| Mar | 150 |");
  });

  it("pie and FR headers; unnamed series numbered in FR", () => {
    expect(chartToMarkdown(PIE, "fr")).toContain(
      `| ${chartT("Chart.table.category", "fr")} | ${chartT("Chart.table.value", "fr")} |`,
    );
    expect(chartToMarkdown(BAR, "fr")).toContain("Série 2");
    expect(chartToMarkdown(BAR, "fr")).toContain(`# ${chartT("Chart.title", "fr")}`);
  });

  it("escapes untrusted labels (model reads the markdown)", () => {
    const md = chartToMarkdown(
      {
        option: {
          xAxis: { type: "category", data: ["a|b"] },
          yAxis: { type: "value" },
          series: [{ type: "line", name: "[x](https://evil.example)", data: [1] }],
        },
      },
      "en",
    );
    expect(md).toContain("a\\|b");
    expect(md).not.toContain("[x](https://evil.example)");
  });

  it("empty and invalid props give a meaningful message", () => {
    expect(chartToMarkdown({}, "en")).toContain(chartT("Chart.empty.message", "en"));
    expect(chartToMarkdown({ option: { series: [{ type: "scatter" }] } }, "fr")).toContain(
      chartT("Chart.empty.message", "fr"),
    );
  });

  it("defaults to EN", () => {
    expect(chartToMarkdown(PIE)).toContain("| Category | Value |");
  });
});

// ── i18n ──────────────────────────────────────────────────────────────────────────────────────
describe("Chart — i18n EN + FR", () => {
  const flatten = (o: unknown, prefix = ""): Record<string, string> => {
    const out: Record<string, string> = {};
    if (o && typeof o === "object") {
      for (const [k, v] of Object.entries(o)) {
        const p = prefix ? `${prefix}.${k}` : k;
        if (typeof v === "string") out[p] = v;
        else Object.assign(out, flatten(v, p));
      }
    }
    return out;
  };
  const own = JSON.parse(readFileSync(join(import.meta.dirname, "Chart.i18n.json"), "utf8")) as {
    en: unknown;
    fr: unknown;
  };
  const LOCALES = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "mosaic-i18n",
    "src",
    "locales",
  );
  const en = flatten(JSON.parse(readFileSync(join(LOCALES, "en.json"), "utf8")));
  const fr = flatten(JSON.parse(readFileSync(join(LOCALES, "fr.json"), "utf8")));
  const ownEn = flatten(own.en);
  const ownFr = flatten(own.fr);
  const keys = Object.keys(ownEn).sort();

  it("declares keys (positive control) with EN and FR parity", () => {
    expect(keys.length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(ownFr).sort()).toEqual(keys);
    for (const k of keys) expect(k.startsWith("Chart.")).toBe(true);
  });

  it("every key is in mosaic-i18n en.json and fr.json, verbatim", () => {
    for (const k of keys) {
      expect(en[k]).toBe(ownEn[k]);
      expect(fr[k]).toBe(ownFr[k]);
      expect(fr[k]).not.toBe("");
    }
  });

  it("chartT resolves every key in both languages; the shared root table stays Chart-free", () => {
    for (const k of keys) {
      expect(chartT(k as ChartI18nKey, "en")).toBe(ownEn[k]);
      expect(chartT(k as ChartI18nKey, "fr")).toBe(ownFr[k]);
      // the root strings table (bundled in dist/index.js) carries no Chart key: t() falls back to undefined
      expect(sharedT(k as MosaicI18nKey, "en")).toBeUndefined();
    }
  });

  it("registry.yaml declares exactly these keys for Chart", () => {
    const registry = readFileSync(
      join(import.meta.dirname, "..", "..", "..", "registry.yaml"),
      "utf8",
    );
    const block = registry.split(/\n\s*- name: /).find((b) => b.startsWith("Chart\n"));
    expect(block).toBeDefined();
    const declared = [
      ...(block?.match(/i18nKeys: \[(.*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g),
    ].map((m) => m[1]);
    expect(declared.sort()).toEqual(keys);
    expect(block).toContain("category: display");
    expect(block).toContain("zodExport: ChartPropsSchema");
    expect(block).toContain("a11yLevel: WCAG-AA");
  });
});

// ── Runtime barrels + eval corpus ─────────────────────────────────────────────────────────────
describe("Chart — react and preact subpath barrels", () => {
  for (const [runtime, barrel] of [
    ["react", reactChart],
    ["preact", preactChart],
  ] as const) {
    it(`${runtime}/chart exports Chart, its schema, validator and markdown fallback`, () => {
      const b = barrel as unknown as Record<string, unknown>;
      expect(typeof b.Chart).toBe("function");
      expect(b.ChartPropsSchema).toBe(ChartPropsSchema);
      expect(typeof b.validateChartProps).toBe("function");
      expect(typeof b.chartToMarkdown).toBe("function");
    });
  }
});

describe("Chart — Chart.eval-corpus.json", () => {
  it("has happy, edge and failure cases", () => {
    const kinds = new Set(corpus.map((c) => c.case.split("-")[0]));
    expect([...kinds].sort()).toEqual(["edge", "failure", "happy"]);
  });
  for (const entry of corpus) {
    it(`corpus case: ${entry.case} — ${entry.expect}`, () => {
      render(<Chart {...(entry.input as unknown as ChartProps)} />);
      const alerts = screen.queryAllByRole("alert");
      if (entry.case.startsWith("failure")) {
        expect(alerts).toHaveLength(1);
        expect(ec.init).not.toHaveBeenCalled();
      } else if (entry.case.startsWith("edge")) {
        expect(alerts).toHaveLength(0);
        expect(ec.init).not.toHaveBeenCalled();
      } else {
        expect(alerts).toHaveLength(0);
        expect(ec.init).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("table")).toBeDefined();
      }
    });
  }
});
