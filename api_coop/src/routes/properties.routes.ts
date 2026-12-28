import { timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  bookings,
  properties,
  propertyPhotos,
  propertyPhotoSeasons,
  propertyCalendarBlocks,
  propertyDateRestrictions,
  propertyJournalHighlights,
  propertyRateOverrides,
  propertyTaxRules,
  tripJournals,
  users,
} from "../db/schema.js";
import {
  optionalAuth,
  requireAuth,
  requireRole,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { isTestFakePayoutEnabled } from "../lib/test-payouts.js";
import { validate } from "../middleware/validate.js";
import sanitizeHtml from "sanitize-html";
import {
  mergeAndDedupeListings,
  normalizeAddressKey,
  parseDestinationInput,
  type FederatedSearchListing,
  type SearchQueryFilters,
  type SearchSortOrder,
} from "../services/search-federation.js";
import {
  geocodeLocation,
  lookupAddressDetails,
  suggestStreetAddresses,
  type GeocodedLocation,
} from "../services/geocoding.js";
import { getConfiguredExternalProviders } from "../services/providers/index.js";
import {
  applyAiPriceAdjustment,
  PRICING_STRATEGIES,
  PRICING_STRATEGY_OPTIONS,
  resolveHostDefaultPricingStrategy,
  sanitizeWeekendDays,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsSeasonalOverrides,
  strategySupportsWeekendRates,
  suggestPricingStrategyWithAi,
} from "../services/pricing-strategy.service.js";
import { refreshDueAiSeasonalRates } from "../services/ai-seasonal-refresh.service.js";
import {
  bedConfigurationItemSchema,
  summarizeBedConfigurations,
} from "../services/bed-configurations.service.js";
import {
  findActivePhotoSeason,
  resolveSeasonalCoverPhotoUrl,
  resolveSeasonalPhotos,
} from "../services/seasonal-photos.service.js";
import { expandInclusiveDateRange } from "../services/date-restrictions.service.js";
import {
  runAiPricingAgentEstimate,
  runAiSeasonPricingAgent,
} from "../services/ai-pricing-agent.service.js";
import { recordSearchDemandImpression } from "../services/search-demand.service.js";
import {
  aiPricingProfileSchema,
  sanitizeAiPricingProfile,
} from "../services/ai-pricing-profile.js";
import {
  MAX_VACATION_EXPERIENCES,
  VALID_EXPERIENCE_SLUGS,
  sanitizeExperienceSlugs,
} from "../services/vacation-experiences.js";
import {
  buildMockIcalUrl,
  generateIcalExportToken,
  generatePropertyIcalFeed,
  isExternalCalendarStale,
  isMockCalendarSimulatorEnabled,
  parseMockIcalDatesFromUrl,
  syncPropertyExternalCalendars,
  syncPropertyExternalCalendarsIfStale,
  validateExternalIcalUrl,
} from "../services/external-calendar.service.js";
import {
  extractTripJournalHighlights,
  isHostPlusMember,
  MAX_SELECTED_JOURNAL_HIGHLIGHTS,
} from "../services/journal-highlights.service.js";
import {
  computeArchiveDeleteAfter,
  PROPERTY_ARCHIVE_RETENTION_YEARS,
} from "../services/property-retention.service.js";
import {
  importListingByAddress,
  importListingFromPastedText,
  importListingFromUrl,
  isMockListingImportEnabled,
  validateImportListingUrl,
} from "../services/listing-import.service.js";
import { generateListingCopy } from "../services/listing-copy.service.js";
import {
  buildPg13RejectionPayload,
  verifyTextFieldsPg13,
} from "../services/content-moderation.service.js";
import {
  PROPERTY_MANAGEMENT_MODES,
  validateOwnerRezIcalUrl,
} from "../services/ownerrez.service.js";
import { stripe } from "../lib/stripe.js";

const router = Router();

const propertyExperiencesSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(
    MAX_VACATION_EXPERIENCES,
    `Select at most ${MAX_VACATION_EXPERIENCES} vacation experiences`
  )
  .refine(
    (items) => items.every((slug) => VALID_EXPERIENCE_SLUGS.has(slug.toLowerCase())),
    "One or more vacation experiences are invalid"
  )
  .transform((items) => sanitizeExperienceSlugs(items));

const sanitizePropertyDescription = (description: string) =>
  sanitizeHtml(description, {
    allowedTags: [
      "p",
      "div",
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
      "mark",
      "span",
      "a",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      span: ["style"],
      p: ["style"],
      div: ["style"],
      h2: ["style"],
      h3: ["style"],
    },
    allowedStyles: {
      p: {
        "text-align": [/^(left|center|right|justify)$/i],
      },
      div: {
        "text-align": [/^(left|center|right|justify)$/i],
      },
      h2: {
        "text-align": [/^(left|center|right|justify)$/i],
      },
      h3: {
        "text-align": [/^(left|center|right|justify)$/i],
      },
      span: {
        "background-color": [
          /^#[0-9a-f]{6}$/i,
          /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i,
        ],
      },
    },
    allowedSchemes: ["http", "https", "mailto"],
  });

const richTextPlainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const searchPropertiesQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusMiles: z.coerce.number().min(1).max(250).default(25),
    city: z.string().min(1).max(200).optional(),
    address: z.string().min(1).max(200).optional(),
    state: z.string().min(1).max(100).optional(),
    experience: z.string().trim().min(1).max(80).optional(),
    sort: z
      .enum([
        "recommended",
        "distance",
        "price_asc",
        "price_desc",
        "guests_desc",
        "bedrooms_desc",
      ])
      .optional(),
    checkIn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    checkOut: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    guests: z.coerce.number().int().min(1).max(30).optional(),
    maxNightlyRateCents: z.coerce.number().int().positive().optional(),
    amenities: z
      .string()
      .optional()
      .transform((val) =>
        val
          ? val
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      ),
    includeExternal: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => val !== "false"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine(
    (data) => {
      if (data.checkIn && data.checkOut) return data.checkIn < data.checkOut;
      return !data.checkIn && !data.checkOut;
    },
    {
      message: "Both checkIn and checkOut must be provided together, with checkOut after checkIn",
      path: ["checkOut"],
    }
  );

const propertyIdParamSchema = z.object({
  id: z.string().uuid(),
});

const initialRateOverrideInputSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    nightlyRateCents: z.number().int().min(100).max(5_000_000),
    label: z.string().trim().max(100).nullable().optional(),
    minNights: z.number().int().min(1).max(365).nullable().optional(),
    pricingMode: z.enum(["FIXED", "AI_ADJUSTED"]).default("FIXED"),
    aiSuggestedRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    adjustmentType: z.enum(["DOLLARS", "PERCENT"]).default("DOLLARS"),
    adjustmentValue: z.number().int().min(-500_000).max(500_000).default(0),
    aiRationale: z.string().trim().max(500).nullable().optional(),
    repeatAnnually: z.boolean().optional(),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

const createPropertySchema = z
  .object({
    title: z.string().min(5).max(150),
    description: z
      .string()
      .max(5000)
      .transform(sanitizePropertyDescription)
      .refine((description) => richTextPlainText(description).length >= 20, {
        message: "Description must contain at least 20 characters.",
      }),
    propertyType: z.string().min(2).max(50),
    addressLine1: z.string().min(3).max(255),
    addressLine2: z
      .string()
      .trim()
      .max(255)
      .nullable()
      .optional()
      .transform((val) => (val ? val : null)),
    city: z.string().min(2).max(100),
    stateProvince: z.string().min(2).max(100),
    postalCode: z.string().min(2).max(20),
    countryCode: z.string().length(2).toUpperCase(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    maxGuests: z.number().int().min(1).max(60),
    bedrooms: z.number().int().min(0).max(20),
    beds: z.number().int().min(0).max(100),
    bedConfigurations: z.array(bedConfigurationItemSchema).max(50).optional(),
    bathrooms: z.number().min(0).max(20),
    baseNightlyRateCents: z.number().int().min(100),
    pricingStrategy: z.enum(PRICING_STRATEGIES).optional(),
    aiSuggestedNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiPriceAdjustmentType: z.enum(["DOLLARS", "PERCENT"]).optional(),
    aiPriceAdjustmentValue: z.number().int().min(-500_000).max(500_000).optional(),
    aiMinNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiMaxNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiPricingRationale: z.string().trim().max(600).nullable().optional(),
    aiPricingProfile: aiPricingProfileSchema.nullable().optional(),
    weekendNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    weekendDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    weeklyDiscountPercent: z.number().int().min(0).max(75).optional(),
    monthlyDiscountPercent: z.number().int().min(0).max(80).optional(),
    minNights: z.number().int().min(1).max(365).optional(),
    maxNights: z.number().int().min(1).max(365).optional(),
    rateOverrides: z.array(initialRateOverrideInputSchema).max(50).optional(),
    cleaningFeeCents: z.number().int().min(0).default(0),
    securityDepositCents: z.number().int().min(0).default(0),
    cancellationPolicy: z.enum(["FLEXIBLE", "MODERATE", "STRICT"]).optional(),
    amenities: z.array(z.string()).default([]),
    vacationExperiences: propertyExperiencesSchema.default([]),
    airbnbIcalUrl: z.string().max(2000).nullable().optional(),
    vrboIcalUrl: z.string().max(2000).nullable().optional(),
    managementMode: z.enum(PROPERTY_MANAGEMENT_MODES).optional(),
    ownerrezPropertyId: z.string().trim().max(64).nullable().optional(),
    ownerrezIcalUrl: z.string().max(2000).nullable().optional(),
  })
  .refine(
    (d) =>
      d.minNights === undefined ||
      d.maxNights === undefined ||
      d.maxNights >= d.minNights,
    {
      message: "Maximum nights must be greater than or equal to minimum nights",
      path: ["maxNights"],
    }
  );

const updateCalendarSyncSchema = z.object({
  airbnbIcalUrl: z.string().max(2000).nullable().optional(),
  vrboIcalUrl: z.string().max(2000).nullable().optional(),
});

const icalExportQuerySchema = z.object({
  token: z.string().min(16).max(128),
});

const createMockExternalBookingSchema = z
  .object({
    source: z.enum(["AIRBNB", "VRBO"]),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    syncImmediately: z.boolean().default(false),
  })
  .refine((data) => data.checkIn < data.checkOut, {
    message: "checkOut must be after checkIn",
    path: ["checkOut"],
  });

const deleteMockExternalBookingSchema = z.object({
  source: z.enum(["AIRBNB", "VRBO"]),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const updatePropertyExperiencesSchema = z.object({
  vacationExperiences: propertyExperiencesSchema,
});

const updateCancellationPolicySchema = z.object({
  cancellationPolicy: z.enum(["FLEXIBLE", "MODERATE", "STRICT"]),
});

const updateStatusSchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]),
});

const createCalendarBlockSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    reason: z.enum(["OWNER_BLOCK", "MAINTENANCE"]),
    notes: z.string().max(255).optional(),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: "endDate must be after startDate",
    path: ["endDate"],
  });

type ValidatedSearchQuery = z.infer<typeof searchPropertiesQuerySchema>;

interface PreparedSearch {
  effectiveSort: SearchSortOrder;
  resolvedLocation: {
    lat: number;
    lng: number;
    formattedAddress: string;
    radiusMiles: number;
    precision: "exact" | "fallback";
  } | null;
  filters: SearchQueryFilters;
  vmpPromise: Promise<FederatedSearchListing[]>;
  unavailableAddressKeysPromise: Promise<Set<string>>;
}

