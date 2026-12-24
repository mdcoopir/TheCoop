export type ListingSource = "VMP" | "VRBO" | "AIRBNB";

export type SearchSortOrder =
  | "recommended"
  | "distance"
  | "price_asc"
  | "price_desc"
  | "guests_desc"
  | "bedrooms_desc";

export const SOURCE_PRIORITY: Record<ListingSource, number> = {
  VMP: 1,
  VRBO: 2,
  AIRBNB: 3,
};

export interface ListingAddress {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  stateProvince?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
}

export interface SearchQueryFilters {
  lat?: number;
  lng?: number;
  radiusMiles: number;
  city?: string;
  stateProvince?: string;
  stateVariants?: string[];
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  maxNightlyRateCents?: number;
  amenities: string[];
  limit: number;
  offset: number;
}

const US_STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

const US_STATE_CODE_TO_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_NAME_TO_CODE).map(([name, code]) => [code.toLowerCase(), name])
);

export interface ParsedDestination {
  kind: "empty" | "address" | "city_state" | "city" | "state";
  rawQuery?: string;
  streetAddress?: string;
  city?: string;
  stateProvince?: string;
  stateVariants?: string[];
  postalCode?: string;
}

const COUNTRY_SUFFIX_PATTERN = /^(us|usa|united states|united states of america)$/i;

function resolveState(raw: string): { canonical: string; variants: string[] } {
  const cleaned = raw.replace(/\./g, "").replace(/\s+/g, " ").trim();
  const lower = cleaned.toLowerCase();

  const codeFromName = US_STATE_NAME_TO_CODE[lower];
  if (codeFromName) {
    return { canonical: codeFromName, variants: [codeFromName.toLowerCase(), lower] };
  }

  const nameFromCode = US_STATE_CODE_TO_NAME[lower];
  if (nameFromCode) {
    return { canonical: cleaned.toUpperCase(), variants: [lower, nameFromCode] };
  }

  return { canonical: cleaned, variants: [lower] };
}

function splitStateAndPostal(segment: string): { state?: string; postalCode?: string } {
  const trimmed = segment.trim();
  const match = /^(.*?)\s+(\d{5}(?:-\d{4})?)$/.exec(trimmed);
  if (match) {
    const state = match[1]?.trim();
    const postalCode = match[2]?.trim();
    return {
      ...(state ? { state } : {}),
      ...(postalCode ? { postalCode } : {}),
    };
  }
  if (/^\d{5}(?:-\d{4})?$/.test(trimmed)) {
    return { postalCode: trimmed };
  }
  return trimmed ? { state: trimmed } : {};
}

/**
 * Parses destination inputs such as:
 * - "Sedona" -> kind: "city"
 * - "Sedona, AZ" / "Sedona, Arizona" / "Sedona, AZ, US" -> kind: "city_state"
 * - "AZ" / "Arizona" -> kind: "state"
 * - "7014 E Camelback Rd, Scottsdale, AZ 85251" -> kind: "address"
 * - "101 Demo Red Rock Way, Sedona, AZ" -> kind: "address"
 */
