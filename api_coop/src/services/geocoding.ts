import { env } from "../config/env.js";

export interface GeocodedLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  precision: "exact" | "fallback";
}

export interface ResolvedAddressDetails {
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
  lat: number;
  lng: number;
  formattedAddress: string;
  precision: "exact" | "postal_code";
}

export interface AddressSuggestion {
  addressLine1: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
  lat: number;
  lng: number;
  formattedAddress: string;
  magicKey?: string | undefined;
}

interface CacheEntry<T = GeocodedLocation> {
  value: T | null;
  expiresAt: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const geocodeCache = new Map<string, CacheEntry<GeocodedLocation>>();
const addressLookupCache = new Map<string, CacheEntry<ResolvedAddressDetails>>();
const addressSuggestionCache = new Map<string, CacheEntry<AddressSuggestion[]>>();

const US_STATE_ABBREV: Record<string, string> = {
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

function normalizeStateCode(raw: string | undefined, isoSubdivision?: string): string {
  if (isoSubdivision) {
    const parts = isoSubdivision.split("-");
    const suffix = parts[1]?.trim().toUpperCase();
    if (suffix && suffix.length >= 2 && suffix.length <= 3) {
      return suffix;
    }
  }
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase();
  return US_STATE_ABBREV[trimmed.toLowerCase()] ?? trimmed;
}

function getCachedFrom<T>(
  map: Map<string, CacheEntry<T>>,
  key: string
): T | null | undefined {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCachedIn<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  value: T | null
) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function getCached(key: string): GeocodedLocation | null | undefined {
  return getCachedFrom(geocodeCache, key);
}

function setCached(key: string, value: GeocodedLocation | null) {
  setCachedIn(geocodeCache, key, value);
}

export function clearGeocodeCache() {
  geocodeCache.clear();
  addressLookupCache.clear();
  addressSuggestionCache.clear();
}

async function geocodeViaGoogleMaps(
  query: string,
  apiKey: string
): Promise<Omit<GeocodedLocation, "precision"> | null> {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", query);
  url.searchParams.set("key", apiKey);

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    status?: string;
    results?: Array<{
      formatted_address?: string;
      geometry?: { location?: { lat?: number; lng?: number } };
    }>;
  };

  const first = data.results?.[0];
  const lat = first?.geometry?.location?.lat;
  const lng = first?.geometry?.location?.lng;
  if (typeof lat !== "number" || typeof lng !== "number") return null;

  return {
    lat,
    lng,
    formattedAddress: first?.formatted_address ?? query,
  };
}

async function geocodeViaNominatim(
  query: string
): Promise<Omit<GeocodedLocation, "precision"> | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");

  const res = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": "TheCoop-VMP/1.0 (vacation-marketplace-search)",
    },
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return null;

  const results = (await res.json()) as Array<{
    lat?: string;
    lon?: string;
    display_name?: string;
  }>;

  const first = results[0];
  if (!first?.lat || !first?.lon) return null;

  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    lat,
    lng,
    formattedAddress: first.display_name ?? query,
  };
}

async function lookupSingleQuery(
  query: string
): Promise<Omit<GeocodedLocation, "precision"> | null> {
  try {
    if (env.GOOGLE_MAPS_API_KEY) {
      return await geocodeViaGoogleMaps(query, env.GOOGLE_MAPS_API_KEY);
    }
    return await geocodeViaNominatim(query);
  } catch (err) {
    console.warn(`Geocoding lookup failed for "${query}" (failing open):`, err);
    return null;
  }
}

/**
 * Geocodes a street address or destination query to lat/lng coordinates.
 * Uses Google Maps Geocoding API when GOOGLE_MAPS_API_KEY is configured,
 * otherwise falls back to OpenStreetMap Nominatim.
 * If an exact street address does not resolve (e.g., demo/new street), falls
 * back to `fallbackQuery` (such as "Sedona, AZ 86336") when provided.
 */
