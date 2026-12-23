import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { ai } from "../src/lib/vertex.js";
import {
  interpolateMonthlySeasonalityMultiplier,
  resolveSeasonAwareDayOfWeekPercent,
} from "../src/services/ai-pricing-profile.js";
import {
  clearMetroSeasonalityCache,
  fetchMetroSeasonalityProfile,
  normalizeMonthlySeasonalityCurve,
} from "../src/services/metro-seasonality.service.js";
import { calculateStayPricingWithRules } from "../src/services/pricing-strategy.service.js";
import {
  detectSearchDemandSurgesFromRanges,
  formatSearchCompressionPromptBlock,
  parseSearchDestination,
} from "../src/services/search-demand.service.js";

describe("metro-seasonality & search-demand (12-month interpolation, 7-day curve, search compression)", () => {
  it("normalizes 12-month curves around 1.00 and interpolates smoothly day-by-day including Dec/Jan wrap", () => {
    const raw = [0.9, 1.0, 1.3, 1.3, 1.1, 1.2, 1.4, 1.0, 0.8, 0.9, 1.1, 1.2];
    const norm = normalizeMonthlySeasonalityCurve(raw);
    assert.ok(norm && norm.length === 12);
    const mean = norm!.reduce((a, b) => a + b, 0) / 12;
    assert.ok(Math.abs(mean - 1.0) < 0.02, `Expected mean ~1.0, got ${mean}`);

    const curve = [0.7, 0.8, 1.0, 1.2, 1.0, 1.2, 1.4, 1.0, 0.8, 0.9, 1.1, 1.3];
    // Exact mid-month anchor on the 15th
    assert.equal(interpolateMonthlySeasonalityMultiplier("2027-07-15", curve), 1.4);
    assert.equal(interpolateMonthlySeasonalityMultiplier("2027-08-15", curve), 1.0);
    // Midpoint between Jul 15 (1.4) and Aug 15 (1.0) on Jul 30 should be ~1.21
    const lateJul = interpolateMonthlySeasonalityMultiplier("2027-07-30", curve)!;
    assert.ok(lateJul > 1.15 && lateJul < 1.26, `Expected ~1.21, got ${lateJul}`);
    // Dec 15 (1.3) -> Jan 15 (0.7) wraparound on Dec 31 should be ~0.99
    const nyeWrap = interpolateMonthlySeasonalityMultiplier("2027-12-31", curve)!;
    assert.ok(nyeWrap > 0.92 && nyeWrap < 1.08, `Expected ~0.99, got ${nyeWrap}`);
  });

  it("applies season-aware 7-day curve and lets short holiday spikes override the interpolated monthly curve", () => {
    const dowCurve = { 0: 4, 1: -3, 2: -4, 3: -4, 4: 3, 5: 20, 6: 22 };
    // Peak season (>= 1.15x) dampens +20% Friday -> ~+16%
    const peakFri = resolveSeasonAwareDayOfWeekPercent({
      dayOfWeek: 5,
      seasonalMultiplier: 1.3,
      aiDayOfWeekCurve: dowCurve,
    });
    assert.equal(peakFri, 16);
    // Slow off-season (<= 0.85x) amplifies +20% Friday -> +25%
    const lowFri = resolveSeasonAwareDayOfWeekPercent({
      dayOfWeek: 5,
      seasonalMultiplier: 0.75,
      aiDayOfWeekCurve: dowCurve,
    });
    assert.equal(lowFri, 25);

    const monthlyCurve = [0.75, 0.8, 1.0, 1.05, 1.0, 1.25, 1.35, 1.0, 0.85, 0.95, 1.05, 1.15];
    const stay = calculateStayPricingWithRules("2027-07-01", "2027-07-04", {
      pricingStrategy: "AI_DYNAMIC",
      baseNightlyRateCents: 10_000,
      aiSuggestedNightlyRateCents: 10_000,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 500,
      asOfDate: "2027-06-20",
      rateOverrides: [
        {
          dateRange: "[2027-07-02,2027-07-06)",
          nightlyRateCents: 22_000,
          label: "Independence Day",
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 22_000,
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
        aiMonthlySeasonalityCurve: monthlyCurve,
        aiDayOfWeekCurve: dowCurve,
      },
    });

    // Jul 1 (Thu, interpolated ~1.30x + Thu dow +2% + shoulder smoothing toward Jul 2 $220)
    assert.ok(stay.nightBreakdowns![0]!.finalCents > 13_000 && stay.nightBreakdowns![0]!.finalCents < 22_000);
    // Jul 2 & Jul 3 (short holiday spike $220 overrides monthly curve cleanly)
    assert.equal(stay.nightBreakdowns![1]!.finalCents, 22_000);
    assert.equal(stay.nightBreakdowns![2]!.finalCents, 22_000);
  });

  it("caches grounded metro seasonality curves per city/state for 30 days", async () => {
    clearMetroSeasonalityCache();
    let calls = 0;
    const genMock = mock.method(ai.models, "generateContent", async () => {
      calls += 1;
      return {
        text: JSON.stringify({
          marketType: "WEEKEND_GETAWAY",
          monthlyIndices: [0.7, 0.72, 0.9, 0.92, 1.0, 1.38, 1.48, 1.02, 1.0, 1.06, 1.14, 1.12],
          dayOfWeekCurve: { "0": 2, "1": -4, "2": -4, "3": -4, "4": 4, "5": 22, "6": 24 },
          summary: "Branson peaks in June-July and Nov-Dec holiday shows.",
        }),
      } as any;
    });

    try {
      const first = await fetchMetroSeasonalityProfile({
        city: "Branson",
        stateProvince: "MO",
        forceFetch: true,
      });
      assert.ok(first);
      assert.equal(first!.monthlyIndices.length, 12);
      assert.equal(first!.dayOfWeekCurve[6], 24);
      assert.equal(calls, 1);

      const second = await fetchMetroSeasonalityProfile({
        city: "branson",
        stateProvince: "mo",
        forceFetch: true,
      });
      assert.ok(second);
      assert.equal(calls, 1); // 30-day cache hit
    } finally {
      genMock.mock.restore();
      clearMetroSeasonalityCache();
    }
  });

  it("parses search destinations and detects real-time guest search demand surges", () => {
    assert.deepEqual(
      parseSearchDestination({ formattedAddress: "2546 Renshaw St, Kissimmee, FL 34747, USA" }),
      { city: "Kissimmee", stateProvince: "FL" }
    );
    assert.deepEqual(parseSearchDestination({ locationText: "Branson, MO" }), {
      city: "Branson",
      stateProvince: "MO",
    });

    // Baseline: ~2 searches/night across 15 days + a 7-search spike on Jul 2-5 (~3.5x baseline!)
    const ranges: string[] = [];
    for (let d = 1; d <= 15; d++) {
      const dd = String(d).padStart(2, "0");
      const next = String(d + 1).padStart(2, "0");
      ranges.push(`[2027-07-${dd},2027-07-${next})`, `[2027-07-${dd},2027-07-${next})`);
    }
    for (let k = 0; k < 6; k++) {
      ranges.push("[2027-07-02,2027-07-05)");
    }

    const surges = detectSearchDemandSurgesFromRanges({
      stayDateRanges: ranges,
      windowStart: "2027-07-01",
      windowEnd: "2027-07-31",
    });

    assert.equal(surges.length, 1);
    assert.equal(surges[0]!.startDate, "2027-07-02");
    assert.equal(surges[0]!.endDate, "2027-07-05");
    assert.ok(surges[0]!.surgeRatio >= 3.0);
    assert.ok(surges[0]!.suggestedLiftPercent >= 15);

    const promptLines = formatSearchCompressionPromptBlock(surges);
    assert.ok(promptLines.some((l) => l.includes("2027-07-02 to 2027-07-05")));
  });
});
