import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { ai } from "../src/lib/vertex.js";
import {
  buildHostBaseRateAdvisory,
  clampAiBaseRateToAnchor,
  computeDeterministicBaseAnchor,
  computeSeasonallyDeindexedAdrCents,
} from "../src/services/ai-pricing-agent.service.js";
import {
  clearMarketPulseCache,
  computeNeighborhoodCompression,
  formatMarketPulsePromptBlock,
  queryCoopMarketPulse,
} from "../src/services/market-pulse.service.js";
import { env } from "../src/config/env.js";
import {
  blendMetroSeasonalityCurves,
  clearMetroSeasonalityCache,
  fetchMetroSeasonalityProfile,
} from "../src/services/metro-seasonality.service.js";
import { calculateStayPricingWithRules } from "../src/services/pricing-strategy.service.js";

describe("Deterministic AI consistency & Coop Market Pulse", () => {
  it("blends metro seasonality refreshes with EMA smoothing and caps single-refresh swings", () => {
    const previous = {
      monthlyIndices: [0.7, 0.72, 0.9, 0.95, 1.0, 1.35, 1.45, 1.05, 0.95, 1.0, 0.98, 0.95],
      dayOfWeekCurve: { 0: 2, 1: -4, 2: -4, 3: -4, 4: 3, 5: 20, 6: 22 },
    };
    // Simulate a noisy fresh LLM run trying to swing July by +0.35 and Saturday by +13%
    const noisyFresh = {
      monthlyIndices: [0.55, 0.6, 0.85, 0.95, 1.0, 1.45, 1.8, 1.1, 0.9, 0.95, 0.95, 0.9],
      dayOfWeekCurve: { 0: 10, 1: -10, 2: -4, 3: -4, 4: 10, 5: 30, 6: 35 },
    };

    const blended = blendMetroSeasonalityCurves(previous, noisyFresh, 0.7);
    assert.equal(blended.monthlyIndices.length, 12);

    // Annual mean stays tightly anchored around 1.00
    const mean = blended.monthlyIndices.reduce((a, b) => a + b, 0) / 12;
    assert.ok(Math.abs(mean - 1.0) < 0.02, `Expected mean ~1.0, got ${mean}`);

    // July cannot jump more than ~0.07 after cap + normalization (vs +0.35 raw jump)
    assert.ok(
      Math.abs(blended.monthlyIndices[6]! - previous.monthlyIndices[6]!) <= 0.08,
      `Expected smoothed July near 1.45, got ${blended.monthlyIndices[6]}`
    );
    // Saturday day-of-week shift is capped at +3% per refresh (22 -> 25, not 35)
    assert.equal(blended.dayOfWeekCurve[6], 25);
    assert.equal(blended.dayOfWeekCurve[1], -6);
  });

  it("enforces temperature: 0 on metro seasonality LLM fetches and smooths against previousProfile", async () => {
    clearMetroSeasonalityCache();
    let capturedTemp: number | undefined;
    const genMock = mock.method(ai.models, "generateContent", async (req: any) => {
      capturedTemp = req?.config?.temperature;
      return {
        text: JSON.stringify({
          marketType: "WEEKEND_GETAWAY",
          monthlyIndices: [0.7, 0.72, 0.9, 0.92, 1.0, 1.38, 1.48, 1.02, 1.0, 1.06, 1.14, 1.12],
          dayOfWeekCurve: { "0": 2, "1": -4, "2": -4, "3": -4, "4": 4, "5": 22, "6": 24 },
          summary: "Branson seasonality profile.",
        }),
      } as any;
    });

    try {
      const profile = await fetchMetroSeasonalityProfile({
        city: "Branson",
        stateProvince: "MO",
        forceFetch: true,
      });
      assert.ok(profile);
      assert.equal(capturedTemp, 0);
    } finally {
      genMock.mock.restore();
      clearMetroSeasonalityCache();
    }
  });

  it("de-indexes historical booked ADR by metro seasonality, clamps LLM drift ±15%, and emits non-destructive host advisories", () => {
    const bransonCurve = [0.7, 0.72, 0.9, 0.95, 1.0, 1.35, 1.45, 1.05, 0.95, 1.0, 1.08, 1.08];
    // 3 summer peak bookings at $130/night in July (1.45x) -> true annual base is ~$90/night
    const deindexed = computeSeasonallyDeindexedAdrCents(
      [
        { nightlyRateSnapshotCents: 13_000, stayDates: "[2026-07-03,2026-07-06)" },
        { nightlyRateSnapshotCents: 13_000, stayDates: "[2026-07-12,2026-07-15)" },
        { nightlyRateSnapshotCents: 13_000, stayDates: "[2026-07-20,2026-07-23)" },
      ],
      bransonCurve
    );
    assert.ok(deindexed !== null && deindexed >= 8_800 && deindexed <= 9_200, `Got ${deindexed}`);

    const anchor = computeDeterministicBaseAnchor({
      listingHistory: {
        completedOrConfirmedBookings12m: 4,
        averageBookedAdrCents12m: 13_000,
        deindexedBookedAdrCents12m: deindexed,
        daysSinceLastBooking: 10,
        reviewCount: 6,
        averageRating: 4.9,
      },
      marketComps: {
        compCount: 5,
        medianRateCents: 8_900,
        p25RateCents: 7_900,
        p75RateCents: 9_900,
        scopeLabel: "Branson, MO comparable listings",
      },
      structuralBaselineCents: 11_000,
    });
    assert.equal(anchor.strongAnchor, true);
    assert.equal(anchor.anchorSource, "OWN_HISTORY_AND_COMPS");
    assert.ok(anchor.anchorCents >= 8_800 && anchor.anchorCents <= 9_200);

    // If LLM tries to swing to $119 on Branson, clamp tightly to +15% above ~$89 (~$103)
    const clamped = clampAiBaseRateToAnchor({
      proposedCents: 11_900,
      anchor,
      maxDriftPercent: 15,
    });
    assert.equal(clamped.anchor.llmDriftClamped, true);
    assert.equal(clamped.anchor.rawLlmRateCents, 11_900);
    assert.ok(clamped.rateCents <= 10_500, `Expected <= $105, got ${clamped.rateCents}`);

    // Non-destructive host base advisory
    const keep = buildHostBaseRateAdvisory(8_900, 9_100);
    assert.equal(keep?.recommendation, "KEEP_CURRENT");

    const raise = buildHostBaseRateAdvisory(8_900, 10_200);
    assert.equal(raise?.recommendation, "CONSIDER_INCREASE");
    assert.equal(raise?.driftPercent, 15);
  });

  it("computes Coop Market Pulse neighborhood sell-out compression with deduplication and search surge confluence", () => {
    // 8 active peer listings in Branson
    const peers = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
    // On Jul 3–5, 7 of 8 peers (88%!) are booked (with duplicate iCal + booking block on p1 to test dedup)
    const blocks = [
      { propertyId: "p1", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p1", blockedDates: "[2027-07-03,2027-07-05)" }, // duplicate overlap on p1
      { propertyId: "p2", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p3", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p4", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p5", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p6", blockedDates: "[2027-07-03,2027-07-06)" },
      { propertyId: "p7", blockedDates: "[2027-07-03,2027-07-06)" },
      // On Jul 10, only 3 of 8 peers (38%) are booked -> zero compression
      { propertyId: "p1", blockedDates: "[2027-07-10,2027-07-11)" },
      { propertyId: "p2", blockedDates: "[2027-07-10,2027-07-11)" },
      { propertyId: "p3", blockedDates: "[2027-07-10,2027-07-11)" },
    ];

    const pulse = computeNeighborhoodCompression({
      city: "Branson",
      stateProvince: "MO",
      bedroomScope: "1–3BR neighborhood peers",
      peerPropertyIds: peers,
      peerBookedBlocks: blocks,
      searchDemandSurges: [
        {
          startDate: "2027-07-03",
          endDate: "2027-07-05",
          peakDailySearches: 12,
          baselineDailySearches: 3,
          surgeRatio: 4.0,
          suggestedLiftPercent: 25,
        },
      ],
      windowStart: "2027-07-01",
      windowEnd: "2027-07-15",
      demandSensitivity: "RECOMMENDED",
    });

    assert.equal(pulse.dailyNeighborhoodOccupancyByDate["2027-07-04"], 88);
    assert.equal(pulse.dailyNeighborhoodOccupancyByDate["2027-07-10"], 38);
    assert.equal(pulse.dailyCompressionPercentByDate["2027-07-10"], undefined);

    // Jul 3–4 has BOTH 88% occupancy (~26%) AND 4.0x search surge (+25%) + 5% confluence bonus -> ~31%
    const jul4Lift = pulse.dailyCompressionPercentByDate["2027-07-04"] ?? 0;
    assert.ok(jul4Lift >= 28 && jul4Lift <= 35, `Expected ~31% combined compression, got ${jul4Lift}%`);

    // Jul 5 has 88% occupancy alone (~26%)
    const jul5Lift = pulse.dailyCompressionPercentByDate["2027-07-05"] ?? 0;
    assert.ok(jul5Lift >= 22 && jul5Lift <= 29, `Expected ~26% occupancy compression, got ${jul5Lift}%`);

    assert.equal(pulse.compressionWindows.length, 1);
    assert.equal(pulse.compressionWindows[0]!.startDate, "2027-07-03");
    assert.equal(pulse.compressionWindows[0]!.endDate, "2027-07-06");
    assert.equal(pulse.compressionWindows[0]!.source, "COMBINED");

    const promptLines = formatMarketPulsePromptBlock(pulse);
    assert.ok(promptLines.some((l) => l.includes("88% neighborhood booked")));

    // Demand sensitivity OFF disables compression completely
    const disabled = computeNeighborhoodCompression({
      city: "Branson",
      stateProvince: "MO",
      peerPropertyIds: peers,
      peerBookedBlocks: blocks,
      windowStart: "2027-07-01",
      windowEnd: "2027-07-15",
      demandSensitivity: "OFF",
    });
    assert.deepEqual(disabled.dailyCompressionPercentByDate, {});
  });

  it("applies live Market Pulse compression in calculateStayPricingWithRules with holiday dampening and ceiling guardrails", () => {
    const stay = calculateStayPricingWithRules("2027-07-03", "2027-07-06", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 10_000,
      aiSuggestedNightlyRateCents: 10_000,
      aiMaxNightlyRateCents: 25_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-20",
      rateOverrides: [
        {
          dateRange: "[2027-07-04,2027-07-05)",
          nightlyRateCents: 20_000, // 2.0x base short peak holiday spike
          label: "July 4th",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 20_000,
        },
      ],
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "OFF",
        orphanGapMode: "STRICT",
        farOutMode: "STANDARD",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
      },
      marketCompressionPercentByDate: {
        "2027-07-03": 30, // normal night (plus shoulder smoothing) -> full +30%
        "2027-07-04": 30, // 2.0x short peak spike -> dampened to +15% ($200 * 1.15 = $230)
        "2027-07-05": 0,
      },
    });

    const jul3 = stay.nightBreakdowns![0]!;
    const jul4 = stay.nightBreakdowns![1]!;
    const jul5 = stay.nightBreakdowns![2]!;

    assert.equal(jul3.marketCompressionPercent, 30);
    assert.equal(jul4.marketCompressionPercent, 15);
    assert.equal(jul4.finalCents, 23_000);
    assert.equal(jul5.marketCompressionPercent, undefined);
  });

  it("keeps cross-host Market Pulse pooling disabled by default and enforces 50%/300% engine sanity clamps", async () => {
    assert.equal(env.ENABLE_CROSS_HOST_MARKET_PULSE, false);
    clearMarketPulseCache();
    const pulse = await queryCoopMarketPulse({
      city: "Branson",
      stateProvince: "MO",
      bedrooms: 2,
      startDate: "2027-07-01",
      endDate: "2027-07-10",
      searchDemandSurges: [
        {
          startDate: "2027-07-03",
          endDate: "2027-07-05",
          peakDailySearches: 10,
          baselineDailySearches: 2,
          surgeRatio: 5.0,
          suggestedLiftPercent: 25,
        },
      ],
    });
    // Zero cross-host peer data pooled, while anonymized search surges still work
    assert.equal(pulse.peerListingCount, 0);
    assert.equal(pulse.bedroomScope, "Search & public signals only");
    assert.equal(pulse.dailyCompressionPercentByDate["2027-07-04"], 25);

    // Engine hard sanity guardrails when floor/ceiling are null
    const extremeStay = calculateStayPricingWithRules("2027-07-01", "2027-07-03", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 10_000, // $100 base -> 50% safety floor $50, 300% safety ceiling $300
      aiSuggestedNightlyRateCents: 10_000,
      aiMinNightlyRateCents: null,
      aiMaxNightlyRateCents: null,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 0,
      asOfDate: "2027-07-01",
      rateOverrides: [
        {
          dateRange: "[2027-07-01,2027-07-02)",
          nightlyRateCents: 2_500, // Absurdly low AI override ($25) -> clamped up to $50 safety floor
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 2_500,
        },
        {
          dateRange: "[2027-07-02,2027-07-03)",
          nightlyRateCents: 60_000, // Absurdly high AI override ($600) -> clamped down to $300 safety ceiling
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 60_000,
        },
      ],
      aiPricingProfile: {
        profileVersion: 1,
        propertyTier: "MIDSCALE",
        pricingGoal: "BALANCED_REVPAR",
        lastMinuteMode: "OFF",
        orphanGapMode: "STRICT",
        farOutMode: "STANDARD",
        stayMix: "SHORT_TERM",
        valueBoosters: [],
      },
    });
    assert.equal(extremeStay.nightBreakdowns![0]!.floorClamped, true);
    assert.equal(extremeStay.nightBreakdowns![0]!.finalCents, 5_000);
    assert.equal(extremeStay.nightBreakdowns![1]!.ceilingClamped, true);
    assert.equal(extremeStay.nightBreakdowns![1]!.finalCents, 30_000);
  });
});
