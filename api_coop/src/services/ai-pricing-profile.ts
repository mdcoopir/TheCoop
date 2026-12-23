import { z } from "zod";

export const PROPERTY_TIERS = ["BUDGET", "MIDSCALE", "UPSCALE", "LUXURY"] as const;
export type PropertyTier = (typeof PROPERTY_TIERS)[number];

export const PRICING_GOALS = ["MAX_OCCUPANCY", "BALANCED_REVPAR", "PROTECT_RATE"] as const;
export type PricingGoal = (typeof PRICING_GOALS)[number];

export const LAST_MINUTE_MODES = ["OFF", "GENTLE", "MARKET_DRIVEN", "AGGRESSIVE"] as const;
export type LastMinuteMode = (typeof LAST_MINUTE_MODES)[number];

export const ORPHAN_GAP_MODES = ["AUTO_FILL", "STRICT"] as const;
export type OrphanGapMode = (typeof ORPHAN_GAP_MODES)[number];

export const FAR_OUT_MODES = ["PREMIUM", "STANDARD"] as const;
export type FarOutMode = (typeof FAR_OUT_MODES)[number];

export const STAY_MIX_OPTIONS = ["SHORT_TERM", "FLEXIBLE", "MID_TERM"] as const;
export type StayMixPreference = (typeof STAY_MIX_OPTIONS)[number];

export const VALUE_BOOSTERS = [
  "private_pool",
  "private_hot_tub",
  "waterfront",
  "panoramic_view",
  "ski_in_ski_out",
  "newly_remodeled",
  "game_room",
  "walkable_downtown",
] as const;
export type ValueBooster = (typeof VALUE_BOOSTERS)[number];

export const SEASONALITY_SENSITIVITIES = [
  "CONSERVATIVE",
  "RECOMMENDED",
  "AGGRESSIVE",
  "FLAT",
] as const;
export type SeasonalitySensitivity = (typeof SEASONALITY_SENSITIVITIES)[number];

export const DEMAND_SENSITIVITIES = ["LOW", "RECOMMENDED", "HIGH", "OFF"] as const;
export type DemandSensitivity = (typeof DEMAND_SENSITIVITIES)[number];

export const PRICE_ROUNDING_MODES = ["NEAREST_1", "NEAREST_5", "PSYCHOLOGICAL_99"] as const;
export type PriceRoundingMode = (typeof PRICE_ROUNDING_MODES)[number];

export const AUTO_CALIBRATION_MODES = ["AUTO", "SUGGEST_ONLY", "PAUSED"] as const;
export type AutoCalibrationMode = (typeof AUTO_CALIBRATION_MODES)[number];

export const DYNAMIC_MIN_STAY_MODES = ["OFF", "BALANCED", "STRICT_FAR_OUT"] as const;
export type DynamicMinStayMode = (typeof DYNAMIC_MIN_STAY_MODES)[number];

export interface TieredPacingMultipliers {
  d0_15?: number | null | undefined;
  d16_30?: number | null | undefined;
  d31_60?: number | null | undefined;
}

