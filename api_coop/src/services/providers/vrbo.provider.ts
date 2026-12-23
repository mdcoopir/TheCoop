import { createHash } from "node:crypto";
import { env } from "../../config/env.js";
import type {
  ExternalListingProvider,
  FederatedSearchListing,
  SearchQueryFilters,
} from "../search-federation.js";

export interface RapidPropertyRaw {
  property_id: string;
  name?: string;
  address?: {
    line_1?: string;
    city?: string;
    state_province_code?: string;
    postal_code?: string;
    country_code?: string;
  };
  location?: {
    coordinates?: {
      latitude?: number;
      longitude?: number;
    };
  };
  category?: {
    name?: string;
  };
  descriptions?: {
    headline?: string;
    location?: string;
    amenities?: string;
  };
  amenities?: Record<string, { name?: string }>;
  images?: Array<{
    hero_image?: boolean;
    links?: {
      "1000px"?: { href?: string };
      "350px"?: { href?: string };
    };
  }>;
  rooms?: Record<
    string,
    {
      occupancy?: { max_allowed?: { total?: number } };
      bed_groups?: Record<string, { configuration?: Array<{ quantity?: number }> }>;
    }
  >;
  attributes?: {
    general?: Record<string, { name?: string }>;
  };
}

interface MockVrboFixture extends FederatedSearchListing {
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

const MOCK_VRBO_FIXTURES: MockVrboFixture[] = [
  {
    // Intentional duplicate address matching VMP's "[Demo] Red Rock Desert Retreat"
    // ("101 Demo Red Rock Way, Sedona, AZ 86336") to exercise VMP > VRBO deduplication.
    id: "vrbo-dup-sedona-101",
    source: "VRBO",
    externalUrl: "https://www.vrbo.com/search?destination=Sedona%2C+AZ&listing=vrbo-dup-sedona-101",
    title: "Red Rock Desert Retreat (Vrbo Mirror)",
    description:
      "Bright Sedona vacation home with heated pool and red rock canyon views (listed on Vrbo).",
    propertyType: "entire_home",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.5",
    baseNightlyRateCents: 29900,
    cleaningFeeCents: 11000,
    amenities: ["wifi", "pool", "kitchen", "free_parking", "workspace"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "101 Demo Red Rock Wy.",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336-0001",
      countryCode: "US",
    },
    lat: 34.8697,
    lng: -111.761,
  },
  {
    id: "vrbo-sedona-canyon-view",
    source: "VRBO",
    externalUrl: "https://www.vrbo.com/search?destination=Sedona%2C+AZ&listing=vrbo-sedona-canyon-view",
    title: "Oak Creek Canyon Panoramic Villa",
    mockBookedOffsetDays: [{ startOffset: 15, nights: 3 }],
    description:
      "Spacious Sedona villa perched above Oak Creek with wrap-around stargazing deck, hot tub, chef's kitchen, and direct access to red rock trails.",
    propertyType: "villa",
    city: "Sedona",
    stateProvince: "AZ",
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: "3.0",
    baseNightlyRateCents: 36500,
    cleaningFeeCents: 12500,
    amenities: ["wifi", "hot_tub", "kitchen", "free_parking", "ac"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "482 Oak Creek Vista Dr",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
      countryCode: "US",
    },
    lat: 34.8781,
    lng: -111.7519,
  },
  {
    id: "vrbo-flagstaff-timber-lodge",
    source: "VRBO",
    externalUrl: "https://www.vrbo.com/search?destination=Flagstaff%2C+AZ&listing=vrbo-flagstaff-timber-lodge",
    title: "Ponderosa Timber A-Frame Lodge",
    description:
      "Vaulted cedar A-frame surrounded by tall ponderosa pines with stone fireplace, fenced yard for pets, and quick access to Snowbowl.",
    propertyType: "cabin",
    city: "Flagstaff",
    stateProvince: "AZ",
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.0",
    baseNightlyRateCents: 24500,
    cleaningFeeCents: 8500,
    amenities: ["wifi", "pet_friendly", "kitchen", "free_parking", "hot_tub"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1542718610-a1d656d1884c?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1542718610-a1d656d1884c?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1518780664697-55e3ad937233?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "910 Ponderosa Ridge Rd",
      city: "Flagstaff",
      stateProvince: "AZ",
      postalCode: "86001",
      countryCode: "US",
    },
    lat: 35.214,
    lng: -111.638,
  },
  {
    id: "vrbo-scottsdale-oasis",
    source: "VRBO",
    externalUrl: "https://www.vrbo.com/search?destination=Scottsdale%2C+AZ&listing=vrbo-scottsdale-oasis",
    title: "Old Town Resort Pool Casita",
    description:
      "Sun-drenched desert casita minutes from Old Town Scottsdale dining, featuring a private saltwater pool, outdoor lounge, and EV charger.",
    propertyType: "entire_home",
    city: "Scottsdale",
    stateProvince: "AZ",
    maxGuests: 6,
    bedrooms: 3,
    beds: 3,
    bathrooms: "2.5",
    baseNightlyRateCents: 33000,
    cleaningFeeCents: 10500,
    amenities: ["wifi", "pool", "ev_charger", "kitchen", "free_parking", "ac"],
    distanceMiles: null,
    coverPhotoUrl:
      "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1400&q=85",
    photos: [
      "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1400&q=85",
    ],
    address: {
      addressLine1: "7420 E Camelback Palm Ln",
      city: "Scottsdale",
      stateProvince: "AZ",
      postalCode: "85251",
      countryCode: "US",
    },
    lat: 33.5021,
    lng: -111.921,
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

function appendSearchParamsToExternalUrl(
  baseUrl: string,
  filters: SearchQueryFilters
): string {
  try {
    const url = new URL(baseUrl);
    if (filters.checkIn) url.searchParams.set("chkin", filters.checkIn);
    if (filters.checkOut) url.searchParams.set("chkout", filters.checkOut);
    if (filters.guests) url.searchParams.set("adults", String(filters.guests));
    return url.toString();
  } catch {
    return baseUrl;
  }
}

/**
 * Generates the official Expedia Group Rapid API v3 Authorization header:
 * EAN APIKey=<key>,Signature=<sha512(apiKey + sharedSecret + timestamp)>,timestamp=<unixSeconds>
 */
export function buildExpediaRapidAuthHeader(
  apiKey: string,
  sharedSecret: string,
  timestampSeconds = Math.floor(Date.now() / 1000)
): string {
  const signature = createHash("sha512")
    .update(`${apiKey}${sharedSecret}${timestampSeconds}`)
    .digest("hex");
  return `EAN APIKey=${apiKey},Signature=${signature},timestamp=${timestampSeconds}`;
}

function normalizeRapidAmenities(raw: RapidPropertyRaw): string[] {
  const names = Object.values(raw.amenities ?? {})
    .map((item) => item?.name ?? "")
    .filter(Boolean);

  const matched = new Set<string>();
  for (const name of names) {
    for (const mapping of AMENITY_KEYWORD_MAP) {
      if (mapping.pattern.test(name)) {
        matched.add(mapping.id);
      }
    }
  }
  return Array.from(matched);
}

export function mapRapidPropertyToListing(
  raw: RapidPropertyRaw,
  filters: SearchQueryFilters,
  affiliateBaseUrl = env.VRBO_AFFILIATE_BASE_URL,
  nightlyRateCents?: number
): FederatedSearchListing {
  const photos = (raw.images ?? [])
    .slice()
    .sort((a, b) => Number(Boolean(b.hero_image)) - Number(Boolean(a.hero_image)))
    .map((img) => img.links?.["1000px"]?.href ?? img.links?.["350px"]?.href ?? "")
    .filter(Boolean);

  const rooms = Object.values(raw.rooms ?? {});
  const maxGuests = rooms.reduce(
    (max, room) => Math.max(max, room.occupancy?.max_allowed?.total ?? 0),
    0
  );
  const beds = rooms.reduce((sum, room) => {
    const groupBeds = Object.values(room.bed_groups ?? {}).reduce(
      (gSum, group) =>
        gSum +
        (group.configuration ?? []).reduce((cSum, cfg) => cSum + (cfg.quantity ?? 0), 0),
      0
    );
    return sum + groupBeds;
  }, 0);

  const lat = raw.location?.coordinates?.latitude;
  const lng = raw.location?.coordinates?.longitude;
  const distanceMiles =
    filters.lat !== undefined &&
    filters.lng !== undefined &&
    lat !== undefined &&
    lng !== undefined
      ? Math.round(haversineMiles(filters.lat, filters.lng, lat, lng) * 10) / 10
      : null;

  const baseExternalUrl = `${affiliateBaseUrl.replace(/\/+$/, "")}/${encodeURIComponent(
    raw.property_id
  )}`;

  const descriptionParts = [
    raw.descriptions?.headline,
    raw.descriptions?.location,
    raw.descriptions?.amenities,
  ].filter(Boolean);

  return {
    id: `vrbo-${raw.property_id}`,
    source: "VRBO",
    externalUrl: appendSearchParamsToExternalUrl(baseExternalUrl, filters),
    title: raw.name ?? "Vrbo Vacation Rental",
    description: descriptionParts.join("\n\n") || null,
    propertyType: (raw.category?.name ?? "vacation_rental")
      .toLowerCase()
      .replace(/\s+/g, "_"),
    city: raw.address?.city ?? filters.city ?? "",
    stateProvince: raw.address?.state_province_code ?? "",
    maxGuests: maxGuests > 0 ? maxGuests : Math.max(filters.guests ?? 2, 2),
    bedrooms: Math.max(rooms.length, 1),
    beds: Math.max(beds, 1),
    bathrooms: "1.0",
    baseNightlyRateCents: nightlyRateCents ?? 0,
    cleaningFeeCents: 0,
    amenities: normalizeRapidAmenities(raw),
    distanceMiles,
    coverPhotoUrl: photos[0] ?? null,
    photos,
    address: {
      addressLine1: raw.address?.line_1 ?? null,
      city: raw.address?.city ?? null,
      stateProvince: raw.address?.state_province_code ?? null,
      postalCode: raw.address?.postal_code ?? null,
      countryCode: raw.address?.country_code ?? null,
    },
  };
}

export class VrboMockProvider implements ExternalListingProvider {
  readonly source = "VRBO" as const;

  constructor(private readonly delayMs = 0) {}

  async search(filters: SearchQueryFilters): Promise<FederatedSearchListing[]> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    const hasCoords = filters.lat !== undefined && filters.lng !== undefined;

    return MOCK_VRBO_FIXTURES.map((fixture) => {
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
            ? appendSearchParamsToExternalUrl(listing.externalUrl, filters)
            : null,
        };
      });
  }
}

export class ExpediaRapidVrboProvider implements ExternalListingProvider {
  readonly source = "VRBO" as const;

