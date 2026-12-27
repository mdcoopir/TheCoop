import type {
  CancellationPolicyTerms,
  CancellationPolicyTier,
} from "../db/schema.js";
import { calculateCancellationRefundCents } from "./cancellation-policies.service.js";
import type { BookingTaxLineItem } from "./host-financials.service.js";

export interface AdminFinanceBookingInput {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  hostId: string;
  hostName: string;
  hostEmail: string;
  hostState: string | null;
  hostStripeConnectOnboarded: boolean;
  guestName: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  status: string;
  payoutStatus: string;
  totalAmountCents: number;
  serviceFeeCents: number;
  cleaningFeeSnapshotCents: number;
  taxTotalCents: number;
  taxLineItemsSnapshot: BookingTaxLineItem[];
  cancellationPolicySnapshot?: CancellationPolicyTier | undefined;
  cancellationPolicyTermsSnapshot?: CancellationPolicyTerms | null | undefined;
  createdAt: string; // ISO
  payoutAt: string | null;
}

export interface AdminFinanceAdInput {
  id: string;
  title: string;
  placement: string;
  status: string;
  amountPaidCents: number;
  createdAt: string;
}

export interface AdminActiveSubscriptionsSnapshot {
  guestPlusCount: number;
  hostPlusCount: number;
  adFreeCount: number;
  featuredPropertiesCount: number;
  estimatedMrrCents: number;
}

export interface AdminPropertyTaxRuleAuditRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  hostName: string;
  hostEmail: string;
  name: string;
  taxType: string;
  rateBasisPoints: number;
  flatAmountCents: number;
  appliesToCleaningFee: boolean;
  isActive: boolean;
}

export interface AdminPropertyWithoutTaxRow {
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  hostName: string;
  hostEmail: string;
}

export interface AdminMonthlyFinanceRow {
  month: string; // YYYY-MM
  bookingsCount: number;
  gmvCents: number;
  serviceFeeCents: number;
  adRevenueCents: number;
  taxCollectedCents: number;
  hostPayoutCents: number;
}

export type AdminTreasuryBucket =
  | "FREE_AND_CLEAR"
  | "HELD_OBLIGATION"
  | "POTENTIAL_OBLIGATION"
  | "CANCELLED";

export interface AdminTreasuryPosition {
  asOfIso: string;
  freeAndClearCents: number;
  settledBookingServiceFeesCents: number;
  settledAdRevenueCents: number;
  heldObligationsCents: number;
  heldHostPayoutsWaitingReleaseCents: number;
  heldHostPayoutsCount: number;
  nextPayoutReleaseDate: string | null;
  failedHostPayoutsOwedCents: number;
  failedHostPayoutsCount: number;
  heldTaxesOwedCents: number;
  potentialObligationsCents: number;
  serviceFeesAtCancellationRiskCents: number;
  bookingsWithServiceFeeAtRiskCount: number;
  pendingReviewAdsCents: number;
  pendingReviewAdsCount: number;
  totalFundsTrackedCents: number;
  cancellationExposure: {
    totalMaxRefundExposureCents: number;
    cancellableBookingsCount: number;
    fullRefundWindowBookingsCount: number;
    partialRefundWindowBookingsCount: number;
    refundableHostPortionCents: number;
    refundableServiceFeePortionCents: number;
    refundableTaxPortionCents: number;
  };
}

export interface AdminFinanceTransactionRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyState: string;
  hostName: string;
  hostEmail: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  payoutReleaseDate: string;
  cancellationPolicy: CancellationPolicyTier;
  status: string;
  payoutStatus: string;
  totalAmountCents: number;
  hostPayoutCents: number;
  serviceFeeCents: number;
  serviceFeeAtRiskCents: number;
  cancellationRefundExposureCents: number;
  treasuryBucket: AdminTreasuryBucket;
  taxTotalCents: number;
  createdAt: string;
  payoutAt: string | null;
}

export interface AdminFinanceSummary {
  range: { startDate: string; endDate: string };
  treasury: AdminTreasuryPosition;
  kpis: {
    gmvCents: number;
    platformRevenueCents: number;
    bookingServiceFeeCents: number;
    adRevenueCents: number;
    taxCollectedCents: number;
    hostPayoutTotalCents: number;
    hostPayoutPaidCents: number;
    hostPayoutHeldCents: number;
    hostPayoutFailedCents: number;
    confirmedBookingsCount: number;
    cancelledBookingsCount: number;
    paidAdCampaignsCount: number;
    failedPayoutsCount: number;
  };
  subscriptions: AdminActiveSubscriptionsSnapshot;
  monthly: AdminMonthlyFinanceRow[];
  transactions: AdminFinanceTransactionRow[];
}