export interface AiPricingAdvancedOverrides {
  autoCalibrationMode?: AutoCalibrationMode | undefined;
  customLastMinuteMaxDiscountPercent?: number | null | undefined; // 0-50
  customLastMinuteWindowDays?: number | null | undefined; // 1-30
  customFarOutPremiumPercent?: number | null | undefined; // 0-40
  customFarOutWindowDays?: number | null | undefined; // 30-365
  customOrphanDiscountPercent?: number | null | undefined; // 0-40
  customOrphanMaxGapNights?: number | null | undefined; // 1-4
  minWeekendRateCents?: number | null | undefined; // optional minimum floor for weekend nights
  minFarOutWindowDays?: number | null | undefined; // days ahead when far-out floor activates (default 30)
  minFarOutWeekdayRateCents?: number | null | undefined; // optional minimum floor for weekday nights beyond window
  minFarOutWeekendRateCents?: number | null | undefined; // optional minimum floor for weekend nights beyond window
  dynamicMinStayMode?: DynamicMinStayMode | null | undefined; // OFF | BALANCED | STRICT_FAR_OUT
  minStayWeekday?: number | null | undefined; // 1-14
  minStayWeekend?: number | null | undefined; // 1-14
  minStayLastMinuteDays?: number | null | undefined; // 1-14 (default 6)
  minStayLastMinuteNights?: number | null | undefined; // 1-7 (default 1)
  minStayFarOutDays?: number | null | undefined; // 30-365 (default 90)
  minStayFarOutNights?: number | null | undefined; // 1-14
  bookingRecencyDiscountEnabled?: boolean | null | undefined; // default true when autoCalibration != PAUSED
  launchRampEnabled?: boolean | null | undefined; // optional new-listing boost for first 3 bookings
  launchRampDiscountPercent?: number | null | undefined; // 5-25% (default 10%)
  seasonalitySensitivity?: SeasonalitySensitivity | null | undefined;
  demandSensitivity?: DemandSensitivity | null | undefined;
  priceRounding?: PriceRoundingMode | null | undefined;
  dayOfWeekAdjustments?: Partial<Record<number, number>> | null | undefined; // 0..6 -> -40..+60%
  allowedCheckInDays?: number[] | null | undefined; // 0..6
  allowedCheckOutDays?: number[] | null | undefined; // 0..6
  localContextNote?: string | null | undefined; // max 240 chars
}

export interface AiPricingProfile {
  profileVersion: 1;
  completedAt?: string | null | undefined;

  // Q1: Property positioning tier
  propertyTier: PropertyTier;
  // Q2: Optimization goal
  pricingGoal: PricingGoal;
  // Q4: Time & gap rules
  lastMinuteMode: LastMinuteMode;
  orphanGapMode: OrphanGapMode;
  farOutMode: FarOutMode;
  // Q5: Stay mix & standout value boosters
  stayMix: StayMixPreference;
  valueBoosters: ValueBooster[];

  // Cached AI-computed curves & auto-calibration telemetry
  aiLastMinuteMaxDiscountPercent?: number | null | undefined;
  aiFarOutPremiumPercent?: number | null | undefined;
  aiTargetOccupancyPercent?: number | null | undefined;
  /** Cached 12-month metro demand multipliers [Jan..Dec] (e.g. [0.78, 0.85, ..., 1.15]) for smooth day-by-day interpolation. */
  aiMonthlySeasonalityCurve?: number[] | null | undefined;
  /** Cached AI 7-day demand % curve (0=Sun..6=Sat, e.g. { 0: 3, 1: -2, ..., 5: 18, 6: 20 }) relative to midweek. */
  aiDayOfWeekCurve?: Partial<Record<number, number>> | null | undefined;
  pacingMultiplier?: number | null | undefined; // bounded 0.88..1.12
  tieredPacingMultipliers?: TieredPacingMultipliers | null | undefined; // 0-15d, 16-30d, 31-60d (0.85..1.15)
  bookingRecencyAdjustmentPercent?: number | null | undefined; // bounded -15..0
  pacingLastCalculatedAt?: string | null | undefined;

  // Part 3: Power-user overrides (all optional; undefined = inherit from Q1-Q5)
  advancedOverrides?: AiPricingAdvancedOverrides | null | undefined;
}

export interface HostDefaultAiPricingProfile {
  pricingGoal?: PricingGoal | undefined;
  lastMinuteMode?: LastMinuteMode | undefined;
  orphanGapMode?: OrphanGapMode | undefined;
  farOutMode?: FarOutMode | undefined;
  stayMix?: StayMixPreference | undefined;
}

