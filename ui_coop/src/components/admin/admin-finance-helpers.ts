import { getApiBaseUrl } from "~/lib/api-config";
import { toIsoDate } from "~/lib/date-format";

export interface AdminActiveSubscriptionsSnapshot {
  guestPlusCount: number;
  hostPlusCount: number;
  adFreeCount: number;
  featuredPropertiesCount: number;
  estimatedMrrCents: number;
}

export interface AdminMonthlyFinanceRow {
  month: string;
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
  cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT";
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

export type AdminDatePreset =
  | "this_month"
  | "last_30"
  | "this_quarter"
  | "ytd"
  | "last_year"
  | "all_time";

export function computeAdminDatePreset(preset: AdminDatePreset): {
  startDate: string;
  endDate: string;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const todayIso = toIsoDate(year, month, day);

  switch (preset) {
    case "this_month":
      return {
        startDate: toIsoDate(year, month, 1),
        endDate: todayIso,
      };
    case "last_30": {
      const start = new Date(year, month, day - 29);
      return {
        startDate: toIsoDate(start.getFullYear(), start.getMonth(), start.getDate()),
        endDate: todayIso,
      };
    }
    case "this_quarter": {
      const quarterStartMonth = Math.floor(month / 3) * 3;
      return {
        startDate: toIsoDate(year, quarterStartMonth, 1),
        endDate: todayIso,
      };
    }
    case "ytd":
      return {
        startDate: toIsoDate(year, 0, 1),
        endDate: todayIso,
      };
    case "last_year":
      return {
        startDate: toIsoDate(year - 1, 0, 1),
        endDate: toIsoDate(year - 1, 11, 31),
      };
    case "all_time":
      return {
        startDate: "2020-01-01",
        endDate: todayIso,
      };
  }
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatYearMonthLabel(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const monthIdx = Number(match[2]) - 1;
  const label = SHORT_MONTHS[monthIdx];
  return label ? `${label} ${match[1]}` : ym;
}

export type AdminFinanceCsvReport =
  | "finance"
  | "finance_monthly"
  | "treasury"
  | "tax"
  | "1099";

export async function downloadAdminFinanceCsv(options: {
  getIdToken: () => Promise<string>;
  startDate: string;
  endDate: string;
  report: AdminFinanceCsvReport;
}): Promise<void> {
  const token = await options.getIdToken();
  const params = new URLSearchParams({
    startDate: options.startDate,
    endDate: options.endDate,
    report: options.report,
  });
  const res = await fetch(`${getApiBaseUrl()}/api/admin/finance/export.csv?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    let message = "Unable to export CSV report.";
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") || "";
  const filenameMatch = /filename="?([^"]+)"?/i.exec(disposition);
  const fallbackName =
    options.report === "tax"
      ? `platform-tax-remittance-${options.startDate}-to-${options.endDate}.csv`
      : options.report === "1099"
        ? `host-1099k-summary-${options.startDate}-to-${options.endDate}.csv`
        : options.report === "finance_monthly"
          ? `platform-finance-monthly-${options.startDate}-to-${options.endDate}.csv`
          : options.report === "treasury"
            ? `platform-treasury-obligations-${options.startDate}-to-${options.endDate}.csv`
            : `platform-finance-${options.startDate}-to-${options.endDate}.csv`;
  const filename = filenameMatch?.[1] ?? fallbackName;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