export interface AdminTaxByJurisdictionRow {
  state: string;
  ruleName: string;
  taxType: string;
  bookingCount: number;
  taxCollectedCents: number;
  sharePercent: number;
}

export interface AdminHost1099Row {
  hostId: string;
  hostName: string;
  hostEmail: string;
  hostState: string | null;
  stripeConnectOnboarded: boolean;
  bookingsCount: number;
  grossHostPayoutCents: number;
  paidOutCents: number;
  heldCents: number;
  platformFeesOnStaysCents: number;
  taxCollectedOnStaysCents: number;
  meetsIrs600Threshold: boolean;
  meetsIrs5000Threshold: boolean;
}

export interface AdminTaxSummary {
  range: { startDate: string; endDate: string };
  kpis: {
    totalTaxCollectedCents: number;
    taxableBookingsCount: number;
    untaxedConfirmedBookingsCount: number;
    taxableBaseCents: number;
    statesWithTaxCount: number;
    hostsWithPayoutsCount: number;
    totalReportableHostPayoutsCents: number;
    hostsOver600Count: number;
    hostsOver5000Count: number;
    activePropertiesWithoutTaxRulesCount: number;
  };
  byJurisdiction: AdminTaxByJurisdictionRow[];
  host1099Summary: AdminHost1099Row[];
  taxRulesAudit: AdminPropertyTaxRuleAuditRow[];
  propertiesWithoutTaxRules: AdminPropertyWithoutTaxRow[];
}

const PAID_AD_STATUSES = new Set(["PENDING_REVIEW", "ACTIVE", "PAUSED", "COMPLETED"]);
const SETTLED_AD_STATUSES = new Set(["ACTIVE", "PAUSED", "COMPLETED"]);

