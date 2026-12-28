export type PricingStrategyType =
  | "FIXED_BASE"
  | "WEEKEND_PREMIUM"
  | "SEASONAL_AND_HOLIDAY"
  | "LENGTH_OF_STAY"
  | "SMART_BALANCED"
  | "AI_DYNAMIC";

export type PriceAdjustmentType = "DOLLARS" | "PERCENT";
export type SeasonalPricingMode = "FIXED" | "AI_ADJUSTED";

export type PropertyTier = "BUDGET" | "MIDSCALE" | "UPSCALE" | "LUXURY";
export type PricingGoal = "MAX_OCCUPANCY" | "BALANCED_REVPAR" | "PROTECT_RATE";
export type LastMinuteMode = "OFF" | "GENTLE" | "MARKET_DRIVEN" | "AGGRESSIVE";
export type OrphanGapMode = "AUTO_FILL" | "STRICT";
export type FarOutMode = "PREMIUM" | "STANDARD";
export type StayMixPreference = "SHORT_TERM" | "FLEXIBLE" | "MID_TERM";
export type ValueBooster =
  | "private_pool"
  | "private_hot_tub"
  | "waterfront"
  | "panoramic_view"
  | "ski_in_ski_out"
  | "newly_remodeled"
  | "game_room"
  | "walkable_downtown";
export type SeasonalitySensitivity = "CONSERVATIVE" | "RECOMMENDED" | "AGGRESSIVE" | "FLAT";
export type DemandSensitivity = "LOW" | "RECOMMENDED" | "HIGH" | "OFF";
export type PriceRoundingMode = "NEAREST_1" | "NEAREST_5" | "PSYCHOLOGICAL_99";
export type AutoCalibrationMode = "AUTO" | "SUGGEST_ONLY" | "PAUSED";
export type DynamicMinStayMode = "OFF" | "BALANCED" | "STRICT_FAR_OUT";

export interface TieredPacingMultipliers {
  d0_15?: number | null;
  d16_30?: number | null;
  d31_60?: number | null;
}

export interface AiPricingAdvancedOverrides {
  autoCalibrationMode?: AutoCalibrationMode;
  customLastMinuteMaxDiscountPercent?: number | null;
  customLastMinuteWindowDays?: number | null;
  customFarOutPremiumPercent?: number | null;
  customFarOutWindowDays?: number | null;
  customOrphanDiscountPercent?: number | null;
  customOrphanMaxGapNights?: number | null;
  minWeekendRateCents?: number | null;
  minFarOutWindowDays?: number | null;
  minFarOutWeekdayRateCents?: number | null;
  minFarOutWeekendRateCents?: number | null;
  dynamicMinStayMode?: DynamicMinStayMode | null;
  minStayWeekday?: number | null;
  minStayWeekend?: number | null;
  minStayLastMinuteDays?: number | null;
  minStayLastMinuteNights?: number | null;
  minStayFarOutDays?: number | null;
  minStayFarOutNights?: number | null;
  bookingRecencyDiscountEnabled?: boolean | null;
  launchRampEnabled?: boolean | null;
  launchRampDiscountPercent?: number | null;
  seasonalitySensitivity?: SeasonalitySensitivity | null;
  demandSensitivity?: DemandSensitivity | null;
  priceRounding?: PriceRoundingMode | null;
  dayOfWeekAdjustments?: Partial<Record<number, number>> | null;
  allowedCheckInDays?: number[] | null;
  allowedCheckOutDays?: number[] | null;
  localContextNote?: string | null;
}

export interface AiPricingProfile {
  profileVersion: 1;
  completedAt?: string | null;
  propertyTier: PropertyTier;
  pricingGoal: PricingGoal;
  lastMinuteMode: LastMinuteMode;
  orphanGapMode: OrphanGapMode;
  farOutMode: FarOutMode;
  stayMix: StayMixPreference;
  valueBoosters: ValueBooster[];
  aiLastMinuteMaxDiscountPercent?: number | null;
  aiFarOutPremiumPercent?: number | null;
  aiTargetOccupancyPercent?: number | null;
  aiMonthlySeasonalityCurve?: number[] | null;
  aiDayOfWeekCurve?: Partial<Record<number, number>> | null;
  pacingMultiplier?: number | null;
  tieredPacingMultipliers?: TieredPacingMultipliers | null;
  bookingRecencyAdjustmentPercent?: number | null;
  pacingLastCalculatedAt?: string | null;
  advancedOverrides?: AiPricingAdvancedOverrides | null;
}

