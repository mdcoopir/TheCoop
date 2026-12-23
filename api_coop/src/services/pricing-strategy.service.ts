import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import {
  applyPriceRoundingCents,
  interpolateMonthlySeasonalityMultiplier,
  resolveDynamicMinStayNights,
  resolveEffectiveFarOutConfig,
  resolveEffectiveLastMinuteConfig,
  resolveEffectiveNightMinFloorCents,
  resolveEffectiveOrphanConfig,
  resolveSeasonAwareDayOfWeekPercent,
  type AiPricingProfile,
  type HostDefaultAiPricingProfile,
} from "./ai-pricing-profile.js";

export const PRICING_STRATEGIES = [
  "FIXED_BASE",
  "WEEKEND_PREMIUM",
  "SEASONAL_AND_HOLIDAY",
  "LENGTH_OF_STAY",
  "SMART_BALANCED",
  "AI_DYNAMIC",
] as const;

/** Number of days beyond `farOutCfg.windowDays` over which the far-out premium ramps linearly from 0% to full premium. */
export const FAR_OUT_RAMP_SPAN_DAYS = 140;

export type PricingStrategyType = (typeof PRICING_STRATEGIES)[number];
export type PriceAdjustmentType = "DOLLARS" | "PERCENT";
export type SeasonalPricingMode = "FIXED" | "AI_ADJUSTED";

export interface PricingStrategyOption {
  id: PricingStrategyType;
  label: string;
  tagline: string;
  description: string;
  enablesWeekendRates: boolean;
  enablesSeasonalOverrides: boolean;
  enablesLengthOfStayDiscounts: boolean;
  enablesAiDynamicPricing?: boolean;
  requiresHostPlus?: boolean;
}

export const PRICING_STRATEGY_OPTIONS: PricingStrategyOption[] = [
  {
    id: "FIXED_BASE",
    label: "Steady Flat Rate",
    tagline: "Simple & predictable year-round",
    description:
      "Charge one consistent nightly rate every night of the year with optional minimum and maximum stay rules.",
    enablesWeekendRates: false,
    enablesSeasonalOverrides: false,
    enablesLengthOfStayDiscounts: false,
  },
  {
    id: "WEEKEND_PREMIUM",
    label: "Weekend & Weekday Pricing",
    tagline: "Earn more on Fri–Sat peak nights",
    description:
      "Set a higher nightly rate for peak weekend nights while keeping weekdays competitive to boost occupancy.",
    enablesWeekendRates: true,
    enablesSeasonalOverrides: false,
    enablesLengthOfStayDiscounts: false,
  },
  {
    id: "SEASONAL_AND_HOLIDAY",
    label: "Seasonal & Holiday Rates",
    tagline: "Capture peak season & event demand",
    description:
      "Create date-range pricing windows for holidays, peak travel seasons, and local events with custom minimum stays.",
    enablesWeekendRates: false,
    enablesSeasonalOverrides: true,
    enablesLengthOfStayDiscounts: false,
  },
  {
    id: "LENGTH_OF_STAY",
    label: "Weekly & Monthly Discounts",
    tagline: "Attract longer stays & fewer turnovers",
    description:
      "Reward guests who book 7+ nights or 28+ nights with automatic percentage discounts off the accommodation subtotal.",
    enablesWeekendRates: false,
    enablesSeasonalOverrides: false,
    enablesLengthOfStayDiscounts: true,
  },
  {
    id: "SMART_BALANCED",
    label: "Full Dynamic Strategy",
    tagline: "Weekends + Seasons + Stay Discounts",
    description:
      "Combine weekend premiums, seasonal/holiday date overrides, and automatic weekly/monthly discounts in one cohesive strategy.",
    enablesWeekendRates: true,
    enablesSeasonalOverrides: true,
    enablesLengthOfStayDiscounts: true,
  },
  {
    id: "AI_DYNAMIC",
    label: "AI Smart Pricing Agent",
    tagline: "AI market-driven rate ± your offset",
    description:
      "Our specialized AI pricing agent analyzes nearby comps, amenities, and seasonal demand to price your property—plus or minus your specified dollar or % amount.",
    enablesWeekendRates: true,
    enablesSeasonalOverrides: true,
    enablesLengthOfStayDiscounts: true,
    enablesAiDynamicPricing: true,
    requiresHostPlus: true,
  },
];

export interface HostDefaultPricingStrategy {
  pricingStrategy: PricingStrategyType;
  weekendPremiumPercent: number;
  weekendDays: number[];
  weeklyDiscountPercent: number;
  monthlyDiscountPercent: number;
  minNights: number;
  maxNights: number;
  aiPriceAdjustmentType?: PriceAdjustmentType;
  aiPriceAdjustmentValue?: number;
  aiPricingProfileDefaults?: HostDefaultAiPricingProfile;
}

export const DEFAULT_HOST_PRICING_STRATEGY: HostDefaultPricingStrategy = {
  pricingStrategy: "FIXED_BASE",
  weekendPremiumPercent: 20,
  weekendDays: [5, 6],
  weeklyDiscountPercent: 0,
  monthlyDiscountPercent: 0,
  minNights: 1,
  maxNights: 30,
  aiPriceAdjustmentType: "DOLLARS",
  aiPriceAdjustmentValue: 0,
};

