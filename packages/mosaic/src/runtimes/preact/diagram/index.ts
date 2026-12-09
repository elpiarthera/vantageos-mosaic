/**
 * @vantageos/mosaic/preact/diagram — Diagram (Mermaid) on its own subpath.
 *
 * Kept out of the root entry and of /preact/display so Mermaid (an optional peer, `mermaid@^12`) is
 * loaded only by a consumer that imports this subpath. Shared cross-runtime implementation (the
 * tsup preact pass aliases react -> preact/compat).
 */
export { Diagram } from "../../../components/display/Diagram.js";
export type { DiagramViewProps } from "../../../components/display/Diagram.js";
export type {
  DiagramEdit,
  DiagramProps,
  DiagramPropsOutput,
} from "../../../components/display/Diagram.schema.js";
export {
  DIAGRAM_SOURCE_MAX_LENGTH,
  DiagramEditSchema,
  DiagramPropsSchema,
  validateDiagramProps,
} from "../../../components/display/Diagram.schema.js";
export { diagramToMarkdown } from "../../../components/display/Diagram.markdown.js";
export type {
  DiagramMermaidConfig,
  DiagramThemeVariables,
} from "../../../components/display/Diagram.logic.js";
export {
  DIAGRAM_LOCKED_KEYS,
  editedSource,
  mermaidConfig,
  resolveDiagramThemeVariables,
  sanitizeDiagramSvg,
} from "../../../components/display/Diagram.logic.js";
