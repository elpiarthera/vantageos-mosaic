/**
 * @vantageos/mosaic/preact/chart — Chart (Apache ECharts) on its own subpath.
 *
 * Kept out of the root entry and of /preact/display so ECharts (an optional peer, `echarts@^6`)
 * is loaded only by a consumer that imports this subpath. Shared cross-runtime implementation
 * (the tsup preact pass aliases react -> preact/compat).
 */
export { Chart } from "../../../components/display/Chart.js";
export type { ChartViewProps } from "../../../components/display/Chart.js";
export type {
  ChartOption,
  ChartProps,
  ChartPropsOutput,
  ChartSeries,
} from "../../../components/display/Chart.schema.js";
export {
  CHART_SERIES_TYPES,
  ChartOptionSchema,
  ChartPropsSchema,
  ChartSeriesSchema,
  validateChartProps,
} from "../../../components/display/Chart.schema.js";
export { chartToMarkdown } from "../../../components/display/Chart.markdown.js";
export type { ChartPalette, ChartTable } from "../../../components/display/Chart.logic.js";
export {
  chartTable,
  oklchToRgb,
  resolveChartPalette,
} from "../../../components/display/Chart.logic.js";