export async function geocodeLocation(
  query: string,
  fallbackQuery?: string
): Promise<GeocodedLocation | null> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return null;

  const cacheKey = `${normalizedQuery.toLowerCase()}|${(fallbackQuery ?? "").trim().toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached !== undefined) return cached;

  const exactMatch = await lookupSingleQuery(normalizedQuery);
  if (exactMatch) {
    const value: GeocodedLocation = { ...exactMatch, precision: "exact" };
    setCached(cacheKey, value);
    return value;
  }

  const normalizedFallback = fallbackQuery?.trim();
  if (
    normalizedFallback &&
    normalizedFallback.toLowerCase() !== normalizedQuery.toLowerCase()
  ) {
    const fallbackMatch = await lookupSingleQuery(normalizedFallback);
    if (fallbackMatch) {
      const value: GeocodedLocation = { ...fallbackMatch, precision: "fallback" };
      setCached(cacheKey, value);
      return value;
    }
  }

  setCached(cacheKey, null);
  return null;
}

async function lookupDetailsViaGoogleMaps(
  query: string,
  apiKey: string,
  precision: "exact" | "postal_code",
  fallbackPostalCode: string,
  fallbackCountryCode: string
): Promise<ResolvedAddressDetails | null> {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", query);
  url.searchParams.set("key", apiKey);

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    results?: Array<{
      formatted_address?: string;
      geometry?: { location?: { lat?: number; lng?: number } };
      address_components?: Array<{
        long_name?: string;
        short_name?: string;
        types?: string[];
      }>;
    }>;
  };

  const first = data.results?.[0];
  const lat = first?.geometry?.location?.lat;
  const lng = first?.geometry?.location?.lng;
  const components = first?.address_components ?? [];
  if (typeof lat !== "number" || typeof lng !== "number") return null;

  const findComponent = (...types: string[]) =>
    components.find((c) => types.some((t) => c.types?.includes(t)));

  const cityComp = findComponent(
    "locality",
    "postal_town",
    "sublocality_level_1",
    "administrative_area_level_3"
  );
  const stateComp = findComponent("administrative_area_level_1");
  const postalComp = findComponent("postal_code");
  const countryComp = findComponent("country");

  const city = (cityComp?.long_name ?? "").trim();
  const stateProvince = normalizeStateCode(stateComp?.short_name || stateComp?.long_name);
  if (!city || !stateProvince) return null;

  return {
    city,
    stateProvince,
    postalCode: (postalComp?.short_name ?? fallbackPostalCode).trim(),
    countryCode: (countryComp?.short_name ?? fallbackCountryCode).trim().toUpperCase(),
    lat,
    lng,
    formattedAddress: first?.formatted_address ?? query,
    precision,
  };
}

async function lookupDetailsViaNominatim(params: {
  addressLine1?: string | undefined;
  postalCode: string;
  countryCode: string;
  precision: "exact" | "postal_code";
}): Promise<ResolvedAddressDetails | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  if (params.addressLine1) {
    url.searchParams.set("street", params.addressLine1);
  }
  url.searchParams.set("postalcode", params.postalCode);
  url.searchParams.set("countrycodes", params.countryCode.toLowerCase());
  url.searchParams.set("format", "json");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "1");

  const res = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": "TheCoop-VMP/1.0 (vacation-marketplace-address-lookup)",
    },
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return null;

  const results = (await res.json()) as Array<{
    lat?: string;
    lon?: string;
    display_name?: string;
    address?: {
      city?: string;
      town?: string;
      village?: string;
      hamlet?: string;
      municipality?: string;
      suburb?: string;
      state?: string;
      postcode?: string;
      country_code?: string;
      "ISO3166-2-lvl4"?: string;
    };
  }>;

  const first = results[0];
  if (!first?.lat || !first?.lon || !first.address) return null;

  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const addr = first.address;
  const city = (
    addr.city ??
    addr.town ??
    addr.village ??
    addr.hamlet ??
    addr.municipality ??
    addr.suburb ??
    ""
  ).trim();
  const stateProvince = normalizeStateCode(addr.state, addr["ISO3166-2-lvl4"]);
  if (!city || !stateProvince) return null;

  return {
    city,
    stateProvince,
    postalCode: (addr.postcode ?? params.postalCode).trim(),
    countryCode: (addr.country_code ?? params.countryCode).trim().toUpperCase(),
    lat,
    lng,
    formattedAddress: first.display_name ?? `${city}, ${stateProvince} ${params.postalCode}`,
    precision: params.precision,
  };
}

async function lookupDetailsViaZippopotam(
  postalCode: string,
  countryCode: string
): Promise<ResolvedAddressDetails | null> {
  const cc = countryCode.trim().toLowerCase() || "us";
  const normalizedZip =
    cc === "us" ? postalCode.trim().replace(/^(\d{5})(?:-\d{4})?$/, "$1") : postalCode.trim();
  if (!normalizedZip) return null;

  const res = await fetch(
    `https://api.zippopotam.us/${encodeURIComponent(cc)}/${encodeURIComponent(normalizedZip)}`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    }
  );
  if (!res.ok) return null;

  const data = (await res.json()) as {
    "post code"?: string;
    "country abbreviation"?: string;
    places?: Array<{
      "place name"?: string;
      "state abbreviation"?: string;
      state?: string;
      latitude?: string;
      longitude?: string;
    }>;
  };

  const first = data.places?.[0];
  if (!first?.["place name"]) return null;

  const city = first["place name"].trim();
  const stateProvince = normalizeStateCode(first["state abbreviation"] || first.state);
  const lat = Number(first.latitude);
  const lng = Number(first.longitude);
  if (!city || !stateProvince || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    city,
    stateProvince,
    postalCode: (data["post code"] ?? normalizedZip).trim(),
    countryCode: (data["country abbreviation"] ?? countryCode).trim().toUpperCase(),
    lat,
    lng,
    formattedAddress: `${city}, ${stateProvince} ${normalizedZip}`,
    precision: "postal_code",
  };
}