export function parseDestinationInput(
  rawCity?: string,
  rawState?: string
): ParsedDestination {
  const trimmedInput = rawCity?.trim();
  const trimmedState = rawState?.trim();

  if (!trimmedInput && !trimmedState) {
    return { kind: "empty" };
  }

  const rawSegments = trimmedInput
    ? trimmedInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  // Strip trailing country token like ", US" or ", USA"
  const segments =
    rawSegments.length >= 2 &&
    COUNTRY_SUFFIX_PATTERN.test(rawSegments[rawSegments.length - 1]!)
      ? rawSegments.slice(0, -1)
      : rawSegments;

  const startsWithStreetNumber = Boolean(
    trimmedInput && /^\d+[a-zA-Z]?\s+\S/.test(trimmedInput)
  );
  const isAddressBySegments = segments.length >= 3 || startsWithStreetNumber;

  if (isAddressBySegments && trimmedInput) {
    const result: ParsedDestination = {
      kind: "address",
      rawQuery: trimmedInput,
    };

    if (segments.length >= 3) {
      result.streetAddress = segments[0]!;
      result.city = segments[1]!;
      const { state, postalCode } = splitStateAndPostal(segments[2]!);
      const effectiveState = trimmedState || state;
      if (effectiveState) {
        const resolved = resolveState(effectiveState);
        result.stateProvince = resolved.canonical;
        result.stateVariants = resolved.variants;
      }
      if (postalCode) result.postalCode = postalCode;
      if (!result.postalCode && segments[3] && /^\d{5}(?:-\d{4})?$/.test(segments[3])) {
        result.postalCode = segments[3];
      }
    } else if (segments.length === 2) {
      result.streetAddress = segments[0]!;
      const { state, postalCode } = splitStateAndPostal(segments[1]!);
      if (postalCode) result.postalCode = postalCode;
      // Second segment may be "Sedona" or "AZ"
      if (state) {
        const lower = state.replace(/\./g, "").toLowerCase();
        if (US_STATE_NAME_TO_CODE[lower] || US_STATE_CODE_TO_NAME[lower]) {
          const resolved = resolveState(state);
          result.stateProvince = resolved.canonical;
          result.stateVariants = resolved.variants;
        } else {
          result.city = state;
        }
      }
      if (trimmedState && !result.stateProvince) {
        const resolved = resolveState(trimmedState);
        result.stateProvince = resolved.canonical;
        result.stateVariants = resolved.variants;
      }
    } else {
      result.streetAddress = trimmedInput;
      if (trimmedState) {
        const resolved = resolveState(trimmedState);
        result.stateProvince = resolved.canonical;
        result.stateVariants = resolved.variants;
      }
    }

    return result;
  }

  let cityPart: string | undefined;
  let statePart: string | undefined = trimmedState || undefined;
  let postalCode: string | undefined;

  if (segments.length === 2) {
    cityPart = segments[0];
    const parsedSecond = splitStateAndPostal(segments[1]!);
    if (!statePart && parsedSecond.state) {
      statePart = parsedSecond.state;
    }
    if (parsedSecond.postalCode) {
      postalCode = parsedSecond.postalCode;
    }
  } else if (segments.length === 1) {
    const single = segments[0]!;
    if (/^\d{5}(?:-\d{4})?$/.test(single)) {
      return {
        kind: "address",
        rawQuery: trimmedInput!,
        postalCode: single,
      };
    }
    const lower = single.replace(/\./g, "").toLowerCase();
    if (!statePart && (US_STATE_NAME_TO_CODE[lower] || US_STATE_CODE_TO_NAME[lower])) {
      statePart = single;
    } else {
      cityPart = single;
    }
  }

  const kind: ParsedDestination["kind"] =
    cityPart && statePart
      ? "city_state"
      : cityPart
        ? "city"
        : statePart
          ? "state"
          : "empty";

  const result: ParsedDestination = { kind };
  if (trimmedInput) result.rawQuery = trimmedInput;
  if (cityPart) result.city = cityPart;
  if (postalCode) result.postalCode = postalCode;
  if (statePart) {
    const resolved = resolveState(statePart);
    result.stateProvince = resolved.canonical;
    result.stateVariants = resolved.variants;
  }

  return result;
}

export interface PublicFederatedListing {
  id: string;
  source: ListingSource;
  externalUrl: string | null;
  isFeatured?: boolean;
  featuredUntil?: string | null;
  title: string;
  description?: string | null;
  propertyType: string;
  city: string;
  stateProvince: string;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: string | number;
  baseNightlyRateCents: number;
  cleaningFeeCents: number;
  amenities: string[];
  vacationExperiences?: string[];
  distanceMiles: number | null;
  coverPhotoUrl: string | null;
  photos?: string[];
}

export interface FederatedSearchListing extends PublicFederatedListing {
  address?: ListingAddress | null;
}

export interface ExternalListingProvider {
  readonly source: Exclude<ListingSource, "VMP">;
  search(filters: SearchQueryFilters): Promise<FederatedSearchListing[]>;
}

const STREET_TOKEN_MAP: Record<string, string> = {
  avenue: "ave",
  ave: "ave",
  boulevard: "blvd",
  blvd: "blvd",
  circle: "cir",
  cir: "cir",
  court: "ct",
  ct: "ct",
  drive: "dr",
  dr: "dr",
  highway: "hwy",
  hwy: "hwy",
  lane: "ln",
  ln: "ln",
  parkway: "pkwy",
  pkwy: "pkwy",
  place: "pl",
  pl: "pl",
  road: "rd",
  rd: "rd",
  street: "st",
  st: "st",
  terrace: "ter",
  ter: "ter",
  trail: "trl",
  trl: "trl",
  way: "wy",
  wy: "wy",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
  northeast: "ne",
  northwest: "nw",
  southeast: "se",
  southwest: "sw",
  apartment: "apt",
  suite: "ste",
};

function normalizeTokenizedText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((token) => STREET_TOKEN_MAP[token] ?? token)
    .join(" ");
}

function normalizePostalCode(postalCode?: string | null): string {
  if (!postalCode) return "";
  const trimmed = postalCode.trim().toLowerCase();
  // Normalize US ZIP+4 (e.g. 86336-1234 -> 86336)
  const usZipMatch = /^(\d{5})(?:-\d{4})?$/.exec(trimmed);
  return usZipMatch?.[1] ?? trimmed.replace(/\s+/g, "");
}