export interface HostDefaultAiPricingProfile {
  pricingGoal?: PricingGoal;
  lastMinuteMode?: LastMinuteMode;
  orphanGapMode?: OrphanGapMode;
  farOutMode?: FarOutMode;
  stayMix?: StayMixPreference;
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

export const PROPERTY_TIER_OPTIONS: Array<{
  id: PropertyTier;
  label: string;
  hint: string;
}> = [
  { id: "BUDGET", label: "Budget / Value", hint: "Clean & functional (~25th–35th pct)" },
  { id: "MIDSCALE", label: "Midscale", hint: "Standard local comp (~50th pct)" },
  { id: "UPSCALE", label: "Upscale / Renovated", hint: "Modern finishes or views (~75th pct)" },
  { id: "LUXURY", label: "Luxury / One-of-a-Kind", hint: "Top-tier design & perks (~85th+ pct)" },
];

export const PRICING_GOAL_OPTIONS: Array<{
  id: PricingGoal;
  label: string;
  hint: string;
}> = [
  { id: "MAX_OCCUPANCY", label: "Fill My Calendar", hint: "Prioritize high occupancy" },
  { id: "BALANCED_REVPAR", label: "Balanced Revenue", hint: "Optimize total RevPAR" },
  { id: "PROTECT_RATE", label: "Protect My Rate", hint: "Higher ADR, fewer turnovers" },
];

export const LAST_MINUTE_MODE_OPTIONS: Array<{
  id: LastMinuteMode;
  label: string;
  hint: string;
}> = [
  { id: "OFF", label: "Off", hint: "No auto discount" },
  { id: "GENTLE", label: "Gentle", hint: "Up to -10%" },
  { id: "MARKET_DRIVEN", label: "Market-Driven", hint: "AI ~15%" },
  { id: "AGGRESSIVE", label: "Aggressive", hint: "Up to -28%" },
];

export const STAY_MIX_OPTIONS: Array<{
  id: StayMixPreference;
  label: string;
  hint: string;
}> = [
  { id: "SHORT_TERM", label: "Short-Term (2–7 nt)", hint: "Vacation & weekend stays" },
  { id: "FLEXIBLE", label: "Flexible Mix", hint: "Short + extended stays" },
  { id: "MID_TERM", label: "Mid-Term (14–30+ nt)", hint: "Longer stays, fewer turnovers" },
];

export const VALUE_BOOSTER_OPTIONS: Array<{ id: ValueBooster; label: string }> = [
  { id: "private_pool", label: "Private Pool" },
  { id: "private_hot_tub", label: "Private Hot Tub" },
  { id: "waterfront", label: "Waterfront / Direct Beach" },
  { id: "panoramic_view", label: "Panoramic View" },
  { id: "ski_in_ski_out", label: "Ski-In / Ski-Out" },
  { id: "newly_remodeled", label: "Newly Remodeled" },
  { id: "game_room", label: "Game Room / Theater" },
  { id: "walkable_downtown", label: "Walkable to Attractions" },
];

export function hasCustomAdvancedOverrides(profile: AiPricingProfile | null | undefined): boolean {
  const adv = profile?.advancedOverrides;
  if (!adv) return false;
  return Boolean(
    (adv.autoCalibrationMode && adv.autoCalibrationMode !== "AUTO") ||
      adv.customLastMinuteMaxDiscountPercent != null ||
      adv.customLastMinuteWindowDays != null ||
      adv.customFarOutPremiumPercent != null ||
      adv.customFarOutWindowDays != null ||
      adv.customOrphanDiscountPercent != null ||
      adv.customOrphanMaxGapNights != null ||
      adv.minWeekendRateCents != null ||
      adv.minFarOutWindowDays != null ||
      adv.minFarOutWeekdayRateCents != null ||
      adv.minFarOutWeekendRateCents != null ||
      (adv.dynamicMinStayMode != null && adv.dynamicMinStayMode !== "OFF") ||
      adv.bookingRecencyDiscountEnabled === false ||
      adv.launchRampEnabled === true ||
      adv.seasonalitySensitivity != null ||
      adv.demandSensitivity != null ||
      adv.priceRounding != null ||
      (adv.dayOfWeekAdjustments && Object.keys(adv.dayOfWeekAdjustments).length > 0) ||
      (adv.allowedCheckInDays && adv.allowedCheckInDays.length > 0 && adv.allowedCheckInDays.length < 7) ||
      (adv.allowedCheckOutDays && adv.allowedCheckOutDays.length > 0 && adv.allowedCheckOutDays.length < 7) ||
      (adv.localContextNote && adv.localContextNote.trim().length > 0)
  );
}

export interface PreviewNightBreakdown {
  anchorDollars: number;
  anchorSource: string;
  dayOfWeekPercent: number;
  leadTimePercent: number;
  pacingPercent: number;
  floorApplied: boolean;
  ceilingApplied: boolean;
  finalDollars: number;
}

export function computeDynamicPreviewNight(input: {
  isoDate: string;
  todayIso: string;
  dayOfWeek: number;
  baseDollars: number;
  weekendDollars: number;
  weekendDays: number[];
  matchedOverride?: { dollars: number; label?: string | null; isFixed: boolean } | null;
  minFloorDollars?: number | null;
  maxCeilingDollars?: number | null;
  profile?: AiPricingProfile | null;
  isAiDynamic: boolean;
}): PreviewNightBreakdown {
  let anchorDollars = Math.max(1, Math.round(input.baseDollars));
  let anchorSource = "Base Rate";
  let dayOfWeekPercent = 0;
  let isFixedManualOverride = false;

  const adv = input.isAiDynamic ? input.profile?.advancedOverrides ?? null : null;

  if (input.matchedOverride) {
    anchorDollars = Math.max(1, Math.round(input.matchedOverride.dollars));
    anchorSource = input.matchedOverride.label || "Seasonal Override";
    isFixedManualOverride = input.matchedOverride.isFixed;
  } else if (
    input.isAiDynamic &&
    adv?.dayOfWeekAdjustments &&
    typeof adv.dayOfWeekAdjustments[input.dayOfWeek] === "number"
  ) {
    dayOfWeekPercent = adv.dayOfWeekAdjustments[input.dayOfWeek]!;
    anchorDollars = Math.max(1, Math.round(anchorDollars * (1 + dayOfWeekPercent / 100)));
    anchorSource = `Base (${dayOfWeekPercent >= 0 ? "+" : ""}${dayOfWeekPercent}% day adj)`;
  } else if (input.weekendDollars > 0 && input.weekendDays.includes(input.dayOfWeek)) {
    anchorDollars = Math.max(1, Math.round(input.weekendDollars));
    anchorSource = "Weekend Rate";
  }

  let leadTimePercent = 0;
  let pacingPercent = 0;
  let floorApplied = false;
  let ceilingApplied = false;
  let finalDollars = anchorDollars;

  if (input.isAiDynamic && input.profile && !isFixedManualOverride) {
    const daysOut = Math.round(
      (Date.parse(`${input.isoDate}T00:00:00Z`) - Date.parse(`${input.todayIso}T00:00:00Z`)) /
        (1000 * 60 * 60 * 24)
    );
    const lmWindow = adv?.customLastMinuteWindowDays ?? 14;
    const lmMax =
      adv?.customLastMinuteMaxDiscountPercent ??
      (input.profile.lastMinuteMode === "OFF"
        ? 0
        : input.profile.lastMinuteMode === "GENTLE"
        ? 10
        : input.profile.lastMinuteMode === "AGGRESSIVE"
        ? 28
        : input.profile.aiLastMinuteMaxDiscountPercent ?? 15);
    const foWindow = adv?.customFarOutWindowDays ?? 90;
    const foPremium =
      adv?.customFarOutPremiumPercent ??
      (input.profile.farOutMode === "STANDARD"
        ? 0
        : input.profile.aiFarOutPremiumPercent ?? 10);

    if (lmMax > 0 && daysOut >= 0 && daysOut <= lmWindow) {
      leadTimePercent = -Math.round(lmMax * (1 - daysOut / (lmWindow + 1)));
    } else if (foPremium > 0 && daysOut >= foWindow) {
      const rampProgress = Math.min(1, Math.max(0, (daysOut - foWindow) / 140));
      leadTimePercent = Math.round(foPremium * rampProgress);
    }

    const pacingMult =
      adv?.autoCalibrationMode !== "PAUSED" &&
      typeof input.profile.pacingMultiplier === "number" &&
      Number.isFinite(input.profile.pacingMultiplier)
        ? Math.max(0.88, Math.min(1.12, input.profile.pacingMultiplier))
        : 1.0;
    pacingPercent = Math.round((pacingMult - 1) * 100);

    let computed = Math.max(
      1,
      Math.round(anchorDollars * (1 + leadTimePercent / 100) * pacingMult)
    );

    if (adv?.priceRounding === "NEAREST_5") {
      computed = Math.max(5, Math.round(computed / 5) * 5);
    } else if (adv?.priceRounding === "PSYCHOLOGICAL_99") {
      const nearestTen = Math.max(20, Math.round(computed / 10) * 10);
      computed = Math.max(19, nearestTen - 1);
    }

    let effectiveMinFloorDollars =
      typeof input.minFloorDollars === "number" && input.minFloorDollars > 0
        ? Math.round(input.minFloorDollars)
        : null;
    const isWeekendNight = input.weekendDays.includes(input.dayOfWeek);
    if (isWeekendNight && typeof adv?.minWeekendRateCents === "number" && adv.minWeekendRateCents >= 100) {
      const wkndFloor = Math.round(adv.minWeekendRateCents / 100);
      effectiveMinFloorDollars =
        effectiveMinFloorDollars !== null ? Math.max(effectiveMinFloorDollars, wkndFloor) : wkndFloor;
    }
    const farOutFloorWindow = Math.max(7, Math.min(365, Math.round(adv?.minFarOutWindowDays ?? 30)));
    if (daysOut >= farOutFloorWindow) {
      const foFloorCents = isWeekendNight
        ? adv?.minFarOutWeekendRateCents ?? adv?.minFarOutWeekdayRateCents
        : adv?.minFarOutWeekdayRateCents;
      if (typeof foFloorCents === "number" && foFloorCents >= 100) {
        const foFloor = Math.round(foFloorCents / 100);
        effectiveMinFloorDollars =
          effectiveMinFloorDollars !== null ? Math.max(effectiveMinFloorDollars, foFloor) : foFloor;
      }
    }

    if (effectiveMinFloorDollars !== null && computed < effectiveMinFloorDollars) {
      computed = effectiveMinFloorDollars;
      floorApplied = true;
    }
    if (
      typeof input.maxCeilingDollars === "number" &&
      input.maxCeilingDollars > 0 &&
      (effectiveMinFloorDollars === null || input.maxCeilingDollars >= effectiveMinFloorDollars) &&
      computed > input.maxCeilingDollars
    ) {
      computed = Math.round(input.maxCeilingDollars);
      ceilingApplied = true;
    }
    finalDollars = computed;
  }

  return {
    anchorDollars,
    anchorSource,
    dayOfWeekPercent,
    leadTimePercent,
    pacingPercent,
    floorApplied,
    ceilingApplied,
    finalDollars,
  };
}

export interface PricingStrategyOption {
  id: PricingStrategyType;
  label: string;
  tagline: string;
  description: string;
  requiresHostPlus?: boolean;
}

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

export interface DraftRateOverride {
  id: string;
  startDate: string;
  endDate: string;
  nightlyRateCents: number;
  label: string | null;
  minNights: number | null;
  pricingMode?: SeasonalPricingMode;
  aiSuggestedRateCents?: number | null;
  adjustmentType?: PriceAdjustmentType;
  adjustmentValue?: number;
  aiRationale?: string | null;
  repeatAnnually?: boolean;
  aiLastRefreshedAt?: string | null;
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
  positioningTiers?: AiPositioningTiers;
  recommendedMinRateCents?: number;
  recommendedWeekendNightlyRateCents: number;
  recommendedCleaningFeeCents?: number;
  recommendedSecurityDepositCents?: number;
  recommendedMinNights: number;
  recommendedMaxNights: number;
  recommendedWeeklyDiscountPercent: number;
  recommendedMonthlyDiscountPercent: number;
  marketAdrCents?: number | null;
  estimatedOccupancyPercent?: number | null;
  lastMinuteDiscountPercent?: number;
  farOutPremiumPercent?: number;
  webGrounded?: boolean;
  groundingSourceCount?: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  marketComps: {
    compCount: number;
    medianRateCents: number | null;
    p25RateCents: number | null;
    p75RateCents: number | null;
    scopeLabel: string;
  };
  rationale: string;
  seasonalSuggestions: AiSeasonalSuggestion[];
  recommendedMonthlySeasonalityCurve?: number[] | null;
  recommendedDayOfWeekCurve?: Partial<Record<number, number>> | null;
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
  marketAdrCents?: number | null;
  estimatedOccupancyPercent?: number | null;
  demandIndex?: number;
  recommendedMinNights: number;
  demandLevel: "LOW" | "MODERATE" | "HIGH" | "PEAK";
  webGrounded?: boolean;
  groundingSourceCount?: number;
  rationale: string;
  extractionMode: "AI" | "FALLBACK";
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

export const PRICING_STRATEGY_OPTIONS: PricingStrategyOption[] = [
  {
    id: "FIXED_BASE",
    label: "Steady Flat Rate (or PMS / PriceLabs Synced)",
    tagline: "Best when syncing rates from OwnerRez or PriceLabs",
    description:
      "Use one clean base nightly rate with calendar overrides—ideal if OwnerRez or PriceLabs pushes your daily rates, or if you prefer simple flat pricing.",
  },
  {
    id: "WEEKEND_PREMIUM",
    label: "Weekend & Weekday Pricing",
    tagline: "Starter tool: earn more on Fri–Sat peak nights",
    description:
      "Charge a higher rate on peak weekend nights while keeping weekdays competitive.",
  },
  {
    id: "SEASONAL_AND_HOLIDAY",
    label: "Seasonal & Holiday Rates",
    tagline: "Starter tool: capture peak season & event demand",
    description:
      "Set custom date-range pricing windows for peak seasons and holidays.",
  },
  {
    id: "LENGTH_OF_STAY",
    label: "Weekly & Monthly Discounts",
    tagline: "Attract longer stays & fewer turnovers",
    description:
      "Reward guests booking 7+ nights or 28+ nights with automatic percentage discounts.",
  },
  {
    id: "SMART_BALANCED",
    label: "Combined Starter Rules",
    tagline: "Weekends + Seasons + Stay Discounts",
    description:
      "Combine weekend premiums, seasonal/holiday windows, and weekly/monthly stay discounts without external pricing software.",
  },
  {
    id: "AI_DYNAMIC",
    label: "AI Starter Pricing (Optional)",
    tagline: "Built-in starter pricing for hosts without PriceLabs",
    description:
      "Optional built-in AI rate suggestions for solo hosts who don't already use PriceLabs or a PMS. Connect PriceLabs or OwnerRez anytime to let them manage daily rates instead.",
    requiresHostPlus: true,
  },
];

export const WEEKDAY_LABELS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
] as const;

export function getPricingStrategyLabel(
  id: PricingStrategyType | string | null | undefined
): string {
  return PRICING_STRATEGY_OPTIONS.find((opt) => opt.id === id)?.label ?? "Steady Flat Rate";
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

export function strategySupportsLengthOfStayDiscounts(strategy: PricingStrategyType): boolean {
  return (
    strategy === "LENGTH_OF_STAY" ||
    strategy === "SMART_BALANCED" ||
    strategy === "AI_DYNAMIC"
  );
}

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

export function formatSignedAdjustment(
  adjustmentType: PriceAdjustmentType = "DOLLARS",
  adjustmentValue = 0
): string {
  if (!adjustmentValue) return adjustmentType === "PERCENT" ? "+0%" : "+$0";
  const sign = adjustmentValue > 0 ? "+" : "-";
  const abs = Math.abs(adjustmentValue);
  if (adjustmentType === "PERCENT") {
    return `${sign}${abs}%`;
  }
  const dollars = abs / 100;
  return `${sign}$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}