export const DEFAULT_AI_PRICING_PROFILE: AiPricingProfile = {
  profileVersion: 1,
  propertyTier: "MIDSCALE",
  pricingGoal: "BALANCED_REVPAR",
  lastMinuteMode: "MARKET_DRIVEN",
  orphanGapMode: "AUTO_FILL",
  farOutMode: "PREMIUM",
  stayMix: "SHORT_TERM",
  valueBoosters: [],
};

const dayOfWeekAdjustmentsSchema = z
  .record(z.string(), z.number().int().min(-40).max(60))
  .transform((record) => {
    const out: Partial<Record<number, number>> = {};
    for (const [k, v] of Object.entries(record)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && idx <= 6 && Number.isFinite(v)) {
        out[idx] = Math.max(-40, Math.min(60, Math.round(v)));
      }
    }
    return out;
  });

export const aiPricingAdvancedOverridesSchema = z
  .object({
    autoCalibrationMode: z.enum(AUTO_CALIBRATION_MODES).optional(),
    customLastMinuteMaxDiscountPercent: z.number().int().min(0).max(50).nullable().optional(),
    customLastMinuteWindowDays: z.number().int().min(1).max(30).nullable().optional(),
    customFarOutPremiumPercent: z.number().int().min(0).max(40).nullable().optional(),
    customFarOutWindowDays: z.number().int().min(30).max(365).nullable().optional(),
    customOrphanDiscountPercent: z.number().int().min(0).max(40).nullable().optional(),
    customOrphanMaxGapNights: z.number().int().min(1).max(4).nullable().optional(),
    minWeekendRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    minFarOutWindowDays: z.number().int().min(7).max(365).nullable().optional(),
    minFarOutWeekdayRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    minFarOutWeekendRateCents: z.number().int().min(100).max(5_000_000).nullable().optional(),
    dynamicMinStayMode: z.enum(DYNAMIC_MIN_STAY_MODES).nullable().optional(),
    minStayWeekday: z.number().int().min(1).max(14).nullable().optional(),
    minStayWeekend: z.number().int().min(1).max(14).nullable().optional(),
    minStayLastMinuteDays: z.number().int().min(1).max(14).nullable().optional(),
    minStayLastMinuteNights: z.number().int().min(1).max(7).nullable().optional(),
    minStayFarOutDays: z.number().int().min(30).max(365).nullable().optional(),
    minStayFarOutNights: z.number().int().min(1).max(14).nullable().optional(),
    bookingRecencyDiscountEnabled: z.boolean().nullable().optional(),
    launchRampEnabled: z.boolean().nullable().optional(),
    launchRampDiscountPercent: z.number().int().min(5).max(25).nullable().optional(),
    seasonalitySensitivity: z.enum(SEASONALITY_SENSITIVITIES).nullable().optional(),
    demandSensitivity: z.enum(DEMAND_SENSITIVITIES).nullable().optional(),
    priceRounding: z.enum(PRICE_ROUNDING_MODES).nullable().optional(),
    dayOfWeekAdjustments: dayOfWeekAdjustmentsSchema.nullable().optional(),
    allowedCheckInDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).nullable().optional(),
    allowedCheckOutDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).nullable().optional(),
    localContextNote: z.string().trim().max(240).nullable().optional(),
  })
  .strict();

