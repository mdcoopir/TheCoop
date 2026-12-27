import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  DollarSign,
  Download,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  TrendingUp,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { formatUsd } from "~/lib/platform-pricing";
import { formatUsDate } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

type TaxRuleType = "PERCENTAGE" | "FLAT_PER_NIGHT" | "FLAT_PER_STAY";
type ExportReportKind = "bookings" | "taxes" | "monthly";

interface BookingTaxLineItem {
  ruleId: string;
  name: string;
  taxType: TaxRuleType;
  rateBasisPoints: number;
  flatAmountCents: number;
  amountCents: number;
}

interface HostPropertyOption {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
  status: string;
}

interface PropertyTaxRule {
  id: string;
  propertyId: string;
  name: string;
  taxType: TaxRuleType | string;
  rateBasisPoints: number;
  flatAmountCents: number;
  appliesToCleaningFee: boolean;
  isActive: boolean;
}

interface FinancialLedgerItem {
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  status: string;
  payoutStatus: string;
  payoutAt: string | null;
  accommodationCents: number;
  cleaningCents: number;
  taxTotalCents: number;
  taxLineItems: BookingTaxLineItem[];
  serviceFeeCents: number;
  guestTotalCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
}

interface MonthlyFinancialPoint {
  month: string;
  label: string;
  bookingsCount: number;
  bookedNights: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
  cleaningCents: number;
  taxCollectedCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
  payoutPaidCents: number;
  payoutHeldCents: number;
}

interface PropertyFinancialBreakdown {
  propertyId: string;
  propertyTitle: string;
  location: string;
  status: string;
  pricingStrategy?: string | null;
  bookingsCount: number;
  bookedNights: number;
  blockedNights?: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
  cleaningCents: number;
  taxCollectedCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
}

interface PricingStrategyFinancialBreakdown {
  strategyGroup: "AI_DYNAMIC" | "MANUAL";
  label: string;
  propertiesCount: number;
  bookingsCount: number;
  bookedNights: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
}

interface TaxSummaryRow {
  propertyId: string;
  propertyTitle: string;
  location: string;
  taxName: string;
  taxType: TaxRuleType;
  rateLabel: string;
  bookingsCount: number;
  taxableRevenueCents: number;
  totalTaxCents: number;
}

interface HostFinancialReport {
  startDate: string;
  endDate: string;
  propertyId: string | null;
  summary: {
    grossBookingVolumeCents: number;
    accommodationRevenueCents: number;
    cleaningFeeRevenueCents: number;
    netHostEarningsExclTaxCents: number;
    taxCollectedCents: number;
    totalHostPayoutInclTaxCents: number;
    payoutPaidCents: number;
    payoutHeldCents: number;
    platformServiceFeeCents: number;
    confirmedBookingsCount: number;
    cancelledBookingsCount: number;
    bookedNights: number;
    blockedNights?: number;
    availableNights: number;
    occupancyPercent: number;
    adrCents: number;
    revParCents: number;
  };
  monthly: MonthlyFinancialPoint[];
  byProperty: PropertyFinancialBreakdown[];
  byPricingStrategy?: PricingStrategyFinancialBreakdown[];
  taxSummary: TaxSummaryRow[];
  ledger: FinancialLedgerItem[];
}

interface FinancialsApiResponse {
  report: HostFinancialReport;
  properties: HostPropertyOption[];
  taxRules: PropertyTaxRule[];
}

function isoDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function computePresetDates(
  preset: "YTD" | "LAST_90_DAYS" | "THIS_MONTH" | "LAST_MONTH" | "LAST_12_MONTHS" | "LAST_YEAR"
): { startDate: string; endDate: string } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();

  if (preset === "LAST_90_DAYS") {
    const start = new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000);
    return { startDate: isoDateUtc(start), endDate: isoDateUtc(now) };
  }
  if (preset === "THIS_MONTH") {
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 0));
    return { startDate: isoDateUtc(start), endDate: isoDateUtc(end) };
  }
  if (preset === "LAST_MONTH") {
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    return { startDate: isoDateUtc(start), endDate: isoDateUtc(end) };
  }
  if (preset === "LAST_12_MONTHS") {
    const start = new Date(Date.UTC(y - 1, m, now.getUTCDate()));
    return { startDate: isoDateUtc(start), endDate: isoDateUtc(now) };
  }
  if (preset === "LAST_YEAR") {
    return { startDate: `${y - 1}-01-01`, endDate: `${y - 1}-12-31` };
  }
  return { startDate: `${y}-01-01`, endDate: isoDateUtc(now) };
}

