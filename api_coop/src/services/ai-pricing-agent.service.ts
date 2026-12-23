import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { bookings, properties, reviews } from "../db/schema.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import {
  applyPriceRoundingCents,
  getGoalBaselineMultiplier,
  getGoalOccupancyBias,
  getTierBaselineMultiplier,
  getTierPercentileGuidance,
  scaleSeasonalMultiplierForProfile,
  type AiPricingProfile,
  type ValueBooster,
} from "./ai-pricing-profile.js";
import {
  fetchLocalEventsForMarket,
  formatLocalEventsPromptBlock,
  type LocalDemandEvent,
} from "./local-events.service.js";
import {
  fetchMetroSeasonalityProfile,
  formatMetroSeasonalityPromptBlock,
  type MetroSeasonalityProfile,
} from "./metro-seasonality.service.js";
import {
  formatSearchCompressionPromptBlock,
  queryMarketSearchCompression,
  type SearchDemandSurge,
} from "./search-demand.service.js";
import {
  formatMarketPulsePromptBlock,
  queryCoopMarketPulse,
  type MarketPulseSummary,
} from "./market-pulse.service.js";

export interface PricingAgentPropertyInput {
  propertyId?: string | null | undefined;
  title?: string | null | undefined;
  propertyType: string;
  addressLine1?: string | null | undefined;
  city: string;
  stateProvince: string;
  postalCode?: string | null | undefined;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  amenities: string[];
  vacationExperiences?: string[] | undefined;
  currentBaseRateCents?: number | null | undefined;
  minAcceptableRateCents?: number | null | undefined;
  aiPricingProfile?: AiPricingProfile | null | undefined;
  /**
   * "QUICK_BASE": Fast path (~2–4s) for "Get AI Price" (Base Rate, Tiers, Cleaning Fee, Security Deposit).
   *   Skips blocking on 12–18 seasonal windows & city sub-queries while warming city caches in the background.
   * "FULL" (default): Full PriceLabs-style estimate with 12–18 seasonal & local event windows.
   */
  mode?: "QUICK_BASE" | "FULL" | undefined;
  /** Bypass the 15-minute identical-input result cache when explicitly refreshing. */
  skipCache?: boolean | undefined;
}

export interface MarketCompsSummary {
  compCount: number;
  medianRateCents: number | null;
  p25RateCents: number | null;
  p75RateCents: number | null;
  scopeLabel: string;
}

export interface PropertyPerformanceHistory {
  completedOrConfirmedBookings12m: number;
  averageBookedAdrCents12m: number | null;
  /** Seasonally de-indexed trailing 12m booked ADR (dividing each stay by its metro monthly index). */
  deindexedBookedAdrCents12m?: number | null;
  daysSinceLastBooking: number | null;
  reviewCount: number;
  averageRating: number | null;
}

export type DeterministicBaseAnchorSource =
  | "OWN_HISTORY_AND_COMPS"
  | "OWN_BOOKING_HISTORY"
  | "MARKET_COMPS"
  | "STRUCTURAL_BASELINE";

export interface DeterministicBaseAnchor {
  anchorCents: number;
  anchorSource: DeterministicBaseAnchorSource;
  strongAnchor: boolean;
  llmDriftClamped: boolean;
  rawLlmRateCents?: number;
}

export interface HostBaseRateAdvisory {
  currentBaseRateCents: number;
  driftPercent: number;
  recommendation: "KEEP_CURRENT" | "CONSIDER_INCREASE" | "CONSIDER_DECREASE";
  summary: string;
}

export interface AiPositioningTiers {
  conservativeRateCents: number;
  marketRateCents: number;
  premiumRateCents: number;
}

export interface AiSeasonalSuggestion {
  label: string;
  startDate: string;
  endDate: string;
  aiSuggestedRateCents: number;
  rawAiRateCents?: number;
  floorApplied?: boolean;
  minNights: number;
  demandLevel: "LOW" | "MODERATE" | "HIGH" | "PEAK";
  demandIndex?: number;
  rationale: string;
}

export interface AiPropertyPricingEstimate {
  aiSuggestedNightlyRateCents: number;
  rawAiRateCents?: number;
  floorApplied?: boolean;
  positioningTiers: AiPositioningTiers;
  recommendedMinRateCents: number;
  recommendedWeekendNightlyRateCents: number;
  recommendedCleaningFeeCents: number;
  recommendedSecurityDepositCents: number;
  recommendedMinNights: number;
  recommendedMaxNights: number;
  recommendedWeeklyDiscountPercent: number;
  recommendedMonthlyDiscountPercent: number;
  marketAdrCents: number | null;
  estimatedOccupancyPercent: number | null;
  lastMinuteDiscountPercent: number;
  farOutPremiumPercent: number;
  webGrounded: boolean;
  groundingSourceCount: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  marketComps: MarketCompsSummary;
  rationale: string;
  seasonalSuggestions: AiSeasonalSuggestion[];
  recommendedMonthlySeasonalityCurve?: number[] | null;
  recommendedDayOfWeekCurve?: Record<number, number> | null;
  metroSeasonality?: MetroSeasonalityProfile | null;
  detectedEvents?: LocalDemandEvent[];
  searchDemandSurges?: SearchDemandSurge[];
  marketPulse?: MarketPulseSummary | null;
  listingHistory?: PropertyPerformanceHistory | null;
  deterministicAnchor?: DeterministicBaseAnchor;
  hostBaseAdvisory?: HostBaseRateAdvisory | null;
  extractionMode: "AI" | "FALLBACK";
}

export interface AiSeasonPricingEstimate {
  label: string;
  startDate: string;
  endDate: string;
  aiSuggestedRateCents: number;
  rawAiRateCents?: number;
  floorApplied?: boolean;
  anchoredToBaseRateCents?: number | null;
  marketAdrCents: number | null;
  estimatedOccupancyPercent: number | null;
  demandIndex: number;
  recommendedMinNights: number;
  demandLevel: "LOW" | "MODERATE" | "HIGH" | "PEAK";
  webGrounded: boolean;
  groundingSourceCount: number;
  rationale: string;
  marketComps: MarketCompsSummary;
  extractionMode: "AI" | "FALLBACK";
}

// Table-stakes STR amenities (wifi, kitchen, ac, free_parking, washer_dryer, workspace)
// are already baked into local market ADR comps and must NOT stack extra dollars on top.
const PRIVATE_AMENITY_BONUSES_CENTS: Record<string, number> = {
  pool: 2_500,
  hot_tub: 1_800,
  ev_charger: 500,
  pet_friendly: 500,
};

const SHARED_CONDO_AMENITY_BONUSES_CENTS: Record<string, number> = {
  pool: 1_000,
  hot_tub: 700,
  ev_charger: 400,
  pet_friendly: 400,
};

const VALUE_BOOSTER_BONUSES_CENTS: Record<ValueBooster, number> = {
  private_pool: 2_800,
  private_hot_tub: 1_800,
  waterfront: 3_000,
  panoramic_view: 1_800,
  ski_in_ski_out: 3_200,
  newly_remodeled: 1_500,
  game_room: 1_200,
  walkable_downtown: 1_200,
};

const VALUE_BOOSTER_LABELS: Record<ValueBooster, string> = {
  private_pool: "Private Pool",
  private_hot_tub: "Private Hot Tub",
  waterfront: "Waterfront / Direct Beach",
  panoramic_view: "Panoramic View",
  ski_in_ski_out: "Ski-In / Ski-Out",
  newly_remodeled: "Newly Remodeled",
  game_room: "Game Room / Theater",
  walkable_downtown: "Walkable to Downtown / Attractions",
};

function buildHostProfilePromptLines(profile: AiPricingProfile | null | undefined): string[] {
  if (!profile) return [];
  const lines: string[] = [
    "",
    "HOST PRICING PROFILE & CUSTOMIZATION PREFERENCES (MUST RESPECT):",
    `- Property Positioning Tier: ${getTierPercentileGuidance(profile.propertyTier)}. Set aiSuggestedNightlyRateCents to match THIS selected tier.`,
  ];

  if (profile.pricingGoal === "MAX_OCCUPANCY") {
    lines.push(
      "- Revenue Goal: Fill Calendar / Max Occupancy (price slightly more competitively than median, favor higher occupancy, stronger off-season and last-minute discounts)."
    );
  } else if (profile.pricingGoal === "PROTECT_RATE") {
    lines.push(
      "- Revenue Goal: Protect Nightly Rate / Fewer Turnovers (prioritize stronger ADR over chasing every slow night, shallower off-season dips, stronger peak markups)."
    );
  } else {
    lines.push(
      "- Revenue Goal: Balanced RevPAR (optimize Occupancy × ADR equally)."
    );
  }

  if (profile.stayMix === "MID_TERM") {
    lines.push(
      "- Preferred Stay Mix: Mid-Term Focus (14–30+ night stays; recommend competitive weekly 12–18% and monthly 25–40% discounts and appropriate stay lengths)."
    );
  } else if (profile.stayMix === "FLEXIBLE") {
    lines.push(
      "- Preferred Stay Mix: Flexible mix of short weekend stays and extended 14–30+ night stays (recommend balanced weekly 10–15% and monthly 20–30% discounts)."
    );
  } else {
    lines.push(
      "- Preferred Stay Mix: Short-Term Vacation Stays (2–7 night leisure/weekend trips)."
    );
  }

  if (profile.valueBoosters.length > 0) {
    const labels = profile.valueBoosters.map((b) => VALUE_BOOSTER_LABELS[b] ?? b);
    lines.push(
      `- Standout Property Differentiators (above table-stakes): ${labels.join(", ")}. Benchmark against comparable units that share these differentiators.`
    );
  }

  const adv = profile.advancedOverrides;
  if (adv?.seasonalitySensitivity) {
    lines.push(
      `- Seasonality Swing Preference: ${adv.seasonalitySensitivity} (scale peak/off-peak demandIndex swings accordingly${adv.seasonalitySensitivity === "FLAT" ? " — keep demandIndex close to 1.00" : ""}).`
    );
  }
  if (adv?.demandSensitivity) {
    lines.push(
      `- Local Event & Demand Spike Sensitivity: ${adv.demandSensitivity}.`
    );
  }
  if (adv?.localContextNote && adv.localContextNote.trim()) {
    const safeNote = adv.localContextNote.replace(/[\r\n]+/g, " ").trim().slice(0, 240);
    lines.push(`- Host Local Context Note: "${safeNote}"`);
  }

  return lines;
}