export function applyAiPriceAdjustment(
  aiBaseCents: number,
  adjustmentType: PriceAdjustmentType = "DOLLARS",
  adjustmentValue = 0,
  minFloorCents?: number | null,
  maxCeilingCents?: number | null
): number {
  const safeBase = Math.max(100, Math.round(aiBaseCents));
  const raw =
    adjustmentType === "PERCENT"
      ? Math.round(safeBase * (1 + adjustmentValue / 100))
      : safeBase + Math.round(adjustmentValue);

  let effective = Math.max(100, raw);
  if (typeof minFloorCents === "number" && Number.isFinite(minFloorCents) && minFloorCents >= 100) {
    effective = Math.max(Math.round(minFloorCents), effective);
  }
  if (
    typeof maxCeilingCents === "number" &&
    Number.isFinite(maxCeilingCents) &&
    maxCeilingCents >= 100 &&
    (typeof minFloorCents !== "number" || maxCeilingCents >= minFloorCents)
  ) {
    effective = Math.min(Math.round(maxCeilingCents), effective);
  }
  return Math.max(100, effective);
}

export function resolveHostDefaultPricingStrategy(
  raw: HostDefaultPricingStrategy | null | undefined
): HostDefaultPricingStrategy {
  if (!raw) return { ...DEFAULT_HOST_PRICING_STRATEGY };
  const strategy = PRICING_STRATEGIES.includes(raw.pricingStrategy)
    ? raw.pricingStrategy
    : "FIXED_BASE";
  const minNights = Math.max(1, Math.min(365, Math.round(raw.minNights ?? 1)));
  const maxNights = Math.max(minNights, Math.min(365, Math.round(raw.maxNights ?? 30)));
  const aiPriceAdjustmentType: PriceAdjustmentType =
    raw.aiPriceAdjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
  const aiPriceAdjustmentValue =
    aiPriceAdjustmentType === "PERCENT"
      ? Math.max(-90, Math.min(200, Math.round(raw.aiPriceAdjustmentValue ?? 0)))
      : Math.max(-500_000, Math.min(500_000, Math.round(raw.aiPriceAdjustmentValue ?? 0)));
  return {
    pricingStrategy: strategy,
    weekendPremiumPercent: Math.max(0, Math.min(200, Math.round(raw.weekendPremiumPercent ?? 20))),
    weekendDays: sanitizeWeekendDays(raw.weekendDays),
    weeklyDiscountPercent: Math.max(0, Math.min(75, Math.round(raw.weeklyDiscountPercent ?? 0))),
    monthlyDiscountPercent: Math.max(0, Math.min(80, Math.round(raw.monthlyDiscountPercent ?? 0))),
    minNights,
    maxNights,
    aiPriceAdjustmentType,
    aiPriceAdjustmentValue,
    ...(raw.aiPricingProfileDefaults
      ? { aiPricingProfileDefaults: raw.aiPricingProfileDefaults }
      : {}),
  };
}

export interface RateOverrideRule {
  dateRange: string; // PostgreSQL daterange, e.g. "[2027-07-01,2027-07-08)"
  nightlyRateCents: number;
  label?: string | null | undefined;
  minNights?: number | null | undefined;
  pricingMode?: SeasonalPricingMode | string | null | undefined;
  aiSuggestedRateCents?: number | null | undefined;
  adjustmentType?: PriceAdjustmentType | string | null | undefined;
  adjustmentValue?: number | null | undefined;
}

export interface PropertyPricingRules {
  pricingStrategy: PricingStrategyType;
  baseNightlyRateCents: number;
  aiSuggestedNightlyRateCents?: number | null | undefined;
  aiPriceAdjustmentType?: PriceAdjustmentType | string | null | undefined;
  aiPriceAdjustmentValue?: number | null | undefined;
  aiMinNightlyRateCents?: number | null | undefined;
  aiMaxNightlyRateCents?: number | null | undefined;
  aiPricingProfile?: AiPricingProfile | null | undefined;
  weekendNightlyRateCents?: number | null | undefined;
  weekendDays?: number[] | null | undefined; // 0=Sun..6=Sat (default [5, 6] = Fri & Sat)
  weeklyDiscountPercent?: number | null | undefined;
  monthlyDiscountPercent?: number | null | undefined;
  minNights?: number | null | undefined;
  maxNights?: number | null | undefined;
  cleaningFeeCents: number;
  serviceFeeBasisPoints: number;
  rateOverrides?: RateOverrideRule[] | undefined;
  /** Optional UTC ISO date (YYYY-MM-DD) used for lead-time pricing (defaults to today). */
  asOfDate?: string | undefined;
  /** Optional booked PostgreSQL dateranges (e.g. "[2027-07-01,2027-07-05)") for orphan-gap & pacing detection. */
  bookedDateRanges?: string[] | undefined;
  /** Optional count of completed/confirmed stays for new-listing launch ramp (<3 bookings). */
  completedBookingsCount?: number | null | undefined;
  /** Optional days elapsed since the property's most recent booking (for booking-recency nudges). */
  daysSinceLastBooking?: number | null | undefined;
  /** Optional Coop Market Pulse / external provider date-keyed neighborhood compression lifts (YYYY-MM-DD -> +0..+50%). */
  marketCompressionPercentByDate?: Record<string, number> | undefined;
}

export interface NightPricingTrace {
  date: string;
  anchorCents: number;
  anchorKind: "BASE" | "WEEKEND" | "SEASONAL_FIXED" | "SEASONAL_AI";
  dayOfWeekPercent: number;
  shoulderSmoothingPercent?: number;
  leadTimePercent: number;
  orphanDiscountPercent: number;
  pacingPercent: number;
  recencyPercent?: number;
  launchDiscountPercent?: number;
  marketCompressionPercent?: number;
  floorClamped: boolean;
  ceilingClamped: boolean;
  finalCents: number;
}

