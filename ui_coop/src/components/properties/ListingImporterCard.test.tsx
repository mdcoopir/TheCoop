import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import ListingImporterCard from "./ListingImporterCard";

describe("ListingImporterCard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("uses the address from the Property Address section above and imports via Vrbo, Airbnb, or Zillow buttons", async () => {
    const onImported = vi.fn();
    let capturedBody: any = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/import-listing/config")) {
        return new Response(JSON.stringify({ mockSamplesEnabled: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          blockedBySite: false,
          warnings: [],
          extractionMode: "PROVIDER_ADDRESS",
          draft: {
            source: "AIRBNB",
            sourceUrl: null,
            title: "Malibu Coastal Glass House",
            descriptionHtml: "<h2>Malibu Coastal Glass House</h2><p>Ocean views.</p>",
            propertyType: "entire_home",
            addressLine1: "21850 Pacific Coast Hwy",
            city: "Malibu",
            stateProvince: "CA",
            postalCode: "90265",
            countryCode: "US",
            lat: 34.0259,
            lng: -118.7798,
            maxGuests: 6,
            bedrooms: 3,
            beds: 4,
            bathrooms: 2.5,
            nightlyRateDollars: 485,
            cleaningFeeDollars: 150,
            amenities: ["wifi", "pool"],
            photoUrls: ["https://images.unsplash.com/photo-1.jpg"],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <ListingImporterCard
        getIdToken={async () => "fake-token"}
        address="21850 Pacific Coast Hwy, Malibu, CA 90265"
        onImported={onImported}
      />
    ));

    expect(screen.getByText(/21850 Pacific Coast Hwy, Malibu, CA 90265/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Import from Vrbo/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Import from Airbnb/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Import from Zillow/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Import from Airbnb/i }));
    flush();

    await waitFor(() => {
      expect(onImported).toHaveBeenCalledTimes(1);
    });
    expect(capturedBody).toEqual({
      mode: "ADDRESS",
      source: "AIRBNB",
      address: "21850 Pacific Coast Hwy, Malibu, CA 90265",
    });
    expect(onImported.mock.calls[0]?.[0]?.title).toBe("Malibu Coastal Glass House");
  });

  it("imports a Vrbo/Airbnb/Zillow listing URL via the Listing URL tab", async () => {
    const onImported = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/import-listing/config")) {
        return new Response(JSON.stringify({ mockSamplesEnabled: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          blockedBySite: false,
          warnings: [],
          extractionMode: "MOCK",
          draft: {
            source: "VRBO",
            sourceUrl: "mock://vrbo/sedona-retreat",
            title: "Red Rock Vista Villa",
            descriptionHtml: "<h2>Red Rock Vista Villa</h2><p>Amazing desert views.</p>",
            propertyType: "villa",
            addressLine1: "420 Red Canyon Ridge",
            city: "Sedona",
            stateProvince: "AZ",
            postalCode: "86336",
            countryCode: "US",
            lat: 34.8697,
            lng: -111.761,
            maxGuests: 8,
            bedrooms: 4,
            beds: 5,
            bathrooms: 3,
            nightlyRateDollars: 345,
            cleaningFeeDollars: 125,
            amenities: ["wifi", "pool"],
            photoUrls: ["https://images.unsplash.com/photo-1.jpg"],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <ListingImporterCard
        getIdToken={async () => "fake-token"}
        address=""
        onImported={onImported}
      />
    ));

    fireEvent.click(screen.getAllByRole("button", { name: /^Listing URL$/i })[0]!);
    flush();

    const input = screen.getByLabelText(
      "Vrbo, Airbnb, or Zillow listing URL"
    ) as HTMLInputElement;
    input.value = "https://www.vrbo.com/12345";
    fireEvent.input(input);
    flush();
    fireEvent.click(screen.getByRole("button", { name: /Import Listing/i }));
    flush();

    await waitFor(() => {
      expect(onImported).toHaveBeenCalledTimes(1);
    });
    expect(onImported.mock.calls[0]?.[0]?.title).toBe("Red Rock Vista Villa");
    expect(screen.getByRole("status")).toHaveTextContent(/Imported/i);
  });

  it("switches to Paste Text & Photos automatically when a listing URL is blocked", async () => {
    const onImported = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/import-listing/config")) {
        return new Response(JSON.stringify({ mockSamplesEnabled: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          blockedBySite: true,
          warnings: ["ZILLOW restricted automated access. Paste your text below."],
          draft: {
            source: "ZILLOW",
            sourceUrl: "https://www.zillow.com/homedetails/1/",
            title: null,
            descriptionHtml: null,
            propertyType: null,
            addressLine1: null,
            city: null,
            stateProvince: null,
            postalCode: null,
            countryCode: "US",
            lat: null,
            lng: null,
            maxGuests: null,
            bedrooms: null,
            beds: null,
            bathrooms: null,
            nightlyRateDollars: null,
            cleaningFeeDollars: null,
            amenities: [],
            photoUrls: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <ListingImporterCard
        getIdToken={async () => "fake-token"}
        address=""
        onImported={onImported}
      />
    ));

    fireEvent.click(screen.getAllByRole("button", { name: /^Listing URL$/i })[0]!);
    flush();

    const input = screen.getByLabelText(
      "Vrbo, Airbnb, or Zillow listing URL"
    ) as HTMLInputElement;
    input.value = "https://www.zillow.com/homedetails/1/";
    fireEvent.input(input);
    flush();
    fireEvent.click(screen.getByRole("button", { name: /Import Listing/i }));
    flush();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Parse & Fill Form/i })).toBeInTheDocument();
    });
    expect(onImported).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(/ZILLOW restricted automated access/i);
  });
});
