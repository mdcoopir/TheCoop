import { render, fireEvent } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { describe, expect, test } from "vitest";
import "@testing-library/jest-dom/vitest";
import VacationExperiencePicker from "./VacationExperiencePicker";
import type { PublicVacationExperience } from "~/lib/vacation-experiences";

const SAMPLE_CATALOG: PublicVacationExperience[] = Array.from({ length: 9 }, (_, i) => ({
  slug: `exp-${i + 1}`,
  name: `Experience ${i + 1}`,
  tagline: `Tagline ${i + 1}`,
  category: i % 2 === 0 ? "Coastal & Water" : "Mountains & Outdoors",
  imageUrl: `https://example.test/img-${i + 1}.jpg`,
}));

describe("<VacationExperiencePicker />", () => {
  test("enforces max 7 selections and supports applying location suggestions", () => {
    const [selected, setSelected] = createSignal<string[]>([]);

    const { getByText, getByRole } = render(() => (
      <VacationExperiencePicker
        catalog={SAMPLE_CATALOG}
        selected={selected()}
        onChange={setSelected}
        suggestions={[
          { slug: "exp-1", reason: "Popular in Sedona, AZ" },
          { slug: "exp-2", reason: "Popular in Sedona, AZ" },
        ]}
        suggestionsHeading="Suggested for Sedona, AZ"
        applySuggestionsLabel="Select Top Suggestions"
      />
    ));

    expect(getByText("0 / 7 selected")).toBeInTheDocument();
    expect(getByText("Suggested for Sedona, AZ")).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: "Select Top Suggestions" }));
    flush();
    expect(selected()).toEqual(["exp-1", "exp-2"]);
    expect(getByText("2 / 7 selected")).toBeInTheDocument();

    // Select up to 7 total
    for (const slug of ["exp-3", "exp-4", "exp-5", "exp-6", "exp-7"]) {
      const idx = slug.split("-")[1];
      fireEvent.click(getByRole("button", { name: new RegExp(`Experience ${idx}`) }));
      flush();
    }
    expect(selected().length).toBe(7);
    expect(getByText("7 / 7 selected")).toBeInTheDocument();

    // 8th unselected experience should be disabled
    const eighthButton = getByRole("button", { name: /Experience 8/ });
    expect(eighthButton).toBeDisabled();
  });
});