async function prepareFederatedSearch(q: ValidatedSearchQuery): Promise<PreparedSearch> {
  const conditions: SQL[] = [eq(properties.status, "ACTIVE")];
  const rawDestination = q.address ?? q.city;
  const parsedDest = parseDestinationInput(rawDestination, q.state);

  let searchLat = q.lat;
  let searchLng = q.lng;
  let geocoded: GeocodedLocation | null = null;

  // Geocode exact addresses automatically, or city/state if user explicitly chose distance sort
  if (
    (searchLat === undefined || searchLng === undefined) &&
    parsedDest.rawQuery &&
    (parsedDest.kind === "address" || q.sort === "distance")
  ) {
    const fallbackQuery = [
      parsedDest.city,
      parsedDest.stateProvince,
      parsedDest.postalCode,
    ]
      .filter(Boolean)
      .join(", ");

    geocoded = await geocodeLocation(
      parsedDest.rawQuery,
      fallbackQuery || undefined
    );
    if (geocoded) {
      searchLat = geocoded.lat;
      searchLng = geocoded.lng;
    }
  }

  // PostGIS radius filter (1 mile = 1609.344 meters)
  const hasCoords = searchLat !== undefined && searchLng !== undefined;
  if (hasCoords) {
    const radiusMeters = q.radiusMiles * 1609.344;
    conditions.push(
      sql`ST_DWithin(
        ${properties.location},
        ST_SetSRID(ST_MakePoint(${searchLng}, ${searchLat}), 4326)::geography,
        ${radiusMeters}
      )`
    );
  } else {
    if (parsedDest.city) {
      conditions.push(sql`LOWER(${properties.city}) = LOWER(${parsedDest.city})`);
    }
    if (parsedDest.stateVariants && parsedDest.stateVariants.length > 0) {
      const stateClause = or(
        ...parsedDest.stateVariants.map(
          (variant) => sql`LOWER(${properties.stateProvince}) = ${variant}`
        )
      );
      if (stateClause) conditions.push(stateClause);
    }
  }

  if (q.guests !== undefined) {
    conditions.push(sql`${properties.maxGuests} >= ${q.guests}`);
  }

  if (q.maxNightlyRateCents !== undefined) {
    conditions.push(sql`${properties.baseNightlyRateCents} <= ${q.maxNightlyRateCents}`);
  }

  // JSONB containment operator (@>) ensures property has all requested amenities
  if (q.amenities.length > 0) {
    const amenitiesJson = JSON.stringify(q.amenities);
    conditions.push(sql`${properties.amenities} @> ${amenitiesJson}::jsonb`);
  }

  // Filter by selected vacation experience slug (JSONB containment)
  if (q.experience) {
    const experienceJson = JSON.stringify([q.experience.toLowerCase()]);
    conditions.push(sql`${properties.vacationExperiences} @> ${experienceJson}::jsonb`);
  }

  // Exclude properties with ANY overlapping block in property_calendar_blocks.
  // Explicitly qualify ${properties}."id" so PostgreSQL doesn't bind "id" to pcb.id.
  if (q.checkIn && q.checkOut) {
    const requestedRange = `[${q.checkIn},${q.checkOut})`;
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${propertyCalendarBlocks} pcb
        WHERE pcb.property_id = ${properties}."id"
          AND pcb.blocked_dates && ${requestedRange}::daterange
      )`
    );
  }

  const distanceExpr = hasCoords
    ? sql<number>`ROUND((ST_Distance(
        ${properties.location},
        ST_SetSRID(ST_MakePoint(${searchLng}, ${searchLat}), 4326)::geography
      ) / 1609.344)::numeric, 1)`
    : sql<number | null>`NULL`;

  // Default sort: distance when exact address/coords are provided, otherwise recommended
  const effectiveSort: SearchSortOrder =
    q.sort === "distance" && !hasCoords
      ? "recommended"
      : q.sort ?? (hasCoords ? "distance" : "recommended");

  const vmpOrderBy = (() => {
    switch (effectiveSort) {
      case "distance":
        return hasCoords ? asc(distanceExpr) : asc(properties.createdAt);
      case "price_asc":
        return asc(properties.baseNightlyRateCents);
      case "price_desc":
        return desc(properties.baseNightlyRateCents);
      case "guests_desc":
        return desc(properties.maxGuests);
      case "bedrooms_desc":
        return desc(properties.bedrooms);
      case "recommended":
      default:
        return asc(properties.createdAt);
    }
  })();

  const fetchLimit = q.includeExternal ? q.offset + q.limit : q.limit;

  const vmpPromise = db
    .select({
      id: properties.id,
      title: properties.title,
      propertyType: properties.propertyType,
      addressLine1: properties.addressLine1,
      addressLine2: properties.addressLine2,
      city: properties.city,
      stateProvince: properties.stateProvince,
      postalCode: properties.postalCode,
      countryCode: properties.countryCode,
      maxGuests: properties.maxGuests,
      bedrooms: properties.bedrooms,
      beds: properties.beds,
      bathrooms: properties.bathrooms,
      baseNightlyRateCents: properties.baseNightlyRateCents,
      cleaningFeeCents: properties.cleaningFeeCents,
      amenities: properties.amenities,
      vacationExperiences: properties.vacationExperiences,
      featuredUntil: properties.featuredUntil,
      distanceMiles: distanceExpr,
      coverPhotoUrl: sql<string | null>`(
        SELECT pp.storage_url FROM ${propertyPhotos} pp
        WHERE pp.property_id = ${properties}."id"
        ORDER BY pp.is_cover DESC, pp.display_order ASC
        LIMIT 1
      )`,
    })
    .from(properties)
    .where(and(...conditions))
    .orderBy(
      sql`(${properties.featuredUntil} IS NOT NULL AND ${properties.featuredUntil} > NOW()) DESC`,
      vmpOrderBy
    )
    .limit(fetchLimit)
    .offset(q.includeExternal ? 0 : q.offset)
    .then(async (rows): Promise<FederatedSearchListing[]> => {
      const nowMs = Date.now();
      const targetPhotoDate = q.checkIn ?? new Date();
      const seasonalCoverByPropId = new Map<string, string>();

      if (rows.length > 0) {
        try {
          const propIds = rows.map((r) => r.id);
          const rawSeasons = await db
            .select()
            .from(propertyPhotoSeasons)
            .where(inArray(propertyPhotoSeasons.propertyId, propIds))
            .orderBy(asc(propertyPhotoSeasons.displayOrder), asc(propertyPhotoSeasons.createdAt));

          const allSeasons = Array.isArray(rawSeasons)
            ? rawSeasons.filter(
                (s) =>
                  s &&
                  typeof s.propertyId === "string" &&
                  typeof s.startMonth === "number" &&
                  typeof s.endMonth === "number"
              )
            : [];

          if (allSeasons.length > 0) {
            const seasonsByProp = new Map<string, typeof allSeasons>();
            for (const s of allSeasons) {
              const list = seasonsByProp.get(s.propertyId) ?? [];
              list.push(s);
              seasonsByProp.set(s.propertyId, list);
            }

            const matchedPropIds: string[] = [];
            for (const [propId, sList] of seasonsByProp.entries()) {
              if (findActivePhotoSeason(sList, targetPhotoDate)) {
                matchedPropIds.push(propId);
              }
            }

            if (matchedPropIds.length > 0) {
              const matchedPhotos = await db
                .select({
                  id: propertyPhotos.id,
                  propertyId: propertyPhotos.propertyId,
                  storageUrl: propertyPhotos.storageUrl,
                  displayOrder: propertyPhotos.displayOrder,
                  isCover: propertyPhotos.isCover,
                })
                .from(propertyPhotos)
                .where(inArray(propertyPhotos.propertyId, matchedPropIds));

              const photosByProp = new Map<string, typeof matchedPhotos>();
              for (const p of matchedPhotos) {
                const list = photosByProp.get(p.propertyId) ?? [];
                list.push(p);
                photosByProp.set(p.propertyId, list);
              }

              for (const propId of matchedPropIds) {
                const url = resolveSeasonalCoverPhotoUrl(
                  photosByProp.get(propId) ?? [],
                  seasonsByProp.get(propId) ?? [],
                  targetPhotoDate
                );
                if (url) seasonalCoverByPropId.set(propId, url);
              }
            }
          }
        } catch {
          // Gracefully fall back to default cover photo if photo seasons table is not yet migrated
        }
      }

      return rows.map((row) => ({
        id: row.id,
        source: "VMP",
        externalUrl: null,
        isFeatured: Boolean(row.featuredUntil && row.featuredUntil.getTime() > nowMs),
        featuredUntil: row.featuredUntil ? row.featuredUntil.toISOString() : null,
        title: row.title,
        propertyType: row.propertyType,
        city: row.city,
        stateProvince: row.stateProvince,
        maxGuests: row.maxGuests,
        bedrooms: row.bedrooms,
        beds: row.beds,
        bathrooms: row.bathrooms,
        baseNightlyRateCents: row.baseNightlyRateCents,
        cleaningFeeCents: row.cleaningFeeCents,
        amenities: row.amenities,
        vacationExperiences: row.vacationExperiences ?? [],
        distanceMiles:
          row.distanceMiles === null || row.distanceMiles === undefined
            ? null
            : Number(row.distanceMiles),
        coverPhotoUrl: seasonalCoverByPropId.get(row.id) ?? row.coverPhotoUrl,
        address: {
          addressLine1: row.addressLine1,
          addressLine2: row.addressLine2,
          city: row.city,
          stateProvince: row.stateProvince,
          postalCode: row.postalCode,
          countryCode: row.countryCode,
        },
      }));
    });

  const filters: SearchQueryFilters = {
    radiusMiles: q.radiusMiles,
    amenities: q.amenities,
    limit: q.limit,
    offset: q.offset,
    ...(searchLat === undefined ? {} : { lat: searchLat }),
    ...(searchLng === undefined ? {} : { lng: searchLng }),
    ...(parsedDest.city === undefined ? {} : { city: parsedDest.city }),
    ...(parsedDest.stateProvince === undefined
      ? {}
      : { stateProvince: parsedDest.stateProvince }),
    ...(parsedDest.stateVariants === undefined
      ? {}
      : { stateVariants: parsedDest.stateVariants }),
    ...(q.checkIn === undefined ? {} : { checkIn: q.checkIn }),
    ...(q.checkOut === undefined ? {} : { checkOut: q.checkOut }),
    ...(q.guests === undefined ? {} : { guests: q.guests }),
    ...(q.maxNightlyRateCents === undefined
      ? {}
      : { maxNightlyRateCents: q.maxNightlyRateCents }),
  };

  // Fire-and-forget anonymized guest search demand logging for internal compression signals
  if (q.checkIn && q.checkOut) {
    void recordSearchDemandImpression({
      city: parsedDest.city ?? q.city ?? null,
      stateProvince: parsedDest.stateProvince ?? q.state ?? null,
      locationText: q.address ?? null,
      formattedAddress: geocoded?.formattedAddress ?? null,
      checkIn: q.checkIn,
      checkOut: q.checkOut,
      guestCount: q.guests ?? null,
    });
  }

  // When searching with a date range + external providers, also collect normalized
  // addresses of active VMP properties that ARE blocked during [checkIn, checkOut)
  // so stale external Vrbo/Airbnb duplicates of those same homes cannot slip through.
  const unavailableAddressKeysPromise: Promise<Set<string>> =
    q.checkIn && q.checkOut && q.includeExternal && !q.experience
      ? (() => {
          const requestedRange = `[${q.checkIn},${q.checkOut})`;
          return db
            .select({
              addressLine1: properties.addressLine1,
              addressLine2: properties.addressLine2,
              city: properties.city,
              stateProvince: properties.stateProvince,
              postalCode: properties.postalCode,
              countryCode: properties.countryCode,
            })
            .from(properties)
            .where(
              and(
                eq(properties.status, "ACTIVE"),
                sql`EXISTS (
                  SELECT 1 FROM ${propertyCalendarBlocks} pcb
                  WHERE pcb.property_id = ${properties}."id"
                    AND pcb.blocked_dates && ${requestedRange}::daterange
                )`
              )
            )
            .then((rows) => {
              const keys = new Set<string>();
              for (const r of rows) {
                const key = normalizeAddressKey(r);
                if (key) keys.add(key);
              }
              return keys;
            })
            .catch(() => new Set<string>());
        })()
      : Promise.resolve(new Set<string>());

  return {
    effectiveSort,
    resolvedLocation: geocoded
      ? {
          lat: geocoded.lat,
          lng: geocoded.lng,
          formattedAddress: geocoded.formattedAddress,
          radiusMiles: q.radiusMiles,
          precision: geocoded.precision,
        }
      : null,
    filters,
    vmpPromise,
    unavailableAddressKeysPromise,
  };
}

function buildSearchPayload(
  q: ValidatedSearchQuery,
  prepared: PreparedSearch,
  allListings: FederatedSearchListing[],
  pendingSources: Array<"VRBO" | "AIRBNB">,
  unavailableAddressKeys?: ReadonlySet<string>
) {
  const merged = mergeAndDedupeListings(
    allListings,
    prepared.effectiveSort,
    unavailableAddressKeys
  );
  const pagedResults = q.includeExternal
    ? merged.results.slice(q.offset, q.offset + q.limit)
    : merged.results;

  return {
    results: pagedResults,
    count: pagedResults.length,
    sources: merged.sources,
    deduplicatedCount: merged.deduplicatedCount,
    appliedSort: prepared.effectiveSort,
    resolvedLocation: prepared.resolvedLocation,
    pendingSources,
  };
}

function writeSearchSse(res: Response, event: string, data: Record<string, unknown>) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// ===========================================================================
// 1. PUBLIC PROPERTY SEARCH (PostGIS Radius + Availability + Amenities)
// ===========================================================================
router.get(
  "/search",
  validate({ query: searchPropertiesQuerySchema }),
  async (_req: Request, res: Response, next) => {
    try {
      const q = res.locals.validatedQuery as ValidatedSearchQuery;
      const prepared = await prepareFederatedSearch(q);
      // External providers (Vrbo/Airbnb) do not carry owner-selected VMP vacation experiences
      const providers =
        q.includeExternal && !q.experience ? getConfiguredExternalProviders() : [];

      const [vmpListings, unavailableAddressKeys, ...externalOutcomes] = await Promise.all([
        prepared.vmpPromise,
        prepared.unavailableAddressKeysPromise,
        ...providers.map((provider) =>
          provider.search(prepared.filters).catch((err: unknown) => {
            console.warn(`External listing provider (${provider.source}) failed:`, err);
            return [] as FederatedSearchListing[];
          })
        ),
      ]);

      const externalListings = externalOutcomes.flat();
      return res
        .status(200)
        .json(
          buildSearchPayload(
            q,
            prepared,
            [...vmpListings, ...externalListings],
            [],
            unavailableAddressKeys
          )
        );
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1b. PROGRESSIVE STREAMING SEARCH (SSE: VMP immediately, Vrbo/Airbnb async)
// ===========================================================================
router.get(
  "/search/stream",
  validate({ query: searchPropertiesQuerySchema }),
  async (req: Request, res: Response) => {
    const q = res.locals.validatedQuery as ValidatedSearchQuery;
    let clientClosed = false;
    req.on("close", () => {
      clientClosed = true;
    });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    try {
      const prepared = await prepareFederatedSearch(q);
      // External providers (Vrbo/Airbnb) do not carry owner-selected VMP vacation experiences
      const providers =
        q.includeExternal && !q.experience ? getConfiguredExternalProviders() : [];
      const pending = new Set<"VRBO" | "AIRBNB">(providers.map((p) => p.source));

      // Fire external providers immediately in parallel with the Cloud SQL VMP query
      const providerPromises = providers.map((provider) =>
        provider
          .search(prepared.filters)
          .then((items) => ({ source: provider.source, items }))
          .catch((err: unknown) => {
            console.warn(`External listing provider (${provider.source}) failed:`, err);
            return { source: provider.source, items: [] as FederatedSearchListing[] };
          })
      );

      // 1. Send VMP results as soon as Cloud SQL returns (without waiting for Vrbo/Airbnb)
      const [vmpListings, unavailableAddressKeys] = await Promise.all([
        prepared.vmpPromise,
        prepared.unavailableAddressKeysPromise,
      ]);
      if (clientClosed) return;

      const externalListings: FederatedSearchListing[] = [];
      writeSearchSse(
        res,
        "results",
        buildSearchPayload(q, prepared, vmpListings, Array.from(pending), unavailableAddressKeys)
      );

      // 2. Stream each external provider update as soon as it resolves
      await Promise.all(
        providerPromises.map(async (promise) => {
          const { source, items } = await promise;
          if (clientClosed) return;
          pending.delete(source);
          externalListings.push(...items);
          writeSearchSse(
            res,
            "results",
            buildSearchPayload(
              q,
              prepared,
              [...vmpListings, ...externalListings],
              Array.from(pending),
              unavailableAddressKeys
            )
          );
        })
      );

      if (!clientClosed) {
        writeSearchSse(res, "done", {});
        res.end();
      }
    } catch (err) {
      console.error("Streaming property search failed:", err);
      if (!clientClosed) {
        writeSearchSse(res, "error", { message: "Property search failed" });
        res.end();
      }
    }
  }
);

// Add to src/routes/properties.routes.ts (BEFORE router.get("/:id", ...))
router.get(
  "/mine",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const myProperties = await db
        .select({
          id: properties.id,
          title: properties.title,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          maxGuests: properties.maxGuests,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weeklyDiscountPercent: properties.weeklyDiscountPercent,
          monthlyDiscountPercent: properties.monthlyDiscountPercent,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
          cancellationPolicy: properties.cancellationPolicy,
          amenities: properties.amenities,
          vacationExperiences: properties.vacationExperiences,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
          pricingSource: properties.pricingSource,
          icalExportToken: properties.icalExportToken,
          externalCalendarSyncedAt: properties.externalCalendarSyncedAt,
          status: properties.status,
          archivedAt: properties.archivedAt,
          featuredUntil: properties.featuredUntil,
          createdAt: properties.createdAt,
          coverPhotoUrl: sql<string | null>`(
            SELECT pp.storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties}."id"
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
          selectedHighlightCount: sql<number>`(
            SELECT COUNT(*)::int FROM ${propertyJournalHighlights} pjh
            WHERE pjh.property_id = ${properties}."id"
              AND pjh.is_selected = true
          )`,
        })
        .from(properties)
        .where(eq(properties.hostId, user.id))
        .orderBy(sql`${properties.createdAt} DESC`);

      const nowMs = Date.now();
      const mockCalendarEnabled = isMockCalendarSimulatorEnabled();
      return res.status(200).json({
        mockCalendarEnabled,
        properties: myProperties.map((prop) => ({
          ...prop,
          isFeatured: Boolean(prop.featuredUntil && prop.featuredUntil.getTime() > nowMs),
          deleteAfter: prop.archivedAt
            ? computeArchiveDeleteAfter(prop.archivedAt).toISOString()
            : null,
          ...(mockCalendarEnabled
            ? {
                mockAirbnbBookings: parseMockIcalDatesFromUrl(prop.airbnbIcalUrl),
                mockVrboBookings: parseMockIcalDatesFromUrl(prop.vrboIcalUrl),
              }
            : {}),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Test-only endpoint for ADMINs to list properties for Airbnb/Vrbo booking simulation
router.get(
  "/mock-calendar-targets",
  requireAuth,
  requireRole(["ADMIN"]),
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      if (!isMockCalendarSimulatorEnabled()) {
        return res.status(403).json({
          error: "Mock external bookings are only available in local and test environments",
        });
      }

      const targets = await db
        .select({
          id: properties.id,
          title: properties.title,
          city: properties.city,
          stateProvince: properties.stateProvince,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          externalCalendarSyncedAt: properties.externalCalendarSyncedAt,
        })
        .from(properties)
        .where(eq(properties.status, "ACTIVE"))
        .orderBy(asc(properties.title));

      return res.status(200).json({
        mockCalendarEnabled: true,
        properties: targets.map((p) => ({
          ...p,
          mockAirbnbBookings: parseMockIcalDatesFromUrl(p.airbnbIcalUrl),
          mockVrboBookings: parseMockIcalDatesFromUrl(p.vrboIcalUrl),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1b. IMPORT LISTING DATA & PHOTOS FROM VRBO, AIRBNB, OR ZILLOW
// ===========================================================================
const importListingBodySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("ADDRESS"),
    source: z.enum(["VRBO", "AIRBNB", "ZILLOW"]),
    address: z.string().trim().min(5).max(300),
  }),
  z.object({
    mode: z.literal("URL"),
    url: z.string().trim().min(5).max(2000),
  }),
  z.object({
    mode: z.literal("TEXT"),
    source: z.enum(["VRBO", "AIRBNB", "ZILLOW"]),
    rawText: z.string().trim().min(20).max(12000),
    photoUrls: z.array(z.string().trim().max(2000)).max(15).optional(),
  }),
]);

router.get(
  "/import-listing/config",
  requireAuth,
  (_req: AuthenticatedRequest, res: Response) => {
    return res.status(200).json({
      mockSamplesEnabled: isMockListingImportEnabled(),
    });
  }
);

router.post(
  "/import-listing",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: importListingBodySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = req.body as z.infer<typeof importListingBodySchema>;

      if (body.mode === "ADDRESS") {
        const result = await importListingByAddress({
          source: body.source,
          address: body.address,
        });
        return res.status(200).json(result);
      }

      if (body.mode === "URL") {
        const checked = validateImportListingUrl(body.url);
        if (!checked.valid) {
          return res.status(400).json({ error: checked.error });
        }
        const result = await importListingFromUrl(body.url);
        return res.status(200).json(result);
      }

      const result = await importListingFromPastedText({
        source: body.source,
        rawText: body.rawText,
        ...(body.photoUrls ? { photoUrls: body.photoUrls } : {}),
      });
      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof Error && /Supported listing domains|Listing URL|Mock URLs/i.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 1c. AI LISTING HEADLINE & DESCRIPTION GENERATOR
// ===========================================================================
const generateListingCopyBodySchema = z
  .object({
    addressLine1: z.string().trim().max(255).nullable().optional(),
    addressLine2: z.string().trim().max(255).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    stateProvince: z.string().trim().max(100).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    countryCode: z.string().trim().max(2).nullable().optional(),
    propertyType: z.string().trim().max(50).nullable().optional(),
    maxGuests: z.number().int().min(1).max(30).nullable().optional(),
    bedrooms: z.number().int().min(0).max(20).nullable().optional(),
    beds: z.number().int().min(0).max(40).nullable().optional(),
    bathrooms: z.number().min(0).max(20).nullable().optional(),
    amenities: z.array(z.string().trim().max(60)).max(25).optional(),
    vacationExperiences: z.array(z.string().trim().max(80)).max(10).optional(),
    preferredStyle: z
      .enum(["ALL", "WARM_WELCOMING", "LUXURY_BOUTIQUE", "ADVENTURE_LOCAL", "SHORT_PUNCHY"])
      .optional(),
    extraNotes: z.string().trim().max(500).nullable().optional(),
    currentTitle: z.string().trim().max(150).nullable().optional(),
  })
  .refine(
    (data) =>
      Boolean(
        data.addressLine1?.trim() ||
          data.city?.trim() ||
          data.stateProvince?.trim() ||
          data.postalCode?.trim()
      ),
    {
      message: "Enter at least a street address, city, state, or postal code first.",
      path: ["city"],
    }
  );

router.post(
  "/generate-copy",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: generateListingCopyBodySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Headline & Description Writer.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const body = req.body as z.infer<typeof generateListingCopyBodySchema>;
      const fullAddressLine = [body.addressLine1?.trim(), body.addressLine2?.trim()]
        .filter(Boolean)
        .join(" ");
      const result = await generateListingCopy({
        ...body,
        ...(fullAddressLine ? { addressLine1: fullAddressLine } : {}),
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1d. DERIVE CITY, STATE & COORDINATES FROM STREET ADDRESS + POSTAL/ZIP CODE
// ===========================================================================
const lookupAddressQuerySchema = z.object({
  addressLine1: z.string().trim().max(255).optional(),
  postalCode: z.string().trim().min(3).max(20),
  countryCode: z.string().trim().length(2).toUpperCase().default("US"),
  magicKey: z.string().trim().max(500).optional(),
});

router.get(
  "/lookup-address",
  requireAuth,
  validate({ query: lookupAddressQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof lookupAddressQuerySchema>;
      const resolved = await lookupAddressDetails({
        addressLine1: q.addressLine1,
        postalCode: q.postalCode,
        countryCode: q.countryCode,
        magicKey: q.magicKey,
      });

      if (!resolved) {
        return res.status(404).json({
          error: "Could not derive city and state from that address and postal code.",
        });
      }

      return res.status(200).json({ resolved });
    } catch (err) {
      next(err);
    }
  }
);

const suggestAddressesQuerySchema = z.object({
  q: z.string().trim().min(2).max(200),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(100).optional(),
  stateProvince: z.string().trim().max(100).optional(),
  countryCode: z.string().trim().length(2).toUpperCase().default("US"),
});

router.get(
  "/suggest-addresses",
  requireAuth,
  validate({ query: suggestAddressesQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof suggestAddressesQuerySchema>;
      const suggestions = await suggestStreetAddresses({
        query: q.q,
        postalCode: q.postalCode,
        city: q.city,
        stateProvince: q.stateProvince,
        countryCode: q.countryCode,
        limit: 5,
      });

      return res.status(200).json({ suggestions });
    } catch (err) {
      next(err);
    }
  }
);

const aiPricingAgentEstimateSchema = z
  .object({
    propertyId: z.string().uuid().optional(),
    title: z.string().trim().max(150).optional(),
    propertyType: z.string().trim().min(2).max(50).default("entire_home"),
    addressLine1: z.string().trim().max(255).optional(),
    addressLine2: z.string().trim().max(255).nullable().optional(),
    city: z.string().trim().max(100).default(""),
    stateProvince: z.string().trim().max(100).default(""),
    postalCode: z.string().trim().max(20).optional(),
    bedrooms: z.coerce.number().int().min(0).max(20).default(2),
    bathrooms: z.coerce.number().min(0).max(20).default(2),
    maxGuests: z.coerce.number().int().min(1).max(30).default(4),
    amenities: z.array(z.string().trim().max(60)).max(30).default([]),
    vacationExperiences: z.array(z.string().trim().max(80)).max(10).default([]),
    currentBaseRateCents: z.coerce.number().int().min(100).max(5_000_000).nullable().optional(),
    minAcceptableRateCents: z.coerce.number().int().min(100).max(5_000_000).nullable().optional(),
    aiPricingProfile: aiPricingProfileSchema.nullable().optional(),
    mode: z.enum(["QUICK_BASE", "FULL"]).optional(),
    skipCache: z.boolean().optional(),
    season: z
      .object({
        label: z.string().trim().max(100).nullable().optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
      })
      .refine((s) => s.startDate < s.endDate, {
        message: "Season end date must be after start date",
        path: ["endDate"],
      })
      .optional(),
  });

router.post(
  "/ai-pricing-agent/estimate",
  requireAuth,
  validate({ body: aiPricingAgentEstimateSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Smart Pricing Agent.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const body = req.body as z.infer<typeof aiPricingAgentEstimateSchema>;
      const combinedBodyAddress = [body.addressLine1?.trim(), body.addressLine2?.trim()]
        .filter(Boolean)
        .join(" ");
      let propertyInput = {
        propertyId: body.propertyId ?? null,
        title: body.title ?? null,
        propertyType: body.propertyType,
        addressLine1: combinedBodyAddress || null,
        city: body.city,
        stateProvince: body.stateProvince,
        postalCode: body.postalCode ?? null,
        bedrooms: body.bedrooms,
        bathrooms: body.bathrooms,
        maxGuests: body.maxGuests,
        amenities: body.amenities,
        vacationExperiences: body.vacationExperiences,
        currentBaseRateCents: body.currentBaseRateCents ?? null,
        minAcceptableRateCents: body.minAcceptableRateCents ?? null,
        aiPricingProfile: sanitizeAiPricingProfile(body.aiPricingProfile),
        mode: body.mode,
        skipCache: body.skipCache,
      };

      if (body.propertyId) {
        const [owned] = await db
          .select({
            id: properties.id,
            title: properties.title,
            propertyType: properties.propertyType,
            addressLine1: properties.addressLine1,
            addressLine2: properties.addressLine2,
            city: properties.city,
            stateProvince: properties.stateProvince,
            postalCode: properties.postalCode,
            bedrooms: properties.bedrooms,
            bathrooms: properties.bathrooms,
            maxGuests: properties.maxGuests,
            amenities: properties.amenities,
            vacationExperiences: properties.vacationExperiences,
            baseNightlyRateCents: properties.baseNightlyRateCents,
            aiMinNightlyRateCents: properties.aiMinNightlyRateCents,
            aiPricingProfile: properties.aiPricingProfile,
          })
          .from(properties)
          .where(and(eq(properties.id, body.propertyId), eq(properties.hostId, user.id)))
          .limit(1);

        if (!owned) {
          return res.status(404).json({ error: "Property not found or unauthorized" });
        }

        const combinedOwnedAddress = [owned.addressLine1?.trim(), owned.addressLine2?.trim()]
          .filter(Boolean)
          .join(" ");
        propertyInput = {
          propertyId: owned.id,
          title: body.title || owned.title,
          propertyType: body.propertyType || owned.propertyType,
          addressLine1: combinedBodyAddress || combinedOwnedAddress || null,
          city: body.city || owned.city,
          stateProvince: body.stateProvince || owned.stateProvince,
          postalCode: body.postalCode ?? owned.postalCode,
          bedrooms: owned.bedrooms,
          bathrooms: Number(owned.bathrooms) || body.bathrooms,
          maxGuests: owned.maxGuests,
          amenities: body.amenities.length > 0 ? body.amenities : owned.amenities,
          vacationExperiences:
            body.vacationExperiences.length > 0
              ? body.vacationExperiences
              : owned.vacationExperiences,
          currentBaseRateCents: body.currentBaseRateCents ?? owned.baseNightlyRateCents,
          minAcceptableRateCents: body.minAcceptableRateCents ?? owned.aiMinNightlyRateCents,
          aiPricingProfile:
            sanitizeAiPricingProfile(body.aiPricingProfile) ?? owned.aiPricingProfile ?? null,
          mode: body.mode,
          skipCache: body.skipCache,
        };
      }

      if (body.season) {
        const seasonEstimate = await runAiSeasonPricingAgent(propertyInput, body.season);
        return res.status(200).json({ seasonEstimate });
      }

      const estimate = await runAiPricingAgentEstimate(propertyInput);
      return res.status(200).json({ estimate });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. GET PROPERTY DETAILS + PHOTOS + AVAILABILITY CALENDAR
// ===========================================================================
router.get(
  "/:id",
  optionalAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [property] = await db
        .select({
          id: properties.id,
          hostId: properties.hostId,
          title: properties.title,
          description: properties.description,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          countryCode: properties.countryCode,
          lat: sql<number>`ST_Y(${properties.location}::geometry)`,
          lng: sql<number>`ST_X(${properties.location}::geometry)`,
          maxGuests: properties.maxGuests,
          bedrooms: properties.bedrooms,
          beds: properties.beds,
          bedConfigurations: properties.bedConfigurations,
          bathrooms: properties.bathrooms,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weekendDays: properties.weekendDays,
          weeklyDiscountPercent: properties.weeklyDiscountPercent,
          monthlyDiscountPercent: properties.monthlyDiscountPercent,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
          cleaningFeeCents: properties.cleaningFeeCents,
          securityDepositCents: properties.securityDepositCents,
          cancellationPolicy: properties.cancellationPolicy,
          amenities: properties.amenities,
          vacationExperiences: properties.vacationExperiences,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          managementMode: properties.managementMode,
          hasExternalCalendarSync: sql<boolean>`(${properties.airbnbIcalUrl} IS NOT NULL OR ${properties.vrboIcalUrl} IS NOT NULL OR ${properties.ownerrezIcalUrl} IS NOT NULL)`,
          externalCalendarSyncedAt: properties.externalCalendarSyncedAt,
          status: properties.status,
        })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!property || property.status === "ARCHIVED") {
        return res.status(404).json({ error: "Property not found" });
      }

      const viewer = req.currentUser;
      const isOwnerOrAdmin = Boolean(
        viewer && (viewer.id === property.hostId || viewer.role === "ADMIN")
      );
      if (property.status !== "ACTIVE" && !isOwnerOrAdmin) {
        return res.status(404).json({ error: "Property not found" });
      }

      let hostStripeConnected: boolean | undefined;
      if (isOwnerOrAdmin) {
        if (isTestFakePayoutEnabled()) {
          hostStripeConnected = true;
        } else {
          const [hostRow] = await db
            .select({ stripeConnectAccountId: users.stripeConnectAccountId })
            .from(users)
            .where(eq(users.id, property.hostId))
            .limit(1);
          hostStripeConnected = Boolean(hostRow?.stripeConnectAccountId);
        }
      }

      // Never block initial page load on external Airbnb/Vrbo HTTP calls;
      // tell the UI if a background refresh should run asynchronously.
      const calendarSyncStale = isExternalCalendarStale({
        airbnbIcalUrl: property.airbnbIcalUrl,
        vrboIcalUrl: property.vrboIcalUrl,
        ownerrezIcalUrl: property.ownerrezIcalUrl,
        externalCalendarSyncedAt: property.externalCalendarSyncedAt,
      });

      const [photos, photoSeasons, blocks, dateRestrictions, rateOverrides, journalHighlights, taxRules] = await Promise.all([
        db
          .select()
          .from(propertyPhotos)
          .where(eq(propertyPhotos.propertyId, id))
          .orderBy(asc(propertyPhotos.displayOrder)),
        (async () => {
          try {
            return await db
              .select()
              .from(propertyPhotoSeasons)
              .where(eq(propertyPhotoSeasons.propertyId, id))
              .orderBy(asc(propertyPhotoSeasons.displayOrder), asc(propertyPhotoSeasons.createdAt));
          } catch {
            return [];
          }
        })(),
        db
          .select({
            id: propertyCalendarBlocks.id,
            blockedDates: propertyCalendarBlocks.blockedDates,
            reason: propertyCalendarBlocks.reason,
            externalSource: propertyCalendarBlocks.externalSource,
          })
          .from(propertyCalendarBlocks)
          .where(
            and(
              eq(propertyCalendarBlocks.propertyId, id),
              sql`upper(${propertyCalendarBlocks.blockedDates}) >= CURRENT_DATE`
            )
          ),
        (async () => {
          try {
            return await db
              .select({
                id: propertyDateRestrictions.id,
                restrictedDate: propertyDateRestrictions.restrictedDate,
                noCheckIn: propertyDateRestrictions.noCheckIn,
                noCheckOut: propertyDateRestrictions.noCheckOut,
                repeatAnnually: propertyDateRestrictions.repeatAnnually,
                label: propertyDateRestrictions.label,
              })
              .from(propertyDateRestrictions)
              .where(eq(propertyDateRestrictions.propertyId, id))
              .orderBy(asc(propertyDateRestrictions.restrictedDate));
          } catch {
            return [];
          }
        })(),
        db
          .select()
          .from(propertyRateOverrides)
          .where(
            and(
              eq(propertyRateOverrides.propertyId, id),
              sql`upper(${propertyRateOverrides.dateRange}) >= CURRENT_DATE`
            )
          ),
        db
          .select({
            id: propertyJournalHighlights.id,
            headline: propertyJournalHighlights.headline,
            highlightText: propertyJournalHighlights.highlightText,
            guestFirstName: propertyJournalHighlights.guestFirstName,
            stayMonthLabel: propertyJournalHighlights.stayMonthLabel,
            displayOrder: propertyJournalHighlights.displayOrder,
          })
          .from(propertyJournalHighlights)
          .where(
            and(
              eq(propertyJournalHighlights.propertyId, id),
              eq(propertyJournalHighlights.isSelected, true)
            )
          )
          .orderBy(
            asc(propertyJournalHighlights.displayOrder),
            desc(propertyJournalHighlights.createdAt)
          )
          .limit(MAX_SELECTED_JOURNAL_HIGHLIGHTS),
        db
          .select({
            id: propertyTaxRules.id,
            name: propertyTaxRules.name,
            taxType: propertyTaxRules.taxType,
            rateBasisPoints: propertyTaxRules.rateBasisPoints,
            flatAmountCents: propertyTaxRules.flatAmountCents,
            appliesToCleaningFee: propertyTaxRules.appliesToCleaningFee,
          })
          .from(propertyTaxRules)
          .where(
            and(
              eq(propertyTaxRules.propertyId, id),
              eq(propertyTaxRules.isActive, true)
            )
          )
          .orderBy(asc(propertyTaxRules.name))
          .catch(() => []),
      ]);

      const rawCheckIn = typeof req.query.checkIn === "string" ? req.query.checkIn.trim() : null;
      const targetPhotoDate =
        rawCheckIn && /^\d{4}-\d{2}-\d{2}$/.test(rawCheckIn) ? rawCheckIn : new Date();
      const resolvedGallery = resolveSeasonalPhotos(photos, photoSeasons, targetPhotoDate);

      const {
        airbnbIcalUrl: _airbnbIcalUrl,
        vrboIcalUrl: _vrboIcalUrl,
        ownerrezIcalUrl: _ownerrezIcalUrl,
        ...publicProperty
      } = property;

      return res.status(200).json({
        property: publicProperty,
        previewMode: property.status !== "ACTIVE",
        ...(hostStripeConnected !== undefined ? { hostStripeConnected } : {}),
        photos: resolvedGallery.photos,
        activePhotoSeason: resolvedGallery.activeSeason,
        photoSeasons,
        journalHighlights,
        taxRules,
        calendar: {
          blockedRanges: blocks,
          rateOverrides,
          dateRestrictions,
          syncStale: calendarSyncStale,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// Non-blocking background refresh endpoint called by the UI after initial render
router.get(
  "/:id/calendar/refresh",
  validate({ params: propertyIdParamSchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [property] = await db
        .select({
          id: properties.id,
          status: properties.status,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          externalCalendarSyncedAt: properties.externalCalendarSyncedAt,
        })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!property || property.status === "ARCHIVED") {
        return res.status(404).json({ error: "Property not found" });
      }

      let refreshed = await syncPropertyExternalCalendarsIfStale({
        propertyId: property.id,
        airbnbIcalUrl: property.airbnbIcalUrl,
        vrboIcalUrl: property.vrboIcalUrl,
        ownerrezIcalUrl: property.ownerrezIcalUrl,
        externalCalendarSyncedAt: property.externalCalendarSyncedAt,
      });

      if (property.ownerrezPropertyId) {
        const { syncOwnerRezPropertyCalendar } = await import("../services/ownerrez.service.js");
        await syncOwnerRezPropertyCalendar(property.id)
          .then(() => {
            refreshed = true;
          })
          .catch(() => {});
      }

      const blocks = await db
        .select({
          id: propertyCalendarBlocks.id,
          blockedDates: propertyCalendarBlocks.blockedDates,
          reason: propertyCalendarBlocks.reason,
          externalSource: propertyCalendarBlocks.externalSource,
        })
        .from(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.propertyId, id),
            sql`upper(${propertyCalendarBlocks.blockedDates}) >= CURRENT_DATE`
          )
        );

      return res.status(200).json({
        refreshed,
        blockedRanges: blocks,
        syncedAt: refreshed
          ? new Date().toISOString()
          : property.externalCalendarSyncedAt?.toISOString() ?? null,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. CREATE PROPERTY LISTING (HOST — DRAFT STATUS)
// ===========================================================================
router.post(
  "/",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: createPropertySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof createPropertySchema>;

      const contentCheck = await verifyTextFieldsPg13(
        [
          { label: "Listing Title", value: body.title },
          { label: "Listing Description", value: body.description },
          {
            label: "Amenities",
            value: Array.isArray(body.amenities) ? body.amenities.join(", ") : null,
          },
          {
            label: "Room Labels",
            value: Array.isArray(body.bedConfigurations)
              ? body.bedConfigurations
                  .map((item) => item.roomLabel)
                  .filter(Boolean)
                  .join(", ")
              : null,
          },
        ],
        { context: "property listing" }
      );
      if (!contentCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("property listing", contentCheck));
      }

      const airbnbCheck = validateExternalIcalUrl(body.airbnbIcalUrl, "AIRBNB");
      if (!airbnbCheck.valid) {
        return res.status(400).json({ error: airbnbCheck.error });
      }
      const vrboCheck = validateExternalIcalUrl(body.vrboIcalUrl, "VRBO");
      if (!vrboCheck.valid) {
        return res.status(400).json({ error: vrboCheck.error });
      }
      const ownerrezCheck = validateOwnerRezIcalUrl(
        body.ownerrezIcalUrl,
        isMockCalendarSimulatorEnabled()
      );
      if (!ownerrezCheck.valid) {
        return res.status(400).json({ error: ownerrezCheck.error });
      }

      const hostDefault = resolveHostDefaultPricingStrategy(user.defaultPricingStrategy);
      const effectiveStrategy = body.pricingStrategy ?? hostDefault.pricingStrategy;
      const usesAiOverride = Boolean(
        body.rateOverrides?.some((ov) => ov.pricingMode === "AI_ADJUSTED")
      );
      const usesAiProfile = Boolean(body.aiPricingProfile);
      if (
        (effectiveStrategy === "AI_DYNAMIC" || usesAiOverride || usesAiProfile) &&
        !isHostPlusMember(user)
      ) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use AI Smart Pricing features.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      if (effectiveStrategy === "AI_DYNAMIC") {
        if (
          typeof body.aiMinNightlyRateCents !== "number" ||
          !Number.isFinite(body.aiMinNightlyRateCents) ||
          body.aiMinNightlyRateCents < 100
        ) {
          return res.status(400).json({
            error:
              "A Minimum Price Floor is required when AI Smart Pricing is enabled so your nightly rate can never drop below your break-even price.",
            code: "AI_MIN_FLOOR_REQUIRED",
          });
        }
        if (
          typeof body.aiMaxNightlyRateCents === "number" &&
          body.aiMaxNightlyRateCents < body.aiMinNightlyRateCents
        ) {
          return res.status(400).json({
            error: "Maximum Price Ceiling must be greater than or equal to your Minimum Price Floor.",
            code: "AI_MAX_BELOW_MIN",
          });
        }
      }

      const aiAdjType =
        body.aiPriceAdjustmentType ?? hostDefault.aiPriceAdjustmentType ?? "DOLLARS";
      const aiAdjVal =
        body.aiPriceAdjustmentValue ?? hostDefault.aiPriceAdjustmentValue ?? 0;
      const effectiveAiSuggested =
        effectiveStrategy === "AI_DYNAMIC"
          ? body.aiSuggestedNightlyRateCents ?? body.baseNightlyRateCents
          : body.aiSuggestedNightlyRateCents ?? null;
      const effectiveBaseRateCents =
        effectiveStrategy === "AI_DYNAMIC" && effectiveAiSuggested
          ? applyAiPriceAdjustment(
              effectiveAiSuggested,
              aiAdjType,
              aiAdjVal,
              body.aiMinNightlyRateCents,
              body.aiMaxNightlyRateCents
            )
          : body.baseNightlyRateCents;

      const effectiveWeekendDays = sanitizeWeekendDays(
        body.weekendDays ?? hostDefault.weekendDays
      );
      const effectiveWeekendNightlyRateCents = strategySupportsWeekendRates(effectiveStrategy)
        ? body.weekendNightlyRateCents !== undefined
          ? body.weekendNightlyRateCents
          : hostDefault.weekendPremiumPercent > 0
          ? Math.round(effectiveBaseRateCents * (1 + hostDefault.weekendPremiumPercent / 100))
          : null
        : null;
      const effectiveWeeklyDiscount = strategySupportsLengthOfStayDiscounts(effectiveStrategy)
        ? body.weeklyDiscountPercent ?? hostDefault.weeklyDiscountPercent
        : 0;
      const effectiveMonthlyDiscount = strategySupportsLengthOfStayDiscounts(effectiveStrategy)
        ? body.monthlyDiscountPercent ?? hostDefault.monthlyDiscountPercent
        : 0;
      const effectiveMinNights = body.minNights ?? hostDefault.minNights;
      const effectiveMaxNights = Math.max(
        effectiveMinNights,
        body.maxNights ?? hostDefault.maxNights
      );

      const bedSummary = summarizeBedConfigurations(body.bedConfigurations);
      const effectiveMaxGuests = bedSummary ? bedSummary.maxGuests : body.maxGuests;
      const effectiveBeds = bedSummary ? bedSummary.totalBeds : body.beds;

      const [created] = await db
        .insert(properties)
        .values({
          hostId: user.id,
          title: body.title,
          description: body.description,
          propertyType: body.propertyType,
          addressLine1: body.addressLine1,
          addressLine2: body.addressLine2 ?? null,
          city: body.city,
          stateProvince: body.stateProvince,
          postalCode: body.postalCode,
          countryCode: body.countryCode,
          location: sql`ST_SetSRID(ST_MakePoint(${body.lng}, ${body.lat}), 4326)::geography`,
          maxGuests: effectiveMaxGuests,
          bedrooms: body.bedrooms,
          beds: effectiveBeds,
          bedConfigurations: body.bedConfigurations ?? [],
          bathrooms: body.bathrooms.toFixed(1),
          baseNightlyRateCents: effectiveBaseRateCents,
          pricingStrategy: effectiveStrategy,
          aiSuggestedNightlyRateCents: effectiveAiSuggested,
          aiPriceAdjustmentType: aiAdjType,
          aiPriceAdjustmentValue: aiAdjVal,
          aiMinNightlyRateCents: body.aiMinNightlyRateCents ?? null,
          aiMaxNightlyRateCents: body.aiMaxNightlyRateCents ?? null,
          aiPricingRationale: body.aiPricingRationale ?? null,
          aiPricingUpdatedAt: effectiveAiSuggested ? new Date() : null,
          aiPricingProfile: sanitizeAiPricingProfile(body.aiPricingProfile),
          weekendNightlyRateCents: effectiveWeekendNightlyRateCents,
          weekendDays: effectiveWeekendDays,
          weeklyDiscountPercent: effectiveWeeklyDiscount,
          monthlyDiscountPercent: effectiveMonthlyDiscount,
          minNights: effectiveMinNights,
          maxNights: effectiveMaxNights,
          cleaningFeeCents: body.cleaningFeeCents,
          securityDepositCents: body.securityDepositCents,
          cancellationPolicy:
            body.cancellationPolicy ?? user.defaultCancellationPolicy ?? "MODERATE",
          amenities: body.amenities,
          vacationExperiences: body.vacationExperiences,
          airbnbIcalUrl: airbnbCheck.normalized,
          vrboIcalUrl: vrboCheck.normalized,
          managementMode: body.managementMode ?? user.defaultManagementMode ?? "VMP",
          ownerrezPropertyId: body.ownerrezPropertyId ?? null,
          ownerrezIcalUrl: ownerrezCheck.normalized,
          icalExportToken: generateIcalExportToken(),
          status: "DRAFT",
        })
        .returning({ id: properties.id, status: properties.status });

      if (
        created &&
        strategySupportsSeasonalOverrides(effectiveStrategy) &&
        body.rateOverrides &&
        body.rateOverrides.length > 0
      ) {
        await db.insert(propertyRateOverrides).values(
          body.rateOverrides.map((ov) => {
            const isAiMode = ov.pricingMode === "AI_ADJUSTED";
            const aiSuggested = isAiMode
              ? ov.aiSuggestedRateCents ?? ov.nightlyRateCents
              : null;
            const computedRate =
              isAiMode && aiSuggested
                ? applyAiPriceAdjustment(aiSuggested, ov.adjustmentType, ov.adjustmentValue)
                : ov.nightlyRateCents;
            return {
              propertyId: created.id,
              dateRange: `[${ov.startDate},${ov.endDate})`,
              nightlyRateCents: computedRate,
              label: ov.label ?? null,
              minNights: ov.minNights ?? null,
              pricingMode: ov.pricingMode,
              aiSuggestedRateCents: aiSuggested,
              adjustmentType: ov.adjustmentType,
              adjustmentValue: ov.adjustmentValue,
              aiRationale: ov.aiRationale ?? null,
              repeatAnnually: ov.repeatAnnually ?? isAiMode,
            };
          })
        );
      }

      if (
        created &&
        (airbnbCheck.normalized || vrboCheck.normalized || ownerrezCheck.normalized)
      ) {
        void syncPropertyExternalCalendars(created.id).catch((err) => {
          console.warn(`Initial calendar sync failed for property ${created.id}:`, err);
        });
      }

      return res.status(201).json({ property: created });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3b. OWNER EDIT LOAD & FULL PROPERTY UPDATE (PUT /api/properties/:id)
// ===========================================================================
router.get(
  "/:id/edit",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [property] = await db
        .select({
          id: properties.id,
          hostId: properties.hostId,
          title: properties.title,
          description: properties.description,
          propertyType: properties.propertyType,
          addressLine1: properties.addressLine1,
          addressLine2: properties.addressLine2,
          city: properties.city,
          stateProvince: properties.stateProvince,
          postalCode: properties.postalCode,
          countryCode: properties.countryCode,
          lat: sql<number>`ST_Y(${properties.location}::geometry)`,
          lng: sql<number>`ST_X(${properties.location}::geometry)`,
          maxGuests: properties.maxGuests,
          bedrooms: properties.bedrooms,
          beds: properties.beds,
          bedConfigurations: properties.bedConfigurations,
          bathrooms: properties.bathrooms,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          aiSuggestedNightlyRateCents: properties.aiSuggestedNightlyRateCents,
          aiPriceAdjustmentType: properties.aiPriceAdjustmentType,
          aiPriceAdjustmentValue: properties.aiPriceAdjustmentValue,
          aiMinNightlyRateCents: properties.aiMinNightlyRateCents,
          aiMaxNightlyRateCents: properties.aiMaxNightlyRateCents,
          aiPricingRationale: properties.aiPricingRationale,
          aiPricingProfile: properties.aiPricingProfile,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weekendDays: properties.weekendDays,
          weeklyDiscountPercent: properties.weeklyDiscountPercent,
          monthlyDiscountPercent: properties.monthlyDiscountPercent,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
          cleaningFeeCents: properties.cleaningFeeCents,
          securityDepositCents: properties.securityDepositCents,
          cancellationPolicy: properties.cancellationPolicy,
          amenities: properties.amenities,
          vacationExperiences: properties.vacationExperiences,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
          status: properties.status,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!property) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [photos, photoSeasons] = await Promise.all([
        db
          .select({
            id: propertyPhotos.id,
            storageUrl: propertyPhotos.storageUrl,
            caption: propertyPhotos.caption,
            displayOrder: propertyPhotos.displayOrder,
            isCover: propertyPhotos.isCover,
          })
          .from(propertyPhotos)
          .where(eq(propertyPhotos.propertyId, property.id))
          .orderBy(desc(propertyPhotos.isCover), asc(propertyPhotos.displayOrder)),
        (async () => {
          try {
            return await db
              .select()
              .from(propertyPhotoSeasons)
              .where(eq(propertyPhotoSeasons.propertyId, property.id))
              .orderBy(asc(propertyPhotoSeasons.displayOrder), asc(propertyPhotoSeasons.createdAt));
          } catch {
            return [];
          }
        })(),
      ]);

      return res.status(200).json({ property, photos, photoSeasons });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:id",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: createPropertySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createPropertySchema>;

      const contentCheck = await verifyTextFieldsPg13(
        [
          { label: "Listing Title", value: body.title },
          { label: "Listing Description", value: body.description },
          {
            label: "Amenities",
            value: Array.isArray(body.amenities) ? body.amenities.join(", ") : null,
          },
          {
            label: "Room Labels",
            value: Array.isArray(body.bedConfigurations)
              ? body.bedConfigurations
                  .map((item) => item.roomLabel)
                  .filter(Boolean)
                  .join(", ")
              : null,
          },
        ],
        { context: "property listing" }
      );
      if (!contentCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("property listing", contentCheck));
      }

      const airbnbCheck = validateExternalIcalUrl(body.airbnbIcalUrl, "AIRBNB");
      if (!airbnbCheck.valid) {
        return res.status(400).json({ error: airbnbCheck.error });
      }
      const vrboCheck = validateExternalIcalUrl(body.vrboIcalUrl, "VRBO");
      if (!vrboCheck.valid) {
        return res.status(400).json({ error: vrboCheck.error });
      }
      const ownerrezCheck = validateOwnerRezIcalUrl(
        body.ownerrezIcalUrl,
        isMockCalendarSimulatorEnabled()
      );
      if (!ownerrezCheck.valid) {
        return res.status(400).json({ error: ownerrezCheck.error });
      }

      const [existing] = await db
        .select({
          id: properties.id,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezPropertyId: properties.ownerrezPropertyId,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      if (
        (body.pricingStrategy === "AI_DYNAMIC" || Boolean(body.aiPricingProfile)) &&
        !isHostPlusMember(user)
      ) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Smart Pricing Agent.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      if (body.pricingStrategy === "AI_DYNAMIC") {
        if (
          typeof body.aiMinNightlyRateCents !== "number" ||
          !Number.isFinite(body.aiMinNightlyRateCents) ||
          body.aiMinNightlyRateCents < 100
        ) {
          return res.status(400).json({
            error:
              "A Minimum Price Floor is required when AI Smart Pricing is enabled so your nightly rate can never drop below your break-even price.",
            code: "AI_MIN_FLOOR_REQUIRED",
          });
        }
        if (
          typeof body.aiMaxNightlyRateCents === "number" &&
          body.aiMaxNightlyRateCents < body.aiMinNightlyRateCents
        ) {
          return res.status(400).json({
            error: "Maximum Price Ceiling must be greater than or equal to your Minimum Price Floor.",
            code: "AI_MAX_BELOW_MIN",
          });
        }
      }

      const nextAiAdjType = body.aiPriceAdjustmentType ?? "DOLLARS";
      const nextAiAdjVal = body.aiPriceAdjustmentValue ?? 0;
      const nextEffectiveBaseCents =
        body.pricingStrategy === "AI_DYNAMIC" && body.aiSuggestedNightlyRateCents
          ? applyAiPriceAdjustment(
              body.aiSuggestedNightlyRateCents,
              nextAiAdjType,
              nextAiAdjVal,
              body.aiMinNightlyRateCents,
              body.aiMaxNightlyRateCents
            )
          : body.baseNightlyRateCents;

      const bedSummary = summarizeBedConfigurations(body.bedConfigurations);
      const effectiveMaxGuests = bedSummary ? bedSummary.maxGuests : body.maxGuests;
      const effectiveBeds = bedSummary ? bedSummary.totalBeds : body.beds;

      const [updated] = await db
        .update(properties)
        .set({
          title: body.title,
          description: body.description,
          propertyType: body.propertyType,
          addressLine1: body.addressLine1,
          addressLine2: body.addressLine2 ?? null,
          city: body.city,
          stateProvince: body.stateProvince,
          postalCode: body.postalCode,
          countryCode: body.countryCode,
          location: sql`ST_SetSRID(ST_MakePoint(${body.lng}, ${body.lat}), 4326)::geography`,
          maxGuests: effectiveMaxGuests,
          bedrooms: body.bedrooms,
          beds: effectiveBeds,
          ...(body.bedConfigurations !== undefined
            ? { bedConfigurations: body.bedConfigurations }
            : {}),
          bathrooms: body.bathrooms.toFixed(1),
          baseNightlyRateCents: nextEffectiveBaseCents,
          ...(body.pricingStrategy !== undefined
            ? {
                pricingStrategy: body.pricingStrategy,
                ...(body.aiSuggestedNightlyRateCents !== undefined
                  ? {
                      aiSuggestedNightlyRateCents: body.aiSuggestedNightlyRateCents,
                      aiPricingUpdatedAt: body.aiSuggestedNightlyRateCents ? new Date() : null,
                    }
                  : {}),
                ...(body.aiPriceAdjustmentType !== undefined
                  ? { aiPriceAdjustmentType: body.aiPriceAdjustmentType }
                  : {}),
                ...(body.aiPriceAdjustmentValue !== undefined
                  ? { aiPriceAdjustmentValue: body.aiPriceAdjustmentValue }
                  : {}),
                ...(body.aiMinNightlyRateCents !== undefined
                  ? { aiMinNightlyRateCents: body.aiMinNightlyRateCents }
                  : {}),
                ...(body.aiMaxNightlyRateCents !== undefined
                  ? { aiMaxNightlyRateCents: body.aiMaxNightlyRateCents }
                  : {}),
                ...(body.aiPricingRationale !== undefined
                  ? { aiPricingRationale: body.aiPricingRationale }
                  : {}),
                ...(body.aiPricingProfile !== undefined
                  ? { aiPricingProfile: sanitizeAiPricingProfile(body.aiPricingProfile) }
                  : {}),
                weekendNightlyRateCents: strategySupportsWeekendRates(body.pricingStrategy)
                  ? body.weekendNightlyRateCents ?? null
                  : null,
                weekendDays: sanitizeWeekendDays(body.weekendDays),
                weeklyDiscountPercent: strategySupportsLengthOfStayDiscounts(body.pricingStrategy)
                  ? body.weeklyDiscountPercent ?? 0
                  : 0,
                monthlyDiscountPercent: strategySupportsLengthOfStayDiscounts(body.pricingStrategy)
                  ? body.monthlyDiscountPercent ?? 0
                  : 0,
                minNights: body.minNights ?? 1,
                maxNights: Math.max(body.minNights ?? 1, body.maxNights ?? 30),
              }
            : {}),
          cleaningFeeCents: body.cleaningFeeCents,
          securityDepositCents: body.securityDepositCents,
          ...(body.cancellationPolicy ? { cancellationPolicy: body.cancellationPolicy } : {}),
          amenities: body.amenities,
          vacationExperiences: body.vacationExperiences,
          airbnbIcalUrl: airbnbCheck.normalized,
          vrboIcalUrl: vrboCheck.normalized,
          ...(body.managementMode !== undefined ? { managementMode: body.managementMode } : {}),
          ...(body.ownerrezPropertyId !== undefined
            ? { ownerrezPropertyId: body.ownerrezPropertyId || null }
            : {}),
          ...(body.ownerrezIcalUrl !== undefined
            ? { ownerrezIcalUrl: ownerrezCheck.normalized }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          title: properties.title,
          status: properties.status,
          updatedAt: properties.updatedAt,
        });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const icalChanged =
        existing.airbnbIcalUrl !== airbnbCheck.normalized ||
        existing.vrboIcalUrl !== vrboCheck.normalized ||
        (body.ownerrezIcalUrl !== undefined && existing.ownerrezIcalUrl !== ownerrezCheck.normalized);
      if (
        icalChanged &&
        (airbnbCheck.normalized || vrboCheck.normalized || ownerrezCheck.normalized)
      ) {
        void syncPropertyExternalCalendars(updated.id).catch((err) => {
          console.warn(`Calendar sync after property edit failed for ${updated.id}:`, err);
        });
      }

      return res.status(200).json({ property: updated });
    } catch (err) {
      next(err);
    }
  }
);

async function archiveOwnedProperty(propertyId: string, hostId: string): Promise<
  | { ok: false; statusCode: 404 | 409; error: string }
  | {
      ok: true;
      property: {
        id: string;
        status: "ARCHIVED";
        archivedAt: Date;
        deleteAfter: string;
        retentionYears: number;
      };
    }
> {
  const [owned] = await db
    .select({
      id: properties.id,
      status: properties.status,
      archivedAt: properties.archivedAt,
      featuredSubscriptionId: properties.featuredSubscriptionId,
    })
    .from(properties)
    .where(and(eq(properties.id, propertyId), eq(properties.hostId, hostId)))
    .limit(1);

  if (!owned) {
    return { ok: false, statusCode: 404, error: "Property not found or unauthorized" };
  }

  // Block removal while there are active or upcoming guest reservations
  const [activeBooking] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.propertyId, owned.id),
        inArray(bookings.status, ["CONFIRMED", "PENDING_PAYMENT"]),
        sql`upper(${bookings.stayDates}) > CURRENT_DATE`
      )
    )
    .limit(1);

  if (activeBooking) {
    return {
      ok: false,
      statusCode: 409,
      error:
        "This property has active or upcoming reservations and cannot be removed until those stays complete or are cancelled.",
    };
  }

  if (owned.featuredSubscriptionId) {
    try {
      await stripe.subscriptions.cancel(owned.featuredSubscriptionId);
    } catch (stripeErr) {
      console.warn(
        `Unable to cancel featured subscription ${owned.featuredSubscriptionId} while archiving property ${owned.id}:`,
        stripeErr
      );
    }
  }

  const archivedAt = owned.status === "ARCHIVED" && owned.archivedAt ? owned.archivedAt : new Date();
  const [updated] = await db
    .update(properties)
    .set({
      status: "ARCHIVED",
      archivedAt,
      featuredUntil: null,
      featuredSubscriptionId: null,
      updatedAt: new Date(),
    })
    .where(and(eq(properties.id, owned.id), eq(properties.hostId, hostId)))
    .returning({
      id: properties.id,
      status: properties.status,
      archivedAt: properties.archivedAt,
    });

  if (!updated) {
    return { ok: false, statusCode: 404, error: "Property not found or unauthorized" };
  }

  const finalArchivedAt = updated.archivedAt ?? archivedAt;
  return {
    ok: true,
    property: {
      id: updated.id,
      status: "ARCHIVED",
      archivedAt: finalArchivedAt,
      deleteAfter: computeArchiveDeleteAfter(finalArchivedAt).toISOString(),
      retentionYears: PROPERTY_ARCHIVE_RETENTION_YEARS,
    },
  };
}

// ===========================================================================
// 4. PUBLISH, PAUSE, OR ARCHIVE LISTING (Enforces Stripe Connect Payout Setup)
// ===========================================================================
router.patch(
  "/:id/status",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: updateStatusSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { status } = req.body as z.infer<typeof updateStatusSchema>;

      if (status === "ARCHIVED") {
        const archived = await archiveOwnedProperty(id, user.id);
        if (!archived.ok) {
          return res.status(archived.statusCode).json({ error: archived.error });
        }
        return res.status(200).json({ property: archived.property });
      }

      if (status === "ACTIVE" && !user.stripeConnectAccountId) {
        return res.status(403).json({
          error: "Complete Stripe Connect payout onboarding before publishing a property",
        });
      }

      const [updated] = await db
        .update(properties)
        .set({ status, archivedAt: null, updatedAt: new Date() })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          status: properties.status,
          archivedAt: properties.archivedAt,
        });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      return res.status(200).json({
        property: {
          ...updated,
          deleteAfter: null,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4a. REMOVE PROPERTY (Archives for 3 years before automatic permanent deletion)
// ===========================================================================
router.delete(
  "/:id",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const archived = await archiveOwnedProperty(id, user.id);
      if (!archived.ok) {
        return res.status(archived.statusCode).json({ error: archived.error });
      }

      return res.status(200).json({
        property: archived.property,
        message: `Property removed and archived for ${PROPERTY_ARCHIVE_RETENTION_YEARS} years. It will be permanently deleted after ${archived.property.deleteAfter.slice(0, 10)}.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:id/cancellation-policy",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: updateCancellationPolicySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { cancellationPolicy } =
        req.body as z.infer<typeof updateCancellationPolicySchema>;

      const [updated] = await db
        .update(properties)
        .set({ cancellationPolicy, updatedAt: new Date() })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          cancellationPolicy: properties.cancellationPolicy,
        });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      return res.status(200).json({ property: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:id/experiences",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: updatePropertyExperiencesSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { vacationExperiences } =
        req.body as z.infer<typeof updatePropertyExperiencesSchema>;

      const [updated] = await db
        .update(properties)
        .set({ vacationExperiences, updatedAt: new Date() })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          vacationExperiences: properties.vacationExperiences,
        });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      return res.status(200).json({ property: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4b. TWO-WAY AIRBNB & VRBO ICAL CALENDAR SYNC + VMP ICAL EXPORT
// ===========================================================================
router.patch(
  "/:id/calendar-sync",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: updateCalendarSyncSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof updateCalendarSyncSchema>;

      const [existing] = await db
        .select({
          id: properties.id,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
          pricingSource: properties.pricingSource,
          icalExportToken: properties.icalExportToken,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const nextAirbnbRaw =
        body.airbnbIcalUrl !== undefined ? body.airbnbIcalUrl : existing.airbnbIcalUrl;
      const nextVrboRaw =
        body.vrboIcalUrl !== undefined ? body.vrboIcalUrl : existing.vrboIcalUrl;

      const airbnbCheck = validateExternalIcalUrl(nextAirbnbRaw, "AIRBNB");
      if (!airbnbCheck.valid) {
        return res.status(400).json({ error: airbnbCheck.error });
      }
      const vrboCheck = validateExternalIcalUrl(nextVrboRaw, "VRBO");
      if (!vrboCheck.valid) {
        return res.status(400).json({ error: vrboCheck.error });
      }

      const exportToken = existing.icalExportToken ?? generateIcalExportToken();

      const [updated] = await db
        .update(properties)
        .set({
          airbnbIcalUrl: airbnbCheck.normalized,
          vrboIcalUrl: vrboCheck.normalized,
          icalExportToken: exportToken,
          updatedAt: new Date(),
        })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
          pricingSource: properties.pricingSource,
          icalExportToken: properties.icalExportToken,
        });

      const syncSummary = await syncPropertyExternalCalendars(id);

      return res.status(200).json({
        property: {
          ...updated,
          externalCalendarSyncedAt: syncSummary.syncedAt,
        },
        sync: syncSummary,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/calendar-sync",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const syncSummary = await syncPropertyExternalCalendars(id);
      return res.status(200).json({ sync: syncSummary });
    } catch (err) {
      next(err);
    }
  }
);

// Test-only: simulate an Airbnb or Vrbo booking on custom dates (pre-synced or last-second unsynced)
router.post(
  "/:id/calendar-sync/mock-booking",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: createMockExternalBookingSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      if (!isMockCalendarSimulatorEnabled()) {
        return res.status(403).json({
          error: "Mock external bookings are only available in local and test environments",
        });
      }

      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createMockExternalBookingSchema>;

      const ownershipCondition =
        user.role === "ADMIN"
          ? eq(properties.id, id)
          : and(eq(properties.id, id), eq(properties.hostId, user.id));

      const [existing] = await db
        .select({
          id: properties.id,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
        })
        .from(properties)
        .where(ownershipCondition)
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const currentUrl =
        body.source === "AIRBNB" ? existing.airbnbIcalUrl : existing.vrboIcalUrl;
      const existingDates = parseMockIcalDatesFromUrl(currentUrl);
      const nextDates = [
        ...existingDates,
        { startDate: body.checkIn, endDate: body.checkOut },
      ];
      const nextMockUrl = buildMockIcalUrl(body.source, nextDates);

      await db
        .update(properties)
        .set({
          ...(body.source === "AIRBNB"
            ? { airbnbIcalUrl: nextMockUrl }
            : { vrboIcalUrl: nextMockUrl }),
          updatedAt: new Date(),
        })
        .where(eq(properties.id, existing.id));

      let blocksImported = 0;
      if (body.syncImmediately) {
        const sync = await syncPropertyExternalCalendars(existing.id);
        blocksImported = sync.blocksImported;
      }

      const finalDates = parseMockIcalDatesFromUrl(nextMockUrl);
      return res.status(201).json({
        propertyId: existing.id,
        source: body.source,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        syncedToCalendar: body.syncImmediately,
        blocksImported,
        mockUrl: nextMockUrl,
        mockBookings: finalDates,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:id/calendar-sync/mock-booking",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: deleteMockExternalBookingSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      if (!isMockCalendarSimulatorEnabled()) {
        return res.status(403).json({
          error: "Mock external bookings are only available in local and test environments",
        });
      }

      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof deleteMockExternalBookingSchema>;

      const ownershipCondition =
        user.role === "ADMIN"
          ? eq(properties.id, id)
          : and(eq(properties.id, id), eq(properties.hostId, user.id));

      const [existing] = await db
        .select({
          id: properties.id,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
        })
        .from(properties)
        .where(ownershipCondition)
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const currentUrl =
        body.source === "AIRBNB" ? existing.airbnbIcalUrl : existing.vrboIcalUrl;
      const existingDates = parseMockIcalDatesFromUrl(currentUrl);
      const remainingDates =
        body.checkIn && body.checkOut
          ? existingDates.filter(
              (d) => !(d.startDate === body.checkIn && d.endDate === body.checkOut)
            )
          : [];

      const nextMockUrl =
        remainingDates.length > 0 ? buildMockIcalUrl(body.source, remainingDates) : null;

      await db
        .update(properties)
        .set({
          ...(body.source === "AIRBNB"
            ? { airbnbIcalUrl: nextMockUrl }
            : { vrboIcalUrl: nextMockUrl }),
          updatedAt: new Date(),
        })
        .where(eq(properties.id, existing.id));

      await syncPropertyExternalCalendars(existing.id);

      return res.status(200).json({
        propertyId: existing.id,
        source: body.source,
        mockUrl: nextMockUrl,
        mockBookings: remainingDates,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/:id/calendar.ics",
  validate({ params: propertyIdParamSchema, query: icalExportQuerySchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { token } = res.locals.validatedQuery as z.infer<typeof icalExportQuerySchema>;

      const [property] = await db
        .select({
          id: properties.id,
          title: properties.title,
          icalExportToken: properties.icalExportToken,
        })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!property || !property.icalExportToken) {
        return res.status(404).send("Calendar not found");
      }

      const providedBuf = Buffer.from(token);
      const expectedBuf = Buffer.from(property.icalExportToken);
      if (
        providedBuf.length !== expectedBuf.length ||
        !timingSafeEqual(providedBuf, expectedBuf)
      ) {
        return res.status(403).send("Invalid calendar export token");
      }

      const blocks = await db
        .select({
          id: propertyCalendarBlocks.id,
          blockedDates: propertyCalendarBlocks.blockedDates,
          reason: propertyCalendarBlocks.reason,
          externalSource: propertyCalendarBlocks.externalSource,
        })
        .from(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.propertyId, id),
            sql`upper(${propertyCalendarBlocks.blockedDates}) >= CURRENT_DATE`
          )
        );

      const ics = generatePropertyIcalFeed({
        propertyId: property.id,
        propertyTitle: property.title,
        blocks,
      });

      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      return res.status(200).send(ics);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. HOST CALENDAR VIEW & MANUAL CALENDAR BLOCKS (View / Add / Remove)
// ===========================================================================
router.get(
  "/:id/host-calendar",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [prop] = await db
        .select({
          id: properties.id,
          title: properties.title,
          city: properties.city,
          stateProvince: properties.stateProvince,
          status: properties.status,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weekendDays: properties.weekendDays,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
          aiMinNightlyRateCents: properties.aiMinNightlyRateCents,
          aiMaxNightlyRateCents: properties.aiMaxNightlyRateCents,
          aiPricingProfile: properties.aiPricingProfile,
          airbnbIcalUrl: properties.airbnbIcalUrl,
          vrboIcalUrl: properties.vrboIcalUrl,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
          pricingSource: properties.pricingSource,
          icalExportToken: properties.icalExportToken,
          externalCalendarSyncedAt: properties.externalCalendarSyncedAt,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!prop) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [blocks, propertyBookings, rateOverrides, dateRestrictions] = await Promise.all([
        db
          .select({
            id: propertyCalendarBlocks.id,
            bookingId: propertyCalendarBlocks.bookingId,
            blockedDates: propertyCalendarBlocks.blockedDates,
            reason: propertyCalendarBlocks.reason,
            externalSource: propertyCalendarBlocks.externalSource,
            notes: propertyCalendarBlocks.notes,
            createdAt: propertyCalendarBlocks.createdAt,
          })
          .from(propertyCalendarBlocks)
          .where(eq(propertyCalendarBlocks.propertyId, prop.id))
          .orderBy(asc(propertyCalendarBlocks.blockedDates)),
        db
          .select({
            id: bookings.id,
            stayDates: bookings.stayDates,
            guestCount: bookings.guestCount,
            totalAmountCents: bookings.totalAmountCents,
            status: bookings.status,
            guestFirstName: users.firstName,
            guestLastName: users.lastName,
            guestEmail: users.email,
          })
          .from(bookings)
          .leftJoin(users, eq(bookings.guestId, users.id))
          .where(
            and(
              eq(bookings.propertyId, prop.id),
              inArray(bookings.status, ["CONFIRMED", "PENDING_PAYMENT", "COMPLETED"])
            )
          )
          .orderBy(asc(bookings.stayDates)),
        db
          .select({
            id: propertyRateOverrides.id,
            dateRange: propertyRateOverrides.dateRange,
            nightlyRateCents: propertyRateOverrides.nightlyRateCents,
            label: propertyRateOverrides.label,
            minNights: propertyRateOverrides.minNights,
            pricingMode: propertyRateOverrides.pricingMode,
            repeatAnnually: propertyRateOverrides.repeatAnnually,
          })
          .from(propertyRateOverrides)
          .where(eq(propertyRateOverrides.propertyId, prop.id))
          .orderBy(asc(propertyRateOverrides.dateRange)),
        (async () => {
          try {
            return await db
              .select({
                id: propertyDateRestrictions.id,
                restrictedDate: propertyDateRestrictions.restrictedDate,
                noCheckIn: propertyDateRestrictions.noCheckIn,
                noCheckOut: propertyDateRestrictions.noCheckOut,
                repeatAnnually: propertyDateRestrictions.repeatAnnually,
                label: propertyDateRestrictions.label,
              })
              .from(propertyDateRestrictions)
              .where(eq(propertyDateRestrictions.propertyId, prop.id))
              .orderBy(asc(propertyDateRestrictions.restrictedDate));
          } catch {
            return [];
          }
        })(),
      ]);

      return res.status(200).json({
        property: prop,
        blocks,
        bookings: propertyBookings.map((b) => ({
          id: b.id,
          stayDates: b.stayDates,
          guestCount: b.guestCount,
          totalAmountCents: b.totalAmountCents,
          status: b.status,
          guestName:
            [b.guestFirstName, b.guestLastName].filter(Boolean).join(" ").trim() ||
            b.guestEmail ||
            "Guest",
        })),
        rateOverrides,
        dateRestrictions,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/calendar/blocks",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: createCalendarBlockSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createCalendarBlockSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const halfOpenRange = `[${body.startDate},${body.endDate})`;

      // If dates overlap an existing booking or block, PostgreSQL throws 23P01 -> handled as 409 Conflict
      const [block] = await db
        .insert(propertyCalendarBlocks)
        .values({
          propertyId: owned.id,
          blockedDates: halfOpenRange,
          reason: body.reason,
          notes: body.notes ?? null,
        })
        .returning();

      return res.status(201).json({ block });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:id/calendar/blocks/:blockId",
  requireAuth,
  validate({
    params: z.object({ id: z.string().uuid(), blockId: z.string().uuid() }),
  }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id, blockId } = req.params as { id: string; blockId: string };

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      // Only allow deleting manual blocks (never delete guest BOOKED rows directly)
      const [deleted] = await db
        .delete(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.id, blockId),
            eq(propertyCalendarBlocks.propertyId, owned.id),
            sql`${propertyCalendarBlocks.reason} != 'BOOKED'`
          )
        )
        .returning({ id: propertyCalendarBlocks.id });

      if (!deleted) {
        return res.status(404).json({
          error: "Manual calendar block not found (active guest bookings cannot be deleted here)",
        });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

const createDateRestrictionSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD").optional(),
    noCheckIn: z.boolean().default(true),
    noCheckOut: z.boolean().default(true),
    repeatAnnually: z.boolean().default(false),
    label: z.string().trim().max(100).nullable().optional(),
  })
  .refine((d) => d.noCheckIn || d.noCheckOut, {
    message: "Select at least one restriction: No Check-In or No Check-Out",
    path: ["noCheckIn"],
  })
  .refine((d) => !d.endDate || d.endDate >= d.startDate, {
    message: "End date must be on or after start date",
    path: ["endDate"],
  });

router.post(
  "/:id/calendar/restrictions",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: createDateRestrictionSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createDateRestrictionSchema>;

      const [owned] = await db
        .select({ id: properties.id, hostId: properties.hostId })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!owned || (owned.hostId !== user.id && user.role !== "ADMIN")) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const targetDates = expandInclusiveDateRange(body.startDate, body.endDate);
      if (targetDates.length === 0) {
        return res.status(400).json({ error: "Invalid date selection" });
      }

      const saved = await db.transaction(async (tx) => {
        const rows = [];
        for (const restrictedDate of targetDates) {
          const [row] = await tx
            .insert(propertyDateRestrictions)
            .values({
              propertyId: owned.id,
              restrictedDate,
              noCheckIn: body.noCheckIn,
              noCheckOut: body.noCheckOut,
              repeatAnnually: body.repeatAnnually,
              label: body.label?.trim() || null,
            })
            .onConflictDoUpdate({
              target: [
                propertyDateRestrictions.propertyId,
                propertyDateRestrictions.restrictedDate,
              ],
              set: {
                noCheckIn: body.noCheckIn,
                noCheckOut: body.noCheckOut,
                repeatAnnually: body.repeatAnnually,
                label: body.label?.trim() || null,
              },
            })
            .returning({
              id: propertyDateRestrictions.id,
              restrictedDate: propertyDateRestrictions.restrictedDate,
              noCheckIn: propertyDateRestrictions.noCheckIn,
              noCheckOut: propertyDateRestrictions.noCheckOut,
              repeatAnnually: propertyDateRestrictions.repeatAnnually,
              label: propertyDateRestrictions.label,
            });
          if (row) rows.push(row);
        }
        return rows;
      });

      return res.status(201).json({ restrictions: saved });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:id/calendar/restrictions/:restrictionId",
  requireAuth,
  validate({
    params: z.object({ id: z.string().uuid(), restrictionId: z.string().uuid() }),
  }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id, restrictionId } = req.params as { id: string; restrictionId: string };
      const [owned] = await db
        .select({ id: properties.id, hostId: properties.hostId })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!owned || (owned.hostId !== user.id && user.role !== "ADMIN")) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [deleted] = await db
        .delete(propertyDateRestrictions)
        .where(
          and(
            eq(propertyDateRestrictions.id, restrictionId),
            eq(propertyDateRestrictions.propertyId, owned.id)
          )
        )
        .returning({ id: propertyDateRestrictions.id });

      if (!deleted) {
        return res.status(404).json({ error: "Date restriction not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 9. HOST PLUS: AI TRIP JOURNAL HIGHLIGHTS FOR PROPERTY PAGES
// ===========================================================================
const updateJournalHighlightsSelectionSchema = z.object({
  selectedIds: z
    .array(z.string().uuid())
    .max(
      MAX_SELECTED_JOURNAL_HIGHLIGHTS,
      `Select at most ${MAX_SELECTED_JOURNAL_HIGHLIGHTS} highlights to display on your property page`
    ),
});

router.get(
  "/:id/journal-highlights",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [highlights, journalCountRows] = await Promise.all([
        db
          .select({
            id: propertyJournalHighlights.id,
            journalId: propertyJournalHighlights.journalId,
            headline: propertyJournalHighlights.headline,
            highlightText: propertyJournalHighlights.highlightText,
            guestFirstName: propertyJournalHighlights.guestFirstName,
            stayMonthLabel: propertyJournalHighlights.stayMonthLabel,
            isSelected: propertyJournalHighlights.isSelected,
            displayOrder: propertyJournalHighlights.displayOrder,
            createdAt: propertyJournalHighlights.createdAt,
          })
          .from(propertyJournalHighlights)
          .where(eq(propertyJournalHighlights.propertyId, owned.id))
          .orderBy(
            desc(propertyJournalHighlights.isSelected),
            asc(propertyJournalHighlights.displayOrder),
            desc(propertyJournalHighlights.createdAt)
          ),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(tripJournals)
          .innerJoin(bookings, eq(tripJournals.bookingId, bookings.id))
          .where(and(eq(bookings.propertyId, owned.id), eq(tripJournals.isShared, true))),
      ]);

      return res.status(200).json({
        isHostPlus: isHostPlusMember(user),
        maxSelected: MAX_SELECTED_JOURNAL_HIGHLIGHTS,
        sharedJournalCount: journalCountRows[0]?.count ?? 0,
        highlights,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/journal-highlights/extract",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to pull AI highlights from guest trip journals.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [owned] = await db
        .select({
          id: properties.id,
          title: properties.title,
          city: properties.city,
          stateProvince: properties.stateProvince,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const sharedJournals = await db
        .select({
          journalId: tripJournals.id,
          title: tripJournals.title,
          contentHtml: tripJournals.contentHtml,
          guestFirstName: users.firstName,
          checkInIso: sql<string>`lower(${bookings.stayDates})::text`,
        })
        .from(tripJournals)
        .innerJoin(bookings, eq(tripJournals.bookingId, bookings.id))
        .innerJoin(users, eq(tripJournals.userId, users.id))
        .where(and(eq(bookings.propertyId, owned.id), eq(tripJournals.isShared, true)))
        .orderBy(desc(tripJournals.updatedAt))
        .limit(25);

      const existingHighlights = await db
        .select({
          id: propertyJournalHighlights.id,
          journalId: propertyJournalHighlights.journalId,
          headline: propertyJournalHighlights.headline,
          highlightText: propertyJournalHighlights.highlightText,
          guestFirstName: propertyJournalHighlights.guestFirstName,
          stayMonthLabel: propertyJournalHighlights.stayMonthLabel,
          isSelected: propertyJournalHighlights.isSelected,
          displayOrder: propertyJournalHighlights.displayOrder,
          createdAt: propertyJournalHighlights.createdAt,
        })
        .from(propertyJournalHighlights)
        .where(eq(propertyJournalHighlights.propertyId, owned.id))
        .orderBy(
          desc(propertyJournalHighlights.isSelected),
          asc(propertyJournalHighlights.displayOrder),
          desc(propertyJournalHighlights.createdAt)
        );

      if (sharedJournals.length === 0) {
        return res.status(200).json({
          isHostPlus: true,
          maxSelected: MAX_SELECTED_JOURNAL_HIGHLIGHTS,
          sharedJournalCount: 0,
          generatedCount: 0,
          extractionMode: "AI",
          message:
            "No shared guest trip journals exist for this property yet. Once guests share a trip journal, AI can pull highlights here.",
          highlights: existingHighlights,
        });
      }

      const { highlights: extracted, extractionMode } =
        await extractTripJournalHighlights({
          propertyTitle: owned.title,
          propertyCity: owned.city,
          propertyState: owned.stateProvince,
          journals: sharedJournals,
        });

      const selectedTexts = new Set(
        existingHighlights
          .filter((h) => h.isSelected)
          .map((h) => h.highlightText.toLowerCase().trim())
      );

      const freshCandidates = extracted.filter(
        (candidate) => !selectedTexts.has(candidate.highlightText.toLowerCase().trim())
      );

      await db.transaction(async (tx) => {
        // Refresh unselected candidates while keeping already-selected highlights intact
        await tx
          .delete(propertyJournalHighlights)
          .where(
            and(
              eq(propertyJournalHighlights.propertyId, owned.id),
              eq(propertyJournalHighlights.isSelected, false)
            )
          );

        if (freshCandidates.length > 0) {
          const baseOrder = existingHighlights.filter((h) => h.isSelected).length;
          await tx.insert(propertyJournalHighlights).values(
            freshCandidates.map((item, idx) => ({
              propertyId: owned.id,
              journalId: item.journalId,
              headline: item.headline,
              highlightText: item.highlightText,
              guestFirstName: item.guestFirstName,
              stayMonthLabel: item.stayMonthLabel,
              isSelected: false,
              displayOrder: baseOrder + idx,
            }))
          );
        }
      });

      const updatedHighlights = await db
        .select({
          id: propertyJournalHighlights.id,
          journalId: propertyJournalHighlights.journalId,
          headline: propertyJournalHighlights.headline,
          highlightText: propertyJournalHighlights.highlightText,
          guestFirstName: propertyJournalHighlights.guestFirstName,
          stayMonthLabel: propertyJournalHighlights.stayMonthLabel,
          isSelected: propertyJournalHighlights.isSelected,
          displayOrder: propertyJournalHighlights.displayOrder,
          createdAt: propertyJournalHighlights.createdAt,
        })
        .from(propertyJournalHighlights)
        .where(eq(propertyJournalHighlights.propertyId, owned.id))
        .orderBy(
          desc(propertyJournalHighlights.isSelected),
          asc(propertyJournalHighlights.displayOrder),
          desc(propertyJournalHighlights.createdAt)
        );

      return res.status(200).json({
        isHostPlus: true,
        maxSelected: MAX_SELECTED_JOURNAL_HIGHLIGHTS,
        sharedJournalCount: sharedJournals.length,
        generatedCount: freshCandidates.length,
        extractionMode,
        highlights: updatedHighlights,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:id/journal-highlights/selection",
  requireAuth,
  validate({
    params: propertyIdParamSchema,
    body: updateJournalHighlightsSelectionSchema,
  }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to publish AI trip journal highlights on your property page.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { selectedIds } =
        req.body as z.infer<typeof updateJournalHighlightsSelectionSchema>;
      const uniqueSelectedIds = Array.from(new Set(selectedIds));

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(propertyJournalHighlights)
          .set({ isSelected: false, updatedAt: now })
          .where(eq(propertyJournalHighlights.propertyId, owned.id));

        if (uniqueSelectedIds.length > 0) {
          const validRows = await tx
            .select({ id: propertyJournalHighlights.id })
            .from(propertyJournalHighlights)
            .where(
              and(
                eq(propertyJournalHighlights.propertyId, owned.id),
                inArray(propertyJournalHighlights.id, uniqueSelectedIds)
              )
            );
          const validSet = new Set(validRows.map((r) => r.id));
          let order = 0;
          for (const highlightId of uniqueSelectedIds) {
            if (!validSet.has(highlightId)) continue;
            await tx
              .update(propertyJournalHighlights)
              .set({ isSelected: true, displayOrder: order, updatedAt: now })
              .where(
                and(
                  eq(propertyJournalHighlights.id, highlightId),
                  eq(propertyJournalHighlights.propertyId, owned.id)
                )
              );
            order += 1;
          }
        }
      });

      const updatedHighlights = await db
        .select({
          id: propertyJournalHighlights.id,
          journalId: propertyJournalHighlights.journalId,
          headline: propertyJournalHighlights.headline,
          highlightText: propertyJournalHighlights.highlightText,
          guestFirstName: propertyJournalHighlights.guestFirstName,
          stayMonthLabel: propertyJournalHighlights.stayMonthLabel,
          isSelected: propertyJournalHighlights.isSelected,
          displayOrder: propertyJournalHighlights.displayOrder,
          createdAt: propertyJournalHighlights.createdAt,
        })
        .from(propertyJournalHighlights)
        .where(eq(propertyJournalHighlights.propertyId, owned.id))
        .orderBy(
          desc(propertyJournalHighlights.isSelected),
          asc(propertyJournalHighlights.displayOrder),
          desc(propertyJournalHighlights.createdAt)
        );

      return res.status(200).json({
        highlights: updatedHighlights,
        selectedCount: updatedHighlights.filter((h) => h.isSelected).length,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 9. HOST PRICING STRATEGY & SEASONAL / HOLIDAY RATE OVERRIDES
// ===========================================================================
const updatePricingStrategySchema = z
  .object({
    pricingStrategy: z.enum(PRICING_STRATEGIES),
    baseNightlyRateCents: z.number().int().min(100).max(5_000_000),
    aiSuggestedNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiPriceAdjustmentType: z.enum(["DOLLARS", "PERCENT"]).default("DOLLARS"),
    aiPriceAdjustmentValue: z.number().int().min(-500_000).max(500_000).default(0),
    aiMinNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiMaxNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    aiPricingRationale: z.string().trim().max(600).nullable().optional(),
    aiPricingProfile: aiPricingProfileSchema.nullable().optional(),
    weekendNightlyRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    weekendDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([5, 6]),
    weeklyDiscountPercent: z.number().int().min(0).max(75).default(0),
    monthlyDiscountPercent: z.number().int().min(0).max(80).default(0),
    minNights: z.number().int().min(1).max(365).default(1),
    maxNights: z.number().int().min(1).max(365).default(30),
  })
  .refine((d) => d.maxNights >= d.minNights, {
    message: "Maximum nights must be greater than or equal to minimum nights",
    path: ["maxNights"],
  });

const createRateOverrideSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    nightlyRateCents: z.number().int().min(100).max(5_000_000),
    label: z.string().trim().max(100).nullable().optional(),
    minNights: z.number().int().min(1).max(365).nullable().optional(),
    pricingMode: z.enum(["FIXED", "AI_ADJUSTED"]).default("FIXED"),
    aiSuggestedRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    adjustmentType: z.enum(["DOLLARS", "PERCENT"]).default("DOLLARS"),
    adjustmentValue: z.number().int().min(-500_000).max(500_000).default(0),
    aiRationale: z.string().trim().max(500).nullable().optional(),
    repeatAnnually: z.boolean().optional(),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

const overrideParamSchema = z.object({
  id: z.string().uuid(),
  overrideId: z.string().uuid(),
});

router.get(
  "/:id/pricing-strategy",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [prop] = await db
        .select({
          id: properties.id,
          title: properties.title,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          bedrooms: properties.bedrooms,
          bathrooms: properties.bathrooms,
          maxGuests: properties.maxGuests,
          amenities: properties.amenities,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          aiSuggestedNightlyRateCents: properties.aiSuggestedNightlyRateCents,
          aiPriceAdjustmentType: properties.aiPriceAdjustmentType,
          aiPriceAdjustmentValue: properties.aiPriceAdjustmentValue,
          aiMinNightlyRateCents: properties.aiMinNightlyRateCents,
          aiMaxNightlyRateCents: properties.aiMaxNightlyRateCents,
          aiPricingRationale: properties.aiPricingRationale,
          aiPricingProfile: properties.aiPricingProfile,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weekendDays: properties.weekendDays,
          weeklyDiscountPercent: properties.weeklyDiscountPercent,
          monthlyDiscountPercent: properties.monthlyDiscountPercent,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!prop) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const overrides = await db
        .select({
          id: propertyRateOverrides.id,
          dateRange: propertyRateOverrides.dateRange,
          nightlyRateCents: propertyRateOverrides.nightlyRateCents,
          label: propertyRateOverrides.label,
          minNights: propertyRateOverrides.minNights,
          pricingMode: propertyRateOverrides.pricingMode,
          aiSuggestedRateCents: propertyRateOverrides.aiSuggestedRateCents,
          adjustmentType: propertyRateOverrides.adjustmentType,
          adjustmentValue: propertyRateOverrides.adjustmentValue,
          aiRationale: propertyRateOverrides.aiRationale,
          repeatAnnually: propertyRateOverrides.repeatAnnually,
          aiLastRefreshedAt: propertyRateOverrides.aiLastRefreshedAt,
          aiRefreshedForStartDate: propertyRateOverrides.aiRefreshedForStartDate,
        })
        .from(propertyRateOverrides)
        .where(eq(propertyRateOverrides.propertyId, prop.id))
        .orderBy(sql`lower(${propertyRateOverrides.dateRange}) ASC`);

      return res.status(200).json({
        property: prop,
        rateOverrides: overrides,
        strategies: PRICING_STRATEGY_OPTIONS,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:id/pricing-strategy",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: updatePricingStrategySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof updatePricingStrategySchema>;

      if (
        (body.pricingStrategy === "AI_DYNAMIC" || Boolean(body.aiPricingProfile)) &&
        !isHostPlusMember(user)
      ) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Smart Pricing Agent.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      if (body.pricingStrategy === "AI_DYNAMIC") {
        if (
          typeof body.aiMinNightlyRateCents !== "number" ||
          !Number.isFinite(body.aiMinNightlyRateCents) ||
          body.aiMinNightlyRateCents < 100
        ) {
          return res.status(400).json({
            error:
              "A Minimum Price Floor is required when AI Smart Pricing is enabled so your nightly rate can never drop below your break-even price.",
            code: "AI_MIN_FLOOR_REQUIRED",
          });
        }
        if (
          typeof body.aiMaxNightlyRateCents === "number" &&
          body.aiMaxNightlyRateCents < body.aiMinNightlyRateCents
        ) {
          return res.status(400).json({
            error: "Maximum Price Ceiling must be greater than or equal to your Minimum Price Floor.",
            code: "AI_MAX_BELOW_MIN",
          });
        }
      }

      const effectiveAiSuggested =
        body.pricingStrategy === "AI_DYNAMIC"
          ? body.aiSuggestedNightlyRateCents ?? body.baseNightlyRateCents
          : body.aiSuggestedNightlyRateCents ?? null;
      const effectiveBaseRateCents =
        body.pricingStrategy === "AI_DYNAMIC" && effectiveAiSuggested
          ? applyAiPriceAdjustment(
              effectiveAiSuggested,
              body.aiPriceAdjustmentType,
              body.aiPriceAdjustmentValue,
              body.aiMinNightlyRateCents,
              body.aiMaxNightlyRateCents
            )
          : body.baseNightlyRateCents;

      const [updated] = await db
        .update(properties)
        .set({
          pricingStrategy: body.pricingStrategy,
          baseNightlyRateCents: effectiveBaseRateCents,
          aiSuggestedNightlyRateCents: effectiveAiSuggested,
          aiPriceAdjustmentType: body.aiPriceAdjustmentType,
          aiPriceAdjustmentValue: body.aiPriceAdjustmentValue,
          aiMinNightlyRateCents: body.aiMinNightlyRateCents ?? null,
          aiMaxNightlyRateCents: body.aiMaxNightlyRateCents ?? null,
          aiPricingRationale: body.aiPricingRationale ?? null,
          aiPricingUpdatedAt: effectiveAiSuggested ? new Date() : null,
          ...(body.aiPricingProfile !== undefined
            ? { aiPricingProfile: sanitizeAiPricingProfile(body.aiPricingProfile) }
            : {}),
          weekendNightlyRateCents: body.weekendNightlyRateCents ?? null,
          weekendDays: sanitizeWeekendDays(body.weekendDays),
          weeklyDiscountPercent: body.weeklyDiscountPercent,
          monthlyDiscountPercent: body.monthlyDiscountPercent,
          minNights: body.minNights,
          maxNights: body.maxNights,
          updatedAt: new Date(),
        })
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .returning({
          id: properties.id,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          pricingStrategy: properties.pricingStrategy,
          aiSuggestedNightlyRateCents: properties.aiSuggestedNightlyRateCents,
          aiPriceAdjustmentType: properties.aiPriceAdjustmentType,
          aiPriceAdjustmentValue: properties.aiPriceAdjustmentValue,
          aiMinNightlyRateCents: properties.aiMinNightlyRateCents,
          aiMaxNightlyRateCents: properties.aiMaxNightlyRateCents,
          aiPricingRationale: properties.aiPricingRationale,
          aiPricingProfile: properties.aiPricingProfile,
          weekendNightlyRateCents: properties.weekendNightlyRateCents,
          weekendDays: properties.weekendDays,
          weeklyDiscountPercent: properties.weeklyDiscountPercent,
          monthlyDiscountPercent: properties.monthlyDiscountPercent,
          minNights: properties.minNights,
          maxNights: properties.maxNights,
        });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      return res.status(200).json({ property: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/rate-overrides",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: createRateOverrideSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createRateOverrideSchema>;

      if (body.pricingMode === "AI_ADJUSTED" && !isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use AI-generated seasonal pricing.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const isAiMode = body.pricingMode === "AI_ADJUSTED";
      const aiSuggested = isAiMode
        ? body.aiSuggestedRateCents ?? body.nightlyRateCents
        : null;
      const effectiveRateCents =
        isAiMode && aiSuggested
          ? applyAiPriceAdjustment(aiSuggested, body.adjustmentType, body.adjustmentValue)
          : body.nightlyRateCents;

      const rangeStr = `[${body.startDate},${body.endDate})`;
      const [created] = await db
        .insert(propertyRateOverrides)
        .values({
          propertyId: owned.id,
          dateRange: rangeStr,
          nightlyRateCents: effectiveRateCents,
          label: body.label?.trim() || null,
          minNights: body.minNights ?? null,
          pricingMode: body.pricingMode,
          aiSuggestedRateCents: aiSuggested,
          adjustmentType: body.adjustmentType,
          adjustmentValue: body.adjustmentValue,
          aiRationale: body.aiRationale ?? null,
          repeatAnnually: body.repeatAnnually ?? isAiMode,
        })
        .returning({
          id: propertyRateOverrides.id,
          dateRange: propertyRateOverrides.dateRange,
          nightlyRateCents: propertyRateOverrides.nightlyRateCents,
          label: propertyRateOverrides.label,
          minNights: propertyRateOverrides.minNights,
          pricingMode: propertyRateOverrides.pricingMode,
          aiSuggestedRateCents: propertyRateOverrides.aiSuggestedRateCents,
          adjustmentType: propertyRateOverrides.adjustmentType,
          adjustmentValue: propertyRateOverrides.adjustmentValue,
          aiRationale: propertyRateOverrides.aiRationale,
          repeatAnnually: propertyRateOverrides.repeatAnnually,
          aiLastRefreshedAt: propertyRateOverrides.aiLastRefreshedAt,
          aiRefreshedForStartDate: propertyRateOverrides.aiRefreshedForStartDate,
        });

      return res.status(201).json({ override: created });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/rate-overrides/refresh-ai",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to refresh AI seasonal pricing.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const summary = await refreshDueAiSeasonalRates({
        propertyId: owned.id,
        forceAllAiSeasons: true,
      });

      const overrides = await db
        .select({
          id: propertyRateOverrides.id,
          dateRange: propertyRateOverrides.dateRange,
          nightlyRateCents: propertyRateOverrides.nightlyRateCents,
          label: propertyRateOverrides.label,
          minNights: propertyRateOverrides.minNights,
          pricingMode: propertyRateOverrides.pricingMode,
          aiSuggestedRateCents: propertyRateOverrides.aiSuggestedRateCents,
          adjustmentType: propertyRateOverrides.adjustmentType,
          adjustmentValue: propertyRateOverrides.adjustmentValue,
          aiRationale: propertyRateOverrides.aiRationale,
          repeatAnnually: propertyRateOverrides.repeatAnnually,
          aiLastRefreshedAt: propertyRateOverrides.aiLastRefreshedAt,
          aiRefreshedForStartDate: propertyRateOverrides.aiRefreshedForStartDate,
        })
        .from(propertyRateOverrides)
        .where(eq(propertyRateOverrides.propertyId, owned.id))
        .orderBy(sql`lower(${propertyRateOverrides.dateRange}) ASC`);

      return res.status(200).json({ summary, rateOverrides: overrides });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:id/rate-overrides/:overrideId",
  requireAuth,
  validate({ params: overrideParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id, overrideId } = req.params as z.infer<typeof overrideParamSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [deleted] = await db
        .delete(propertyRateOverrides)
        .where(
          and(
            eq(propertyRateOverrides.id, overrideId),
            eq(propertyRateOverrides.propertyId, owned.id)
          )
        )
        .returning({ id: propertyRateOverrides.id });

      if (!deleted) {
        return res.status(404).json({ error: "Rate override not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:id/pricing-strategy/ai-suggest",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isHostPlusMember(user)) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to get AI-powered pricing strategy recommendations.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [owned] = await db
        .select({
          id: properties.id,
          title: properties.title,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          maxGuests: properties.maxGuests,
          amenities: properties.amenities,
        })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const recommendation = await suggestPricingStrategyWithAi({
        title: owned.title,
        propertyType: owned.propertyType,
        city: owned.city,
        stateProvince: owned.stateProvince,
        baseNightlyRateCents: owned.baseNightlyRateCents,
        maxGuests: owned.maxGuests,
        amenities: owned.amenities ?? [],
      });

      return res.status(200).json({ recommendation });
    } catch (err) {
      next(err);
    }
  }
);

export default router;