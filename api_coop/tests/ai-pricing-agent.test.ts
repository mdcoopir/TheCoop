import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db/index.js";
import { ai } from "../src/lib/vertex.js";
import { chainQuery } from "./helpers/drizzle-mock.js";
import {
  estimateAttributeBaselineCents,
  estimateRecommendedFeesCents,
  estimateSeasonMultiplier,
  runAiPricingAgentEstimate,
  runAiSeasonPricingAgent,
} from "../src/services/ai-pricing-agent.service.js";

describe("ai-pricing-agent.service (PriceLabs-style Hyper-Local Pricing)", () => {
  it("calibrates condo baselines realistically without inflating for standard amenities", () => {
    const baseline = estimateAttributeBaselineCents(
      {
        title: "Pointe Royale Golf Condo #13",
        propertyType: "condo",
        addressLine1: "257 Clubhouse Dr",
        city: "Branson",
        stateProvince: "MO",
        postalCode: "65616",
        bedrooms: 2,
        bathrooms: 2,
        maxGuests: 6,
        amenities: [
          "wifi",
          "pool",
          "hot_tub",
          "kitchen",
          "free_parking",
          "ac",
          "washer_dryer",
          "workspace",
        ],
      },
      {
        compCount: 0,
        medianRateCents: null,
        p25RateCents: null,
        p75RateCents: null,
        scopeLabel: "Branson, MO",
      }
    );

    assert.ok(baseline >= 12_000 && baseline <= 18_000, `Expected $120-$180, got ${baseline}`);
  });

  it("applies real off-season discounts in slow months and measured multipliers in peak seasons", () => {
    const bransonJan = estimateSeasonMultiplier("2027-01-10", "2027-02-20", "Winter", "MO");
    assert.equal(bransonJan.demandLevel, "LOW");
    assert.ok(bransonJan.multiplier < 0.85);

    const bransonSummer = estimateSeasonMultiplier("2027-06-15", "2027-08-15", "Summer", "MO");
    assert.equal(bransonSummer.demandLevel, "HIGH");
    assert.ok(bransonSummer.multiplier >= 1.1 && bransonSummer.multiplier <= 1.25);

    const coloradoSki = estimateSeasonMultiplier("2027-01-15", "2027-03-15", "Ski Season", "CO");
    assert.equal(coloradoSki.demandLevel, "PEAK");
    assert.ok(coloradoSki.multiplier >= 1.2 && coloradoSki.multiplier <= 1.35);
  });

  it("pins exact street address, returns Conservative/Market/Premium tiers, anchors seasons to Host Base, and enforces Minimum Acceptable Price", async () => {
    const selectMock = mock.method(db, "select", () => chainQuery([]));
    const capturedRequests: any[] = [];
    let callIndex = 0;

    const genMock = mock.method(ai.models, "generateContent", async (req: any) => {
      capturedRequests.push(req);
      callIndex += 1;

      if (callIndex === 1) {
        return {
          text: JSON.stringify({
            conservativeRateCents: 9_200,
            aiSuggestedNightlyRateCents: 11_200,
            premiumRateCents: 13_200,
            recommendedMinRateCents: 7_500,
            recommendedWeekendNightlyRateCents: 12_900,
            recommendedMinNights: 2,
            recommendedMaxNights: 30,
            recommendedWeeklyDiscountPercent: 10,
            recommendedMonthlyDiscountPercent: 22,
            marketAdrCents: 11_500,
            estimatedOccupancyPercent: 54,
            lastMinuteDiscountPercent: 15,
            farOutPremiumPercent: 8,
            rationale: "Pointe Royale Golf Resort 1BR condo comps average $115/nt at 54% occupancy.",
            seasonalSuggestions: [
              {
                label: "Winter Low Season",
                startDate: "2027-01-06",
                endDate: "2027-02-28",
                aiSuggestedRateCents: 8_400,
                minNights: 2,
                demandLevel: "LOW",
                demandIndex: 0.75,
                rationale: "Slow winter season in Branson.",
              },
              {
                label: "Summer Lake Peak",
                startDate: "2027-06-15",
                endDate: "2027-08-15",
                aiSuggestedRateCents: 14_000,
                minNights: 3,
                demandLevel: "PEAK",
                demandIndex: 1.25,
                rationale: "Peak family summer demand near Table Rock Lake.",
              },
            ],
          }),
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: "https://example.com/1" } },
                  { web: { uri: "https://example.com/2" } },
                  { web: { uri: "https://example.com/3" } },
                ],
              },
            },
          ],
        } as any;
      }

      if (callIndex === 2) {
        // Winter Low Season: 0.75x of $89 = $67 -> must clamp up to minAcceptableRateCents ($75)
        return {
          text: JSON.stringify({
            aiSuggestedRateCents: 6_700,
            marketAdrCents: 11_500,
            estimatedOccupancyPercent: 24,
            demandIndex: 0.75,
            recommendedMinNights: 1,
            demandLevel: "LOW",
            rationale: "January-February low season in Pointe Royale, Branson.",
          }),
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [{ web: { uri: "https://example.com/winter" } }],
              },
            },
          ],
        } as any;
      }

      // Summer Peak Season: 1.25x of $89 = $111 (above $75 floor, anchored to $89 base)
      return {
        text: JSON.stringify({
          aiSuggestedRateCents: 14_500, // Even if Gemini returns unanchored market rate, demandIndex anchors to $89 * 1.25 = $111
          marketAdrCents: 13_500,
          estimatedOccupancyPercent: 71,
          demandIndex: 1.25,
          recommendedMinNights: 3,
          demandLevel: "HIGH",
          rationale: "Peak summer demand in Pointe Royale near Table Rock Lake.",
        }),
        candidates: [
          {
            groundingMetadata: {
              groundingChunks: [{ web: { uri: "https://example.com/summer" } }],
            },
          },
        ],
      } as any;
    });

    try {
      const propInput = {
        title: "Pointe Royale 1BR Golf Condo",
        propertyType: "condo",
        addressLine1: "257 Clubhouse Dr",
        city: "Branson",
        stateProvince: "MO",
        postalCode: "65616",
        bedrooms: 1,
        bathrooms: 1,
        maxGuests: 4,
        amenities: ["wifi", "pool", "kitchen", "ac"],
        currentBaseRateCents: 8_900,
        minAcceptableRateCents: 7_500,
      };

      const baseEstimate = await runAiPricingAgentEstimate(propInput);
      assert.equal(baseEstimate.extractionMode, "AI");
      assert.equal(baseEstimate.aiSuggestedNightlyRateCents, 11_200);
      assert.deepEqual(baseEstimate.positioningTiers, {
        conservativeRateCents: 9_200,
        marketRateCents: 11_200,
        premiumRateCents: 13_200,
      });
      assert.equal(baseEstimate.webGrounded, true);
      assert.equal(baseEstimate.groundingSourceCount, 3);
      assert.equal(baseEstimate.confidence, "HIGH");
      assert.ok(String(capturedRequests[0]?.contents).includes("257 Clubhouse Dr, Branson, MO 65616"));

      // Winter Low: $89 * 0.75 = $67 -> clamped to $75 minimum acceptable price
      const winterSeason = await runAiSeasonPricingAgent(propInput, {
        label: "Winter Low Season",
        startDate: "2027-01-06",
        endDate: "2027-02-28",
      });
      assert.equal(winterSeason.extractionMode, "AI");
      assert.equal(winterSeason.rawAiRateCents, 6_700);
      assert.equal(winterSeason.aiSuggestedRateCents, 7_500);
      assert.equal(winterSeason.floorApplied, true);
      assert.equal(winterSeason.anchoredToBaseRateCents, 8_900);
      assert.equal(winterSeason.demandIndex, 0.75);

      // Summer Peak: $89 * 1.25 = $111 (anchored to host's $89 base, above $75 floor)
      const summerSeason = await runAiSeasonPricingAgent(propInput, {
        label: "Peak Summer",
        startDate: "2027-06-15",
        endDate: "2027-08-15",
      });
      assert.equal(summerSeason.extractionMode, "AI");
      assert.equal(summerSeason.aiSuggestedRateCents, 11_100);
      assert.equal(summerSeason.floorApplied, false);
      assert.equal(summerSeason.anchoredToBaseRateCents, 8_900);
      assert.equal(summerSeason.demandIndex, 1.25);

      // All 3 calls used Google Search grounding and pinned the exact address
      assert.equal(capturedRequests.length, 3);
      for (const req of capturedRequests) {
        assert.deepEqual(req?.config?.tools, [{ googleSearch: {} }]);
        assert.ok(String(req?.contents).includes("257 Clubhouse Dr"));
      }
    } finally {
      genMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("incorporates Q1-Q5 AiPricingProfile tiers, boosters, goals, and advanced overrides into baselines and Gemini prompts", async () => {
    const emptyComps = {
      compCount: 0,
      medianRateCents: null,
      p25RateCents: null,
      p75RateCents: null,
      scopeLabel: "Sedona, AZ",
    };

    const budgetBase = estimateAttributeBaselineCents(
      {
        title: "Sedona Retreat",
        propertyType: "entire_home",
        city: "Sedona",
        stateProvince: "AZ",
        bedrooms: 2,
        bathrooms: 2,
        maxGuests: 6,
        amenities: ["wifi", "kitchen"],
        aiPricingProfile: {
          profileVersion: 1,
          propertyTier: "BUDGET",
          pricingGoal: "MAX_OCCUPANCY",
          lastMinuteMode: "AGGRESSIVE",
          orphanGapMode: "AUTO_FILL",
          farOutMode: "STANDARD",
          stayMix: "SHORT_TERM",
          valueBoosters: [],
        },
      },
      emptyComps
    );

    const luxuryBase = estimateAttributeBaselineCents(
      {
        title: "Sedona Retreat",
        propertyType: "entire_home",
        city: "Sedona",
        stateProvince: "AZ",
        bedrooms: 2,
        bathrooms: 2,
        maxGuests: 6,
        amenities: ["wifi", "kitchen"],
        aiPricingProfile: {
          profileVersion: 1,
          propertyTier: "LUXURY",
          pricingGoal: "PROTECT_RATE",
          lastMinuteMode: "GENTLE",
          orphanGapMode: "STRICT",
          farOutMode: "PREMIUM",
          stayMix: "MID_TERM",
          valueBoosters: ["private_pool", "panoramic_view", "newly_remodeled"],
        },
      },
      emptyComps
    );

    assert.ok(
      luxuryBase > budgetBase * 1.5,
      `Expected Luxury+ProtectRate+Boosters (${luxuryBase}) to exceed Budget+MaxOccupancy (${budgetBase})`
    );

    const selectMock = mock.method(db, "select", () => chainQuery([]));
    const capturedPrompts: string[] = [];
    const genMock = mock.method(ai.models, "generateContent", async (req: any) => {
      capturedPrompts.push(String(req?.contents ?? ""));
      return {
        text: JSON.stringify({
          conservativeRateCents: 22_000,
          aiSuggestedNightlyRateCents: 28_400, // Should round to $279 under PSYCHOLOGICAL_99
          premiumRateCents: 33_000,
          recommendedMinRateCents: 19_000,
          recommendedWeekendNightlyRateCents: 32_000,
          recommendedMinNights: 3,
          recommendedMaxNights: 60,
          recommendedWeeklyDiscountPercent: 14,
          recommendedMonthlyDiscountPercent: 28,
          marketAdrCents: 26_000,
          estimatedOccupancyPercent: 56,
          lastMinuteDiscountPercent: 10,
          farOutPremiumPercent: 12,
          rationale: "Upscale remodeled home with private pool near Sedona trails.",
          seasonalSuggestions: [],
        }),
      } as any;
    });

    try {
      const est = await runAiPricingAgentEstimate({
        title: "Red Rock View Villa",
        propertyType: "entire_home",
        addressLine1: "100 Red Rock Loop",
        city: "Sedona",
        stateProvince: "AZ",
        bedrooms: 3,
        bathrooms: 2.5,
        maxGuests: 8,
        amenities: ["wifi", "pool"],
        aiPricingProfile: {
          profileVersion: 1,
          propertyTier: "UPSCALE",
          pricingGoal: "PROTECT_RATE",
          lastMinuteMode: "GENTLE",
          orphanGapMode: "AUTO_FILL",
          farOutMode: "PREMIUM",
          stayMix: "FLEXIBLE",
          valueBoosters: ["private_pool", "panoramic_view"],
          advancedOverrides: {
            seasonalitySensitivity: "AGGRESSIVE",
            priceRounding: "PSYCHOLOGICAL_99",
            localContextNote: "Panoramic red rock views; HOA requires 2-night minimum.",
          },
        },
      });

      assert.equal(est.extractionMode, "AI");
      // 28400 -> nearest $10 is $280 -> minus $1 = $279 (27900)
      assert.equal(est.aiSuggestedNightlyRateCents, 27_900);
      assert.ok(capturedPrompts[0]?.includes("Upscale / Renovated tier"));
      assert.ok(capturedPrompts[0]?.includes("Protect Nightly Rate"));
      assert.ok(capturedPrompts[0]?.includes("Private Pool, Panoramic View"));
      assert.ok(capturedPrompts[0]?.includes("Seasonality Swing Preference: AGGRESSIVE"));
      assert.ok(capturedPrompts[0]?.includes("HOA requires 2-night minimum"));
      assert.ok(est.recommendedCleaningFeeCents >= 10_000 && est.recommendedCleaningFeeCents <= 30_000);
      assert.ok(est.recommendedSecurityDepositCents >= 25_000 && est.recommendedSecurityDepositCents <= 100_000);

      // Direct check on deterministic fee calibration across property sizes
      const condoFees = estimateRecommendedFeesCents(
        {
          propertyType: "condo",
          city: "Branson",
          stateProvince: "MO",
          bedrooms: 1,
          bathrooms: 1,
          maxGuests: 4,
          amenities: ["wifi"],
        },
        8_900
      );
      const villaFees = estimateRecommendedFeesCents(
        {
          propertyType: "villa",
          city: "Kissimmee",
          stateProvince: "FL",
          bedrooms: 4,
          bathrooms: 3,
          maxGuests: 10,
          amenities: ["wifi", "pet_friendly"],
          aiPricingProfile: {
            profileVersion: 1,
            propertyTier: "LUXURY",
            pricingGoal: "PROTECT_RATE",
            lastMinuteMode: "GENTLE",
            orphanGapMode: "STRICT",
            farOutMode: "PREMIUM",
            stayMix: "SHORT_TERM",
            valueBoosters: ["private_pool"],
          },
        },
        32_000
      );
      assert.equal(condoFees.cleaningFeeCents, 8_500);
      assert.equal(condoFees.securityDepositCents, 15_000);
      assert.ok(villaFees.cleaningFeeCents > condoFees.cleaningFeeCents * 2);
      assert.ok(villaFees.securityDepositCents > condoFees.securityDepositCents * 3);
    } finally {
      genMock.mock.restore();
      selectMock.mock.restore();
    }
  });
});