export const aiPricingProfileSchema = z
  .object({
    profileVersion: z.literal(1).default(1),
    completedAt: z.string().max(40).nullable().optional(),
    propertyTier: z.enum(PROPERTY_TIERS).default("MIDSCALE"),
    pricingGoal: z.enum(PRICING_GOALS).default("BALANCED_REVPAR"),
    lastMinuteMode: z.enum(LAST_MINUTE_MODES).default("MARKET_DRIVEN"),
    orphanGapMode: z.enum(ORPHAN_GAP_MODES).default("AUTO_FILL"),
    farOutMode: z.enum(FAR_OUT_MODES).default("PREMIUM"),
    stayMix: z.enum(STAY_MIX_OPTIONS).default("SHORT_TERM"),
    valueBoosters: z.array(z.enum(VALUE_BOOSTERS)).max(8).default([]),
    aiLastMinuteMaxDiscountPercent: z.number().int().min(0).max(45).nullable().optional(),
    aiFarOutPremiumPercent: z.number().int().min(0).max(35).nullable().optional(),
    aiTargetOccupancyPercent: z.number().int().min(10).max(98).nullable().optional(),
    aiMonthlySeasonalityCurve: z
      .array(z.number().min(0.45).max(2.3))
      .length(12)
      .nullable()
      .optional(),
    aiDayOfWeekCurve: dayOfWeekAdjustmentsSchema.nullable().optional(),
    pacingMultiplier: z.number().min(0.85).max(1.15).nullable().optional(),
    tieredPacingMultipliers: z
      .object({
        d0_15: z.number().min(0.85).max(1.15).nullable().optional(),
        d16_30: z.number().min(0.85).max(1.15).nullable().optional(),
        d31_60: z.number().min(0.85).max(1.15).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    bookingRecencyAdjustmentPercent: z.number().int().min(-15).max(0).nullable().optional(),
    pacingLastCalculatedAt: z.string().max(40).nullable().optional(),
    advancedOverrides: aiPricingAdvancedOverridesSchema.nullable().optional(),
  })
  .strict();

export const hostDefaultAiPricingProfileSchema = z
  .object({
    pricingGoal: z.enum(PRICING_GOALS).optional(),
    lastMinuteMode: z.enum(LAST_MINUTE_MODES).optional(),
    orphanGapMode: z.enum(ORPHAN_GAP_MODES).optional(),
    farOutMode: z.enum(FAR_OUT_MODES).optional(),
    stayMix: z.enum(STAY_MIX_OPTIONS).optional(),
  })
  .strict();

export function sanitizeAiPricingProfile(
  raw: Partial<AiPricingProfile> | null | undefined
): AiPricingProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = aiPricingProfileSchema.safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  const uniqueBoosters = Array.from(new Set(data.valueBoosters));
  return {
    ...data,
    valueBoosters: uniqueBoosters,
  };
}

export function getTierBaselineMultiplier(tier: PropertyTier): number {
  switch (tier) {
    case "BUDGET":
      return 0.85;
    case "UPSCALE":
      return 1.16;
    case "LUXURY":
      return 1.32;
    case "MIDSCALE":
    default:
      return 1.0;
  }
}

export function getTierPercentileGuidance(tier: PropertyTier): string {
  switch (tier) {
    case "BUDGET":
      return "Budget / Value tier (target 25th–35th percentile of booked local comps)";
    case "UPSCALE":
      return "Upscale / Renovated tier (target 70th–80th percentile of booked local comps)";
    case "LUXURY":
      return "Luxury / One-of-a-Kind tier (target 85th–95th percentile of booked local comps)";
    case "MIDSCALE":
    default:
      return "Midscale / Standard tier (target 45th–55th percentile / median of booked local comps)";
  }
}

export function getGoalBaselineMultiplier(goal: PricingGoal): number {
  switch (goal) {
    case "MAX_OCCUPANCY":
      return 0.94;
    case "PROTECT_RATE":
      return 1.06;
    case "BALANCED_REVPAR":
    default:
      return 1.0;
  }
}

export function getGoalOccupancyBias(goal: PricingGoal): number {
  switch (goal) {
    case "MAX_OCCUPANCY":
      return 8;
    case "PROTECT_RATE":
      return -8;
    case "BALANCED_REVPAR":
    default:
      return 0;
  }
}

export function scaleSeasonalMultiplierForProfile(
  baseMultiplier: number,
  profile: AiPricingProfile | null | undefined
): number {
  if (!profile) return baseMultiplier;
  const sensitivity = profile.advancedOverrides?.seasonalitySensitivity ?? null;
  if (sensitivity === "FLAT") return 1.0;

  let amplitudeScale = 1.0;
  if (sensitivity === "CONSERVATIVE") {
    amplitudeScale = 0.65;
  } else if (sensitivity === "AGGRESSIVE") {
    amplitudeScale = 1.3;
  } else if (profile.pricingGoal === "MAX_OCCUPANCY") {
    // Deeper slow-season discounts, milder peak premiums
    amplitudeScale = baseMultiplier < 1 ? 1.2 : 0.85;
  } else if (profile.pricingGoal === "PROTECT_RATE") {
    // Shallower slow-season dips, stronger peak markups
    amplitudeScale = baseMultiplier < 1 ? 0.6 : 1.2;
  }

  const scaled = 1 + (baseMultiplier - 1) * amplitudeScale;
  return Number(Math.max(0.55, Math.min(2.1, scaled)).toFixed(2));
}

export function applyPriceRoundingCents(
  cents: number,
  mode: PriceRoundingMode | null | undefined
): number {
  const safe = Math.max(100, Math.round(cents));
  if (!mode || mode === "NEAREST_1") {
    return Math.max(100, Math.round(safe / 100) * 100);
  }
  if (mode === "NEAREST_5") {
    return Math.max(500, Math.round(safe / 500) * 500);
  }
  // PSYCHOLOGICAL_99: round to nearest $10 then subtract $1 (e.g. $148 -> $149, $194 -> $189, min $19)
  const dollars = Math.round(safe / 100);
  const nearestTen = Math.max(20, Math.round(dollars / 10) * 10);
  return Math.max(1_900, (nearestTen - 1) * 100);
}

export function resolveEffectiveLastMinuteConfig(profile: AiPricingProfile): {
  maxDiscountPercent: number;
  windowDays: number;
} {
  const adv = profile.advancedOverrides;
  if (
    typeof adv?.customLastMinuteMaxDiscountPercent === "number" &&
    Number.isFinite(adv.customLastMinuteMaxDiscountPercent)
  ) {
    return {
      maxDiscountPercent: Math.max(0, Math.min(50, Math.round(adv.customLastMinuteMaxDiscountPercent))),
      windowDays: Math.max(1, Math.min(30, Math.round(adv.customLastMinuteWindowDays ?? 14))),
    };
  }

  const windowDays = Math.max(1, Math.min(30, Math.round(adv?.customLastMinuteWindowDays ?? 14)));
  switch (profile.lastMinuteMode) {
    case "OFF":
      return { maxDiscountPercent: 0, windowDays };
    case "GENTLE":
      return { maxDiscountPercent: 10, windowDays };
    case "AGGRESSIVE":
      return { maxDiscountPercent: 28, windowDays };
    case "MARKET_DRIVEN":
    default:
      return {
        maxDiscountPercent: Math.max(
          0,
          Math.min(35, Math.round(profile.aiLastMinuteMaxDiscountPercent ?? 15))
        ),
        windowDays,
      };
  }
}

export function resolveEffectiveFarOutConfig(profile: AiPricingProfile): {
  premiumPercent: number;
  windowDays: number;
} {
  const adv = profile.advancedOverrides;
  const windowDays = Math.max(30, Math.min(365, Math.round(adv?.customFarOutWindowDays ?? 90)));
  if (
    typeof adv?.customFarOutPremiumPercent === "number" &&
    Number.isFinite(adv.customFarOutPremiumPercent)
  ) {
    return {
      premiumPercent: Math.max(0, Math.min(40, Math.round(adv.customFarOutPremiumPercent))),
      windowDays,
    };
  }
  if (profile.farOutMode === "STANDARD") {
    return { premiumPercent: 0, windowDays };
  }
  return {
    premiumPercent: Math.max(0, Math.min(35, Math.round(profile.aiFarOutPremiumPercent ?? 10))),
    windowDays,
  };
}

export function resolveEffectiveOrphanConfig(profile: AiPricingProfile): {
  enabled: boolean;
  discountPercent: number;
  maxGapNights: number;
} {
  if (profile.orphanGapMode === "STRICT") {
    return { enabled: false, discountPercent: 0, maxGapNights: 0 };
  }
  const adv = profile.advancedOverrides;
  return {
    enabled: true,
    discountPercent: Math.max(
      0,
      Math.min(40, Math.round(adv?.customOrphanDiscountPercent ?? 12))
    ),
    maxGapNights: Math.max(1, Math.min(4, Math.round(adv?.customOrphanMaxGapNights ?? 2))),
  };
}

/**
 * Resolves the effective minimum floor (in cents) for a specific night, combining the global
 * AI minimum floor with optional PriceLabs-style Minimum Weekend and Minimum Far-Out floors.
 */
export function resolveEffectiveNightMinFloorCents(input: {
  baseMinFloorCents?: number | null | undefined;
  isWeekend: boolean;
  daysOut: number;
  profile: AiPricingProfile | null | undefined;
}): number | null {
  let effectiveFloor: number | null =
    typeof input.baseMinFloorCents === "number" &&
    Number.isFinite(input.baseMinFloorCents) &&
    input.baseMinFloorCents >= 100
      ? Math.round(input.baseMinFloorCents)
      : null;

  const adv = input.profile?.advancedOverrides;
  if (!adv) return effectiveFloor;

  if (
    input.isWeekend &&
    typeof adv.minWeekendRateCents === "number" &&
    Number.isFinite(adv.minWeekendRateCents) &&
    adv.minWeekendRateCents >= 100
  ) {
    const wkndFloor = Math.round(adv.minWeekendRateCents);
    effectiveFloor = effectiveFloor !== null ? Math.max(effectiveFloor, wkndFloor) : wkndFloor;
  }

  const farOutFloorWindow = Math.max(7, Math.min(365, Math.round(adv.minFarOutWindowDays ?? 30)));
  if (input.daysOut >= farOutFloorWindow) {
    const farOutFloor = input.isWeekend
      ? adv.minFarOutWeekendRateCents ?? adv.minFarOutWeekdayRateCents
      : adv.minFarOutWeekdayRateCents;
    if (typeof farOutFloor === "number" && Number.isFinite(farOutFloor) && farOutFloor >= 100) {
      const roundedFarOut = Math.round(farOutFloor);
      effectiveFloor =
        effectiveFloor !== null ? Math.max(effectiveFloor, roundedFarOut) : roundedFarOut;
    }
  }

  return effectiveFloor;
}

/**
 * Resolves dynamic minimum-stay requirements by lead time and day of week
 * (last-minute relaxation, weekend protection, far-out protection).
 */
export function resolveDynamicMinStayNights(input: {
  baseMinNights: number;
  checkInDaysOut: number;
  includesWeekend: boolean;
  profile: AiPricingProfile | null | undefined;
}): number {
  const base = Math.max(1, Math.min(365, Math.round(input.baseMinNights)));
  const adv = input.profile?.advancedOverrides;
  if (!adv) return base;

  const hasCustomMinStay =
    adv.minStayWeekday != null ||
    adv.minStayWeekend != null ||
    adv.minStayLastMinuteNights != null ||
    adv.minStayFarOutNights != null;

  const mode = adv.dynamicMinStayMode ?? (hasCustomMinStay ? "BALANCED" : "OFF");
  if (mode === "OFF") return base;

  const lmDays = Math.max(1, Math.min(14, Math.round(adv.minStayLastMinuteDays ?? 6)));
  const lmNights = Math.max(1, Math.min(7, Math.round(adv.minStayLastMinuteNights ?? 1)));
  const foDays = Math.max(30, Math.min(365, Math.round(adv.minStayFarOutDays ?? 90)));
  const foNights = Math.max(
    1,
    Math.min(14, Math.round(adv.minStayFarOutNights ?? (mode === "STRICT_FAR_OUT" ? 3 : 2)))
  );
  const wkndNights = Math.max(
    1,
    Math.min(14, Math.round(adv.minStayWeekend ?? Math.max(base, 2)))
  );
  const wkdyNights = Math.max(1, Math.min(14, Math.round(adv.minStayWeekday ?? base)));

  // 1. Last-minute relaxation takes precedence to fill imminent unsold nights
  if (input.checkInDaysOut >= 0 && input.checkInDaysOut <= lmDays) {
    return Math.min(base, lmNights);
  }
  // 2. Far-out protection prevents short stays from chopping up future peak calendars
  if (input.checkInDaysOut >= foDays) {
    return Math.max(base, foNights, input.includesWeekend ? wkndNights : 1);
  }
  // 3. Weekend vs weekday standard rule
  return input.includesWeekend ? Math.max(base, wkndNights) : wkdyNights;
}

/**
 * Smoothly interpolates a 12-month metro seasonality curve [Jan..Dec] day-by-day
 * using mid-month anchor points (15th of each month) with seamless Dec <-> Jan wrap-around.
 */
export function interpolateMonthlySeasonalityMultiplier(
  isoDate: string,
  monthlyCurve: number[] | null | undefined,
  profile?: AiPricingProfile | null | undefined
): number | null {
  if (!Array.isArray(monthlyCurve) || monthlyCurve.length !== 12) return null;
  const year = Number(isoDate.slice(0, 4));
  const monthIdx = Number(isoDate.slice(5, 7)) - 1; // 0..11
  const day = Number(isoDate.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11 || !Number.isInteger(day)) {
    return null;
  }

  let rawMult: number;
  if (day === 15) {
    rawMult = monthlyCurve[monthIdx]!;
  } else if (day > 15) {
    const nextIdx = (monthIdx + 1) % 12;
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    // Distance from 15th of this month to 15th of next month
    const span = daysInMonth - 15 + 15;
    const t = Math.max(0, Math.min(1, (day - 15) / span));
    rawMult = monthlyCurve[monthIdx]! * (1 - t) + monthlyCurve[nextIdx]! * t;
  } else {
    const prevIdx = (monthIdx + 11) % 12;
    const prevYear = monthIdx === 0 ? year - 1 : year;
    const daysInPrevMonth = new Date(Date.UTC(prevYear, prevIdx + 1, 0)).getUTCDate();
    const span = daysInPrevMonth - 15 + 15;
    const daysSincePrevMid = daysInPrevMonth - 15 + day;
    const t = Math.max(0, Math.min(1, daysSincePrevMid / span));
    rawMult = monthlyCurve[prevIdx]! * (1 - t) + monthlyCurve[monthIdx]! * t;
  }

  const clamped = Math.max(0.5, Math.min(2.2, rawMult));
  return profile ? scaleSeasonalMultiplierForProfile(clamped, profile) : Number(clamped.toFixed(3));
}

/**
 * Resolves a season-aware Day-of-Week % adjustment from the AI 7-day curve:
 * - Dampens positive weekend spread slightly during peak 7-day seasons (>= 1.15x)
 * - Gently boosts positive weekend spread during slow off-season troughs (<= 0.85x)
 */
export function resolveSeasonAwareDayOfWeekPercent(input: {
  dayOfWeek: number;
  seasonalMultiplier: number;
  aiDayOfWeekCurve: Partial<Record<number, number>> | null | undefined;
}): number | null {
  const raw = input.aiDayOfWeekCurve?.[input.dayOfWeek];
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  if (raw <= 0) return Math.max(-30, Math.min(0, Math.round(raw)));

  let scale = 1.0;
  if (input.seasonalMultiplier >= 1.15) {
    scale = 0.78;
  } else if (input.seasonalMultiplier <= 0.85) {
    scale = 1.25;
  }
  return Math.max(0, Math.min(40, Math.round(raw * scale)));
}
