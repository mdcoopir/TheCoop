import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import AdminFinanceSection from "./AdminFinanceSection";
import AdminTaxSection from "./AdminTaxSection";

describe("AdminFinanceSection & AdminTaxSection", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders platform finance KPIs, subscriptions, monthly breakdown, and filters failed payouts", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          range: { startDate: "2026-01-01", endDate: "2026-12-31" },
          treasury: {
            asOfIso: "2026-07-15T12:00:00.000Z",
            freeAndClearCents: 12500,
            settledBookingServiceFeesCents: 6500,
            settledAdRevenueCents: 6000,
            heldObligationsCents: 48000,
            heldHostPayoutsWaitingReleaseCents: 0,
            heldHostPayoutsCount: 0,
            nextPayoutReleaseDate: null,
            failedHostPayoutsOwedCents: 40000,
            failedHostPayoutsCount: 1,
            heldTaxesOwedCents: 8000,
            potentialObligationsCents: 6000,
            serviceFeesAtCancellationRiskCents: 6000,
            bookingsWithServiceFeeAtRiskCount: 1,
            pendingReviewAdsCents: 0,
            pendingReviewAdsCount: 0,
            totalFundsTrackedCents: 66500,
            cancellationExposure: {
              totalMaxRefundExposureCents: 50000,
              cancellableBookingsCount: 1,
              fullRefundWindowBookingsCount: 1,
              partialRefundWindowBookingsCount: 0,
              refundableHostPortionCents: 40000,
              refundableServiceFeePortionCents: 6000,
              refundableTaxPortionCents: 4000,
            },
          },
          kpis: {
            gmvCents: 125000,
            platformRevenueCents: 18500,
            bookingServiceFeeCents: 12500,
            adRevenueCents: 6000,
            taxCollectedCents: 8000,
            hostPayoutTotalCents: 104500,
            hostPayoutPaidCents: 64500,
            hostPayoutHeldCents: 0,
            hostPayoutFailedCents: 40000,
            confirmedBookingsCount: 2,
            cancelledBookingsCount: 0,
            paidAdCampaignsCount: 1,
            failedPayoutsCount: 1,
          },
          subscriptions: {
            guestPlusCount: 3,
            hostPlusCount: 2,
            adFreeCount: 4,
            featuredPropertiesCount: 1,
            estimatedMrrCents: 5591,
          },
          monthly: [
            {
              month: "2026-07",
              bookingsCount: 2,
              gmvCents: 125000,
              serviceFeeCents: 12500,
              adRevenueCents: 6000,
              taxCollectedCents: 8000,
              hostPayoutCents: 104500,
            },
          ],
          transactions: [
            {
              id: "b1",
              propertyId: "p1",
              propertyTitle: "Lakeview Cabin",
              propertyState: "MO",
              hostName: "Alice Host",
              hostEmail: "alice@example.com",
              guestName: "Bob G.",
              checkIn: "2026-07-10",
              checkOut: "2026-07-13",
              payoutReleaseDate: "2026-07-11",
              cancellationPolicy: "MODERATE",
              status: "CONFIRMED",
              payoutStatus: "PAID",
              totalAmountCents: 75000,
              hostPayoutCents: 64500,
              serviceFeeCents: 6500,
              serviceFeeAtRiskCents: 0,
              cancellationRefundExposureCents: 0,
              treasuryBucket: "FREE_AND_CLEAR",
              taxTotalCents: 4000,
              createdAt: "2026-07-01T12:00:00Z",
              payoutAt: "2026-07-11T12:00:00Z",
            },
            {
              id: "b2",
              propertyId: "p2",
              propertyTitle: "Ozark Condo",
              propertyState: "MO",
              hostName: "Sam Owner",
              hostEmail: "sam@example.com",
              guestName: "Cara M.",
              checkIn: "2026-07-20",
              checkOut: "2026-07-22",
              payoutReleaseDate: "2026-07-21",
              cancellationPolicy: "FLEXIBLE",
              status: "CONFIRMED",
              payoutStatus: "FAILED",
              totalAmountCents: 50000,
              hostPayoutCents: 40000,
              serviceFeeCents: 6000,
              serviceFeeAtRiskCents: 6000,
              cancellationRefundExposureCents: 50000,
              treasuryBucket: "POTENTIAL_OBLIGATION",
              taxTotalCents: 4000,
              createdAt: "2026-07-05T12:00:00Z",
              payoutAt: null,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const onOpenTaxTab = vi.fn();
    render(() => (
      <AdminFinanceSection
        getIdToken={async () => "test-token"}
        onOpenTaxTab={onOpenTaxTab}
      />
    ));

    await waitFor(() => {
      expect(screen.getAllByText("$1,250.00").length).toBeGreaterThan(0);
    });

    expect(fetchMock).toHaveBeenCalled();
    expect(screen.getAllByText("$185.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Free & Clear Cash/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Held for Fixed Obligations/i)).toBeTruthy();
    expect(screen.getAllByText(/Potential Obligations/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Max Guest Refund Exposure Today/i)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Cash allocation donut chart/i })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Monthly financial activity bar chart/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Cash & Obligations CSV/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Transactions CSV/i })).toBeTruthy();
    expect(screen.getByText(/Est\. MRR: \$55\.91\/mo/i)).toBeTruthy();
    expect(screen.getByText("Lakeview Cabin")).toBeTruthy();
    expect(screen.getByText("Ozark Condo")).toBeTruthy();

    // Switch chart mode
    fireEvent.click(screen.getByRole("button", { name: /^Platform Revenue$/i }));
    flush();
    expect(screen.getAllByText(/Booking Service Fees/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /View Failed Payouts/i }));
    flush();
    expect(screen.queryByText("Lakeview Cabin")).toBeNull();
    expect(screen.getByText("Ozark Condo")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Tax & 1099/i }));
    expect(onOpenTaxTab).toHaveBeenCalledOnce();
  });

  it("renders tax jurisdiction breakdown, 1099-K thresholds, and untaxed listings audit", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          range: { startDate: "2026-01-01", endDate: "2026-12-31" },
          treasury: {
            asOfIso: "2026-07-15T12:00:00.000Z",
            freeAndClearCents: 12500,
            settledBookingServiceFeesCents: 6500,
            settledAdRevenueCents: 6000,
            heldObligationsCents: 48000,
            heldHostPayoutsWaitingReleaseCents: 0,
            heldHostPayoutsCount: 0,
            nextPayoutReleaseDate: null,
            failedHostPayoutsOwedCents: 40000,
            failedHostPayoutsCount: 1,
            heldTaxesOwedCents: 8000,
            potentialObligationsCents: 6000,
            serviceFeesAtCancellationRiskCents: 6000,
            bookingsWithServiceFeeAtRiskCount: 1,
            pendingReviewAdsCents: 0,
            pendingReviewAdsCount: 0,
            totalFundsTrackedCents: 66500,
            cancellationExposure: {
              totalMaxRefundExposureCents: 50000,
              cancellableBookingsCount: 1,
              fullRefundWindowBookingsCount: 1,
              partialRefundWindowBookingsCount: 0,
              refundableHostPortionCents: 40000,
              refundableServiceFeePortionCents: 6000,
              refundableTaxPortionCents: 4000,
            },
          },
          kpis: {
            totalTaxCollectedCents: 14500,
            taxableBookingsCount: 3,
            untaxedConfirmedBookingsCount: 1,
            taxableBaseCents: 150000,
            statesWithTaxCount: 1,
            hostsWithPayoutsCount: 1,
            totalReportableHostPayoutsCents: 140000,
            hostsOver600Count: 1,
            hostsOver5000Count: 0,
            activePropertiesWithoutTaxRulesCount: 1,
          },
          byJurisdiction: [
            {
              state: "MO",
              ruleName: "Branson Lodging Tax",
              taxType: "PERCENTAGE",
              bookingCount: 3,
              taxCollectedCents: 14500,
              sharePercent: 100,
            },
          ],
          host1099Summary: [
            {
              hostId: "h1",
              hostName: "Alice Host",
              hostEmail: "alice@example.com",
              hostState: "MO",
              stripeConnectOnboarded: true,
              bookingsCount: 3,
              grossHostPayoutCents: 140000,
              paidOutCents: 140000,
              heldCents: 0,
              platformFeesOnStaysCents: 10000,
              taxCollectedOnStaysCents: 14500,
              meetsIrs600Threshold: true,
              meetsIrs5000Threshold: false,
            },
          ],
          taxRulesAudit: [
            {
              id: "tr1",
              propertyId: "p1",
              propertyTitle: "Lakeview Cabin",
              propertyCity: "Branson",
              propertyState: "MO",
              hostName: "Alice Host",
              hostEmail: "alice@example.com",
              name: "Branson Lodging Tax",
              taxType: "PERCENTAGE",
              rateBasisPoints: 850,
              flatAmountCents: 0,
              appliesToCleaningFee: true,
              isActive: true,
            },
          ],
          propertiesWithoutTaxRules: [
            {
              propertyId: "p2",
              propertyTitle: "Pine Ridge Chalet",
              propertyCity: "Branson",
              propertyState: "MO",
              hostName: "Sam Owner",
              hostEmail: "sam@example.com",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => <AdminTaxSection getIdToken={async () => "test-token"} />);

    await waitFor(() => {
      expect(screen.getAllByText("$145.00").length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText("Branson Lodging Tax").length).toBeGreaterThan(0);
    expect(screen.getByText("Pine Ridge Chalet")).toBeTruthy();
    expect(screen.getByText("8.50%")).toBeTruthy();
    expect(screen.getByText("Connected")).toBeTruthy();
  });
});
