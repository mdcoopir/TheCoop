import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { formatUsd } from "~/lib/platform-pricing";
import DateInput from "~/components/forms/DateInput";
import AdminFinanceCharts from "./AdminFinanceCharts";
import {
  computeAdminDatePreset,
  downloadAdminFinanceCsv,
  formatYearMonthLabel,
  type AdminDatePreset,
  type AdminFinanceCsvReport,
  type AdminFinanceSummary,
  type AdminTreasuryBucket,
} from "./admin-finance-helpers";

interface AdminFinanceSectionProps {
  getIdToken: () => Promise<string>;
  onOpenTaxTab?: () => void;
}

const FINANCE_PRESETS: Array<{ key: AdminDatePreset; label: string }> = [
  { key: "this_month", label: "This Month" },
  { key: "last_30", label: "Last 30 Days" },
  { key: "this_quarter", label: "This Quarter" },
  { key: "ytd", label: "YTD" },
  { key: "last_year", label: "Last Year" },
  { key: "all_time", label: "All Time" },
];

type PayoutFilter = "ALL" | "FAILED" | "HELD" | "PROCESSING" | "PAID" | "REFUNDED";
type TreasuryFilter = "ALL" | AdminTreasuryBucket;

function payoutBadgeClass(status: string): string {
  switch (status) {
    case "PAID":
      return "badge-success";
    case "HELD":
      return "badge-warning";
    case "PROCESSING":
      return "badge-info";
    case "FAILED":
      return "badge-error";
    case "REFUNDED":
      return "badge-ghost";
    default:
      return "badge-ghost";
  }
}

function bookingStatusBadgeClass(status: string): string {
  switch (status) {
    case "CONFIRMED":
    case "COMPLETED":
      return "badge-success badge-outline";
    case "CANCELLED":
    case "REFUNDED":
      return "badge-error badge-outline";
    default:
      return "badge-ghost";
  }
}

function treasuryBucketBadge(bucket: AdminTreasuryBucket): { label: string; cls: string } {
  switch (bucket) {
    case "FREE_AND_CLEAR":
      return { label: "Free & Clear", cls: "badge-success badge-outline" };
    case "HELD_OBLIGATION":
      return { label: "Held Payout", cls: "badge-warning badge-outline" };
    case "POTENTIAL_OBLIGATION":
      return { label: "Cancellable", cls: "badge-secondary badge-outline" };
    case "CANCELLED":
      return { label: "Cancelled", cls: "badge-ghost" };
  }
}

