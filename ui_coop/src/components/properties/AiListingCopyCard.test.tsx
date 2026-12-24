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
      screen.getByRole("button", { name: /Generate Listing Details & Copy/i })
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
      screen.getByRole("button", { name: /Generate Listing Details & Copy/i })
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
      screen.getByRole("button", { name: /Generate Listing Details & Copy/i })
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

  it("automatically places discovered photos onto Photos Tab (#6) for a fresh listing with no photos", async () => {
    const onImportPhotos = vi.fn();
    const onOpenPhotosTab = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          extractionMode: "AI",
          webGrounded: true,
          streetViewConfigured: true,
          nearbyHighlights: ["Table Rock Lake"],
          discoveredPhotos: [
            {
              url: "streetview://257%20Clubhouse%20Dr%2C%20Branson%2C%20MO%2065616%2C%20US",
              previewUrl: "data:image/jpeg;base64,/9j/4AAQ",
              sourceLabel: "Google Street View (Exterior)",
              sourceType: "STREET_VIEW",
              caption: "Property exterior view",
            },
            {
              url: "https://ssl.cdn-redfin.com/photo/condo-front.jpg",
              previewUrl: "https://ssl.cdn-redfin.com/photo/condo-front.jpg",
              sourceLabel: "Redfin",
              sourceType: "WEB_LISTING",
            },
          ],
          headlines: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              text: "Cozy 1BR Pointe Royale Condo",
            },
          ],
          descriptions: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              summary: "Warm getaway.",
              html: "<p>Relax in Branson.</p>",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => (
      <AiListingCopyCard
        getIdToken={async () => "fake-token"}
        addressLine1="257 Clubhouse Dr #13"
        city="Branson"
        stateProvince="MO"
        postalCode="65616"
        countryCode="US"
        propertyType="condo"
        maxGuests={4}
        bedrooms={1}
        beds={1}
        bathrooms={1}
        amenities={["wifi"]}
        vacationExperiences={[]}
        currentTitle=""
        existingPhotoCount={0}
        onSelectHeadline={vi.fn()}
        onSelectDescription={vi.fn()}
        onImportPhotos={onImportPhotos}
        onOpenPhotosTab={onOpenPhotosTab}
      />
    ));

    fireEvent.click(
      screen.getByRole("button", { name: /Generate Listing Details & Copy/i })
    );
    flush();

    await waitFor(() => {
      expect(screen.getByText(/Added to Photos Tab \(#6\)/i)).toBeInTheDocument();
    });

    expect(onImportPhotos).toHaveBeenCalledTimes(1);
    expect(onImportPhotos).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ sourceType: "STREET_VIEW" }),
        expect.objectContaining({ sourceType: "WEB_LISTING", sourceLabel: "Redfin" }),
      ])
    );

    fireEvent.click(screen.getByRole("button", { name: /View on Photos Tab \(#6\)/i }));
    flush();
    expect(onOpenPhotosTab).toHaveBeenCalledTimes(1);
  });

  it("lets hosts manually select and confirm rights when the listing already has photos", async () => {
    const onImportPhotos = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          extractionMode: "AI",
          webGrounded: true,
          streetViewConfigured: true,
          nearbyHighlights: ["Table Rock Lake"],
          discoveredPhotos: [
            {
              url: "streetview://257%20Clubhouse%20Dr%2C%20Branson%2C%20MO%2065616%2C%20US",
              previewUrl: "data:image/jpeg;base64,/9j/4AAQ",
              sourceLabel: "Google Street View (Exterior)",
              sourceType: "STREET_VIEW",
              caption: "Property exterior view",
            },
            {
              url: "https://ssl.cdn-redfin.com/photo/condo-front.jpg",
              previewUrl: "https://ssl.cdn-redfin.com/photo/condo-front.jpg",
              sourceLabel: "Redfin",
              sourceType: "WEB_LISTING",
            },
          ],
          headlines: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              text: "Cozy 1BR Pointe Royale Condo",
            },
          ],
          descriptions: [
            {
              style: "WARM_WELCOMING",
              styleLabel: "Warm & Welcoming",
              summary: "Warm getaway.",
              html: "<p>Relax in Branson.</p>",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => (
      <AiListingCopyCard
        getIdToken={async () => "fake-token"}
        addressLine1="257 Clubhouse Dr #13"
        city="Branson"
        stateProvince="MO"
        postalCode="65616"
        countryCode="US"
        propertyType="condo"
        maxGuests={4}
        bedrooms={1}
        beds={1}
        bathrooms={1}
        amenities={["wifi"]}
        vacationExperiences={[]}
        currentTitle=""
        existingPhotoCount={2}
        onSelectHeadline={vi.fn()}
        onSelectDescription={vi.fn()}
        onImportPhotos={onImportPhotos}
      />
    ));

    fireEvent.click(
      screen.getByRole("button", { name: /Generate Listing Details & Copy/i })
    );
    flush();

    await waitFor(() => {
      expect(screen.getByText(/Found Property Photos \(2\)/i)).toBeInTheDocument();
    });

    expect(onImportPhotos).not.toHaveBeenCalled();

    const importBtn = screen.getByRole("button", { name: /Add Selected to Photos Tab \(2\)/i });
    expect(importBtn).toBeDisabled();

    // Deselect the web photo so only Street View remains selected
    const redfinCard = screen.getByRole("button", { name: /Web: Redfin/i });
    expect(redfinCard).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(redfinCard);
    flush();
    expect(redfinCard).toHaveAttribute("aria-pressed", "false");

    const updatedImportBtn = screen.getByRole("button", { name: /Add Selected to Photos Tab \(1\)/i });
    expect(updatedImportBtn).toBeDisabled();

    // Confirm photo ownership/permission checkbox
    const rightsCheckbox = screen.getByRole("checkbox", {
      name: /I own or have permission to use the selected photos for this listing/i,
    });
    fireEvent.click(rightsCheckbox);
    flush();
    expect(updatedImportBtn).not.toBeDisabled();

    fireEvent.click(updatedImportBtn);
    flush();

    expect(onImportPhotos).toHaveBeenCalledTimes(1);
    expect(onImportPhotos).toHaveBeenCalledWith([
      expect.objectContaining({
        sourceType: "STREET_VIEW",
        url: "streetview://257%20Clubhouse%20Dr%2C%20Branson%2C%20MO%2065616%2C%20US",
      }),
    ]);
    expect(screen.getByRole("button", { name: /Added 1 Photo!/i })).toBeInTheDocument();
  });
});
