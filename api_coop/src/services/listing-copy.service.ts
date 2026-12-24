import { z } from "zod";
import sanitizeHtml from "sanitize-html";
import { env } from "../config/env.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import {
  isBotBlockedHtml,
  validateSafePhotoImportUrl,
} from "./listing-import.service.js";
import { suggestExperiencesForProperty } from "./vacation-experiences.js";

export type CopyStyleId =
  | "WARM_WELCOMING"
  | "LUXURY_BOUTIQUE"
  | "ADVENTURE_LOCAL"
  | "SHORT_PUNCHY";

export const COPY_STYLE_LABELS: Record<CopyStyleId, string> = {
  WARM_WELCOMING: "Warm & Welcoming",
  LUXURY_BOUTIQUE: "Luxury & Boutique",
  ADVENTURE_LOCAL: "Adventure & Local Attractions",
  SHORT_PUNCHY: "Modern & Concise",
};

const ALL_COPY_STYLES: CopyStyleId[] = [
  "WARM_WELCOMING",
  "LUXURY_BOUTIQUE",
  "ADVENTURE_LOCAL",
  "SHORT_PUNCHY",
];

const AMENITY_LABELS: Record<string, string> = {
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

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  entire_home: "home",
  cabin: "cabin",
  condo: "condo",
  private_room: "private suite",
  villa: "villa",
};

export interface GenerateListingCopyInput {
  addressLine1?: string | null | undefined;
  city?: string | null | undefined;
  stateProvince?: string | null | undefined;
  postalCode?: string | null | undefined;
  countryCode?: string | null | undefined;
  propertyType?: string | null | undefined;
  maxGuests?: number | null | undefined;
  bedrooms?: number | null | undefined;
  beds?: number | null | undefined;
  bathrooms?: number | null | undefined;
  amenities?: string[] | undefined;
  vacationExperiences?: string[] | undefined;
  preferredStyle?: CopyStyleId | "ALL" | null | undefined;
  extraNotes?: string | null | undefined;
  currentTitle?: string | null | undefined;
}

export interface GeneratedHeadlineOption {
  style: CopyStyleId;
  styleLabel: string;
  text: string;
}

export interface GeneratedDescriptionOption {
  style: CopyStyleId;
  styleLabel: string;
  summary: string;
  html: string;
}

export interface DetectedPropertyDetails {
  propertyType: "entire_home" | "cabin" | "condo" | "private_room" | "villa" | null;
  bedrooms: number | null;
  bathrooms: number | null;
  beds: number | null;
  maxGuests: number | null;
  amenities: string[];
  sourceSummary: string | null;
  webGrounded: boolean;
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

export const MAX_DISCOVERED_PROPERTY_PHOTOS = 10;

export interface DiscoveredPropertyPhoto {
  url: string;
  previewUrl: string;
  sourceLabel: string;
  sourceType: "STREET_VIEW" | "WEB_LISTING";
  caption?: string;
}

export interface GenerateListingCopyResult {
  headlines: GeneratedHeadlineOption[];
  descriptions: GeneratedDescriptionOption[];
  nearbyHighlights: string[];
  detectedPropertyDetails?: DetectedPropertyDetails | null;
  discoveredPhotos?: DiscoveredPropertyPhoto[];
  streetViewConfigured?: boolean;
  webGrounded?: boolean;
  extractionMode: "AI" | "FALLBACK";
}

const sanitizeGeneratedHtml = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "h2",
      "h3",
      "ul",
      "ol",
      "li",
      "blockquote",
    ],
    allowedAttributes: {},
  });

const VALID_AMENITY_SET = new Set(Object.keys(AMENITY_LABELS));
const VALID_PROPERTY_TYPES = new Set([
  "entire_home",
  "cabin",
  "condo",
  "private_room",
  "villa",
]);

const detectedPropertyDetailsSchema = z
  .object({
    propertyType: z.string().trim().nullable().optional(),
    bedrooms: z.coerce.number().finite().nullable().optional(),
    bathrooms: z.coerce.number().finite().nullable().optional(),
    beds: z.coerce.number().finite().nullable().optional(),
    maxGuests: z.coerce.number().finite().nullable().optional(),
    amenities: z.array(z.string().trim()).max(25).optional(),
    sourceSummary: z
      .string()
      .trim()
      .transform((s) => s.slice(0, 180))
      .nullable()
      .optional(),
    confidence: z.enum(["HIGH", "MEDIUM", "LOW"]).optional(),
  })
  .nullable()
  .optional();

const discoveredPhotoCandidateSchema = z.object({
  url: z.string().trim().min(8).max(2000),
  sourceLabel: z
    .string()
    .trim()
    .transform((s) => s.slice(0, 60))
    .nullable()
    .optional(),
  caption: z
    .string()
    .trim()
    .transform((s) => s.slice(0, 140))
    .nullable()
    .optional(),
});

