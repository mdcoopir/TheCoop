import { env } from "../../config/env.js";
import type {
  ExternalListingProvider,
  FederatedSearchListing,
  SearchQueryFilters,
} from "../search-federation.js";

export interface AirbnbPartnerListingRaw {
  id: string;
  name?: string;
  description?: string;
  propertyType?: string;
  url?: string;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    countryCode?: string;
  };
  lat?: number;
  lng?: number;
  maxGuests?: number;
  bedrooms?: number;
  beds?: number;
  bathrooms?: string | number;
  nightlyRateCents?: number;
  cleaningFeeCents?: number;
  amenities?: string[];
  photos?: string[];
}

interface MockAirbnbFixture extends FederatedSearchListing {
  lat: number;
  lng: number;
  mockBookedOffsetDays?: Array<{ startOffset: number; nights: number }>;
}

function isoOffsetFromTodayUtc(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const AMENITY_KEYWORD_MAP: Array<{ pattern: RegExp; id: string }> = [
  { pattern: /wi-?fi|internet/i, id: "wifi" },
  { pattern: /\bpool\b/i, id: "pool" },
  { pattern: /ev\s*charg|electric\s*vehicle/i, id: "ev_charger" },
  { pattern: /kitchen/i, id: "kitchen" },
  { pattern: /free\s*parking|parking/i, id: "free_parking" },
  { pattern: /pet/i, id: "pet_friendly" },
  { pattern: /hot\s*tub|spa\s*tub|jacuzzi/i, id: "hot_tub" },
  { pattern: /air\s*condition|\ba\/c\b/i, id: "ac" },
  { pattern: /washer|dryer|laundry/i, id: "washer_dryer" },
  { pattern: /workspace|desk/i, id: "workspace" },
];

const MOCK_AIRBNB_FIXTURES: MockAirbnbFixture[] = [
  {
    // Intentional duplicate matching VMP's "[Demo] Red Rock Desert Retreat"
    // ("101 Demo Red Rock Way, Sedona, AZ 86336") -> VMP must win.
    id: "airbnb-dup-vmp-sedona",
    source: "AIRBNB",
    externalUrl: "https://www.airbnb.com/s/Sedona--AZ/homes?listing=airbnb-dup-vmp-sedona",
    title: "Red Rock Desert Retreat (Airbnb Mirror)",
    description:
      "Modern desert retreat beneath Sedona's red rocks with pool and patio (listed on Airbnb).",
    propertyType: "entire_home",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.5",
    baseNightlyRateCents: 30500,
    cleaningFeeCents: 11500,
    amenities: ["wifi", "pool", "kitchen", "free_parking", "workspace"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "101 Demo Red Rock Way",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
      countryCode: "US",
    },
    lat: 34.8697,
    lng: -111.761,
  },
  {
    // Intentional duplicate matching Vrbo's "Oak Creek Canyon Panoramic Villa"
    // ("482 Oak Creek Vista Dr, Sedona, AZ 86336") -> VRBO must win over AIRBNB.
    id: "airbnb-dup-vrbo-sedona",
    source: "AIRBNB",
    externalUrl: "https://www.airbnb.com/s/Sedona--AZ/homes?listing=airbnb-dup-vrbo-sedona",
    title: "Oak Creek Canyon Panoramic Villa (Airbnb Mirror)",
    description:
      "Sedona villa above Oak Creek with stargazing deck and hot tub (listed on Airbnb).",
    propertyType: "villa",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: "3.0",
    baseNightlyRateCents: 37500,
    cleaningFeeCents: 13000,
    amenities: ["wifi", "hot_tub", "kitchen", "free_parking", "ac"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "482 Oak Creek Vista Drive",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
      countryCode: "US",
    },
    lat: 34.8781,
    lng: -111.7519,
  },
  {
    id: "airbnb-sedona-adobe-casita",
    source: "AIRBNB",
    externalUrl: "https://www.airbnb.com/s/Sedona--AZ/homes?listing=airbnb-sedona-adobe-casita",
    title: "Bell Rock Stargazer Adobe Casita",
    mockBookedOffsetDays: [{ startOffset: 25, nights: 3 }],
    description:
      "Artisan Southwest adobe casita steps from Bell Rock trailheads with private courtyard fire pit, telescope deck, and fast fiber Wi-Fi.",
    propertyType: "entire_home",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: "2.0",
    baseNightlyRateCents: 25500,
    cleaningFeeCents: 8000,
    amenities: ["wifi", "kitchen", "free_parking", "ac", "workspace"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "615 Bell Rock Mesa Ct",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86351",
      countryCode: "US",
    },
    lat: 34.8018,
    lng: -111.7634,
  },
  {
    id: "airbnb-flagstaff-aspen-loft",
    source: "AIRBNB",
    externalUrl: "https://www.airbnb.com/s/Flagstaff--AZ/homes?listing=airbnb-flagstaff-aspen-loft",
    title: "Aspen Grove Nordic Loft Cabin",
    description:
      "Minimalist timber loft tucked in Flagstaff's aspen forest with wood stove, cedar sauna, and gear storage for skiing and biking.",
    propertyType: "cabin",
    city: "Flagstaff",
    stateProvince: "AZ",
    maxGuests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: "1.5",
    baseNightlyRateCents: 21500,
    cleaningFeeCents: 7000,
    amenities: ["wifi", "kitchen", "free_parking", "pet_friendly", "workspace"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "1204 Aspen Shadow Trl",
      city: "Flagstaff",
      stateProvince: "AZ",
      postalCode: "86001",
      countryCode: "US",
    },
    lat: 35.221,
    lng: -111.662,
  },
  {
    id: "airbnb-phoenix-midcentury",
    source: "AIRBNB",
    externalUrl: "https://www.airbnb.com/s/Phoenix--AZ/homes?listing=airbnb-phoenix-midcentury",
    title: "Arcadia Mid-Century Pool Bungalow",
    description:
      "Restored mid-century bungalow in Phoenix's Arcadia neighborhood with citrus trees, heated plunge pool, and mountain views.",
    propertyType: "entire_home",
    city: "Phoenix",
    stateProvince: "AZ",
    maxGuests: 5,
    bedrooms: 2,
    beds: 3,
    bathrooms: "2.0",
    baseNightlyRateCents: 22900,
    cleaningFeeCents: 8500,
    amenities: ["wifi", "pool", "kitchen", "free_parking", "ac"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1600047509807-ba8f99d2cdde?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1600047509807-ba8f99d2cdde?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "4120 E Citrus Grove Ave",
      city: "Phoenix",
      stateProvince: "AZ",
      postalCode: "85018",
      countryCode: "US",
    },
    lat: 33.495,
    lng: -111.992,
  },
];

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusMiles = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return earthRadiusMiles * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function appendAirbnbSearchParams(
  baseUrl: string,
  filters: SearchQueryFilters
): string {
  try {
    const url = new URL(baseUrl);
    if (filters.checkIn) url.searchParams.set("check_in", filters.checkIn);
    if (filters.checkOut) url.searchParams.set("check_out", filters.checkOut);
    if (filters.guests) url.searchParams.set("adults", String(filters.guests));
    return url.toString();
  } catch {
    return baseUrl;
  }
}

function normalizeAmenities(rawAmenities?: string[]): string[] {
  if (!rawAmenities || rawAmenities.length === 0) return [];
  const matched = new Set<string>();
  for (const name of rawAmenities) {
    for (const mapping of AMENITY_KEYWORD_MAP) {
      if (mapping.pattern.test(name)) {
        matched.add(mapping.id);
      }
    }
  }
  return Array.from(matched);
}

export function mapAirbnbPartnerListing(
  raw: AirbnbPartnerListingRaw,
  filters: SearchQueryFilters,
  affiliateBaseUrl = env.AIRBNB_AFFILIATE_BASE_URL
): FederatedSearchListing {
  const photos = (raw.photos ?? []).filter(Boolean);
  const distanceMiles =
    filters.lat !== undefined &&
    filters.lng !== undefined &&
    raw.lat !== undefined &&
    raw.lng !== undefined
      ? Math.round(haversineMiles(filters.lat, filters.lng, raw.lat, raw.lng) * 10) / 10
      : null;

  const baseExternalUrl =
    raw.url ??
    `${affiliateBaseUrl.replace(/\/+$/, "")}/rooms/${encodeURIComponent(raw.id)}`;

  return {
    id: `airbnb-${raw.id}`,
    source: "AIRBNB",
    externalUrl: appendAirbnbSearchParams(baseExternalUrl, filters),
    title: raw.name ?? "Airbnb Stay",
    description: raw.description ?? null,
    propertyType: (raw.propertyType ?? "entire_home")
      .toLowerCase()
      .replace(/\s+/g, "_"),
    city: raw.address?.city ?? filters.city ?? "",
    stateProvince: raw.address?.state ?? filters.stateProvince ?? "",
    maxGuests: raw.maxGuests && raw.maxGuests > 0 ? raw.maxGuests : Math.max(filters.guests ?? 2, 2),
    bedrooms: raw.bedrooms && raw.bedrooms > 0 ? raw.bedrooms : 1,
    beds: raw.beds && raw.beds > 0 ? raw.beds : 1,
    bathrooms: raw.bathrooms ?? "1.0",
    baseNightlyRateCents: raw.nightlyRateCents ?? 0,
    cleaningFeeCents: raw.cleaningFeeCents ?? 0,
    amenities: normalizeAmenities(raw.amenities),
    distanceMiles,
    coverPhotoUrl: photos[0] ?? null,
    photos,
    address: {
      addressLine1: raw.address?.street ?? null,
      city: raw.address?.city ?? null,
      stateProvince: raw.address?.state ?? null,
      postalCode: raw.address?.postalCode ?? null,
      countryCode: raw.address?.countryCode ?? null,
    },
  };
}

export class AirbnbMockProvider implements ExternalListingProvider {
  readonly source = "AIRBNB" as const;

  constructor(private readonly delayMs = 0) {}

  async search(filters: SearchQueryFilters): Promise<FederatedSearchListing[]> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    const hasCoords = filters.lat !== undefined && filters.lng !== undefined;

    return MOCK_AIRBNB_FIXTURES.map((fixture) => {
      const distanceMiles = hasCoords
        ? Math.round(haversineMiles(filters.lat!, filters.lng!, fixture.lat, fixture.lng) * 10) /
          10
        : null;
      return { fixture, distanceMiles };
    })
      .filter(({ fixture, distanceMiles }) => {
        if (hasCoords && distanceMiles !== null && distanceMiles > filters.radiusMiles) {
          return false;
        }
        if (
          !hasCoords &&
          filters.city &&
          fixture.city.toLowerCase() !== filters.city.toLowerCase()
        ) {
          return false;
        }
        if (
          !hasCoords &&
          filters.stateVariants &&
          filters.stateVariants.length > 0 &&
          !filters.stateVariants.includes(fixture.stateProvince.toLowerCase())
        ) {
          return false;
        }
        if (filters.guests !== undefined && fixture.maxGuests < filters.guests) {
          return false;
        }
        if (
          filters.maxNightlyRateCents !== undefined &&
          fixture.baseNightlyRateCents > filters.maxNightlyRateCents
        ) {
          return false;
        }
        if (
          filters.amenities.length > 0 &&
          !filters.amenities.every((reqAmenity) => fixture.amenities.includes(reqAmenity))
        ) {
          return false;
        }
        if (filters.checkIn && filters.checkOut && fixture.mockBookedOffsetDays) {
          const overlaps = fixture.mockBookedOffsetDays.some(({ startOffset, nights }) => {
            const bookedStart = isoOffsetFromTodayUtc(startOffset);
            const bookedEnd = isoOffsetFromTodayUtc(startOffset + nights);
            return filters.checkIn! < bookedEnd && filters.checkOut! > bookedStart;
          });
          if (overlaps) return false;
        }
        return true;
      })
      .map(({ fixture, distanceMiles }) => {
        const {
          lat: _lat,
          lng: _lng,
          mockBookedOffsetDays: _booked,
          ...listing
        } = fixture;
        return {
          ...listing,
          distanceMiles,
          externalUrl: listing.externalUrl
            ? appendAirbnbSearchParams(listing.externalUrl, filters)
            : null,
        };
      });
  }
}

