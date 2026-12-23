import { afterEach, describe, expect, it, vi } from "vitest";
import { createSignal, flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import StreetAddressAutocomplete from "./StreetAddressAutocomplete";

describe("StreetAddressAutocomplete", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("suggests recognized addresses in the entered ZIP and autofills all fields when selected", async () => {
    const onSelectSuggestion = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          suggestions: [
            {
              addressLine1: "420 Red Canyon Ridge",
              city: "Sedona",
              stateProvince: "AZ",
              postalCode: "86336",
              countryCode: "US",
              lat: 34.8697,
              lng: -111.761,
              formattedAddress: "420 Red Canyon Ridge, Sedona, AZ 86336",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const [addr, setAddr] = createSignal("");

    render(() => (
      <StreetAddressAutocomplete
        value={addr()}
        postalCode="86336"
        city="Sedona"
        stateProvince="AZ"
        countryCode="US"
        getIdToken={async () => "fake-token"}
        ariaLabel="Street address"
        onInput={setAddr}
        onSelectSuggestion={onSelectSuggestion}
      />
    ));

    const input = screen.getByRole("combobox", { name: "Street address" }) as HTMLInputElement;
    input.value = "420 Red";
    fireEvent.input(input);
    flush();

    await waitFor(() => {
      expect(screen.getByText("420 Red Canyon Ridge")).toBeInTheDocument();
    });

    fireEvent.mouseDown(screen.getByText("420 Red Canyon Ridge"));
    flush();

    expect(onSelectSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({
        addressLine1: "420 Red Canyon Ridge",
        city: "Sedona",
        stateProvince: "AZ",
        postalCode: "86336",
      })
    );
  });

  it("shows inline Tab ghost completion and autofills on Tab key", async () => {
    const onSelectSuggestion = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          suggestions: [
            {
              addressLine1: "735 Jordan Rd",
              city: "Sedona",
              stateProvince: "AZ",
              postalCode: "86336",
              countryCode: "US",
              lat: 34.8783,
              lng: -111.7627,
              formattedAddress: "735 Jordan Rd, Sedona, AZ, 86336, USA",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const [addr, setAddr] = createSignal("");

    render(() => (
      <StreetAddressAutocomplete
        value={addr()}
        postalCode="86336"
        city="Sedona"
        stateProvince="AZ"
        countryCode="US"
        getIdToken={async () => "fake-token"}
        ariaLabel="Street address"
        onInput={setAddr}
        onSelectSuggestion={onSelectSuggestion}
      />
    ));

    const input = screen.getByRole("combobox", { name: "Street address" }) as HTMLInputElement;
    input.value = "735 Jor";
    fireEvent.input(input);
    flush();

    await waitFor(() => {
      expect(screen.getByText("dan Rd")).toBeInTheDocument();
    });

    fireEvent.keyDown(input, { key: "Tab" });
    flush();

    expect(onSelectSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({
        addressLine1: "735 Jordan Rd",
        city: "Sedona",
        stateProvince: "AZ",
        postalCode: "86336",
      })
    );
  });
});