// Realistic U.S. mid-market 1BR baseline (RevPAR-calibrated, not luxury aspirational)
const PROPERTY_TYPE_BASE_CENTS: Record<string, number> = {
  villa: 18_500,
  entire_home: 12_000,
  cabin: 11_500,
  condo: 9_500,
  private_room: 6_500,
};

function roundToNearestFiveDollarsCents(cents: number): number {
  return Math.max(4_500, Math.round(cents / 500) * 500);
}

function roundToNearestDollarCents(cents: number): number {
  return Math.max(3_000, Math.round(cents / 100) * 100);
}

function applyMinimumAcceptableFloor(
  rateCents: number,
  minAcceptableRateCents?: number | null
): { effectiveCents: number; rawCents: number; floorApplied: boolean } {
  const rawCents = Math.max(100, Math.round(rateCents));
  if (
    typeof minAcceptableRateCents === "number" &&
    Number.isFinite(minAcceptableRateCents) &&
    minAcceptableRateCents >= 100 &&
    rawCents < Math.round(minAcceptableRateCents)
  ) {
    return {
      effectiveCents: Math.round(minAcceptableRateCents),
      rawCents,
      floorApplied: true,
    };
  }
  return {
    effectiveCents: rawCents,
    rawCents,
    floorApplied: false,
  };
}

function buildPositioningTiers(
  marketRateCents: number,
  conservativeInput?: number | null,
  premiumInput?: number | null
): AiPositioningTiers {
  const market = roundToNearestDollarCents(marketRateCents);
  const conservative =
    typeof conservativeInput === "number" &&
    conservativeInput >= 3_000 &&
    conservativeInput < market
      ? roundToNearestDollarCents(conservativeInput)
      : roundToNearestDollarCents(market * 0.84);
  const premium =
    typeof premiumInput === "number" &&
    premiumInput > market &&
    premiumInput <= market * 1.6
      ? roundToNearestDollarCents(premiumInput)
      : roundToNearestDollarCents(market * 1.16);

  return {
    conservativeRateCents: Math.min(conservative, market),
    marketRateCents: market,
    premiumRateCents: Math.max(premium, market),
  };
}

function formatLocationLine(input: PricingAgentPropertyInput): string {
  const parts = [
    input.addressLine1?.trim(),
    input.city.trim(),
    [input.stateProvince.trim(), input.postalCode?.trim()].filter(Boolean).join(" "),
  ].filter(Boolean);
  return parts.join(", ");
}

function computePercentile(sorted: number[], pct: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * pct)));
  return sorted[idx] ?? null;
}

function extractJsonObjectFromText(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return stripped.slice(firstBrace, lastBrace + 1);
  }
  return stripped;
}

function extractGroundingMetadata(response: unknown): {
  webGrounded: boolean;
  groundingSourceCount: number;
} {
  const meta = (response as any)?.candidates?.[0]?.groundingMetadata;
  const chunkCount = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks.length : 0;
  const queryCount = Array.isArray(meta?.webSearchQueries) ? meta.webSearchQueries.length : 0;
  return {
    webGrounded: chunkCount > 0 || queryCount > 0,
    groundingSourceCount: chunkCount,
  };
}

const GROUNDED_SEARCH_TIMEOUT_MS = 40_000;
const DIRECT_GEMINI_TIMEOUT_MS = 25_000;
const ESTIMATE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ESTIMATE_CACHE = 300;

interface EstimateCacheEntry {
  value: AiPropertyPricingEstimate;
  expiresAt: number;
}

const estimateResultCache = new Map<string, EstimateCacheEntry>();

export function clearAiPricingEstimateCache(): void {
  estimateResultCache.clear();
}

function buildEstimateCacheKey(
  input: PricingAgentPropertyInput,
  mode: "QUICK_BASE" | "FULL"
): string {
  const amenitiesSorted = [...(input.amenities ?? [])].sort().join(",");
  const expSorted = [...(input.vacationExperiences ?? [])].sort().join(",");
  const profileKey = input.aiPricingProfile
    ? `${input.aiPricingProfile.propertyTier}|${input.aiPricingProfile.pricingGoal}|${input.aiPricingProfile.stayMix}|${[...(input.aiPricingProfile.valueBoosters ?? [])].sort().join(",")}|${input.aiPricingProfile.advancedOverrides?.seasonalitySensitivity ?? ""}|${input.aiPricingProfile.advancedOverrides?.demandSensitivity ?? ""}|${input.aiPricingProfile.advancedOverrides?.priceRounding ?? ""}|${(input.aiPricingProfile.advancedOverrides?.localContextNote ?? "").trim()}`
    : "";
  return [
    mode,
    input.propertyId ?? "",
    (input.addressLine1 ?? "").trim().toLowerCase(),
    input.city.trim().toLowerCase(),
    input.stateProvince.trim().toUpperCase(),
    (input.postalCode ?? "").trim(),
    input.propertyType,
    input.bedrooms,
    input.bathrooms,
    input.maxGuests,
    amenitiesSorted,
    expSorted,
    input.currentBaseRateCents ?? "",
    input.minAcceptableRateCents ?? "",
    profileKey,
  ].join("::");
}

