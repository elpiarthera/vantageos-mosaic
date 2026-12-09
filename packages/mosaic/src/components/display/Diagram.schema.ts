import * as z from "zod";

// i18nKeys: Diagram.title, Diagram.empty.message, Diagram.loading, Diagram.rendering, Diagram.error.invalidProps, Diagram.error.render, Diagram.source.label, Diagram.edit.open, Diagram.edit.field, Diagram.edit.save, Diagram.edit.cancel, Diagram.edit.saving

/**
 * Diagram: a process diagram drawn by Mermaid from its source text, validated strictly.
 *
 * Every object is a `z.strictObject`: a key outside the props below (a Mermaid config, a
 * `securityLevel`, a callback name) is REFUSED and the view renders its error state. No Mermaid
 * option is ever read from the props: the view builds the Mermaid config itself
 * (`mermaidConfig` in Diagram.logic.ts), always with `securityLevel: "strict"`.
 *
 * DECLARED DIVERGENCE (no diagram-kind allow-list): Mermaid tells the diagram kind only through its
 * own detector (`detectType` / the `diagramType` of a render), which needs the loaded library and
 * a DOM. The schema runs on servers too (`validateDiagramProps`, the markdown fallback), so it does
 * not load Mermaid, and a hand-typed list of kinds would drift from the Mermaid version installed.
 * The kind Mermaid detected is exposed on the rendered figure as `data-diagram-type`.
 *
 * Every field has a default or is optional, so `{}` parses: a ChatGPT entrypoint opens with empty
 * arguments and the view then shows its empty state.
 */

/** Longest accepted Mermaid source, in UTF-16 code units (Mermaid's own `maxTextSize` is 50,000). */
export const DIAGRAM_SOURCE_MAX_LENGTH = 20_000;

const label = z.string().max(200);

/** Where an edit goes: the server tool to call, and the argument that carries the new source. */
export const DiagramEditSchema = z.strictObject({
  /** Name of the server tool called with the edited source (through `useCallTool`). */
  tool: z.string().min(1).max(128),
  /** Argument name of that tool for the new source; also read back from `structuredContent`. */
  argument: z.string().min(1).max(64).default("source"),
});

export const DiagramPropsSchema = z.strictObject({
  /** Mermaid source text. Missing or blank: the empty state. */
  source: z.string().max(DIAGRAM_SOURCE_MAX_LENGTH).optional(),
  /** Visible caption, and the accessible name unless `ariaLabel` is given. */
  title: label.optional(),
  /** Accessible name; defaults to the title, then to the generic "Diagram" label. */
  ariaLabel: z.string().min(1).max(200).optional(),
  /** Enables the edit mode; the edited source is sent to `edit.tool`. */
  edit: DiagramEditSchema.optional(),
  /** Host theme (`useMosaicHostTheme(app).theme`); colours come from @vantageos/mosaic-tokens. */
  theme: z.enum(["light", "dark"]).default("light"),
  loading: z.boolean().default(false),
  locale: z.enum(["en", "fr"]).default("en"),
});

export type DiagramEdit = z.output<typeof DiagramEditSchema>;
export type DiagramProps = z.input<typeof DiagramPropsSchema>;
export type DiagramPropsOutput = z.output<typeof DiagramPropsSchema>;

export function validateDiagramProps(raw: unknown): DiagramPropsOutput {
  return DiagramPropsSchema.parse(raw);
}
