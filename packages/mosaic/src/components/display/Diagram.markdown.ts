import { mdEscape, mdHeading } from "../shared/markdown.js";
import { diagramT } from "./Diagram.i18n.js";
import { presentSource } from "./Diagram.logic.js";
import { DiagramPropsSchema } from "./Diagram.schema.js";

/**
 * A-1 fallback: the Mermaid source in a ```mermaid fenced block under the title, for clients with
 * no UI layer (many of them render the fence as a diagram). Pure; shares the schema with the view.
 * The title is escaped (the model reads this text); the source sits inside a backtick fence longer
 * than any backtick run it holds, so no line of the source can close the block.
 */
export function diagramToMarkdown(props: unknown, locale: "en" | "fr" = "en"): string {
  const parsed = DiagramPropsSchema.safeParse(props);
  const source = parsed.success ? presentSource(parsed.data.source) : undefined;
  if (!parsed.success || source === undefined) {
    return `${mdHeading(diagramT("Diagram.title", locale))}\n\n${diagramT("Diagram.empty.message", locale)}\n`;
  }
  const title = mdHeading(mdEscape(parsed.data.title ?? diagramT("Diagram.title", locale)));
  const longest = Math.max(0, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${title}\n\n${fence}mermaid\n${source}\n${fence}\n`;
}
