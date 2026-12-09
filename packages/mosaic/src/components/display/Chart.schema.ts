import * as z from "zod";

// i18nKeys: Chart.title, Chart.empty.message, Chart.loading, Chart.error.invalidProps, Chart.fullscreen, Chart.table.caption, Chart.table.category, Chart.table.value, Chart.table.series

/**
 * Chart: a documented SUBSET of the Apache ECharts option, validated strictly.
 *
 * The option a model sends is never handed to ECharts as-is. Every object below is a
 * `z.strictObject`: a key outside the subset (formatter, dataZoom, markLine, link, rich text,
 * graphic, ...) is REFUSED and the view renders its error state. The component then builds the
 * ECharts option itself from the parsed value (`toEChartsOption` in Chart.logic.ts).
 *
 * Supported subset:
 *   - `title`   { text, subtext? }
 *   - `legend`  { show? }                       (default: shown for pie and for 2+ series)
 *   - `tooltip` { trigger?: item | axis | none } (default: item for pie, axis otherwise)
 *   - `xAxis` / `yAxis` { type: category | value, name?, data?: string[] }
 *   - `series`  1-20 of:
 *       line { type, name?, data, smooth? }
 *       bar  { type, name?, data, stack? }
 *       pie  { type, name?, data: {name, value}[] }   (a slice needs a name)
 *     `data` points are finite numbers (zod 4 refuses NaN and Infinity) or `{ name, value }`, at most 1000 per series.
 *
 * Shape rules: line and bar need both axes, at least one of them a category axis; pie takes no
 * axes; pie and cartesian series are not mixed in one chart.
 *
 * Every top-level field has a default so `{}` parses: a ChatGPT entrypoint opens with empty
 * arguments and the view then shows its empty state.
 */

const MAX_POINTS = 1000;
const label = z.string().max(200);

const NamedValueSchema = z.strictObject({ name: label, value: z.number() });
const PointSchema = z.union([z.number(), NamedValueSchema]);

const LineSeriesSchema = z.strictObject({
  type: z.literal("line"),
  name: label.optional(),
  data: z.array(PointSchema).max(MAX_POINTS),
  smooth: z.boolean().optional(),
});

const BarSeriesSchema = z.strictObject({
  type: z.literal("bar"),
  name: label.optional(),
  data: z.array(PointSchema).max(MAX_POINTS),
  /** Series sharing a stack id are stacked. */
  stack: z.string().max(50).optional(),
});

const PieSeriesSchema = z.strictObject({
  type: z.literal("pie"),
  name: label.optional(),
  data: z.array(NamedValueSchema).max(MAX_POINTS),
});

export const CHART_SERIES_TYPES = ["line", "bar", "pie"] as const;

export const ChartSeriesSchema = z.discriminatedUnion("type", [
  LineSeriesSchema,
  BarSeriesSchema,
  PieSeriesSchema,
]);

const AxisSchema = z.strictObject({
  type: z.enum(["category", "value"]),
  name: label.optional(),
  data: z.array(label).max(MAX_POINTS).optional(),
});

export const ChartOptionSchema = z
  .strictObject({
    title: z.strictObject({ text: label, subtext: label.optional() }).optional(),
    legend: z.strictObject({ show: z.boolean().optional() }).optional(),
    tooltip: z.strictObject({ trigger: z.enum(["item", "axis", "none"]).optional() }).optional(),
    xAxis: AxisSchema.optional(),
    yAxis: AxisSchema.optional(),
    series: z.array(ChartSeriesSchema).min(1).max(20),
  })
  .superRefine((option, ctx) => {
    const pies = option.series.filter((s) => s.type === "pie").length;
    if (pies > 0 && pies < option.series.length) {
      ctx.addIssue({ code: "custom", message: "pie and line/bar series cannot be mixed" });
      return;
    }
    if (pies > 0) {
      if (option.xAxis || option.yAxis) {
        ctx.addIssue({ code: "custom", message: "a pie chart takes no axes" });
      }
      return;
    }
    if (!option.xAxis || !option.yAxis) {
      ctx.addIssue({ code: "custom", message: "line and bar series need xAxis and yAxis" });
      return;
    }
    if (option.xAxis.type !== "category" && option.yAxis.type !== "category") {
      ctx.addIssue({ code: "custom", message: "one axis must be a category axis" });
    }
  });

export const ChartPropsSchema = z.strictObject({
  option: ChartOptionSchema.optional(),
  /** Accessible name; defaults to the title text, then to the generic "Chart" label. */
  ariaLabel: z.string().min(1).max(200).optional(),
  /** Inline canvas height in px (fullscreen fills the viewport). */
  height: z.number().int().min(120).max(2000).default(320),
  /** Host theme (`useMosaicHostTheme(app).theme`); colours come from @vantageos/mosaic-tokens. */
  theme: z.enum(["light", "dark"]).default("light"),
  /** Host display mode (`useHostContext(app).displayMode`). */
  displayMode: z.enum(["inline", "fullscreen", "pip"]).default("inline"),
  loading: z.boolean().default(false),
  locale: z.enum(["en", "fr"]).default("en"),
});

export type ChartSeries = z.output<typeof ChartSeriesSchema>;
export type ChartOption = z.output<typeof ChartOptionSchema>;
export type ChartProps = z.input<typeof ChartPropsSchema>;
export type ChartPropsOutput = z.output<typeof ChartPropsSchema>;

export function validateChartProps(raw: unknown): ChartPropsOutput {
  return ChartPropsSchema.parse(raw);
}
