import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAdmin1099Csv,
  buildAdminFinanceCsv,
  buildAdminFinanceSummary,
  buildAdminMonthlyFinanceCsv,
  buildAdminTaxJurisdictionCsv,
  buildAdminTaxSummary,
  buildAdminTreasuryCsv,
  type AdminFinanceBookingInput,
} from "../src/services/admin-finance.service.js";

const SAMPLE_BOOKINGS: AdminFinanceBookingInput[] = [
  {
    id: "bk-1",
    propertyId: "prop-1",
    propertyTitle: "Lakeview Cabin",
    propertyCity: "Branson",
    propertyState: "MO",
    hostId: "host-1",
    hostName: "Morgan Lee",
    hostEmail: "morgan@example.com",
    hostState: "MO",
    hostStripeConnectOnboarded: true,
    guestName: "Alex T.",
    checkIn: "2026-07-10",
    checkOut: "2026-07-14",
    status: "COMPLETED",
    payoutStatus: "PAID",
    totalAmountCents: 118_000, // $1,180 ($1,000 host + $100 fee + $80 tax)
    serviceFeeCents: 10_000,
    cleaningFeeSnapshotCents: 10_000,
    taxTotalCents: 8_000,
    taxLineItemsSnapshot: [
      {
        ruleId: "rule-1",
        name: "Missouri Lodging Tax",
        taxType: "PERCENTAGE",
        rateBasisPoints: 800,
        flatAmountCents: 0,
        amountCents: 8_000,
      },
    ],
    createdAt: "2026-06-15T12:00:00.000Z",
    payoutAt: "2026-07-15T12:00:00.000Z",
  },
  {
    id: "bk-2",
    propertyId: "prop-2",
    propertyTitle: "Desert Oasis",
    propertyCity: "Sedona",
    propertyState: "AZ",
    hostId: "host-2",
    hostName: "Jamie Kim",
    hostEmail: "jamie@example.com",
    hostState: "AZ",
    hostStripeConnectOnboarded: true,
    guestName: "Taylor R.",
    checkIn: "2026-08-01",
    checkOut: "2026-08-04",
    status: "CONFIRMED",
    payoutStatus: "FAILED",
    totalAmountCents: 55_000, // $550 ($500 host + $50 fee + $0 tax)
    serviceFeeCents: 5_000,
    cleaningFeeSnapshotCents: 5_000,
    taxTotalCents: 0,
    taxLineItemsSnapshot: [],
    createdAt: "2026-07-20T10:00:00.000Z",
    payoutAt: null,
  },
  {
    id: "bk-3",
    propertyId: "prop-1",
    propertyTitle: "Lakeview Cabin",
    propertyCity: "Branson",
    propertyState: "MO",
    hostId: "host-1",
    hostName: "Morgan Lee",
    hostEmail: "morgan@example.com",
    hostState: "MO",
    hostStripeConnectOnboarded: true,
    guestName: "Chris P.",
    checkIn: "2026-07-20",
    checkOut: "2026-07-22",
    status: "CANCELLED",
    payoutStatus: "REFUNDED",
    totalAmountCents: 30_000,
    serviceFeeCents: 3_000,
    cleaningFeeSnapshotCents: 5_000,
    taxTotalCents: 2_000,
    taxLineItemsSnapshot: [],
    createdAt: "2026-07-01T08:00:00.000Z",
    payoutAt: null,
  },
];

