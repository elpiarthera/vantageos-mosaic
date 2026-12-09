import type { MosaicLocale } from "../../i18n/strings.js";
import strings from "./Diagram.i18n.json";

/**
 * Diagram's strings, read from its own `Diagram.i18n.json` (standard section 8, "each component
 * declares its i18n keys in its i18n.json"), mirrored verbatim in the mosaic-i18n locales.
 *
 * DECLARED DIVERGENCE from the views that resolve through the shared table in
 * `src/i18n/strings.ts`, the same one Chart makes: that table is bundled into the root entry, and
 * Diagram ships on its own subpath, so its strings ship with it and `dist/index.js` does not grow.
 * Parity (EN = FR = locales) is asserted in Diagram.test.tsx.
 */

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type DiagramI18nKey = Leaves<(typeof strings)["en"]>;

function flatten(node: object, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === "string") out[`${prefix}${k}`] = v;
    else Object.assign(out, flatten(v as object, `${prefix}${k}.`));
  }
  return out;
}

const TABLE: Record<MosaicLocale, Record<string, string>> = {
  en: flatten(strings.en),
  fr: flatten(strings.fr),
};

/** Resolves a Diagram string. Both locales carry every key (asserted by the parity test). */
export function diagramT(key: DiagramI18nKey, locale: MosaicLocale): string {
  return TABLE[locale][key] as string;
}
