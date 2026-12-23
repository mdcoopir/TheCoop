import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import AiListingCopyCard from "./AiListingCopyCard";

describe("AiListingCopyCard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("generates styled headlines and descriptions from address context and applies chosen options", async () => {
    const onSelectHeadline = vi.fn();
    const onSelectDescription = vi.fn();
    const onApplyDetectedDetails = vi.fn();
    let capturedBody: any = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          extractionMode: "AI",
          webGrounded: true,
          nearbyHighlights: ["Cathedral Rock Trail", "Oak Creek Canyon"],
          detectedPropertyDetails: {
            propertyType: "villa",
            bedrooms: 4,
            bathrooms: 3,
            beds: 5,
            maxGuests: 8,
            amenities: ["pool", "hot_tub", "wifi"],
            sourceSummary: "Zillow & Redfin",
            webGrounded: true,
            confidence: "HIGH",
          },
          headlines: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              text: "Inviting Sedona Villa with Heated Pool Near Red Rocks",
            },
            {
              style: "LUXURY_BOUTIQUE",
              styleLabel: "Luxury & Boutique",
              text: "Elevated Sedona Sanctuary · Private Pool & Canyon Views",
            },
            {
              style: "ADVENTURE_LOCAL",
              styleLabel: "Adventure & Local Attractions",
              text: "Sedona Basecamp Minutes from Cathedral Rock & Oak Creek",
            },
          ],
          descriptions: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              summary: "Cozy and family-friendly tone.",
              html: "<h2>Welcome to Sedona</h2><p>Relax together with stunning red rock views.</p>",
            },
            {
              style: "LUXURY_BOUTIQUE",
              styleLabel: "Luxury & Boutique",
              summary: "Resort-style sophistication.",
              html: "<h2>Boutique Canyon Sanctuary</h2><p>Designer finishes and sunset patio.</p>",
            },
            {
              style: "ADVENTURE_LOCAL",
              styleLabel: "Adventure & Local Attractions",
              summary: "Destination-forward copy for explorers.",
              html: "<h2>Explore Cathedral Rock</h2><p>Step outside to world-class trails.</p>",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <AiListingCopyCard
        getIdToken={async () => "fake-token"}
        addressLine1="420 Red Canyon Ridge"
        city="Sedona"
        stateProvince="AZ"
        postalCode="86336"
        countryCode="US"
        propertyType="villa"
        maxGuests={8}
        bedrooms={4}
        beds={5}
        bathrooms={3}
        amenities={["pool", "hot_tub"]}
        vacationExperiences={["canyon-red-rocks"]}
        currentTitle=""
        onSelectHeadline={onSelectHeadline}
        onSelectDescription={onSelectDescription}
        onApplyDetectedDetails={onApplyDetectedDetails}
      />
    ));

    expect(screen.getByText(/420 Red Canyon Ridge, Sedona, AZ 86336/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Luxury & Boutique/i }));
    flush();

    const notesInput = screen.getByLabelText(
      "Optional extra details for AI copy"
    ) as HTMLInputElement;
    notesInput.value = "Newly remodeled sunset patio";
    fireEvent.input(notesInput);
    flush();

    fireEvent.click(
      screen.getByRole("button", { name: /Generate Headlines & Descriptions/i })
    );
    flush();

    await waitFor(() => {
      expect(screen.getByText("Cathedral Rock Trail")).toBeInTheDocument();
    });

    expect(capturedBody.city).toBe("Sedona");
    expect(capturedBody.preferredStyle).toBe("LUXURY_BOUTIQUE");
    expect(capturedBody.extraNotes).toBe("Newly remodeled sunset patio");

    // Detected property capacity & amenities bar renders with Live Web Match badge and one-click Apply
    expect(screen.getByText(/Detected Property Capacity & Amenities/i)).toBeInTheDocument();
    expect(screen.getByText(/Live Web Match/i)).toBeInTheDocument();
    expect(screen.getByText(/Sources: Zillow & Redfin/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Apply Capacity & Amenities/i }));
    flush();
    expect(onApplyDetectedDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        bedrooms: 4,
        bathrooms: 3,
        maxGuests: 8,
        amenities: ["pool", "hot_tub", "wifi"],
      })
    );
    expect(
      screen.getByRole("button", { name: /Capacity & Amenities Applied/i })
    ).toBeInTheDocument();

    const headlineButtons = screen.getAllByRole("button", { name: /Use This Headline/i });
    expect(headlineButtons).toHaveLength(3);
    fireEvent.click(headlineButtons[1]!);
    flush();

    expect(onSelectHeadline).toHaveBeenCalledWith(
      "Elevated Sedona Sanctuary · Private Pool & Canyon Views"
    );
    expect(screen.getByRole("button", { name: /Headline Applied/i })).toBeInTheDocument();

    const descButtons = screen.getAllByRole("button", { name: /Use This Description/i });
    expect(descButtons).toHaveLength(3);
    fireEvent.click(descButtons[2]!);
    flush();

    expect(onSelectDescription).toHaveBeenCalledWith(
      "<h2>Explore Cathedral Rock</h2><p>Step outside to world-class trails.</p>"
    );
    expect(screen.getByRole("button", { name: /Description Applied/i })).toBeInTheDocument();
  });

  it("shows a helpful error when no address fields have been entered yet", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(() => (
      <AiListingCopyCard
        getIdToken={async () => "fake-token"}
        addressLine1=""
        city=""
        stateProvince=""
        postalCode=""
        countryCode="US"
        propertyType="entire_home"
        maxGuests={4}
        bedrooms={2}
        beds={2}
        bathrooms={1}
        amenities={[]}
        vacationExperiences={[]}
        currentTitle=""
        onSelectHeadline={vi.fn()}
        onSelectDescription={vi.fn()}
      />
    ));

    fireEvent.click(
      screen.getByRole("button", { name: /Generate Headlines & Descriptions/i })
    );
    flush();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Enter at least a street address, city, or state/i
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows an upgrade to Host Plus prompt when a non-Host Plus user clicks generate", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "HOST_PLUS_REQUIRED",
          error:
            "Host Plus membership required. Upgrade to Host Plus to use the AI Headline & Description Writer.",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => (
      <AiListingCopyCard
        getIdToken={async () => "fake-token"}
        addressLine1="420 Red Canyon Ridge"
        city="Sedona"
        stateProvince="AZ"
        postalCode="86336"
        countryCode="US"
        propertyType="villa"
        maxGuests={6}
        bedrooms={3}
        beds={3}
        bathrooms={2}
        amenities={["wifi"]}
        vacationExperiences={[]}
        currentTitle=""
        onSelectHeadline={vi.fn()}
        onSelectDescription={vi.fn()}
      />
    ));

    fireEvent.click(
      screen.getByRole("button", { name: /Generate Headlines & Descriptions/i })
    );
    flush();

    await waitFor(() => {
      expect(screen.getByText(/Host Plus Feature/i)).toBeInTheDocument();
    });
    const upgradeLink = screen.getByRole("link", { name: /Upgrade to Host Plus/i });
    expect(upgradeLink).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&action=subscribe#host-plus-details"
    );
    expect(screen.getByRole("link", { name: /More Information/i })).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&view=info#host-plus-details"
    );
  });
});
