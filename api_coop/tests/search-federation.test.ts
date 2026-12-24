import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mergeAndDedupeListings,
  normalizeAddressKey,
  parseDestinationInput,
  type FederatedSearchListing,
} from "../src/services/search-federation.js";
import {
  clearGeocodeCache,
  geocodeLocation,
} from "../src/services/geocoding.js";
import {
  buildExpediaRapidAuthHeader,
  mapRapidPropertyToListing,
  VrboMockProvider,
} from "../src/services/providers/vrbo.provider.js";
import {
  AirbnbMockProvider,
  mapAirbnbPartnerListing,
} from "../src/services/providers/airbnb.provider.js";
import { resolveMockProviderDelayMs } from "../src/services/providers/index.js";

function makeListing(
  overrides: Partial<FederatedSearchListing> & Pick<FederatedSearchListing, "id" | "source">
): FederatedSearchListing {
  return {
    externalUrl: overrides.source === "VMP" ? null : `https://example.com/${overrides.id}`,
    title: `Listing ${overrides.id}`,
    propertyType: "entire_home",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.5",
    baseNightlyRateCents: 28_500,
    cleaningFeeCents: 9_500,
    amenities: ["wifi", "pool"],
    distanceMiles: null,
    coverPhotoUrl: null,
    ...overrides,
  };
}

describe("search-federation address normalization & priority", () => {
  it("normalizes street suffixes, punctuation, casing, and US ZIP+4", () => {
    const k1 = normalizeAddressKey({
      addressLine1: "101 Demo Red Rock Way",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
    });
    const k2 = normalizeAddressKey({
      addressLine1: "101  demo red rock wy.",
      city: "sedona",
      stateProvince: "az",
      postalCode: "86336-0001",
    });
    assert.equal(k1, "101 demo red rock wy|sedona|az|86336");
    assert.equal(k1, k2);
  });

  it("includes addressLine2 so split 2-line addresses match 1-line external units while keeping distinct units separate", () => {
    const splitUnit13 = normalizeAddressKey({
      addressLine1: "257 Clubhouse Drive",
      addressLine2: "#13",
      city: "Branson",
      stateProvince: "MO",
      postalCode: "65616",
    });
    const combinedUnit13 = normalizeAddressKey({
      addressLine1: "257 Clubhouse Dr #13",
      city: "Branson",
      stateProvince: "MO",
      postalCode: "65616",
    });
    const splitUnit14 = normalizeAddressKey({
      addressLine1: "257 Clubhouse Drive",
      addressLine2: "#14",
      city: "Branson",
      stateProvince: "MO",
      postalCode: "65616",
    });

    assert.equal(splitUnit13, combinedUnit13);
    assert.notEqual(splitUnit13, splitUnit14);
  });

  it("returns null when street address is missing", () => {
    assert.equal(
      normalizeAddressKey({ city: "Sedona", stateProvince: "AZ", postalCode: "86336" }),
      null
    );
  });

  it("orders VMP -> VRBO -> AIRBNB and deduplicates duplicates by highest priority", () => {
    const sameAddress = {
      addressLine1: "101 Demo Red Rock Way",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
    };
    const sharedExternalAddress = {
      addressLine1: "482 Oak Creek Vista Drive",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
    };

    const merged = mergeAndDedupeListings([
      makeListing({ id: "abnb-dup-vmp", source: "AIRBNB", address: sameAddress }),
      makeListing({ id: "abnb-dup-vrbo", source: "AIRBNB", address: sharedExternalAddress }),
      makeListing({
        id: "abnb-unique",
        source: "AIRBNB",
        address: {
          addressLine1: "999 Unique Trail",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336",
        },
      }),
      makeListing({
        id: "vrbo-dup-vmp",
        source: "VRBO",
        address: {
          addressLine1: "101 Demo Red Rock Wy.",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336-1234",
        },
      }),
      makeListing({
        id: "vrbo-wins-over-abnb",
        source: "VRBO",
        address: {
          addressLine1: "482 Oak Creek Vista Dr",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336",
        },
      }),
      makeListing({ id: "vmp-primary", source: "VMP", address: sameAddress }),
    ]);

    assert.deepEqual(
      merged.results.map((r) => `${r.source}:${r.id}`),
      ["VMP:vmp-primary", "VRBO:vrbo-wins-over-abnb", "AIRBNB:abnb-unique"]
    );
    assert.equal(merged.deduplicatedCount, 3);
    assert.deepEqual(merged.sources, { VMP: 1, VRBO: 1, AIRBNB: 1 });

    // Ensure private street addresses are stripped from public payloads
    for (const item of merged.results) {
      assert.equal("address" in item, false);
    }
  });
});

