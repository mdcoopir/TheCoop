import { z } from "zod";
import { env } from "../config/env.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import { geocodeLocation } from "./geocoding.js";
import {
  normalizeAddressKey,
  parseDestinationInput,
  type FederatedSearchListing,
} from "./search-federation.js";
import { getConfiguredExternalProviders } from "./providers/index.js";
import {
  BED_TYPE_CATALOG,
  BED_TYPE_VALUES,
  bedConfigurationItemSchema,
  summarizeBedConfigurations,
  type BedType,
  type PropertyBedConfiguration,
} from "./bed-configurations.service.js";

export type ListingImportSource = "VRBO" | "AIRBNB" | "ZILLOW";

export interface ImportedPropertyDraft {
  source: ListingImportSource;
  sourceUrl: string | null;
  title: string | null;
  descriptionHtml: string | null;
  propertyType: "entire_home" | "cabin" | "condo" | "private_room" | "villa" | null;
  addressLine1: string | null;
  city: string | null;
  stateProvince: string | null;
  postalCode: string | null;
  countryCode: string | null;
  lat: number | null;
  lng: number | null;
  maxGuests: number | null;
  bedrooms: number | null;
  beds: number | null;
  bedConfigurations?: PropertyBedConfiguration[];
  bathrooms: number | null;
  nightlyRateDollars: number | null;
  cleaningFeeDollars: number | null;
  amenities: string[];
  photoUrls: string[];
}

export interface ListingImportResult {
  draft: ImportedPropertyDraft;
  blockedBySite: boolean;
  warnings: string[];
  extractionMode:
    | "MOCK"
    | "HTML_METADATA"
    | "AI_TEXT"
    | "TEXT_FALLBACK"
    | "PROVIDER_ADDRESS"
    | "ADDRESS_MOCK";
}

const VALID_AMENITIES = [
  "wifi",
  "pool",
  "hot_tub",
  "ev_charger",
  "kitchen",
  "free_parking",
  "ac",
  "washer_dryer",
  "pet_friendly",
  "workspace",
] as const;

const AMENITY_PATTERNS: Array<{ id: (typeof VALID_AMENITIES)[number]; pattern: RegExp }> = [
  { id: "wifi", pattern: /\b(wi-?fi|high[- ]speed internet|fiber internet)\b/i },
  { id: "pool", pattern: /\b(swimming pool|heated pool|private pool|poolside|pool)\b/i },
  { id: "hot_tub", pattern: /\b(hot tub|jacuzzi|spa tub)\b/i },
  { id: "ev_charger", pattern: /\b(ev charger|electric vehicle charger|tesla charger)\b/i },
  { id: "kitchen", pattern: /\b(full kitchen|chef'?s kitchen|kitchen|stainless steel appliances)\b/i },
  { id: "free_parking", pattern: /\b(free parking|garage|driveway parking|on-?site parking|carport)\b/i },
  { id: "ac", pattern: /\b(air conditioning|central air|central a\/c|\ba\/c\b|cooling)\b/i },
  { id: "washer_dryer", pattern: /\b(washer|dryer|laundry)\b/i },
  { id: "pet_friendly", pattern: /\b(pet[- ]friendly|pets allowed|dogs allowed|dogs welcome)\b/i },
  { id: "workspace", pattern: /\b(dedicated workspace|home office|work desk|office space)\b/i },
];

const BED_DEFAULT_CAPACITY_MAP = new Map<BedType, number>(
  BED_TYPE_CATALOG.map((item) => [item.type, item.defaultSleepCapacity])
);

const WORD_TO_QTY: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
};

const ROOM_HEADER_LINE_REGEX =
  /^(?:(?:primary|master|main|guest|kids?|children'?s?|bunk|bonus|family|living|common|dining|game|media|sun)\s+)?(?:bedroom|suite|room|space|area|loft|den|studio|alcove)(?:\s*#?\d+)?$/i;

const INLINE_ROOM_PREFIX_REGEX =
  /^((?:(?:primary|master|main|guest|kids?|children'?s?|bunk|bonus|family|living|common|dining|game|media|sun)\s+)?(?:bedroom|suite|room|space|area|loft|den|studio|alcove)(?:\s*#?\d+)?)\s*[:\-–—]\s*(.+)$/i;

const BED_EXTRACTION_PATTERNS: Array<{ bedType: BedType; regex: RegExp }> = [
  {
    bedType: "CALIFORNIA_KING",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+california\s+king(?:\s+size)?(?:\s+beds?)?\b/gi,
  },
  {
    bedType: "BUNK_FULL_OVER_FULL",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+full[- ]over[- ]full\s+bunk(?:\s+beds?)?\b/gi,
  },
  {
    bedType: "BUNK_TWIN_OVER_FULL",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+twin[- ]over[- ]full\s+bunk(?:\s+beds?)?\b/gi,
  },
  {
    bedType: "BUNK_TWIN_OVER_TWIN",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:twin[- ]over[- ]twin\s+)?bunk\s+beds?\b/gi,
  },
  {
    bedType: "SOFA_BED",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:sofa\s+beds?|sleeper\s+sofas?|pull[- ]?out\s+(?:couch(?:es)?|sofas?|beds?))\b/gi,
  },
  {
    bedType: "MURPHY_BED",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+murphy\s+beds?\b/gi,
  },
  {
    bedType: "TRUNDLE",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+trundle(?:\s+beds?)?\b/gi,
  },
  {
    bedType: "FUTON",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+futons?\b/gi,
  },
  {
    bedType: "DAYBED",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+day\s?beds?\b/gi,
  },
  {
    bedType: "AIR_MATTRESS",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:air|floor)\s+mattress(?:es)?\b/gi,
  },
  {
    bedType: "ROLLAWAY_BED",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:rollaway|folding)\s+beds?\b/gi,
  },
  {
    bedType: "CRIB",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:cribs?|pack\s*['’]?n['’]?\s*plays?)\b/gi,
  },
  {
    bedType: "TWIN_XL",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+twin\s+xl(?:\s+beds?)?\b/gi,
  },
  {
    bedType: "KING",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+king(?:\s+size)?\s+beds?\b/gi,
  },
  {
    bedType: "QUEEN",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+queen(?:\s+size)?\s+beds?\b/gi,
  },
  {
    bedType: "FULL_DOUBLE",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:full|double)(?:\s+size)?\s+beds?\b/gi,
  },
  {
    bedType: "TWIN",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:twin|single)\s+beds?\b/gi,
  },
  {
    bedType: "COUCH",
    regex: /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight)\s+(?:couch(?:es)?|sectionals?|sofas?)\b/gi,
  },
];

function parseQtyToken(token: string): number {
  const lower = token.trim().toLowerCase();
  const num = Number(lower);
  if (Number.isInteger(num) && num >= 1 && num <= 20) return num;
  return WORD_TO_QTY[lower] ?? 1;
}

function extractBedsFromSegment(
  segment: string,
  roomLabel: string | null
): PropertyBedConfiguration[] {
  let working = segment;
  const found: PropertyBedConfiguration[] = [];

  for (const { bedType, regex } of BED_EXTRACTION_PATTERNS) {
    regex.lastIndex = 0;
    working = working.replace(regex, (fullMatch, qtyToken: string) => {
      const quantity = parseQtyToken(qtyToken);
      const sleepCapacity = BED_DEFAULT_CAPACITY_MAP.get(bedType) ?? 1;
      found.push({
        bedType,
        quantity,
        sleepCapacity,
        roomLabel: roomLabel ? roomLabel.trim().slice(0, 80) : null,
      });
      // Replace matched phrase with spaces so broader patterns (e.g. "king" or "couch") don't double-match
      return " ".repeat(fullMatch.length);
    });
  }

  return found;
}

/**
 * Extracts individual room-by-room bed configurations from Airbnb/Vrbo/Zillow
 * listing text, multi-line "Where you'll sleep" sections, or inline descriptions.
 */