const FALLBACK_POLICY_TERMS: Record<CancellationPolicyTier, CancellationPolicyTerms> = {
  FLEXIBLE: {
    fullRefundHoursBeforeCheckIn: 24,
    partialRefundMinimumHoursBeforeCheckIn: 0,
    partialAccommodationRefundPercent: 50,
    partialCleaningRefundPercent: 100,
    serviceFeeRefundOnFull: true,
    bookingGracePeriodHours: 0,
    bookingGraceMinimumHoursBeforeCheckIn: 0,
  },
  MODERATE: {
    fullRefundHoursBeforeCheckIn: 120,
    partialRefundMinimumHoursBeforeCheckIn: 24,
    partialAccommodationRefundPercent: 50,
    partialCleaningRefundPercent: 100,
    serviceFeeRefundOnFull: true,
    bookingGracePeriodHours: 0,
    bookingGraceMinimumHoursBeforeCheckIn: 0,
  },
  STRICT: {
    fullRefundHoursBeforeCheckIn: 336,
    partialRefundMinimumHoursBeforeCheckIn: 168,
    partialAccommodationRefundPercent: 50,
    partialCleaningRefundPercent: 100,
    serviceFeeRefundOnFull: true,
    bookingGracePeriodHours: 48,
    bookingGraceMinimumHoursBeforeCheckIn: 336,
  },
};

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function evaluateBookingTreasury(
  b: AdminFinanceBookingInput,
  asOfDate: Date
): {
  hostPayoutCents: number;
  payoutReleaseDate: string;
  cancellationPolicy: CancellationPolicyTier;
  serviceFeeAtRiskCents: number;
  refundableHostPortionCents: number;
  refundableTaxPortionCents: number;
  cancellationRefundExposureCents: number;
  isFullRefundWindow: boolean;
  isPartialRefundWindow: boolean;
  treasuryBucket: AdminTreasuryBucket;
} {
  const hostPayoutCents = calcHostNetCents(b);
  const payoutReleaseDate = addDaysIso(b.checkIn, 1);
  const cancellationPolicy: CancellationPolicyTier =
    b.cancellationPolicySnapshot ?? "MODERATE";

  if (b.status === "CANCELLED" || b.status === "REFUNDED") {
    return {
      hostPayoutCents,
      payoutReleaseDate,
      cancellationPolicy,
      serviceFeeAtRiskCents: 0,
      refundableHostPortionCents: 0,
      refundableTaxPortionCents: 0,
      cancellationRefundExposureCents: 0,
      isFullRefundWindow: false,
      isPartialRefundWindow: false,
      treasuryBucket: "CANCELLED",
    };
  }

  if (!isRecognizedBooking(b.status)) {
    return {
      hostPayoutCents,
      payoutReleaseDate,
      cancellationPolicy,
      serviceFeeAtRiskCents: 0,
      refundableHostPortionCents: 0,
      refundableTaxPortionCents: 0,
      cancellationRefundExposureCents: 0,
      isFullRefundWindow: false,
      isPartialRefundWindow: false,
      treasuryBucket: "POTENTIAL_OBLIGATION",
    };
  }

  const terms =
    b.cancellationPolicyTermsSnapshot ?? FALLBACK_POLICY_TERMS[cancellationPolicy];
  const cleaningFeeCents = Math.min(hostPayoutCents, Math.max(0, b.cleaningFeeSnapshotCents));
  const accommodationAmountCents = Math.max(0, hostPayoutCents - cleaningFeeCents);
  const bookedAt = new Date(b.createdAt);

  // Only bookings that haven't been paid out / completed and haven't checked in yet carry cancellation exposure
  const canStillBeCancelled =
    b.status === "CONFIRMED" && b.payoutStatus !== "PAID" && b.payoutStatus !== "REFUNDED";

  let serviceFeeAtRiskCents = 0;
  let refundableHostPortionCents = 0;
  let refundableTaxPortionCents = 0;
  let isFullRefundWindow = false;
  let isPartialRefundWindow = false;

  if (canStillBeCancelled) {
    const refundWithFee = calculateCancellationRefundCents({
      policyTier: cancellationPolicy,
      terms,
      checkInDate: b.checkIn,
      bookedAt: Number.isNaN(bookedAt.getTime()) ? asOfDate : bookedAt,
      cancelledAt: asOfDate,
      accommodationAmountCents,
      cleaningFeeCents,
      serviceFeeCents: b.serviceFeeCents,
    });
    const refundWithoutFee = calculateCancellationRefundCents({
      policyTier: cancellationPolicy,
      terms,
      checkInDate: b.checkIn,
      bookedAt: Number.isNaN(bookedAt.getTime()) ? asOfDate : bookedAt,
      cancelledAt: asOfDate,
      accommodationAmountCents,
      cleaningFeeCents,
      serviceFeeCents: 0,
    });

    serviceFeeAtRiskCents = Math.max(0, refundWithFee - refundWithoutFee);
    refundableHostPortionCents = Math.min(hostPayoutCents, refundWithoutFee);
    if (refundableHostPortionCents > 0) {
      if (refundableHostPortionCents >= hostPayoutCents) {
        isFullRefundWindow = true;
        refundableTaxPortionCents = b.taxTotalCents;
      } else {
        isPartialRefundWindow = true;
        refundableTaxPortionCents =
          hostPayoutCents > 0
            ? Math.round((b.taxTotalCents * refundableHostPortionCents) / hostPayoutCents)
            : 0;
      }
    }
  }

  const cancellationRefundExposureCents =
    refundableHostPortionCents + serviceFeeAtRiskCents + refundableTaxPortionCents;

  let treasuryBucket: AdminTreasuryBucket = "FREE_AND_CLEAR";
  if (serviceFeeAtRiskCents > 0 || cancellationRefundExposureCents > 0) {
    treasuryBucket = "POTENTIAL_OBLIGATION";
  } else if (
    b.payoutStatus === "HELD" ||
    b.payoutStatus === "PROCESSING" ||
    b.payoutStatus === "FAILED"
  ) {
    treasuryBucket = "HELD_OBLIGATION";
  }

  return {
    hostPayoutCents,
    payoutReleaseDate,
    cancellationPolicy,
    serviceFeeAtRiskCents,
    refundableHostPortionCents,
    refundableTaxPortionCents,
    cancellationRefundExposureCents,
    isFullRefundWindow,
    isPartialRefundWindow,
    treasuryBucket,
  };
}