const ISO2_TO_ISO3: Record<string, string> = {
  US: "USA",
  CA: "CAN",
  MX: "MEX",
  GB: "GBR",
  AU: "AUS",
};

function parseArcGisSuggestionText(
  text: string,
  fallbackCity: string,
  fallbackState: string,
  fallbackPostalCode: string,
  fallbackCountryCode: string
): {
  addressLine1: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
} | null {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;

  const addressLine1 = parts[0] ?? "";
  if (!addressLine1) return null;

  // Typical US ArcGIS format: "735 Jordan Rd, Sedona, AZ, 86336, USA"
  // Sometimes: "735 Jordan Rd, Sedona, AZ, USA" (no ZIP)
  const lastUpper = (parts[parts.length - 1] ?? "").toUpperCase();
  const hasCountry = lastUpper === "USA" || lastUpper === "US" || lastUpper === "CANADA" || lastUpper === "CAN";
  const countryCode =
    lastUpper === "USA" || lastUpper === "US"
      ? "US"
      : lastUpper === "CANADA" || lastUpper === "CAN"
        ? "CA"
        : fallbackCountryCode;

  const core = hasCountry ? parts.slice(0, -1) : parts;
  let postalCode = fallbackPostalCode;
  let stateProvince = fallbackState;
  let city = fallbackCity;

  if (core.length >= 4 && /^\d{5}(?:-\d{4})?$|^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i.test(core[core.length - 1]!)) {
    postalCode = core[core.length - 1]!;
    stateProvince = normalizeStateCode(core[core.length - 2]) || fallbackState;
    city = core[core.length - 3] || fallbackCity;
  } else if (core.length >= 3) {
    stateProvince = normalizeStateCode(core[core.length - 1]) || fallbackState;
    city = core[core.length - 2] || fallbackCity;
  }

  if (!city || !stateProvince) return null;
  return {
    addressLine1,
    city,
    stateProvince,
    postalCode,
    countryCode,
  };
}

async function suggestViaArcGis(params: {
  query: string;
  postalCode: string;
  city: string;
  stateProvince: string;
  countryCode: string;
  biasLat?: number | undefined;
  biasLng?: number | undefined;
  limit: number;
}): Promise<AddressSuggestion[]> {
  const iso3 = ISO2_TO_ISO3[params.countryCode] ?? params.countryCode;

  const fetchBatch = async (bounded: boolean): Promise<Array<{ text?: string; magicKey?: string }>> => {
    const url = new URL(
      "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/suggest"
    );
    url.searchParams.set("f", "json");
    url.searchParams.set("text", params.query);
    url.searchParams.set("category", "Address");
    url.searchParams.set("countryCode", iso3);
    url.searchParams.set("maxSuggestions", String(Math.max(params.limit, 5)));

    if (typeof params.biasLat === "number" && typeof params.biasLng === "number") {
      url.searchParams.set("location", `${params.biasLng},${params.biasLat}`);
      if (bounded) {
        const delta = 0.25; // ~17-mile radius around the entered ZIP code
        url.searchParams.set(
          "searchExtent",
          `${params.biasLng - delta},${params.biasLat - delta},${params.biasLng + delta},${params.biasLat + delta}`
        );
      }
    }

    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      suggestions?: Array<{ text?: string; magicKey?: string }>;
    };
    return Array.isArray(data.suggestions) ? data.suggestions : [];
  };

  let raw = await fetchBatch(true);
  if (raw.length === 0 && typeof params.biasLat === "number") {
    raw = await fetchBatch(false);
  }

  const out: AddressSuggestion[] = [];
  for (const s of raw) {
    if (!s.text) continue;
    const parsed = parseArcGisSuggestionText(
      s.text,
      params.city,
      params.stateProvince,
      params.postalCode,
      params.countryCode
    );
    if (!parsed) continue;
    out.push({
      ...parsed,
      lat: params.biasLat ?? 0,
      lng: params.biasLng ?? 0,
      formattedAddress: s.text,
      ...(s.magicKey ? { magicKey: s.magicKey } : {}),
    });
  }

  return dedupeSuggestions(out, params.postalCode, params.limit);
}