const aiCopyResponseSchema = z.object({
  nearbyHighlights: z
    .array(
      z
        .string()
        .trim()
        .min(2)
        .transform((s) => s.slice(0, 110))
    )
    .transform((arr) => arr.slice(0, 8))
    .optional(),
  detectedPropertyDetails: detectedPropertyDetailsSchema,
  photoUrls: z
    .array(
      z.union([
        z.string().trim().min(8).max(2000),
        discoveredPhotoCandidateSchema,
      ])
    )
    .transform((arr) => arr.slice(0, 12))
    .optional(),
  listingPageUrls: z
    .array(z.string().trim().min(8).max(2000))
    .transform((arr) => arr.slice(0, 6))
    .optional(),
  headlines: z
    .array(
      z.object({
        style: z.enum([
          "WARM_WELCOMING",
          "LUXURY_BOUTIQUE",
          "ADVENTURE_LOCAL",
          "SHORT_PUNCHY",
        ]),
        text: z
          .string()
          .trim()
          .min(5)
          .transform((s) => s.slice(0, 150)),
      })
    )
    .min(1)
    .transform((arr) => arr.slice(0, 4)),
  descriptions: z
    .array(
      z.object({
        style: z.enum([
          "WARM_WELCOMING",
          "LUXURY_BOUTIQUE",
          "ADVENTURE_LOCAL",
          "SHORT_PUNCHY",
        ]),
        summary: z
          .string()
          .trim()
          .min(5)
          .transform((s) => s.slice(0, 180))
          .optional(),
        html: z
          .string()
          .trim()
          .min(30)
          .transform((s) => s.slice(0, 5000)),
      })
    )
    .min(1)
    .transform((arr) => arr.slice(0, 4)),
});

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function selectTargetStyles(preferred?: CopyStyleId | "ALL" | null): CopyStyleId[] {
  if (!preferred || preferred === "ALL") {
    return ["WARM_WELCOMING", "LUXURY_BOUTIQUE", "ADVENTURE_LOCAL"];
  }
  const rest = ALL_COPY_STYLES.filter((s) => s !== preferred).slice(0, 2);
  return [preferred, ...rest];
}

function buildAmenityNames(amenities: string[] = []): string[] {
  return amenities
    .map((id) => AMENITY_LABELS[id] ?? id.replace(/_/g, " "))
    .filter(Boolean);
}