  constructor(
    private readonly config: {
      baseUrl: string;
      apiKey: string;
      sharedSecret: string;
      affiliateBaseUrl: string;
    }
  ) {}

  private headers(): Record<string, string> {
    return {
      Accept: "application/json",
      "Accept-Encoding": "gzip",
      Authorization: buildExpediaRapidAuthHeader(
        this.config.apiKey,
        this.config.sharedSecret
      ),
      "Customer-Ip": "127.0.0.1",
    };
  }

  async search(filters: SearchQueryFilters): Promise<FederatedSearchListing[]> {
    try {
      const base = this.config.baseUrl.replace(/\/+$/, "");
      const contentParams = new URLSearchParams({
        language: "en-US",
        supply_source: "vrbo",
      });

      if (filters.city) {
        contentParams.set("city", filters.city);
      }
      if (filters.stateProvince) {
        contentParams.set("state_province_code", filters.stateProvince);
      }

      const contentRes = await fetch(
        `${base}/properties/content?${contentParams.toString()}`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(4000),
        }
      );

      if (!contentRes.ok) {
        console.warn(
          `Expedia Rapid Vrbo content query failed with status ${contentRes.status}`
        );
        return [];
      }

      const rawMap = (await contentRes.json()) as Record<string, RapidPropertyRaw>;
      const entries = Object.values(rawMap).slice(0, Math.min(filters.limit, 25));

      const listings = entries.map((raw) =>
        mapRapidPropertyToListing(raw, filters, this.config.affiliateBaseUrl)
      );

      return listings.filter((item) => {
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
      console.warn("Expedia Rapid Vrbo provider request failed (failing open):", err);
      return [];
    }
  }
}

export function getConfiguredExternalProviders(): ExternalListingProvider[] {
  const providers: ExternalListingProvider[] = [];

  if (env.VRBO_PROVIDER_MODE === "mock") {
    providers.push(new VrboMockProvider());
  } else if (env.VRBO_PROVIDER_MODE === "rapid") {
    if (env.EXPEDIA_RAPID_API_KEY && env.EXPEDIA_RAPID_SHARED_SECRET) {
      providers.push(
        new ExpediaRapidVrboProvider({
          baseUrl: env.EXPEDIA_RAPID_BASE_URL,
          apiKey: env.EXPEDIA_RAPID_API_KEY,
          sharedSecret: env.EXPEDIA_RAPID_SHARED_SECRET,
          affiliateBaseUrl: env.VRBO_AFFILIATE_BASE_URL,
        })
      );
    } else {
      console.warn(
        "VRBO_PROVIDER_MODE=rapid is set, but EXPEDIA_RAPID_API_KEY / EXPEDIA_RAPID_SHARED_SECRET are missing."
      );
    }
  }

  // Future: register Airbnb provider here (priority 3)
  return providers;
}