function formatTaxRateLabel(rule: {
  taxType: string;
  rateBasisPoints: number;
  flatAmountCents: number;
}): string {
  if (rule.taxType === "FLAT_PER_NIGHT") {
    return `${formatUsd(rule.flatAmountCents)}/night`;
  }
  if (rule.taxType === "FLAT_PER_STAY") {
    return `${formatUsd(rule.flatAmountCents)}/stay`;
  }
  return `${(rule.rateBasisPoints / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "CONFIRMED":
    case "COMPLETED":
    case "PAID":
      return "badge-success";
    case "PROCESSING":
    case "HELD":
      return "badge-warning";
    case "CANCELLED":
    case "REFUNDED":
    case "FAILED":
      return "badge-error";
    default:
      return "badge-ghost";
  }
}

export default function HostFinancialsPanel() {
  const { user, getIdToken } = useAuth();

  const initialWindow = computePresetDates("YTD");
  const [activePreset, setActivePreset] = createSignal<string>("YTD");
  const [startDate, setStartDate] = createSignal(initialWindow.startDate);
  const [endDate, setEndDate] = createSignal(initialWindow.endDate);
  const [selectedPropertyId, setSelectedPropertyId] = createSignal("");
  const [reloadTick, setReloadTick] = createSignal(0);

  const [loading, setLoading] = createSignal(true);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [report, setReport] = createSignal<HostFinancialReport | null>(null);
  const [propertiesList, setPropertiesList] = createSignal<HostPropertyOption[]>([]);
  const [taxRules, setTaxRules] = createSignal<PropertyTaxRule[]>([]);
  const [exportingKind, setExportingKind] = createSignal<ExportReportKind | null>(null);

  // Local Tax Rule Manager state
  const [taxManagerPropertyId, setTaxManagerPropertyId] = createSignal("");
  const [newTaxName, setNewTaxName] = createSignal("");
  const [newTaxType, setNewTaxType] = createSignal<TaxRuleType>("PERCENTAGE");
  const [newTaxRatePercent, setNewTaxRatePercent] = createSignal("6.5");
  const [newTaxFlatDollars, setNewTaxFlatDollars] = createSignal("5.00");
  const [newTaxAppliesToCleaning, setNewTaxAppliesToCleaning] = createSignal(true);
  const [savingTaxRule, setSavingTaxRule] = createSignal(false);
  const actionFb = createActionFeedback();
  const [busyTaxRuleId, setBusyTaxRuleId] = createSignal<string | null>(null);

  // Keep tax manager property selector synchronized when properties load or filter changes
  createEffect(
    () => ({
      filterId: selectedPropertyId(),
      props: propertiesList(),
      currentTaxPropId: taxManagerPropertyId(),
    }),
    ({ filterId, props, currentTaxPropId }) => {
      if (filterId) {
        if (currentTaxPropId !== filterId) setTaxManagerPropertyId(filterId);
        return;
      }
      if (!currentTaxPropId && props.length > 0 && props[0]) {
        setTaxManagerPropertyId(props[0].id);
      }
    }
  );

  // Load financial summary whenever auth, dates, property filter, or manual reload changes
  createEffect(
    () => ({
      userId: user()?.id ?? null,
      start: startDate(),
      end: endDate(),
      propId: selectedPropertyId(),
      tick: reloadTick(),
    }),
    ({ userId, start, end, propId }) => {
      if (!userId) {
        setLoading(false);
        return;
      }
      if (!start || !end || start > end) {
        setErrorMsg("End date must be on or after start date.");
        return;
      }

      const controller = new AbortController();
      setLoading(true);
      setErrorMsg(null);

      void (async () => {
        try {
          const token = await getIdToken();
          const params = new URLSearchParams({
            startDate: start,
            endDate: end,
          });
          if (propId) params.set("propertyId", propId);

          const res = await fetch(
            `${getApiBaseUrl()}/api/financials/host/summary?${params.toString()}`,
            {
              headers: { Authorization: `Bearer ${token}` },
              signal: controller.signal,
            }
          );

          const data = (await res.json()) as FinancialsApiResponse & { error?: string };
          if (!res.ok || !data.report) {
            setErrorMsg(data.error || "Unable to load host financial report.");
            return;
          }

          setReport(data.report);
          setPropertiesList(data.properties ?? []);
          setTaxRules(data.taxRules ?? []);
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          setErrorMsg("Network error loading host financial report.");
        } finally {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        }
      })();

      return () => controller.abort();
    }
  );

  const applyPreset = (
    preset: "YTD" | "LAST_90_DAYS" | "THIS_MONTH" | "LAST_MONTH" | "LAST_12_MONTHS" | "LAST_YEAR"
  ) => {
    const range = computePresetDates(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleDownloadCsv = async (kind: ExportReportKind) => {
    setExportingKind(kind);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const params = new URLSearchParams({
        report: kind,
        startDate: startDate(),
        endDate: endDate(),
      });
      if (selectedPropertyId()) params.set("propertyId", selectedPropertyId());

      const res = await fetch(
        `${getApiBaseUrl()}/api/financials/host/export.csv?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: "error",
          text: errData.error || "Failed to generate CSV export.",
        });
        return;
      }

      const csvText = await res.text();
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const prefix =
        kind === "taxes"
          ? "vmp-host-tax-report"
          : kind === "monthly"
            ? "vmp-host-monthly-occupancy"
            : "vmp-host-earnings-ledger";
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${prefix}-${startDate()}-to-${endDate()}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setFeedback({
        type: "success",
        text: `Downloaded ${anchor.download}.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error exporting CSV report." });
    } finally {
      setExportingKind(null);
    }
  };

  const taxRulesForSelectedProperty = createMemo(() => {
    const pid = taxManagerPropertyId();
    if (!pid) return [];
    return taxRules().filter((r) => r.propertyId === pid);
  });

  const maxMonthlyEarningsCents = createMemo(() => {
    const pts = report()?.monthly ?? [];
    let maxVal = 0;
    for (const p of pts) {
      if (p.netHostEarningsExclTaxCents > maxVal) {
        maxVal = p.netHostEarningsExclTaxCents;
      }
    }
    return Math.max(maxVal, 1);
  });

  const applyTaxPreset = (
    name: string,
    taxType: TaxRuleType,
    ratePercent: string,
    flatDollars: string,
    appliesToCleaning: boolean
  ) => {
    setNewTaxName(name);
    setNewTaxType(taxType);
    setNewTaxRatePercent(ratePercent);
    setNewTaxFlatDollars(flatDollars);
    setNewTaxAppliesToCleaning(appliesToCleaning);
  };

  const handleCreateTaxRule = async (e: Event) => {
    e.preventDefault();
    const pid = taxManagerPropertyId();
    if (!pid) {
      setFeedback({ type: "error", text: "Select a property before adding a local tax rule." });
      return;
    }

    const trimmedName = newTaxName().trim();
    if (trimmedName.length < 2) {
      setFeedback({ type: "error", text: "Enter a descriptive tax name (e.g. State Lodging Tax)." });
      return;
    }

    const taxType = newTaxType();
    const rateBasisPoints =
      taxType === "PERCENTAGE"
        ? Math.round((Number.parseFloat(newTaxRatePercent()) || 0) * 100)
        : 0;
    const flatAmountCents =
      taxType !== "PERCENTAGE"
        ? Math.round((Number.parseFloat(newTaxFlatDollars()) || 0) * 100)
        : 0;

    if (taxType === "PERCENTAGE" && (rateBasisPoints <= 0 || rateBasisPoints > 5000)) {
      setFeedback({ type: "error", text: "Percentage tax rate must be between 0.01% and 50%." });
      return;
    }
    if (taxType !== "PERCENTAGE" && (flatAmountCents <= 0 || flatAmountCents > 100_000)) {
      setFeedback({ type: "error", text: "Flat tax amount must be between $0.01 and $1,000.00." });
      return;
    }

    setSavingTaxRule(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/financials/properties/${pid}/taxes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: trimmedName,
          taxType,
          rateBasisPoints,
          flatAmountCents,
          appliesToCleaningFee: newTaxAppliesToCleaning(),
          isActive: true,
        }),
      });
      const data = (await res.json()) as { taxRule?: PropertyTaxRule; error?: string };
      if (!res.ok || !data.taxRule) {
        setFeedback({ type: "error", text: data.error || "Unable to save local tax rule." });
        return;
      }

      setTaxRules((prev) =>
        [...prev, data.taxRule!].sort((a, b) => a.name.localeCompare(b.name))
      );
      setNewTaxName("");
      actionFb.markDone("addTax");
      setFeedback({
        type: "success",
        text: `Added "${data.taxRule.name}" — it will now appear itemized at guest checkout.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error adding local tax rule." });
    } finally {
      setSavingTaxRule(false);
    }
  };

  const handleToggleTaxRule = async (rule: PropertyTaxRule) => {
    setBusyTaxRuleId(rule.id);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/financials/properties/${rule.propertyId}/taxes/${rule.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ isActive: !rule.isActive }),
        }
      );
      const data = (await res.json()) as { taxRule?: PropertyTaxRule; error?: string };
      if (!res.ok || !data.taxRule) {
        setFeedback({ type: "error", text: data.error || "Unable to update tax rule." });
        return;
      }
      setTaxRules((prev) => prev.map((r) => (r.id === rule.id ? data.taxRule! : r)));
      setFeedback({
        type: "success",
        text: `"${rule.name}" is now ${data.taxRule.isActive ? "Active" : "Paused"}.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error updating tax rule." });
    } finally {
      setBusyTaxRuleId(null);
    }
  };

  const handleDeleteTaxRule = async (rule: PropertyTaxRule) => {
    setBusyTaxRuleId(rule.id);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/financials/properties/${rule.propertyId}/taxes/${rule.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as { deletedId?: string; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to delete tax rule." });
        return;
      }
      setTaxRules((prev) => prev.filter((r) => r.id !== rule.id));
      setFeedback({
        type: "success",
        text: `Removed "${rule.name}". Past bookings keep their original tax snapshot.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error deleting tax rule." });
    } finally {
      setBusyTaxRuleId(null);
    }
  };

  return (
    <div class="space-y-6">
      {/* Panel Header & CSV Exports */}
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1">
          <h2 class="text-xl font-bold flex items-center gap-2">
            <BarChart3 class="w-5 h-5 text-primary" /> Earnings, Occupancy &amp; Tax Reporting
          </h2>
          <p class="text-sm opacity-75">
            Track revenue, occupancy rate, ADR, RevPAR, Stripe payouts, and itemized local lodging
            taxes with one-click CSV exports.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm gap-1.5"
            disabled={loading()}
            onClick={() => setReloadTick((t) => t + 1)}
          >
            <RefreshCw class={`w-4 h-4 ${loading() ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm gap-1.5"
            disabled={loading() || exportingKind() !== null}
            onClick={() => void handleDownloadCsv("bookings")}
          >
            <Download class="w-4 h-4" />
            {exportingKind() === "bookings" ? "Exporting..." : "Bookings Ledger CSV"}
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm gap-1.5"
            disabled={loading() || exportingKind() !== null}
            onClick={() => void handleDownloadCsv("taxes")}
          >
            <Receipt class="w-4 h-4" />
            {exportingKind() === "taxes" ? "Exporting..." : "Local Tax Report CSV"}
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm gap-1.5"
            disabled={loading() || exportingKind() !== null}
            onClick={() => void handleDownloadCsv("monthly")}
          >
            <TrendingUp class="w-4 h-4" />
            {exportingKind() === "monthly" ? "Exporting..." : "Monthly Occupancy CSV"}
          </button>
        </div>
      </div>

      {/* Sign-in Prompt if Unauthenticated */}
      <Show when={!user() && !loading()}>
        <div class="alert alert-warning">
          <span>Please sign in to your host account to view earnings and tax reports.</span>
          <a href="/login?redirect=/dashboard/financials" class="btn btn-sm btn-primary">
            Sign In
          </a>
        </div>
      </Show>

      {/* Feedback Banner */}
      <Show when={feedback()}>
        {(msg) => (
          <div
            class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm py-2.5`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show when={errorMsg()}>
        <div class="alert alert-error text-sm">
          <span>{errorMsg()}</span>
        </div>
      </Show>

      {/* Date Range & Property Filter Bar */}
      <section class="card bg-base-100 border border-base-300 shadow-sm">
        <div class="card-body p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-xs font-semibold uppercase opacity-60 mr-1 flex items-center gap-1">
                <Calendar class="w-3.5 h-3.5" /> Period:
              </span>
              {(
                [
                  ["LAST_90_DAYS", "Last 90 Days"],
                  ["YTD", "Year to Date"],
                  ["THIS_MONTH", "This Month"],
                  ["LAST_MONTH", "Last Month"],
                  ["LAST_12_MONTHS", "Last 12 Months"],
                  ["LAST_YEAR", "Last Year"],
                ] as const
              ).map(([key, label]) => (
                <button
                  type="button"
                  class={`btn btn-xs ${activePreset() === key ? "btn-primary" : "btn-outline"}`}
                  onClick={() => applyPreset(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="flex items-center gap-1.5 text-xs">
                <span class="opacity-70 font-medium">From</span>
                <DateInput
                  size="xs"
                  ariaLabel="From date"
                  class="w-36"
                  value={startDate()}
                  onChange={(next) => {
                    setActivePreset("CUSTOM");
                    setStartDate(next);
                  }}
                />
              </div>
              <div class="flex items-center gap-1.5 text-xs">
                <span class="opacity-70 font-medium">To</span>
                <DateInput
                  size="xs"
                  ariaLabel="To date"
                  class="w-36"
                  value={endDate()}
                  onChange={(next) => {
                    setActivePreset("CUSTOM");
                    setEndDate(next);
                  }}
                />
              </div>
              <select
                aria-label="Filter by property"
                class="select select-bordered select-xs min-w-[180px]"
                value={selectedPropertyId()}
                onChange={(e) => setSelectedPropertyId(e.currentTarget.value)}
              >
                <option value="">All Properties ({propertiesList().length})</option>
                <For each={propertiesList()}>
                  {(prop) => (
                    <option value={prop.id}>
                      {prop.title} ({prop.city}, {prop.stateProvince})
                    </option>
                  )}
                </For>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Loading Indicator */}
      <Show when={loading()}>
        <div class="flex items-center justify-center py-12 gap-3">
          <span class="loading loading-spinner loading-md text-primary" />
          <span class="text-sm opacity-75">Calculating earnings, occupancy, and tax totals...</span>
        </div>
      </Show>

      <Show when={!loading() && report()}>
        {(rep) => (
          <>
            {/* 6 KPI Summary Cards */}
            <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Net Host Earnings */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>Net Host Earnings (Excl. Tax)</span>
                    <DollarSign class="w-4 h-4 text-success" />
                  </div>
                  <div class="text-2xl font-bold mt-1 text-success">
                    {formatUsd(rep().summary.netHostEarningsExclTaxCents)}
                  </div>
                  <div class="text-xs opacity-75 mt-1">
                    Accommodation {formatUsd(rep().summary.accommodationRevenueCents)} + Cleaning{" "}
                    {formatUsd(rep().summary.cleaningFeeRevenueCents)}
                  </div>
                </div>
              </div>

              {/* 2. Host Payouts (Paid vs Held) */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>Host Payouts (Incl. Tax)</span>
                    <CheckCircle2 class="w-4 h-4 text-primary" />
                  </div>
                  <div class="text-2xl font-bold mt-1">
                    {formatUsd(rep().summary.totalHostPayoutInclTaxCents)}
                  </div>
                  <div class="text-xs opacity-75 mt-1 flex flex-wrap gap-x-3">
                    <span class="text-success font-medium">
                      Paid: {formatUsd(rep().summary.payoutPaidCents)}
                    </span>
                    <span class="text-warning font-medium">
                      Held/Pending: {formatUsd(rep().summary.payoutHeldCents)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. Local Taxes Collected */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>Local Taxes Collected</span>
                    <Receipt class="w-4 h-4 text-secondary" />
                  </div>
                  <div class="text-2xl font-bold mt-1 text-secondary">
                    {formatUsd(rep().summary.taxCollectedCents)}
                  </div>
                  <div class="text-xs opacity-75 mt-1">
                    Remittable occupancy &amp; lodging taxes across{" "}
                    {rep().taxSummary.length} tax line{rep().taxSummary.length === 1 ? "" : "s"}
                  </div>
                </div>
              </div>

              {/* 4. Occupancy Rate */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>Occupancy Rate</span>
                    <Percent class="w-4 h-4 text-info" />
                  </div>
                  <div class="text-2xl font-bold mt-1 text-info">
                    {rep().summary.occupancyPercent.toFixed(1)}%
                  </div>
                  <div class="text-xs opacity-75 mt-1">
                    {rep().summary.bookedNights} booked / {rep().summary.availableNights} sellable
                    nights
                    {(rep().summary.blockedNights ?? 0) > 0
                      ? ` (${rep().summary.blockedNights} owner/maint blocked)`
                      : ""}
                  </div>
                </div>
              </div>

              {/* 5. ADR */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>Average Daily Rate (ADR)</span>
                    <TrendingUp class="w-4 h-4 text-accent" />
                  </div>
                  <div class="text-2xl font-bold mt-1">{formatUsd(rep().summary.adrCents)}</div>
                  <div class="text-xs opacity-75 mt-1">
                    Average accommodation revenue per booked night
                  </div>
                </div>
              </div>

              {/* 6. RevPAR & Bookings */}
              <div class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-4">
                  <div class="flex items-center justify-between text-xs font-semibold uppercase opacity-65">
                    <span>RevPAR &amp; Bookings</span>
                    <Building2 class="w-4 h-4 text-primary" />
                  </div>
                  <div class="text-2xl font-bold mt-1">{formatUsd(rep().summary.revParCents)}</div>
                  <div class="text-xs opacity-75 mt-1">
                    {rep().summary.confirmedBookingsCount} confirmed stay
                    {rep().summary.confirmedBookingsCount === 1 ? "" : "s"}
                    {rep().summary.cancelledBookingsCount > 0
                      ? ` · ${rep().summary.cancelledBookingsCount} cancelled`
                      : ""}
                  </div>
                </div>
              </div>
            </section>

            {/* AI Smart Pricing vs. Manual Pricing RevPAR Comparison */}
            <Show when={(rep().byPricingStrategy?.length ?? 0) > 0}>
              <section class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-lg font-bold">Pricing Strategy Performance (RevPAR &amp; ADR)</h2>
                      <p class="text-xs opacity-70">
                        Compares bookings priced with AI Smart Pricing against manual/standard rates
                        using true sellable nights (owner &amp; maintenance blocks excluded).
                      </p>
                    </div>
                  </div>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <For each={rep().byPricingStrategy ?? []}>
                      {(row) => (
                        <div
                          class={`rounded-box border p-4 space-y-2 ${
                            row.strategyGroup === "AI_DYNAMIC"
                              ? "border-primary/40 bg-primary/5"
                              : "border-base-300 bg-base-200/40"
                          }`}
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span class="font-semibold text-sm">{row.label}</span>
                            <span class="badge badge-sm badge-outline">
                              {row.propertiesCount} listing{row.propertiesCount === 1 ? "" : "s"} ·{" "}
                              {row.bookingsCount} stay{row.bookingsCount === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div class="grid grid-cols-3 gap-2 pt-1">
                            <div>
                              <div class="text-[11px] uppercase opacity-65">RevPAR</div>
                              <div class="text-lg font-bold">{formatUsd(row.revParCents)}</div>
                            </div>
                            <div>
                              <div class="text-[11px] uppercase opacity-65">ADR</div>
                              <div class="text-lg font-bold">{formatUsd(row.adrCents)}</div>
                            </div>
                            <div>
                              <div class="text-[11px] uppercase opacity-65">Occupancy</div>
                              <div class="text-lg font-bold">{row.occupancyPercent.toFixed(1)}%</div>
                            </div>
                          </div>
                          <div class="text-[11px] opacity-70">
                            {row.bookedNights} booked / {row.availableNights} sellable nights ·{" "}
                            {formatUsd(row.accommodationCents)} accommodation revenue
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </section>
            </Show>

            {/* Monthly Revenue & Occupancy Chart + Table */}
            <section class="card bg-base-100 border border-base-300 shadow-sm">
              <div class="card-body p-5 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-lg font-bold">Monthly Earnings &amp; Occupancy</h2>
                    <p class="text-xs opacity-70">
                      Net earnings (excl. tax) and exact night-overlap occupancy rate by month.
                    </p>
                  </div>
                  <span class="badge badge-outline badge-sm">
                    {formatUsDate(rep().startDate)} to {formatUsDate(rep().endDate)}
                  </span>
                </div>

                {/* Visual Proportional Bar Chart */}
                <Show when={rep().monthly.length > 0}>
                  <div class="space-y-2.5">
                    <For each={rep().monthly}>
                      {(m) => {
                        const earningsPct = () =>
                          Math.round(
                            (m.netHostEarningsExclTaxCents / maxMonthlyEarningsCents()) * 100
                          );
                        return (
                          <div class="grid grid-cols-12 items-center gap-2 text-xs">
                            <div class="col-span-3 sm:col-span-2 font-medium truncate">
                              {m.label}
                            </div>
                            <div class="col-span-6 sm:col-span-7 space-y-1">
                              <div class="w-full h-3 bg-base-200 rounded-full overflow-hidden">
                                <div
                                  class="h-full bg-primary rounded-full transition-all"
                                  style={{ width: `${Math.max(m.netHostEarningsExclTaxCents > 0 ? 3 : 0, earningsPct())}%` }}
                                  title={`Net Earnings: ${formatUsd(m.netHostEarningsExclTaxCents)}`}
                                />
                              </div>
                              <div class="w-full h-2 bg-base-200 rounded-full overflow-hidden">
                                <div
                                  class="h-full bg-info/80 rounded-full transition-all"
                                  style={{ width: `${Math.min(100, m.occupancyPercent)}%` }}
                                  title={`Occupancy: ${m.occupancyPercent.toFixed(1)}%`}
                                />
                              </div>
                            </div>
                            <div class="col-span-3 text-right">
                              <div class="font-semibold">
                                {formatUsd(m.netHostEarningsExclTaxCents)}
                              </div>
                              <div class="opacity-70">{m.occupancyPercent.toFixed(1)}% occ.</div>
                            </div>
                          </div>
                        );
                      }}
                    </For>
                    <div class="flex flex-wrap items-center gap-4 pt-1 text-[11px] opacity-70">
                      <span class="flex items-center gap-1.5">
                        <span class="w-3 h-2 rounded-full bg-primary inline-block" /> Net Host
                        Earnings (Excl. Tax)
                      </span>
                      <span class="flex items-center gap-1.5">
                        <span class="w-3 h-2 rounded-full bg-info/80 inline-block" /> Occupancy %
                      </span>
                    </div>
                  </div>
                </Show>

                {/* Monthly Data Table */}
                <div class="overflow-x-auto">
                  <table class="table table-xs sm:table-sm table-zebra w-full">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th class="text-right">Stays</th>
                        <th class="text-right">Nights</th>
                        <th class="text-right">Occupancy</th>
                        <th class="text-right">ADR</th>
                        <th class="text-right">RevPAR</th>
                        <th class="text-right">Local Taxes</th>
                        <th class="text-right">Net Earnings</th>
                        <th class="text-right">Host Payout</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={rep().monthly}>
                        {(m) => (
                          <tr>
                            <td class="font-medium whitespace-nowrap">{m.label}</td>
                            <td class="text-right">{m.bookingsCount}</td>
                            <td class="text-right">
                              {m.bookedNights}/{m.availableNights}
                            </td>
                            <td class="text-right">{m.occupancyPercent.toFixed(1)}%</td>
                            <td class="text-right">{formatUsd(m.adrCents)}</td>
                            <td class="text-right">{formatUsd(m.revParCents)}</td>
                            <td class="text-right">{formatUsd(m.taxCollectedCents)}</td>
                            <td class="text-right font-semibold text-success">
                              {formatUsd(m.netHostEarningsExclTaxCents)}
                            </td>
                            <td class="text-right font-medium">
                              {formatUsd(m.hostPayoutInclTaxCents)}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Per-Property Performance Breakdown */}
            <Show when={rep().byProperty.length > 0}>
              <section class="card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-lg font-bold">Performance by Property</h2>
                      <p class="text-xs opacity-70">
                        Click a property name to filter the entire report to that listing.
                      </p>
                    </div>
                    <Show when={selectedPropertyId()}>
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs"
                        onClick={() => setSelectedPropertyId("")}
                      >
                        Clear Property Filter
                      </button>
                    </Show>
                  </div>

                  <div class="overflow-x-auto">
                    <table class="table table-xs sm:table-sm table-zebra w-full">
                      <thead>
                        <tr>
                          <th>Property</th>
                          <th class="text-right">Stays</th>
                          <th class="text-right">Booked Nights</th>
                          <th class="text-right">Occupancy</th>
                          <th class="text-right">ADR</th>
                          <th class="text-right">RevPAR</th>
                          <th class="text-right">Accommodation</th>
                          <th class="text-right">Cleaning</th>
                          <th class="text-right">Local Taxes</th>
                          <th class="text-right">Net Earnings</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={rep().byProperty}>
                          {(p) => (
                            <tr>
                              <td>
                                <button
                                  type="button"
                                  class="link link-hover font-semibold text-left"
                                  onClick={() => setSelectedPropertyId(p.propertyId)}
                                >
                                  {p.propertyTitle}
                                </button>
                                <div class="text-[11px] opacity-65">{p.location}</div>
                              </td>
                              <td class="text-right">{p.bookingsCount}</td>
                              <td class="text-right">{p.bookedNights}</td>
                              <td class="text-right">{p.occupancyPercent.toFixed(1)}%</td>
                              <td class="text-right">{formatUsd(p.adrCents)}</td>
                              <td class="text-right">{formatUsd(p.revParCents)}</td>
                              <td class="text-right">{formatUsd(p.accommodationCents)}</td>
                              <td class="text-right">{formatUsd(p.cleaningCents)}</td>
                              <td class="text-right">{formatUsd(p.taxCollectedCents)}</td>
                              <td class="text-right font-semibold text-success">
                                {formatUsd(p.netHostEarningsExclTaxCents)}
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            </Show>

            {/* Local Tax Line Items Manager & Filing Summary */}
            <section class="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Configure Per-Property Local Tax Line Items */}
              <div class="lg:col-span-5 card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-5 space-y-4">
                  <div>
                    <h2 class="text-lg font-bold flex items-center gap-2">
                      <Receipt class="w-5 h-5 text-secondary" /> Local Tax Line Items
                    </h2>
                    <p class="text-xs opacity-75 mt-0.5">
                      Configure state, county, or city lodging/occupancy taxes per property. Active
                      taxes appear itemized at guest checkout and are snapshotted on each booking
                      for filing.
                    </p>
                  </div>

                  <Show
                    when={propertiesList().length > 0}
                    fallback={
                      <div class="alert alert-info text-xs">
                        <span>Create a property listing first to configure local tax rules.</span>
                      </div>
                    }
                  >
                    <label class="form-control w-full">
                      <span class="label-text text-xs font-semibold mb-1">Property</span>
                      <select
                        class="select select-bordered select-sm w-full"
                        value={taxManagerPropertyId()}
                        onChange={(e) => setTaxManagerPropertyId(e.currentTarget.value)}
                      >
                        <For each={propertiesList()}>
                          {(prop) => (
                            <option value={prop.id}>
                              {prop.title} ({prop.city}, {prop.stateProvince})
                            </option>
                          )}
                        </For>
                      </select>
                    </label>

                    {/* Existing Rules for Selected Property */}
                    <div class="space-y-2">
                      <div class="text-xs font-semibold uppercase opacity-65">
                        Configured Rules ({taxRulesForSelectedProperty().length})
                      </div>
                      <Show
                        when={taxRulesForSelectedProperty().length > 0}
                        fallback={
                          <div class="text-xs opacity-70 rounded-box border border-dashed border-base-300 p-3">
                            No local tax rules configured for this property yet. Use a preset or add
                            a custom rule below.
                          </div>
                        }
                      >
                        <div class="space-y-2">
                          <For each={taxRulesForSelectedProperty()}>
                            {(rule) => (
                              <div class="flex items-center justify-between gap-2 rounded-box border border-base-300 px-3 py-2 bg-base-200/40">
                                <div class="min-w-0">
                                  <div class="flex items-center gap-1.5 flex-wrap">
                                    <span class="font-semibold text-sm truncate">{rule.name}</span>
                                    <span class="badge badge-secondary badge-outline badge-xs">
                                      {formatTaxRateLabel(rule)}
                                    </span>
                                    <span
                                      class={`badge badge-xs ${
                                        rule.isActive ? "badge-success" : "badge-ghost"
                                      }`}
                                    >
                                      {rule.isActive ? "Active" : "Paused"}
                                    </span>
                                  </div>
                                  <Show when={rule.taxType === "PERCENTAGE"}>
                                    <div class="text-[11px] opacity-65">
                                      {rule.appliesToCleaningFee
                                        ? "Applies to accommodation + cleaning fee"
                                        : "Applies to accommodation only"}
                                    </div>
                                  </Show>
                                </div>
                                <div class="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    class="btn btn-ghost btn-xs"
                                    disabled={busyTaxRuleId() === rule.id}
                                    onClick={() => void handleToggleTaxRule(rule)}
                                  >
                                    {rule.isActive ? "Pause" : "Activate"}
                                  </button>
                                  <button
                                    type="button"
                                    class="btn btn-ghost btn-xs text-error"
                                    aria-label={`Delete ${rule.name}`}
                                    disabled={busyTaxRuleId() === rule.id}
                                    onClick={() => void handleDeleteTaxRule(rule)}
                                  >
                                    <Trash2 class="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>

                    {/* Quick Presets */}
                    <div class="space-y-1.5 pt-2 border-t border-base-300">
                      <div class="text-[11px] font-semibold uppercase opacity-65">
                        Quick-Fill Presets
                      </div>
                      <div class="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          class="btn btn-outline btn-xs"
                          onClick={() =>
                            applyTaxPreset("State Lodging Tax", "PERCENTAGE", "6", "0", true)
                          }
                        >
                          State Lodging 6%
                        </button>
                        <button
                          type="button"
                          class="btn btn-outline btn-xs"
                          onClick={() =>
                            applyTaxPreset("County Tourism Tax", "PERCENTAGE", "3", "0", true)
                          }
                        >
                          County Tourism 3%
                        </button>
                        <button
                          type="button"
                          class="btn btn-outline btn-xs"
                          onClick={() =>
                            applyTaxPreset(
                              "City Occupancy Fee",
                              "FLAT_PER_NIGHT",
                              "0",
                              "5.00",
                              false
                            )
                          }
                        >
                          City Fee $5/night
                        </button>
                      </div>
                    </div>

                    {/* Add New Local Tax Rule Form */}
                    <form onSubmit={handleCreateTaxRule} class="space-y-3 pt-1">
                      <label class="form-control w-full">
                        <span class="label-text text-xs font-semibold mb-1">Tax Line Item Name</span>
                        <input
                          type="text"
                          required
                          minlength={2}
                          maxlength={120}
                          placeholder="e.g. Arizona Transient Lodging Tax"
                          class="input input-bordered input-sm w-full"
                          value={newTaxName()}
                          onInput={(e) => setNewTaxName(e.currentTarget.value)}
                        />
                      </label>

                      <div class="grid grid-cols-2 gap-2">
                        <label class="form-control w-full">
                          <span class="label-text text-xs font-semibold mb-1">Tax Type</span>
                          <select
                            class="select select-bordered select-sm w-full"
                            value={newTaxType()}
                            onChange={(e) => setNewTaxType(e.currentTarget.value as TaxRuleType)}
                          >
                            <option value="PERCENTAGE">Percentage (%)</option>
                            <option value="FLAT_PER_NIGHT">Flat $ / Night</option>
                            <option value="FLAT_PER_STAY">Flat $ / Stay</option>
                          </select>
                        </label>

                        <Show
                          when={newTaxType() === "PERCENTAGE"}
                          fallback={
                            <label class="form-control w-full">
                              <span class="label-text text-xs font-semibold mb-1">Amount (USD)</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                max="1000"
                                required
                                class="input input-bordered input-sm w-full"
                                value={newTaxFlatDollars()}
                                onInput={(e) => setNewTaxFlatDollars(e.currentTarget.value)}
                              />
                            </label>
                          }
                        >
                          <label class="form-control w-full">
                            <span class="label-text text-xs font-semibold mb-1">Rate (%)</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              max="50"
                              required
                              class="input input-bordered input-sm w-full"
                              value={newTaxRatePercent()}
                              onInput={(e) => setNewTaxRatePercent(e.currentTarget.value)}
                            />
                          </label>
                        </Show>
                      </div>

                      <Show when={newTaxType() === "PERCENTAGE"}>
                        <label class="flex items-center gap-2 cursor-pointer text-xs">
                          <input
                            type="checkbox"
                            class="checkbox checkbox-xs checkbox-primary"
                            checked={newTaxAppliesToCleaning()}
                            onChange={(e) => setNewTaxAppliesToCleaning(e.currentTarget.checked)}
                          />
                          <span>Apply percentage to cleaning fee as well as nightly rate</span>
                        </label>
                      </Show>

                      <button
                        type="submit"
                        class={`btn btn-sm w-full gap-1.5 ${actionFb.isDone("addTax") ? "btn-success" : "btn-secondary"}`}
                        disabled={savingTaxRule()}
                      >
                        <ActionLabel
                          pending={savingTaxRule()}
                          done={actionFb.isDone("addTax")}
                          idle="Add Local Tax Line Item"
                          pendingText="Saving Tax Rule..."
                          doneText="Tax Rule Added!"
                          idleIcon={<Plus class="w-4 h-4" />}
                        />
                      </button>
                    </form>
                  </Show>
                </div>
              </div>

              {/* Right: Tax Collected Filing Summary Table */}
              <div class="lg:col-span-7 card bg-base-100 border border-base-300 shadow-sm">
                <div class="card-body p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-lg font-bold">Tax Collected Filing Summary</h2>
                      <p class="text-xs opacity-70">
                        Grouped by property and local tax jurisdiction for quarterly/monthly
                        remittance.
                      </p>
                    </div>
                    <button
                      type="button"
                      class="btn btn-outline btn-xs gap-1"
                      disabled={exportingKind() !== null}
                      onClick={() => void handleDownloadCsv("taxes")}
                    >
                      <Download class="w-3.5 h-3.5" /> Export Tax CSV
                    </button>
                  </div>

                  <Show
                    when={rep().taxSummary.length > 0}
                    fallback={
                      <div class="rounded-box border border-dashed border-base-300 p-6 text-center text-sm opacity-75">
                        No local taxes were collected on confirmed bookings in this date range. Add
                        active local tax line items on the left so future bookings automatically
                        itemize and collect them.
                      </div>
                    }
                  >
                    <div class="overflow-x-auto">
                      <table class="table table-xs sm:table-sm table-zebra w-full">
                        <thead>
                          <tr>
                            <th>Property</th>
                            <th>Tax Line Item</th>
                            <th>Rate</th>
                            <th class="text-right">Stays</th>
                            <th class="text-right">Taxable Revenue</th>
                            <th class="text-right">Tax Collected</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={rep().taxSummary}>
                            {(row) => (
                              <tr>
                                <td>
                                  <div class="font-medium">{row.propertyTitle}</div>
                                  <div class="text-[11px] opacity-65">{row.location}</div>
                                </td>
                                <td class="font-medium">{row.taxName}</td>
                                <td>
                                  <span class="badge badge-outline badge-xs">{row.rateLabel}</span>
                                </td>
                                <td class="text-right">{row.bookingsCount}</td>
                                <td class="text-right">{formatUsd(row.taxableRevenueCents)}</td>
                                <td class="text-right font-bold text-secondary">
                                  {formatUsd(row.totalTaxCents)}
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                        <tfoot>
                          <tr class="font-bold">
                            <td colspan={5} class="text-right">
                              Total Local Taxes Collected
                            </td>
                            <td class="text-right text-secondary">
                              {formatUsd(rep().summary.taxCollectedCents)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </Show>
                </div>
              </div>
            </section>

            {/* Booking Financial Ledger */}
            <section class="card bg-base-100 border border-base-300 shadow-sm">
              <div class="card-body p-5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-lg font-bold">Booking Financial Ledger</h2>
                    <p class="text-xs opacity-70">
                      Itemized reservation accounting ({rep().ledger.length} booking
                      {rep().ledger.length === 1 ? "" : "s"} in period).
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-outline btn-xs gap-1"
                    disabled={exportingKind() !== null}
                    onClick={() => void handleDownloadCsv("bookings")}
                  >
                    <Download class="w-3.5 h-3.5" /> Export Ledger CSV
                  </button>
                </div>

                <Show
                  when={rep().ledger.length > 0}
                  fallback={
                    <div class="rounded-box border border-dashed border-base-300 p-8 text-center text-sm opacity-75">
                      No completed, confirmed, or cancelled bookings found for this period and
                      property filter.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-xs sm:table-sm table-zebra w-full">
                      <thead>
                        <tr>
                          <th>Stay Dates</th>
                          <th>Property &amp; Guest</th>
                          <th>Status</th>
                          <th class="text-right">Accomm.</th>
                          <th class="text-right">Cleaning</th>
                          <th class="text-right">Local Taxes</th>
                          <th class="text-right">Platform Fee</th>
                          <th class="text-right">Net Earnings</th>
                          <th class="text-right">Host Payout</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={rep().ledger}>
                          {(item) => (
                            <tr>
                              <td class="whitespace-nowrap">
                                <div class="font-medium">
                                  {formatUsDate(item.checkIn)} → {formatUsDate(item.checkOut)}
                                </div>
                                <div class="text-[11px] opacity-65">
                                  {item.nights} night{item.nights === 1 ? "" : "s"}
                                </div>
                              </td>
                              <td>
                                <div class="font-medium">{item.propertyTitle}</div>
                                <div class="text-[11px] opacity-65">
                                  Guest: {item.guestName} · #{item.bookingId.slice(0, 8)}
                                </div>
                              </td>
                              <td class="whitespace-nowrap">
                                <div class="flex flex-col gap-1 items-start">
                                  <span class={`badge badge-xs ${statusBadgeClass(item.status)}`}>
                                    {item.status}
                                  </span>
                                  <span
                                    class={`badge badge-xs badge-outline ${statusBadgeClass(item.payoutStatus)}`}
                                  >
                                    Payout: {item.payoutStatus}
                                  </span>
                                </div>
                              </td>
                              <td class="text-right">{formatUsd(item.accommodationCents)}</td>
                              <td class="text-right">{formatUsd(item.cleaningCents)}</td>
                              <td class="text-right">
                                <div class="font-medium text-secondary">
                                  {formatUsd(item.taxTotalCents)}
                                </div>
                                <Show when={item.taxLineItems.length > 0}>
                                  <div class="text-[10px] opacity-70 space-y-0.5 mt-0.5">
                                    <For each={item.taxLineItems}>
                                      {(t) => (
                                        <div>
                                          {t.name}: {formatUsd(t.amountCents)}
                                        </div>
                                      )}
                                    </For>
                                  </div>
                                </Show>
                              </td>
                              <td class="text-right opacity-75">
                                {formatUsd(item.serviceFeeCents)}
                              </td>
                              <td class="text-right font-semibold text-success">
                                {formatUsd(item.netHostEarningsExclTaxCents)}
                              </td>
                              <td class="text-right font-semibold">
                                {formatUsd(item.hostPayoutInclTaxCents)}
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </div>
            </section>
          </>
        )}
      </Show>
    </div>
  );
}
