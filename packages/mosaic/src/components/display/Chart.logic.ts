import { colors, typography } from "@vantageos/mosaic-tokens";
import type { MosaicLocale } from "../../i18n/strings.js";
import { chartT } from "./Chart.i18n.js";
import type { ChartOption, ChartSeries } from "./Chart.schema.js";

/**
 * Pure helpers for Chart (no React, no ECharts at runtime): token colours -> ECharts colours,
 * the parsed option subset -> the ECharts option, and the data table shared by the accessible
 * fallback and the markdown fallback.
 */

export type ChartTheme = "light" | "dark";

/** Reads a mosaic-tokens CSS custom property (`--mosaic-color-<name>`); "" when not defined. */
export type TokenReader = (name: string) => string;

export interface ChartPalette {
  series: string[];
  text: string;
  mutedText: string;
  axis: string;
  tooltipBg: string;
  tooltipText: string;
}

type Slot = Exclude<keyof ChartPalette, "series">;

const SERIES_TOKENS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"];

/** Palette slot -> mosaic-tokens colour name (the same names in light and dark). */
const SLOT_TOKENS: Record<Slot, string> = {
  text: "foreground",
  mutedText: "muted-foreground",
  axis: "border",
  tooltipBg: "popover",
  tooltipText: "popover-foreground",
};

/**
 * DECLARED DIVERGENCE: @vantageos/mosaic-tokens exports its LIGHT values to JS only; the dark
 * values exist only as CSS custom properties under `[data-theme="dark"]` in tokens.css. Dark is
 * therefore read from the CSS (the chart's own container carries `data-theme="dark"`, so the
 * dark rule matches it). When tokens.css is not loaded, dark falls back to these light token
 * names, chosen for light-on-dark contrast — never to typed colour values.
 */
const DARK_FALLBACK: Record<Slot, string> = {
  text: "background",
  mutedText: "muted-foreground",
  axis: "neutral-500",
  tooltipBg: "foreground",
  tooltipText: "background",
};

const token = (name: string): string => String(colors[name]);

const OKLCH =
  /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/i;

function srgbChannel(linear: number): number {
  const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
}

/**
 * OKLCH -> sRGB (`rgb()` / `rgba()`), so ECharts (zrender) can parse the colour for hover
 * emphasis and blending; it does not parse `oklch()`. Out-of-gamut values clamp. A colour that
 * is not `oklch(...)` (a host override in hex or rgb) is returned unchanged.
 * Formula: Björn Ottosson, "A perceptual color space for image processing" (OKLab, 2020).
 */
