import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { properties, propertyRateOverrides, users } from "../db/schema.js";
import { runAiSeasonPricingAgent } from "./ai-pricing-agent.service.js";
import {
  getGoalOccupancyBias,
  type AiPricingProfile,
} from "./ai-pricing-profile.js";
import { isHostPlusMember } from "./journal-highlights.service.js";
import {
  deliverAiSeasonPriceRefreshNotification,
  type DeliverMessageChannelsResult,
} from "./notification-delivery.service.js";
import {
  applyAiPriceAdjustment,
  type PriceAdjustmentType,
} from "./pricing-strategy.service.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function parseIsoRangeBounds(
  rangeStr: string
): { startDate: string; endDate: string } | null {
  const match = rangeStr.match(/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { startDate: match[1], endDate: match[2] };
}

/**
 * Safely shifts a YYYY-MM-DD date forward by N years, clamping Feb 29 -> Feb 28 on non-leap years.
 */
export function shiftIsoDateByYears(isoDate: string, years: number): string {
  const y = Number(isoDate.slice(0, 4)) + years;
  const m = Number(isoDate.slice(5, 7));
  const d = Number(isoDate.slice(8, 10));
  const maxDayInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDayInMonth);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

/**
 * Rolls a recurring seasonal window forward by whole years until its endDate is in the future (> todayIso).
 */
export function rollWindowForwardToUpcomingYear(
  startDate: string,
  endDate: string,
  todayIso: string
): { startDate: string; endDate: string; yearsAdded: number } {
  let yearsAdded = 0;
  let nextStart = startDate;
  let nextEnd = endDate;

  while (nextEnd <= todayIso && yearsAdded < 10) {
    yearsAdded += 1;
    nextStart = shiftIsoDateByYears(startDate, yearsAdded);
    nextEnd = shiftIsoDateByYears(endDate, yearsAdded);
  }

  return { startDate: nextStart, endDate: nextEnd, yearsAdded };
}

/**
 * Returns true if an AI_ADJUSTED seasonal window is due for a season-start AI price refresh:
 * - Never refreshed for this exact `startDate`, AND
 * - `startDate` is within `leadDays` ahead of `todayIso` (default 7 days before season starts),
 *   OR the season has already started (`startDate <= todayIso < endDate`).
 */
export function isSeasonalAiRefreshDue(input: {
  startDate: string;
  endDate: string;
  todayIso: string;
  aiRefreshedForStartDate: string | null | undefined;
  leadDays?: number | undefined;
}): boolean {
  if (input.endDate <= input.todayIso) return false;
  if (input.aiRefreshedForStartDate === input.startDate) return false;

  const leadDays = Math.max(0, Math.round(input.leadDays ?? 7));
  const todayMs = Date.parse(`${input.todayIso}T00:00:00Z`);
  const startMs = Date.parse(`${input.startDate}T00:00:00Z`);
  if (!Number.isFinite(todayMs) || !Number.isFinite(startMs)) return false;

  const daysUntilStart = Math.round((startMs - todayMs) / MS_PER_DAY);
  return daysUntilStart <= leadDays;
}

export function computeOccupancyPacingMultiplier(input: {
  bookedNightsInWindow: number;
  sellableNightsInWindow: number;
  daysActive: number;
  profile: AiPricingProfile | null | undefined;
}): {
  actualOccupancyPercent: number;
  targetOccupancyPercent: number;
  pacingMultiplier: number;
  reason: string;
} {
  const baseTarget = input.profile?.aiTargetOccupancyPercent ?? 55;
  const goalBias = getGoalOccupancyBias(input.profile?.pricingGoal ?? "BALANCED_REVPAR");
  const targetOccupancyPercent = Math.max(20, Math.min(90, Math.round(baseTarget + goalBias)));

  if (input.profile?.advancedOverrides?.autoCalibrationMode === "PAUSED") {
    return {
      actualOccupancyPercent: 0,
      targetOccupancyPercent,
      pacingMultiplier: 1.0,
      reason: "Auto-calibration paused by host.",
    };
  }

  if (input.daysActive < 14 && input.bookedNightsInWindow < 2) {
    return {
      actualOccupancyPercent: 0,
      targetOccupancyPercent,
      pacingMultiplier: 1.0,
      reason: "Cold-start grace period (<14 days active).",
    };
  }

  const sellable = Math.max(1, input.sellableNightsInWindow);
  const actualOccupancyPercent = Math.max(
    0,
    Math.min(100, Math.round((input.bookedNightsInWindow / sellable) * 100))
  );
  const paceDelta = actualOccupancyPercent - targetOccupancyPercent;

  if (paceDelta >= 15) {
    const nudge = Math.min(0.12, Number((0.04 + ((paceDelta - 15) / 35) * 0.08).toFixed(3)));
    return {
      actualOccupancyPercent,
      targetOccupancyPercent,
      pacingMultiplier: Number((1 + nudge).toFixed(3)),
      reason: `Ahead of pace (${actualOccupancyPercent}% vs ${targetOccupancyPercent}% target).`,
    };
  }
  if (paceDelta <= -15) {
    const nudge = Math.min(0.12, Number((0.04 + ((Math.abs(paceDelta) - 15) / 35) * 0.08).toFixed(3)));
    return {
      actualOccupancyPercent,
      targetOccupancyPercent,
      pacingMultiplier: Number((1 - nudge).toFixed(3)),
      reason: `Behind pace (${actualOccupancyPercent}% vs ${targetOccupancyPercent}% target).`,
    };
  }

  return {
    actualOccupancyPercent,
    targetOccupancyPercent,
    pacingMultiplier: 1.0,
    reason: `On pace (${actualOccupancyPercent}% vs ${targetOccupancyPercent}% target).`,
  };
}

export interface TieredForwardPacingResult {
  tiers: {
    d0_15: { bookedNights: number; occupancyPercent: number; multiplier: number };
    d16_30: { bookedNights: number; occupancyPercent: number; multiplier: number };
    d31_60: { bookedNights: number; occupancyPercent: number; multiplier: number };
  };
  bookingRecencyAdjustmentPercent: number;
  reason: string;
}

function countOccupiedNightsInWindow(
  bookedDateRanges: string[],
  windowStartIso: string,
  windowEndIso: string
): number {
  const startMs = Date.parse(`${windowStartIso}T00:00:00Z`);
  const endMs = Date.parse(`${windowEndIso}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;

  const occupiedDays = new Set<number>();
  for (const raw of bookedDateRanges) {
    const bounds = parseIsoRangeBounds(raw);
    if (!bounds) continue;
    const bStart = Math.max(startMs, Date.parse(`${bounds.startDate}T00:00:00Z`));
    const bEnd = Math.min(endMs, Date.parse(`${bounds.endDate}T00:00:00Z`));
    for (let t = bStart; t < bEnd; t += MS_PER_DAY) {
      occupiedDays.add(Math.floor(t / MS_PER_DAY));
    }
  }
  return occupiedDays.size;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function computeTierMultiplier(actualOccPct: number, targetOccPct: number): number {
  const delta = actualOccPct - targetOccPct;
  if (delta >= 12) {
    const nudge = Math.min(0.15, Number((0.04 + ((delta - 12) / 38) * 0.11).toFixed(3)));
    return Number((1 + nudge).toFixed(3));
  }
  if (delta <= -12) {
    const nudge = Math.min(0.15, Number((0.04 + ((Math.abs(delta) - 12) / 38) * 0.11).toFixed(3)));
    return Number((1 - nudge).toFixed(3));
  }
  return 1.0;
}

/**
 * Computes PriceLabs-style tiered forward Occupancy-Based Adjustments (0–15d, 16–30d, 31–60d)
 * combining TheCoop bookings + imported iCal blocks, plus Booking Recency nudges (-5% to -15%)
 * when a listing has had no new bookings in 14+ days.
 */
export function computeTieredForwardPacing(input: {
  bookedDateRanges: string[];
  asOfIso: string;
  daysActive: number;
  daysSinceLastBooking?: number | null | undefined;
  profile: AiPricingProfile | null | undefined;
}): TieredForwardPacingResult {
  const neutral: TieredForwardPacingResult = {
    tiers: {
      d0_15: { bookedNights: 0, occupancyPercent: 0, multiplier: 1.0 },
      d16_30: { bookedNights: 0, occupancyPercent: 0, multiplier: 1.0 },
      d31_60: { bookedNights: 0, occupancyPercent: 0, multiplier: 1.0 },
    },
    bookingRecencyAdjustmentPercent: 0,
    reason: "Neutral pacing.",
  };

  if (input.profile?.advancedOverrides?.autoCalibrationMode === "PAUSED") {
    return { ...neutral, reason: "Auto-calibration paused by host." };
  }

  const baseTarget = input.profile?.aiTargetOccupancyPercent ?? 55;
  const goalBias = getGoalOccupancyBias(input.profile?.pricingGoal ?? "BALANCED_REVPAR");
  const target30 = Math.max(20, Math.min(90, Math.round(baseTarget + goalBias)));
  const target0_15 = Math.min(92, target30 + 5);
  const target16_30 = target30;
  const target31_60 = Math.max(18, target30 - 10);

  const d0 = input.asOfIso;
  const d15 = addDaysIso(d0, 15);
  const d30 = addDaysIso(d0, 30);
  const d60 = addDaysIso(d0, 60);

  const booked0_15 = countOccupiedNightsInWindow(input.bookedDateRanges, d0, d15);
  const booked16_30 = countOccupiedNightsInWindow(input.bookedDateRanges, d15, d30);
  const booked31_60 = countOccupiedNightsInWindow(input.bookedDateRanges, d30, d60);

  const occ0_15 = Math.round((booked0_15 / 15) * 100);
  const occ16_30 = Math.round((booked16_30 / 15) * 100);
  const occ31_60 = Math.round((booked31_60 / 30) * 100);

  // Cold-start grace period: never discount a brand-new listing (<14 days) for low occupancy
  const isColdStart = input.daysActive < 14 && booked0_15 + booked16_30 < 2;
  const mult0_15 = isColdStart ? 1.0 : computeTierMultiplier(occ0_15, target0_15);
  const mult16_30 = isColdStart ? 1.0 : computeTierMultiplier(occ16_30, target16_30);
  const mult31_60 = isColdStart ? 1.0 : computeTierMultiplier(occ31_60, target31_60);

  // Booking recency nudge (-5% to -15% on next 30d when 14+ days without a booking & under-occupied)
  let recencyPct = 0;
  const recencyEnabled = input.profile?.advancedOverrides?.bookingRecencyDiscountEnabled !== false;
  const occ0_30 = Math.round(((booked0_15 + booked16_30) / 30) * 100);
  if (
    !isColdStart &&
    recencyEnabled &&
    typeof input.daysSinceLastBooking === "number" &&
    Number.isFinite(input.daysSinceLastBooking) &&
    occ0_30 < target30
  ) {
    if (input.daysSinceLastBooking >= 30) recencyPct = -15;
    else if (input.daysSinceLastBooking >= 21) recencyPct = -10;
    else if (input.daysSinceLastBooking >= 14) recencyPct = -5;
  }

  return {
    tiers: {
      d0_15: { bookedNights: booked0_15, occupancyPercent: occ0_15, multiplier: mult0_15 },
      d16_30: { bookedNights: booked16_30, occupancyPercent: occ16_30, multiplier: mult16_30 },
      d31_60: { bookedNights: booked31_60, occupancyPercent: occ31_60, multiplier: mult31_60 },
    },
    bookingRecencyAdjustmentPercent: recencyPct,
    reason: isColdStart
      ? "Cold-start grace period (<14 days active)."
      : `Forward occ 0–15d=${occ0_15}% (${mult0_15}×), 16–30d=${occ16_30}% (${mult16_30}×), 31–60d=${occ31_60}% (${mult31_60}×)${recencyPct ? `, recency=${recencyPct}%` : ""}.`,
  };
}

export function formatAdjustmentLabel(
  adjustmentType: string | null | undefined,
  adjustmentValue: number | null | undefined
): string {
  const val = adjustmentValue ?? 0;
  if (adjustmentType === "PERCENT") {
    return val >= 0 ? `+${val}%` : `${val}%`;
  }
  const dollars = Math.round(val / 100);
  return dollars >= 0 ? `+$${dollars}` : `-$${Math.abs(dollars)}`;
}

export interface RefreshedSeasonalOverrideResult {
  overrideId: string;
  propertyId: string;
  propertyTitle: string;
  label: string;
  startDate: string;
  endDate: string;
  rolledOverYear: boolean;
  previousNightlyRateCents: number;
  newAiBaseRateCents: number;
  newNightlyRateCents: number;
  rationale: string;
  notification: DeliverMessageChannelsResult;
}

export interface RefreshDueAiSeasonalRatesSummary {
  checked: number;
  rolledOver: number;
  refreshed: number;
  notified: number;
  skipped: number;
  failed: number;
  results: RefreshedSeasonalOverrideResult[];
}

export async function refreshDueAiSeasonalRates(options?: {
  now?: Date | undefined;
  leadDays?: number | undefined;
  propertyId?: string | undefined;
  forceAllAiSeasons?: boolean | undefined;
}): Promise<RefreshDueAiSeasonalRatesSummary> {
  const now = options?.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const leadDays = options?.leadDays ?? 7;

  const summary: RefreshDueAiSeasonalRatesSummary = {
    checked: 0,
    rolledOver: 0,
    refreshed: 0,
    notified: 0,
    skipped: 0,
    failed: 0,
    results: [],
  };

  const conditions = [
    eq(properties.status, "ACTIVE"),
    sql`COALESCE(${properties.managementMode}, 'VMP') <> 'OWNERREZ'`,
  ];
  if (options?.propertyId) {
    conditions.push(eq(propertyRateOverrides.propertyId, options.propertyId));
  }

  let rows: Array<{
    overrideId: string;
    propertyId: string;
    dateRange: string;
    nightlyRateCents: number;
    label: string | null;
    pricingMode: string;
    aiSuggestedRateCents: number | null;
    adjustmentType: string;
    adjustmentValue: number;
    repeatAnnually: boolean;
    aiRefreshedForStartDate: string | null;
    propertyTitle: string;
    propertyType: string;
    addressLine1: string | null;
    city: string;
    stateProvince: string;
    postalCode: string | null;
    bedrooms: number;
    bathrooms: string;
    maxGuests: number;
    amenities: string[];
    vacationExperiences: string[] | null;
    baseNightlyRateCents: number;
    aiMinNightlyRateCents: number | null;
    aiMaxNightlyRateCents: number | null;
    aiPricingProfile: AiPricingProfile | null;
    hostId: string;
    hostFirstName: string;
    hostEmail: string;
    hostEmailVerifiedAt: Date | null;
    hostPhoneNumber: string;
    hostPhoneVerifiedAt: Date | null;
    hostEmailNotificationsEnabled: boolean;
    hostSmsNotificationsEnabled: boolean;
    hostTier: "FREE" | "PREMIUM";
    hostPremiumExpiresAt: Date | null;
    hostPlusExpiresAt: Date | null;
  }> = [];

  try {
    rows = await db
      .select({
        overrideId: propertyRateOverrides.id,
        propertyId: propertyRateOverrides.propertyId,
        dateRange: propertyRateOverrides.dateRange,
        nightlyRateCents: propertyRateOverrides.nightlyRateCents,
        label: propertyRateOverrides.label,
        pricingMode: propertyRateOverrides.pricingMode,
        aiSuggestedRateCents: propertyRateOverrides.aiSuggestedRateCents,
        adjustmentType: propertyRateOverrides.adjustmentType,
        adjustmentValue: propertyRateOverrides.adjustmentValue,
        repeatAnnually: propertyRateOverrides.repeatAnnually,
        aiRefreshedForStartDate: propertyRateOverrides.aiRefreshedForStartDate,
        propertyTitle: properties.title,
        propertyType: properties.propertyType,
        addressLine1: properties.addressLine1,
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
        aiMaxNightlyRateCents: properties.aiMaxNightlyRateCents,
        aiPricingProfile: properties.aiPricingProfile,
        hostId: users.id,
        hostFirstName: users.firstName,
        hostEmail: users.email,
        hostEmailVerifiedAt: users.emailVerifiedAt,
        hostPhoneNumber: users.phoneNumber,
        hostPhoneVerifiedAt: users.phoneVerifiedAt,
        hostEmailNotificationsEnabled: users.emailNotificationsEnabled,
        hostSmsNotificationsEnabled: users.smsNotificationsEnabled,
        hostTier: users.tier,
        hostPremiumExpiresAt: users.premiumExpiresAt,
        hostPlusExpiresAt: users.hostPlusExpiresAt,
      })
      .from(propertyRateOverrides)
      .innerJoin(properties, eq(propertyRateOverrides.propertyId, properties.id))
      .innerJoin(users, eq(properties.hostId, users.id))
      .where(
        and(
          ...conditions,
          sql`(${propertyRateOverrides.pricingMode} = 'AI_ADJUSTED' OR ${propertyRateOverrides.repeatAnnually} = true)`
        )
      );
  } catch (err) {
    const code =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === "42703" || code === "42P01") {
      console.warn(
        "Skipping seasonal AI rate refresh until 20261217_ai_seasonal_auto_refresh.sql is applied."
      );
      return summary;
    }
    throw err;
  }

  for (const row of rows) {
    summary.checked += 1;
    const bounds = parseIsoRangeBounds(row.dateRange);
    if (!bounds) {
      summary.skipped += 1;
      continue;
    }

    try {
      let currentStart = bounds.startDate;
      let currentEnd = bounds.endDate;
      let currentRefreshedFor = row.aiRefreshedForStartDate;
      let rolledOverYear = false;

      // 1. Annual Rollover for recurring seasons whose window has already passed
      if (row.repeatAnnually && currentEnd <= todayIso) {
        const rolled = rollWindowForwardToUpcomingYear(currentStart, currentEnd, todayIso);
        if (rolled.yearsAdded > 0) {
          currentStart = rolled.startDate;
          currentEnd = rolled.endDate;
          currentRefreshedFor = null;
          rolledOverYear = true;
          summary.rolledOver += 1;

          await db
            .update(propertyRateOverrides)
            .set({
              dateRange: `[${currentStart},${currentEnd})`,
              aiRefreshedForStartDate: null,
            })
            .where(eq(propertyRateOverrides.id, row.overrideId));
        }
      }

      if (row.pricingMode !== "AI_ADJUSTED") {
        summary.skipped += 1;
        continue;
      }

      // Only active Host Plus members get automatic AI re-pricing
      const hostEligible = isHostPlusMember({
        tier: row.hostTier,
        premiumExpiresAt: row.hostPremiumExpiresAt,
        hostPlusExpiresAt: row.hostPlusExpiresAt,
      });
      if (!hostEligible) {
        summary.skipped += 1;
        continue;
      }

      const due =
        options?.forceAllAiSeasons === true
          ? currentEnd > todayIso
          : isSeasonalAiRefreshDue({
              startDate: currentStart,
              endDate: currentEnd,
              todayIso,
              aiRefreshedForStartDate: currentRefreshedFor,
              leadDays,
            });

      if (!due) {
        summary.skipped += 1;
        continue;
      }

      // 2. Re-pull fresh AI seasonal rate for the upcoming season window
      const estimate = await runAiSeasonPricingAgent(
        {
          propertyId: row.propertyId,
          title: row.propertyTitle,
          propertyType: row.propertyType,
          addressLine1: row.addressLine1,
          city: row.city,
          stateProvince: row.stateProvince,
          postalCode: row.postalCode,
          bedrooms: row.bedrooms,
          bathrooms: Number(row.bathrooms) || 1,
          maxGuests: row.maxGuests,
          amenities: Array.isArray(row.amenities) ? row.amenities : [],
          vacationExperiences: Array.isArray(row.vacationExperiences)
            ? row.vacationExperiences
            : [],
          currentBaseRateCents: row.baseNightlyRateCents,
          minAcceptableRateCents: row.aiMinNightlyRateCents,
          aiPricingProfile: row.aiPricingProfile,
        },
        {
          label: row.label,
          startDate: currentStart,
          endDate: currentEnd,
        }
      );

      const adjType: PriceAdjustmentType =
        row.adjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
      const newEffectiveRateCents = applyAiPriceAdjustment(
        estimate.aiSuggestedRateCents,
        adjType,
        row.adjustmentValue,
        row.aiMinNightlyRateCents,
        row.aiMaxNightlyRateCents
      );

      await db
        .update(propertyRateOverrides)
        .set({
          aiSuggestedRateCents: estimate.aiSuggestedRateCents,
          nightlyRateCents: newEffectiveRateCents,
          aiRationale: estimate.rationale,
          aiLastRefreshedAt: now,
          aiRefreshedForStartDate: currentStart,
        })
        .where(eq(propertyRateOverrides.id, row.overrideId));

      summary.refreshed += 1;

      // 3. Notify property owner of the refreshed seasonal rate via Email / SMS
      const notification = await deliverAiSeasonPriceRefreshNotification({
        recipient: {
          firstName: row.hostFirstName,
          email: row.hostEmail,
          emailVerifiedAt: row.hostEmailVerifiedAt,
          emailNotificationsEnabled: row.hostEmailNotificationsEnabled,
          phoneNumber: row.hostPhoneNumber,
          phoneVerifiedAt: row.hostPhoneVerifiedAt,
          smsNotificationsEnabled: row.hostSmsNotificationsEnabled,
        },
        propertyId: row.propertyId,
        propertyTitle: row.propertyTitle,
        seasonLabel: row.label || "Seasonal Window",
        startDate: currentStart,
        endDate: currentEnd,
        previousNightlyRateCents: row.nightlyRateCents,
        newAiBaseRateCents: estimate.aiSuggestedRateCents,
        newNightlyRateCents: newEffectiveRateCents,
        adjustmentLabel: formatAdjustmentLabel(adjType, row.adjustmentValue),
        rationale: estimate.rationale,
        rolledOverYear,
      });

      if (notification.sentViaEmail || notification.sentViaSms) {
        summary.notified += 1;
      }

      summary.results.push({
        overrideId: row.overrideId,
        propertyId: row.propertyId,
        propertyTitle: row.propertyTitle,
        label: row.label || "Seasonal Window",
        startDate: currentStart,
        endDate: currentEnd,
        rolledOverYear,
        previousNightlyRateCents: row.nightlyRateCents,
        newAiBaseRateCents: estimate.aiSuggestedRateCents,
        newNightlyRateCents: newEffectiveRateCents,
        rationale: estimate.rationale,
        notification,
      });
    } catch (err) {
      summary.failed += 1;
      console.error(
        `Failed to refresh seasonal AI rate override ${row.overrideId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return summary;
}