describe("admin-finance.service (Platform Finance & Tax/1099 Rollups)", () => {
  it("computes GMV, platform revenue, payout buckets, and monthly rollups accurately while excluding cancelled bookings from revenue", () => {
    const summary = buildAdminFinanceSummary({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      bookings: SAMPLE_BOOKINGS,
      ads: [
        {
          id: "ad-1",
          title: "Summer Promo",
          placement: "HOME_HERO",
          status: "ACTIVE",
          amountPaidCents: 15_000,
          createdAt: "2026-07-05T12:00:00.000Z",
        },
        {
          id: "ad-2",
          title: "Unpaid Draft",
          placement: "SEARCH_TOP",
          status: "PENDING_PAYMENT",
          amountPaidCents: 9_000,
          createdAt: "2026-07-06T12:00:00.000Z",
        },
      ],
      subscriptions: {
        guestPlusCount: 4,
        hostPlusCount: 3,
        adFreeCount: 2,
        featuredPropertiesCount: 1,
        estimatedMrrCents: 9_491,
      },
    });

    assert.equal(summary.kpis.confirmedBookingsCount, 2);
    assert.equal(summary.kpis.cancelledBookingsCount, 1);
    assert.equal(summary.kpis.gmvCents, 173_000);
    assert.equal(summary.kpis.bookingServiceFeeCents, 15_000);
    assert.equal(summary.kpis.adRevenueCents, 15_000);
    assert.equal(summary.kpis.platformRevenueCents, 30_000);
    assert.equal(summary.kpis.taxCollectedCents, 8_000);
    assert.equal(summary.kpis.hostPayoutPaidCents, 100_000);
    assert.equal(summary.kpis.hostPayoutFailedCents, 50_000);
    assert.equal(summary.kpis.failedPayoutsCount, 1);
    assert.equal(summary.monthly.length, 2);

    const csv = buildAdminFinanceCsv(summary);
    assert.ok(csv.includes("Lakeview Cabin"));
    assert.ok(csv.includes("1180.00"));
  });

  it("computes tax breakdown by state/rule, 1099-K host rollups, and exports clean CSVs", () => {
    const tax = buildAdminTaxSummary({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      bookings: SAMPLE_BOOKINGS,
      taxRulesAudit: [
        {
          id: "rule-1",
          propertyId: "prop-1",
          propertyTitle: "Lakeview Cabin",
          propertyCity: "Branson",
          propertyState: "MO",
          hostName: "Morgan Lee",
          hostEmail: "morgan@example.com",
          name: "Missouri Lodging Tax",
          taxType: "PERCENTAGE",
          rateBasisPoints: 800,
          flatAmountCents: 0,
          appliesToCleaningFee: true,
          isActive: true,
        },
      ],
      propertiesWithoutTaxRules: [
        {
          propertyId: "prop-2",
          propertyTitle: "Desert Oasis",
          propertyCity: "Sedona",
          propertyState: "AZ",
          hostName: "Jamie Kim",
          hostEmail: "jamie@example.com",
        },
      ],
    });

    assert.equal(tax.kpis.totalTaxCollectedCents, 8_000);
    assert.equal(tax.kpis.taxableBookingsCount, 1);
    assert.equal(tax.kpis.untaxedConfirmedBookingsCount, 1);
    assert.equal(tax.kpis.statesWithTaxCount, 1);
    assert.equal(tax.kpis.hostsOver600Count, 1); // host-1 has $1,000; host-2 has $500
    assert.equal(tax.kpis.activePropertiesWithoutTaxRulesCount, 1);
    assert.equal(tax.byJurisdiction[0]?.state, "MO");
    assert.equal(tax.byJurisdiction[0]?.sharePercent, 100);
    assert.equal(tax.host1099Summary[0]?.hostEmail, "morgan@example.com");
    assert.equal(tax.host1099Summary[0]?.meetsIrs600Threshold, true);

    assert.ok(buildAdminTaxJurisdictionCsv(tax).includes("Missouri Lodging Tax"));
    assert.ok(buildAdmin1099Csv(tax).includes("morgan@example.com"));
  });

  it("classifies Free & Clear cash, Held Fixed Obligations (until day after check-in), and Potential Obligations (cancellations & pending ads)", () => {
    const asOfDate = new Date("2026-07-15T12:00:00.000Z");
    const treasuryBookings: AdminFinanceBookingInput[] = [
      // 1. Completed & paid out stay -> service fee ($100) is Free & Clear, tax ($80) is Held Tax
      {
        ...SAMPLE_BOOKINGS[0]!,
        id: "bk-settled",
        checkIn: "2026-07-01",
        checkOut: "2026-07-04",
        status: "COMPLETED",
        payoutStatus: "PAID",
      },
      // 2. Stay currently checking in today (2026-07-15), payout held until tomorrow (2026-07-16).
      //    Cancellation window already closed (0 refund exposure), so service fee ($50) is Free & Clear,
      //    while host payout ($500) is Held for Fixed Obligations until 2026-07-16.
      {
        ...SAMPLE_BOOKINGS[1]!,
        id: "bk-checked-in-held",
        checkIn: "2026-07-15",
        checkOut: "2026-07-18",
        status: "CONFIRMED",
        payoutStatus: "HELD",
        cancellationPolicySnapshot: "MODERATE",
      },
      // 3. Upcoming stay 20 days out (2026-08-04), FLEXIBLE policy (24h full refund incl. service fee).
      //    Host payout ($1,000) is Held until 2026-08-05, tax ($80) is Held Tax,
      //    and service fee ($100) is a Potential Obligation (at risk of refund if guest cancels).
      //    Total guest refund exposure today = $1,180.
      {
        ...SAMPLE_BOOKINGS[0]!,
        id: "bk-upcoming-cancellable",
        checkIn: "2026-08-04",
        checkOut: "2026-08-08",
        status: "CONFIRMED",
        payoutStatus: "HELD",
        cancellationPolicySnapshot: "FLEXIBLE",
        createdAt: "2026-07-10T12:00:00.000Z",
        payoutAt: null,
      },
    ];

    const summary = buildAdminFinanceSummary({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      bookings: treasuryBookings,
      ads: [
        {
          id: "ad-active",
          title: "Approved Banner",
          placement: "HOME_HERO",
          status: "ACTIVE",
          amountPaidCents: 12_000,
          createdAt: "2026-07-10T12:00:00.000Z",
        },
        {
          id: "ad-pending",
          title: "Awaiting Review Banner",
          placement: "SEARCH_TOP",
          status: "PENDING_REVIEW",
          amountPaidCents: 7_500,
          createdAt: "2026-07-14T12:00:00.000Z",
        },
      ],
      subscriptions: {
        guestPlusCount: 1,
        hostPlusCount: 1,
        adFreeCount: 0,
        featuredPropertiesCount: 0,
        estimatedMrrCents: 1_998,
      },
      asOfDate,
    });

    const t = summary.treasury;
    // Free & Clear: $100 (bk-settled fee) + $50 (bk-checked-in-held fee) + $120 (active ad) = $270
    assert.equal(t.settledBookingServiceFeesCents, 15_000);
    assert.equal(t.settledAdRevenueCents, 12_000);
    assert.equal(t.freeAndClearCents, 27_000);

    // Held Fixed Obligations: $500 + $1,000 held host payouts + $160 held taxes = $1,660
    assert.equal(t.heldHostPayoutsWaitingReleaseCents, 150_000);
    assert.equal(t.heldHostPayoutsCount, 2);
    assert.equal(t.nextPayoutReleaseDate, "2026-07-16");
    assert.equal(t.heldTaxesOwedCents, 16_000);
    assert.equal(t.heldObligationsCents, 166_000);

    // Potential Obligations: $100 (upcoming flexible fee) + $75 (pending review ad) = $175
    assert.equal(t.serviceFeesAtCancellationRiskCents, 10_000);
    assert.equal(t.bookingsWithServiceFeeAtRiskCount, 1);
    assert.equal(t.pendingReviewAdsCents, 7_500);
    assert.equal(t.pendingReviewAdsCount, 1);
    assert.equal(t.potentialObligationsCents, 17_500);

    // Cancellation Exposure: full $1,180 on bk-upcoming-cancellable
    assert.equal(t.cancellationExposure.cancellableBookingsCount, 1);
    assert.equal(t.cancellationExposure.fullRefundWindowBookingsCount, 1);
    assert.equal(t.cancellationExposure.totalMaxRefundExposureCents, 118_000);
    assert.equal(t.cancellationExposure.refundableHostPortionCents, 100_000);
    assert.equal(t.cancellationExposure.refundableServiceFeePortionCents, 10_000);
    assert.equal(t.cancellationExposure.refundableTaxPortionCents, 8_000);

    // Verify new CSV exports
    const monthlyCsv = buildAdminMonthlyFinanceCsv(summary);
    assert.ok(monthlyCsv.includes("Total Platform Revenue (USD)"));
    const treasuryCsv = buildAdminTreasuryCsv(summary);
    assert.ok(treasuryCsv.includes("TOTAL FREE & CLEAR"));
    assert.ok(treasuryCsv.includes("270.00"));
    assert.ok(treasuryCsv.includes("1660.00"));
    assert.ok(treasuryCsv.includes("175.00"));
    const ledgerCsv = buildAdminFinanceCsv(summary);
    assert.ok(ledgerCsv.includes("Payout Release Date"));
    assert.ok(ledgerCsv.includes("2026-07-16"));
  });
});
