import { mdEscape, mdHeading, mdTable } from "../shared/markdown.js";
import { chartT } from "./Chart.i18n.js";
import { chartTable } from "./Chart.logic.js";
import { ChartPropsSchema } from "./Chart.schema.js";

/**
 * A-1 fallback: the chart's series as a markdown table (title, optional subtitle, then one row
 * per category or slice), for clients with no UI layer. Pure; shares the schema and the table
 * builder with the view. Every label is escaped: the model reads this text.
 */
export function chartToMarkdown(props: unknown, locale: "en" | "fr" = "en"): string {
  const parsed = ChartPropsSchema.safeParse(props);
  if (!parsed.success || !parsed.data.option) {
    return `${mdHeading(chartT("Chart.title", locale))}\n\n${chartT("Chart.empty.message", locale)}\n`;
  }
  const option = parsed.data.option;
  const title = mdHeading(mdEscape(option.title?.text ?? chartT("Chart.title", locale)));
  const subtitle = option.title?.subtext ? `\n${mdEscape(option.title.subtext)}\n` : "";
  const table = chartTable(option, locale);
  const body = mdTable(
    table.headers.map(mdEscape),
    table.rows.map((row) => row.map(mdEscape)),
  );
  return `${title}\n${subtitle}\n${body}\n`;
}
