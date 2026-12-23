import { afterEach, describe, expect, it } from "vitest";
import { createSignal, flush } from "solid-js";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import BedConfigurationsEditor from "./BedConfigurationsEditor";
import { createBedItem, type BedConfigurationItem } from "~/lib/bed-configurations";

describe("BedConfigurationsEditor", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders configured beds and dynamically recalculates Total Beds and Max Guests when beds are added or edited", () => {
    function Harness() {
      const [beds, setBeds] = createSignal<BedConfigurationItem[]>([
        createBedItem("KING", "Primary Bedroom", 1, 2),
      ]);
      return <BedConfigurationsEditor beds={beds()} onChange={setBeds} />;
    }

    render(() => <Harness />);
    flush();

    expect(screen.getByText(/1 bed/i)).toBeInTheDocument();
    expect(screen.getByText(/Max Guests: 2/i)).toBeInTheDocument();

    // Quick-add a Couch (sleeps 1) and a Bunk Bed (sleeps 2)
    fireEvent.click(screen.getByRole("button", { name: /\+ Couch \(1\)/i }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /\+ Bunk Bed \(2\)/i }));
    flush();

    expect(screen.getByText(/3 beds/i)).toBeInTheDocument();
    expect(screen.getByText(/Max Guests: 5/i)).toBeInTheDocument();

    // Change Bunk Bed to Bunk Bed (Full over Full) -> default capacity 4 -> total Max Guests becomes 2 + 1 + 4 = 7
    const bedTypeSelect3 = screen.getByLabelText("Bed type 3") as HTMLSelectElement;
    fireEvent.change(bedTypeSelect3, { target: { value: "BUNK_FULL_OVER_FULL" } });
    flush();

    expect(screen.getByText(/Max Guests: 7/i)).toBeInTheDocument();
  });
});