function getCachedEstimate(key: string): AiPropertyPricingEstimate | null {
  const entry = estimateResultCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    estimateResultCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedEstimate(key: string, value: AiPropertyPricingEstimate): void {
  if (estimateResultCache.size >= MAX_ESTIMATE_CACHE) {
    const oldest = estimateResultCache.keys().next().value;
    if (oldest !== undefined) estimateResultCache.delete(oldest);
  }
  estimateResultCache.set(key, {
    value,
    expiresAt: Date.now() + ESTIMATE_CACHE_TTL_MS,
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref?.();
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateGroundedJson(prompt: string): Promise<{
  text: string;
  webGrounded: boolean;
  groundingSourceCount: number;
}> {
  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: GEMINI_CHAT_MODEL,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          responseMimeType: "application/json",
          temperature: 0,
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
      GROUNDED_SEARCH_TIMEOUT_MS,
      "Vertex AI grounded pricing"
    );
    const text = (response.text ?? "").trim();
    if (text) {
      const grounding = extractGroundingMetadata(response);
      return {
        text,
        webGrounded: grounding.webGrounded || true,
        groundingSourceCount: grounding.groundingSourceCount,
      };
    }
  } catch (err) {
    console.warn(
      "Grounded Google Search pricing call failed or timed out; retrying Gemini without Search tool:",
      err
    );
  }

  const response = await withTimeout(
    ai.models.generateContent({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0,
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
    DIRECT_GEMINI_TIMEOUT_MS,
    "Vertex AI direct pricing"
  );
  return {
    text: (response.text ?? "").trim(),
    webGrounded: false,
    groundingSourceCount: 0,
  };
}

/**
 * Computes seasonally de-indexed booked ADR from historical stays so a listing that only
 * has peak-summer bookings doesn't artificially inflate its year-round base anchor.
 */
export function computeSeasonallyDeindexedAdrCents(
  samples: Array<{ nightlyRateSnapshotCents: number | null; stayDates?: string | null | undefined }>,
  monthlySeasonalityCurve?: number[] | null | undefined
): number | null {
  const hasCurve = Array.isArray(monthlySeasonalityCurve) && monthlySeasonalityCurve.length === 12;
  const adjusted: number[] = [];

  for (const s of samples) {
    if (typeof s.nightlyRateSnapshotCents !== "number" || s.nightlyRateSnapshotCents < 1000) {
      continue;
    }
    let divisor = 1.0;
    if (hasCurve && typeof s.stayDates === "string") {
      const m = s.stayDates.match(/^[\[(]\d{4}-(\d{2})-\d{2},/);
      if (m && m[1]) {
        const monthIdx = Number(m[1]) - 1;
        const curveVal = monthlySeasonalityCurve![monthIdx];
        if (typeof curveVal === "number" && Number.isFinite(curveVal)) {
          divisor = Math.max(0.65, Math.min(1.65, curveVal));
        }
      }
    }
    adjusted.push(s.nightlyRateSnapshotCents / divisor);
  }

  if (adjusted.length === 0) return null;
  return Math.round(adjusted.reduce((a, b) => a + b, 0) / adjusted.length);
}

/**
 * Computes a deterministic base-rate anchor from empirical data (de-indexed own booking history
 * and/or >= 3 internal Coop market comps), used to bound LLM run-to-run drift.
 */
export function computeDeterministicBaseAnchor(input: {
  listingHistory: PropertyPerformanceHistory | null;
  marketComps: MarketCompsSummary;
  profile?: AiPricingProfile | null | undefined;
  structuralBaselineCents: number;
}): DeterministicBaseAnchor {
  const tierScale = input.profile
    ? getTierBaselineMultiplier(input.profile.propertyTier) *
      getGoalBaselineMultiplier(input.profile.pricingGoal)
    : 1.0;

  const historyBookings = input.listingHistory?.completedOrConfirmedBookings12m ?? 0;
  const historyRate =
    input.listingHistory?.deindexedBookedAdrCents12m ??
    input.listingHistory?.averageBookedAdrCents12m ??
    null;
  const hasStrongHistory = historyBookings >= 3 && typeof historyRate === "number" && historyRate >= 3_000;
  const hasStrongComps =
    input.marketComps.compCount >= 3 &&
    typeof input.marketComps.medianRateCents === "number" &&
    input.marketComps.medianRateCents >= 3_000;

  if (hasStrongHistory && hasStrongComps) {
    const historyWeight = Math.min(0.75, 0.45 + historyBookings * 0.05);
    const compAnchored = input.marketComps.medianRateCents! * tierScale;
    return {
      anchorCents: roundToNearestDollarCents(
        historyRate! * historyWeight + compAnchored * (1 - historyWeight)
      ),
      anchorSource: "OWN_HISTORY_AND_COMPS",
      strongAnchor: true,
      llmDriftClamped: false,
    };
  }
  if (hasStrongHistory) {
    return {
      anchorCents: roundToNearestDollarCents(historyRate!),
      anchorSource: "OWN_BOOKING_HISTORY",
      strongAnchor: true,
      llmDriftClamped: false,
    };
  }
  if (hasStrongComps) {
    return {
      anchorCents: roundToNearestDollarCents(input.marketComps.medianRateCents! * tierScale),
      anchorSource: "MARKET_COMPS",
      strongAnchor: true,
      llmDriftClamped: false,
    };
  }

  return {
    anchorCents: roundToNearestDollarCents(input.structuralBaselineCents),
    anchorSource: "STRUCTURAL_BASELINE",
    strongAnchor: false,
    llmDriftClamped: false,
  };
}

/**
 * Clamps an LLM-proposed base rate to within ±maxDriftPercent (default ±15%) of a strong
 * empirical anchor (booked history or >= 3 local comps) so repeated runs never swing wildly.
 */
export function clampAiBaseRateToAnchor(input: {
  proposedCents: number;
  anchor: DeterministicBaseAnchor;
  maxDriftPercent?: number | undefined;
}): { rateCents: number; anchor: DeterministicBaseAnchor } {
  const proposed = roundToNearestDollarCents(input.proposedCents);
  if (!input.anchor.strongAnchor) {
    return {
      rateCents: proposed,
      anchor: { ...input.anchor, llmDriftClamped: false, rawLlmRateCents: proposed },
    };
  }
  const band = Math.max(5, Math.min(35, input.maxDriftPercent ?? 15)) / 100;
  const minAllowed = roundToNearestDollarCents(input.anchor.anchorCents * (1 - band));
  const maxAllowed = roundToNearestDollarCents(input.anchor.anchorCents * (1 + band));
  const clamped = Math.max(minAllowed, Math.min(maxAllowed, proposed));
  return {
    rateCents: clamped,
    anchor: {
      ...input.anchor,
      llmDriftClamped: clamped !== proposed,
      rawLlmRateCents: proposed,
    },
  };
}

export function buildHostBaseRateAdvisory(
  currentBaseRateCents: number | null | undefined,
  suggestedBaseRateCents: number
): HostBaseRateAdvisory | null {
  if (typeof currentBaseRateCents !== "number" || currentBaseRateCents < 3_000) {
    return null;
  }
  const current = Math.round(currentBaseRateCents);
  const driftPercent = Math.round(((suggestedBaseRateCents - current) / current) * 100);
  const currentDollars = Math.round(current / 100);
  const suggestedDollars = Math.round(suggestedBaseRateCents / 100);

  if (Math.abs(driftPercent) <= 5) {
    return {
      currentBaseRateCents: current,
      driftPercent,
      recommendation: "KEEP_CURRENT",
      summary: `Your current $${currentDollars}/night base price is aligned with the market (${driftPercent >= 0 ? "+" : ""}${driftPercent}%). Keep it anchored for consistent pricing.`,
    };
  }
  if (driftPercent > 5) {
    return {
      currentBaseRateCents: current,
      driftPercent,
      recommendation: "CONSIDER_INCREASE",
      summary: `Market signals support ~$${suggestedDollars}/night (+${driftPercent}% vs. your $${currentDollars} base). Review and approve before updating your locked base price.`,
    };
  }
  return {
    currentBaseRateCents: current,
    driftPercent,
    recommendation: "CONSIDER_DECREASE",
    summary: `Market signals point toward ~$${suggestedDollars}/night (${driftPercent}% vs. your $${currentDollars} base). Review and approve before lowering your locked base price.`,
  };
}

export async function queryPropertyPerformanceHistory(
  propertyId: string | null | undefined,
  monthlySeasonalityCurve?: number[] | null | undefined
): Promise<PropertyPerformanceHistory | null> {
  if (!propertyId) return null;
  try {
    const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    const [bookingRows, reviewRows] = await Promise.all([
      db
        .select({
          nightlyRateSnapshotCents: bookings.nightlyRateSnapshotCents,
          stayDates: bookings.stayDates,
          createdAt: bookings.createdAt,
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.propertyId, propertyId),
            inArray(bookings.status, ["CONFIRMED", "COMPLETED"]),
            gte(bookings.createdAt, oneYearAgo)
          )
        )
        .orderBy(desc(bookings.createdAt))
        .limit(100),
      db
        .select({ rating: reviews.rating })
        .from(reviews)
        .where(eq(reviews.propertyId, propertyId))
        .limit(200),
    ]);

    const bookedCount = bookingRows.length;
    const validRates = bookingRows
      .map((b) => b.nightlyRateSnapshotCents)
      .filter((n): n is number => typeof n === "number" && n >= 1000);
    const avgAdr =
      validRates.length > 0
        ? Math.round(validRates.reduce((a, b) => a + b, 0) / validRates.length)
        : null;
    const deindexedAdr = computeSeasonallyDeindexedAdrCents(
      bookingRows,
      monthlySeasonalityCurve
    );
    const latestBookingDate = bookingRows[0]?.createdAt;
    const daysSinceLastBooking =
      latestBookingDate instanceof Date
        ? Math.max(0, Math.round((Date.now() - latestBookingDate.getTime()) / (24 * 60 * 60 * 1000)))
        : null;

    const validRatings = reviewRows
      .map((r) => r.rating)
      .filter((n): n is number => typeof n === "number" && n >= 1 && n <= 5);
    const reviewCount = validRatings.length;
    const avgRating =
      reviewCount > 0
        ? Number((validRatings.reduce((a, b) => a + b, 0) / reviewCount).toFixed(2))
        : null;

    if (bookedCount === 0 && reviewCount === 0) return null;
    return {
      completedOrConfirmedBookings12m: bookedCount,
      averageBookedAdrCents12m: avgAdr,
      deindexedBookedAdrCents12m: deindexedAdr,
      daysSinceLastBooking,
      reviewCount,
      averageRating: avgRating,
    };
  } catch {
    return null;
  }
}

function buildListingHistoryPromptLines(
  history: PropertyPerformanceHistory | null
): string[] {
  if (!history) return [];
  const parts: string[] = [];
  if (history.completedOrConfirmedBookings12m > 0 && history.averageBookedAdrCents12m) {
    const deindexedNote =
      history.deindexedBookedAdrCents12m &&
      history.deindexedBookedAdrCents12m !== history.averageBookedAdrCents12m
        ? ` (seasonally de-indexed annual base ~$${Math.round(history.deindexedBookedAdrCents12m / 100)}/night)`
        : "";
    parts.push(
      `Trailing 12m booked ADR: $${Math.round(history.averageBookedAdrCents12m / 100)}/night${deindexedNote} across ${history.completedOrConfirmedBookings12m} confirmed/completed bookings`
    );
  }
  if (history.reviewCount > 0 && history.averageRating !== null) {
    parts.push(`Guest rating: ${history.averageRating}★ across ${history.reviewCount} reviews`);
  }
  if (history.daysSinceLastBooking !== null) {
    parts.push(`Last booking was ${history.daysSinceLastBooking} days ago`);
  }
  if (parts.length === 0) return [];

  const guidance =
    history.reviewCount >= 5 && (history.averageRating ?? 0) >= 4.8
      ? "Strong proven guest rating — listing can hold firmer pricing toward the upper end of its tier."
      : history.reviewCount < 3
        ? "Early-stage review count (<3 reviews) — keep rates competitive to build initial review velocity."
        : "Use this historical booked performance alongside market comps to fine-tune the recommended base rate.";

  return [
    "",
    "OWN LISTING HISTORICAL PERFORMANCE & REVIEW CALIBRATION:",
    `- ${parts.join(" | ")}`,
    `- Guidance: ${guidance}`,
  ];
}

export async function queryMarketComps(
  input: PricingAgentPropertyInput
): Promise<MarketCompsSummary> {
  const city = input.city.trim();
  const state = input.stateProvince.trim().toUpperCase();
  if (!city && !state) {
    return {
      compCount: 0,
      medianRateCents: null,
      p25RateCents: null,
      p75RateCents: null,
      scopeLabel: "General U.S. STR benchmark",
    };
  }

  try {
    const conditions = [eq(properties.status, "ACTIVE")];
    if (input.propertyId) {
      conditions.push(ne(properties.id, input.propertyId));
    }
    if (state) {
      conditions.push(sql`UPPER(${properties.stateProvince}) = ${state}`);
    }

    const rows = await db
      .select({
        city: properties.city,
        bedrooms: properties.bedrooms,
        baseNightlyRateCents: properties.baseNightlyRateCents,
      })
      .from(properties)
      .where(and(...conditions))
      .limit(50);

    const normalizedCity = city.toLowerCase();
    const cityMatches = rows.filter(
      (r) =>
        r.city.trim().toLowerCase() === normalizedCity &&
        Math.abs((r.bedrooms ?? 2) - input.bedrooms) <= 2
    );
    const pool =
      cityMatches.length >= 2
        ? cityMatches
        : rows.filter((r) => Math.abs((r.bedrooms ?? 2) - input.bedrooms) <= 2);

    const rates = pool
      .map((r) => r.baseNightlyRateCents)
      .filter((n) => typeof n === "number" && n >= 1000)
      .sort((a, b) => a - b);

    if (rates.length === 0) {
      return {
        compCount: 0,
        medianRateCents: null,
        p25RateCents: null,
        p75RateCents: null,
        scopeLabel: city && state ? `${city}, ${state}` : state || city,
      };
    }

    return {
      compCount: rates.length,
      medianRateCents: computePercentile(rates, 0.5),
      p25RateCents: computePercentile(rates, 0.25),
      p75RateCents: computePercentile(rates, 0.75),
      scopeLabel:
        cityMatches.length >= 2
          ? `${city}, ${state} comparable listings`
          : `${state} comparable listings`,
    };
  } catch {
    return {
      compCount: 0,
      medianRateCents: null,
      p25RateCents: null,
      p75RateCents: null,
      scopeLabel: city && state ? `${city}, ${state}` : "Local market",
    };
  }
}

export function estimateAttributeBaselineCents(
  input: PricingAgentPropertyInput,
  comps: MarketCompsSummary
): number {
  const isSharedComplex =
    input.propertyType === "condo" || input.propertyType === "private_room";
  const typeBase = PROPERTY_TYPE_BASE_CENTS[input.propertyType] ?? 11_500;
  const bedroomComponent = Math.max(0, input.bedrooms - 1) * 3_000;
  const bathroomComponent = Math.max(0, Math.floor(input.bathrooms - 1)) * 1_000;
  const extraGuestsBeyondBedrooms = Math.max(0, input.maxGuests - Math.max(2, input.bedrooms * 2));
  const guestComponent = Math.min(2_400, extraGuestsBeyondBedrooms * 400);
  const amenityTable = isSharedComplex
    ? SHARED_CONDO_AMENITY_BONUSES_CENTS
    : PRIVATE_AMENITY_BONUSES_CENTS;
  const profile = input.aiPricingProfile ?? null;
  const boosters = profile?.valueBoosters ?? [];
  const hasPrivatePoolBooster = boosters.includes("private_pool");
  const hasPrivateHotTubBooster = boosters.includes("private_hot_tub");

  const amenityBonus = input.amenities.reduce((sum, a) => {
    if (a === "pool" && hasPrivatePoolBooster) return sum;
    if (a === "hot_tub" && hasPrivateHotTubBooster) return sum;
    return sum + (amenityTable[a] ?? 0);
  }, 0);

  const boosterBonus = boosters.reduce(
    (sum, b) => sum + (VALUE_BOOSTER_BONUSES_CENTS[b] ?? 0),
    0
  );

  const structuralEstimate =
    typeBase + bedroomComponent + bathroomComponent + guestComponent + amenityBonus + boosterBonus;

  let baseEstimate: number;
  if (comps.medianRateCents && comps.compCount >= 2) {
    baseEstimate = comps.medianRateCents * 0.7 + structuralEstimate * 0.3;
  } else if (input.currentBaseRateCents && input.currentBaseRateCents >= 3_000) {
    baseEstimate = input.currentBaseRateCents * 0.6 + structuralEstimate * 0.4;
  } else {
    baseEstimate = structuralEstimate;
  }

  if (profile) {
    const profileScale =
      getTierBaselineMultiplier(profile.propertyTier) *
      getGoalBaselineMultiplier(profile.pricingGoal);
    baseEstimate *= profileScale;
  }

  return roundToNearestFiveDollarsCents(baseEstimate);
}

/**
 * Deterministic market-calibrated fallback for Cleaning Fee and Security Deposit
 * based on property type, bedroom/bathroom count, amenities, tier, and base nightly rate.
 */
export function estimateRecommendedFeesCents(
  input: PricingAgentPropertyInput,
  baseRateCents: number
): { cleaningFeeCents: number; securityDepositCents: number } {
  const bedrooms = Math.max(1, Math.round(input.bedrooms || 1));
  const extraBeds = Math.max(0, bedrooms - 1);
  const extraBaths = Math.max(0, Math.floor((input.bathrooms || 1) - 1));
  const tier = input.aiPricingProfile?.propertyTier ?? "MIDSCALE";
  const boosters = input.aiPricingProfile?.valueBoosters ?? [];

  let cleaningRaw: number;
  switch (input.propertyType) {
    case "private_room":
      cleaningRaw = 4_500 + extraBaths * 1_000;
      break;
    case "condo":
      cleaningRaw = 8_500 + extraBeds * 3_000 + extraBaths * 1_500;
      break;
    case "villa":
      cleaningRaw = 14_500 + extraBeds * 4_000 + extraBaths * 2_000;
      break;
    case "cabin":
    case "entire_home":
    default:
      cleaningRaw = 11_000 + extraBeds * 3_500 + extraBaths * 1_500;
      break;
  }
  if (input.amenities.includes("pet_friendly")) cleaningRaw += 1_500;
  if (tier === "LUXURY") cleaningRaw += 2_500;
  else if (tier === "UPSCALE") cleaningRaw += 1_000;
  const cleaningFeeCents = Math.max(3_500, Math.min(60_000, Math.round(cleaningRaw / 500) * 500));

  let depositRaw = Math.max(15_000, Math.round(baseRateCents * 1.5));
  if (tier === "LUXURY") depositRaw = Math.round(depositRaw * 1.4);
  else if (tier === "UPSCALE") depositRaw = Math.round(depositRaw * 1.15);
  else if (tier === "BUDGET") depositRaw = Math.round(depositRaw * 0.85);
  if (
    boosters.includes("private_pool") ||
    boosters.includes("private_hot_tub") ||
    boosters.includes("waterfront")
  ) {
    depositRaw += 5_000;
  }
  const securityDepositCents = Math.max(
    10_000,
    Math.min(250_000, Math.round(depositRaw / 5_000) * 5_000)
  );

  return { cleaningFeeCents, securityDepositCents };
}

export function estimateSeasonMultiplier(
  startDate: string,
  endDate: string,
  label: string,
  stateProvince: string
): { multiplier: number; demandLevel: "LOW" | "MODERATE" | "HIGH" | "PEAK"; minNights: number } {
  const lower = label.toLowerCase();
  const state = stateProvince.trim().toUpperCase();
  const startMonth = Number(startDate.slice(5, 7)) || 6;
  const startMonthDay = startDate.slice(5);

  if (
    lower.includes("off") ||
    lower.includes("low") ||
    lower.includes("slow") ||
    lower.includes("winter slump")
  ) {
    return { multiplier: 0.78, demandLevel: "LOW", minNights: 2 };
  }
  if (lower.includes("shoulder")) {
    return { multiplier: 0.92, demandLevel: "MODERATE", minNights: 2 };
  }
  if (
    lower.includes("july 4") ||
    lower.includes("independence day") ||
    (startMonth === 7 && startDate.slice(8, 10) >= "01" && startDate.slice(8, 10) <= "05")
  ) {
    return { multiplier: 1.55, demandLevel: "PEAK", minNights: 3 };
  }
  if (
    lower.includes("christmas") ||
    lower.includes("new year") ||
    lower.includes("winter holiday") ||
    (startMonthDay >= "12-18" && startMonthDay <= "12-31")
  ) {
    return { multiplier: 1.28, demandLevel: "PEAK", minNights: 3 };
  }
  if (lower.includes("thanksgiving") || (startMonth === 11 && startDate.slice(8, 10) >= "18")) {
    return { multiplier: 1.22, demandLevel: "PEAK", minNights: 3 };
  }
  if (
    lower.includes("ski") ||
    (["CO", "UT", "WY", "MT", "VT", "ID"].includes(state) && [12, 1, 2, 3].includes(startMonth))
  ) {
    return { multiplier: 1.28, demandLevel: "PEAK", minNights: 3 };
  }
  if (
    lower.includes("spring break") ||
    (["AZ", "FL", "CA", "HI"].includes(state) && [2, 3, 4].includes(startMonth))
  ) {
    return { multiplier: 1.18, demandLevel: "HIGH", minNights: 3 };
  }
  if (
    [1, 2].includes(startMonth) &&
    !["CO", "UT", "WY", "MT", "VT", "ID", "AZ", "FL", "HI"].includes(state)
  ) {
    return { multiplier: 0.78, demandLevel: "LOW", minNights: 2 };
  }
  if (lower.includes("summer") || [6, 7, 8].includes(startMonth)) {
    const desertCool = ["AZ", "NV"].includes(state);
    return desertCool
      ? { multiplier: 0.82, demandLevel: "LOW", minNights: 2 }
      : { multiplier: 1.18, demandLevel: "HIGH", minNights: 3 };
  }
  if (lower.includes("foliage") || lower.includes("fall") || [9, 10].includes(startMonth)) {
    return { multiplier: 1.08, demandLevel: "HIGH", minNights: 2 };
  }
  if ([3, 4, 5, 11].includes(startMonth)) {
    return { multiplier: 0.96, demandLevel: "MODERATE", minNights: 2 };
  }

  return { multiplier: 1.05, demandLevel: "MODERATE", minNights: 2 };
}

function buildFallbackSeasonalSuggestions(
  baseRateCents: number,
  input: PricingAgentPropertyInput
): AiSeasonalSuggestion[] {
  const year = new Date().getUTCFullYear() + 1;
  const cityLabel = input.city
    ? `${input.city}, ${input.stateProvince}`
    : input.stateProvince || "your market";
  const presets = [
    { label: "Winter Low Season", startDate: `${year}-01-06`, endDate: `${year}-02-28` },
    { label: "Spring Break & Shoulder", startDate: `${year}-03-10`, endDate: `${year}-04-15` },
    { label: "Peak Summer Season", startDate: `${year}-06-15`, endDate: `${year}-08-15` },
    { label: "Independence Day Holiday", startDate: `${year}-07-02`, endDate: `${year}-07-06` },
    { label: "Thanksgiving Holiday", startDate: `${year}-11-24`, endDate: `${year}-11-29` },
    { label: "Winter Holidays", startDate: `${year}-12-18`, endDate: `${year + 1}-01-03` },
  ];

  const anchorCents =
    input.currentBaseRateCents && input.currentBaseRateCents >= 3_000
      ? input.currentBaseRateCents
      : baseRateCents;

  return presets.map((p) => {
    const est = estimateSeasonMultiplier(p.startDate, p.endDate, p.label, input.stateProvince);
    const effectiveMult = scaleSeasonalMultiplierForProfile(est.multiplier, input.aiPricingProfile);
    const rawRate = applyPriceRoundingCents(
      roundToNearestDollarCents(anchorCents * effectiveMult),
      input.aiPricingProfile?.advancedOverrides?.priceRounding
    );
    const floored = applyMinimumAcceptableFloor(rawRate, input.minAcceptableRateCents);
    const pctDiff = Math.round((effectiveMult - 1) * 100);
    const diffText = pctDiff >= 0 ? `+${pctDiff}%` : `${pctDiff}%`;
    return {
      label: p.label,
      startDate: p.startDate,
      endDate: p.endDate,
      aiSuggestedRateCents: floored.effectiveCents,
      rawAiRateCents: floored.rawCents,
      floorApplied: floored.floorApplied,
      minNights: est.minNights,
      demandLevel: est.demandLevel,
      demandIndex: Number(effectiveMult.toFixed(2)),
      rationale: `${est.demandLevel} seasonal demand (${effectiveMult.toFixed(2)}× / ${diffText} vs. base) for ${cityLabel}.`,
    };
  });
}

/**
 * Specialized Short-Term Rental AI Pricing Agent (PriceLabs Hyper-Local Pulse style):
 * Combines live Google Search local STR market research pinned to the exact street/resort/ZIP,
 * internal VMP comps, Conservative/Market/Premium base tiers, and minimum-floor enforcement.
 */
export async function runAiPricingAgentEstimate(
  input: PricingAgentPropertyInput
): Promise<AiPropertyPricingEstimate> {
  const mode: "QUICK_BASE" | "FULL" = input.mode === "QUICK_BASE" ? "QUICK_BASE" : "FULL";
  const isQuickBase = mode === "QUICK_BASE";
  const cacheKey = buildEstimateCacheKey(input, mode);

  if (env.NODE_ENV !== "test" && !input.skipCache) {
    const cached = getCachedEstimate(cacheKey);
    if (cached) return cached;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const horizonDate = new Date(`${todayIso}T00:00:00Z`);
  horizonDate.setUTCDate(horizonDate.getUTCDate() + 365);
  const horizonEndIso = horizonDate.toISOString().slice(0, 10);
  const eventsDisabled = input.aiPricingProfile?.advancedOverrides?.demandSensitivity === "OFF";

  // In QUICK_BASE mode, warm the 14–30 day city caches in the background without blocking the user
  if (isQuickBase && env.NODE_ENV !== "test") {
    void fetchMetroSeasonalityProfile({
      city: input.city,
      stateProvince: input.stateProvince,
    }).catch(() => undefined);
    if (!eventsDisabled) {
      void fetchLocalEventsForMarket({
        city: input.city,
        stateProvince: input.stateProvince,
        postalCode: input.postalCode,
        latitude: input.latitude,
        longitude: input.longitude,
        startDate: todayIso,
        endDate: horizonEndIso,
      }).catch(() => undefined);
    }
  }

  // Run ALL independent DB & market sub-queries in one parallel wave (zero sequential DB waterfall)
  const [marketComps, detectedEvents, metroSeasonality, searchDemandSurges, rawListingHistory] =
    await Promise.all([
      queryMarketComps(input),
      isQuickBase || eventsDisabled
        ? Promise.resolve<LocalDemandEvent[]>([])
        : fetchLocalEventsForMarket({
            city: input.city,
            stateProvince: input.stateProvince,
            postalCode: input.postalCode,
            latitude: input.latitude,
            longitude: input.longitude,
            startDate: todayIso,
            endDate: horizonEndIso,
          }),
      isQuickBase
        ? Promise.resolve<MetroSeasonalityProfile | null>(null)
        : fetchMetroSeasonalityProfile({
            city: input.city,
            stateProvince: input.stateProvince,
          }),
      isQuickBase || eventsDisabled
        ? Promise.resolve<SearchDemandSurge[]>([])
        : queryMarketSearchCompression({
            city: input.city,
            stateProvince: input.stateProvince,
            startDate: todayIso,
            endDate: horizonEndIso,
          }),
      queryPropertyPerformanceHistory(
        input.propertyId,
        input.aiPricingProfile?.aiMonthlySeasonalityCurve ?? null
      ),
    ]);

  // If FULL mode resolved a fresh metro curve and we have a propertyId without profile curve yet,
  // re-use rawListingHistory cleanly (already de-indexed if profile curve existed).
  const listingHistory = rawListingHistory;
  const marketPulse =
    isQuickBase || eventsDisabled
      ? null
      : await queryCoopMarketPulse({
          city: input.city,
          stateProvince: input.stateProvince,
          bedrooms: input.bedrooms,
          excludePropertyId: input.propertyId,
          startDate: todayIso,
          endDate: horizonEndIso,
          demandSensitivity: input.aiPricingProfile?.advancedOverrides?.demandSensitivity,
          searchDemandSurges,
        });
  const baselineCents = estimateAttributeBaselineCents(input, marketComps);
  const baseAnchor = computeDeterministicBaseAnchor({
    listingHistory,
    marketComps,
    profile: input.aiPricingProfile,
    structuralBaselineCents: baselineCents,
  });
  const effectiveFallbackBaseCents = baseAnchor.strongAnchor ? baseAnchor.anchorCents : baselineCents;
  const fallbackSeasons = buildFallbackSeasonalSuggestions(effectiveFallbackBaseCents, input);
  const fallbackFloored = applyMinimumAcceptableFloor(
    effectiveFallbackBaseCents,
    input.minAcceptableRateCents
  );
  const fallbackTiers = buildPositioningTiers(fallbackFloored.effectiveCents);
  const fallbackMinFloor = roundToNearestFiveDollarsCents(fallbackFloored.effectiveCents * 0.72);
  const fallbackWeekend = roundToNearestFiveDollarsCents(fallbackFloored.effectiveCents * 1.15);
  const fallbackFees = estimateRecommendedFeesCents(input, fallbackFloored.effectiveCents);
  const baseConfidence: "HIGH" | "MEDIUM" | "LOW" =
    marketComps.compCount >= 4 ? "HIGH" : marketComps.compCount >= 1 ? "MEDIUM" : "LOW";

  const compClause =
    marketComps.compCount > 0 && marketComps.medianRateCents
      ? `Based on ${marketComps.compCount} comparable listing${marketComps.compCount === 1 ? "" : "s"} in ${marketComps.scopeLabel} (median $${Math.round(marketComps.medianRateCents / 100)}/night)`
      : `Based on RevPAR-calibrated ${input.propertyType.replace(/_/g, " ")} market benchmarks for ${input.city || "your area"}, ${input.stateProvince || "US"}`;

  const fallbackWeekly =
    input.aiPricingProfile?.stayMix === "MID_TERM"
      ? 15
      : input.aiPricingProfile?.stayMix === "FLEXIBLE"
      ? 12
      : 10;
  const fallbackMonthly =
    input.aiPricingProfile?.stayMix === "MID_TERM"
      ? 30
      : input.aiPricingProfile?.stayMix === "FLEXIBLE"
      ? 24
      : 20;
  const fallbackOcc = Math.max(
    20,
    Math.min(85, 52 + getGoalOccupancyBias(input.aiPricingProfile?.pricingGoal ?? "BALANCED_REVPAR"))
  );
  const fallbackLastMin =
    input.aiPricingProfile?.lastMinuteMode === "OFF"
      ? 0
      : input.aiPricingProfile?.lastMinuteMode === "GENTLE"
      ? 10
      : input.aiPricingProfile?.lastMinuteMode === "AGGRESSIVE"
      ? 25
      : 12;
  const fallbackFarOut = input.aiPricingProfile?.farOutMode === "STANDARD" ? 0 : 10;

  const fallback: AiPropertyPricingEstimate = {
    aiSuggestedNightlyRateCents: fallbackFloored.effectiveCents,
    rawAiRateCents: fallbackFloored.rawCents,
    floorApplied: fallbackFloored.floorApplied,
    positioningTiers: fallbackTiers,
    recommendedMinRateCents: fallbackMinFloor,
    recommendedWeekendNightlyRateCents: fallbackWeekend,
    recommendedCleaningFeeCents: fallbackFees.cleaningFeeCents,
    recommendedSecurityDepositCents: fallbackFees.securityDepositCents,
    recommendedMinNights: input.aiPricingProfile?.stayMix === "MID_TERM" ? 7 : 2,
    recommendedMaxNights: input.aiPricingProfile?.stayMix === "MID_TERM" ? 90 : 30,
    recommendedWeeklyDiscountPercent: fallbackWeekly,
    recommendedMonthlyDiscountPercent: fallbackMonthly,
    marketAdrCents: marketComps.medianRateCents ?? baselineCents,
    estimatedOccupancyPercent: fallbackOcc,
    lastMinuteDiscountPercent: fallbackLastMin,
    farOutPremiumPercent: fallbackFarOut,
    webGrounded: false,
    groundingSourceCount: 0,
    confidence: baseConfidence,
    marketComps,
    rationale: `${compClause} and your ${input.bedrooms}-bedroom, ${input.maxGuests}-guest layout, we recommend $${Math.round(fallbackFloored.effectiveCents / 100)}/night base (floor $${Math.round(fallbackMinFloor / 100)}/night, weekends $${Math.round(fallbackWeekend / 100)}/night).`,
    seasonalSuggestions: fallbackSeasons,
    recommendedMonthlySeasonalityCurve: metroSeasonality?.monthlyIndices ?? null,
    recommendedDayOfWeekCurve: metroSeasonality?.dayOfWeekCurve ?? null,
    metroSeasonality,
    detectedEvents,
    searchDemandSurges,
    marketPulse,
    listingHistory,
    deterministicAnchor: baseAnchor,
    hostBaseAdvisory: buildHostBaseRateAdvisory(
      input.currentBaseRateCents,
      fallbackFloored.effectiveCents
    ),
    extractionMode: "FALLBACK",
  };

  const locationLine = formatLocationLine(input);
  const profileLines = buildHostProfilePromptLines(input.aiPricingProfile);
  const historyLines = buildListingHistoryPromptLines(listingHistory);
  const metroLines = formatMetroSeasonalityPromptBlock(metroSeasonality);
  const eventLines = formatLocalEventsPromptBlock(detectedEvents);
  const searchSurgeLines = formatSearchCompressionPromptBlock(searchDemandSurges);
  const marketPulseLines = formatMarketPulsePromptBlock(marketPulse);
  const prompt = isQuickBase
    ? [
        "You are a fast PriceLabs-style Hyper-Local Short-Term Rental Pricing & Fee Estimator for Vacation Marketplace.",
        "Use Google Search to identify the exact resort/neighborhood for this address and return realistic BOOKED comparable rates (Base Nightly Rate, Tiers, Floor, Weekend Rate, Cleaning Fee, and Security Deposit) for the same bedroom count and property type.",
        `Today: ${todayIso}`,
        `Property: "${input.title || "Short-Term Rental"}" (${input.propertyType})`,
        `Exact Location: ${locationLine || `${input.city}, ${input.stateProvince}`}`,
        `Layout: ${input.bedrooms}BR / ${input.bathrooms}BA, max ${input.maxGuests} guests`,
        input.amenities.length > 0 ? `Amenities: ${input.amenities.join(", ")}` : "",
        input.currentBaseRateCents
          ? `Host current Base Price: $${(input.currentBaseRateCents / 100).toFixed(0)}/night`
          : "",
        marketComps.compCount >= 2 && marketComps.medianRateCents
          ? `Internal VMP comps (${marketComps.scopeLabel}, n=${marketComps.compCount}): median $${Math.round(marketComps.medianRateCents / 100)}/night.`
          : "",
        ...profileLines,
        ...historyLines,
        "",
        "RULES:",
        "- Optimize for booked RevPAR (same bedroom count in this exact complex/neighborhood). Do not double-count standard amenities.",
        "- Return conservativeRateCents (25th–35th pct), aiSuggestedNightlyRateCents (balanced RevPAR), premiumRateCents (70th–80th pct), recommendedMinRateCents (65%–80% of base), recommendedWeekendNightlyRateCents (+8%–14% destination resorts / +15%–25% weekend markets).",
        "- Provide realistic recommendedCleaningFeeCents ($75–$125 1BR condo, $125–$185 2–3BR home, $200–$350 large villa) and recommendedSecurityDepositCents ($150–$300 midscale condo, $250–$500 home, $500–$1,000 luxury/pool).",
        "- Keep ALL monetary values in integer USD cents (e.g. $180 = 18000) and keep rationale concise (1–2 sentences).",
        "",
        "Return ONLY valid JSON:",
        `{
  "conservativeRateCents": number,
  "aiSuggestedNightlyRateCents": number,
  "premiumRateCents": number,
  "recommendedMinRateCents": number,
  "recommendedWeekendNightlyRateCents": number,
  "recommendedCleaningFeeCents": number,
  "recommendedSecurityDepositCents": number,
  "recommendedMinNights": number,
  "recommendedMaxNights": number,
  "recommendedWeeklyDiscountPercent": number,
  "recommendedMonthlyDiscountPercent": number,
  "marketAdrCents": number,
  "estimatedOccupancyPercent": number,
  "lastMinuteDiscountPercent": number,
  "farOutPremiumPercent": number,
  "rationale": string
}`,
      ]
        .filter(Boolean)
        .join("\n")
    : [
        "You are a PriceLabs-style Hyper-Local Short-Term Rental Revenue Management & Dynamic Pricing Engine for Vacation Marketplace.",
        "Use Google Search to identify the EXACT resort, subdivision, or neighborhood for this street address and research ACTUAL current Airbnb, Vrbo, AirDNA, and PriceLabs Average Daily Rates (ADR), occupancy rates, and local seasonality for comparable units of the SAME bedroom count and property type.",
        `Today's date: ${todayIso}`,
        `Property: "${input.title || "Short-Term Rental"}" (${input.propertyType})`,
        `Exact Location: ${locationLine || `${input.city}, ${input.stateProvince}`}`,
        `Layout: ${input.bedrooms} bedrooms, ${input.bathrooms} bathrooms, up to ${input.maxGuests} guests`,
        input.amenities.length > 0 ? `Amenities: ${input.amenities.join(", ")}` : "",
        input.vacationExperiences?.length
          ? `Experiences: ${input.vacationExperiences.join(", ")}`
          : "",
        input.currentBaseRateCents
          ? `Host current Base Price: $${(input.currentBaseRateCents / 100).toFixed(0)}/night`
          : "",
        marketComps.compCount >= 2 && marketComps.medianRateCents
          ? `Internal VMP market comps (${marketComps.scopeLabel}, n=${marketComps.compCount}): median $${Math.round(marketComps.medianRateCents / 100)}/night, p25 $${Math.round((marketComps.p25RateCents ?? marketComps.medianRateCents) / 100)}, p75 $${Math.round((marketComps.p75RateCents ?? marketComps.medianRateCents) / 100)}.`
          : "No internal VMP comps in this ZIP yet — rely on live Google Search STR market benchmarks for this exact address/complex, bedroom count, and property type.",
        ...profileLines,
        ...historyLines,
        ...metroLines,
        ...eventLines,
        ...searchSurgeLines,
        ...marketPulseLines,
        "",
        "STRICT PRICELABS-STYLE PRICING RULES:",
        "1. Optimize for RevPAR (Occupancy × ADR), NOT aspirational unbooked list prices. Target *booked* comparable units with the exact same bedroom count in this exact resort/complex/neighborhood.",
        "2. Provide 3 PriceLabs-style Base Price positioning tiers in integer USD cents:",
        "   - conservativeRateCents: High-occupancy / value-positioned tier (25th–35th percentile of booked comps, maximizes bookings).",
        "   - aiSuggestedNightlyRateCents (market median): Balanced RevPAR tier (45th–55th percentile of booked comps; adjust modestly for host Property Positioning Tier — e.g. Upscale is roughly +10% to +15% above same-bedroom market median, never using larger 4–6BR homes as comps for a 2BR unit).",
        "   - premiumRateCents: Recently remodeled / top-rated / best-view tier (70th–80th percentile of booked comps).",
        "3. Do NOT over-inflate for standard table-stakes amenities (Wi-Fi, AC, kitchen, parking, laundry, or shared resort pools/hot tubs) — those are already included in comparable condo/home ADRs.",
        "4. Weekend spread (recommendedWeekendNightlyRateCents) should match THIS market's actual Fri–Sat demand: typically +8% to +14% for week-long destination resort markets (e.g. Disney/Orlando, Hawaii, beach weeks) and +15% to +25% for drive-to weekend getaway markets (e.g. Branson, lakes, mountain cabins). Our pricing engine automatically applies this weekend uplift on top of multi-week seasonal weekday rates.",
        "5. Provide a realistic Minimum Price Floor (recommendedMinRateCents, typically 65%–80% of base) for slow/orphan/last-minute nights.",
        "6. For seasonalSuggestions, provide 12 to 18 realistic upcoming windows covering the next 12 months from Today's date using TWO complementary types (use clean, guest-friendly labels like 'Summer Peak Season' or 'Independence Day Weekend' — do NOT include internal tags in labels; keep each season's rationale ultra-concise <= 12 words; our engine automatically gives shorter holiday/event windows priority over broader seasonal blocks):",
        "   - Broad multi-week seasonal windows (5–6 windows, 21+ nights each): MUST contiguously partition the ENTIRE upcoming 365 days starting from Today's date with ZERO unmodeled gaps (each broad season's startDate must immediately follow the previous broad season's endDate so no shoulder weeks like late October, early November, or early December are left uncovered!). Explicitly capture ALL true off-peak/low-season troughs (e.g. post-holiday Jan–Feb AND late-Aug through mid-Nov back-to-school/fall trough plus early-Dec pre-holiday lull in Florida/Disney, or Jan–Feb deep winter & late-Aug/Sep shoulder in Branson; demandIndex 0.68–0.85), shoulder months (0.88–1.05), and multi-week peak seasons (1.10–1.35). Set each multi-week seasonal aiSuggestedRateCents to the WEEKDAY rate for that season (since our engine automatically adds the Fri–Sat weekend uplift and far-out curve). Do NOT lump quiet shoulder weeks into a 2-month peak block.",
        "   - Short holiday & verified local event spike windows (7–12 windows, 1–14 nights each): Pull directly from the VERIFIED UPCOMING HOLIDAYS & LOCAL DESTINATION EVENTS list above (prioritizing HIGH-impact holidays like Christmas/NYE, Presidents' Day, Easter, Passover in major resort states, Memorial Day, Juneteenth, Independence Day/July 4th, Labor Day, Thanksgiving, PLUS the highest-impact local conventions, expos, marathons, concerts, and youth sports championships verified for this metro). Keep multipliers realistic for BOOKED rates (typically 1.25–1.80 for conventions/holiday breaks in destination resorts, up to 1.80–2.40 for peak drive-to holidays like July 4th) — remember our engine also adds far-out premiums automatically for dates booked months ahead, so do not double-count far-out markups inside demandIndex.",
        "   - Every demandIndex MUST be a decimal multiplier between 0.50 and 3.00 (NOT a 0–100 score), with aiSuggestedRateCents anchored cleanly to aiSuggestedNightlyRateCents × demandIndex.",
        "7. Also provide realistic market-calibrated recommendedCleaningFeeCents (based on property type, bedrooms/bathrooms, and local turnover labor rates — typically $75–$125 for 1BR condos, $125–$185 for 2–3BR homes, $200–$350 for large villas) and recommendedSecurityDepositCents (refundable damage deposit — typically $150–$300 for midscale condos, $250–$500 for homes, $500–$1,000 for luxury/pool properties).",
        "8. Keep ALL monetary amounts in integer USD cents (e.g. $89/night = 8900, $125 cleaning fee = 12500, $300 deposit = 30000).",
        "",
        "Return ONLY valid JSON with this exact shape:",
        `{
  "conservativeRateCents": number,
  "aiSuggestedNightlyRateCents": number,
  "premiumRateCents": number,
  "recommendedMinRateCents": number,
  "recommendedWeekendNightlyRateCents": number,
  "recommendedCleaningFeeCents": number,
  "recommendedSecurityDepositCents": number,
  "recommendedMinNights": number,
  "recommendedMaxNights": number,
  "recommendedWeeklyDiscountPercent": number,
  "recommendedMonthlyDiscountPercent": number,
  "marketAdrCents": number,
  "estimatedOccupancyPercent": number,
  "lastMinuteDiscountPercent": number,
  "farOutPremiumPercent": number,
  "rationale": string,
  "seasonalSuggestions": [
    { "label": string, "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD", "aiSuggestedRateCents": number, "minNights": number, "demandLevel": "LOW" | "MODERATE" | "HIGH" | "PEAK", "demandIndex": number, "rationale": string }
  ]
}`,
      ]
        .filter(Boolean)
        .join("\n");

  try {
    const gen = await generateGroundedJson(prompt);
    if (!gen.text) return fallback;
    const cleaned = extractJsonObjectFromText(gen.text);
    const parsed = JSON.parse(cleaned) as Partial<AiPropertyPricingEstimate> & {
      conservativeRateCents?: number;
      premiumRateCents?: number;
    };

    const roundingMode = input.aiPricingProfile?.advancedOverrides?.priceRounding ?? null;
    const rawProposedAiBase =
      typeof parsed.aiSuggestedNightlyRateCents === "number" &&
      parsed.aiSuggestedNightlyRateCents >= 3_000 &&
      parsed.aiSuggestedNightlyRateCents <= 2_500_000
        ? roundToNearestDollarCents(parsed.aiSuggestedNightlyRateCents)
        : effectiveFallbackBaseCents;

    const clampedBase = clampAiBaseRateToAnchor({
      proposedCents: rawProposedAiBase,
      anchor: baseAnchor,
    });
    const rawAiBase = applyPriceRoundingCents(clampedBase.rateCents, roundingMode);

    const baseFloored = applyMinimumAcceptableFloor(rawAiBase, input.minAcceptableRateCents);
    const aiBase = baseFloored.effectiveCents;

    const positioningTiers = buildPositioningTiers(
      rawAiBase,
      parsed.conservativeRateCents,
      parsed.premiumRateCents
    );

    const minFloor =
      typeof parsed.recommendedMinRateCents === "number" &&
      parsed.recommendedMinRateCents >= 3_000 &&
      parsed.recommendedMinRateCents <= aiBase
        ? roundToNearestDollarCents(parsed.recommendedMinRateCents)
        : roundToNearestFiveDollarsCents(aiBase * 0.72);

    const weekend =
      typeof parsed.recommendedWeekendNightlyRateCents === "number" &&
      parsed.recommendedWeekendNightlyRateCents >= aiBase &&
      parsed.recommendedWeekendNightlyRateCents <= Math.max(aiBase * 1.6, 3_000_000)
        ? roundToNearestDollarCents(parsed.recommendedWeekendNightlyRateCents)
        : roundToNearestFiveDollarsCents(aiBase * 1.15);

    const calibratedFallbackFees = estimateRecommendedFeesCents(input, aiBase);
    const recommendedCleaningFeeCents =
      typeof parsed.recommendedCleaningFeeCents === "number" &&
      Number.isFinite(parsed.recommendedCleaningFeeCents) &&
      parsed.recommendedCleaningFeeCents >= 0 &&
      parsed.recommendedCleaningFeeCents <= 150_000
        ? Math.round(parsed.recommendedCleaningFeeCents / 100) * 100
        : calibratedFallbackFees.cleaningFeeCents;

    const recommendedSecurityDepositCents =
      typeof parsed.recommendedSecurityDepositCents === "number" &&
      Number.isFinite(parsed.recommendedSecurityDepositCents) &&
      parsed.recommendedSecurityDepositCents >= 0 &&
      parsed.recommendedSecurityDepositCents <= 500_000
        ? Math.round(parsed.recommendedSecurityDepositCents / 100) * 100
        : calibratedFallbackFees.securityDepositCents;

    const marketAdrCents =
      typeof parsed.marketAdrCents === "number" &&
      parsed.marketAdrCents >= 3_000 &&
      parsed.marketAdrCents <= 2_500_000
        ? roundToNearestDollarCents(parsed.marketAdrCents)
        : marketComps.medianRateCents ?? rawAiBase;

    const estimatedOccupancyPercent =
      typeof parsed.estimatedOccupancyPercent === "number" &&
      parsed.estimatedOccupancyPercent >= 10 &&
      parsed.estimatedOccupancyPercent <= 98
        ? Math.round(parsed.estimatedOccupancyPercent)
        : null;

    const parsedSeasons: AiSeasonalSuggestion[] = Array.isArray(parsed.seasonalSuggestions)
      ? parsed.seasonalSuggestions
          .filter(
            (s): s is AiSeasonalSuggestion =>
              Boolean(
                s &&
                  typeof s.label === "string" &&
                  typeof s.startDate === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/.test(s.startDate) &&
                  typeof s.endDate === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/.test(s.endDate) &&
                  s.startDate < s.endDate &&
                  typeof s.aiSuggestedRateCents === "number" &&
                  s.aiSuggestedRateCents >= 3_000
              )
          )
          .slice(0, 22)
          .map((s) => {
            const rawSeasonRate = applyPriceRoundingCents(
              roundToNearestDollarCents(s.aiSuggestedRateCents),
              roundingMode
            );
            const computedIndex = Number((rawSeasonRate / Math.max(3_000, rawAiBase)).toFixed(2));
            const demandIndex =
              typeof s.demandIndex === "number" && s.demandIndex >= 0.4 && s.demandIndex <= 3.0
                ? Number(s.demandIndex.toFixed(2))
                : computedIndex;
            const floored = applyMinimumAcceptableFloor(
              rawSeasonRate,
              input.minAcceptableRateCents
            );
            return {
              label: s.label.trim().slice(0, 100),
              startDate: s.startDate,
              endDate: s.endDate,
              aiSuggestedRateCents: floored.effectiveCents,
              rawAiRateCents: floored.rawCents,
              floorApplied: floored.floorApplied,
              minNights: Math.max(1, Math.min(30, Math.round(s.minNights || 2))),
              demandLevel: (["LOW", "MODERATE", "HIGH", "PEAK"].includes(s.demandLevel)
                ? s.demandLevel
                : demandIndex < 0.9
                  ? "LOW"
                  : demandIndex > 1.2
                    ? "PEAK"
                    : demandIndex > 1.05
                      ? "HIGH"
                      : "MODERATE") as "LOW" | "MODERATE" | "HIGH" | "PEAK",
              demandIndex,
              rationale:
                typeof s.rationale === "string" && s.rationale.trim()
                  ? s.rationale.trim().slice(0, 260)
                  : `Market-calibrated seasonal rate (${demandIndex.toFixed(2)}× base) for ${s.label}.`,
            };
          })
      : [];

    const minNights =
      typeof parsed.recommendedMinNights === "number"
        ? Math.max(1, Math.min(14, Math.round(parsed.recommendedMinNights)))
        : fallback.recommendedMinNights;
    const maxNights =
      typeof parsed.recommendedMaxNights === "number"
        ? Math.max(minNights, Math.min(180, Math.round(parsed.recommendedMaxNights)))
        : fallback.recommendedMaxNights;

    const confidence: "HIGH" | "MEDIUM" | "LOW" =
      marketComps.compCount >= 4 || (gen.webGrounded && gen.groundingSourceCount >= 3)
        ? "HIGH"
        : marketComps.compCount >= 1 || gen.webGrounded
          ? "MEDIUM"
          : "LOW";

    const resultEstimate: AiPropertyPricingEstimate = {
      aiSuggestedNightlyRateCents: aiBase,
      rawAiRateCents: baseFloored.rawCents,
      floorApplied: baseFloored.floorApplied,
      positioningTiers,
      recommendedMinRateCents: minFloor,
      recommendedWeekendNightlyRateCents: weekend,
      recommendedCleaningFeeCents,
      recommendedSecurityDepositCents,
      recommendedMinNights: minNights,
      recommendedMaxNights: maxNights,
      recommendedWeeklyDiscountPercent:
        typeof parsed.recommendedWeeklyDiscountPercent === "number"
          ? Math.max(0, Math.min(40, Math.round(parsed.recommendedWeeklyDiscountPercent)))
          : fallback.recommendedWeeklyDiscountPercent,
      recommendedMonthlyDiscountPercent:
        typeof parsed.recommendedMonthlyDiscountPercent === "number"
          ? Math.max(0, Math.min(55, Math.round(parsed.recommendedMonthlyDiscountPercent)))
          : fallback.recommendedMonthlyDiscountPercent,
      marketAdrCents,
      estimatedOccupancyPercent,
      lastMinuteDiscountPercent:
        typeof parsed.lastMinuteDiscountPercent === "number"
          ? Math.max(0, Math.min(40, Math.round(parsed.lastMinuteDiscountPercent)))
          : fallback.lastMinuteDiscountPercent,
      farOutPremiumPercent:
        typeof parsed.farOutPremiumPercent === "number"
          ? Math.max(0, Math.min(35, Math.round(parsed.farOutPremiumPercent)))
          : fallback.farOutPremiumPercent,
      webGrounded: gen.webGrounded,
      groundingSourceCount: gen.groundingSourceCount,
      confidence,
      marketComps,
      rationale:
        typeof parsed.rationale === "string" && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 420)
          : fallback.rationale,
      seasonalSuggestions: isQuickBase
        ? []
        : parsedSeasons.length > 0
          ? parsedSeasons
          : fallbackSeasons,
      recommendedMonthlySeasonalityCurve: metroSeasonality?.monthlyIndices ?? null,
      recommendedDayOfWeekCurve: metroSeasonality?.dayOfWeekCurve ?? null,
      metroSeasonality,
      detectedEvents,
      searchDemandSurges,
      marketPulse,
      listingHistory,
      deterministicAnchor: clampedBase.anchor,
      hostBaseAdvisory: buildHostBaseRateAdvisory(input.currentBaseRateCents, aiBase),
      extractionMode: "AI",
    };

    if (env.NODE_ENV !== "test") {
      setCachedEstimate(cacheKey, resultEstimate);
    }
    return resultEstimate;
  } catch (err) {
    console.warn("AI Pricing Agent estimate failed; using market-calibrated fallback:", err);
    return fallback;
  }
}

/**
 * Specialized Season Pricing Agent (PriceLabs Hyper-Local Pulse style):
 * Researches local seasonal demand for the exact address/resort & date window, anchors to
 * Host Base Price × Local Seasonal Demand Index (just like PriceLabs) when a Base Price is set,
 * and enforces the host's Minimum Acceptable Price floor if configured.
 */
export async function runAiSeasonPricingAgent(
  input: PricingAgentPropertyInput,
  season: { label?: string | null | undefined; startDate: string; endDate: string }
): Promise<AiSeasonPricingEstimate> {
  const marketComps = await queryMarketComps(input);
  const baselineCents = estimateAttributeBaselineCents(input, marketComps);
  const hasHostBase =
    typeof input.currentBaseRateCents === "number" && input.currentBaseRateCents >= 3_000;
  const hostBaseCents = hasHostBase ? Math.round(input.currentBaseRateCents!) : null;
  const effectiveAnchorCents = hostBaseCents ?? baselineCents;

  const label = (season.label ?? "").trim() || "Seasonal Window";
  const seasonCurve = estimateSeasonMultiplier(
    season.startDate,
    season.endDate,
    label,
    input.stateProvince
  );
  const scaledFallbackMult = scaleSeasonalMultiplierForProfile(
    seasonCurve.multiplier,
    input.aiPricingProfile
  );
  const rawFallbackRateCents = applyPriceRoundingCents(
    roundToNearestDollarCents(effectiveAnchorCents * scaledFallbackMult),
    input.aiPricingProfile?.advancedOverrides?.priceRounding
  );
  const fallbackFloored = applyMinimumAcceptableFloor(
    rawFallbackRateCents,
    input.minAcceptableRateCents
  );
  const pctDiff = Math.round((scaledFallbackMult - 1) * 100);
  const diffStr = pctDiff >= 0 ? `+${pctDiff}%` : `${pctDiff}%`;

  const fallback: AiSeasonPricingEstimate = {
    label,
    startDate: season.startDate,
    endDate: season.endDate,
    aiSuggestedRateCents: fallbackFloored.effectiveCents,
    rawAiRateCents: fallbackFloored.rawCents,
    floorApplied: fallbackFloored.floorApplied,
    anchoredToBaseRateCents: hostBaseCents,
    marketAdrCents: marketComps.medianRateCents ?? baselineCents,
    estimatedOccupancyPercent:
      seasonCurve.demandLevel === "PEAK"
        ? 72
        : seasonCurve.demandLevel === "HIGH"
          ? 62
          : seasonCurve.demandLevel === "LOW"
            ? 34
            : 48,
    demandIndex: Number(scaledFallbackMult.toFixed(2)),
    recommendedMinNights: seasonCurve.minNights,
    demandLevel: seasonCurve.demandLevel,
    webGrounded: false,
    groundingSourceCount: 0,
    rationale: `${seasonCurve.demandLevel} seasonal demand (${scaledFallbackMult.toFixed(2)}× / ${diffStr} vs. $${Math.round(effectiveAnchorCents / 100)} base) in ${input.city || "this market"}, ${input.stateProvince || "US"} for ${season.startDate} to ${season.endDate}.`,
    marketComps,
    extractionMode: "FALLBACK",
  };

  const locationLine = formatLocationLine(input);
  const seasonProfileLines = buildHostProfilePromptLines(input.aiPricingProfile);
  const prompt = [
    "You are a PriceLabs-style Hyper-Local Short-Term Rental Seasonal Pricing Engine.",
    "Use Google Search to identify the EXACT resort, complex, or neighborhood for this street address and research ACTUAL current Airbnb, Vrbo, AirDNA, and PriceLabs nightly rates and seasonal occupancy for comparable units of the SAME bedroom count during THIS SPECIFIC date window.",
    `Property: "${input.title || "Short-Term Rental"}" (${input.propertyType})`,
    `Exact Location: ${locationLine || `${input.city}, ${input.stateProvince}`}`,
    `Layout: ${input.bedrooms} bedrooms, ${input.bathrooms} bathrooms, max ${input.maxGuests} guests`,
    input.amenities.length > 0 ? `Amenities: ${input.amenities.join(", ")}` : "",
    hostBaseCents
      ? `Host Base Price (PriceLabs anchor): $${Math.round(hostBaseCents / 100)}/night`
      : "",
    marketComps.compCount >= 2 && marketComps.medianRateCents
      ? `Internal VMP market comps (${marketComps.scopeLabel}, n=${marketComps.compCount}): median $${Math.round(marketComps.medianRateCents / 100)}/night.`
      : "",
    `Target Season Window: "${label}" from ${season.startDate} to ${season.endDate}`,
    ...seasonProfileLines,
    "",
    "STRICT PRICELABS-STYLE SEASONAL RULES:",
    "1. Determine the real Hyper-Local seasonal demandIndex as a DECIMAL multiplier relative to the property's annual base price (MUST be between 0.50 and 2.20, e.g. 0.75 for 25% below base or 1.25 for 25% above base — NEVER a 0–100 score!):",
    "   - Slow / off-peak season (e.g., Jan–Feb in Branson MO or Myrtle Beach; summer in Phoenix/Sedona): demandIndex 0.68–0.85 (LOW).",
    "   - Shoulder season: demandIndex 0.90–1.05 (MODERATE).",
    "   - High season (e.g., summer lake/beach season, spring break, fall foliage): demandIndex 1.12–1.28 (HIGH).",
    "   - Peak / major holiday or festival (e.g., Ozark Mountain Christmas, Thanksgiving, Christmas/NYE, peak ski): demandIndex 1.25–1.42 (PEAK).",
    hostBaseCents
      ? `2. Just like PriceLabs, anchor aiSuggestedRateCents to Host Base Price ($${Math.round(hostBaseCents / 100)}) × demandIndex (rounded to nearest dollar). Also report the broader local marketAdrCents for comparable ${input.bedrooms}BR units in this exact complex/ZIP.`
      : "2. Set aiSuggestedRateCents to the realistic RevPAR-competitive nightly rate for booked comparable units during this date window.",
    "3. Keep all monetary rates in integer USD cents (e.g. $111/night = 11100).",
    "",
    "Return ONLY valid JSON with shape:",
    `{
  "aiSuggestedRateCents": number,
  "marketAdrCents": number,
  "estimatedOccupancyPercent": number,
  "demandIndex": number,
  "recommendedMinNights": number,
  "demandLevel": "LOW" | "MODERATE" | "HIGH" | "PEAK",
  "rationale": string
}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const gen = await generateGroundedJson(prompt);
    if (!gen.text) return fallback;
    const cleaned = extractJsonObjectFromText(gen.text);
    const parsed = JSON.parse(cleaned) as Partial<AiSeasonPricingEstimate>;

    const marketAdrCents =
      typeof parsed.marketAdrCents === "number" &&
      parsed.marketAdrCents >= 3_000 &&
      parsed.marketAdrCents <= 3_500_000
        ? roundToNearestDollarCents(parsed.marketAdrCents)
        : marketComps.medianRateCents ?? baselineCents;

    const hasValidDemandIndex =
      typeof parsed.demandIndex === "number" &&
      parsed.demandIndex >= 0.45 &&
      parsed.demandIndex <= 2.2;

    const hasValidDirectRate =
      typeof parsed.aiSuggestedRateCents === "number" &&
      parsed.aiSuggestedRateCents >= 3_000 &&
      parsed.aiSuggestedRateCents <= 3_500_000;

    // PriceLabs anchoring: when the host has a Base Price AND Gemini returned a valid seasonal demandIndex,
    // compute Host Base × demandIndex so the seasonal curve stays anchored to the host's base price.
    // If Gemini only returned a direct rate (e.g. legacy mock), honor that rate cleanly.
    let rawRateCents: number;
    let demandIndex: number;

    if (hostBaseCents && hasValidDemandIndex) {
      demandIndex = Number(parsed.demandIndex!.toFixed(2));
      rawRateCents = roundToNearestDollarCents(hostBaseCents * demandIndex);
    } else if (hasValidDirectRate) {
      rawRateCents = roundToNearestDollarCents(parsed.aiSuggestedRateCents!);
      demandIndex = hasValidDemandIndex
        ? Number(parsed.demandIndex!.toFixed(2))
        : Number((rawRateCents / Math.max(3_000, hostBaseCents ?? marketAdrCents)).toFixed(2));
    } else {
      demandIndex = Number(seasonCurve.multiplier.toFixed(2));
      rawRateCents = rawFallbackRateCents;
    }

    const seasonRoundingMode = input.aiPricingProfile?.advancedOverrides?.priceRounding ?? null;
    if (seasonRoundingMode) {
      rawRateCents = applyPriceRoundingCents(rawRateCents, seasonRoundingMode);
    }

    const floored = applyMinimumAcceptableFloor(rawRateCents, input.minAcceptableRateCents);

    const estimatedOccupancyPercent =
      typeof parsed.estimatedOccupancyPercent === "number" &&
      parsed.estimatedOccupancyPercent >= 10 &&
      parsed.estimatedOccupancyPercent <= 98
        ? Math.round(parsed.estimatedOccupancyPercent)
        : fallback.estimatedOccupancyPercent;

    return {
      label,
      startDate: season.startDate,
      endDate: season.endDate,
      aiSuggestedRateCents: floored.effectiveCents,
      rawAiRateCents: floored.rawCents,
      floorApplied: floored.floorApplied,
      anchoredToBaseRateCents: hostBaseCents,
      marketAdrCents,
      estimatedOccupancyPercent,
      demandIndex,
      recommendedMinNights:
        typeof parsed.recommendedMinNights === "number"
          ? Math.max(1, Math.min(30, Math.round(parsed.recommendedMinNights)))
          : fallback.recommendedMinNights,
      demandLevel: (["LOW", "MODERATE", "HIGH", "PEAK"].includes(parsed.demandLevel ?? "")
        ? parsed.demandLevel
        : fallback.demandLevel) as "LOW" | "MODERATE" | "HIGH" | "PEAK",
      webGrounded: gen.webGrounded,
      groundingSourceCount: gen.groundingSourceCount,
      rationale:
        typeof parsed.rationale === "string" && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 360)
          : fallback.rationale,
      marketComps,
      extractionMode: "AI",
    };
  } catch (err) {
    console.warn("AI Season Pricing Agent failed; using fallback:", err);
    return fallback;
  }
}