/**
 * Produces a canonical address key for cross-provider deduplication.
 * Returns null if street address is absent (so listings without street
 * addresses are never falsely merged by city alone).
 */
export function normalizeAddressKey(address?: ListingAddress | null): string | null {
  const street1 = address?.addressLine1?.trim();
  if (!street1) return null;

  const combinedStreet = [street1, address?.addressLine2?.trim()].filter(Boolean).join(" ");
  const normStreet = normalizeTokenizedText(combinedStreet);
  if (!normStreet) return null;

  const normCity = (address?.city ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const normState = (address?.stateProvince ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const normPostal = normalizePostalCode(address?.postalCode);

  return [normStreet, normCity, normState, normPostal].join("|");
}

export interface MergeDedupeResult {
  results: PublicFederatedListing[];
  deduplicatedCount: number;
  sources: Record<ListingSource, number>;
}

function compareWithinSource(
  a: PublicFederatedListing,
  b: PublicFederatedListing,
  sortOrder: SearchSortOrder
): number {
  switch (sortOrder) {
    case "distance": {
      const da = a.distanceMiles ?? Number.POSITIVE_INFINITY;
      const db = b.distanceMiles ?? Number.POSITIVE_INFINITY;
      return da - db;
    }
    case "price_asc": {
      const pa =
        a.baseNightlyRateCents > 0 ? a.baseNightlyRateCents : Number.POSITIVE_INFINITY;
      const pb =
        b.baseNightlyRateCents > 0 ? b.baseNightlyRateCents : Number.POSITIVE_INFINITY;
      return pa - pb;
    }
    case "price_desc": {
      return b.baseNightlyRateCents - a.baseNightlyRateCents;
    }
    case "guests_desc": {
      if (b.maxGuests !== a.maxGuests) return b.maxGuests - a.maxGuests;
      return b.bedrooms - a.bedrooms;
    }
    case "bedrooms_desc": {
      if (b.bedrooms !== a.bedrooms) return b.bedrooms - a.bedrooms;
      return b.beds - a.beds;
    }
    case "recommended":
    default:
      return 0;
  }
}

/**
 * Orders listings by source priority (VMP -> VRBO -> AIRBNB), deduplicates
 * matching addresses keeping the highest-priority source, sorts within each
 * source according to sortOrder, and strips internal street-address fields
 * before returning public payloads.
 */
export function mergeAndDedupeListings(
  listings: FederatedSearchListing[],
  sortOrder: SearchSortOrder = "recommended",
  unavailableAddressKeys?: ReadonlySet<string>
): MergeDedupeResult {
  const ordered = [...listings].sort(
    (a, b) => SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source]
  );

  const seenAddresses = new Set<string>();
  const seenKeys = new Set<string>();
  const deduped: PublicFederatedListing[] = [];
  const sources: Record<ListingSource, number> = { VMP: 0, VRBO: 0, AIRBNB: 0 };
  let deduplicatedCount = 0;

  for (const item of ordered) {
    const itemKey = `${item.source}:${item.id}`;
    if (seenKeys.has(itemKey)) {
      deduplicatedCount += 1;
      continue;
    }

    const addressKey = normalizeAddressKey(item.address);
    if (
      addressKey &&
      item.source !== "VMP" &&
      unavailableAddressKeys?.has(addressKey)
    ) {
      deduplicatedCount += 1;
      continue;
    }
    if (addressKey && seenAddresses.has(addressKey)) {
      deduplicatedCount += 1;
      continue;
    }

    seenKeys.add(itemKey);
    if (addressKey) {
      seenAddresses.add(addressKey);
    }

    const { address: _strippedAddress, ...publicListing } = item;
    deduped.push(publicListing);
    sources[item.source] += 1;
  }

  // Featured VMP properties always appear at the very top of the list.
  // Recommended keeps Featured VMP -> Regular VMP -> VRBO -> AIRBNB;
  // explicit sorts keep Featured VMP -> Regular VMP -> Vrbo & Airbnb sorted together.
  const getListingTier = (item: PublicFederatedListing): number => {
    if (item.source === "VMP" && item.isFeatured) return 0;
    if (item.source === "VMP") return 1;
    return 2;
  };

  const results = [...deduped].sort((a, b) => {
    const tierDiff = getListingTier(a) - getListingTier(b);
    if (tierDiff !== 0) return tierDiff;

    if (sortOrder === "recommended") {
      return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
    }

    const sortDiff = compareWithinSource(a, b, sortOrder);
    if (sortDiff !== 0) return sortDiff;

    return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
  });

  return { results, deduplicatedCount, sources };
}