async function resolveArcGisCandidate(
  singleLine: string,
  magicKey: string | undefined,
  fallbackPostalCode: string,
  fallbackCountryCode: string
): Promise<ResolvedAddressDetails | null> {
  const url = new URL(
    "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates"
  );
  url.searchParams.set("f", "json");
  url.searchParams.set("SingleLine", singleLine);
  if (magicKey) url.searchParams.set("magicKey", magicKey);
  url.searchParams.set("outFields", "StAddr,City,RegionAbbr,Postal,Country");
  url.searchParams.set("maxLocations", "1");

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    candidates?: Array<{
      address?: string;
      location?: { x?: number; y?: number };
      attributes?: {
        StAddr?: string;
        City?: string;
        RegionAbbr?: string;
        Postal?: string;
        Country?: string;
      };
    }>;
  };

  const first = data.candidates?.[0];
  const lat = first?.location?.y;
  const lng = first?.location?.x;
  const attrs = first?.attributes;
  if (typeof lat !== "number" || typeof lng !== "number" || !attrs) return null;

  const city = (attrs.City ?? "").trim();
  const stateProvince = normalizeStateCode(attrs.RegionAbbr);
  if (!city || !stateProvince) return null;

  const rawCountry = (attrs.Country ?? "").trim().toUpperCase();
  const countryCode =
    rawCountry === "USA"
      ? "US"
      : rawCountry === "CAN"
        ? "CA"
        : rawCountry.length === 2
          ? rawCountry
          : fallbackCountryCode;

  return {
    city,
    stateProvince,
    postalCode: (attrs.Postal ?? fallbackPostalCode).trim(),
    countryCode,
    lat,
    lng,
    formattedAddress: first?.address ?? singleLine,
    precision: "exact",
  };
}

/**
 * Derives city, state/province, and lat/lng coordinates from a street address
 * and postal/ZIP code. Tries exact street+ZIP resolution first, then falls
 * back to postal-code resolution so hosts always get fast, reliable city/state
 * auto-fill even for brand-new street addresses.
 */
