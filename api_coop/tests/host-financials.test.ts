import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBookingsLedgerCsv,
  buildHostFinancialReport,
  buildMonthlyOccupancyCsv,
  buildTaxSummaryCsv,
  calculateBookingTaxLineItems,
  escapeCsvCell,
  formatTaxRuleRateLabel,
} from "../src/services/host-financials.service.js";

describe("host-financials.service", () => {
  it("calculates percentage, flat-per-night, and flat-per-stay local tax line items accurately", () => {
    const result = calculateBookingTaxLineItems({
      accommodationSubtotalCents: 60_000, // $600 for 3 nights
      cleaningFeeCents: 10_000, // $100
      nights: 3,
      taxRules: [
        {
          id: "r1",
          name: "State Lodging Tax",
          taxType: "PERCENTAGE",
          rateBasisPoints: 650, // 6.5% on $700 = $45.50
          flatAmountCents: 0,
          appliesToCleaningFee: true,
          isActive: true,
        },
        {
          id: "r2",
          name: "County Room Tax",
          taxType: "PERCENTAGE",
          rateBasisPoints: 300, // 3% on $600 only = $18.00
          flatAmountCents: 0,
          appliesToCleaningFee: false,
          isActive: true,
        },
        {
          id: "r3",
          name: "City Nightly Fee",
          taxType: "FLAT_PER_NIGHT",
          rateBasisPoints: 0,
          flatAmountCents: 500, // $5 * 3 = $15.00
          appliesToCleaningFee: false,
          isActive: true,
        },
        {
          id: "r4",
          name: "Resort Stay Assessment",
          taxType: "FLAT_PER_STAY",
          rateBasisPoints: 0,
          flatAmountCents: 1200, // $12.00 flat
          appliesToCleaningFee: false,
          isActive: true,
        },
        {
          id: "r5",
          name: "Paused Tax",
          taxType: "PERCENTAGE",
          rateBasisPoints: 1000,
          flatAmountCents: 0,
          appliesToCleaningFee: true,
          isActive: false,
        },
      ],
    });

    assert.equal(result.lineItems.length, 4);
    assert.equal(result.lineItems[0]?.amountCents, 4550);
    assert.equal(result.lineItems[1]?.amountCents, 1800);
    assert.equal(result.lineItems[2]?.amountCents, 1500);
    assert.equal(result.lineItems[3]?.amountCents, 1200);
    assert.equal(result.taxTotalCents, 4550 + 1800 + 1500 + 1200);

    assert.equal(
      formatTaxRuleRateLabel({ taxType: "PERCENTAGE", rateBasisPoints: 650, flatAmountCents: 0 }),
      "6.5%"
    );
    assert.equal(
      formatTaxRuleRateLabel({
        taxType: "FLAT_PER_NIGHT",
        rateBasisPoints: 0,
        flatAmountCents: 500,
      }),
      "$5.00/night"
    );
    assert.equal(
      formatTaxRuleRateLabel({
        taxType: "FLAT_PER_STAY",
        rateBasisPoints: 0,
        flatAmountCents: 1200,
      }),
      "$12.00/stay"
    );
  });

  it("computes earnings, exact night-overlap occupancy %, ADR, RevPAR, monthly buckets, and itemized tax summary", () => {
    const prop1 = {
      id: "p1",
      title: "Red Rock Retreat",
      city: "Sedona",
      stateProvince: "AZ",
      status: "ACTIVE",
    };

    // 10-day window: 2026-07-01 to 2026-07-10 inclusive = 10 available nights
    const report = buildHostFinancialReport({
      startDate: "2026-07-01",
      endDate: "2026-07-10",
      properties: [prop1],
      bookings: [
        {
          id: "b1",
          propertyId: "p1",
          propertyTitle: "Red Rock Retreat",
          propertyCity: "Sedona",
          propertyState: "AZ",
          guestName: "Alex R.",
          checkIn: "2026-07-02",
          checkOut: "2026-07-06", // 4 nights
          guestCount: 2,
          status: "COMPLETED",
          payoutStatus: "PAID",
          payoutAt: "2026-07-03T12:00:00.000Z",
          nightlyRateSnapshotCents: 20_000,
          cleaningFeeSnapshotCents: 10_000,
          serviceFeeCents: 4000,
          taxTotalCents: 5850, // 6.5% of $900
          taxLineItemsSnapshot: [
            {
              ruleId: "r1",
              name: "Arizona Lodging Tax",
              taxType: "PERCENTAGE",
              rateBasisPoints: 650,
              flatAmountCents: 0,
              amountCents: 5850,
            },
          ],
          totalAmountCents: 80_000 + 10_000 + 4000 + 5850,
          createdAt: "2026-06-15T10:00:00.000Z",
        },
        {
          id: "b2",
          propertyId: "p1",
          propertyTitle: "Red Rock Retreat",
          propertyCity: "Sedona",
          propertyState: "AZ",
          guestName: "Sam T.",
          checkIn: "2026-07-08",
          checkOut: "2026-07-10", // 2 nights
          guestCount: 2,
          status: "CONFIRMED",
          payoutStatus: "HELD",
          payoutAt: null,
          nightlyRateSnapshotCents: 25_000,
          cleaningFeeSnapshotCents: 10_000,
          serviceFeeCents: 2500,
          taxTotalCents: 3900, // 6.5% of $600
          taxLineItemsSnapshot: [
            {
              ruleId: "r1",
              name: "Arizona Lodging Tax",
              taxType: "PERCENTAGE",
              rateBasisPoints: 650,
              flatAmountCents: 0,
              amountCents: 3900,
            },
          ],
          totalAmountCents: 50_000 + 10_000 + 2500 + 3900,
          createdAt: "2026-06-20T10:00:00.000Z",
        },
        {
          id: "b3",
          propertyId: "p1",
          propertyTitle: "Red Rock Retreat",
          propertyCity: "Sedona",
          propertyState: "AZ",
          guestName: "Taylor M.",
          checkIn: "2026-07-06",
          checkOut: "2026-07-08",
          guestCount: 2,
          status: "CANCELLED",
          payoutStatus: "REFUNDED",
          payoutAt: null,
          nightlyRateSnapshotCents: 20_000,
          cleaningFeeSnapshotCents: 10_000,
          serviceFeeCents: 2000,
          taxTotalCents: 0,
          taxLineItemsSnapshot: [],
          totalAmountCents: 52_000,
          createdAt: "2026-06-21T10:00:00.000Z",
        },
      ],
    });

    assert.equal(report.summary.confirmedBookingsCount, 2);
    assert.equal(report.summary.cancelledBookingsCount, 1);
    assert.equal(report.summary.bookedNights, 6);
    assert.equal(report.summary.availableNights, 10);
    assert.equal(report.summary.occupancyPercent, 60.0);
    assert.equal(report.summary.accommodationRevenueCents, 130_000);
    assert.equal(report.summary.cleaningFeeRevenueCents, 20_000);
    assert.equal(report.summary.netHostEarningsExclTaxCents, 150_000);
    assert.equal(report.summary.taxCollectedCents, 9750);
    assert.equal(report.summary.totalHostPayoutInclTaxCents, 159_750);
    assert.equal(report.summary.payoutPaidCents, 95_850);
    assert.equal(report.summary.payoutHeldCents, 63_900);
    assert.equal(report.summary.adrCents, Math.round(130_000 / 6));
    assert.equal(report.summary.revParCents, Math.round(130_000 / 10));

    assert.equal(report.monthly.length, 1);
    assert.equal(report.monthly[0]?.month, "2026-07");
    assert.equal(report.monthly[0]?.occupancyPercent, 60.0);

    assert.equal(report.taxSummary.length, 1);
    assert.equal(report.taxSummary[0]?.taxName, "Arizona Lodging Tax");
    assert.equal(report.taxSummary[0]?.bookingsCount, 2);
    assert.equal(report.taxSummary[0]?.totalTaxCents, 9750);
    assert.equal(report.taxSummary[0]?.taxableRevenueCents, 150_000);
  });

  it("neutralizes spreadsheet formula injection and formats RFC 4180 CSV reports", () => {
    assert.equal(escapeCsvCell("=SUM(A1:A10)"), "'=SUM(A1:A10)");
    assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
    assert.equal(escapeCsvCell('Sedona, "Red Rock"'), '"Sedona, ""Red Rock"""');

    const report = buildHostFinancialReport({
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      properties: [
        {
          id: "p1",
          title: "=Villa, Sunrise",
          city: "Sedona",
          stateProvince: "AZ",
          status: "ACTIVE",
        },
      ],
      bookings: [
        {
          id: "b1",
          propertyId: "p1",
          propertyTitle: "=Villa, Sunrise",
          propertyCity: "Sedona",
          propertyState: "AZ",
          guestName: "@Guest",
          checkIn: "2026-08-05",
          checkOut: "2026-08-07",
          guestCount: 2,
          status: "CONFIRMED",
          payoutStatus: "PAID",
          payoutAt: "2026-08-06T00:00:00.000Z",
          nightlyRateSnapshotCents: 15_000,
          cleaningFeeSnapshotCents: 5000,
          serviceFeeCents: 1500,
          taxTotalCents: 2100,
          taxLineItemsSnapshot: [
            {
              ruleId: "r1",
              name: "State Tax",
              taxType: "PERCENTAGE",
              rateBasisPoints: 600,
              flatAmountCents: 0,
              amountCents: 2100,
            },
          ],
          totalAmountCents: 38_600,
          createdAt: "2026-07-01T00:00:00.000Z",
        },
      ],
    });

    const ledgerCsv = buildBookingsLedgerCsv(report);
    assert.match(ledgerCsv, /Booking ID,Check-In,Check-Out/);
    assert.match(ledgerCsv, /"'=Villa, Sunrise"/);
    assert.match(ledgerCsv, /'@Guest/);
    assert.match(ledgerCsv, /State Tax \(6%\): \$21\.00/);

    const taxCsv = buildTaxSummaryCsv(report);
    assert.match(taxCsv, /Tax Line Item,Tax Type,Rate/);
    assert.match(taxCsv, /State Tax,PERCENTAGE,6%,1,350\.00,21\.00/);

    const monthlyCsv = buildMonthlyOccupancyCsv(report);
    assert.match(monthlyCsv, /Month,Bookings,Booked Nights,Available Nights,Occupancy \(%\)/);
    assert.match(monthlyCsv, /2026-08,1,2,31,6\.5/);
  });

  it("subtracts deduplicated owner/maintenance blocks from sellable nights and compares AI_DYNAMIC vs MANUAL RevPAR", () => {
    const report = buildHostFinancialReport({
      startDate: "2026-09-01",
      endDate: "2026-09-10", // 10 calendar days
      properties: [
        {
          id: "p_ai",
          title: "AI Condo",
          city: "Branson",
          stateProvince: "MO",
          status: "ACTIVE",
          pricingStrategy: "AI_DYNAMIC",
        },
        {
          id: "p_man",
          title: "Manual Condo",
          city: "Branson",
          stateProvince: "MO",
          status: "ACTIVE",
          pricingStrategy: "FIXED_BASE",
        },
      ],
      nonSellableBlocks: [
        // 2 owner-blocked nights on p_ai (Sep 1-3) + 1 overlapping maintenance night (Sep 2-3) -> 2 unique blocked nights -> 8 sellable nights
        { propertyId: "p_ai", startDate: "2026-09-01", endDate: "2026-09-03", reason: "OWNER_BLOCK" },
        { propertyId: "p_ai", startDate: "2026-09-02", endDate: "2026-09-03", reason: "MAINTENANCE" },
      ],
      bookings: [
        {
          id: "b_ai",
          propertyId: "p_ai",
          propertyTitle: "AI Condo",
          propertyCity: "Branson",
          propertyState: "MO",
          guestName: "Alex K.",
          checkIn: "2026-09-04",
          checkOut: "2026-09-08", // 4 nights @ $150 = $600
          guestCount: 2,
          status: "CONFIRMED",
          payoutStatus: "PAID",
          payoutAt: "2026-09-05T00:00:00.000Z",
          nightlyRateSnapshotCents: 15_000,
          pricingStrategySnapshot: "AI_DYNAMIC",
          cleaningFeeSnapshotCents: 5_000,
          serviceFeeCents: 3_000,
          taxTotalCents: 0,
          taxLineItemsSnapshot: [],
          totalAmountCents: 68_000,
          createdAt: "2026-08-20T00:00:00.000Z",
        },
        {
          id: "b_man",
          propertyId: "p_man",
          propertyTitle: "Manual Condo",
          propertyCity: "Branson",
          propertyState: "MO",
          guestName: "Sam R.",
          checkIn: "2026-09-04",
          checkOut: "2026-09-08", // 4 nights @ $120 = $480
          guestCount: 2,
          status: "CONFIRMED",
          payoutStatus: "PAID",
          payoutAt: "2026-09-05T00:00:00.000Z",
          nightlyRateSnapshotCents: 12_000,
          pricingStrategySnapshot: "FIXED_BASE",
          cleaningFeeSnapshotCents: 5_000,
          serviceFeeCents: 2_400,
          taxTotalCents: 0,
          taxLineItemsSnapshot: [],
          totalAmountCents: 55_400,
          createdAt: "2026-08-20T00:00:00.000Z",
        },
      ],
    });

    // Total sellable nights = (10 - 2) + 10 = 18
    assert.equal(report.summary.blockedNights, 2);
    assert.equal(report.summary.availableNights, 18);
    assert.equal(report.summary.bookedNights, 8);

    const aiBucket = report.byPricingStrategy?.find((s) => s.strategyGroup === "AI_DYNAMIC");
    const manBucket = report.byPricingStrategy?.find((s) => s.strategyGroup === "MANUAL");
    assert.ok(aiBucket && manBucket);
    // AI: 4 booked / 8 sellable = 50% occ, ADR $150, RevPAR $600 / 8 = $75
    assert.equal(aiBucket!.availableNights, 8);
    assert.equal(aiBucket!.occupancyPercent, 50.0);
    assert.equal(aiBucket!.adrCents, 15_000);
    assert.equal(aiBucket!.revParCents, 7_500);
    // Manual: 4 booked / 10 sellable = 40% occ, ADR $120, RevPAR $480 / 10 = $48
    assert.equal(manBucket!.availableNights, 10);
    assert.equal(manBucket!.occupancyPercent, 40.0);
    assert.equal(manBucket!.adrCents, 12_000);
    assert.equal(manBucket!.revParCents, 4_800);
  });
});
