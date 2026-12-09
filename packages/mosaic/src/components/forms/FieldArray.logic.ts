/**
 * Pure helpers for FieldArray. Runtime-agnostic — covers ARIA id generation
 * and aria-label conventions used by the React + Preact runtimes.
 *
 * `useFieldArray` itself is a thin wrapper around RHF's hook (live in the
 * runtime layer) — these helpers are the cross-runtime contract that the
 * wrapper and Storybook stories share.
 */
import { type MosaicLocale, t } from "../../i18n/strings.js";

/**
 * Fills a FieldArray i18n template in ONE pass: `{name}` gets the field name, `{n}` the 1-based
 * item number (only the Remove template carries `{n}`). A replacer function inserts each value
 * verbatim, so `$&`, `$'`, `$$` in a field name are never expanded, and a `{n}` inside the name
 * is not filled again.
 */
function fill(template: string, name: string, n?: number): string {
  return template.replace(/\{(name|n)\}/g, (_token, key: string) =>
    key === "name" ? name : String(n),
  );
}

/** Default aria-label for the wrapping list element (`FieldArray.aria.list`). */
export function buildListAriaLabel(name: string, locale: MosaicLocale = "en"): string {
  return fill(t("FieldArray.aria.list", locale), name);
}

/** Default aria-label for the per-item Remove button (`FieldArray.aria.removeItem`). */
export function buildRemoveAriaLabel(
  name: string,
  index: number,
  locale: MosaicLocale = "en",
): string {
  return fill(t("FieldArray.aria.removeItem", locale), name, index + 1);
}

/** Default aria-label for the Add button, consumer-rendered (`FieldArray.aria.addItem`). */
export function buildAddAriaLabel(name: string, locale: MosaicLocale = "en"): string {
  return fill(t("FieldArray.aria.addItem", locale), name);
}

/**
 * After removing item at `removedIndex` from an array of `previousLength`
 * items, return the index that should receive focus. Clamps to the last
 * remaining index, or `-1` if the list became empty.
 */
export function nextFocusIndexAfterRemove(previousLength: number, removedIndex: number): number {
  if (previousLength <= 1) return -1;
  const newLength = previousLength - 1;
  return Math.min(removedIndex, newLength - 1);
}