function buildAdminTreasuryPosition(input: {
  bookings: AdminFinanceBookingInput[];
  ads: AdminFinanceAdInput[];
  asOfDate: Date;
}): AdminTreasuryPosition {
  let settledBookingServiceFeesCents = 0;
  let heldHostPayoutsWaitingReleaseCents = 0;
  let heldHostPayoutsCount = 0;
  let nextPayoutReleaseDate: string | null = null;
  let failedHostPayoutsOwedCents = 0;
  let failedHostPayoutsCount = 0;
  let heldTaxesOwedCents = 0;
  let serviceFeesAtCancellationRiskCents = 0;
  let bookingsWithServiceFeeAtRiskCount = 0;

  let totalMaxRefundExposureCents = 0;
  let cancellableBookingsCount = 0;
  let fullRefundWindowBookingsCount = 0;
  let partialRefundWindowBookingsCount = 0;
  let refundableHostPortionCents = 0;
  let refundableServiceFeePortionCents = 0;
  let refundableTaxPortionCents = 0;

  for (const b of input.bookings) {
    if (!isRecognizedBooking(b.status)) continue;
    const evalRow = evaluateBookingTreasury(b, input.asOfDate);

    // 1. Platform service fee: either Free & Clear or At Cancellation Risk
    if (evalRow.serviceFeeAtRiskCents > 0) {
      serviceFeesAtCancellationRiskCents += evalRow.serviceFeeAtRiskCents;
      bookingsWithServiceFeeAtRiskCount += 1;
      const nonRefundableFee = Math.max(0, b.serviceFeeCents - evalRow.serviceFeeAtRiskCents);
      settledBookingServiceFeesCents += nonRefundableFee;
    } else {
      settledBookingServiceFeesCents += b.serviceFeeCents;
    }

    // 2. Host payout obligations
    if (b.payoutStatus === "HELD" || b.payoutStatus === "PROCESSING") {
      heldHostPayoutsWaitingReleaseCents += evalRow.hostPayoutCents;
      heldHostPayoutsCount += 1;
      if (
        !nextPayoutReleaseDate ||
        evalRow.payoutReleaseDate < nextPayoutReleaseDate
      ) {
        nextPayoutReleaseDate = evalRow.payoutReleaseDate;
      }
    } else if (b.payoutStatus === "FAILED") {
      failedHostPayoutsOwedCents += evalRow.hostPayoutCents;
      failedHostPayoutsCount += 1;
    }

    // 3. Lodging taxes collected (pass-through obligation owed to tax authorities)
    heldTaxesOwedCents += b.taxTotalCents;

    // 4. Guest cancellation refund exposure
    if (evalRow.cancellationRefundExposureCents > 0) {
      cancellableBookingsCount += 1;
      totalMaxRefundExposureCents += evalRow.cancellationRefundExposureCents;
      refundableHostPortionCents += evalRow.refundableHostPortionCents;
      refundableServiceFeePortionCents += evalRow.serviceFeeAtRiskCents;
      refundableTaxPortionCents += evalRow.refundableTaxPortionCents;
      if (evalRow.isFullRefundWindow) fullRefundWindowBookingsCount += 1;
      else if (evalRow.isPartialRefundWindow) partialRefundWindowBookingsCount += 1;
    }
  }

  let settledAdRevenueCents = 0;
  let pendingReviewAdsCents = 0;
  let pendingReviewAdsCount = 0;
  for (const ad of input.ads) {
    if (ad.amountPaidCents <= 0) continue;
    if (SETTLED_AD_STATUSES.has(ad.status)) {
      settledAdRevenueCents += ad.amountPaidCents;
    } else if (ad.status === "PENDING_REVIEW") {
      pendingReviewAdsCents += ad.amountPaidCents;
      pendingReviewAdsCount += 1;
    }
  }

  const freeAndClearCents = settledBookingServiceFeesCents + settledAdRevenueCents;
  const heldObligationsCents =
    heldHostPayoutsWaitingReleaseCents + failedHostPayoutsOwedCents + heldTaxesOwedCents;
  const potentialObligationsCents =
    serviceFeesAtCancellationRiskCents + pendingReviewAdsCents;

  return {
    asOfIso: input.asOfDate.toISOString(),
    freeAndClearCents,
    settledBookingServiceFeesCents,
    settledAdRevenueCents,
    heldObligationsCents,
    heldHostPayoutsWaitingReleaseCents,
    heldHostPayoutsCount,
    nextPayoutReleaseDate,
    failedHostPayoutsOwedCents,
    failedHostPayoutsCount,
    heldTaxesOwedCents,
    potentialObligationsCents,
    serviceFeesAtCancellationRiskCents,
    bookingsWithServiceFeeAtRiskCount,
    pendingReviewAdsCents,
    pendingReviewAdsCount,
    totalFundsTrackedCents:
      freeAndClearCents + heldObligationsCents + potentialObligationsCents,
    cancellationExposure: {
      totalMaxRefundExposureCents,
      cancellableBookingsCount,
      fullRefundWindowBookingsCount,
      partialRefundWindowBookingsCount,
      refundableHostPortionCents,
      refundableServiceFeePortionCents,
      refundableTaxPortionCents,
    },
  };
}

function isRecognizedBooking(status: string): boolean {
  return status === "CONFIRMED" || status === "COMPLETED";
}