export function generateListingCopyFallback(
  input: GenerateListingCopyInput
): GenerateListingCopyResult {
  const styles = selectTargetStyles(input.preferredStyle);
  const city = input.city?.trim() || "Your Destination";
  const state = input.stateProvince?.trim() || "";
  const locationLabel = state ? `${city}, ${state}` : city;
  const propNoun = PROPERTY_TYPE_LABELS[input.propertyType ?? "entire_home"] ?? "home";
  const amenityNames = buildAmenityNames(input.amenities);
  const topAmenities = amenityNames.slice(0, 4);
  const suggestedExp = suggestExperiencesForProperty({
    city: input.city ?? null,
    stateProvince: input.stateProvince ?? null,
    propertyType: input.propertyType ?? null,
    amenities: input.amenities ?? [],
  });
  const nearbyHighlights = suggestedExp.slice(0, 4).map((s) => s.name);

  const roomLine = [
    input.bedrooms ? `${input.bedrooms}-bedroom` : null,
    input.bathrooms ? `${input.bathrooms}-bath` : null,
    input.maxGuests ? `sleeps ${input.maxGuests}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const extraNoteClean = input.extraNotes?.trim() || "";

  const headlineMap: Record<CopyStyleId, string> = {
    WARM_WELCOMING: `Inviting ${city} ${propNoun.charAt(0).toUpperCase() + propNoun.slice(1)}${
      topAmenities[0] ? ` with ${topAmenities[0]}` : ""
    } — Gather & Unwind`,
    LUXURY_BOUTIQUE: `Elevated ${locationLabel} Retreat${
      topAmenities[0] ? ` · Private ${topAmenities[0]}` : ""
    } & Designer Comfort`,
    ADVENTURE_LOCAL: `${city} Basecamp Near ${
      nearbyHighlights[0] ?? "Top Local Attractions"
    }${input.maxGuests ? ` · Sleeps ${input.maxGuests}` : ""}`,
    SHORT_PUNCHY: `Modern ${city} ${propNoun.charAt(0).toUpperCase() + propNoun.slice(1)}${
      roomLine ? ` · ${roomLine}` : ""
    }`,
  };

  const makeListHtml = (items: string[]) =>
    items.length > 0
      ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : "";

  const descMap: Record<CopyStyleId, { summary: string; html: string }> = {
    WARM_WELCOMING: {
      summary: "Cozy, hospitable tone ideal for families and group getaways.",
      html: [
        `<h2>Welcome to your home away from home in ${escapeHtml(locationLabel)}</h2>`,
        `<p>Settle in and relax at this inviting ${escapeHtml(propNoun)}${
          roomLine ? ` (${escapeHtml(roomLine)})` : ""
        } designed for effortless stays with family and friends. ${
          extraNoteClean ? `${escapeHtml(extraNoteClean)} ` : ""
        }Whether you are starting your morning slowly or returning from a full day exploring ${escapeHtml(
          city
        )}, every space feels comfortable and welcoming.</p>`,
        `<h3>What Guests Love</h3>`,
        makeListHtml([
          ...(topAmenities.length > 0
            ? [`Featured amenities: ${topAmenities.join(", ")}`]
            : ["Thoughtfully prepared living spaces for relaxing stays"]),
          ...(nearbyHighlights.length > 0
            ? [`Close to ${nearbyHighlights.slice(0, 3).join(", ")}`]
            : [`Convenient access to ${locationLabel} dining and sights`]),
        ]),
      ].join(""),
    },
    LUXURY_BOUTIQUE: {
      summary: "Refined, resort-inspired copy emphasizing comfort and style.",
      html: [
        `<h2>A curated ${escapeHtml(locationLabel)} sanctuary</h2>`,
        `<p>Experience elevated comfort in this thoughtfully appointed ${escapeHtml(propNoun)}${
          roomLine ? ` offering ${escapeHtml(roomLine)}` : ""
        }. ${
          extraNoteClean ? `${escapeHtml(extraNoteClean)} ` : ""
        }From unhurried mornings to golden-hour evenings, every detail is crafted for a memorable, boutique-style stay in ${escapeHtml(
          city
        )}.</p>`,
        `<h3>Signature Highlights</h3>`,
        makeListHtml([
          ...(amenityNames.length > 0
            ? amenityNames.slice(0, 5)
            : ["Refined interiors and relaxing private outdoor space"]),
          `Ideally positioned for ${escapeHtml(
            nearbyHighlights.slice(0, 2).join(" & ") || `${city} dining and leisure`
          )}`,
        ]),
      ].join(""),
    },
    ADVENTURE_LOCAL: {
      summary: "Destination-forward copy spotlighting nearby attractions & experiences.",
      html: [
        `<h2>Explore the best of ${escapeHtml(locationLabel)} right outside your door</h2>`,
        `<p>Make this ${escapeHtml(propNoun)} your launchpad for discovering ${escapeHtml(
          city
        )} — from ${escapeHtml(
          nearbyHighlights.slice(0, 3).join(", ") || "scenic trails, local dining, and culture"
        )} to hidden neighborhood favorites. ${
          extraNoteClean ? `${escapeHtml(extraNoteClean)} ` : ""
        }After a day of adventure, come back to unwind in comfort${
          roomLine ? ` (${escapeHtml(roomLine)})` : ""
        }.</p>`,
        `<h3>Home &amp; Area Perks</h3>`,
        makeListHtml([
          ...(nearbyHighlights.slice(0, 3).map((h) => `Easy access to ${h}`)),
          ...(topAmenities.length > 0 ? [`On-site comforts: ${topAmenities.join(", ")}`] : []),
        ]),
      ].join(""),
    },
    SHORT_PUNCHY: {
      summary: "Clean, scannable layout for travelers who want key facts fast.",
      html: [
        `<h2>${escapeHtml(locationLabel)} ${escapeHtml(
          propNoun.charAt(0).toUpperCase() + propNoun.slice(1)
        )}</h2>`,
        `<p>Modern, comfortable ${escapeHtml(propNoun)} in ${escapeHtml(locationLabel)}${
          roomLine ? ` — ${escapeHtml(roomLine)}` : ""
        }. ${
          extraNoteClean
            ? escapeHtml(extraNoteClean)
            : `Great location near ${escapeHtml(
                nearbyHighlights.slice(0, 2).join(" and ") || "local favorites"
              )}.`
        }</p>`,
        `<h3>At a Glance</h3>`,
        makeListHtml([
          ...(roomLine ? [roomLine] : []),
          ...(topAmenities.length > 0 ? topAmenities : ["Move-in ready vacation comfort"]),
          ...(nearbyHighlights[0] ? [`Near ${nearbyHighlights[0]}`] : []),
        ]),
      ].join(""),
    },
  };

  return {
    headlines: styles.map((style) => ({
      style,
      styleLabel: COPY_STYLE_LABELS[style],
      text: headlineMap[style].slice(0, 150),
    })),
    descriptions: styles.map((style) => ({
      style,
      styleLabel: COPY_STYLE_LABELS[style],
      summary: descMap[style].summary,
      html: sanitizeGeneratedHtml(descMap[style].html),
    })),
    nearbyHighlights,
    extractionMode: "FALLBACK",
  };
}

function sanitizeDetectedPropertyDetails(
  raw: z.infer<typeof detectedPropertyDetailsSchema>,
  webGrounded: boolean
): DetectedPropertyDetails | null {
  if (!raw || typeof raw !== "object") return null;

  const rawType = typeof raw.propertyType === "string" ? raw.propertyType.toLowerCase().trim() : null;
  const propertyType =
    rawType && VALID_PROPERTY_TYPES.has(rawType)
      ? (rawType as DetectedPropertyDetails["propertyType"])
      : null;

  const bedrooms =
    typeof raw.bedrooms === "number" && Number.isFinite(raw.bedrooms) && raw.bedrooms >= 0 && raw.bedrooms <= 20
      ? Math.round(raw.bedrooms)
      : null;
  const bathrooms =
    typeof raw.bathrooms === "number" && Number.isFinite(raw.bathrooms) && raw.bathrooms >= 0.5 && raw.bathrooms <= 20
      ? Math.round(raw.bathrooms * 2) / 2
      : null;
  const beds =
    typeof raw.beds === "number" && Number.isFinite(raw.beds) && raw.beds >= 1 && raw.beds <= 30
      ? Math.round(raw.beds)
      : bedrooms !== null && bedrooms >= 1
        ? bedrooms
        : null;
  const maxGuests =
    typeof raw.maxGuests === "number" && Number.isFinite(raw.maxGuests) && raw.maxGuests >= 1 && raw.maxGuests <= 30
      ? Math.round(raw.maxGuests)
      : bedrooms !== null && bedrooms >= 1
        ? Math.min(30, bedrooms * 2)
        : null;

  const amenities = Array.isArray(raw.amenities)
    ? Array.from(
        new Set(
          raw.amenities
            .map((a) => a.toLowerCase().trim().replace(/[\s-]+/g, "_"))
            .filter((a) => VALID_AMENITY_SET.has(a))
        )
      )
    : [];

  if (
    propertyType === null &&
    bedrooms === null &&
    bathrooms === null &&
    beds === null &&
    maxGuests === null &&
    amenities.length === 0
  ) {
    return null;
  }

  return {
    propertyType,
    bedrooms,
    bathrooms,
    beds,
    maxGuests,
    amenities,
    sourceSummary:
      typeof raw.sourceSummary === "string" && raw.sourceSummary.trim()
        ? raw.sourceSummary.trim().slice(0, 180)
        : null,
    webGrounded,
    confidence: raw.confidence ?? (webGrounded ? "HIGH" : "MEDIUM"),
  };
}

export function extractUnitDesignator(
  addressLine1?: string | null
): { raw: string; number: string } | null {
  const trimmed = addressLine1?.trim();
  if (!trimmed) return null;
  const match =
    /(?:^|[\s,])(?:#\s*([A-Za-z0-9-]+)|\b(?:unit|apt|apartment|suite|ste|condo|lot|room|rm)\s*\.?\s*#?\s*([A-Za-z0-9-]+))\b/i.exec(
      trimmed
    );
  if (!match) return null;
  const num = (match[1] ?? match[2] ?? "").trim();
  if (!num) return null;
  return {
    raw: match[0].replace(/^[\s,]+/, "").trim(),
    number: num,
  };
}

const SKIPPED_IMAGE_URL_PATTERN =
  /(?:logo|favicon|sprite|avatar|badge|icon|placeholder|blank|pixel|1x1|tracking|staticmap|maptile|maps\.gstatic|\.svg(?:$|\?))/i;

const KNOWN_PROPERTY_PHOTO_CDN_PATTERN =
  /(?:photos\.zillowstatic\.com|ssl\.cdn-redfin\.com|ap\.rdcpix\.com|images\.homes\.com|a0\.muscache\.com|media\.vrbo\.com|images\.trvl-media\.com|photos\.listhub\.net|imagecdn\.|cloudfront\.net|storage\.googleapis\.com)/i;

const IMAGE_EXT_PATTERN = /\.(?:jpe?g|png|webp|avif)(?:$|\?)/i;

function extractCandidateImageUrlsFromHtml(html: string): string[] {
  const candidates = new Set<string>();
  const addCandidate = (rawUrl: string | undefined) => {
    if (!rawUrl || candidates.size >= 16) return;
    const cleaned = rawUrl.replace(/&amp;/g, "&").trim();
    if (!cleaned) return;
    const checked = validateSafePhotoImportUrl(cleaned);
    if (checked.valid && !SKIPPED_IMAGE_URL_PATTERN.test(checked.normalized)) {
      candidates.add(checked.normalized);
    }
  };

  // 1. JSON-LD image / photo fields
  const jsonLdRegex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = jsonLdRegex.exec(html)) !== null && candidates.size < 16) {
    const raw = m[1]?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const visit = (val: unknown) => {
        if (!val || candidates.size >= 16) return;
        if (typeof val === "string") {
          addCandidate(val);
          return;
        }
        if (Array.isArray(val)) {
          for (const item of val) visit(item);
          return;
        }
        if (typeof val === "object") {
          const obj = val as Record<string, unknown>;
          if (obj.image) visit(obj.image);
          if (obj.photo) visit(obj.photo);
          if (typeof obj.contentUrl === "string") visit(obj.contentUrl);
          if (Array.isArray(obj["@graph"])) visit(obj["@graph"]);
        }
      };
      visit(parsed);
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  // 2. og:image / twitter:image meta tags
  const metaPatterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/gi,
  ];
  for (const re of metaPatterns) {
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(html)) !== null && candidates.size < 16) {
      addCandidate(mm[1]);
    }
  }

  // 3. Direct <img> gallery tags pointing to known property CDNs or high-res image extensions
  const imgRegex = /<img[^>]+(?:data-src|src)=["'](https?:\/\/[^"']+)["']/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRegex.exec(html)) !== null && candidates.size < 16) {
    const rawUrl = im[1]?.replace(/&amp;/g, "&").trim();
    if (!rawUrl) continue;
    if (KNOWN_PROPERTY_PHOTO_CDN_PATTERN.test(rawUrl) || IMAGE_EXT_PATTERN.test(rawUrl)) {
      addCandidate(rawUrl);
    }
  }

  return Array.from(candidates);
}

const VERIFIED_IMAGE_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];

function isSupportedImageContentType(rawHeader: string | null): boolean {
  if (!rawHeader) return false;
  const ct = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return VERIFIED_IMAGE_CONTENT_TYPES.includes(ct);
}

export async function verifyCandidateImageUrl(
  candidateUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const checked = validateSafePhotoImportUrl(candidateUrl);
  if (!checked.valid || SKIPPED_IMAGE_URL_PATTERN.test(checked.normalized)) {
    return false;
  }

  const imageHeaders = {
    Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
  };

  // 1. Try lightweight HEAD first
  try {
    const headRes = await fetchImpl(checked.normalized, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(2500),
      headers: imageHeaders,
    });
    if (headRes.ok && isSupportedImageContentType(headRes.headers.get("content-type"))) {
      const lenHeader = headRes.headers.get("content-length");
      const len = lenHeader ? Number(lenHeader) : null;
      if (len === null || Number.isNaN(len) || len >= 3000) {
        return true;
      }
      return false;
    }
    // If explicitly 404/410, no need to retry with GET
    if (headRes.status === 404 || headRes.status === 410) {
      return false;
    }
  } catch {
    // Fall through to ranged GET fallback
  }

  // 2. Fallback: many real estate / rental CDNs reject HEAD (403/405) while allowing GET
  try {
    const getRes = await fetchImpl(checked.normalized, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(3500),
      headers: {
        ...imageHeaders,
        Range: "bytes=0-4095",
      },
    });
    if (!getRes.ok && getRes.status !== 206) return false;
    if (!isSupportedImageContentType(getRes.headers.get("content-type"))) return false;
    const lenHeader = getRes.headers.get("content-length");
    const len = lenHeader ? Number(lenHeader) : null;
    if (len !== null && !Number.isNaN(len) && len < 100) return false;
    return true;
  } catch {
    return false;
  }
}

function formatPhotoSourceLabel(pageUrl: string, fallbackTitle?: string): string {
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./i, "").toLowerCase();
    if (host.includes("airbnb") || host.includes("muscache")) return "Airbnb";
    if (host.includes("vrbo") || host.includes("homeaway") || host.includes("trvl-media")) {
      return "Vrbo";
    }
    if (host.includes("zillow")) return "Zillow";
    if (host.includes("redfin")) return "Redfin";
    if (host.includes("realtor") || host.includes("rdcpix")) return "Realtor.com";
    if (host.includes("homes.com")) return "Homes.com";
    if (host && !host.includes("vertexaisearch")) return host;
  } catch {
    // Fallback below
  }
  return fallbackTitle?.trim().slice(0, 40) || "Public Listing";
}

export async function verifyGeminiPhotoCandidates(
  rawCandidates: Array<
    string | { url: string; sourceLabel?: string | null | undefined; caption?: string | null | undefined }
  >,
  fetchImpl: typeof fetch = fetch
): Promise<DiscoveredPropertyPhoto[]> {
  if (!Array.isArray(rawCandidates) || rawCandidates.length === 0) return [];

  const deduped: Array<{ url: string; sourceLabel: string; caption?: string }> = [];
  const seen = new Set<string>();

  for (const entry of rawCandidates) {
    const rawUrl = typeof entry === "string" ? entry : entry.url;
    const checked = validateSafePhotoImportUrl(rawUrl);
    if (!checked.valid || SKIPPED_IMAGE_URL_PATTERN.test(checked.normalized)) continue;
    if (seen.has(checked.normalized)) continue;
    seen.add(checked.normalized);
    const label =
      (typeof entry !== "string" && entry.sourceLabel?.trim()) ||
      formatPhotoSourceLabel(checked.normalized);
    const caption = typeof entry !== "string" ? entry.caption?.trim() || undefined : undefined;
    deduped.push({
      url: checked.normalized,
      sourceLabel: label,
      ...(caption ? { caption } : {}),
    });
    if (deduped.length >= 14) break;
  }

  const verified: DiscoveredPropertyPhoto[] = [];
  await Promise.all(
    deduped.map(async (cand) => {
      const ok = await verifyCandidateImageUrl(cand.url, fetchImpl);
      if (ok) {
        verified.push({
          url: cand.url,
          previewUrl: cand.url,
          sourceLabel: cand.sourceLabel,
          sourceType: "WEB_LISTING",
          ...(cand.caption ? { caption: cand.caption } : {}),
        });
      }
    })
  );

  return verified.slice(0, MAX_DISCOVERED_PROPERTY_PHOTOS);
}

export async function discoverWebPhotosFromGroundingChunks(
  groundingChunks: unknown[],
  fetchImpl: typeof fetch = fetch,
  extraPageUrls: string[] = []
): Promise<DiscoveredPropertyPhoto[]> {
  const pageTargets: Array<{ uri: string; title: string }> = [];
  const seenUris = new Set<string>();

  const addPageTarget = (rawUri: string, title = "") => {
    const uri = rawUri.trim();
    if (!uri || seenUris.has(uri) || pageTargets.length >= 6) return;
    const safeCheck = validateSafePhotoImportUrl(uri);
    if (!safeCheck.valid) return;
    seenUris.add(safeCheck.normalized);
    pageTargets.push({ uri: safeCheck.normalized, title });
  };

  if (Array.isArray(groundingChunks)) {
    for (const chunk of groundingChunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
      if (typeof web?.uri === "string") {
        addPageTarget(web.uri, web?.title ?? "");
      }
    }
  }
  for (const extraUrl of extraPageUrls) {
    if (typeof extraUrl === "string") addPageTarget(extraUrl);
  }

  if (pageTargets.length === 0) return [];

  const rawCandidates: Array<{ url: string; sourceLabel: string }> = [];
  const seenImgUrls = new Set<string>();

  await Promise.all(
    pageTargets.map(async (target) => {
      try {
        const res = await fetchImpl(target.uri, {
          method: "GET",
          redirect: "follow",
          signal: AbortSignal.timeout(3500),
          headers: {
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
          },
        });
        if (!res.ok) return;
        const finalUrl = res.url || target.uri;
        if (!validateSafePhotoImportUrl(finalUrl).valid) return;
        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
          return;
        }
        const html = (await res.text()).slice(0, 600_000);
        if (isBotBlockedHtml(html)) return;

        const label = formatPhotoSourceLabel(finalUrl, target.title);
        for (const imgUrl of extractCandidateImageUrlsFromHtml(html)) {
          if (seenImgUrls.has(imgUrl)) continue;
          seenImgUrls.add(imgUrl);
          rawCandidates.push({ url: imgUrl, sourceLabel: label });
          if (rawCandidates.length >= 16) break;
        }
      } catch {
        // Respect timeouts/blocks silently
      }
    })
  );

  if (rawCandidates.length === 0) return [];

  const verified: DiscoveredPropertyPhoto[] = [];
  await Promise.all(
    rawCandidates.slice(0, 14).map(async (cand) => {
      const ok = await verifyCandidateImageUrl(cand.url, fetchImpl);
      if (ok) {
        verified.push({
          url: cand.url,
          previewUrl: cand.url,
          sourceLabel: cand.sourceLabel,
          sourceType: "WEB_LISTING",
        });
      }
    })
  );

  return verified.slice(0, MAX_DISCOVERED_PROPERTY_PHOTOS);
}

export async function fetchGoogleStreetViewPhotoForAddress(
  params: {
    addressLine1?: string | null | undefined;
    city?: string | null | undefined;
    stateProvince?: string | null | undefined;
    postalCode?: string | null | undefined;
    countryCode?: string | null | undefined;
  },
  fetchImpl: typeof fetch = fetch,
  apiKey: string | undefined = env.GOOGLE_MAPS_API_KEY
): Promise<DiscoveredPropertyPhoto | null> {
  if (!apiKey) return null;
  const rawStreet = params.addressLine1?.trim();
  if (!rawStreet) return null;

  // Strip trailing unit designator (e.g. "#13", "Unit 4B") so Street View pins the building accurately
  const unitInfo = extractUnitDesignator(rawStreet);
  const streetForLookup = unitInfo
    ? rawStreet.replace(unitInfo.raw, "").replace(/,\s*$/, "").trim() || rawStreet
    : rawStreet;

  const locationQuery = [
    streetForLookup,
    params.city?.trim(),
    params.stateProvince?.trim(),
    params.postalCode?.trim(),
    params.countryCode?.trim() || "US",
  ]
    .filter(Boolean)
    .join(", ");

  if (locationQuery.length < 6) return null;

  try {
    const metaUrl = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${encodeURIComponent(
      locationQuery
    )}&source=outdoor&key=${encodeURIComponent(apiKey)}`;
    const metaRes = await fetchImpl(metaUrl, {
      method: "GET",
      signal: AbortSignal.timeout(3000),
    });
    if (!metaRes.ok) return null;
    const metaJson = (await metaRes.json()) as { status?: string };
    if (metaJson.status !== "OK") return null;

    const imgUrl = `https://maps.googleapis.com/maps/api/streetview?size=640x400&location=${encodeURIComponent(
      locationQuery
    )}&source=outdoor&return_error_code=true&key=${encodeURIComponent(apiKey)}`;
    const imgRes = await fetchImpl(imgUrl, {
      method: "GET",
      signal: AbortSignal.timeout(4000),
    });
    if (!imgRes.ok) return null;
    const ct = (imgRes.headers.get("content-type") ?? "image/jpeg").split(";")[0]?.trim() || "image/jpeg";
    if (!ct.startsWith("image/")) return null;
    const buf = Buffer.from(await imgRes.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 2 * 1024 * 1024) return null;

    return {
      url: `streetview://${encodeURIComponent(locationQuery)}`,
      previewUrl: `data:${ct};base64,${buf.toString("base64")}`,
      sourceLabel: "Google Street View (Exterior)",
      sourceType: "STREET_VIEW",
      caption: "Property exterior view",
    };
  } catch {
    return null;
  }
}