export interface StayPricingBreakdown {
  nights: number;
  rawSubtotalCents: number;
  lengthOfStayDiscountPercent: number;
  lengthOfStayDiscountCents: number;
  subtotalCents: number;
  serviceFeeCents: number;
  totalAmountCents: number;
  effectiveMinNights: number;
  effectiveMaxNights: number;
  orphanGapRelaxed?: boolean;
  checkInAllowed?: boolean;
  checkOutAllowed?: boolean;
  nightBreakdowns?: NightPricingTrace[];
}

function parseHalfOpenDateRange(
  pgRange: string
): { start: string; end: string } | null {
  const match = pgRange.match(/^[\[(](\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})[\])]$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2] };
}

export function sanitizeWeekendDays(days: number[] | null | undefined): number[] {
  if (!Array.isArray(days) || days.length === 0) return [5, 6];
  const valid = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).sort((a, b) => a - b);
  return valid.length > 0 ? valid : [5, 6];
}

export function strategySupportsWeekendRates(strategy: PricingStrategyType): boolean {
  return (
    strategy === "WEEKEND_PREMIUM" ||
    strategy === "SMART_BALANCED" ||
    strategy === "AI_DYNAMIC"
  );
}

export function strategySupportsSeasonalOverrides(strategy: PricingStrategyType): boolean {
  return (
    strategy === "SEASONAL_AND_HOLIDAY" ||
    strategy === "SMART_BALANCED" ||
    strategy === "AI_DYNAMIC"
  );
}

export function strategySupportsLengthOfStayDiscounts(
  strategy: PricingStrategyType
): boolean {
  return (
    strategy === "LENGTH_OF_STAY" ||
    strategy === "SMART_BALANCED" ||
    strategy === "AI_DYNAMIC"
  );
}

export function resolveEffectiveBaseRateCents(rules: PropertyPricingRules): number {
  if (
    rules.pricingStrategy === "AI_DYNAMIC" &&
    typeof rules.aiSuggestedNightlyRateCents === "number" &&
    rules.aiSuggestedNightlyRateCents >= 100
  ) {
    const adjType: PriceAdjustmentType =
      rules.aiPriceAdjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
    return applyAiPriceAdjustment(
      rules.aiSuggestedNightlyRateCents,
      adjType,
      rules.aiPriceAdjustmentValue ?? 0,
      rules.aiMinNightlyRateCents,
      rules.aiMaxNightlyRateCents
    );
  }
  return Math.max(100, Math.round(rules.baseNightlyRateCents));
}

export function resolveEffectiveOverrideRateCents(override: RateOverrideRule): number {
  if (
    override.pricingMode === "AI_ADJUSTED" &&
    typeof override.aiSuggestedRateCents === "number" &&
    override.aiSuggestedRateCents >= 100
  ) {
    const adjType: PriceAdjustmentType =
      override.adjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
    return applyAiPriceAdjustment(
      override.aiSuggestedRateCents,
      adjType,
      override.adjustmentValue ?? 0
    );
  }
  return Math.max(100, Math.round(override.nightlyRateCents));
}

function detectSandwichedOrphanGapNights(
  checkIn: string,
  checkOut: string,
  bookedDateRanges: string[] | undefined
): number | null {
  if (!bookedDateRanges || bookedDateRanges.length < 2) return null;
  const intervals = bookedDateRanges
    .map(parseHalfOpenDateRange)
    .filter((x): x is { start: string; end: string } => x !== null && x.start < x.end)
    .sort((a, b) => a.start.localeCompare(b.start));

  if (intervals.length < 2) return null;

  // Find latest block ending on or before checkIn, and earliest block starting on or after checkOut
  let prevEnd: string | null = null;
  let nextStart: string | null = null;

  for (const iv of intervals) {
    if (iv.end <= checkIn) {
      if (!prevEnd || iv.end > prevEnd) prevEnd = iv.end;
    } else if (iv.start >= checkOut) {
      if (!nextStart || iv.start < nextStart) nextStart = iv.start;
    }
  }

  if (!prevEnd || !nextStart || prevEnd >= nextStart) return null;
  const gapDays = Math.round(
    (Date.parse(`${nextStart}T00:00:00Z`) - Date.parse(`${prevEnd}T00:00:00Z`)) /
      (1000 * 60 * 60 * 24)
  );
  return Number.isFinite(gapDays) && gapDays >= 1 ? gapDays : null;
}

/**
 * Evaluates a stay against the property's active pricing strategy:
 * - Date-range seasonal/holiday overrides take top precedence per night
 * - Weekend nightly rates (or per-day-of-week % overrides under AI_DYNAMIC) apply on matching weekdays
 * - When AI_DYNAMIC + aiPricingProfile is active, applies lead-time curves (last-minute / far-out),
 *   orphan-gap auto-fill, occupancy pacing multiplier, price rounding, and hard floor/ceiling guardrails
 * - Weekly (7+ nights) and monthly (28+ nights) discounts reduce accommodation subtotal
 * - Enforces effective min/max night rules (including seasonal override minNights & orphan-gap relaxation)
 */