export async function lookupAddressDetails(input: {
  addressLine1?: string | undefined;
  postalCode: string;
  countryCode?: string | undefined;
  magicKey?: string | undefined;
}): Promise<ResolvedAddressDetails | null> {
  const street = (input.addressLine1 ?? "").trim();
  const postalCode = input.postalCode.trim();
  const countryCode = (input.countryCode ?? "US").trim().toUpperCase() || "US";
  const magicKey = (input.magicKey ?? "").trim() || undefined;
  if (!postalCode && !magicKey) return null;

  const cacheKey = `${street.toLowerCase()}|${postalCode.toLowerCase()}|${countryCode}|${magicKey ?? ""}`;
  const cached = getCachedFrom(addressLookupCache, cacheKey);
  if (cached !== undefined) return cached;

  let resolved: ResolvedAddressDetails | null = null;

  try {
    if (magicKey && street) {
      resolved = await resolveArcGisCandidate(
        `${street}, ${postalCode}`,
        magicKey,
        postalCode,
        countryCode
      ).catch(() => null);
    }

    if (!resolved && env.GOOGLE_MAPS_API_KEY) {
      if (street) {
        resolved = await lookupDetailsViaGoogleMaps(
          `${street}, ${postalCode}, ${countryCode}`,
          env.GOOGLE_MAPS_API_KEY,
          "exact",
          postalCode,
          countryCode
        );
      }
      if (!resolved && postalCode) {
        resolved = await lookupDetailsViaGoogleMaps(
          `${postalCode}, ${countryCode}`,
          env.GOOGLE_MAPS_API_KEY,
          "postal_code",
          postalCode,
          countryCode
        );
      }
    } else if (!resolved) {
      if (street && postalCode) {
        resolved = await resolveArcGisCandidate(
          `${street}, ${postalCode}, ${countryCode}`,
          undefined,
          postalCode,
          countryCode
        ).catch(() => null);
      }
      if (!resolved && street && postalCode) {
        resolved = await lookupDetailsViaNominatim({
          addressLine1: street,
          postalCode,
          countryCode,
          precision: "exact",
        }).catch(() => null);
      }
      if (!resolved && postalCode) {
        resolved = await lookupDetailsViaZippopotam(postalCode, countryCode).catch(() => null);
      }
      if (!resolved && postalCode) {
        resolved = await lookupDetailsViaNominatim({
          postalCode,
          countryCode,
          precision: "postal_code",
        }).catch(() => null);
      }
    }
  } catch (err) {
    console.warn(`Address lookup failed for "${street}" / "${postalCode}":`, err);
    resolved = null;
  }

  setCachedIn(addressLookupCache, cacheKey, resolved);
  return resolved;
}