export async function generateListingCopy(
  input: GenerateListingCopyInput,
  generateContent?: typeof ai.models.generateContent,
  fetchImpl: typeof fetch = fetch
): Promise<GenerateListingCopyResult> {
  const styles = selectTargetStyles(input.preferredStyle);
  const amenityNames = buildAmenityNames(input.amenities);
  const suggestedExp = suggestExperiencesForProperty({
    city: input.city ?? null,
    stateProvince: input.stateProvince ?? null,
    propertyType: input.propertyType ?? null,
    amenities: input.amenities ?? [],
  });

  const addressContext = [
    input.addressLine1?.trim(),
    input.city?.trim(),
    input.stateProvince?.trim(),
    input.postalCode?.trim(),
    input.countryCode?.trim() || "US",
  ]
    .filter(Boolean)
    .join(", ");

  const hasStreetAddress = Boolean(input.addressLine1?.trim());
  const unitDesignator = extractUnitDesignator(input.addressLine1);
  const allowedAmenityIds = Object.keys(AMENITY_LABELS).join(", ");
  const hasHostCapacity =
    input.bedrooms != null ||
    input.bathrooms != null ||
    input.beds != null ||
    input.maxGuests != null;

  const capacityPromptLine = hasHostCapacity
    ? `- Capacity provided by host: max ${input.maxGuests ?? "unspecified"} guests, ${input.bedrooms ?? "unspecified"} bedrooms, ${input.beds ?? "unspecified"} beds, ${input.bathrooms ?? "unspecified"} bathrooms`
    : `- Capacity provided by host: NOT YET ENTERED BY HOST (do NOT assume 2 bedrooms or 2 bathrooms — determine strictly from verified online records for this exact address/unit, or return null if unverified)`;

  const unitMatchingRule = unitDesignator
    ? `   - EXACT UNIT MATCHING RULE (CRITICAL): The street address specifies unit "${unitDesignator.raw}" (also written "#${unitDesignator.number}", "Unit ${unitDesignator.number}", "Apt ${unitDesignator.number}"). Multi-unit condo buildings frequently contain mixed floor plans (for example, both 1BR/1BA and 2BR/2BA units at the same street address). Search explicitly for "${unitDesignator.raw}" and "Unit ${unitDesignator.number}" on Redfin, Zillow, Realtor.com, Homes.com, county tax records, and vacation rental listings. NEVER copy bedroom/bathroom counts from a different unit in the same building or a building average. If search results only show other units and do NOT confirm "${unitDesignator.raw}" / "Unit ${unitDesignator.number}", set bedrooms and bathrooms to null and confidence to "LOW".`
    : `   - Verify bedrooms, bathrooms, and property type for this exact street address—do not guess or copy specs from neighboring addresses.`;

  const prompt = [
    `You are an expert vacation rental copywriter and property researcher creating listing headlines, rich-text descriptions, and verified property capacity/amenity details for a host.`,
    `Property context:`,
    `- Address/Location: ${addressContext}`,
    `- Property type provided by host: ${input.propertyType || "not yet specified"}`,
    capacityPromptLine,
    `- Amenities provided by host: ${amenityNames.length > 0 ? amenityNames.join(", ") : "not yet selected"}`,
    `- Regional vacation experiences: ${suggestedExp.slice(0, 5).map((e) => e.name).join(", ")}`,
    ...(input.currentTitle ? [`- Existing headline (for reference): ${input.currentTitle}`] : []),
    ...(input.extraNotes?.trim() ? [`- Host notes: ${input.extraNotes.trim().slice(0, 500)}`] : []),
    ``,
    `Task:`,
    hasStreetAddress
      ? [
          `1. Use Google Search to look up "${addressContext}" on public real estate sites (Redfin, Zillow, Realtor.com, Homes.com, county assessor), HOA/resort directories, and public vacation rental pages (Airbnb, Vrbo, property management sites). Extract verified propertyType (one of: entire_home, cabin, condo, private_room, villa), bedrooms, bathrooms, beds, maxGuests (use verified sleep capacity if listed online, otherwise estimate realistically from verified bedrooms — e.g. 1BR condo typically sleeps 2-4), and ONLY verified amenities from this exact allowed ID list: [${allowedAmenityIds}]. Do NOT guess uncommon amenities like ev_charger or pet_friendly unless confirmed online or provided by the host. Include a concise sourceSummary (e.g. "${unitDesignator ? `Redfin & Zillow (Unit ${unitDesignator.number})` : "Redfin & Zillow"}").`,
          unitMatchingRule,
        ].join("\n")
      : `1. Only a city/region was provided (no exact street address), so set detectedPropertyDetails to null unless clear details were provided in Host notes.`,
    `2. Identify 3-6 real, notable nearby attractions, landmarks, outdoor areas, dining districts, or neighborhood highlights near "${addressContext}" (NEVER reveal the host's exact street number or unit number in the public copy; refer only to the neighborhood, resort/community, city, and nearby attractions).`,
    `3. Generate 3 distinct headline options (max 140 chars each) — one for EACH of these exact styles: ${styles.join(", ")}.`,
    `4. Generate 3 distinct rich-text HTML description options (using ONLY <h2>, <h3>, <p>, <ul>, <li>, <strong> tags; 120-260 words each) — one for EACH of these exact styles: ${styles.join(", ")}.`,
    `   - Style guide:`,
    `     * WARM_WELCOMING: inviting, family/friends hospitality, cozy atmosphere.`,
    `     * LUXURY_BOUTIQUE: refined, elevated design, resort-like relaxation.`,
    `     * ADVENTURE_LOCAL: energetic, destination-forward spotlighting nearby attractions, trails, beaches, golf, dining, and local experiences.`,
    `     * SHORT_PUNCHY: crisp, modern, scannable paragraphs & bullet points.`,
    `5. Use the verified detectedPropertyDetails from Step 1 (NOT unverified guesses) when mentioning bedroom/bathroom count or property type in headlines and descriptions; if exact bedroom/bathroom count could not be verified and was not entered by the host, omit specific bedroom/bathroom numbers from the copy rather than guessing.`,
    ...(hasStreetAddress
      ? [
          `6. PHOTO DISCOVERY: From your Google Search results for "${addressContext}", collect up to ${MAX_DISCOVERED_PROPERTY_PHOTOS} real, direct public HTTPS image URLs (JPEG/PNG/WebP/AVIF from real estate listings, resort/HOA pages, property managers, Airbnb, Vrbo, Redfin, Zillow, Realtor.com, Homes.com) into "photoUrls" (each as {"url":"https://...","sourceLabel":"Redfin","caption":"Exterior view"}), AND up to 5 public listing/resort webpage URLs for this exact property into "listingPageUrls". ONLY include exact URLs actually observed in Google Search results — NEVER guess, invent, or construct image URLs, and exclude site logos, icons, avatars, or map tiles. If none are found, return empty arrays [].`,
        ]
      : []),
    `${hasStreetAddress ? "7" : "6"}. Return ONLY valid JSON matching:`,
    `{"nearbyHighlights":["..."],"detectedPropertyDetails":{"propertyType":"condo","bedrooms":1,"bathrooms":1,"beds":2,"maxGuests":4,"amenities":["wifi","pool","kitchen","ac","free_parking"],"sourceSummary":"Redfin & Zillow","confidence":"HIGH"},"photoUrls":[{"url":"https://...","sourceLabel":"Redfin","caption":"Exterior view"}],"listingPageUrls":["https://..."],"headlines":[{"style":"WARM_WELCOMING","text":"..."}],"descriptions":[{"style":"WARM_WELCOMING","summary":"One-sentence tone summary","html":"<h2>...</h2><p>...</p><ul><li>...</li></ul>"}]}`,
  ].join("\n");

  try {
    const callGenerate =
      generateContent ?? ai.models.generateContent.bind(ai.models);

    let response: Awaited<ReturnType<typeof ai.models.generateContent>>;
    let usedSearchTool = false;

    if (hasStreetAddress) {
      try {
        response = await callGenerate({
          model: GEMINI_CHAT_MODEL,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            responseMimeType: "application/json",
            temperature: 0.2,
            thinkingConfig: { thinkingBudget: 512 },
          },
        });
        usedSearchTool = true;
      } catch (searchErr) {
        console.warn("Google Search grounded listing copy failed; retrying without search:", searchErr);
        response = await callGenerate({
          model: GEMINI_CHAT_MODEL,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            temperature: 0.4,
            thinkingConfig: { thinkingBudget: 0 },
          },
        });
      }
    } else {
      response = await callGenerate({
        model: GEMINI_CHAT_MODEL,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.5,
          thinkingConfig: { thinkingBudget: 0 },
        },
      });
    }

    const meta = (response as any)?.candidates?.[0]?.groundingMetadata;
    const webGrounded =
      usedSearchTool &&
      ((Array.isArray(meta?.groundingChunks) && meta.groundingChunks.length > 0) ||
        (Array.isArray(meta?.webSearchQueries) && meta.webSearchQueries.length > 0));

    const rawJson = (response.text ?? "")
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = aiCopyResponseSchema.parse(JSON.parse(rawJson));
    const detectedPropertyDetails = sanitizeDetectedPropertyDetails(
      parsed.detectedPropertyDetails,
      webGrounded
    );

    // Run Gemini-found photo URL verification, grounded/listing page extraction, and Google Street View in parallel
    const [geminiPhotos, webPhotos, streetViewPhoto] = hasStreetAddress
      ? await Promise.all([
          verifyGeminiPhotoCandidates(parsed.photoUrls ?? [], fetchImpl).catch(() => []),
          discoverWebPhotosFromGroundingChunks(
            Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : [],
            fetchImpl,
            parsed.listingPageUrls ?? []
          ).catch(() => []),
          fetchGoogleStreetViewPhotoForAddress(input, fetchImpl).catch(() => null),
        ])
      : [[], [], null];

    const mergedPhotos: DiscoveredPropertyPhoto[] = [];
    const seenPhotoUrls = new Set<string>();
    for (const p of [
      ...(streetViewPhoto ? [streetViewPhoto] : []),
      ...geminiPhotos,
      ...webPhotos,
    ]) {
      if (seenPhotoUrls.has(p.url)) continue;
      seenPhotoUrls.add(p.url);
      mergedPhotos.push(p);
      if (mergedPhotos.length >= MAX_DISCOVERED_PROPERTY_PHOTOS) break;
    }
    const discoveredPhotos = mergedPhotos;

    return {
      headlines: parsed.headlines.map((h) => ({
        style: h.style,
        styleLabel: COPY_STYLE_LABELS[h.style],
        text: h.text.slice(0, 150),
      })),
      descriptions: parsed.descriptions.map((d) => ({
        style: d.style,
        styleLabel: COPY_STYLE_LABELS[d.style],
        summary: d.summary ?? `${COPY_STYLE_LABELS[d.style]} listing description`,
        html: sanitizeGeneratedHtml(d.html),
      })),
      nearbyHighlights:
        parsed.nearbyHighlights && parsed.nearbyHighlights.length > 0
          ? parsed.nearbyHighlights
          : suggestedExp.slice(0, 4).map((s) => s.name),
      ...(detectedPropertyDetails ? { detectedPropertyDetails } : {}),
      discoveredPhotos,
      streetViewConfigured: Boolean(env.GOOGLE_MAPS_API_KEY),
      webGrounded,
      extractionMode: "AI",
    };
  } catch (err) {
    console.warn("AI listing copy generation failed; using fallback generator:", err);
    const fallback = generateListingCopyFallback(input);
    const streetViewPhoto = hasStreetAddress
      ? await fetchGoogleStreetViewPhotoForAddress(input, fetchImpl).catch(() => null)
      : null;
    return {
      ...fallback,
      discoveredPhotos: streetViewPhoto ? [streetViewPhoto] : [],
      streetViewConfigured: Boolean(env.GOOGLE_MAPS_API_KEY),
    };
  }
}