describe("Vrbo provider (Expedia Rapid & mock mode)", () => {
  it("builds valid Expedia Rapid EAN SHA-512 Authorization header", () => {
    const header = buildExpediaRapidAuthHeader("my-key", "my-secret", 1700000000);
    const expectedSig = createHash("sha512")
      .update("my-keymy-secret1700000000")
      .digest("hex");
    assert.equal(
      header,
      `EAN APIKey=my-key,Signature=${expectedSig},timestamp=1700000000`
    );
  });

  it("maps Expedia Rapid supply_source=vrbo properties and appends search params", () => {
    const mapped = mapRapidPropertyToListing(
      {
        property_id: "987654",
        name: "Red Rock View Casita",
        address: {
          line_1: "250 Canyon Blvd",
          city: "Sedona",
          state_province_code: "AZ",
          postal_code: "86336",
          country_code: "US",
        },
        category: { name: "Vacation Home" },
        descriptions: { headline: "Stunning canyon views." },
        amenities: {
          "1": { name: "Free WiFi" },
          "2": { name: "Outdoor Pool" },
        },
        images: [
          { hero_image: false, links: { "1000px": { href: "https://img.test/2.jpg" } } },
          { hero_image: true, links: { "1000px": { href: "https://img.test/1.jpg" } } },
        ],
        rooms: {
          r1: {
            occupancy: { max_allowed: { total: 6 } },
            bed_groups: { b1: { configuration: [{ quantity: 3 }] } },
          },
        },
      },
      {
        radiusMiles: 25,
        city: "Sedona",
        checkIn: "2027-08-01",
        checkOut: "2027-08-05",
        guests: 4,
        amenities: [],
        limit: 20,
        offset: 0,
      },
      "https://www.vrbo.com",
      32_000
    );

    assert.equal(mapped.source, "VRBO");
    assert.equal(mapped.coverPhotoUrl, "https://img.test/1.jpg");
    assert.deepEqual(mapped.photos, ["https://img.test/1.jpg", "https://img.test/2.jpg"]);
    assert.deepEqual(mapped.amenities, ["wifi", "pool"]);
    assert.equal(mapped.maxGuests, 6);
    assert.equal(mapped.beds, 3);
    assert.equal(mapped.baseNightlyRateCents, 32_000);
    assert.equal(
      mapped.externalUrl,
      "https://www.vrbo.com/987654?chkin=2027-08-01&chkout=2027-08-05&adults=4"
    );
    assert.equal(mapped.address?.addressLine1, "250 Canyon Blvd");
  });

  it("VrboMockProvider filters by city and deduplicates Sedona duplicate against VMP", async () => {
    const provider = new VrboMockProvider();
    const vrboResults = await provider.search({
      radiusMiles: 25,
      city: "Sedona",
      amenities: [],
      limit: 20,
      offset: 0,
    });
    assert.equal(vrboResults.length, 2);

    const vmpSedona = makeListing({
      id: "vmp-sedona-demo",
      source: "VMP",
      title: "[Demo] Red Rock Desert Retreat",
      address: {
        addressLine1: "101 Demo Red Rock Way",
        city: "Sedona",
        stateProvince: "AZ",
        postalCode: "86336",
      },
    });

    const merged = mergeAndDedupeListings([vmpSedona, ...vrboResults]);
    assert.equal(merged.results.length, 2);
    assert.equal(merged.results[0]?.source, "VMP");
    assert.equal(merged.results[1]?.source, "VRBO");
    assert.equal(merged.results[1]?.id, "vrbo-sedona-canyon-view");
    assert.equal(merged.deduplicatedCount, 1);
  });

  it("parseDestinationInput handles exact addresses, City/State, full state names, and state-only queries", () => {
    assert.deepEqual(parseDestinationInput("Sedona"), {
      kind: "city",
      rawQuery: "Sedona",
      city: "Sedona",
    });
    assert.deepEqual(parseDestinationInput("Sedona, AZ"), {
      kind: "city_state",
      rawQuery: "Sedona, AZ",
      city: "Sedona",
      stateProvince: "AZ",
      stateVariants: ["az", "arizona"],
    });
    assert.deepEqual(parseDestinationInput("Sedona, Arizona"), {
      kind: "city_state",
      rawQuery: "Sedona, Arizona",
      city: "Sedona",
      stateProvince: "AZ",
      stateVariants: ["az", "arizona"],
    });
    assert.deepEqual(parseDestinationInput("Sedona, AZ, US"), {
      kind: "city_state",
      rawQuery: "Sedona, AZ, US",
      city: "Sedona",
      stateProvince: "AZ",
      stateVariants: ["az", "arizona"],
    });
    assert.deepEqual(parseDestinationInput("Arizona"), {
      kind: "state",
      rawQuery: "Arizona",
      stateProvince: "AZ",
      stateVariants: ["az", "arizona"],
    });
    assert.deepEqual(parseDestinationInput("Sedona", "AZ"), {
      kind: "city_state",
      rawQuery: "Sedona",
      city: "Sedona",
      stateProvince: "AZ",
      stateVariants: ["az", "arizona"],
    });
    assert.deepEqual(
      parseDestinationInput("7014 E Camelback Rd, Scottsdale, AZ 85251"),
      {
        kind: "address",
        rawQuery: "7014 E Camelback Rd, Scottsdale, AZ 85251",
        streetAddress: "7014 E Camelback Rd",
        city: "Scottsdale",
        stateProvince: "AZ",
        stateVariants: ["az", "arizona"],
        postalCode: "85251",
      }
    );
    assert.deepEqual(parseDestinationInput("86336"), {
      kind: "address",
      rawQuery: "86336",
      postalCode: "86336",
    });
  });

  it("keeps VMP first and sorts Vrbo & Airbnb together by the chosen sort order", () => {
    const listings: FederatedSearchListing[] = [
      makeListing({ id: "vmp-far", source: "VMP", distanceMiles: 12.5, baseNightlyRateCents: 40_000, maxGuests: 4, bedrooms: 2 }),
      makeListing({ id: "vmp-near", source: "VMP", distanceMiles: 2.1, baseNightlyRateCents: 20_000, maxGuests: 8, bedrooms: 4 }),
      makeListing({ id: "vrbo-far", source: "VRBO", distanceMiles: 8.0, baseNightlyRateCents: 35_000, maxGuests: 6, bedrooms: 3 }),
      makeListing({ id: "vrbo-near", source: "VRBO", distanceMiles: 0.4, baseNightlyRateCents: 50_000, maxGuests: 2, bedrooms: 1 }),
      makeListing({ id: "abnb-far", source: "AIRBNB", distanceMiles: 6.2, baseNightlyRateCents: 18_000, maxGuests: 5, bedrooms: 2 }),
      makeListing({ id: "abnb-near", source: "AIRBNB", distanceMiles: 0.2, baseNightlyRateCents: 29_000, maxGuests: 10, bedrooms: 5 }),
    ];

    const byRecommended = mergeAndDedupeListings(listings, "recommended");
    assert.deepEqual(
      byRecommended.results.map((r) => r.id),
      ["vmp-far", "vmp-near", "vrbo-far", "vrbo-near", "abnb-far", "abnb-near"]
    );

    const byDistance = mergeAndDedupeListings(listings, "distance");
    assert.deepEqual(
      byDistance.results.map((r) => r.id),
      ["vmp-near", "vmp-far", "abnb-near", "vrbo-near", "abnb-far", "vrbo-far"]
    );

    const byPriceAsc = mergeAndDedupeListings(listings, "price_asc");
    assert.deepEqual(
      byPriceAsc.results.map((r) => r.id),
      ["vmp-near", "vmp-far", "abnb-far", "abnb-near", "vrbo-far", "vrbo-near"]
    );

    const byPriceDesc = mergeAndDedupeListings(listings, "price_desc");
    assert.deepEqual(
      byPriceDesc.results.map((r) => r.id),
      ["vmp-far", "vmp-near", "vrbo-near", "vrbo-far", "abnb-near", "abnb-far"]
    );

    const byGuests = mergeAndDedupeListings(listings, "guests_desc");
    assert.deepEqual(
      byGuests.results.map((r) => r.id),
      ["vmp-near", "vmp-far", "abnb-near", "vrbo-far", "abnb-far", "vrbo-near"]
    );

    const byBedrooms = mergeAndDedupeListings(listings, "bedrooms_desc");
    assert.deepEqual(
      byBedrooms.results.map((r) => r.id),
      ["vmp-near", "vmp-far", "abnb-near", "vrbo-far", "abnb-far", "vrbo-near"]
    );
  });

  it("geocodeLocation falls back to city/state when exact street misses and caches results", async () => {
    clearGeocodeCache();
    let callCount = 0;
    const fetchMock = mock.method(globalThis, "fetch", async (input: any) => {
      callCount += 1;
      const url = String(input);
      if (url.includes("Demo+Red+Rock")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify([
          { lat: "34.8697", lon: "-111.7610", display_name: "Sedona, AZ, USA" },
        ]),
        { status: 200 }
      );
    });

    try {
      const first = await geocodeLocation(
        "101 Demo Red Rock Way, Sedona, AZ 86336",
        "Sedona, AZ, 86336"
      );
      assert.deepEqual(first, {
        lat: 34.8697,
        lng: -111.761,
        formattedAddress: "Sedona, AZ, USA",
        precision: "fallback",
      });
      assert.equal(callCount, 2);

      // Second identical call should hit cache without calling fetch again
      const second = await geocodeLocation(
        "101 Demo Red Rock Way, Sedona, AZ 86336",
        "Sedona, AZ, 86336"
      );
      assert.deepEqual(second, first);
      assert.equal(callCount, 2);
    } finally {
      fetchMock.mock.restore();
      clearGeocodeCache();
    }
  });

  it("VrboMockProvider filters by City, State and rejects non-matching state", async () => {
    const provider = new VrboMockProvider();
    const azParsed = parseDestinationInput("Sedona, Arizona");
    const azMatches = await provider.search({
      radiusMiles: 25,
      ...azParsed,
      amenities: [],
      limit: 20,
      offset: 0,
    });
    assert.equal(azMatches.length, 2);

    const coParsed = parseDestinationInput("Sedona, CO");
    const coMatches = await provider.search({
      radiusMiles: 25,
      ...coParsed,
      amenities: [],
      limit: 20,
      offset: 0,
    });
    assert.equal(coMatches.length, 0);
  });

  it("maps Airbnb partner listings and enforces 3-way VMP -> VRBO -> AIRBNB deduplication", async () => {
    const mapped = mapAirbnbPartnerListing(
      {
        id: "554433",
        name: "Desert View Casita",
        address: { street: "700 Sunset Way", city: "Sedona", state: "AZ", postalCode: "86336" },
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: "2.0",
        nightlyRateCents: 24_000,
        cleaningFeeCents: 7_500,
        amenities: ["High-speed WiFi", "Private Pool"],
        photos: ["https://img.test/abnb-1.jpg"],
      },
      {
        radiusMiles: 25,
        city: "Sedona",
        stateProvince: "AZ",
        checkIn: "2027-09-10",
        checkOut: "2027-09-14",
        guests: 2,
        amenities: [],
        limit: 20,
        offset: 0,
      }
    );

    assert.equal(mapped.source, "AIRBNB");
    assert.equal(mapped.coverPhotoUrl, "https://img.test/abnb-1.jpg");
    assert.deepEqual(mapped.amenities, ["wifi", "pool"]);
    assert.equal(
      mapped.externalUrl,
      "https://www.airbnb.com/rooms/554433?check_in=2027-09-10&check_out=2027-09-14&adults=2"
    );

    const parsed = parseDestinationInput("Sedona, AZ");
    const filters = {
      radiusMiles: 25,
      ...parsed,
      amenities: [],
      limit: 20,
      offset: 0,
    };

    const vrboResults = await new VrboMockProvider().search(filters);
    const airbnbResults = await new AirbnbMockProvider().search(filters);
    const vmpSedona = makeListing({
      id: "vmp-sedona-demo",
      source: "VMP",
      title: "[Demo] Red Rock Desert Retreat",
      address: {
        addressLine1: "101 Demo Red Rock Way",
        city: "Sedona",
        stateProvince: "AZ",
        postalCode: "86336",
      },
    });

    // Sedona mock set has:
    // - 101 Demo Red Rock Way on VMP, VRBO, and AIRBNB -> VMP wins
    // - 482 Oak Creek Vista Dr on VRBO and AIRBNB -> VRBO wins
    // - 615 Bell Rock Mesa Ct on AIRBNB only -> AIRBNB stays third
    const merged = mergeAndDedupeListings([
      ...airbnbResults,
      ...vrboResults,
      vmpSedona,
    ]);

    assert.deepEqual(
      merged.results.map((r) => `${r.source}:${r.id}`),
      [
        "VMP:vmp-sedona-demo",
        "VRBO:vrbo-sedona-canyon-view",
        "AIRBNB:airbnb-sedona-adobe-casita",
      ]
    );
    assert.deepEqual(merged.sources, { VMP: 1, VRBO: 1, AIRBNB: 1 });
    assert.equal(merged.deduplicatedCount, 3);
  });

  it("prioritizes featured VMP listings above regular VMP and external listings across sorts", () => {
    const listings: FederatedSearchListing[] = [
      makeListing({
        id: "vmp-regular-cheap",
        source: "VMP",
        isFeatured: false,
        baseNightlyRateCents: 15_000,
        distanceMiles: 0.5,
      }),
      makeListing({
        id: "vmp-featured-expensive",
        source: "VMP",
        isFeatured: true,
        featuredUntil: "2027-01-01T00:00:00.000Z",
        baseNightlyRateCents: 45_000,
        distanceMiles: 5.0,
      }),
      makeListing({
        id: "vmp-featured-mid",
        source: "VMP",
        isFeatured: true,
        featuredUntil: "2027-01-01T00:00:00.000Z",
        baseNightlyRateCents: 25_000,
        distanceMiles: 2.0,
      }),
      makeListing({
        id: "vrbo-cheap",
        source: "VRBO",
        baseNightlyRateCents: 12_000,
        distanceMiles: 0.2,
      }),
      makeListing({
        id: "airbnb-cheap",
        source: "AIRBNB",
        baseNightlyRateCents: 11_000,
        distanceMiles: 0.1,
      }),
    ];

    const byRecommended = mergeAndDedupeListings(listings, "recommended");
    assert.deepEqual(
      byRecommended.results.map((r) => r.id),
      [
        "vmp-featured-expensive",
        "vmp-featured-mid",
        "vmp-regular-cheap",
        "vrbo-cheap",
        "airbnb-cheap",
      ]
    );

    const byPriceAsc = mergeAndDedupeListings(listings, "price_asc");
    assert.deepEqual(
      byPriceAsc.results.map((r) => r.id),
      [
        "vmp-featured-mid",
        "vmp-featured-expensive",
        "vmp-regular-cheap",
        "airbnb-cheap",
        "vrbo-cheap",
      ]
    );

    const byDistance = mergeAndDedupeListings(listings, "distance");
    assert.deepEqual(
      byDistance.results.map((r) => r.id),
      [
        "vmp-featured-mid",
        "vmp-featured-expensive",
        "vmp-regular-cheap",
        "airbnb-cheap",
        "vrbo-cheap",
      ]
    );
  });

  it("resolveMockProviderDelayMs applies delay only in local/test and never in production", () => {
    assert.equal(resolveMockProviderDelayMs(650, "production", "production"), 0);
    assert.equal(resolveMockProviderDelayMs(1300, "staging", "production"), 0);
    assert.equal(resolveMockProviderDelayMs(650, "local", "test"), 0);
    assert.equal(resolveMockProviderDelayMs(650, "test", "test"), 0);
    assert.equal(resolveMockProviderDelayMs(650, "local", "development"), 650);
    assert.equal(resolveMockProviderDelayMs(1300, "test", "production"), 1300);
  });

  it("suppresses external Vrbo/Airbnb duplicates of VMP properties already booked for the timeframe", () => {
    const bookedAddress = {
      addressLine1: "101 Demo Red Rock Way",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
    };
    const unavailableKey = normalizeAddressKey(bookedAddress)!;
    const merged = mergeAndDedupeListings(
      [
        makeListing({
          id: "vrbo-dup-booked",
          source: "VRBO",
          address: {
            addressLine1: "101 Demo Red Rock Wy.",
            city: "Sedona",
            stateProvince: "AZ",
            postalCode: "86336-0001",
          },
        }),
        makeListing({
          id: "airbnb-dup-booked",
          source: "AIRBNB",
          address: bookedAddress,
        }),
        makeListing({
          id: "vrbo-available",
          source: "VRBO",
          address: {
            addressLine1: "482 Oak Creek Vista Dr",
            city: "Sedona",
            stateProvince: "AZ",
            postalCode: "86336",
          },
        }),
      ],
      "recommended",
      new Set([unavailableKey])
    );

    assert.deepEqual(
      merged.results.map((r) => r.id),
      ["vrbo-available"]
    );
    assert.equal(merged.deduplicatedCount, 2);
  });

  it("filters out mock Vrbo and Airbnb fixtures whose mock booked dates overlap checkIn/checkOut", async () => {
    const isoOffset = (days: number) => {
      const d = new Date();
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };

    // vrbo-sedona-canyon-view has a mock booking at +15..+18 days
    const vrboConflict = await new VrboMockProvider().search({
      radiusMiles: 25,
      city: "Sedona",
      checkIn: isoOffset(16),
      checkOut: isoOffset(19),
      amenities: [],
      limit: 20,
      offset: 0,
    });
    assert.equal(
      vrboConflict.some((r) => r.id === "vrbo-sedona-canyon-view"),
      false
    );

    // airbnb-sedona-adobe-casita has a mock booking at +25..+28 days
    const airbnbConflict = await new AirbnbMockProvider().search({
      radiusMiles: 25,
      city: "Sedona",
      checkIn: isoOffset(26),
      checkOut: isoOffset(29),
      amenities: [],
      limit: 20,
      offset: 0,
    });
    assert.equal(
      airbnbConflict.some((r) => r.id === "airbnb-sedona-adobe-casita"),
      false
    );
  });
});