export default function AdminFinanceSection(props: AdminFinanceSectionProps) {
  const initialRange = computeAdminDatePreset("ytd");
  const [activePreset, setActivePreset] = createSignal<AdminDatePreset | "custom">("ytd");
  const [startDate, setStartDate] = createSignal(initialRange.startDate);
  const [endDate, setEndDate] = createSignal(initialRange.endDate);

  const [summary, setSummary] = createSignal<AdminFinanceSummary | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [exportingReport, setExportingReport] = createSignal<AdminFinanceCsvReport | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const [payoutFilter, setPayoutFilter] = createSignal<PayoutFilter>("ALL");
  const [treasuryFilter, setTreasuryFilter] = createSignal<TreasuryFilter>("ALL");
  const [txSearch, setTxSearch] = createSignal("");

  const loadFinance = async (from = startDate(), to = endDate()) => {
    setLoading(true);
    setError(null);
    try {
      const token = await props.getIdToken();
      const params = new URLSearchParams({ startDate: from, endDate: to });
      const res = await fetch(`${getApiBaseUrl()}/api/admin/finance?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as AdminFinanceSummary & { error?: string };
      if (!res.ok) {
        setError(data.error || "Unable to load platform finance summary.");
        setSummary(null);
        return;
      }
      setSummary(data);
    } catch {
      setError("Network error loading platform finance summary.");
      setSummary(null);
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => ({ from: startDate(), to: endDate() }),
    ({ from, to }) => {
      if (!from || !to) return;
      if (from > to) {
        setError("Start date must be on or before end date.");
        return;
      }
      void loadFinance(from, to);
    }
  );

  const applyPreset = (preset: AdminDatePreset) => {
    const range = computeAdminDatePreset(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleExportCsv = async (report: AdminFinanceCsvReport) => {
    setExportingReport(report);
    setError(null);
    try {
      await downloadAdminFinanceCsv({
        getIdToken: props.getIdToken,
        startDate: startDate(),
        endDate: endDate(),
        report,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export CSV.");
    } finally {
      setExportingReport(null);
    }
  };

  const filteredTransactions = createMemo(() => {
    const rows = summary()?.transactions ?? [];
    const statusFilter = payoutFilter();
    const bucketFilter = treasuryFilter();
    const q = txSearch().trim().toLowerCase();
    return rows.filter((tx) => {
      if (statusFilter !== "ALL" && tx.payoutStatus !== statusFilter) {
        return false;
      }
      if (bucketFilter !== "ALL" && tx.treasuryBucket !== bucketFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx.propertyTitle.toLowerCase().includes(q) ||
        tx.hostName.toLowerCase().includes(q) ||
        tx.hostEmail.toLowerCase().includes(q) ||
        tx.guestName.toLowerCase().includes(q) ||
        tx.propertyState.toLowerCase().includes(q)
      );
    });
  });

  const payoutStatusCounts = createMemo(() => {
    const rows = summary()?.transactions ?? [];
    const counts: Record<PayoutFilter, number> = {
      ALL: rows.length,
      FAILED: 0,
      HELD: 0,
      PROCESSING: 0,
      PAID: 0,
      REFUNDED: 0,
    };
    for (const tx of rows) {
      const key = tx.payoutStatus as PayoutFilter;
      if (key in counts) counts[key] += 1;
    }
    return counts;
  });

  const monthlyTotals = createMemo(() => {
    const rows = summary()?.monthly ?? [];
    return rows.reduce(
      (acc, r) => ({
        bookingsCount: acc.bookingsCount + r.bookingsCount,
        gmvCents: acc.gmvCents + r.gmvCents,
        serviceFeeCents: acc.serviceFeeCents + r.serviceFeeCents,
        adRevenueCents: acc.adRevenueCents + r.adRevenueCents,
        taxCollectedCents: acc.taxCollectedCents + r.taxCollectedCents,
        hostPayoutCents: acc.hostPayoutCents + r.hostPayoutCents,
      }),
      {
        bookingsCount: 0,
        gmvCents: 0,
        serviceFeeCents: 0,
        adRevenueCents: 0,
        taxCollectedCents: 0,
        hostPayoutCents: 0,
      }
    );
  });

  return (
    <section class="space-y-6">
      {/* Header & Controls */}
      <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-bold flex items-center gap-2">
              <TrendingUp class="w-5 h-5 text-primary" /> Platform Finance &amp; Treasury
            </h2>
            <p class="text-xs opacity-75">
              Live cash position (free &amp; clear vs. held obligations vs. cancellation exposure),
              financial activity charts, and CSV exports.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-sm gap-1.5"
              disabled={loading()}
              onClick={() => void loadFinance()}
            >
              <RefreshCw class={`w-3.5 h-3.5 ${loading() ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm gap-1.5"
              disabled={exportingReport() !== null || loading()}
              onClick={() => void handleExportCsv("treasury")}
            >
              <Download class="w-3.5 h-3.5" />
              {exportingReport() === "treasury" ? "Exporting..." : "Cash & Obligations CSV"}
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm gap-1.5"
              disabled={exportingReport() !== null || loading()}
              onClick={() => void handleExportCsv("finance_monthly")}
            >
              <FileSpreadsheet class="w-3.5 h-3.5" />
              {exportingReport() === "finance_monthly" ? "Exporting..." : "Monthly CSV"}
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm gap-1.5"
              disabled={exportingReport() !== null || loading()}
              onClick={() => void handleExportCsv("finance")}
            >
              <Download class="w-3.5 h-3.5" />
              {exportingReport() === "finance" ? "Exporting..." : "Transactions CSV"}
            </button>
          </div>
        </div>

        {/* Date Presets + Custom Pickers */}
        <div class="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-base-200">
          <div class="flex flex-wrap gap-1.5">
            <For each={FINANCE_PRESETS}>
              {(p) => (
                <button
                  type="button"
                  class={`btn btn-xs ${activePreset() === p.key ? "btn-primary" : "btn-ghost border border-base-300"}`}
                  onClick={() => applyPreset(p.key)}
                >
                  {p.label}
                </button>
              )}
            </For>
          </div>

          <div class="flex flex-wrap items-end gap-2">
            <div class="w-40">
              <span class="label-text text-[11px] font-semibold block mb-0.5">From</span>
              <DateInput
                size="xs"
                ariaLabel="Finance report start date"
                value={startDate()}
                max={endDate()}
                onChange={(iso) => {
                  setActivePreset("custom");
                  setStartDate(iso);
                }}
              />
            </div>
            <div class="w-40">
              <span class="label-text text-[11px] font-semibold block mb-0.5">To</span>
              <DateInput
                size="xs"
                ariaLabel="Finance report end date"
                value={endDate()}
                min={startDate()}
                onChange={(iso) => {
                  setActivePreset("custom");
                  setEndDate(iso);
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <Show when={error()}>
        {(msg) => (
          <div class="alert alert-error text-sm">
            <AlertTriangle class="w-4 h-4 shrink-0" />
            <span>{msg()}</span>
          </div>
        )}
      </Show>

      <Show when={!loading()} fallback={<div class="skeleton h-80 w-full rounded-box" />}>
        <Show when={summary()}>
          {(data) => (
            <div class="space-y-6">
              {/* Failed Payouts Callout */}
              <Show when={data().kpis.failedPayoutsCount > 0}>
                <div class="alert alert-error shadow-sm text-sm flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <AlertTriangle class="w-4 h-4 shrink-0" />
                    <span>
                      <strong>{data().kpis.failedPayoutsCount}</strong> host payout
                      {data().kpis.failedPayoutsCount === 1 ? "" : "s"} failed totaling{" "}
                      <strong>{formatUsd(data().kpis.hostPayoutFailedCents)}</strong>. Review the
                      payout queue below.
                    </span>
                  </div>
                  <button
                    type="button"
                    class="btn btn-xs btn-neutral"
                    onClick={() => setPayoutFilter("FAILED")}
                  >
                    View Failed Payouts
                  </button>
                </div>
              </Show>

              {/* LIVE TREASURY & OBLIGATIONS POSITION (3 Primary Buckets) */}
              <div class="space-y-3">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 class="font-bold text-base">Live Cash Position &amp; Obligations</h3>
                    <p class="text-xs opacity-75">
                      Real-time split across all active platform funds showing what is free &amp;
                      clear vs. held for payouts/taxes vs. at risk of cancellation refunds.
                    </p>
                  </div>
                  <span class="badge badge-outline text-xs">
                    Total Tracked: {formatUsd(data().treasury.totalFundsTrackedCents)}
                  </span>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Bucket 1: Free & Clear */}
                  <div class="card bg-base-100 border-2 border-success/50 shadow-sm p-5 space-y-3">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <p class="text-xs font-bold uppercase tracking-wide text-success flex items-center gap-1.5">
                          <CheckCircle2 class="w-4 h-4" /> Free &amp; Clear Cash
                        </p>
                        <p class="text-3xl font-extrabold text-success mt-1">
                          {formatUsd(data().treasury.freeAndClearCents)}
                        </p>
                      </div>
                      <span class="badge badge-success badge-sm">Unrestricted</span>
                    </div>
                    <p class="text-xs opacity-75">
                      Earned platform revenue with no remaining host payout or guest cancellation
                      refund obligations.
                    </p>
                    <div class="pt-2 border-t border-base-200 space-y-1.5 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">Settled Booking Service Fees</span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.settledBookingServiceFeesCents)}
                        </span>
                      </div>
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">Approved / Completed Ad Revenue</span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.settledAdRevenueCents)}
                        </span>
                      </div>
                      <div class="flex items-center justify-between text-[11px] opacity-70 pt-1">
                        <span>+ Recurring Membership Run-Rate</span>
                        <span>{formatUsd(data().subscriptions.estimatedMrrCents)}/mo</span>
                      </div>
                    </div>
                  </div>

                  {/* Bucket 2: Held for Fixed Obligations */}
                  <div class="card bg-base-100 border-2 border-warning/50 shadow-sm p-5 space-y-3">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <p class="text-xs font-bold uppercase tracking-wide text-warning flex items-center gap-1.5">
                          <Lock class="w-4 h-4" /> Held for Fixed Obligations
                        </p>
                        <p class="text-3xl font-extrabold text-warning mt-1">
                          {formatUsd(data().treasury.heldObligationsCents)}
                        </p>
                      </div>
                      <span class="badge badge-warning badge-sm">Restricted</span>
                    </div>
                    <p class="text-xs opacity-75">
                      Funds held on behalf of hosts (released the day after check-in) and lodging
                      taxes owed to tax authorities.
                    </p>
                    <div class="pt-2 border-t border-base-200 space-y-1.5 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">
                          Reservation Payouts Held ({data().treasury.heldHostPayoutsCount})
                        </span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.heldHostPayoutsWaitingReleaseCents)}
                        </span>
                      </div>
                      <Show when={data().treasury.nextPayoutReleaseDate}>
                        {(nextDate) => (
                          <div class="text-[11px] opacity-70">
                            Next scheduled host release:{" "}
                            <strong>{formatUsDate(nextDate())}</strong> (day after check-in)
                          </div>
                        )}
                      </Show>
                      <Show when={data().treasury.failedHostPayoutsOwedCents > 0}>
                        <div class="flex items-center justify-between text-error">
                          <span>
                            Failed Payouts Still Owed ({data().treasury.failedHostPayoutsCount})
                          </span>
                          <span class="font-semibold">
                            {formatUsd(data().treasury.failedHostPayoutsOwedCents)}
                          </span>
                        </div>
                      </Show>
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">Occupancy Taxes Held (Pass-Through)</span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.heldTaxesOwedCents)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bucket 3: Potential Obligations (Cancellations & Pending Ads) */}
                  <div class="card bg-base-100 border-2 border-secondary/50 shadow-sm p-5 space-y-3">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <p class="text-xs font-bold uppercase tracking-wide text-secondary flex items-center gap-1.5">
                          <ShieldAlert class="w-4 h-4" /> Potential Obligations
                        </p>
                        <p class="text-3xl font-extrabold text-secondary mt-1">
                          {formatUsd(data().treasury.potentialObligationsCents)}
                        </p>
                      </div>
                      <span class="badge badge-secondary badge-sm">At Risk</span>
                    </div>
                    <p class="text-xs opacity-75">
                      Platform revenue not yet free &amp; clear because upcoming cancellations or ad
                      moderation rejections could trigger refunds.
                    </p>
                    <div class="pt-2 border-t border-base-200 space-y-1.5 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">
                          Service Fees in Refund Window (
                          {data().treasury.bookingsWithServiceFeeAtRiskCount})
                        </span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.serviceFeesAtCancellationRiskCents)}
                        </span>
                      </div>
                      <div class="flex items-center justify-between">
                        <span class="opacity-75">
                          Ads Pending Review ({data().treasury.pendingReviewAdsCount})
                        </span>
                        <span class="font-semibold">
                          {formatUsd(data().treasury.pendingReviewAdsCents)}
                        </span>
                      </div>
                    </div>

                    {/* Guest Cancellation Contingency Sub-Box */}
                    <div class="rounded-box bg-secondary/10 border border-secondary/25 p-2.5 text-[11px] space-y-1">
                      <div class="flex items-center justify-between font-semibold">
                        <span>Max Guest Refund Exposure Today</span>
                        <span>
                          {formatUsd(
                            data().treasury.cancellationExposure.totalMaxRefundExposureCents
                          )}
                        </span>
                      </div>
                      <p class="opacity-80 leading-snug">
                        {data().treasury.cancellationExposure.cancellableBookingsCount} upcoming
                        cancellable stay
                        {data().treasury.cancellationExposure.cancellableBookingsCount === 1
                          ? ""
                          : "s"}{" "}
                        ({data().treasury.cancellationExposure.fullRefundWindowBookingsCount} full,{" "}
                        {data().treasury.cancellationExposure.partialRefundWindowBookingsCount}{" "}
                        partial). Includes{" "}
                        {formatUsd(
                          data().treasury.cancellationExposure.refundableHostPortionCents
                        )}{" "}
                        from Held Payouts +{" "}
                        {formatUsd(
                          data().treasury.cancellationExposure.refundableTaxPortionCents
                        )}{" "}
                        from Held Taxes.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Financial Activity Charts */}
              <AdminFinanceCharts summary={data()} />

              {/* Period KPI Cards (Filtered by Selected Date Range) */}
              <div class="space-y-2">
                <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                  Selected Period Activity ({formatUsDate(data().range.startDate)} –{" "}
                  {formatUsDate(data().range.endDate)})
                </p>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                    <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                      Gross Booking Volume (GMV)
                    </p>
                    <p class="text-2xl font-bold">{formatUsd(data().kpis.gmvCents)}</p>
                    <p class="text-xs opacity-75">
                      {data().kpis.confirmedBookingsCount} confirmed stay
                      {data().kpis.confirmedBookingsCount === 1 ? "" : "s"}
                      <Show when={data().kpis.cancelledBookingsCount > 0}>
                        {" "}
                        · {data().kpis.cancelledBookingsCount} cancelled
                      </Show>
                    </p>
                  </div>

                  <div class="card bg-base-100 border border-primary/40 shadow-sm p-4 space-y-1">
                    <p class="text-xs font-semibold uppercase tracking-wide text-primary">
                      Platform Revenue
                    </p>
                    <p class="text-2xl font-bold text-primary">
                      {formatUsd(data().kpis.platformRevenueCents)}
                    </p>
                    <p class="text-xs opacity-75">
                      Fees: {formatUsd(data().kpis.bookingServiceFeeCents)} · Ads:{" "}
                      {formatUsd(data().kpis.adRevenueCents)} ({data().kpis.paidAdCampaignsCount})
                    </p>
                  </div>

                  <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                    <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                      Host Payouts (Net)
                    </p>
                    <p class="text-2xl font-bold">{formatUsd(data().kpis.hostPayoutTotalCents)}</p>
                    <p class="text-xs opacity-75">
                      Paid: {formatUsd(data().kpis.hostPayoutPaidCents)} · Held:{" "}
                      {formatUsd(data().kpis.hostPayoutHeldCents)}
                    </p>
                  </div>

                  <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                    <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                      Occupancy Taxes Collected
                    </p>
                    <p class="text-2xl font-bold">{formatUsd(data().kpis.taxCollectedCents)}</p>
                    <div class="flex items-center justify-between gap-2 pt-0.5">
                      <span class="text-xs opacity-75">Pass-through lodging taxes</span>
                      <Show when={props.onOpenTaxTab}>
                        <button
                          type="button"
                          class="btn btn-link btn-xs px-0 h-auto min-h-0 gap-1 no-underline"
                          onClick={() => props.onOpenTaxTab?.()}
                        >
                          Tax &amp; 1099 <ArrowRight class="w-3 h-3" />
                        </button>
                      </Show>
                    </div>
                  </div>
                </div>
              </div>

              {/* Active Subscriptions & Recurring Revenue Snapshot */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 class="font-bold text-sm flex items-center gap-1.5">
                      <Sparkles class="w-4 h-4 text-primary" /> Active Subscriptions &amp; Boosts
                      (Live Snapshot)
                    </h3>
                    <p class="text-xs opacity-70">
                      Current active paid subscribers and featured property boosts at configured
                      monthly pricing.
                    </p>
                  </div>
                  <div class="badge badge-primary badge-outline font-semibold py-3 px-3">
                    Est. MRR: {formatUsd(data().subscriptions.estimatedMrrCents)}/mo
                  </div>
                </div>

                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div class="rounded-box bg-base-200/60 border border-base-300 p-3">
                    <p class="text-[11px] uppercase tracking-wide opacity-70">Guest Plus</p>
                    <p class="text-xl font-bold">{data().subscriptions.guestPlusCount}</p>
                  </div>
                  <div class="rounded-box bg-base-200/60 border border-base-300 p-3">
                    <p class="text-[11px] uppercase tracking-wide opacity-70">Host Plus</p>
                    <p class="text-xl font-bold">{data().subscriptions.hostPlusCount}</p>
                  </div>
                  <div class="rounded-box bg-base-200/60 border border-base-300 p-3">
                    <p class="text-[11px] uppercase tracking-wide opacity-70">Ad-Free Browsing</p>
                    <p class="text-xl font-bold">{data().subscriptions.adFreeCount}</p>
                  </div>
                  <div class="rounded-box bg-base-200/60 border border-base-300 p-3">
                    <p class="text-[11px] uppercase tracking-wide opacity-70">Featured Listings</p>
                    <p class="text-xl font-bold">{data().subscriptions.featuredPropertiesCount}</p>
                  </div>
                </div>
              </div>

              {/* Monthly Financial Breakdown */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 class="font-bold text-sm">Monthly Financial Breakdown</h3>
                    <p class="text-xs opacity-70">
                      Confirmed stays grouped by check-in month alongside paid self-serve ad
                      revenue.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs gap-1"
                    disabled={exportingReport() !== null}
                    onClick={() => void handleExportCsv("finance_monthly")}
                  >
                    <Download class="w-3 h-3" /> Export Monthly CSV
                  </button>
                </div>
                <Show
                  when={data().monthly.length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/50 p-6 text-center text-xs opacity-75">
                      No recognized revenue activity found between{" "}
                      {formatUsDate(data().range.startDate)} and{" "}
                      {formatUsDate(data().range.endDate)}.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-sm">
                      <thead>
                        <tr>
                          <th>Month</th>
                          <th class="text-right">Stays</th>
                          <th class="text-right">GMV</th>
                          <th class="text-right">Service Fees</th>
                          <th class="text-right">Ad Revenue</th>
                          <th class="text-right">Taxes</th>
                          <th class="text-right">Host Payouts</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={data().monthly}>
                          {(row) => (
                            <tr>
                              <td class="font-semibold">{formatYearMonthLabel(row.month)}</td>
                              <td class="text-right">{row.bookingsCount}</td>
                              <td class="text-right">{formatUsd(row.gmvCents)}</td>
                              <td class="text-right text-primary font-medium">
                                {formatUsd(row.serviceFeeCents)}
                              </td>
                              <td class="text-right">{formatUsd(row.adRevenueCents)}</td>
                              <td class="text-right">{formatUsd(row.taxCollectedCents)}</td>
                              <td class="text-right">{formatUsd(row.hostPayoutCents)}</td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                      <tfoot>
                        <tr class="font-bold border-t border-base-300">
                          <td>Total</td>
                          <td class="text-right">{monthlyTotals().bookingsCount}</td>
                          <td class="text-right">{formatUsd(monthlyTotals().gmvCents)}</td>
                          <td class="text-right text-primary">
                            {formatUsd(monthlyTotals().serviceFeeCents)}
                          </td>
                          <td class="text-right">{formatUsd(monthlyTotals().adRevenueCents)}</td>
                          <td class="text-right">{formatUsd(monthlyTotals().taxCollectedCents)}</td>
                          <td class="text-right">{formatUsd(monthlyTotals().hostPayoutCents)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </Show>
              </div>

              {/* Transactions & Host Payout Queue */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 class="font-bold text-sm">
                      Booking Transactions, Payout Releases &amp; Cancellation Exposure
                    </h3>
                    <p class="text-xs opacity-70">
                      Filter by payout state or treasury bucket to audit held funds and refund
                      exposure per reservation.
                    </p>
                  </div>
                  <label class="input input-bordered input-xs flex items-center gap-1.5 w-64">
                    <Search class="w-3.5 h-3.5 opacity-60" />
                    <input
                      type="text"
                      placeholder="Filter property, host, guest, state..."
                      value={txSearch()}
                      onInput={(e) => setTxSearch(e.currentTarget.value)}
                    />
                  </label>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap gap-1.5">
                    <For
                      each={
                        ["ALL", "FAILED", "HELD", "PROCESSING", "PAID", "REFUNDED"] as PayoutFilter[]
                      }
                    >
                      {(status) => (
                        <button
                          type="button"
                          class={`btn btn-xs ${
                            payoutFilter() === status
                              ? status === "FAILED"
                                ? "btn-error"
                                : "btn-primary"
                              : "btn-ghost border border-base-300"
                          }`}
                          onClick={() => setPayoutFilter(status)}
                        >
                          {status} ({payoutStatusCounts()[status]})
                        </button>
                      )}
                    </For>
                  </div>

                  <div class="flex flex-wrap gap-1.5">
                    <For
                      each={
                        [
                          { key: "ALL", label: "All Buckets" },
                          { key: "POTENTIAL_OBLIGATION", label: "Cancellable" },
                          { key: "HELD_OBLIGATION", label: "Held Payout" },
                          { key: "FREE_AND_CLEAR", label: "Free & Clear" },
                        ] as Array<{ key: TreasuryFilter; label: string }>
                      }
                    >
                      {(item) => (
                        <button
                          type="button"
                          class={`btn btn-xs ${
                            treasuryFilter() === item.key
                              ? "btn-secondary"
                              : "btn-ghost border border-base-300"
                          }`}
                          onClick={() => setTreasuryFilter(item.key)}
                        >
                          {item.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <Show
                  when={filteredTransactions().length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/50 p-6 text-center text-xs opacity-75">
                      No transactions match the current filter.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-xs">
                      <thead>
                        <tr>
                          <th>Stay Dates</th>
                          <th>Payout Release</th>
                          <th>Property</th>
                          <th>Host</th>
                          <th>Booking / Policy</th>
                          <th>Payout</th>
                          <th>Treasury</th>
                          <th class="text-right">Gross Total</th>
                          <th class="text-right">Service Fee</th>
                          <th class="text-right">Refund Exposure</th>
                          <th class="text-right">Host Net</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={filteredTransactions()}>
                          {(tx) => {
                            const bucket = treasuryBucketBadge(tx.treasuryBucket);
                            return (
                              <tr>
                                <td class="whitespace-nowrap">
                                  {formatUsDate(tx.checkIn)} – {formatUsDate(tx.checkOut)}
                                </td>
                                <td class="whitespace-nowrap text-xs opacity-80">
                                  {formatUsDate(tx.payoutReleaseDate)}
                                </td>
                                <td>
                                  <div
                                    class="font-medium max-w-[160px] truncate"
                                    title={tx.propertyTitle}
                                  >
                                    {tx.propertyTitle}
                                  </div>
                                  <div class="text-[10px] opacity-65">
                                    {tx.propertyState} · Guest: {tx.guestName}
                                  </div>
                                </td>
                                <td>
                                  <div class="font-medium">{tx.hostName}</div>
                                  <div class="text-[10px] opacity-65">{tx.hostEmail}</div>
                                </td>
                                <td>
                                  <span
                                    class={`badge badge-xs ${bookingStatusBadgeClass(tx.status)}`}
                                  >
                                    {tx.status}
                                  </span>
                                  <div class="text-[10px] opacity-65 mt-0.5">
                                    {tx.cancellationPolicy}
                                  </div>
                                </td>
                                <td>
                                  <span
                                    class={`badge badge-xs ${payoutBadgeClass(tx.payoutStatus)}`}
                                  >
                                    {tx.payoutStatus}
                                  </span>
                                </td>
                                <td>
                                  <span class={`badge badge-xs ${bucket.cls}`}>{bucket.label}</span>
                                </td>
                                <td class="text-right font-medium">
                                  {formatUsd(tx.totalAmountCents)}
                                </td>
                                <td class="text-right">
                                  <div class="text-primary">{formatUsd(tx.serviceFeeCents)}</div>
                                  <Show when={tx.serviceFeeAtRiskCents > 0}>
                                    <div class="text-[10px] text-secondary">
                                      At risk: {formatUsd(tx.serviceFeeAtRiskCents)}
                                    </div>
                                  </Show>
                                </td>
                                <td class="text-right">
                                  <Show
                                    when={tx.cancellationRefundExposureCents > 0}
                                    fallback={<span class="opacity-50">$0.00</span>}
                                  >
                                    <span class="font-medium text-secondary">
                                      {formatUsd(tx.cancellationRefundExposureCents)}
                                    </span>
                                  </Show>
                                </td>
                                <td class="text-right font-semibold">
                                  {formatUsd(tx.hostPayoutCents)}
                                </td>
                              </tr>
                            );
                          }}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </Show>
    </section>
  );
}
