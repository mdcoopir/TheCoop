import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db/index.js";
import { ai } from "../src/lib/vertex.js";
import { chainQuery } from "./helpers/drizzle-mock.js";
import {
  formatAdjustmentLabel,
  isSeasonalAiRefreshDue,
  refreshDueAiSeasonalRates,
  rollWindowForwardToUpcomingYear,
  shiftIsoDateByYears,
} from "../src/services/ai-seasonal-refresh.service.js";

describe("ai-seasonal-refresh.service", () => {
  it("rolls past recurring seasonal windows forward year-to-year and clamps leap-day Feb 29 safely", () => {
    assert.equal(shiftIsoDateByYears("2028-02-29", 1), "2029-02-28");
    assert.equal(shiftIsoDateByYears("2026-06-15", 1), "2027-06-15");

    const rolled = rollWindowForwardToUpcomingYear("2026-06-15", "2026-08-15", "2026-09-01");
    assert.equal(rolled.yearsAdded, 1);
    assert.equal(rolled.startDate, "2027-06-15");
    assert.equal(rolled.endDate, "2027-08-15");
  });

  it("triggers season-start AI refresh within lead window and skips already-refreshed seasons", () => {
    // 5 days before season starts (within 7-day lead window) -> due
    assert.equal(
      isSeasonalAiRefreshDue({
        startDate: "2027-06-15",
        endDate: "2027-08-15",
        todayIso: "2027-06-10",
        aiRefreshedForStartDate: null,
        leadDays: 7,
      }),
      true
    );

    // Already refreshed for this exact start date -> skipped (no duplicate spam)
    assert.equal(
      isSeasonalAiRefreshDue({
        startDate: "2027-06-15",
        endDate: "2027-08-15",
        todayIso: "2027-06-12",
        aiRefreshedForStartDate: "2027-06-15",
        leadDays: 7,
      }),
      false
    );

    // 30 days away -> not due yet
    assert.equal(
      isSeasonalAiRefreshDue({
        startDate: "2027-06-15",
        endDate: "2027-08-15",
        todayIso: "2027-05-15",
        aiRefreshedForStartDate: null,
        leadDays: 7,
      }),
      false
    );

    assert.equal(formatAdjustmentLabel("DOLLARS", 2500), "+$25");
    assert.equal(formatAdjustmentLabel("DOLLARS", -1500), "-$15");
    assert.equal(formatAdjustmentLabel("PERCENT", 10), "+10%");
  });

  it("re-pulls AI price at season start, applies host offset, updates override, and notifies the owner", async () => {
    let selectCalls = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCalls += 1;
      if (selectCalls === 1) {
        return chainQuery([
          {
            overrideId: "11111111-1111-4111-8111-111111111111",
            propertyId: "22222222-2222-4222-8222-222222222222",
            dateRange: "[2027-06-15,2027-08-15)",
            nightlyRateCents: 24_000,
            label: "Peak Summer",
            pricingMode: "AI_ADJUSTED",
            aiSuggestedRateCents: 22_000,
            adjustmentType: "DOLLARS",
            adjustmentValue: 2000, // +$20 offset
            repeatAnnually: true,
            aiRefreshedForStartDate: null,
            propertyTitle: "Red Rock Retreat",
            propertyType: "villa",
            city: "Sedona",
            stateProvince: "AZ",
            postalCode: "86336",
            bedrooms: 3,
            bathrooms: "2.5",
            maxGuests: 6,
            amenities: ["pool", "wifi"],
            vacationExperiences: ["canyon-red-rocks"],
            baseNightlyRateCents: 25_000,
            aiMinNightlyRateCents: 15_000,
            aiMaxNightlyRateCents: 50_000,
            hostId: "33333333-3333-4333-8333-333333333333",
            hostFirstName: "Mark",
            hostEmail: "host@example.com",
            hostEmailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
            hostPhoneNumber: "+15550101234",
            hostPhoneVerifiedAt: new Date("2026-01-01T00:00:00Z"),
            hostEmailNotificationsEnabled: true,
            hostSmsNotificationsEnabled: true,
            hostTier: "PREMIUM",
            hostPremiumExpiresAt: new Date("2028-01-01T00:00:00Z"),
            hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
          },
        ]);
      }
      // queryMarketComps inside runAiSeasonPricingAgent
      return chainQuery([]);
    });

    const genMock = mock.method(ai.models, "generateContent", async () => ({
      text: JSON.stringify({
        aiSuggestedRateCents: 27_500, // Fresh AI rate $275
        recommendedMinNights: 3,
        demandLevel: "PEAK",
        rationale: "Strong summer booking pace in Sedona.",
      }),
    }) as any);

    const updatedPayloads: any[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        updatedPayloads.push(vals);
        return builder;
      };
      return builder;
    });

    try {
      const summary = await refreshDueAiSeasonalRates({
        now: new Date("2027-06-10T12:00:00Z"),
        leadDays: 7,
      });

      assert.equal(summary.checked, 1);
      assert.equal(summary.refreshed, 1);
      assert.equal(summary.notified, 1);
      assert.equal(summary.failed, 0);
      assert.equal(summary.results.length, 1);
      // Fresh AI $275 + $20 host offset = $295 (29500 cents)
      assert.equal(summary.results[0]?.newAiBaseRateCents, 27_500);
      assert.equal(summary.results[0]?.newNightlyRateCents, 29_500);
      assert.equal(summary.results[0]?.notification.sentViaEmail, true);
      assert.equal(summary.results[0]?.notification.sentViaSms, true);
      assert.equal(updatedPayloads[0]?.nightlyRateCents, 29_500);
      assert.equal(updatedPayloads[0]?.aiRefreshedForStartDate, "2027-06-15");
    } finally {
      updateMock.mock.restore();
      genMock.mock.restore();
      selectMock.mock.restore();
    }
  });
});
