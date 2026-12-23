import { render, fireEvent } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import PropertyCard, { type PropertySummary } from "./PropertyCard";
import ExternalPropertyPreviewModal from "./ExternalPropertyPreviewModal";

const baseProperty: PropertySummary = {
  id: "prop-1",
  source: "VMP",
  externalUrl: null,
  title: "Red Rock Retreat",
  description: "Bright desert home near trails.",
  propertyType: "entire_home",
  city: "Sedona",
  stateProvince: "AZ",
  maxGuests: 6,
  bedrooms: 3,
  beds: 4,
  bathrooms: "2.5",
  baseNightlyRateCents: 28500,
  cleaningFeeCents: 9500,
  amenities: ["wifi", "pool"],
  distanceMiles: null,
  coverPhotoUrl: "https://images.example/cover.jpg",
  photos: ["https://images.example/cover.jpg"],
};

describe("<PropertyCard /> & <ExternalPropertyPreviewModal />", () => {
  test("renders VMP listings as internal property links with a VMP badge", () => {
    const { container, getByText, queryByText } = render(() => (
      <PropertyCard property={baseProperty} />
    ));
    const link = container.querySelector("a");
    expect(link).toHaveAttribute("href", "/properties/prop-1");
    expect(getByText("VMP")).toBeInTheDocument();
    expect(getByText("View dates →")).toBeInTheDocument();
    expect(queryByText("Featured")).not.toBeInTheDocument();
  });

  test("renders a Featured badge for featured VMP listings", () => {
    const featuredProperty: PropertySummary = {
      ...baseProperty,
      isFeatured: true,
      featuredUntil: "2027-01-01T00:00:00.000Z",
    };
    const { getByText } = render(() => <PropertyCard property={featuredProperty} />);
    expect(getByText("Featured")).toBeInTheDocument();
  });

  test("renders Vrbo listings as preview triggers and opens the VMP preview modal", () => {
    const vrboListing: PropertySummary = {
      ...baseProperty,
      id: "vrbo-sedona-1",
      source: "VRBO",
      externalUrl: "https://www.vrbo.com/12345",
      title: "Oak Creek Panoramic Villa",
    };

    const onSelect = vi.fn();
    const { getByRole, getByText } = render(() => (
      <PropertyCard property={vrboListing} onSelectExternal={onSelect} />
    ));

    expect(getByText("Vrbo")).toBeInTheDocument();
    fireEvent.click(getByRole("button"));
    expect(onSelect).toHaveBeenCalledWith(vrboListing);

    const [selected, setSelected] = createSignal<PropertySummary | null>(vrboListing);
    const modal = render(() => (
      <ExternalPropertyPreviewModal
        property={selected()}
        onClose={() => setSelected(null)}
      />
    ));

    const bookLink = modal.getByRole("link", { name: /book on vrbo/i });
    expect(bookLink).toHaveAttribute("href", "https://www.vrbo.com/12345");
    expect(bookLink).toHaveAttribute("target", "_blank");
    expect(bookLink).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(modal.getByRole("button", { name: "Close preview" }));
    flush();
    expect(modal.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("renders Airbnb badge and Book on Airbnb CTA in preview modal", () => {
    const airbnbListing: PropertySummary = {
      ...baseProperty,
      id: "airbnb-sedona-1",
      source: "AIRBNB",
      externalUrl: "https://www.airbnb.com/rooms/554433",
      title: "Bell Rock Stargazer Adobe Casita",
    };

    const { getByText } = render(() => <PropertyCard property={airbnbListing} />);
    expect(getByText("Airbnb")).toBeInTheDocument();

    const modal = render(() => (
      <ExternalPropertyPreviewModal property={airbnbListing} onClose={() => {}} />
    ));
    const bookLink = modal.getByRole("link", { name: /book on airbnb/i });
    expect(bookLink).toHaveAttribute("href", "https://www.airbnb.com/rooms/554433");
    expect(bookLink).toHaveAttribute("target", "_blank");
  });
});