export function calculateStayPricingWithRules(
  checkIn: string,
  checkOut: string,
  rules: PropertyPricingRules
): StayPricingBreakdown {
  const startDate = new Date(`${checkIn}T00:00:00Z`);
  const endDate = new Date(`${checkOut}T00:00:00Z`);
  const nights = Math.round(
    (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (!Number.isFinite(nights) || nights < 1) {
    throw Object.assign(new Error("checkOut date must be after checkIn date"), {
      statusCode: 400,
    });
  }

  const effectiveBaseRateCents = resolveEffectiveBaseRateCents(rules);
  const aiProfile =
    rules.pricingStrategy === "AI_DYNAMIC" ? rules.aiPricingProfile ?? null : null;
  const adv = aiProfile?.advancedOverrides ?? null;

  const asOfIso =
    rules.asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(rules.asOfDate)
      ? rules.asOfDate
      : new Date().toISOString().slice(0, 10);
  const asOfMs = Date.parse(`${asOfIso}T00:00:00Z`);

  const lastMinCfg = aiProfile ? resolveEffectiveLastMinuteConfig(aiProfile) : null;
  const farOutCfg = aiProfile ? resolveEffectiveFarOutConfig(aiProfile) : null;
  const orphanCfg = aiProfile ? resolveEffectiveOrphanConfig(aiProfile) : null;

  const rawPacingMult =
    aiProfile &&
    adv?.autoCalibrationMode !== "PAUSED" &&
    typeof aiProfile.pacingMultiplier === "number" &&
    Number.isFinite(aiProfile.pacingMultiplier)
      ? Math.max(0.88, Math.min(1.12, aiProfile.pacingMultiplier))
      : 1.0;
  const tieredPacing =
    aiProfile && adv?.autoCalibrationMode !== "PAUSED"
      ? aiProfile.tieredPacingMultipliers ?? null
      : null;

  // Booking recency nudge (-5% to -15% on next 30d when 14+ days since last booking)
  let recencyDiscountPercent = 0;
  if (
    aiProfile &&
    adv?.autoCalibrationMode !== "PAUSED" &&
    adv?.bookingRecencyDiscountEnabled !== false
  ) {
    if (
      typeof aiProfile.bookingRecencyAdjustmentPercent === "number" &&
      Number.isFinite(aiProfile.bookingRecencyAdjustmentPercent)
    ) {
      recencyDiscountPercent = Math.max(-15, Math.min(0, Math.round(aiProfile.bookingRecencyAdjustmentPercent)));
    } else if (
      typeof rules.daysSinceLastBooking === "number" &&
      Number.isFinite(rules.daysSinceLastBooking)
    ) {
      if (rules.daysSinceLastBooking >= 30) recencyDiscountPercent = -15;
      else if (rules.daysSinceLastBooking >= 21) recencyDiscountPercent = -10;
      else if (rules.daysSinceLastBooking >= 14) recencyDiscountPercent = -5;
    }
  }

  // New-listing launch ramp discount (optional, applies while completedBookingsCount < 3)
  const launchDiscountPercent =
    aiProfile &&
    adv?.launchRampEnabled === true &&
    typeof rules.completedBookingsCount === "number" &&
    rules.completedBookingsCount >= 0 &&
    rules.completedBookingsCount < 3
      ? -Math.max(5, Math.min(25, Math.round(adv.launchRampDiscountPercent ?? 10)))
      : 0;

  const useWeekend =
    strategySupportsWeekendRates(rules.pricingStrategy) &&
    typeof rules.weekendNightlyRateCents === "number" &&
    rules.weekendNightlyRateCents > 0;
  const weekendSet = new Set(sanitizeWeekendDays(rules.weekendDays));
  const weekendRefBaseCents =
    rules.pricingStrategy === "AI_DYNAMIC" &&
    typeof rules.aiSuggestedNightlyRateCents === "number" &&
    rules.aiSuggestedNightlyRateCents >= 100
      ? rules.aiSuggestedNightlyRateCents
      : effectiveBaseRateCents;
  const aiWeekendPremiumPercent =
    useWeekend &&
    rules.weekendNightlyRateCents &&
    rules.weekendNightlyRateCents > weekendRefBaseCents
      ? Math.min(
          60,
          Math.round((rules.weekendNightlyRateCents / weekendRefBaseCents - 1) * 100)
        )
      : 0;

  const useOverrides = strategySupportsSeasonalOverrides(rules.pricingStrategy);
  const parsedOverrides = useOverrides
    ? (rules.rateOverrides ?? [])
        .map((o) => {
          const parsed = parseHalfOpenDateRange(o.dateRange);
          if (!parsed) return null;
          const spanDays = Math.max(
            1,
            Math.round(
              (Date.parse(`${parsed.end}T00:00:00Z`) -
                Date.parse(`${parsed.start}T00:00:00Z`)) /
                (1000 * 60 * 60 * 24)
            )
          );
          return {
            start: parsed.start,
            end: parsed.end,
            spanDays,
            nightlyRateCents: resolveEffectiveOverrideRateCents(o),
            minNights: o.minNights ?? null,
            isFixedManual: o.pricingMode !== "AI_ADJUSTED",
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        // Priority: explicit manual FIXED overrides first, then most specific (shortest) window first
        // so 3-7 night AI holiday/event spikes override overlapping broad seasonal blocks.
        .sort((a, b) => {
          if (a.isFixedManual !== b.isFixedManual) {
            return a.isFixedManual ? -1 : 1;
          }
          return a.spanDays - b.spanDays;
        })
    : [];

  // Pre-scan stay days for weekend presence + check-in lead time for dynamic min-stay cascade
  const checkInDaysOut = Math.round((startDate.getTime() - asOfMs) / (1000 * 60 * 60 * 24));
  let stayIncludesWeekend = false;
  for (let i = 0; i < nights; i++) {
    const d = new Date(startDate.getTime() + i * 24 * 60 * 60 * 1000);
    if (weekendSet.has(d.getUTCDay())) {
      stayIncludesWeekend = true;
      break;
    }
  }

  const baseMinNights = Math.max(1, rules.minNights ?? 1);
  let effectiveMinNights = aiProfile
    ? resolveDynamicMinStayNights({
        baseMinNights,
        checkInDaysOut,
        includesWeekend: stayIncludesWeekend,
        profile: aiProfile,
      })
    : baseMinNights;
  const effectiveMaxNights = Math.max(effectiveMinNights, rules.maxNights ?? 30);

  // Short AI holiday/event spike windows (<= 14 nights) eligible for 1-night shoulder smoothing
  const shortAiHolidaySpikes = aiProfile
    ? parsedOverrides.filter((o) => !o.isFixedManual && o.spanDays <= 14)
    : [];

  // Detect orphan gap (sandwiched between two existing bookings)
  const sandwichedGapNights =
    orphanCfg?.enabled
      ? detectSandwichedOrphanGapNights(checkIn, checkOut, rules.bookedDateRanges)
      : null;
  const isOrphanGapStay =
    sandwichedGapNights !== null &&
    orphanCfg !== null &&
    sandwichedGapNights <= orphanCfg.maxGapNights;

  let rawSubtotalCents = 0;
  const nightBreakdowns: NightPricingTrace[] = [];

  const cursor = new Date(startDate.getTime());
  while (cursor < endDate) {
    const iso = cursor.toISOString().slice(0, 10);
    const dayOfWeek = cursor.getUTCDay();

    const matchedOverride = parsedOverrides.find((o) => iso >= o.start && iso < o.end);
    const hasMonthlyCurve =
      Boolean(aiProfile?.aiMonthlySeasonalityCurve) &&
      aiProfile!.aiMonthlySeasonalityCurve!.length === 12;
    const isShortAiSpike =
      matchedOverride != null && !matchedOverride.isFixedManual && matchedOverride.spanDays <= 14;
    const useInterpolatedMonthlyCurve =
      hasMonthlyCurve &&
      (!matchedOverride || (!matchedOverride.isFixedManual && !isShortAiSpike));

    let anchorCents = effectiveBaseRateCents;
    let anchorKind: NightPricingTrace["anchorKind"] = "BASE";
    let dayOfWeekPercent = 0;
    let skipDynamicAdjustments = false;

    if (matchedOverride && !useInterpolatedMonthlyCurve) {
      anchorCents = matchedOverride.nightlyRateCents;
      anchorKind = matchedOverride.isFixedManual ? "SEASONAL_FIXED" : "SEASONAL_AI";
      skipDynamicAdjustments = matchedOverride.isFixedManual;
      if (!matchedOverride.isFixedManual && rules.pricingStrategy === "AI_DYNAMIC") {
        if (
          aiProfile &&
          adv?.dayOfWeekAdjustments &&
          typeof adv.dayOfWeekAdjustments[dayOfWeek] === "number"
        ) {
          dayOfWeekPercent = adv.dayOfWeekAdjustments[dayOfWeek]!;
          anchorCents = Math.max(
            100,
            Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
          );
        } else if (matchedOverride.spanDays >= 21) {
          const seasonalRatio = anchorCents / Math.max(100, effectiveBaseRateCents);
          const aiDowPct = resolveSeasonAwareDayOfWeekPercent({
            dayOfWeek,
            seasonalMultiplier: seasonalRatio,
            aiDayOfWeekCurve: aiProfile?.aiDayOfWeekCurve,
          });
          if (aiDowPct !== null) {
            dayOfWeekPercent = aiDowPct;
            anchorCents = Math.max(
              100,
              Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
            );
          } else if (weekendSet.has(dayOfWeek) && aiWeekendPremiumPercent > 0) {
            dayOfWeekPercent = aiWeekendPremiumPercent;
            anchorCents = Math.max(
              100,
              Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
            );
          }
        }
      }
      if (
        typeof matchedOverride.minNights === "number" &&
        matchedOverride.minNights > effectiveMinNights
      ) {
        effectiveMinNights = matchedOverride.minNights;
      }
    } else if (useInterpolatedMonthlyCurve && aiProfile) {
      const seasonalMult =
        interpolateMonthlySeasonalityMultiplier(
          iso,
          aiProfile.aiMonthlySeasonalityCurve,
          aiProfile
        ) ?? 1.0;
      anchorCents = Math.max(100, Math.round(effectiveBaseRateCents * seasonalMult));
      anchorKind = "SEASONAL_AI";

      if (
        adv?.dayOfWeekAdjustments &&
        typeof adv.dayOfWeekAdjustments[dayOfWeek] === "number"
      ) {
        dayOfWeekPercent = adv.dayOfWeekAdjustments[dayOfWeek]!;
        anchorCents = Math.max(
          100,
          Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
        );
      } else {
        const aiDowPct = resolveSeasonAwareDayOfWeekPercent({
          dayOfWeek,
          seasonalMultiplier: seasonalMult,
          aiDayOfWeekCurve: aiProfile.aiDayOfWeekCurve,
        });
        if (aiDowPct !== null) {
          dayOfWeekPercent = aiDowPct;
          anchorCents = Math.max(
            100,
            Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
          );
        } else if (weekendSet.has(dayOfWeek) && aiWeekendPremiumPercent > 0) {
          dayOfWeekPercent = aiWeekendPremiumPercent;
          anchorCents = Math.max(
            100,
            Math.round(anchorCents * (1 + dayOfWeekPercent / 100))
          );
        }
      }

      if (
        matchedOverride &&
        typeof matchedOverride.minNights === "number" &&
        matchedOverride.minNights > effectiveMinNights
      ) {
        effectiveMinNights = matchedOverride.minNights;
      }
    } else if (
      aiProfile &&
      adv?.dayOfWeekAdjustments &&
      typeof adv.dayOfWeekAdjustments[dayOfWeek] === "number"
    ) {
      dayOfWeekPercent = adv.dayOfWeekAdjustments[dayOfWeek]!;
      anchorCents = Math.max(100, Math.round(effectiveBaseRateCents * (1 + dayOfWeekPercent / 100)));
      anchorKind = weekendSet.has(dayOfWeek) ? "WEEKEND" : "BASE";
    } else if (
      aiProfile?.aiDayOfWeekCurve &&
      typeof aiProfile.aiDayOfWeekCurve[dayOfWeek] === "number"
    ) {
      dayOfWeekPercent = aiProfile.aiDayOfWeekCurve[dayOfWeek]!;
      anchorCents = Math.max(100, Math.round(effectiveBaseRateCents * (1 + dayOfWeekPercent / 100)));
      anchorKind = weekendSet.has(dayOfWeek) ? "WEEKEND" : "BASE";
    } else if (useWeekend && weekendSet.has(dayOfWeek) && rules.weekendNightlyRateCents) {
      anchorCents = rules.weekendNightlyRateCents;
      anchorKind = "WEEKEND";
    }

    let leadTimePercent = 0;
    let orphanDiscountPercent = 0;
    let nightPacingPercent = 0;
    let nightRecencyPercent = 0;
    let nightLaunchPercent = 0;
    let nightMarketCompressionPercent = 0;
    let shoulderSmoothingPercent = 0;
    let floorClamped = false;
    let ceilingClamped = false;

    // Holiday shoulder-night smoothing: gently taper 1 night before/after a higher-priced AI holiday spike
    // so multi-night stays avoid harsh price cliffs right on boundary nights.
    if (
      aiProfile &&
      !skipDynamicAdjustments &&
      (!matchedOverride || matchedOverride.spanDays > 14) &&
      shortAiHolidaySpikes.length > 0
    ) {
      const nextIso = new Date(cursor.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const prevIso = new Date(cursor.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      let adjacentSpikeRate = 0;
      for (const spike of shortAiHolidaySpikes) {
        const spikeLastNightIso = new Date(
          Date.parse(`${spike.end}T00:00:00Z`) - 24 * 60 * 60 * 1000
        )
          .toISOString()
          .slice(0, 10);
        if (nextIso === spike.start || prevIso === spikeLastNightIso) {
          if (spike.nightlyRateCents > adjacentSpikeRate) {
            adjacentSpikeRate = spike.nightlyRateCents;
          }
        }
      }
      if (adjacentSpikeRate >= anchorCents * 1.2) {
        const smoothed = Math.round(anchorCents + (adjacentSpikeRate - anchorCents) * 0.3);
        shoulderSmoothingPercent = Math.round(((smoothed - anchorCents) / anchorCents) * 100);
        anchorCents = smoothed;
      }
    }

    let finalCents = anchorCents;

    if (aiProfile && !skipDynamicAdjustments) {
      const daysOut = Math.round((cursor.getTime() - asOfMs) / (1000 * 60 * 60 * 24));
      if (
        lastMinCfg &&
        lastMinCfg.maxDiscountPercent > 0 &&
        daysOut >= 0 &&
        daysOut <= lastMinCfg.windowDays
      ) {
        leadTimePercent = -Math.round(
          lastMinCfg.maxDiscountPercent * (1 - daysOut / (lastMinCfg.windowDays + 1))
        );
      } else if (
        farOutCfg &&
        farOutCfg.premiumPercent > 0 &&
        daysOut >= farOutCfg.windowDays
      ) {
        // Avoid double-stacking far-out premiums on top of short peak holiday/event spikes
        // (<= 14 nights priced >= 1.35x base already reflect peak holiday demand).
        const isShortPeakHolidaySpike =
          matchedOverride != null &&
          !matchedOverride.isFixedManual &&
          matchedOverride.spanDays <= 14 &&
          matchedOverride.nightlyRateCents >= effectiveBaseRateCents * 1.35;
        if (!isShortPeakHolidaySpike) {
          const rampProgress = Math.min(
            1,
            Math.max(0, (daysOut - farOutCfg.windowDays) / FAR_OUT_RAMP_SPAN_DAYS)
          );
          leadTimePercent = Math.round(farOutCfg.premiumPercent * rampProgress);
        }
      }

      if (isOrphanGapStay && orphanCfg && orphanCfg.discountPercent > 0) {
        orphanDiscountPercent = -orphanCfg.discountPercent;
      }

      // Select tiered forward occupancy pacing multiplier (0-15d / 16-30d / 31-60d) or fallback to legacy pacing
      let nightPacingMult = rawPacingMult;
      if (tieredPacing && daysOut >= 0) {
        if (daysOut <= 15 && typeof tieredPacing.d0_15 === "number") {
          nightPacingMult = Math.max(0.85, Math.min(1.15, tieredPacing.d0_15));
        } else if (daysOut <= 30 && typeof tieredPacing.d16_30 === "number") {
          nightPacingMult = Math.max(0.85, Math.min(1.15, tieredPacing.d16_30));
        } else if (daysOut <= 60 && typeof tieredPacing.d31_60 === "number") {
          nightPacingMult = Math.max(0.85, Math.min(1.15, tieredPacing.d31_60));
        } else if (daysOut > 60) {
          nightPacingMult = 1.0;
        }
      }
      nightPacingPercent = Math.round((nightPacingMult - 1) * 100);

      if (recencyDiscountPercent < 0 && daysOut >= 0 && daysOut <= 30) {
        nightRecencyPercent = recencyDiscountPercent;
      }

      if (launchDiscountPercent < 0) {
        nightLaunchPercent = launchDiscountPercent;
      }

      // Live Coop Market Pulse / external neighborhood compression lift (+0..+50% when nearby listings approach sell-out)
      if (adv?.demandSensitivity !== "OFF" && rules.marketCompressionPercentByDate) {
        const rawComp = rules.marketCompressionPercentByDate[iso];
        if (typeof rawComp === "number" && Number.isFinite(rawComp) && rawComp > 0) {
          const isHighHolidaySpike =
            matchedOverride != null &&
            !matchedOverride.isFixedManual &&
            matchedOverride.spanDays <= 14 &&
            matchedOverride.nightlyRateCents >= effectiveBaseRateCents * 1.5;
          const boundedComp = Math.max(0, Math.min(50, Math.round(rawComp)));
          // On already-high holiday spikes (>=1.5x base), dampen extra compression to 50% to avoid excessive stacking
          nightMarketCompressionPercent = isHighHolidaySpike
            ? Math.round(boundedComp * 0.5)
            : boundedComp;
        }
      }

      // Combine pacing + recency with bounded guardrail [0.80..1.15] so discounts never snowball excessively
      const effectivePacingAndRecencyMult = Math.max(
        0.8,
        Math.min(1.15, nightPacingMult * (1 + nightRecencyPercent / 100))
      );

      const combinedMultiplier =
        (1 + leadTimePercent / 100) *
        (1 + orphanDiscountPercent / 100) *
        effectivePacingAndRecencyMult *
        (1 + nightLaunchPercent / 100) *
        (1 + nightMarketCompressionPercent / 100);
      const dynamicCents = Math.max(100, Math.round(anchorCents * combinedMultiplier));
      const roundedCents = adv?.priceRounding
        ? applyPriceRoundingCents(dynamicCents, adv.priceRounding)
        : dynamicCents;

      let clamped = roundedCents;
      const hostMinFloorCents = resolveEffectiveNightMinFloorCents({
        baseMinFloorCents: rules.aiMinNightlyRateCents,
        isWeekend: weekendSet.has(dayOfWeek),
        daysOut,
        profile: aiProfile,
      });
      // Hard engine safety floor: if a legacy listing has no explicit host floor, never drop below 50% of base.
      const effectiveMinFloorCents =
        hostMinFloorCents ?? Math.max(100, Math.round(effectiveBaseRateCents * 0.5));
      if (clamped < effectiveMinFloorCents) {
        clamped = effectiveMinFloorCents;
        floorClamped = true;
      }

      const explicitCeilingCents =
        typeof rules.aiMaxNightlyRateCents === "number" &&
        Number.isFinite(rules.aiMaxNightlyRateCents) &&
        rules.aiMaxNightlyRateCents >= 100
          ? Math.round(rules.aiMaxNightlyRateCents)
          : null;
      // Hard engine safety ceiling: if host hasn't set an explicit ceiling, cap automated spikes at 3.0x base.
      const effectiveMaxCeilingCents =
        explicitCeilingCents ?? Math.max(effectiveMinFloorCents, Math.round(effectiveBaseRateCents * 3.0));
      if (
        effectiveMaxCeilingCents >= effectiveMinFloorCents &&
        clamped > effectiveMaxCeilingCents
      ) {
        clamped = effectiveMaxCeilingCents;
        ceilingClamped = true;
      }
      finalCents = Math.max(100, clamped);
    }

    rawSubtotalCents += finalCents;
    nightBreakdowns.push({
      date: iso,
      anchorCents,
      anchorKind,
      dayOfWeekPercent,
      ...(shoulderSmoothingPercent ? { shoulderSmoothingPercent } : {}),
      leadTimePercent,
      orphanDiscountPercent,
      pacingPercent: nightPacingPercent,
      ...(nightRecencyPercent ? { recencyPercent: nightRecencyPercent } : {}),
      ...(nightLaunchPercent ? { launchDiscountPercent: nightLaunchPercent } : {}),
      ...(nightMarketCompressionPercent
        ? { marketCompressionPercent: nightMarketCompressionPercent }
        : {}),
      floorClamped,
      ceilingClamped,
      finalCents,
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  let orphanGapRelaxed = false;
  if (
    isOrphanGapStay &&
    sandwichedGapNights !== null &&
    sandwichedGapNights < effectiveMinNights &&
    nights === sandwichedGapNights
  ) {
    effectiveMinNights = sandwichedGapNights;
    orphanGapRelaxed = true;
  }

  const checkInAllowed =
    !adv?.allowedCheckInDays?.length ||
    adv.allowedCheckInDays.includes(startDate.getUTCDay());
  const checkOutAllowed =
    !adv?.allowedCheckOutDays?.length ||
    adv.allowedCheckOutDays.includes(endDate.getUTCDay());

  let lengthOfStayDiscountPercent = 0;
  if (strategySupportsLengthOfStayDiscounts(rules.pricingStrategy)) {
    const monthlyPct = Math.max(0, Math.min(80, Math.round(rules.monthlyDiscountPercent ?? 0)));
    const weeklyPct = Math.max(0, Math.min(75, Math.round(rules.weeklyDiscountPercent ?? 0)));
    if (nights >= 28 && monthlyPct > 0) {
      lengthOfStayDiscountPercent = monthlyPct;
    } else if (nights >= 7 && weeklyPct > 0) {
      lengthOfStayDiscountPercent = weeklyPct;
    }
  }

  const lengthOfStayDiscountCents =
    lengthOfStayDiscountPercent > 0
      ? Math.round((rawSubtotalCents * lengthOfStayDiscountPercent) / 100)
      : 0;
  const subtotalCents = Math.max(0, rawSubtotalCents - lengthOfStayDiscountCents);
  const serviceFeeCents = Math.round(
    (subtotalCents * rules.serviceFeeBasisPoints) / 10_000
  );
  const totalAmountCents = subtotalCents + rules.cleaningFeeCents + serviceFeeCents;

  return {
    nights,
    rawSubtotalCents,
    lengthOfStayDiscountPercent,
    lengthOfStayDiscountCents,
    subtotalCents,
    serviceFeeCents,
    totalAmountCents,
    effectiveMinNights,
    effectiveMaxNights,
    orphanGapRelaxed,
    checkInAllowed,
    checkOutAllowed,
    nightBreakdowns,
  };
}

export interface AiPricingRecommendation {
  recommendedStrategy: PricingStrategyType;
  rationale: string;
  weekendNightlyRateCents: number;
  weekendDays: number[];
  weeklyDiscountPercent: number;
  monthlyDiscountPercent: number;
  minNights: number;
  maxNights: number;
  seasonalTip: string;
  extractionMode: "AI" | "FALLBACK";
}

export async function suggestPricingStrategyWithAi(input: {
  title: string;
  propertyType: string;
  city: string;
  stateProvince: string;
  baseNightlyRateCents: number;
  maxGuests: number;
  amenities: string[];
}): Promise<AiPricingRecommendation> {
  const base = Math.max(5000, input.baseNightlyRateCents);
  const fallback: AiPricingRecommendation = {
    recommendedStrategy: "SMART_BALANCED",
    rationale: `For a ${input.propertyType.replace(/_/g, " ")} in ${input.city}, ${input.stateProvince}, combining a 20% weekend premium with seasonal holiday overrides and weekly/monthly discounts maximizes peak-demand earnings while keeping weekday occupancy healthy.`,
    weekendNightlyRateCents: Math.round((base * 1.2) / 100) * 100,
    weekendDays: [5, 6],
    weeklyDiscountPercent: 10,
    monthlyDiscountPercent: 20,
    minNights: 2,
    maxNights: 30,
    seasonalTip: `Consider adding 25–35% seasonal rate overrides for major holidays and peak local travel months in ${input.city}, ${input.stateProvince}.`,
    extractionMode: "FALLBACK",
  };

  const prompt = [
    "You are the Vacation Marketplace Host Plus AI Pricing Strategy Advisor.",
    `Property: "${input.title}" (${input.propertyType}) in ${input.city}, ${input.stateProvince}`,
    `Current base nightly rate: $${(base / 100).toFixed(2)}, max guests: ${input.maxGuests}`,
    input.amenities.length > 0 ? `Amenities: ${input.amenities.join(", ")}` : "",
    `Choose the single best strategy from: ${PRICING_STRATEGIES.join(", ")}.`,
    `Output ONLY valid JSON with shape:`,
    `{ "recommendedStrategy": string, "rationale": string, "weekendNightlyRateCents": number, "weekendDays": number[], "weeklyDiscountPercent": number, "monthlyDiscountPercent": number, "minNights": number, "maxNights": number, "seasonalTip": string }`,
    "Keep weekendDays as UTC weekday indices (e.g. [5,6] for Fri & Sat), weeklyDiscountPercent 0-30, monthlyDiscountPercent 0-45, minNights 1-7, maxNights 14-90.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    const raw = (response.text ?? "").trim();
    if (!raw) return fallback;
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as Partial<AiPricingRecommendation>;
    const strategy = PRICING_STRATEGIES.includes(
      parsed.recommendedStrategy as PricingStrategyType
    )
      ? (parsed.recommendedStrategy as PricingStrategyType)
      : fallback.recommendedStrategy;

    return {
      recommendedStrategy: strategy,
      rationale:
        typeof parsed.rationale === "string" && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 400)
          : fallback.rationale,
      weekendNightlyRateCents:
        typeof parsed.weekendNightlyRateCents === "number" &&
        Number.isFinite(parsed.weekendNightlyRateCents) &&
        parsed.weekendNightlyRateCents >= 1000
          ? Math.round(parsed.weekendNightlyRateCents)
          : fallback.weekendNightlyRateCents,
      weekendDays: sanitizeWeekendDays(parsed.weekendDays),
      weeklyDiscountPercent:
        typeof parsed.weeklyDiscountPercent === "number" &&
        Number.isFinite(parsed.weeklyDiscountPercent)
          ? Math.max(0, Math.min(75, Math.round(parsed.weeklyDiscountPercent)))
          : fallback.weeklyDiscountPercent,
      monthlyDiscountPercent:
        typeof parsed.monthlyDiscountPercent === "number" &&
        Number.isFinite(parsed.monthlyDiscountPercent)
          ? Math.max(0, Math.min(80, Math.round(parsed.monthlyDiscountPercent)))
          : fallback.monthlyDiscountPercent,
      minNights:
        typeof parsed.minNights === "number" && Number.isFinite(parsed.minNights)
          ? Math.max(1, Math.min(30, Math.round(parsed.minNights)))
          : fallback.minNights,
      maxNights:
        typeof parsed.maxNights === "number" && Number.isFinite(parsed.maxNights)
          ? Math.max(7, Math.min(365, Math.round(parsed.maxNights)))
          : fallback.maxNights,
      seasonalTip:
        typeof parsed.seasonalTip === "string" && parsed.seasonalTip.trim()
          ? parsed.seasonalTip.trim().slice(0, 300)
          : fallback.seasonalTip,
      extractionMode: "AI",
    };
  } catch {
    return fallback;
  }
}