export function extractBedConfigurationsFromText(text: string): PropertyBedConfiguration[] {
  if (!text || !text.trim()) return [];
  const results: PropertyBedConfiguration[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•*\-–—]\s*/, "").trim())
    .filter(Boolean);

  let currentRoom: string | null = null;
  for (const line of lines) {
    const inlineRoom = INLINE_ROOM_PREFIX_REGEX.exec(line);
    if (inlineRoom?.[1] && inlineRoom[2]) {
      currentRoom = inlineRoom[1].trim();
      const bedsInLine = extractBedsFromSegment(inlineRoom[2], currentRoom);
      results.push(...bedsInLine);
      continue;
    }

    if (ROOM_HEADER_LINE_REGEX.test(line)) {
      currentRoom = line.trim();
      continue;
    }

    const bedsInLine = extractBedsFromSegment(line, currentRoom);
    if (bedsInLine.length > 0) {
      results.push(...bedsInLine);
    } else if (line.length > 60) {
      // Reset room heading context once we move into long prose paragraphs
      currentRoom = null;
    }
  }

  return results.slice(0, 30);
}

/**
 * Extracts Airbnb embedded "Where you'll sleep" JSON arrangementDetails from raw HTML when present.
 */
function extractAirbnbArrangementBedsFromHtml(html: string): PropertyBedConfiguration[] {
  const results: PropertyBedConfiguration[] = [];
  // Matches Airbnb embedded JSON blocks like {"title":"Bedroom 1","subtitle":"1 king bed, 1 crib"}
  const pairRegex =
    /"title"\s*:\s*"((?:(?:Primary|Master|Main|Guest|Kids?|Bunk|Bonus|Living|Common|Family|Dining|Game|Media)\s+)?(?:Bedroom|Suite|Room|Space|Area|Loft|Den|Studio)[^"]{0,40})"\s*,\s*"subtitle"\s*:\s*"([^"]{3,120})"/gi;
  let match: RegExpExecArray | null;
  const seen = new Set<string>();

  while ((match = pairRegex.exec(html)) !== null) {
    const room = match[1]?.trim() ?? null;
    const subtitle = match[2]?.trim() ?? "";
    const key = `${room ?? ""}::${subtitle.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const parsed = extractBedsFromSegment(subtitle, room);
    results.push(...parsed);
  }

  return results.slice(0, 30);
}

export function isMockListingImportEnabled(): boolean {
  return env.APP_ENV === "local" || env.APP_ENV === "test";
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "0.0.0.0" ||
    host === "::1"
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split(".").map(Number);
    const [a = 0, b = 0] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 ULA / link-local
  if (host.includes(":") && /^(fc|fd|fe80)/i.test(host)) {
    return true;
  }

  return false;
}

export function validateImportListingUrl(
  rawUrl: string
):
  | { valid: true; normalized: string; source: ListingImportSource; isMock: boolean }
  | { valid: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter a Vrbo, Airbnb, or Zillow listing URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Please enter a valid URL starting with https://." };
  }

  if (parsed.protocol === "mock:") {
    if (!isMockListingImportEnabled()) {
      return {
        valid: false,
        error: "Mock listing URLs are only available in local and test environments.",
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "vrbo") {
      return { valid: true, normalized: trimmed, source: "VRBO", isMock: true };
    }
    if (host === "airbnb") {
      return { valid: true, normalized: trimmed, source: "AIRBNB", isMock: true };
    }
    if (host === "zillow") {
      return { valid: true, normalized: trimmed, source: "ZILLOW", isMock: true };
    }
    return {
      valid: false,
      error: "Mock URLs must use mock://vrbo/..., mock://airbnb/..., or mock://zillow/...",
    };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Listing URL must use https://." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "Listing URL cannot include embedded credentials." };
  }
  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedHostname(host)) {
    return { valid: false, error: "Private or local network URLs are not allowed." };
  }

  if (host === "vrbo.com" || host.endsWith(".vrbo.com") || host === "homeaway.com" || host.endsWith(".homeaway.com")) {
    return { valid: true, normalized: parsed.toString(), source: "VRBO", isMock: false };
  }
  if (
    host === "airbnb.com" ||
    host.endsWith(".airbnb.com") ||
    host === "abnb.me" ||
    /^airbnb\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) ||
    /\.airbnb\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)
  ) {
    return { valid: true, normalized: parsed.toString(), source: "AIRBNB", isMock: false };
  }
  if (host === "zillow.com" || host.endsWith(".zillow.com")) {
    return { valid: true, normalized: parsed.toString(), source: "ZILLOW", isMock: false };
  }

  return {
    valid: false,
    error: "Supported listing domains are vrbo.com, airbnb.com, and zillow.com.",
  };
}

export function validateSafePhotoImportUrl(
  rawUrl: string
): { valid: true; normalized: string } | { valid: false; error: string } {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Invalid image URL." };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Image URL must use https://." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "Image URL cannot contain credentials." };
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return { valid: false, error: "Private or local network image URLs are not allowed." };
  }
  return { valid: true, normalized: parsed.toString() };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatDescriptionToRichHtml(
  title: string | null,
  plainDescription: string | null,
  amenities: string[] = []
): string | null {
  const cleaned = (plainDescription ?? "").trim();
  if (!cleaned) return null;

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks: string[] = [];
  if (title && title.trim().length >= 5) {
    chunks.push(`<h2>${escapeHtml(title.trim())}</h2>`);
  }
  for (const para of paragraphs.slice(0, 6)) {
    chunks.push(`<p>${escapeHtml(para)}</p>`);
  }
  if (amenities.length > 0) {
    const labels: Record<string, string> = {
      wifi: "Fast Wi-Fi",
      pool: "Pool",
      hot_tub: "Hot Tub",
      ev_charger: "EV Charger",
      kitchen: "Full Kitchen",
      free_parking: "Free Parking",
      ac: "Air Conditioning",
      washer_dryer: "Washer & Dryer",
      pet_friendly: "Pet Friendly",
      workspace: "Dedicated Workspace",
    };
    const items = amenities
      .map((a) => labels[a])
      .filter((v): v is string => Boolean(v));
    if (items.length > 0) {
      chunks.push("<h3>Property Highlights</h3>");
      chunks.push(`<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`);
    }
  }

  return chunks.join("").slice(0, 4800);
}

function inferPropertyType(
  text: string
): ImportedPropertyDraft["propertyType"] {
  if (/\bvilla\b/i.test(text)) return "villa";
  if (/\b(cabin|chalet|lodge|cottage|a-frame)\b/i.test(text)) return "cabin";
  if (/\b(condo|condominium|apartment|loft|townhome|townhouse|penthouse)\b/i.test(text))
    return "condo";
  if (/\b(private room|shared home|guest suite)\b/i.test(text)) return "private_room";
  if (/\b(house|home|residence|retreat|bungalow|estate)\b/i.test(text)) return "entire_home";
  return null;
}

function extractAmenitiesFromText(text: string): string[] {
  const found: string[] = [];
  for (const entry of AMENITY_PATTERNS) {
    if (entry.pattern.test(text)) {
      found.push(entry.id);
    }
  }
  return found;
}

function collectImageUrls(value: unknown, out: Set<string>) {
  if (out.size >= 12 || !value) return;
  if (typeof value === "string") {
    const check = validateSafePhotoImportUrl(value);
    if (check.valid) out.add(check.normalized);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectImageUrls(item, out);
      if (out.size >= 12) break;
    }
    return;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.url === "string") collectImageUrls(record.url, out);
    if (typeof record.contentUrl === "string") collectImageUrls(record.contentUrl, out);
  }
}

function extractMetaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
      "i"
    ),
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1]);
    }
  }
  return null;
}

function toOptionalPositiveInt(value: unknown, max: number): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n);
}

function toOptionalBathrooms(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 20) return null;
  return Math.round(n * 2) / 2;
}

function flattenJsonLdNodes(parsed: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      for (const el of item) visit(el);
      return;
    }
    if (typeof item === "object") {
      const obj = item as Record<string, unknown>;
      nodes.push(obj);
      if (Array.isArray(obj["@graph"])) {
        visit(obj["@graph"]);
      }
      if (obj.mainEntity && typeof obj.mainEntity === "object") {
        visit(obj.mainEntity);
      }
      if (obj.containsPlace && typeof obj.containsPlace === "object") {
        visit(obj.containsPlace);
      }
    }
  };
  visit(parsed);
  return nodes;
}

/**
 * Extracts bedroom, bathroom, bed, and guest counts accurately from Airbnb/Vrbo/Zillow
 * titles, meta descriptions, and pasted listing text without confusing "beds" with "bedrooms".
 */
function extractRoomCountsFromText(text: string): {
  bedrooms: number | null;
  bathrooms: number | null;
  beds: number | null;
  maxGuests: number | null;
} {
  let bedrooms: number | null = null;
  let bathrooms: number | null = null;
  let beds: number | null = null;
  let maxGuests: number | null = null;

  // Bedrooms: strictly bedroom(s)/bdrm(s)/br/bd — NEVER match "beds" as bedrooms
  const bedroomMatch = /\b(\d{1,2})\s*(?:bedrooms?|bdrms?|br|bd)\b/i.exec(text);
  if (bedroomMatch?.[1]) {
    bedrooms = toOptionalPositiveInt(bedroomMatch[1], 20);
  } else if (/\bstudio\b/i.test(text)) {
    bedrooms = 0;
  }

  // Bathrooms: handle "1 full, 1 half bath", "1 private bath", "1.5 shared baths", "2 baths", "1 ba", "half-bath"
  const fullAndHalfMatch =
    /\b(\d{1,2})\s*full(?:\s*baths?)?\s*(?:,|&|and|\+)\s*(\d{1,2})\s*half\s*[- ]?baths?\b/i.exec(
      text
    );
  if (fullAndHalfMatch?.[1] && fullAndHalfMatch[2]) {
    bathrooms = toOptionalBathrooms(
      Number(fullAndHalfMatch[1]) + Number(fullAndHalfMatch[2]) * 0.5
    );
  } else {
    const bathMatch =
      /\b(\d{1,2}(?:\.\d)?)\s*(?:(?:private|shared|dedicated|full|attached|en-?suite)\s+)?(?:bathrooms?|baths?|ba)\b/i.exec(
        text
      );
    if (bathMatch?.[1]) {
      bathrooms = toOptionalBathrooms(bathMatch[1]);
    } else if (/\bhalf[- ]bath\b/i.test(text)) {
      bathrooms = 0.5;
    }
  }

  // Beds (distinct from bedrooms)
  const bedsMatch = /\b(\d{1,2})\s*beds?\b/i.exec(text);
  if (bedsMatch?.[1]) {
    beds = toOptionalPositiveInt(bedsMatch[1], 100);
  }

  // Guests: supports both "4 guests" (Airbnb) and "sleeps 4" / "up to 4 guests" (Vrbo)
  const guestMatch =
    /\b(?:(?:sleeps|up to|max)\s*)?(\d{1,2})\s*guests?\b/i.exec(text) ??
    /\b(?:sleeps|up to|max)\s*(\d{1,2})\b/i.exec(text);
  if (guestMatch?.[1]) {
    maxGuests = toOptionalPositiveInt(guestMatch[1], 60);
  }

  return { bedrooms, bathrooms, beds, maxGuests };
}

/**
 * Extracts structured bedroom/bathroom/bed/guest counts from Airbnb's embedded
 * deferred-state hydration JSON when present in raw listing HTML.
 */
function extractAirbnbEmbeddedRoomCountsFromHtml(html: string): {
  bedrooms: number | null;
  bathrooms: number | null;
  beds: number | null;
  maxGuests: number | null;
} {
  let bedrooms: number | null = null;
  let bathrooms: number | null = null;
  let beds: number | null = null;
  let maxGuests: number | null = null;

  const numBedroom =
    /"(?:bedrooms|bedroomCount|numberOfBedrooms)"\s*:\s*(\d{1,2})\b/.exec(html);
  if (numBedroom?.[1]) bedrooms = toOptionalPositiveInt(numBedroom[1], 20);

  const numBathroom =
    /"(?:bathrooms|bathroomCount|numberOfBathroomsTotal)"\s*:\s*(\d{1,2}(?:\.\d)?)\b/.exec(html);
  if (numBathroom?.[1]) bathrooms = toOptionalBathrooms(numBathroom[1]);

  const numBeds = /"(?:beds|bedCount)"\s*:\s*(\d{1,2})\b/.exec(html);
  if (numBeds?.[1]) beds = toOptionalPositiveInt(numBeds[1], 100);

  const numGuests = /"(?:personCapacity|guestCapacity|maxGuests)"\s*:\s*(\d{1,2})\b/.exec(html);
  if (numGuests?.[1]) maxGuests = toOptionalPositiveInt(numGuests[1], 60);

  // Also inspect Airbnb's overview labels (e.g. "bedroom_label":"1 bedroom", "bathroom_label":"1 bath")
  const labelSnippets: string[] = [];
  const labelRegex =
    /"(?:bedroom_label|bathroom_label|bed_label|guest_label)"\s*:\s*"([^"]{2,40})"/gi;
  let m: RegExpExecArray | null;
  while ((m = labelRegex.exec(html)) !== null) {
    if (m[1]) labelSnippets.push(m[1]);
  }
  const overviewMatch = /"overviewItems"\s*:\s*\[([\s\S]{1,1200}?)\]/i.exec(html);
  if (overviewMatch?.[1]) {
    const titleRegex = /"title"\s*:\s*"([^"]{2,40})"/gi;
    let tm: RegExpExecArray | null;
    while ((tm = titleRegex.exec(overviewMatch[1])) !== null) {
      if (tm[1]) labelSnippets.push(tm[1]);
    }
  }

  if (labelSnippets.length > 0) {
    const fromLabels = extractRoomCountsFromText(labelSnippets.join(" · "));
    if (bedrooms === null && fromLabels.bedrooms !== null) bedrooms = fromLabels.bedrooms;
    if (bathrooms === null && fromLabels.bathrooms !== null) bathrooms = fromLabels.bathrooms;
    if (beds === null && fromLabels.beds !== null) beds = fromLabels.beds;
    if (maxGuests === null && fromLabels.maxGuests !== null) maxGuests = fromLabels.maxGuests;
  }

  return { bedrooms, bathrooms, beds, maxGuests };
}

export function isBotBlockedHtml(html: string): boolean {
  const head = html.slice(0, 8000).toLowerCase();
  if (
    head.includes("px-captcha") ||
    head.includes("perimeterx") ||
    head.includes("verify you are a human") ||
    head.includes("verify you are human") ||
    head.includes("cf-challenge") ||
    head.includes("enable javascript and cookies to continue") ||
    head.includes("access to this page has been denied")
  ) {
    return true;
  }
  return false;
}

export function parseListingHtml(
  html: string,
  source: ListingImportSource,
  sourceUrl: string
): { draft: ImportedPropertyDraft; blockedBySite: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const draft: ImportedPropertyDraft = {
    source,
    sourceUrl,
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
  };

  if (isBotBlockedHtml(html)) {
    return {
      draft,
      blockedBySite: true,
      warnings: [
        `${source} blocked automated access to this page. Copy your listing text and photo URLs into the "Paste Listing Text" tab to import it instantly.`,
      ],
    };
  }

  const imageSet = new Set<string>();
  let rawDescription: string | null = null;
  const extraAmenityText: string[] = [];

  // 1. Parse JSON-LD structured data blocks
  const jsonLdRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = jsonLdRegex.exec(html)) !== null) {
    const rawJson = scriptMatch[1]?.trim();
    if (!rawJson) continue;
    try {
      const nodes = flattenJsonLdNodes(JSON.parse(rawJson));
      for (const node of nodes) {
        if (!draft.title && typeof node.name === "string" && node.name.trim().length >= 5) {
          draft.title = decodeHtmlEntities(node.name).slice(0, 150);
        }
        if (
          !rawDescription &&
          typeof node.description === "string" &&
          node.description.trim().length >= 20
        ) {
          rawDescription = decodeHtmlEntities(node.description);
        }

        const addr = node.address as Record<string, unknown> | undefined;
        if (addr && typeof addr === "object") {
          if (!draft.addressLine1 && typeof addr.streetAddress === "string") {
            draft.addressLine1 = decodeHtmlEntities(addr.streetAddress);
          }
          if (!draft.city && typeof addr.addressLocality === "string") {
            draft.city = decodeHtmlEntities(addr.addressLocality);
          }
          if (!draft.stateProvince && typeof addr.addressRegion === "string") {
            draft.stateProvince = decodeHtmlEntities(addr.addressRegion);
          }
          if (!draft.postalCode && typeof addr.postalCode === "string") {
            draft.postalCode = decodeHtmlEntities(addr.postalCode);
          }
          if (typeof addr.addressCountry === "string" && addr.addressCountry.length === 2) {
            draft.countryCode = addr.addressCountry.toUpperCase();
          }
        }

        const geo = node.geo as Record<string, unknown> | undefined;
        if (geo && typeof geo === "object") {
          const latNum = Number(geo.latitude);
          const lngNum = Number(geo.longitude);
          if (
            Number.isFinite(latNum) &&
            Number.isFinite(lngNum) &&
            latNum >= -90 &&
            latNum <= 90 &&
            lngNum >= -180 &&
            lngNum <= 180
          ) {
            draft.lat = latNum;
            draft.lng = lngNum;
          }
        }

        if (draft.bedrooms === null) {
          draft.bedrooms =
            toOptionalPositiveInt(node.numberOfBedrooms, 20) ??
            toOptionalPositiveInt(node.numberOfRooms, 20);
        }
        if (draft.bathrooms === null) {
          draft.bathrooms =
            toOptionalBathrooms(node.numberOfBathroomsTotal) ??
            toOptionalBathrooms(node.numberOfFullBathrooms);
        }
        if (draft.maxGuests === null) {
          const occ = node.occupancy as Record<string, unknown> | undefined;
          draft.maxGuests = toOptionalPositiveInt(occ?.maxValue ?? occ?.value, 30);
        }

        const offers = node.offers as Record<string, unknown> | undefined;
        if (draft.nightlyRateDollars === null && offers && typeof offers === "object") {
          const price = Number(offers.price ?? offers.lowPrice);
          // For Zillow sale prices (> $5,000), skip setting nightly rate
          if (Number.isFinite(price) && price >= 20 && price <= 5000) {
            draft.nightlyRateDollars = Math.round(price);
          }
        }

        if (Array.isArray(node.amenityFeature)) {
          for (const feat of node.amenityFeature) {
            if (typeof feat === "string") extraAmenityText.push(feat);
            else if (feat && typeof feat === "object" && typeof (feat as any).name === "string") {
              extraAmenityText.push((feat as any).name);
            }
          }
        }

        if (node.image) collectImageUrls(node.image, imageSet);
        if (node.photo) collectImageUrls(node.photo, imageSet);
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  // 2. Fallback to OpenGraph / Twitter / standard meta tags & <title>
  const htmlTitleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawHtmlTitle = htmlTitleMatch?.[1] ? decodeHtmlEntities(htmlTitleMatch[1]) : null;
  const ogTitle = extractMetaContent(html, "og:title") ?? extractMetaContent(html, "twitter:title");
  if (!draft.title && (ogTitle ?? rawHtmlTitle)) {
    draft.title = (ogTitle ?? rawHtmlTitle ?? "")
      .replace(/\s*[-|]\s*(Airbnb|Vrbo|Zillow).*$/i, "")
      .trim()
      .slice(0, 150);
  }
  const ogDesc =
    extractMetaContent(html, "og:description") ??
    extractMetaContent(html, "description") ??
    extractMetaContent(html, "twitter:description");
  if (!rawDescription && ogDesc) {
    rawDescription = ogDesc;
  }
  const ogImage = extractMetaContent(html, "og:image");
  if (ogImage) collectImageUrls(ogImage, imageSet);
  const twImage = extractMetaContent(html, "twitter:image");
  if (twImage) collectImageUrls(twImage, imageSet);

  // 2b. Check Airbnb embedded hydration JSON for structured room counts
  const embeddedCounts = extractAirbnbEmbeddedRoomCountsFromHtml(html);
  if (draft.bedrooms === null && embeddedCounts.bedrooms !== null) {
    draft.bedrooms = embeddedCounts.bedrooms;
  }
  if (draft.bathrooms === null && embeddedCounts.bathrooms !== null) {
    draft.bathrooms = embeddedCounts.bathrooms;
  }
  if (draft.beds === null && embeddedCounts.beds !== null) {
    draft.beds = embeddedCounts.beds;
  }
  if (draft.maxGuests === null && embeddedCounts.maxGuests !== null) {
    draft.maxGuests = embeddedCounts.maxGuests;
  }

  // 3. Heuristic extraction from combined metadata & text (preserving og:title / <title> room summaries)
  const roomSummaryText = [
    ogTitle ?? "",
    rawHtmlTitle ?? "",
    ogDesc ?? "",
    draft.title ?? "",
    rawDescription ?? "",
    ...extraAmenityText,
  ].join(" ");
  const textRoomCounts = extractRoomCountsFromText(roomSummaryText);
  if (draft.bedrooms === null && textRoomCounts.bedrooms !== null) {
    draft.bedrooms = textRoomCounts.bedrooms;
  }
  if (draft.bathrooms === null && textRoomCounts.bathrooms !== null) {
    draft.bathrooms = textRoomCounts.bathrooms;
  }
  if (draft.beds === null && textRoomCounts.beds !== null) {
    draft.beds = textRoomCounts.beds;
  }
  if (draft.maxGuests === null && textRoomCounts.maxGuests !== null) {
    draft.maxGuests = textRoomCounts.maxGuests;
  }
  if (draft.beds === null && draft.bedrooms !== null) {
    draft.beds = Math.max(1, draft.bedrooms);
  }

  const combinedText = [draft.title ?? "", rawDescription ?? "", ...extraAmenityText].join(" ");

  draft.amenities = extractAmenitiesFromText(combinedText);
  draft.propertyType = inferPropertyType(combinedText);
  draft.descriptionHtml = formatDescriptionToRichHtml(draft.title, rawDescription, draft.amenities);
  draft.photoUrls = Array.from(imageSet).slice(0, 10);

  const htmlBeds = extractAirbnbArrangementBedsFromHtml(html);
  const textBeds = htmlBeds.length > 0 ? htmlBeds : extractBedConfigurationsFromText(combinedText);
  if (textBeds.length > 0) {
    draft.bedConfigurations = textBeds;
    const summary = summarizeBedConfigurations(textBeds);
    if (summary) {
      draft.beds = summary.totalBeds;
      draft.maxGuests = summary.maxGuests;
    }
  }

  if (!draft.title && !draft.descriptionHtml && draft.photoUrls.length === 0) {
    warnings.push(
      `Limited public metadata was exposed on this ${source} page. Paste your listing text into the "Paste Listing Text" tab to fill any remaining details.`
    );
  }

  return { draft, blockedBySite: false, warnings };
}

function getBransonClubhouseMockImport(
  source: ListingImportSource,
  sourceUrl: string | null
): ImportedPropertyDraft {
  if (source === "VRBO") {
    const amenities = [
      "wifi",
      "pool",
      "hot_tub",
      "kitchen",
      "free_parking",
      "ac",
      "washer_dryer",
    ];
    const title = "Thousand Hills Fairway Condo #13 — Resort Pools, Balcony & Near Hwy 76";
    return {
      source: "VRBO",
      sourceUrl,
      title,
      descriptionHtml: formatDescriptionToRichHtml(
        title,
        "Unwind right on the fairways of Thousand Hills Golf Resort in Branson, Missouri. Unit #13 features a bright open-concept living room, stone fireplace, private covered golf-view balcony, and a fully stocked kitchen for easy family meals.\n\nGuests enjoy complimentary access to indoor and outdoor resort pools, hot tub, clubhouse fitness center, and free parking right outside the building — just 5 minutes from the Branson Strip (Hwy 76), Table Rock Lake, and Silver Dollar City.",
        amenities
      ),
      propertyType: "condo",
      addressLine1: "257 Clubhouse Dr. #13",
      city: "Branson",
      stateProvince: "MO",
      postalCode: "65616",
      countryCode: "US",
      lat: 36.6335,
      lng: -93.2685,
      maxGuests: 4,
      bedrooms: 1,
      beds: 2,
      bedConfigurations: [
        { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
        { bedType: "SOFA_BED", quantity: 1, sleepCapacity: 2, roomLabel: "Living Room" },
      ],
      bathrooms: 1,
      nightlyRateDollars: 129,
      cleaningFeeDollars: 75,
      amenities,
      photoUrls: [
        "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=1400&q=85",
      ],
    };
  }

  if (source === "AIRBNB") {
    const amenities = [
      "wifi",
      "pool",
      "hot_tub",
      "kitchen",
      "free_parking",
      "ac",
      "washer_dryer",
      "workspace",
    ];
    const title = "Branson Golf Resort Retreat #13 | Walk to Pools, Shows & Ozark Trails";
    return {
      source: "AIRBNB",
      sourceUrl,
      title,
      descriptionHtml: formatDescriptionToRichHtml(
        title,
        "Welcome to Condo #13 on Clubhouse Drive — a cozy, updated Ozarks getaway overlooking the lush greens of Thousand Hills in central Branson. Sip morning coffee on the screened patio, stream shows on smart TVs with fast Wi-Fi, or take a dip in the year-round indoor pool and hot tub.\n\nIdeal for families and small groups visiting Branson live theaters, Branson Landing, Table Rock Lake marinas, and Silver Dollar City. Includes a dedicated work desk, full laundry, and keyless self check-in.",
        amenities
      ),
      propertyType: "condo",
      addressLine1: "257 Clubhouse Dr. #13",
      city: "Branson",
      stateProvince: "MO",
      postalCode: "65616",
      countryCode: "US",
      lat: 36.6335,
      lng: -93.2685,
      maxGuests: 4,
      bedrooms: 1,
      beds: 2,
      bedConfigurations: [
        { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
        { bedType: "SOFA_BED", quantity: 1, sleepCapacity: 2, roomLabel: "Living Room" },
      ],
      bathrooms: 1,
      nightlyRateDollars: 125,
      cleaningFeeDollars: 75,
      amenities,
      photoUrls: [
        "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
      ],
    };
  }

  const amenities = ["wifi", "pool", "kitchen", "free_parking", "ac", "washer_dryer"];
  const title = "257 Clubhouse Dr #13 — 1 Bed, 1 Bath Branson Golf-View Condo";
  return {
    source: "ZILLOW",
    sourceUrl,
    title,
    descriptionHtml: formatDescriptionToRichHtml(
      title,
      "Well-appointed 1-bedroom, 1-bath condominium situated on Clubhouse Drive in Branson's Thousand Hills Golf Resort community. Highlights include vaulted living room ceilings, updated granite countertops, stainless steel appliances, jetted primary bath, in-unit washer and dryer, and a private deck overlooking the course.\n\nCommunity amenities feature an outdoor seasonal pool, indoor heated pool, clubhouse, and ample guest parking just minutes from Highway 76 entertainment, shopping, dining, and Table Rock Lake.",
      amenities
    ),
    propertyType: "condo",
    addressLine1: "257 Clubhouse Dr. #13",
    city: "Branson",
    stateProvince: "MO",
    postalCode: "65616",
    countryCode: "US",
    lat: 36.6335,
    lng: -93.2685,
    maxGuests: 4,
    bedrooms: 1,
    beds: 2,
    bedConfigurations: [
      { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
      { bedType: "SOFA_BED", quantity: 1, sleepCapacity: 2, roomLabel: "Living Area" },
    ],
    bathrooms: 1,
    nightlyRateDollars: 120,
    cleaningFeeDollars: 75,
    amenities,
    photoUrls: [
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1560185127-6ed189bf02f4?auto=format&fit=crop&w=1400&q=85",
    ],
  };
}

function isBransonClubhouse13Address(
  rawAddress: string,
  parsed: {
    streetAddress?: string;
    city?: string;
    stateProvince?: string;
    postalCode?: string;
  }
): boolean {
  const combined = [
    rawAddress,
    parsed.streetAddress ?? "",
    parsed.city ?? "",
    parsed.stateProvince ?? "",
    parsed.postalCode ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .replace(/\bdrive\b/g, "dr")
    .replace(/\b(unit|apt|apartment|suite|ste|condo|no)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const hasStreet = /\b257\s+clubhouse\s+dr\b/.test(combined);
  const hasUnit13 = /\b257\s+clubhouse\s+dr\s+13\b/.test(combined) || /\b13\b/.test(combined);
  const hasBransonOrZip = /\bbranson\b/.test(combined) || /\b65616\b/.test(combined);
  return hasStreet && hasUnit13 && hasBransonOrZip;
}

function getMockSampleImport(
  source: ListingImportSource,
  sourceUrl: string
): ImportedPropertyDraft {
  if (/branson|clubhouse/i.test(sourceUrl)) {
    return getBransonClubhouseMockImport(source, sourceUrl);
  }

  if (source === "VRBO") {
    const amenities = ["wifi", "pool", "hot_tub", "kitchen", "free_parking", "ac"];
    return {
      source: "VRBO",
      sourceUrl,
      title: "Red Rock Vista Villa with Heated Pool & Stargazing Patio",
      descriptionHtml: formatDescriptionToRichHtml(
        "Red Rock Vista Villa with Heated Pool & Stargazing Patio",
        "Experience panoramic Sedona red rock views from every room in this sun-drenched desert villa. Enjoy morning coffee on the shaded travertine terrace, spend afternoons beside the heated saltwater pool and hot tub, and cook together in the fully stocked chef's kitchen.\n\nJust 7 minutes from Cathedral Rock trailheads and Uptown Sedona dining, with high-speed Wi-Fi and two-car garage parking.",
        amenities
      ),
      propertyType: "villa",
      addressLine1: "420 Red Canyon Ridge",
      city: "Sedona",
      stateProvince: "AZ",
      postalCode: "86336",
      countryCode: "US",
      lat: 34.8697,
      lng: -111.761,
      maxGuests: 9,
      bedrooms: 4,
      beds: 5,
      bedConfigurations: [
        { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
        { bedType: "QUEEN", quantity: 1, sleepCapacity: 2, roomLabel: "Bedroom 2" },
        { bedType: "QUEEN", quantity: 1, sleepCapacity: 2, roomLabel: "Bedroom 3" },
        { bedType: "BUNK_TWIN_OVER_FULL", quantity: 1, sleepCapacity: 3, roomLabel: "Bedroom 4" },
      ],
      bathrooms: 3,
      nightlyRateDollars: 345,
      cleaningFeeDollars: 125,
      amenities,
      photoUrls: [
        "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1400&q=85",
      ],
    };
  }

  if (source === "AIRBNB") {
    const amenities = ["wifi", "pool", "kitchen", "free_parking", "workspace", "ac"];
    return {
      source: "AIRBNB",
      sourceUrl,
      title: "Malibu Coastal Glass House — Ocean Views & Private Deck",
      descriptionHtml: formatDescriptionToRichHtml(
        "Malibu Coastal Glass House — Ocean Views & Private Deck",
        "Wake up to crashing Pacific waves in this modern architectural beach retreat. Floor-to-ceiling glass sliders open onto an expansive sunset deck overlooking the coastline.\n\nFeatures a dedicated ocean-view workspace, chef's kitchen, heated plunge pool, and easy access to Zuma Beach and local seafood spots.",
        amenities
      ),
      propertyType: "entire_home",
      addressLine1: "21850 Pacific Coast Hwy",
      city: "Malibu",
      stateProvince: "CA",
      postalCode: "90265",
      countryCode: "US",
      lat: 34.0259,
      lng: -118.7798,
      maxGuests: 8,
      bedrooms: 3,
      beds: 4,
      bedConfigurations: [
        { bedType: "CALIFORNIA_KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
        { bedType: "QUEEN", quantity: 1, sleepCapacity: 2, roomLabel: "Bedroom 2" },
        { bedType: "TWIN", quantity: 2, sleepCapacity: 1, roomLabel: "Bedroom 3" },
        { bedType: "SOFA_BED", quantity: 1, sleepCapacity: 2, roomLabel: "Living Room" },
      ],
      bathrooms: 2.5,
      nightlyRateDollars: 485,
      cleaningFeeDollars: 150,
      amenities,
      photoUrls: [
        "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1400&q=85",
        "https://images.unsplash.com/photo-1600607688969-a5bfcd646154?auto=format&fit=crop&w=1400&q=85",
      ],
    };
  }

  const amenities = ["wifi", "hot_tub", "kitchen", "washer_dryer", "free_parking", "pet_friendly"];
  return {
    source: "ZILLOW",
    sourceUrl,
    title: "Aspen Timber Lodge — Ski-Access Mountain Cabin with Hot Tub",
    descriptionHtml: formatDescriptionToRichHtml(
      "Aspen Timber Lodge — Ski-Access Mountain Cabin with Hot Tub",
      "Set among towering aspens and pines, this custom timber mountain cabin offers vaulted beam ceilings, a stone wood-burning fireplace, and a cedar outdoor hot tub under alpine skies.\n\nIdeal for winter ski trips and summer hiking getaways, with a mudroom gear area, full laundry, pet-friendly fenced deck, and heated driveway parking.",
      amenities
    ),
    propertyType: "cabin",
    addressLine1: "715 Maroon Creek Rd",
    city: "Aspen",
    stateProvince: "CO",
    postalCode: "81611",
    countryCode: "US",
    lat: 39.1911,
    lng: -106.8175,
    maxGuests: 7,
    bedrooms: 3,
    beds: 4,
    bedConfigurations: [
      { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
      { bedType: "QUEEN", quantity: 1, sleepCapacity: 2, roomLabel: "Bedroom 2" },
      { bedType: "BUNK_TWIN_OVER_TWIN", quantity: 1, sleepCapacity: 2, roomLabel: "Bunk Room" },
      { bedType: "COUCH", quantity: 1, sleepCapacity: 1, roomLabel: "Living Room" },
    ],
    bathrooms: 2.5,
    nightlyRateDollars: 390,
    cleaningFeeDollars: 110,
    amenities,
    photoUrls: [
      "https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85",
    ],
  };
}

export async function importListingFromUrl(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<ListingImportResult> {
  const checked = validateImportListingUrl(rawUrl);
  if (!checked.valid) {
    throw new Error(checked.error);
  }

  if (checked.isMock) {
    return {
      draft: getMockSampleImport(checked.source, checked.normalized),
      blockedBySite: false,
      warnings: [],
      extractionMode: "MOCK",
    };
  }

  try {
    const res = await fetchImpl(checked.normalized, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; VacationMarketplaceListingImporter/1.0; +https://thecoop.app)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return {
        draft: {
          source: checked.source,
          sourceUrl: checked.normalized,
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
        blockedBySite: true,
        warnings: [
          `${checked.source} returned HTTP ${res.status} (automated access restricted). Switch to the "Paste Listing Text & Photo URLs" tab to paste your listing details and import them right away.`,
        ],
        extractionMode: "HTML_METADATA",
      };
    }

    if (!res.ok) {
      throw new Error(`${checked.source} returned HTTP ${res.status}.`);
    }

    const html = (await res.text()).slice(0, 1_500_000);
    const parsed = parseListingHtml(html, checked.source, checked.normalized);

    if (
      !parsed.blockedBySite &&
      parsed.draft.lat === null &&
      parsed.draft.lng === null &&
      (parsed.draft.city || parsed.draft.addressLine1)
    ) {
      const fullQuery = [
        parsed.draft.addressLine1,
        parsed.draft.city,
        parsed.draft.stateProvince,
        parsed.draft.postalCode,
      ]
        .filter(Boolean)
        .join(", ");
      const fallbackQuery = [parsed.draft.city, parsed.draft.stateProvince]
        .filter(Boolean)
        .join(", ");
      const geo = await geocodeLocation(fullQuery, fallbackQuery || undefined).catch(() => null);
      if (geo) {
        parsed.draft.lat = geo.lat;
        parsed.draft.lng = geo.lng;
      }
    }

    return {
      ...parsed,
      extractionMode: "HTML_METADATA",
    };
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      return {
        draft: {
          source: checked.source,
          sourceUrl: checked.normalized,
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
        blockedBySite: true,
        warnings: [
          `${checked.source} took too long to respond. Paste your listing text into the "Paste Listing Text & Photo URLs" tab instead.`,
        ],
        extractionMode: "HTML_METADATA",
      };
    }
    throw err;
  }
}

const aiParsedListingSchema = z.object({
  title: z.string().trim().max(150).nullable().optional(),
  descriptionPlain: z.string().trim().max(4000).nullable().optional(),
  propertyType: z
    .enum(["entire_home", "cabin", "condo", "private_room", "villa"])
    .nullable()
    .optional(),
  addressLine1: z.string().trim().max(255).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  stateProvince: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(20).nullable().optional(),
  maxGuests: z.number().int().min(1).max(60).nullable().optional(),
  bedrooms: z.number().int().min(0).max(20).nullable().optional(),
  beds: z.number().int().min(0).max(100).nullable().optional(),
  bedConfigurations: z.array(bedConfigurationItemSchema).max(30).optional(),
  bathrooms: z.number().min(0).max(20).nullable().optional(),
  nightlyRateDollars: z.number().min(1).max(50000).nullable().optional(),
  cleaningFeeDollars: z.number().min(0).max(10000).nullable().optional(),
  amenities: z.array(z.enum(VALID_AMENITIES)).optional(),
});

function parsePastedTextFallback(params: {
  source: ListingImportSource;
  rawText: string;
  photoUrls: string[];
}): ImportedPropertyDraft {
  const lines = params.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0] ?? "";
  const title = firstLine.length >= 5 && firstLine.length <= 150 ? firstLine : null;
  const amenities = extractAmenitiesFromText(params.rawText);

  const cityStateMatch = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*),\s*([A-Z]{2})(?:\s+(\d{5}))?\b/.exec(
    params.rawText
  );
  const roomCounts = extractRoomCountsFromText(params.rawText);
  const rateMatch = /\$(\d{2,4})(?:\s*(?:\/|\sper\s)\s*night|\s*nightly)/i.exec(params.rawText);

  const bodyText = lines.length > 1 ? lines.slice(1).join("\n\n") : params.rawText;
  const bedrooms = roomCounts.bedrooms;
  const extractedBeds = extractBedConfigurationsFromText(params.rawText);
  const bedSummary = summarizeBedConfigurations(extractedBeds);

  return {
    source: params.source,
    sourceUrl: null,
    title,
    descriptionHtml: formatDescriptionToRichHtml(title, bodyText, amenities),
    propertyType: inferPropertyType(params.rawText),
    addressLine1: null,
    city: cityStateMatch?.[1] ?? null,
    stateProvince: cityStateMatch?.[2] ?? null,
    postalCode: cityStateMatch?.[3] ?? null,
    countryCode: "US",
    lat: null,
    lng: null,
    maxGuests: bedSummary?.maxGuests ?? roomCounts.maxGuests,
    bedrooms,
    beds:
      bedSummary?.totalBeds ??
      roomCounts.beds ??
      (bedrooms !== null ? Math.max(1, bedrooms) : null),
    ...(extractedBeds.length > 0 ? { bedConfigurations: extractedBeds } : {}),
    bathrooms: roomCounts.bathrooms,
    nightlyRateDollars: rateMatch?.[1] ? Number(rateMatch[1]) : null,
    cleaningFeeDollars: null,
    amenities,
    photoUrls: params.photoUrls,
  };
}

export async function importListingFromPastedText(params: {
  source: ListingImportSource;
  rawText: string;
  photoUrls?: string[];
  generateContent?: typeof ai.models.generateContent;
}): Promise<ListingImportResult> {
  const safePhotoUrls = Array.from(
    new Set(
      (params.photoUrls ?? [])
        .map((u) => validateSafePhotoImportUrl(u))
        .filter((r): r is { valid: true; normalized: string } => r.valid)
        .map((r) => r.normalized)
    )
  ).slice(0, 10);

  let draft: ImportedPropertyDraft | null = null;
  let extractionMode: "AI_TEXT" | "TEXT_FALLBACK" = "TEXT_FALLBACK";

  try {
    const prompt = [
      `Extract structured vacation rental listing fields from this host's ${params.source} listing text.`,
      `Return ONLY valid JSON with keys:`,
      `title, descriptionPlain, propertyType ("entire_home"|"cabin"|"condo"|"private_room"|"villa"|null), addressLine1, city, stateProvince, postalCode, maxGuests, bedrooms, beds, bedConfigurations, bathrooms, nightlyRateDollars, cleaningFeeDollars, amenities (subset of ${JSON.stringify(VALID_AMENITIES)}).`,
      `Rules:`,
      `- Only extract facts present in the text; use null if not mentioned.`,
      `- If individual beds or room-by-room sleeping arrangements are mentioned (e.g. "Bedroom 1: 1 King bed", "Living Room: 1 sofa bed"), populate bedConfigurations as an array of { bedType (one of ${JSON.stringify(BED_TYPE_VALUES)}), quantity (int 1..20), sleepCapacity (int 1..6), roomLabel (string|null) }.`,
      `- Rewrite descriptionPlain into 2-3 clean, inviting paragraphs suitable for a vacation rental listing.`,
      `- If the text is from Zillow and shows a home sale price (like $650,000), set nightlyRateDollars to null.`,
      ``,
      `Listing text:`,
      params.rawText.slice(0, 8000),
    ].join("\n");

    const callGenerate =
      params.generateContent ?? ai.models.generateContent.bind(ai.models);
    const response = await callGenerate({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    const rawJson = (response.text ?? "")
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = aiParsedListingSchema.parse(JSON.parse(rawJson));
    const amenities = Array.from(
      new Set([...(parsed.amenities ?? []), ...extractAmenitiesFromText(params.rawText)])
    );
    const title = parsed.title ?? null;
    const bedConfigurations =
      parsed.bedConfigurations && parsed.bedConfigurations.length > 0
        ? parsed.bedConfigurations
        : extractBedConfigurationsFromText(params.rawText);
    const bedSummary = summarizeBedConfigurations(bedConfigurations);

    draft = {
      source: params.source,
      sourceUrl: null,
      title,
      descriptionHtml: formatDescriptionToRichHtml(
        title,
        parsed.descriptionPlain ?? params.rawText.slice(0, 2000),
        amenities
      ),
      propertyType: parsed.propertyType ?? inferPropertyType(params.rawText),
      addressLine1: parsed.addressLine1 ?? null,
      city: parsed.city ?? null,
      stateProvince: parsed.stateProvince ?? null,
      postalCode: parsed.postalCode ?? null,
      countryCode: "US",
      lat: null,
      lng: null,
      maxGuests: bedSummary?.maxGuests ?? parsed.maxGuests ?? null,
      bedrooms: parsed.bedrooms ?? null,
      beds: bedSummary?.totalBeds ?? parsed.beds ?? null,
      ...(bedConfigurations.length > 0 ? { bedConfigurations } : {}),
      bathrooms: parsed.bathrooms ?? null,
      nightlyRateDollars:
        parsed.nightlyRateDollars && parsed.nightlyRateDollars <= 5000
          ? Math.round(parsed.nightlyRateDollars)
          : null,
      cleaningFeeDollars: parsed.cleaningFeeDollars
        ? Math.round(parsed.cleaningFeeDollars)
        : null,
      amenities,
      photoUrls: safePhotoUrls,
    };
    extractionMode = "AI_TEXT";
  } catch (err) {
    console.warn("AI listing text parsing failed; using fallback parser:", err);
    draft = parsePastedTextFallback({
      source: params.source,
      rawText: params.rawText,
      photoUrls: safePhotoUrls,
    });
    extractionMode = "TEXT_FALLBACK";
  }

  if (draft.lat === null && draft.lng === null && (draft.city || draft.addressLine1)) {
    const fullQuery = [draft.addressLine1, draft.city, draft.stateProvince, draft.postalCode]
      .filter(Boolean)
      .join(", ");
    const fallbackQuery = [draft.city, draft.stateProvince].filter(Boolean).join(", ");
    const geo = await geocodeLocation(fullQuery, fallbackQuery || undefined).catch(() => null);
    if (geo) {
      draft.lat = geo.lat;
      draft.lng = geo.lng;
    }
  }

  return {
    draft,
    blockedBySite: false,
    warnings: [],
    extractionMode,
  };
}

function mapProviderListingToDraft(
  source: ListingImportSource,
  listing: FederatedSearchListing,
  addressOverride: {
    streetAddress?: string;
    city?: string;
    stateProvince?: string;
    postalCode?: string;
    lat?: number | null;
    lng?: number | null;
  }
): ImportedPropertyDraft {
  const rawAmenities = (listing.amenities ?? []).filter((a): a is string =>
    (VALID_AMENITIES as readonly string[]).includes(a)
  );
  const title = listing.title.slice(0, 150);
  const summaryDesc =
    listing.description?.trim() ||
    `${listing.title} located in ${listing.city}, ${listing.stateProvince}. Accommodates up to ${listing.maxGuests} guests with ${listing.bedrooms} bedrooms and ${listing.bathrooms} bathrooms.`;
  const photoUrls = Array.from(
    new Set([
      ...(listing.coverPhotoUrl ? [listing.coverPhotoUrl] : []),
      ...(listing.photos ?? []),
    ])
  ).slice(0, 10);

  const extractedBeds = extractBedConfigurationsFromText(summaryDesc);
  const bedSummary = summarizeBedConfigurations(extractedBeds);

  return {
    source,
    sourceUrl: listing.externalUrl ?? null,
    title,
    descriptionHtml: formatDescriptionToRichHtml(title, summaryDesc, rawAmenities),
    propertyType: inferPropertyType(listing.propertyType || listing.title),
    addressLine1: listing.address?.addressLine1 ?? addressOverride.streetAddress ?? null,
    city: listing.city || listing.address?.city || addressOverride.city || null,
    stateProvince:
      listing.stateProvince || listing.address?.stateProvince || addressOverride.stateProvince || null,
    postalCode: listing.address?.postalCode ?? addressOverride.postalCode ?? null,
    countryCode: listing.address?.countryCode || "US",
    lat: addressOverride.lat ?? null,
    lng: addressOverride.lng ?? null,
    maxGuests: bedSummary?.maxGuests ?? listing.maxGuests,
    bedrooms: listing.bedrooms,
    beds: bedSummary?.totalBeds ?? (listing.beds || Math.max(1, listing.bedrooms)),
    ...(extractedBeds.length > 0 ? { bedConfigurations: extractedBeds } : {}),
    bathrooms: Number(listing.bathrooms) || 1,
    nightlyRateDollars: Math.round(listing.baseNightlyRateCents / 100),
    cleaningFeeDollars:
      listing.cleaningFeeCents > 0 ? Math.round(listing.cleaningFeeCents / 100) : null,
    amenities: rawAmenities,
    photoUrls,
  };
}

function buildAddressAnchoredMockDraft(
  source: ListingImportSource,
  parsed: {
    streetAddress?: string;
    city?: string;
    stateProvince?: string;
    postalCode?: string;
    lat: number | null;
    lng: number | null;
  },
  rawAddress: string
): ImportedPropertyDraft {
  const base = getMockSampleImport(source, `mock://${source.toLowerCase()}/by-address`);
  const cityLabel = parsed.city || base.city || "Vacation";
  const stateLabel = parsed.stateProvince || base.stateProvince || "US";
  const streetLabel = parsed.streetAddress || rawAddress.trim();
  const title =
    source === "ZILLOW"
      ? `${streetLabel} — ${cityLabel} Home Retreat`
      : source === "AIRBNB"
      ? `Stylish ${cityLabel} Getaway near Local Dining & Trails`
      : `${cityLabel} Desert & Resort Retreat with Private Patio`;

  const descriptionPlain = `Welcome to your getaway at ${streetLabel} in ${cityLabel}, ${stateLabel}. Imported via ${source} test-mode lookup so you can review and customize the description, room counts, pricing, and photos before publishing.\n\nEnjoy comfortable living areas, a stocked kitchen, high-speed Wi-Fi, and easy access to top ${cityLabel} attractions.`;

  const { bedConfigurations: _omitBeds, ...baseWithoutBeds } = base;
  return {
    ...baseWithoutBeds,
    sourceUrl: null,
    title: title.slice(0, 150),
    descriptionHtml: formatDescriptionToRichHtml(title, descriptionPlain, base.amenities),
    addressLine1: parsed.streetAddress ?? rawAddress.trim(),
    city: parsed.city ?? base.city,
    stateProvince: parsed.stateProvince ?? base.stateProvince,
    postalCode: parsed.postalCode ?? base.postalCode,
    lat: parsed.lat ?? base.lat,
    lng: parsed.lng ?? base.lng,
    // Do not overwrite an unmatched property's real room counts with unrelated mock specs
    bedrooms: null,
    bathrooms: null,
    beds: null,
    maxGuests: null,
  };
}

export async function importListingByAddress(params: {
  source: ListingImportSource;
  address: string;
  fetchImpl?: typeof fetch;
}): Promise<ListingImportResult> {
  const trimmedAddress = params.address.trim();
  if (trimmedAddress.length < 5) {
    throw new Error("Please enter a property address (street, city, and state).");
  }

  const parsedDest = parseDestinationInput(trimmedAddress);
  const streetAddress = parsedDest.streetAddress;
  const city = parsedDest.city;
  const stateProvince = parsedDest.stateProvince;
  const postalCode = parsedDest.postalCode;

  const fallbackCityState = [city, stateProvince].filter(Boolean).join(", ");
  const geo = await geocodeLocation(trimmedAddress, fallbackCityState || undefined).catch(
    () => null
  );
  const lat = geo?.lat ?? null;
  const lng = geo?.lng ?? null;

  const emptyAddressDraft: ImportedPropertyDraft = {
    source: params.source,
    sourceUrl: null,
    title: null,
    descriptionHtml: null,
    propertyType: null,
    addressLine1: streetAddress ?? trimmedAddress,
    city: city ?? null,
    stateProvince: stateProvince ?? null,
    postalCode: postalCode ?? null,
    countryCode: "US",
    lat,
    lng,
    maxGuests: null,
    bedrooms: null,
    beds: null,
    bathrooms: null,
    nightlyRateDollars: null,
    cleaningFeeDollars: null,
    amenities: [],
    photoUrls: [],
  };

  // 0. In local/test mode, check curated address-specific mock listings first
  // (works seamlessly for Vrbo, Airbnb, and Zillow without waiting on external anti-bot timeouts)
  if (
    isMockListingImportEnabled() &&
    isBransonClubhouse13Address(trimmedAddress, {
      ...(streetAddress ? { streetAddress } : {}),
      ...(city ? { city } : {}),
      ...(stateProvince ? { stateProvince } : {}),
      ...(postalCode ? { postalCode } : {}),
    })
  ) {
    return {
      draft: getBransonClubhouseMockImport(params.source, null),
      blockedBySite: false,
      warnings: [],
      extractionMode: "ADDRESS_MOCK",
    };
  }

  // 1. VRBO & AIRBNB: search configured partner/mock providers by address + city/state
  if (params.source === "VRBO" || params.source === "AIRBNB") {
    const provider = getConfiguredExternalProviders().find((p) => p.source === params.source);
    if (provider) {
      const targetAddrKey = normalizeAddressKey({
        addressLine1: streetAddress ?? trimmedAddress,
        city: city ?? null,
        stateProvince: stateProvince ?? null,
        postalCode: postalCode ?? null,
      });

      const candidates = await provider
        .search({
          ...(city ? { city } : {}),
          ...(stateProvince ? { stateProvince } : {}),
          ...(parsedDest.stateVariants ? { stateVariants: parsedDest.stateVariants } : {}),
          ...(lat !== null && lng !== null ? { lat, lng } : {}),
          radiusMiles: 25,
          amenities: [],
          limit: 20,
          offset: 0,
        })
        .catch(() => []);

      const exactMatch = targetAddrKey
        ? candidates.find(
            (c) =>
              normalizeAddressKey({
                addressLine1: c.address?.addressLine1 ?? null,
                city: c.city || c.address?.city || null,
                stateProvince: c.stateProvince || c.address?.stateProvince || null,
                postalCode: c.address?.postalCode ?? null,
              }) === targetAddrKey
          )
        : undefined;

      if (exactMatch) {
        return {
          draft: mapProviderListingToDraft(params.source, exactMatch, {
            ...(streetAddress ? { streetAddress } : {}),
            ...(city ? { city } : {}),
            ...(stateProvince ? { stateProvince } : {}),
            ...(postalCode ? { postalCode } : {}),
            lat,
            lng,
          }),
          blockedBySite: false,
          warnings: [],
          extractionMode: "PROVIDER_ADDRESS",
        };
      }
    }

    if (isMockListingImportEnabled()) {
      return {
        draft: buildAddressAnchoredMockDraft(
          params.source,
          {
            ...(streetAddress ? { streetAddress } : {}),
            ...(city ? { city } : {}),
            ...(stateProvince ? { stateProvince } : {}),
            ...(postalCode ? { postalCode } : {}),
            lat,
            lng,
          },
          trimmedAddress
        ),
        blockedBySite: false,
        warnings: [
          `No exact ${params.source} listing matched "${trimmedAddress}" in the test catalog, so test-mode ${params.source} details & photos were pre-filled for your address. You can also import a specific ${params.source} listing URL.`,
        ],
        extractionMode: "ADDRESS_MOCK",
      };
    }

    return {
      draft: emptyAddressDraft,
      blockedBySite: false,
      warnings: [
        `Address details were filled in, but no matching ${params.source} listing was found automatically for "${trimmedAddress}". Paste your ${params.source} listing URL or copy-paste your listing text to import photos and description.`,
      ],
      extractionMode: "PROVIDER_ADDRESS",
    };
  }

  // 2. ZILLOW: look up canonical public Zillow homes URL cleanly without bypassing anti-bot walls
  const zillowSlug = trimmedAddress
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-");
  const zillowUrl = `https://www.zillow.com/homes/${encodeURIComponent(zillowSlug)}_rb/`;
  const fetchImpl = params.fetchImpl ?? fetch;

  try {
    const res = await fetchImpl(zillowUrl, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; VacationMarketplaceListingImporter/1.0; +https://thecoop.app)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (res.ok) {
      const html = (await res.text()).slice(0, 1_500_000);
      const parsed = parseListingHtml(html, "ZILLOW", zillowUrl);
      if (!parsed.blockedBySite && (parsed.draft.title || parsed.draft.descriptionHtml || parsed.draft.photoUrls.length > 0)) {
        return {
          draft: {
            ...parsed.draft,
            addressLine1: parsed.draft.addressLine1 ?? streetAddress ?? trimmedAddress,
            city: parsed.draft.city ?? city ?? null,
            stateProvince: parsed.draft.stateProvince ?? stateProvince ?? null,
            postalCode: parsed.draft.postalCode ?? postalCode ?? null,
            lat: parsed.draft.lat ?? lat,
            lng: parsed.draft.lng ?? lng,
          },
          blockedBySite: false,
          warnings: parsed.warnings,
          extractionMode: "HTML_METADATA",
        };
      }
    }
  } catch {
    // Handled below cleanly
  }

  if (isMockListingImportEnabled()) {
    return {
      draft: buildAddressAnchoredMockDraft(
        "ZILLOW",
        {
          ...(streetAddress ? { streetAddress } : {}),
          ...(city ? { city } : {}),
          ...(stateProvince ? { stateProvince } : {}),
          ...(postalCode ? { postalCode } : {}),
          lat,
          lng,
        },
        trimmedAddress
      ),
      blockedBySite: false,
      warnings: [
        `Zillow restricted automated lookup for "${trimmedAddress}", so test-mode Zillow sample details & photos were pre-filled for your address. You can also paste your Zillow URL or listing text.`,
      ],
      extractionMode: "ADDRESS_MOCK",
    };
  }

  return {
    draft: emptyAddressDraft,
    blockedBySite: true,
    warnings: [
      `Address details were filled in, but Zillow restricted automated access for "${trimmedAddress}". Paste your Zillow listing URL or copy-paste your listing text & photo links into the tabs above.`,
    ],
    extractionMode: "HTML_METADATA",
  };
}