export class AirbnbPartnerProvider implements ExternalListingProvider {
  readonly source = "AIRBNB" as const;

  constructor(
    private readonly config: {
      baseUrl: string;
      apiKey: string;
      affiliateBaseUrl: string;
    }
  ) {}

  async search(filters: SearchQueryFilters): Promise<FederatedSearchListing[]> {
    try {
      const url = new URL(`${this.config.baseUrl.replace(/\/+$/, "")}/listings/search`);
      if (filters.city) url.searchParams.set("city", filters.city);
      if (filters.stateProvince) url.searchParams.set("state", filters.stateProvince);
      if (filters.checkIn) url.searchParams.set("check_in", filters.checkIn);
      if (filters.checkOut) url.searchParams.set("check_out", filters.checkOut);
      if (filters.guests) url.searchParams.set("adults", String(filters.guests));
      if (filters.maxNightlyRateCents) {
        url.searchParams.set(
          "max_price_cents",
          String(filters.maxNightlyRateCents)
        );
      }
      url.searchParams.set("limit", String(Math.min(filters.limit, 25)));

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        signal: AbortSignal.timeout(4000),
      });

      if (!res.ok) {
        console.warn(`Airbnb partner search failed with status ${res.status}`);
        return [];
      }

      const payload = (await res.json()) as { results?: AirbnbPartnerListingRaw[] };
      const rawItems = payload.results ?? [];

      return rawItems
        .map((raw) =>
          mapAirbnbPartnerListing(raw, filters, this.config.affiliateBaseUrl)
        )
        .filter((item) => {
          if (filters.guests !== undefined && item.maxGuests < filters.guests) {
            return false;
          }
          if (
            filters.maxNightlyRateCents !== undefined &&
            item.baseNightlyRateCents > 0 &&
            item.baseNightlyRateCents > filters.maxNightlyRateCents
          ) {
            return false;
          }
          if (
            filters.amenities.length > 0 &&
            !filters.amenities.every((a) => item.amenities.includes(a))
          ) {
            return false;
          }
          return true;
        });
    } catch (err) {
      console.warn("Airbnb partner provider request failed (failing open):", err);
      return [];
    }
  }
}