export function oklchToRgb(value: string): string {
  const m = OKLCH.exec(value.trim());
  if (!m) return value;
  const lightness = Number(m[1]) / (m[2] ? 100 : 1);
  const chroma = Number(m[3]);
  const hue = (Number(m[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = srgbChannel(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s);
  const g = srgbChannel(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s);
  const bl = srgbChannel(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s);
  if (m[5] === undefined) return `rgb(${r}, ${g}, ${bl})`;
  const alpha = Number(m[5]) / (m[6] ? 100 : 1);
  return `rgba(${r}, ${g}, ${bl}, ${alpha})`;
}

/**
 * The chart palette for a theme. Light: the @vantageos/mosaic-tokens JS values. Dark: the
 * tokens.css dark custom properties read through `read`, else the DARK_FALLBACK token names.
 */
export function resolveChartPalette(theme: ChartTheme, read: TokenReader = () => ""): ChartPalette {
  const pick =
    theme === "light"
      ? (name: string, _fallback: string) => token(name)
      : (name: string, fallback: string) => read(name) || token(fallback);
  const slot = (s: Slot) => oklchToRgb(pick(SLOT_TOKENS[s], DARK_FALLBACK[s]));
  return {
    series: SERIES_TOKENS.map((name) => oklchToRgb(pick(name, name))),
    text: slot("text"),
    mutedText: slot("mutedText"),
    axis: slot("axis"),
    tooltipBg: slot("tooltipBg"),
    tooltipText: slot("tooltipText"),
  };
}

type Axis = NonNullable<ChartOption["xAxis"]>;

/** The option handed to ECharts: built here from the parsed subset, never the raw input. */
export type EChartsOptionOut = {
  animation: boolean;
  backgroundColor: string;
  color: string[];
  textStyle: { color: string; fontFamily: string };
  title: Record<string, unknown> | undefined;
  legend: Record<string, unknown> | undefined;
  tooltip: Record<string, unknown> | undefined;
  xAxis: Record<string, unknown> | undefined;
  yAxis: Record<string, unknown> | undefined;
  series: Array<Record<string, unknown>>;
};

export function toEChartsOption(
  option: ChartOption,
  palette: ChartPalette,
  { animation }: { animation: boolean },
): EChartsOptionOut {
  const isPie = option.series.some((s) => s.type === "pie");
  const axis = (a: Axis) => ({
    type: a.type,
    name: a.name,
    data: a.data,
    axisLine: { lineStyle: { color: palette.axis } },
    axisLabel: { color: palette.mutedText },
    splitLine: { lineStyle: { color: palette.axis } },
    nameTextStyle: { color: palette.mutedText },
  });
  const showLegend = option.legend?.show ?? (isPie || option.series.length > 1);
  const trigger = option.tooltip?.trigger ?? (isPie ? "item" : "axis");
  return {
    animation,
    backgroundColor: "transparent",
    color: palette.series,
    textStyle: { color: palette.text, fontFamily: String(typography["font-sans"]) },
    title: option.title
      ? {
          text: option.title.text,
          subtext: option.title.subtext,
          left: "center",
          textStyle: { color: palette.text },
          subtextStyle: { color: palette.mutedText },
        }
      : undefined,
    legend: showLegend ? { show: true, bottom: 0, textStyle: { color: palette.text } } : undefined,
    tooltip:
      trigger === "none"
        ? undefined
        : {
            trigger,
            backgroundColor: palette.tooltipBg,
            borderColor: palette.axis,
            textStyle: { color: palette.tooltipText },
          },
    xAxis: option.xAxis && axis(option.xAxis),
    yAxis: option.yAxis && axis(option.yAxis),
    series: option.series.map((s) =>
      s.type === "pie"
        ? { ...s, radius: "60%", label: { color: palette.text } }
        : { ...s, data: [...s.data] },
    ),
  };
}

export interface ChartTable {
  headers: string[];
  rows: string[][];
}

function seriesName(s: ChartSeries, index: number, locale: MosaicLocale): string {
  return s.name ?? chartT("Chart.table.series", locale).replace("{n}", String(index + 1));
}

/**
 * The chart's data as a table: pie -> (category, value) per slice; line/bar -> one row per
 * category, one column per series. Used by the accessible table and the markdown fallback.
 */
export function chartTable(option: ChartOption, locale: MosaicLocale): ChartTable {
  if (option.series.some((s) => s.type === "pie")) {
    // Pie series are never mixed with line/bar: ChartOptionSchema refuses it.
    const pies = option.series as Array<Extract<ChartSeries, { type: "pie" }>>;
    return {
      headers: [chartT("Chart.table.category", locale), chartT("Chart.table.value", locale)],
      rows: pies.flatMap((s) => s.data.map((d) => [d.name, String(d.value)])),
    };
  }
  // Both axes exist and one is a category axis: ChartOptionSchema refuses anything else.
  const x = option.xAxis as Axis;
  const y = option.yAxis as Axis;
  const category = x.type === "category" ? x : y;
  const labels = category.data ?? [];
  const length = Math.max(...option.series.map((s) => s.data.length));
  const namedAt = (i: number): string | undefined => {
    for (const s of option.series) {
      const d = s.data[i];
      if (typeof d === "object") return d.name;
    }
    return undefined;
  };
  const rows: string[][] = [];
  for (let i = 0; i < length; i++) {
    const cells = option.series.map((s) => {
      const d = s.data[i];
      if (d === undefined) return "";
      return typeof d === "number" ? String(d) : String(d.value);
    });
    rows.push([labels[i] ?? namedAt(i) ?? String(i + 1), ...cells]);
  }
  return {
    headers: [
      category.name ?? chartT("Chart.table.category", locale),
      ...option.series.map((s, i) => seriesName(s, i, locale)),
    ],
    rows,
  };
}
