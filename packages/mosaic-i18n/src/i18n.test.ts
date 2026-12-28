import { describe, expect, it } from "vitest";
import { enLocale, frLocale, i18n, initMosaicI18n } from "./index.js";

/** The keys of a locale, as dotted paths. */
const keysOf = (node: object, prefix = ""): string[] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : keysOf(value as object, `${prefix}${key}.`),
  );

describe("initMosaicI18n", () => {
  it("serves French at once, then English, without waiting for a load", () => {
    const instance = initMosaicI18n("fr");
    expect(instance.t("ConfirmDialog.button.confirm")).toBe("Confirmer");
    expect(instance.t("ConfirmDialog.button.confirm", { lng: "en" })).toBe("Confirm");
  });

  it("is the shared instance, set up once", () => {
    expect(initMosaicI18n("en")).toBe(i18n);
    expect(i18n.language).toBe("fr");
  });

  it("both locales hold the same keys", () => {
    expect(keysOf(frLocale).sort()).toEqual(keysOf(enLocale).sort());
  });
});
