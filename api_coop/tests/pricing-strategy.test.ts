import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyAiPriceAdjustment,
  calculateStayPricingWithRules,
} from "../src/services/pricing-strategy.service.js";
import {
  computeOccupancyPacingMultiplier,
  computeTieredForwardPacing,
} from "../src/services/ai-seasonal-refresh.service.js";

describe("pricing-strategy.service", () => {
  it("applies weekend nightly rates only on configured weekend days for WEEKEND_PREMIUM", () => {
    // 2027-07-08 (Thu) -> 2027-07-11 (Sun) = 3 nights: Thu (base), Fri (weekend), Sat (weekend)
    const result = calculateStayPricingWithRules("2027-07-08", "2027-07-11", {
      pricingStrategy: "WEEKEND_PREMIUM",
      baseNightlyRateCents: 20_000, // $200
      weekendNightlyRateCents: 26_000, // $260
      weekendDays: [5, 6], // Fri & Sat
      cleaningFeeCents: 8_000,
      serviceFeeBasisPoints: 700,
    });

    assert.equal(result.nights, 3);
    assert.equal(result.rawSubtotalCents, 20_000 + 26_000 + 26_000); // $720
    assert.equal(result.lengthOfStayDiscountCents, 0);
    assert.equal(result.subtotalCents, 72_000);
    assert.equal(result.serviceFeeCents, Math.round((72_000 * 700) / 10_000));
  });

  it("prioritizes seasonal date-range overrides over weekend & base rates and applies override minNights", () => {
    // 2027-07-02 (Fri) -> 2027-07-05 (Mon) = 3 nights; Jul 3-4 covered by Holiday override at $350 with 4-night min
    const result = calculateStayPricingWithRules("2027-07-02", "2027-07-05", {
      pricingStrategy: "SMART_BALANCED",
      baseNightlyRateCents: 20_000,
      weekendNightlyRateCents: 25_000,
      weekendDays: [5, 6],
      minNights: 2,
      maxNights: 30,
      cleaningFeeCents: 5_000,
      serviceFeeBasisPoints: 700,
      rateOverrides: [
        {
          dateRange: "[2027-07-03,2027-07-05)",
          nightlyRateCents: 35_000,
          label: "July 4th Holiday",
          minNights: 4,
        },
      ],
    });

    // Jul 2 (Fri weekend = $250) + Jul 3 (override = $350) + Jul 4 (override = $350) = $950
    assert.equal(result.rawSubtotalCents, 95_000);
    assert.equal(result.effectiveMinNights, 4);
  });

  it("applies weekly (7+ nights) and monthly (28+ nights) discounts accurately under LENGTH_OF_STAY", () => {
    const weekly = calculateStayPricingWithRules("2027-08-01", "2027-08-08", {
      pricingStrategy: "LENGTH_OF_STAY",
      baseNightlyRateCents: 20_000,
      weeklyDiscountPercent: 10,
      monthlyDiscountPercent: 25,
      cleaningFeeCents: 10_000,
      serviceFeeBasisPoints: 700,
    });
    assert.equal(weekly.nights, 7);
    assert.equal(weekly.rawSubtotalCents, 140_000);
    assert.equal(weekly.lengthOfStayDiscountPercent, 10);
    assert.equal(weekly.lengthOfStayDiscountCents, 14_000);
    assert.equal(weekly.subtotalCents, 126_000);

    const monthly = calculateStayPricingWithRules("2027-08-01", "2027-08-29", {
      pricingStrategy: "LENGTH_OF_STAY",
      baseNightlyRateCents: 20_000,
      weeklyDiscountPercent: 10,
      monthlyDiscountPercent: 25,
      cleaningFeeCents: 10_000,
      serviceFeeBasisPoints: 700,
    });
    assert.equal(monthly.nights, 28);
    assert.equal(monthly.lengthOfStayDiscountPercent, 25);
    assert.equal(monthly.subtotalCents, 420_000); // $5,600 * 0.75 = $4,200
  });

  it("ignores weekend/seasonal/stay discounts when strategy is set to FIXED_BASE", () => {
    const fixed = calculateStayPricingWithRules("2027-08-01", "2027-08-08", {
      pricingStrategy: "FIXED_BASE",
      baseNightlyRateCents: 20_000,
      weekendNightlyRateCents: 30_000,
      weeklyDiscountPercent: 15,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 700,
      rateOverrides: [{ dateRange: "[2027-08-01,2027-08-10)", nightlyRateCents: 40_000 }],
    });
    assert.equal(fixed.rawSubtotalCents, 140_000);
    assert.equal(fixed.lengthOfStayDiscountCents, 0);
    assert.equal(fixed.subtotalCents, 140_000);
  });

  it("applies signed +/- dollar and percent offsets with floor/ceiling guardrails for AI pricing", () => {
    // AI $280 + $15 = $295
    assert.equal(applyAiPriceAdjustment(28_000, "DOLLARS", 1_500), 29_500);
    // AI $280 - $30 = $250
    assert.equal(applyAiPriceAdjustment(28_000, "DOLLARS", -3_000), 25_000);
    // AI $200 + 15% = $230
    assert.equal(applyAiPriceAdjustment(20_000, "PERCENT", 15), 23_000);
    // AI $200 - 10% = $180
    assert.equal(applyAiPriceAdjustment(20_000, "PERCENT", -10), 18_000);
    // Floor $190 and Ceiling $250 clamping
    assert.equal(applyAiPriceAdjustment(20_000, "PERCENT", -25, 19_000, 25_000), 19_000);
    assert.equal(applyAiPriceAdjustment(20_000, "PERCENT", 50, 19_000, 25_000), 25_000);
  });

  it("supports AI_DYNAMIC base rate +/- offset and mixed Fixed vs AI-adjusted seasons on the same property", () => {
    // Season 1 (Jul 1-2): FIXED $300/night
    // Season 2 (Jul 2-3): AI_ADJUSTED AI $400 - $25 = $375/night
    // Normal night (Jul 3-4, Sat without weekend override): AI_DYNAMIC base AI $250 + 10% = $275/night
    const result = calculateStayPricingWithRules("2027-07-01", "2027-07-04", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 25_000,
      aiPriceAdjustmentType: "PERCENT",
      aiPriceAdjustmentValue: 10, // +10% -> $275
      cleaningFeeCents: 5_000,
      serviceFeeBasisPoints: 700,
      rateOverrides: [
        {
          dateRange: "[2027-07-01,2027-07-02)",
          nightlyRateCents: 30_000,
          label: "Season A (Fixed)",
          pricingMode: "FIXED",
        },
        {
          dateRange: "[2027-07-02,2027-07-03)",
          nightlyRateCents: 37_500,
          label: "Season B (AI -$25)",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 40_000,
          adjustmentType: "DOLLARS",
          adjustmentValue: -2_500,
        },
      ],
    });

    assert.equal(result.nights, 3);
    assert.equal(result.rawSubtotalCents, 30_000 + 37_500 + 27_500); // $950
    assert.equal(result.subtotalCents, 95_000);
  });

  it("applies AI_DYNAMIC lead-time curves (last-minute discount & far-out premium) and hard floor/ceiling guardrails", () => {
    // As of 2027-07-01:
    // - 2027-07-02 is 1 day out (within 14d window): Market-driven 15% -> -round(15*(1 - 1/15)) = -14% -> $200 * 0.86 = $172 -> clamped to $180 floor!
    const lastMin = calculateStayPricingWithRules("2027-07-02", "2027-07-03", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 20_000,
      aiMinNightlyRateCents: 18_000,
      aiMaxNightlyRateCents: 26_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-07-01",
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "MARKET_DRIVEN",
        orphanGapMode: "STRICT",
        farOutMode: "PREMIUM",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
        aiLastMinuteMaxDiscountPercent: 15,
        aiFarOutPremiumPercent: 12,
      },
    });

    assert.equal(lastMin.rawSubtotalCents, 18_000);
    assert.equal(lastMin.nightBreakdowns?.[0]?.leadTimePercent, -14);
    assert.equal(lastMin.nightBreakdowns?.[0]?.floorClamped, true);

    // 2027-11-01 is 123 days out (33 days past 90d start -> linear ramp 33/140 * 12% = +3% -> $200 * 1.03 = $206)
    const farOutMidRamp = calculateStayPricingWithRules("2027-11-01", "2027-11-02", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 20_000,
      aiMinNightlyRateCents: 15_000,
      aiMaxNightlyRateCents: 26_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-07-01",
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "MARKET_DRIVEN",
        orphanGapMode: "STRICT",
        farOutMode: "PREMIUM",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
        aiLastMinuteMaxDiscountPercent: 15,
        aiFarOutPremiumPercent: 12,
      },
    });

    assert.equal(farOutMidRamp.rawSubtotalCents, 20_600);
    assert.equal(farOutMidRamp.nightBreakdowns?.[0]?.leadTimePercent, 3);
    assert.equal(farOutMidRamp.nightBreakdowns?.[0]?.floorClamped, false);

    // 2028-03-01 is 244 days out (>= 90 + 140 = 230d -> full +12% far-out premium -> $200 * 1.12 = $224)
    const farOutFull = calculateStayPricingWithRules("2028-03-01", "2028-03-02", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 20_000,
      aiMinNightlyRateCents: 15_000,
      aiMaxNightlyRateCents: 26_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-07-01",
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "MARKET_DRIVEN",
        orphanGapMode: "STRICT",
        farOutMode: "PREMIUM",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
        aiLastMinuteMaxDiscountPercent: 15,
        aiFarOutPremiumPercent: 12,
      },
    });

    assert.equal(farOutFull.rawSubtotalCents, 22_400);
    assert.equal(farOutFull.nightBreakdowns?.[0]?.leadTimePercent, 12);
    assert.equal(farOutFull.nightBreakdowns?.[0]?.floorClamped, false);
  });

  it("applies AI weekend uplift on top of multi-week AI seasonal windows and prioritizes short holiday spikes over broad seasons", () => {
    // Broad Summer Peak (Jun 1 - Aug 31, 91d): $120 weekday; weekend uplift is +20% ($120 vs $100 base)
    // Short Holiday Spike (Jul 2 - Jul 5, 3d): $250 all-in (overrides Summer Peak even though listed second)
    // Stay: 2027-07-01 (Thu, Summer weekday = $120) -> 2027-07-02 (Fri, July 4th spike = $250)
    // And separately 2027-07-08 (Thu = $120) -> 2027-07-10 (Fri = $120 * 1.20 = $144)
    const rules = {
      pricingStrategy: "AI_DYNAMIC" as const,
      baseNightlyRateCents: 10_000,
      aiSuggestedNightlyRateCents: 10_000,
      weekendNightlyRateCents: 12_000, // +20% weekend spread
      weekendDays: [5, 6],
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-01",
      rateOverrides: [
        {
          dateRange: "[2027-06-01,2027-08-31)",
          nightlyRateCents: 12_000,
          label: "Summer Peak",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 12_000,
        },
        {
          dateRange: "[2027-07-02,2027-07-05)",
          nightlyRateCents: 25_000,
          label: "Independence Day Spike",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 25_000,
        },
      ],
    };

    const holidayStay = calculateStayPricingWithRules("2027-07-01", "2027-07-03", rules);
    // Jul 1 (Thu, broad season = $120) + Jul 2 (Fri, 3d holiday spike = $250, no extra weekend stack)
    assert.equal(holidayStay.rawSubtotalCents, 12_000 + 25_000);

    const seasonalWeekendStay = calculateStayPricingWithRules("2027-07-08", "2027-07-10", rules);
    // Jul 8 (Thu, broad season = $120) + Jul 9 (Fri, broad season + 20% weekend uplift = $144)
    assert.equal(seasonalWeekendStay.rawSubtotalCents, 12_000 + 14_400);
    assert.equal(seasonalWeekendStay.nightBreakdowns?.[1]?.dayOfWeekPercent, 20);
  });

  it("enforces optional Minimum Weekend and Minimum Far-Out floor guardrails under AI_DYNAMIC", () => {
    const baseRules = {
      pricingStrategy: "AI_DYNAMIC" as const,
      baseNightlyRateCents: 8_900,
      aiSuggestedNightlyRateCents: 8_900,
      aiMinNightlyRateCents: 5_000, // $50 global floor
      weekendNightlyRateCents: 10_200,
      weekendDays: [5, 6],
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-01-01",
      rateOverrides: [
        {
          dateRange: "[2027-01-01,2027-03-01)",
          nightlyRateCents: 6_000, // $60 Winter Low weekday
          label: "Winter Low",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 6_000,
        },
      ],
      aiPricingProfile: {
        profileVersion: 1 as const,
        propertyTier: "MIDSCALE" as const,
        pricingGoal: "BALANCED_REVPAR" as const,
        lastMinuteMode: "OFF" as const,
        orphanGapMode: "STRICT" as const,
        farOutMode: "STANDARD" as const,
        stayMix: "SHORT_TERM" as const,
        valueBoosters: [],
        advancedOverrides: {
          minWeekendRateCents: 9_800, // $98 min weekend
          minFarOutWindowDays: 30,
          minFarOutWeekdayRateCents: 10_700, // $107 min weekday >= 30d
          minFarOutWeekendRateCents: 11_600, // $116 min weekend >= 30d
        },
      },
    };

    // Near-term (14d out): 2027-01-14 (Thu) = $60 (above $50), 2027-01-15 (Fri) = $60 * 1.15 = $69 -> clamped to $98 weekend floor
    const nearTerm = calculateStayPricingWithRules("2027-01-14", "2027-01-16", baseRules);
    assert.equal(nearTerm.nightBreakdowns?.[0]?.finalCents, 6_000);
    assert.equal(nearTerm.nightBreakdowns?.[0]?.floorClamped, false);
    assert.equal(nearTerm.nightBreakdowns?.[1]?.finalCents, 9_800);
    assert.equal(nearTerm.nightBreakdowns?.[1]?.floorClamped, true);

    // Far-out (41-42d out, >= 30d): 2027-02-11 (Thu) -> clamped to $107, 2027-02-12 (Fri) -> clamped to $116
    const farOut = calculateStayPricingWithRules("2027-02-11", "2027-02-13", baseRules);
    assert.equal(farOut.nightBreakdowns?.[0]?.finalCents, 10_700);
    assert.equal(farOut.nightBreakdowns?.[0]?.floorClamped, true);
    assert.equal(farOut.nightBreakdowns?.[1]?.finalCents, 11_600);
    assert.equal(farOut.nightBreakdowns?.[1]?.floorClamped, true);
  });

  it("auto-fills sandwiched orphan gaps by relaxing minNights and applying orphan discount, and respects check-in/out day rules", () => {
    // Property normally requires 4 nights, but Jul 15-17 (2 nights) is sandwiched between two bookings
    const orphan = calculateStayPricingWithRules("2027-07-15", "2027-07-17", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 20_000,
      minNights: 4,
      maxNights: 30,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-01",
      bookedDateRanges: ["[2027-07-10,2027-07-15)", "[2027-07-17,2027-07-22)"],
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "OFF",
        orphanGapMode: "AUTO_FILL",
        farOutMode: "STANDARD",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
        advancedOverrides: {
          customOrphanDiscountPercent: 15,
          allowedCheckInDays: [1, 2, 3, 4, 5, 6], // Sunday (0) check-in disallowed
        },
      },
    });

    assert.equal(orphan.orphanGapRelaxed, true);
    assert.equal(orphan.effectiveMinNights, 2);
    // $200 * 0.85 = $170/night * 2 nights = $340
    assert.equal(orphan.rawSubtotalCents, 34_000);
    assert.equal(orphan.nightBreakdowns?.[0]?.orphanDiscountPercent, -15);
    assert.equal(orphan.checkInAllowed, true); // 2027-07-15 is Thursday (4)
  });

  it("computes bounded occupancy pacing multipliers with cold-start guard", () => {
    const profile = {
      profileVersion: 1 as const,
      propertyTier: "MIDSCALE" as const,
      pricingGoal: "BALANCED_REVPAR" as const,
      lastMinuteMode: "MARKET_DRIVEN" as const,
      orphanGapMode: "AUTO_FILL" as const,
      farOutMode: "PREMIUM" as const,
      stayMix: "SHORT_TERM" as const,
      valueBoosters: [],
      aiTargetOccupancyPercent: 55,
    };

    const coldStart = computeOccupancyPacingMultiplier({
      bookedNightsInWindow: 0,
      sellableNightsInWindow: 30,
      daysActive: 5,
      profile,
    });
    assert.equal(coldStart.pacingMultiplier, 1.0);

    const ahead = computeOccupancyPacingMultiplier({
      bookedNightsInWindow: 25,
      sellableNightsInWindow: 30,
      daysActive: 40,
      profile,
    });
    assert.ok(ahead.pacingMultiplier > 1.0 && ahead.pacingMultiplier <= 1.12);

    const behind = computeOccupancyPacingMultiplier({
      bookedNightsInWindow: 6,
      sellableNightsInWindow: 30,
      daysActive: 40,
      profile,
    });
    assert.ok(behind.pacingMultiplier < 1.0 && behind.pacingMultiplier >= 0.88);
  });

  it("computes tiered forward pacing (0-15d, 16-30d, 31-60d) and booking recency discounts from combined bookings + iCal blocks", () => {
    const profile = {
      profileVersion: 1 as const,
      propertyTier: "MIDSCALE" as const,
      pricingGoal: "BALANCED_REVPAR" as const,
      lastMinuteMode: "OFF" as const,
      orphanGapMode: "STRICT" as const,
      farOutMode: "STANDARD" as const,
      stayMix: "SHORT_TERM" as const,
      valueBoosters: [],
      aiTargetOccupancyPercent: 55,
    };

    // High occupancy in 0-15d (13/15 nights = 87% vs 60% target), 0 nights in 16-30d & 31-60d, 22 days since last booking
    const pacing = computeTieredForwardPacing({
      bookedDateRanges: ["[2027-06-01,2027-06-14)"],
      asOfIso: "2027-06-01",
      daysActive: 45,
      daysSinceLastBooking: 22,
      profile,
    });

    assert.equal(pacing.tiers.d0_15.bookedNights, 13);
    assert.ok(pacing.tiers.d0_15.multiplier > 1.05 && pacing.tiers.d0_15.multiplier <= 1.15);
    assert.ok(pacing.tiers.d16_30.multiplier < 0.9 && pacing.tiers.d16_30.multiplier >= 0.85);
    assert.equal(pacing.bookingRecencyAdjustmentPercent, -10);

    // Verify calculateStayPricingWithRules applies the matching tier multiplier + recency on a 16-30d night
    const stay = calculateStayPricingWithRules("2027-06-20", "2027-06-21", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 20_000,
      aiSuggestedNightlyRateCents: 20_000,
      aiMinNightlyRateCents: 10_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-01",
      aiPricingProfile: {
        ...profile,
        tieredPacingMultipliers: {
          d0_15: pacing.tiers.d0_15.multiplier,
          d16_30: pacing.tiers.d16_30.multiplier,
          d31_60: pacing.tiers.d31_60.multiplier,
        },
        bookingRecencyAdjustmentPercent: pacing.bookingRecencyAdjustmentPercent,
      },
    });
    // Combined pacing * recency is clamped to >= 0.80 -> $200 * 0.80 = $160
    assert.equal(stay.rawSubtotalCents, 16_000);
    assert.equal(stay.nightBreakdowns?.[0]?.recencyPercent, -10);
  });

  it("enforces dynamic minimum-stay cascades (last-minute 1nt, weekend 2nt, far-out 3nt) under AI_DYNAMIC", () => {
    const baseRules = {
      pricingStrategy: "AI_DYNAMIC" as const,
      baseNightlyRateCents: 15_000,
      aiSuggestedNightlyRateCents: 15_000,
      minNights: 1,
      maxNights: 30,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-01",
      aiPricingProfile: {
        profileVersion: 1 as const,
        propertyTier: "MIDSCALE" as const,
        pricingGoal: "BALANCED_REVPAR" as const,
        lastMinuteMode: "OFF" as const,
        orphanGapMode: "STRICT" as const,
        farOutMode: "STANDARD" as const,
        stayMix: "SHORT_TERM" as const,
        valueBoosters: [],
        advancedOverrides: {
          dynamicMinStayMode: "STRICT_FAR_OUT" as const,
        },
      },
    };

    // Last-minute (3d out, Friday): relaxes to 1 night
    const lastMin = calculateStayPricingWithRules("2027-06-04", "2027-06-05", baseRules);
    assert.equal(lastMin.effectiveMinNights, 1);

    // Mid-term weekend (24d out, Friday): requires 2 nights
    const midWeekend = calculateStayPricingWithRules("2027-06-25", "2027-06-26", baseRules);
    assert.equal(midWeekend.effectiveMinNights, 2);

    // Far-out (100d out, weekday): STRICT_FAR_OUT requires 3 nights
    const farOut = calculateStayPricingWithRules("2027-09-09", "2027-09-10", baseRules);
    assert.equal(farOut.effectiveMinNights, 3);
  });

  it("applies new-listing launch ramp discount for first 3 stays and gently tapers holiday shoulder nights", () => {
    const rules = {
      pricingStrategy: "AI_DYNAMIC" as const,
      baseNightlyRateCents: 10_000,
      aiSuggestedNightlyRateCents: 10_000,
      aiMinNightlyRateCents: 7_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-01",
      completedBookingsCount: 1, // New listing (< 3 stays)
      rateOverrides: [
        {
          dateRange: "[2027-07-02,2027-07-06)",
          nightlyRateCents: 20_000, // $200 July 4th spike (+100% over $100 base)
          label: "Independence Day",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 20_000,
        },
      ],
      aiPricingProfile: {
        profileVersion: 1 as const,
        propertyTier: "MIDSCALE" as const,
        pricingGoal: "BALANCED_REVPAR" as const,
        lastMinuteMode: "OFF" as const,
        orphanGapMode: "STRICT" as const,
        farOutMode: "STANDARD" as const,
        stayMix: "SHORT_TERM" as const,
        valueBoosters: [],
        advancedOverrides: {
          launchRampEnabled: true,
          launchRampDiscountPercent: 10,
        },
      },
    };

    // 2027-07-01 (Thu, night right before July 4th $200 spike):
    // Shoulder smoothing tapers $100 -> $100 + 0.30*($200-$100) = $130 (+30%), then -10% launch ramp = $117!
    const shoulder = calculateStayPricingWithRules("2027-07-01", "2027-07-02", rules);
    assert.equal(shoulder.nightBreakdowns?.[0]?.shoulderSmoothingPercent, 30);
    assert.equal(shoulder.nightBreakdowns?.[0]?.launchDiscountPercent, -10);
    assert.equal(shoulder.rawSubtotalCents, 11_700);

    // Once property reaches 3+ bookings, launch discount turns off automatically ($130)
    const established = calculateStayPricingWithRules("2027-07-01", "2027-07-02", {
      ...rules,
      completedBookingsCount: 3,
    });
    assert.equal(established.nightBreakdowns?.[0]?.launchDiscountPercent, undefined);
    assert.equal(established.rawSubtotalCents, 13_000);

    // Far-out premium must NOT double-stack on top of a short peak holiday spike (>= 1.35x base, <= 14 nights)
    const farOutHoliday = calculateStayPricingWithRules("2027-07-03", "2027-07-04", {
      ...rules,
      asOfDate: "2026-12-01", // 214 days out
      completedBookingsCount: 5,
      aiPricingProfile: {
        ...rules.aiPricingProfile,
        farOutMode: "PREMIUM",
        aiFarOutPremiumPercent: 20,
        advancedOverrides: {
          customFarOutWindowDays: 60,
          customFarOutPremiumPercent: 20,
        },
      },
    });
    assert.equal(farOutHoliday.nightBreakdowns?.[0]?.leadTimePercent, 0);
    assert.equal(farOutHoliday.rawSubtotalCents, 20_000);
  });
});
