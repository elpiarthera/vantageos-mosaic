import { colors, typography } from "@vantageos/mosaic-tokens";
import DOMPurify from "dompurify";
import type { MermaidConfig } from "mermaid";
import type { ToolCallResult } from "../../host/call-tool.js";
import { oklchToRgb } from "./Chart.logic.js";
import { DIAGRAM_SOURCE_MAX_LENGTH } from "./Diagram.schema.js";

/**
 * Pure helpers for Diagram (no React, no Mermaid at runtime): token colours -> Mermaid theme
 * variables, the Mermaid config (always `securityLevel: "strict"`), the SVG sanitiser, and the
 * source an edit round-trip ends on.
 */

export type DiagramTheme = "light" | "dark";

/** Reads a mosaic-tokens CSS custom property (`--mosaic-color-<name>`); "" when not defined. */
export type TokenReader = (name: string) => string;

/** The Mermaid `base` theme variables the Diagram sets (Mermaid derives the others from them). */
export interface DiagramThemeVariables {
  darkMode: boolean;
  fontFamily: string;
  background: string;
  primaryColor: string;
  primaryTextColor: string;
  primaryBorderColor: string;
  lineColor: string;
  secondaryColor: string;
  tertiaryColor: string;
  textColor: string;
}

type Slot = Exclude<keyof DiagramThemeVariables, "darkMode" | "fontFamily">;

/** Theme variable -> mosaic-tokens colour name (the same names in light and dark). */
const SLOT_TOKENS: Record<Slot, string> = {
  background: "background",
  primaryColor: "secondary",
  primaryTextColor: "foreground",
  primaryBorderColor: "border",
  lineColor: "muted-foreground",
  secondaryColor: "muted",
  tertiaryColor: "accent",
  textColor: "foreground",
};

/**
 * DECLARED DIVERGENCE (the one Chart.logic.ts makes): @vantageos/mosaic-tokens exports its LIGHT
 * values to JS only; dark values exist only as CSS custom properties under `[data-theme="dark"]`.
 * Dark is read from the CSS (the diagram's own figure carries `data-theme`); when tokens.css is
 * not loaded, dark falls back to these light token names, chosen for light-on-dark contrast.
 */
const DARK_FALLBACK: Record<Slot, string> = {
  background: "foreground",
  primaryColor: "neutral-700",
  primaryTextColor: "background",
  primaryBorderColor: "neutral-500",
  lineColor: "muted-foreground",
  secondaryColor: "neutral-700",
  tertiaryColor: "neutral-700",
  textColor: "background",
};

const SLOTS = Object.keys(SLOT_TOKENS) as Slot[];

const token = (name: string): string => String(colors[name]);

/**
 * Mermaid theme variables for a theme, as sRGB (Mermaid's colour library does not parse `oklch()`).
 * Light: the @vantageos/mosaic-tokens JS values. Dark: tokens.css through `read`, else the fallback.
 */
export function resolveDiagramThemeVariables(
  theme: DiagramTheme,
  read: TokenReader = () => "",
): DiagramThemeVariables {
  const pick = (slot: Slot) =>
    theme === "light"
      ? token(SLOT_TOKENS[slot])
      : read(SLOT_TOKENS[slot]) || token(DARK_FALLBACK[slot]);
  const out = {
    darkMode: theme === "dark",
    fontFamily: String(typography["font-sans"]),
  } as DiagramThemeVariables;
  for (const slot of SLOTS) out[slot] = oklchToRgb(pick(slot));
  return out;
}

/**
 * Config keys the source can never change, by directive (`%%{init}%%`) or by front matter, at any
 * depth. They are added to Mermaid's own list (`mermaid.mermaidAPI.defaultConfig.secure`, passed in
 * at call time, never retyped here).
 * - `dompurifyConfig` would let a source relax Mermaid's label sanitiser.
 * - `themeCSS`, `themeVariables`, `fontFamily` and `altFontFamily` end up in the diagram's
 *   stylesheet, where a value can carry a `url(...)` beacon. They are locked rather than checked
 *   value by value: Mermaid's own check lets some of these values through, and the Diagram sets its
 *   colours and font from the mosaic tokens, so no source needs to. `mermaidConfig` still sets them:
 *   the lock applies to the source, never to the config given to `mermaid.initialize`.
 * - `secure` and `securityLevel` are already Mermaid defaults and are listed again so the lock holds
 *   even if a Mermaid release drops them.
 */
export const DIAGRAM_LOCKED_KEYS = [
  "secure",
  "securityLevel",
  "dompurifyConfig",
  "themeCSS",
  "themeVariables",
  "fontFamily",
  "altFontFamily",
];

export type DiagramMermaidConfig = MermaidConfig & {
  startOnLoad: false;
  securityLevel: "strict";
  theme: "base";
  themeVariables: DiagramThemeVariables;
  suppressErrorRendering: true;
  secure: string[];
};

/**
 * The config handed to `mermaid.initialize` before every render. `securityLevel` is always
 * "strict": Mermaid encodes HTML in labels, sanitises `click ... href` URLs and binds no `click
 * ... call` callback. `suppressErrorRendering` keeps Mermaid from drawing its own error SVG; the
 * Diagram renders its error state instead.
 */
export function mermaidConfig(
  theme: DiagramTheme,
  read: TokenReader = () => "",
  mermaidSecure: readonly string[] = [],
): DiagramMermaidConfig {
  const themeVariables = resolveDiagramThemeVariables(theme, read);
  return {
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables,
    fontFamily: themeVariables.fontFamily,
    suppressErrorRendering: true,
    secure: [...new Set([...mermaidSecure, ...DIAGRAM_LOCKED_KEYS])],
  };
}

/**
 * Second sanitising pass over the SVG Mermaid returns, before it is inserted: the same DOMPurify
 * options Mermaid applies in strict mode (`foreignObject` HTML labels kept), so a clean SVG passes
 * unchanged, and a script, an event handler or a `javascript:` URL that reached the output by any
 * route (a Mermaid regression, a relaxed sanitiser) is removed.
 */
export function sanitizeDiagramSvg(svg: string): string {
  return DOMPurify.sanitize(svg, {
    ADD_TAGS: ["foreignobject"],
    ADD_ATTR: ["dominant-baseline"],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
  });
}

/** The source when it has content; a missing or blank source is absent (the empty state). */
export function presentSource(source: string | undefined): string | undefined {
  return source !== undefined && source.trim() !== "" ? source : undefined;
}

/**
 * The source an accepted edit ends on: `structuredContent[argument]` when the tool returned a
 * usable one (a non-blank string within DIAGRAM_SOURCE_MAX_LENGTH: the server may normalise the
 * source), otherwise the source the user submitted.
 */
export function editedSource(result: ToolCallResult, argument: string, submitted: string): string {
  const content = result.structuredContent;
  const returned =
    typeof content === "object" && content !== null
      ? (content as Record<string, unknown>)[argument]
      : undefined;
  return typeof returned === "string" &&
    presentSource(returned) !== undefined &&
    returned.length <= DIAGRAM_SOURCE_MAX_LENGTH
    ? returned
    : submitted;
}
