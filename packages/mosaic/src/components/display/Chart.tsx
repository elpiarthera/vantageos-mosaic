// i18nKeys: Chart.title, Chart.empty.message, Chart.loading, Chart.error.invalidProps, Chart.fullscreen, Chart.table.caption, Chart.table.category, Chart.table.value, Chart.table.series

/*
 * The ECharts lifecycle below (init on the host element, ResizeObserver -> resize, disconnect and
 * dispose on unmount, theme applied on change) adapts the pattern of mcp-use/mcp-chart-builder,
 * views/chart-display/view.tsx @ 651a77d5:
 *
 *   MIT License (package.json "license": "MIT"; the repository ships no LICENSE file naming a
 *   copyright holder). Copyright (c) mcp-use contributors.
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 *   and associated documentation files (the "Software"), to deal in the Software without
 *   restriction, including without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 *   Software is furnished to do so, subject to the following conditions: The above copyright
 *   notice and this permission notice shall be included in all copies or substantial portions of
 *   the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 *   PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
 *   LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 *   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 *   DEALINGS IN THE SOFTWARE.
 *
 * Differences: the instance is created once and survives theme and option changes (setOption with
 * notMerge instead of dispose + re-init), the option is built from a validated subset instead of
 * passing the tool output through, and colours come from @vantageos/mosaic-tokens instead of the
 * ECharts built-in "dark" theme.
 */

import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from "echarts/components";
import { type EChartsCoreOption, type EChartsType, init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import React, { useEffect, useRef } from "react";
import type { MosaicLocale } from "../../i18n/strings.js";
import { EmptyState } from "../../runtimes/react/components/display/EmptyState.js";
import { Skeleton } from "../../runtimes/react/components/display/Skeleton.js";
import { chartT } from "./Chart.i18n.js";
import { chartTable, resolveChartPalette, toEChartsOption } from "./Chart.logic.js";
import { type ChartProps, ChartPropsSchema } from "./Chart.schema.js";

// Only the modules the subset needs (echarts/core is tree-shakable; the full "echarts" is not).
use([
  LineChart,
  BarChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export type ChartViewProps = ChartProps & {
  /** Ask the host for fullscreen (`useRequestDisplayMode(app)("fullscreen")` from ./react/host). */
  onRequestFullscreen?: () => void;
};

const FULLSCREEN_HEIGHT = "calc(100vh - 4rem)";

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Chart — line, bar and pie charts rendered with Apache ECharts from a strictly validated option
 * subset (Chart.schema.ts). Colours follow the host theme through @vantageos/mosaic-tokens; the
 * canvas resizes with its container; the ECharts instance and the ResizeObserver are disposed on
 * unmount. The canvas is hidden from assistive tech: the same data is in a visually hidden table
 * (the figure's accessible name is `ariaLabel`, the title, or the generic label).
 * Fullscreen goes through the host display mode (`onRequestFullscreen` + `displayMode`).
 */
export function Chart(raw: ChartViewProps) {
  const { onRequestFullscreen, ...props } = raw;
  const parsed = ChartPropsSchema.safeParse(props);
  const locale: MosaicLocale = (props as { locale?: string }).locale === "fr" ? "fr" : "en";
  const hostRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<EChartsType | null>(null);

  const p = parsed.success ? parsed.data : undefined;
  const option = p && !p.loading ? p.option : undefined;
  const drawing = option !== undefined;
  const theme = p?.theme ?? "light";
  // Effects compare by value: the parsed option is a new object on every render.
  const optionKey = drawing ? JSON.stringify(option) : "";

  useEffect(() => {
    const host = hostRef.current;
    if (!drawing || !host) return undefined;
    const instance = init(host, null, { renderer: "canvas" });
    instanceRef.current = instance;
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => instance.resize());
    observer?.observe(host);
    return () => {
      observer?.disconnect();
      instance.dispose();
      instanceRef.current = null;
    };
  }, [drawing]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: optionKey is the value identity of option
  useEffect(() => {
    const instance = instanceRef.current;
    const host = hostRef.current;
    if (!option || !instance || !host) return;
    const read = (name: string) =>
      getComputedStyle(host).getPropertyValue(`--mosaic-color-${name}`).trim();
    const built = toEChartsOption(option, resolveChartPalette(theme, read), {
      animation: !prefersReducedMotion(),
    });
    instance.setOption(built as EChartsCoreOption, { notMerge: true });
  }, [optionKey, theme]);

  if (!p) {
    return <div role="alert">{chartT("Chart.error.invalidProps", locale)}</div>;
  }
  if (p.loading) {
    return (
      <div aria-busy="true" aria-label={chartT("Chart.loading", p.locale)}>
        <Skeleton variant="rect" height={p.height} locale={p.locale} />
      </div>
    );
  }
  if (!p.option) {
    return <EmptyState title={chartT("Chart.empty.message", p.locale)} locale={p.locale} />;
  }

  const name = p.ariaLabel ?? p.option.title?.text ?? chartT("Chart.title", p.locale);
  const table = chartTable(p.option, p.locale);
  const fullscreen = p.displayMode === "fullscreen";
  return (
    <figure
      aria-label={name}
      lang={p.locale}
      data-theme={p.theme}
      className="m-0 flex flex-col gap-2 rounded-lg border border-slate-200 p-2"
    >
      {onRequestFullscreen && !fullscreen ? (
        <button
          type="button"
          onClick={onRequestFullscreen}
          className="self-end rounded border border-slate-300 px-2 py-1 text-xs"
        >
          {chartT("Chart.fullscreen", p.locale)}
        </button>
      ) : null}
      <div
        ref={hostRef}
        aria-hidden="true"
        style={{ width: "100%", height: fullscreen ? FULLSCREEN_HEIGHT : `${p.height}px` }}
      />
      <table className="sr-only">
        <caption>{chartT("Chart.table.caption", p.locale).replace("{name}", () => name)}</caption>
        <thead>
          <tr>
            {table.headers.map((h, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: headers are positional columns
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional data points
            <tr key={r}>
              {row.map((cell, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                <td key={c}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