function dedupeSuggestions(
  items: AddressSuggestion[],
  preferredPostalCode: string,
  limit: number
): AddressSuggestion[] {
  const seen = new Set<string>();
  const normalizedPreferred = preferredPostalCode.trim().slice(0, 5).toLowerCase();

  const unique: AddressSuggestion[] = [];
  for (const item of items) {
    if (!item.addressLine1 || !item.city || !item.stateProvince) continue;
    const key = `${item.addressLine1.toLowerCase()}|${item.city.toLowerCase()}|${item.stateProvince.toLowerCase()}|${item.postalCode.slice(0, 5).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  if (normalizedPreferred) {
    unique.sort((a, b) => {
      const aMatch = a.postalCode.toLowerCase().startsWith(normalizedPreferred) ? 0 : 1;
      const bMatch = b.postalCode.toLowerCase().startsWith(normalizedPreferred) ? 0 : 1;
      return aMatch - bMatch;
    });
  }

  return unique.slice(0, limit);
}

async function suggestViaGoogleMaps(params: {
  query: string;
  postalCode: string;
  city: string;
  stateProvince: string;
  countryCode: string;
  apiKey: string;
  limit: number;
}): Promise<AddressSuggestion[]> {
  const fullQuery = [
    params.query,
    params.city,
    [params.stateProvince, params.postalCode].filter(Boolean).join(" "),
    params.countryCode,
  ]
    .filter(Boolean)
    .join(", ");

  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", fullQuery);
  if (params.postalCode) {
    url.searchParams.set(
      "components",
      `postal_code:${params.postalCode}|country:${params.countryCode}`
    );
  } else {
    url.searchParams.set("components", `country:${params.countryCode}`);
  }
  url.searchParams.set("key", params.apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    results?: Array<{
      formatted_address?: string;
      geometry?: { location?: { lat?: number; lng?: number } };
      address_components?: Array<{
        long_name?: string;
        short_name?: string;
        types?: string[];
      }>;
    }>;
  };

  const out: AddressSuggestion[] = [];
  for (const item of data.results ?? []) {
    const lat = item.geometry?.location?.lat;
    const lng = item.geometry?.location?.lng;
    const comps = item.address_components ?? [];
    if (typeof lat !== "number" || typeof lng !== "number") continue;

    const findComp = (...types: string[]) =>
      comps.find((c) => types.some((t) => c.types?.includes(t)));
    const streetNum = findComp("street_number")?.short_name ?? "";
    const route = findComp("route")?.short_name ?? findComp("route")?.long_name ?? "";
    const addressLine1 = [streetNum, route].filter(Boolean).join(" ").trim();
    if (!addressLine1) continue;

    const city =
      findComp("locality", "postal_town", "sublocality_level_1")?.long_name?.trim() ||
      params.city;
    const stateProvince =
      normalizeStateCode(
        findComp("administrative_area_level_1")?.short_name ||
          findComp("administrative_area_level_1")?.long_name
      ) || params.stateProvince;
    const postalCode = findComp("postal_code")?.short_name?.trim() || params.postalCode;
    const countryCode = (findComp("country")?.short_name ?? params.countryCode)
      .trim()
      .toUpperCase();

    if (!city || !stateProvince) continue;
    out.push({
      addressLine1,
      city,
      stateProvince,
      postalCode,
      countryCode,
      lat,
      lng,
      formattedAddress:
        item.formatted_address ??
        `${addressLine1}, ${city}, ${stateProvince} ${postalCode}`.trim(),
    });
  }

  return dedupeSuggestions(out, params.postalCode, params.limit);
}

async function suggestViaPhoton(params: {
  query: string;
  postalCode: string;
  city: string;
  stateProvince: string;
  countryCode: string;
  limit: number;
}): Promise<AddressSuggestion[]> {
  const searchText = [
    params.query,
    params.city,
    params.stateProvince,
    params.postalCode,
  ]
    .filter(Boolean)
    .join(" ");

  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", searchText);
  url.searchParams.set("limit", String(Math.max(params.limit * 2, 8)));
  url.searchParams.set("lang", "en");

  const res = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": "TheCoop-VMP/1.0 (vacation-marketplace-address-autocomplete)",
    },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        housenumber?: string;
        street?: string;
        name?: string;
        city?: string;
        town?: string;
        village?: string;
        locality?: string;
        state?: string;
        postcode?: string;
        countrycode?: string;
      };
    }>;
  };

  const out: AddressSuggestion[] = [];
  for (const feature of data.features ?? []) {
    const props = feature.properties;
    const coords = feature.geometry?.coordinates;
    if (!props || !coords || coords.length < 2) continue;

    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const itemCountry = (props.countrycode ?? "").trim().toUpperCase();
    if (params.countryCode && itemCountry && itemCountry !== params.countryCode) {
      continue;
    }

    const streetPart = (props.street ?? props.name ?? "").trim();
    const housePart = (props.housenumber ?? "").trim();
    const addressLine1 = [housePart, streetPart].filter(Boolean).join(" ").trim();
    if (!addressLine1) continue;

    const city = (
      props.city ??
      props.town ??
      props.village ??
      props.locality ??
      params.city ??
      ""
    ).trim();
    const stateProvince =
      normalizeStateCode(props.state) || params.stateProvince;
    const postalCode = (props.postcode ?? params.postalCode ?? "").trim();
    const countryCode = itemCountry || params.countryCode;

    if (!city || !stateProvince) continue;
    out.push({
      addressLine1,
      city,
      stateProvince,
      postalCode,
      countryCode,
      lat,
      lng,
      formattedAddress: `${addressLine1}, ${city}, ${stateProvince}${postalCode ? ` ${postalCode}` : ""}`,
    });
  }

  return dedupeSuggestions(out, params.postalCode, params.limit);
}

async function suggestViaNominatim(params: {
  query: string;
  postalCode: string;
  city: string;
  stateProvince: string;
  countryCode: string;
  limit: number;
}): Promise<AddressSuggestion[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("street", params.query);
  if (params.postalCode) url.searchParams.set("postalcode", params.postalCode);
  if (params.city) url.searchParams.set("city", params.city);
  if (params.stateProvince) url.searchParams.set("state", params.stateProvince);
  url.searchParams.set("countrycodes", params.countryCode.toLowerCase());
  url.searchParams.set("format", "json");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", String(params.limit));

  const res = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": "TheCoop-VMP/1.0 (vacation-marketplace-address-autocomplete)",
    },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];

  const results = (await res.json()) as Array<{
    lat?: string;
    lon?: string;
    display_name?: string;
    address?: {
      house_number?: string;
      road?: string;
      pedestrian?: string;
      city?: string;
      town?: string;
      village?: string;
      hamlet?: string;
      municipality?: string;
      state?: string;
      postcode?: string;
      country_code?: string;
      "ISO3166-2-lvl4"?: string;
    };
  }>;

  const out: AddressSuggestion[] = [];
  for (const row of results) {
    if (!row.lat || !row.lon || !row.address) continue;
    const lat = Number(row.lat);
    const lng = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const a = row.address;
    const road = (a.road ?? a.pedestrian ?? "").trim();
    const addressLine1 = [a.house_number?.trim(), road].filter(Boolean).join(" ").trim();
    if (!addressLine1) continue;

    const city = (
      a.city ??
      a.town ??
      a.village ??
      a.hamlet ??
      a.municipality ??
      params.city ??
      ""
    ).trim();
    const stateProvince =
      normalizeStateCode(a.state, a["ISO3166-2-lvl4"]) || params.stateProvince;
    const postalCode = (a.postcode ?? params.postalCode ?? "").trim();
    const countryCode = (a.country_code ?? params.countryCode).trim().toUpperCase();

    if (!city || !stateProvince) continue;
    out.push({
      addressLine1,
      city,
      stateProvince,
      postalCode,
      countryCode,
      lat,
      lng,
      formattedAddress: `${addressLine1}, ${city}, ${stateProvince}${postalCode ? ` ${postalCode}` : ""}`,
    });
  }

  return dedupeSuggestions(out, params.postalCode, params.limit);
}

/**
 * Returns real street-address autocomplete suggestions scoped to the user's
 * ZIP/postal code (and optional city/state) so selecting a match autofills the
 * entire address and coordinates in one click.
 */
export async function suggestStreetAddresses(input: {
  query: string;
  postalCode?: string | undefined;
  city?: string | undefined;
  stateProvince?: string | undefined;
  countryCode?: string | undefined;
  limit?: number | undefined;
}): Promise<AddressSuggestion[]> {
  const query = input.query.trim();
  if (query.length < 2) return [];

  const postalCode = (input.postalCode ?? "").trim();
  const city = (input.city ?? "").trim();
  const stateProvince = (input.stateProvince ?? "").trim();
  const countryCode = (input.countryCode ?? "US").trim().toUpperCase() || "US";
  const limit = Math.max(1, Math.min(8, input.limit ?? 5));

  const cacheKey = `${query.toLowerCase()}|${postalCode.toLowerCase()}|${city.toLowerCase()}|${stateProvince.toLowerCase()}|${countryCode}|${limit}`;
  const cached = getCachedFrom(addressSuggestionCache, cacheKey);
  if (cached !== undefined) return cached ?? [];

  let suggestions: AddressSuggestion[] = [];
  try {
    // Resolve ZIP center coordinates (fast & cached) so street autocomplete
    // stays focused right inside the user's ZIP code.
    let biasLat: number | undefined;
    let biasLng: number | undefined;
    let resolvedCity = city;
    let resolvedState = stateProvince;

    if (postalCode) {
      const zipContext = await lookupAddressDetails({ postalCode, countryCode }).catch(() => null);
      if (zipContext) {
        biasLat = zipContext.lat;
        biasLng = zipContext.lng;
        if (!resolvedCity) resolvedCity = zipContext.city;
        if (!resolvedState) resolvedState = zipContext.stateProvince;
      }
    }

    // Primary: ArcGIS World Geocoder suggest — true prefix autocomplete for partial street addresses
    suggestions = await suggestViaArcGis({
      query,
      postalCode,
      city: resolvedCity,
      stateProvince: resolvedState,
      countryCode,
      biasLat,
      biasLng,
      limit,
    }).catch(() => []);

    // Fallback 1: Google Maps Geocoding when configured
    if (suggestions.length === 0 && env.GOOGLE_MAPS_API_KEY) {
      suggestions = await suggestViaGoogleMaps({
        query,
        postalCode,
        city: resolvedCity,
        stateProvince: resolvedState,
        countryCode,
        apiKey: env.GOOGLE_MAPS_API_KEY,
        limit,
      }).catch(() => []);
    }

    // Fallback 2: Photon / OpenStreetMap
    if (suggestions.length === 0) {
      suggestions = await suggestViaPhoton({
        query,
        postalCode,
        city: resolvedCity,
        stateProvince: resolvedState,
        countryCode,
        limit,
      }).catch(() => []);
    }

    // Fallback 3: Nominatim
    if (suggestions.length === 0) {
      suggestions = await suggestViaNominatim({
        query,
        postalCode,
        city: resolvedCity,
        stateProvince: resolvedState,
        countryCode,
        limit,
      }).catch(() => []);
    }
  } catch (err) {
    console.warn(`Street address autocomplete failed for "${query}":`, err);
    suggestions = [];
  }

  setCachedIn(addressSuggestionCache, cacheKey, suggestions);
  return suggestions;
}
