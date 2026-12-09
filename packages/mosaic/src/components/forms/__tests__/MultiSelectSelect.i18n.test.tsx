/**
 * MultiSelect and Select (React runtime) resolve every user-visible string through `t(key, locale)`
 * (Mosaic standard §8): placeholder default, selected count, search aria-label, empty-list text and
 * chip-remove aria-label. Under `locale="fr"` each renders its FR value; with no locale each renders
 * its EN value (positive control on the same nodes).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { FormProvider } from "../../../runtimes/react/components/forms/FormProvider";
import { MultiSelect } from "../../../runtimes/react/components/forms/MultiSelect";
import { Select } from "../../../runtimes/react/components/forms/Select";
import { useMosaicForm } from "../../../runtimes/react/components/forms/useMosaicForm";

afterEach(cleanup);

const OPTS = [
  { value: "fr", label: "France" },
  { value: "es", label: "Spain" },
];
const SELECT_OPTS = OPTS.map((o) => ({ ...o, disabled: false }));

function MultiHarness({ locale, initial = [] }: { locale?: "en" | "fr"; initial?: string[] }) {
  const form = useMosaicForm({
    schema: z.object({ countries: z.array(z.string()) }),
    defaultValues: { countries: initial },
  });
  return (
    <FormProvider form={form}>
      <MultiSelect name="countries" label="Pays" options={OPTS} searchable locale={locale} />
    </FormProvider>
  );
}

function SelectHarness({ locale }: { locale?: "en" | "fr" }) {
  const form = useMosaicForm({
    schema: z.object({ country: z.string() }),
    defaultValues: { country: "" },
  });
  return (
    <FormProvider form={form}>
      <Select name="country" label="Pays" options={SELECT_OPTS} searchable locale={locale} />
    </FormProvider>
  );
}

describe("MultiSelect i18n (React runtime)", () => {
  it("locale fr: FR placeholder, search aria-label and empty text", () => {
    render(<MultiHarness locale="fr" />);
    const trigger = screen.getByTestId("multiselect-trigger");
    expect(trigger.textContent).toBe("Sélectionner des options…");
    fireEvent.click(trigger);
    const search = screen.getByRole("textbox", { name: "Rechercher des options" });
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("Aucune option disponible")).toBeTruthy();
  });

  it("locale fr: FR selected count and FR chip-remove label", () => {
    render(<MultiHarness locale="fr" initial={["fr", "es"]} />);
    expect(screen.getByTestId("multiselect-trigger").textContent).toBe("2 sélectionné(s)");
    expect(screen.getByLabelText("Retirer France")).toBeTruthy();
  });

  it("no locale: EN values on the same nodes (positive control)", () => {
    const { unmount } = render(<MultiHarness />);
    const trigger = screen.getByTestId("multiselect-trigger");
    expect(trigger.textContent).toBe("Select options…");
    fireEvent.click(trigger);
    const search = screen.getByRole("textbox", { name: "Search options" });
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("No options available")).toBeTruthy();
    unmount();
    render(<MultiHarness initial={["fr", "es"]} />);
    expect(screen.getByTestId("multiselect-trigger").textContent).toBe("2 selected");
    expect(screen.getByLabelText("Remove France")).toBeTruthy();
  });
});

describe("Select i18n (React runtime)", () => {
  it("locale fr: FR search aria-label, search placeholder and empty text", () => {
    render(<SelectHarness locale="fr" />);
    fireEvent.click(screen.getByRole("combobox"));
    const search = screen.getByRole("textbox", { name: "Rechercher des options" });
    expect(search.getAttribute("placeholder")).toBe("Rechercher…");
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("Aucune option disponible")).toBeTruthy();
  });

  it("no locale: EN values on the same nodes (positive control)", () => {
    render(<SelectHarness />);
    fireEvent.click(screen.getByRole("combobox"));
    const search = screen.getByRole("textbox", { name: "Search options" });
    expect(search.getAttribute("placeholder")).toBe("Search…");
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("No options available")).toBeTruthy();
  });
});
