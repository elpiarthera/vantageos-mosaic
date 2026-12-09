/**
 * FieldArray (React runtime) resolves its aria-labels through `t(key, locale)` (Mosaic standard §8):
 * the list label, the per-item Remove label (field name + 1-based index) and the Add label. Under
 * `locale="fr"` each is the FR text; with no locale each is the EN text (positive control, same
 * nodes). The field name is inserted verbatim: `$&`, `$'`, `$$` and a literal `{n}` in a name are
 * never expanded.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { FieldArray } from "../../../runtimes/react/components/forms/FieldArray";
import { FormProvider } from "../../../runtimes/react/components/forms/FormProvider";
import { useMosaicForm } from "../../../runtimes/react/components/forms/useMosaicForm";
import { buildAddAriaLabel, buildListAriaLabel, buildRemoveAriaLabel } from "../FieldArray.logic";

afterEach(cleanup);

describe("FieldArray.logic i18n", () => {
  it("locale fr: Remove label is French, with the field name and the 1-based index", () => {
    expect(buildRemoveAriaLabel("vars", 0, "fr")).toBe("Supprimer l'élément 1 de vars");
    expect(buildRemoveAriaLabel("vars", 2, "fr")).toBe("Supprimer l'élément 3 de vars");
  });

  it("locale fr: Add and list labels are French", () => {
    expect(buildAddAriaLabel("vars", "fr")).toBe("Ajouter un élément à vars");
    expect(buildListAriaLabel("vars", "fr")).toBe("Éléments de vars");
  });

  it("no locale and locale en: the English labels are unchanged", () => {
    expect(buildRemoveAriaLabel("vars", 0)).toBe("Remove vars item 1");
    expect(buildRemoveAriaLabel("vars", 0, "en")).toBe("Remove vars item 1");
    expect(buildAddAriaLabel("vars", "en")).toBe("Add vars item");
    expect(buildListAriaLabel("vars", "en")).toBe("vars items");
  });

  it("a field name holding $&, $', $$ or {n} is inserted verbatim", () => {
    expect(buildRemoveAriaLabel("a$&b", 1, "fr")).toBe("Supprimer l'élément 2 de a$&b");
    expect(buildRemoveAriaLabel("a$'b$$", 0, "en")).toBe("Remove a$'b$$ item 1");
    expect(buildRemoveAriaLabel("x{n}", 0, "en")).toBe("Remove x{n} item 1");
    expect(buildAddAriaLabel("a$&b", "fr")).toBe("Ajouter un élément à a$&b");
    expect(buildListAriaLabel("a$&b", "fr")).toBe("Éléments de a$&b");
  });
});

type Vars = { vars: { value: string }[] };

function Harness({ name = "vars", locale }: { name?: string; locale?: "en" | "fr" }) {
  const form = useMosaicForm({
    schema: z.object({ vars: z.array(z.object({ value: z.string() })) }),
    defaultValues: { vars: [{ value: "a" }, { value: "b" }] },
  });
  return (
    <FormProvider form={form}>
      <FieldArray<Vars, "vars"> name="vars" locale={locale}>
        {({ index }, { remove }) => (
          <button
            type="button"
            aria-label={buildRemoveAriaLabel(name, index, locale)}
            onClick={() => remove(index)}
          >
            x
          </button>
        )}
      </FieldArray>
      <button type="button" aria-label={buildAddAriaLabel(name, locale)}>
        +
      </button>
    </FormProvider>
  );
}

describe("FieldArray i18n (React runtime)", () => {
  it("locale fr: list, Remove and Add aria-labels are French", () => {
    render(<Harness locale="fr" />);
    expect(screen.getByRole("list").getAttribute("aria-label")).toBe("Éléments de vars");
    expect(screen.getByRole("button", { name: "Supprimer l'élément 1 de vars" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Supprimer l'élément 2 de vars" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ajouter un élément à vars" })).toBeTruthy();
  });

  it("no locale: the same nodes carry the English labels", () => {
    render(<Harness />);
    expect(screen.getByRole("list").getAttribute("aria-label")).toBe("vars items");
    expect(screen.getByRole("button", { name: "Remove vars item 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add vars item" })).toBeTruthy();
  });

  it("locale fr: a name holding $& renders verbatim", () => {
    render(<Harness name="a$&b" locale="fr" />);
    expect(screen.getByRole("button", { name: "Supprimer l'élément 1 de a$&b" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ajouter un élément à a$&b" })).toBeTruthy();
  });
});