function calcHostNetCents(b: {
  totalAmountCents: number;
  serviceFeeCents: number;
  taxTotalCents: number;
}): number {
  return Math.max(0, b.totalAmountCents - b.serviceFeeCents - b.taxTotalCents);
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function centsToUsdPlain(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function buildAdminFinanceSummary(input: {
  startDate: string;
  endDate: string;
  bookings: AdminFinanceBookingInput[];
  ads: AdminFinanceAdInput[];
  subscriptions: AdminActiveSubscriptionsSnapshot;
  allBookings?: AdminFinanceBookingInput[] | undefined;
  allAds?: AdminFinanceAdInput[] | undefined;
  asOfDate?: Date | undefined;
}): AdminFinanceSummary {
  const asOfDate = input.asOfDate ?? new Date();
  const treasury = buildAdminTreasuryPosition({
    bookings: input.allBookings ?? input.bookings,
    ads: input.allAds ?? input.ads,
    asOfDate,
  });

  let gmvCents = 0;
  let bookingServiceFeeCents = 0;
  let taxCollectedCents = 0;
  let hostPayoutTotalCents = 0;
  let hostPayoutPaidCents = 0;
  let hostPayoutHeldCents = 0;
  let hostPayoutFailedCents = 0;
  let confirmedBookingsCount = 0;
  let cancelledBookingsCount = 0;
  let failedPayoutsCount = 0;

  const monthlyMap = new Map<string, AdminMonthlyFinanceRow>();
  const ensureMonth = (ym: string) => {
    let row = monthlyMap.get(ym);
    if (!row) {
      row = {
        month: ym,
        bookingsCount: 0,
        gmvCents: 0,
        serviceFeeCents: 0,
        adRevenueCents: 0,
        taxCollectedCents: 0,
        hostPayoutCents: 0,
      };
      monthlyMap.set(ym, row);
    }
    return row;
  };

  const transactions: AdminFinanceTransactionRow[] = [];

  for (const b of input.bookings) {
    const evalRow = evaluateBookingTreasury(b, asOfDate);
    const hostPayoutCents = evalRow.hostPayoutCents;
    transactions.push({
      id: b.id,
      propertyId: b.propertyId,
      propertyTitle: b.propertyTitle,
      propertyState: b.propertyState,
      hostName: b.hostName,
      hostEmail: b.hostEmail,
      guestName: b.guestName,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      payoutReleaseDate: evalRow.payoutReleaseDate,
      cancellationPolicy: evalRow.cancellationPolicy,
      status: b.status,
      payoutStatus: b.payoutStatus,
      totalAmountCents: b.totalAmountCents,
      hostPayoutCents,
      serviceFeeCents: b.serviceFeeCents,
      serviceFeeAtRiskCents: evalRow.serviceFeeAtRiskCents,
      cancellationRefundExposureCents: evalRow.cancellationRefundExposureCents,
      treasuryBucket: evalRow.treasuryBucket,
      taxTotalCents: b.taxTotalCents,
      createdAt: b.createdAt,
      payoutAt: b.payoutAt,
    });

    if (b.status === "CANCELLED") {
      cancelledBookingsCount += 1;
      continue;
    }
    if (!isRecognizedBooking(b.status)) continue;

    confirmedBookingsCount += 1;
    gmvCents += b.totalAmountCents;
    bookingServiceFeeCents += b.serviceFeeCents;
    taxCollectedCents += b.taxTotalCents;
    hostPayoutTotalCents += hostPayoutCents;

    if (b.payoutStatus === "PAID") {
      hostPayoutPaidCents += hostPayoutCents;
    } else if (b.payoutStatus === "FAILED") {
      hostPayoutFailedCents += hostPayoutCents;
      failedPayoutsCount += 1;
    } else if (b.payoutStatus === "HELD" || b.payoutStatus === "PROCESSING") {
      hostPayoutHeldCents += hostPayoutCents;
    }

    const ym = b.checkIn.slice(0, 7);
    const mRow = ensureMonth(ym);
    mRow.bookingsCount += 1;
    mRow.gmvCents += b.totalAmountCents;
    mRow.serviceFeeCents += b.serviceFeeCents;
    mRow.taxCollectedCents += b.taxTotalCents;
    mRow.hostPayoutCents += hostPayoutCents;
  }

  let adRevenueCents = 0;
  let paidAdCampaignsCount = 0;
  for (const ad of input.ads) {
    if (!PAID_AD_STATUSES.has(ad.status) || ad.amountPaidCents <= 0) continue;
    adRevenueCents += ad.amountPaidCents;
    paidAdCampaignsCount += 1;
    const ym = ad.createdAt.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      ensureMonth(ym).adRevenueCents += ad.amountPaidCents;
    }
  }

  const monthly = Array.from(monthlyMap.values()).sort((a, b) =>
    b.month.localeCompare(a.month)
  );

  transactions.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return {
    range: { startDate: input.startDate, endDate: input.endDate },
    treasury,
    kpis: {
      gmvCents,
      platformRevenueCents: bookingServiceFeeCents + adRevenueCents,
      bookingServiceFeeCents,
      adRevenueCents,
      taxCollectedCents,
      hostPayoutTotalCents,
      hostPayoutPaidCents,
      hostPayoutHeldCents,
      hostPayoutFailedCents,
      confirmedBookingsCount,
      cancelledBookingsCount,
      paidAdCampaignsCount,
      failedPayoutsCount,
    },
    subscriptions: input.subscriptions,
    monthly,
    transactions,
  };
}

export function buildAdminTaxSummary(input: {
  startDate: string;
  endDate: string;
  bookings: AdminFinanceBookingInput[];
  taxRulesAudit: AdminPropertyTaxRuleAuditRow[];
  propertiesWithoutTaxRules: AdminPropertyWithoutTaxRow[];
}): AdminTaxSummary {
  let totalTaxCollectedCents = 0;
  let taxableBookingsCount = 0;
  let untaxedConfirmedBookingsCount = 0;
  let taxableBaseCents = 0;

  const statesWithTax = new Set<string>();
  const jurisdictionMap = new Map<
    string,
    { state: string; ruleName: string; taxType: string; bookingCount: number; taxCollectedCents: number }
  >();
  const hostMap = new Map<string, AdminHost1099Row>();

  for (const b of input.bookings) {
    if (!isRecognizedBooking(b.status)) continue;

    const hostNetCents = calcHostNetCents(b);
    const state = (b.propertyState || "Unknown").trim().toUpperCase();

    if (b.taxTotalCents > 0) {
      taxableBookingsCount += 1;
      totalTaxCollectedCents += b.taxTotalCents;
      taxableBaseCents += hostNetCents;
      statesWithTax.add(state);

      if (Array.isArray(b.taxLineItemsSnapshot) && b.taxLineItemsSnapshot.length > 0) {
        for (const item of b.taxLineItemsSnapshot) {
          if (!item || item.amountCents <= 0) continue;
          const key = `${state}::${item.name}::${item.taxType}`;
          const existing = jurisdictionMap.get(key);
          if (existing) {
            existing.bookingCount += 1;
            existing.taxCollectedCents += item.amountCents;
          } else {
            jurisdictionMap.set(key, {
              state,
              ruleName: item.name,
              taxType: item.taxType,
              bookingCount: 1,
              taxCollectedCents: item.amountCents,
            });
          }
        }
      } else {
        const key = `${state}::Unitemized Lodging Tax::PERCENTAGE`;
        const existing = jurisdictionMap.get(key);
        if (existing) {
          existing.bookingCount += 1;
          existing.taxCollectedCents += b.taxTotalCents;
        } else {
          jurisdictionMap.set(key, {
            state,
            ruleName: "Unitemized Lodging Tax",
            taxType: "PERCENTAGE",
            bookingCount: 1,
            taxCollectedCents: b.taxTotalCents,
          });
        }
      }
    } else {
      untaxedConfirmedBookingsCount += 1;
    }

    let hostRow = hostMap.get(b.hostId);
    if (!hostRow) {
      hostRow = {
        hostId: b.hostId,
        hostName: b.hostName,
        hostEmail: b.hostEmail,
        hostState: b.hostState,
        stripeConnectOnboarded: b.hostStripeConnectOnboarded,
        bookingsCount: 0,
        grossHostPayoutCents: 0,
        paidOutCents: 0,
        heldCents: 0,
        platformFeesOnStaysCents: 0,
        taxCollectedOnStaysCents: 0,
        meetsIrs600Threshold: false,
        meetsIrs5000Threshold: false,
      };
      hostMap.set(b.hostId, hostRow);
    }

    hostRow.bookingsCount += 1;
    hostRow.grossHostPayoutCents += hostNetCents;
    hostRow.platformFeesOnStaysCents += b.serviceFeeCents;
    hostRow.taxCollectedOnStaysCents += b.taxTotalCents;
    if (b.payoutStatus === "PAID") {
      hostRow.paidOutCents += hostNetCents;
    } else if (b.payoutStatus === "HELD" || b.payoutStatus === "PROCESSING") {
      hostRow.heldCents += hostNetCents;
    }
  }

  const byJurisdiction: AdminTaxByJurisdictionRow[] = Array.from(jurisdictionMap.values())
    .map((row) => ({
      ...row,
      sharePercent:
        totalTaxCollectedCents > 0
          ? Math.round((row.taxCollectedCents / totalTaxCollectedCents) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.taxCollectedCents - a.taxCollectedCents);

  const host1099Summary: AdminHost1099Row[] = Array.from(hostMap.values())
    .map((h) => ({
      ...h,
      meetsIrs600Threshold: h.grossHostPayoutCents >= 60_000,
      meetsIrs5000Threshold: h.grossHostPayoutCents >= 500_000,
    }))
    .sort((a, b) => b.grossHostPayoutCents - a.grossHostPayoutCents);

  const totalReportableHostPayoutsCents = host1099Summary.reduce(
    (sum, h) => sum + h.grossHostPayoutCents,
    0
  );

  return {
    range: { startDate: input.startDate, endDate: input.endDate },
    kpis: {
      totalTaxCollectedCents,
      taxableBookingsCount,
      untaxedConfirmedBookingsCount,
      taxableBaseCents,
      statesWithTaxCount: statesWithTax.size,
      hostsWithPayoutsCount: host1099Summary.length,
      totalReportableHostPayoutsCents,
      hostsOver600Count: host1099Summary.filter((h) => h.meetsIrs600Threshold).length,
      hostsOver5000Count: host1099Summary.filter((h) => h.meetsIrs5000Threshold).length,
      activePropertiesWithoutTaxRulesCount: input.propertiesWithoutTaxRules.length,
    },
    byJurisdiction,
    host1099Summary,
    taxRulesAudit: input.taxRulesAudit,
    propertiesWithoutTaxRules: input.propertiesWithoutTaxRules,
  };
}

export function buildAdminFinanceCsv(summary: AdminFinanceSummary): string {
  const header = [
    "Booking ID",
    "Created At",
    "Property",
    "State",
    "Host Name",
    "Host Email",
    "Guest",
    "Check-In",
    "Check-Out",
    "Payout Release Date",
    "Cancellation Policy",
    "Booking Status",
    "Payout Status",
    "Treasury Bucket",
    "Gross Total (USD)",
    "Host Net Payout (USD)",
    "Platform Service Fee (USD)",
    "Service Fee Free & Clear (USD)",
    "Service Fee At Risk (USD)",
    "Max Cancellation Refund Exposure (USD)",
    "Taxes Collected (USD)",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const tx of summary.transactions) {
    const freeAndClearFee = Math.max(0, tx.serviceFeeCents - tx.serviceFeeAtRiskCents);
    lines.push(
      [
        tx.id,
        tx.createdAt,
        tx.propertyTitle,
        tx.propertyState,
        tx.hostName,
        tx.hostEmail,
        tx.guestName,
        tx.checkIn,
        tx.checkOut,
        tx.payoutReleaseDate,
        tx.cancellationPolicy,
        tx.status,
        tx.payoutStatus,
        tx.treasuryBucket,
        centsToUsdPlain(tx.totalAmountCents),
        centsToUsdPlain(tx.hostPayoutCents),
        centsToUsdPlain(tx.serviceFeeCents),
        centsToUsdPlain(freeAndClearFee),
        centsToUsdPlain(tx.serviceFeeAtRiskCents),
        centsToUsdPlain(tx.cancellationRefundExposureCents),
        centsToUsdPlain(tx.taxTotalCents),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildAdminMonthlyFinanceCsv(summary: AdminFinanceSummary): string {
  const header = [
    "Month",
    "Confirmed Stays",
    "GMV (USD)",
    "Booking Service Fees (USD)",
    "Paid Ad Revenue (USD)",
    "Total Platform Revenue (USD)",
    "Taxes Collected (USD)",
    "Host Net Payouts (USD)",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const row of summary.monthly) {
    lines.push(
      [
        row.month,
        row.bookingsCount,
        centsToUsdPlain(row.gmvCents),
        centsToUsdPlain(row.serviceFeeCents),
        centsToUsdPlain(row.adRevenueCents),
        centsToUsdPlain(row.serviceFeeCents + row.adRevenueCents),
        centsToUsdPlain(row.taxCollectedCents),
        centsToUsdPlain(row.hostPayoutCents),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildAdminTreasuryCsv(summary: AdminFinanceSummary): string {
  const t = summary.treasury;
  const header = ["Category", "Line Item", "Amount (USD)", "Count / Notes"];
  const rows: Array<[string, string, string, string]> = [
    [
      "Free & Clear Cash",
      "Settled Booking Service Fees (No Cancellation Risk)",
      centsToUsdPlain(t.settledBookingServiceFeesCents),
      "Earned platform revenue free of refund obligations",
    ],
    [
      "Free & Clear Cash",
      "Settled Self-Serve Ad Revenue (Active/Completed)",
      centsToUsdPlain(t.settledAdRevenueCents),
      "Approved paid campaigns",
    ],
    [
      "Free & Clear Cash",
      "TOTAL FREE & CLEAR",
      centsToUsdPlain(t.freeAndClearCents),
      `As of ${t.asOfIso}`,
    ],
    [
      "Held for Fixed Obligations",
      "Host Reservation Payouts On Hold (Until Day After Check-In)",
      centsToUsdPlain(t.heldHostPayoutsWaitingReleaseCents),
      `${t.heldHostPayoutsCount} reservation(s)${t.nextPayoutReleaseDate ? `; next release ${t.nextPayoutReleaseDate}` : ""}`,
    ],
    [
      "Held for Fixed Obligations",
      "Failed Host Payouts Still Owed",
      centsToUsdPlain(t.failedHostPayoutsOwedCents),
      `${t.failedHostPayoutsCount} payout(s) needing retry`,
    ],
    [
      "Held for Fixed Obligations",
      "Occupancy & Lodging Taxes Collected (Pass-Through Liability)",
      centsToUsdPlain(t.heldTaxesOwedCents),
      "Owed to state/local tax authorities",
    ],
    [
      "Held for Fixed Obligations",
      "TOTAL HELD FOR FIXED OBLIGATIONS",
      centsToUsdPlain(t.heldObligationsCents),
      "Restricted funds",
    ],
    [
      "Potential Obligations (At Risk)",
      "Platform Service Fees Inside Refundable Cancellation Window",
      centsToUsdPlain(t.serviceFeesAtCancellationRiskCents),
      `${t.bookingsWithServiceFeeAtRiskCount} upcoming booking(s)`,
    ],
    [
      "Potential Obligations (At Risk)",
      "Paid Ad Campaigns Pending Moderation Review",
      centsToUsdPlain(t.pendingReviewAdsCents),
      `${t.pendingReviewAdsCount} campaign(s) refundable if rejected`,
    ],
    [
      "Potential Obligations (At Risk)",
      "TOTAL POTENTIAL OBLIGATIONS (AT RISK)",
      centsToUsdPlain(t.potentialObligationsCents),
      "Becomes Free & Clear once cutoffs/review pass",
    ],
    [
      "Cancellation Refund Contingency",
      "Max Guest Refund Exposure Today (All Upcoming Stays)",
      centsToUsdPlain(t.cancellationExposure.totalMaxRefundExposureCents),
      `${t.cancellationExposure.cancellableBookingsCount} cancellable stay(s): ${t.cancellationExposure.fullRefundWindowBookingsCount} full-refund, ${t.cancellationExposure.partialRefundWindowBookingsCount} partial-refund`,
    ],
    [
      "Cancellation Refund Contingency",
      "  - Refundable Host Payout Portion (Inside Held Obligations)",
      centsToUsdPlain(t.cancellationExposure.refundableHostPortionCents),
      "Covered by held host payouts",
    ],
    [
      "Cancellation Refund Contingency",
      "  - Refundable Platform Service Fee Portion (Inside Potential Obligations)",
      centsToUsdPlain(t.cancellationExposure.refundableServiceFeePortionCents),
      "Platform revenue at risk",
    ],
    [
      "Cancellation Refund Contingency",
      "  - Refundable Tax Portion (Inside Held Taxes)",
      centsToUsdPlain(t.cancellationExposure.refundableTaxPortionCents),
      "Tax liability reversed on cancellation",
    ],
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function buildAdminTaxJurisdictionCsv(summary: AdminTaxSummary): string {
  const header = [
    "State",
    "Tax Rule Name",
    "Tax Type",
    "Taxable Bookings",
    "Tax Collected (USD)",
    "Share (%)",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const row of summary.byJurisdiction) {
    lines.push(
      [
        row.state,
        row.ruleName,
        row.taxType,
        row.bookingCount,
        centsToUsdPlain(row.taxCollectedCents),
        row.sharePercent.toFixed(1),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildAdmin1099Csv(summary: AdminTaxSummary): string {
  const header = [
    "Host ID",
    "Host Name",
    "Host Email",
    "Host State",
    "Stripe Connect Onboarded",
    "Completed/Confirmed Stays",
    "Gross Host Payout (USD)",
    "Paid Out (USD)",
    "Held/Pending (USD)",
    "Platform Service Fees (USD)",
    "Taxes Collected on Stays (USD)",
    "Over $600",
    "Over $5,000",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const h of summary.host1099Summary) {
    lines.push(
      [
        h.hostId,
        h.hostName,
        h.hostEmail,
        h.hostState ?? "",
        h.stripeConnectOnboarded ? "Yes" : "No",
        h.bookingsCount,
        centsToUsdPlain(h.grossHostPayoutCents),
        centsToUsdPlain(h.paidOutCents),
        centsToUsdPlain(h.heldCents),
        centsToUsdPlain(h.platformFeesOnStaysCents),
        centsToUsdPlain(h.taxCollectedOnStaysCents),
        h.meetsIrs600Threshold ? "Yes" : "No",
        h.meetsIrs5000Threshold ? "Yes" : "No",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}
