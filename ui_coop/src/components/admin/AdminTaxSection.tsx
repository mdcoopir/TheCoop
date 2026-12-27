import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { formatUsd } from "~/lib/platform-pricing";
import DateInput from "~/components/forms/DateInput";
import {
  computeAdminDatePreset,
  downloadAdminFinanceCsv,
  type AdminDatePreset,
  type AdminTaxSummary,
} from "./admin-finance-helpers";

interface AdminTaxSectionProps {
  getIdToken: () => Promise<string>;
}

const TAX_PRESETS: Array<{ key: AdminDatePreset; label: string }> = [
  { key: "ytd", label: "This Tax Year (YTD)" },
  { key: "last_year", label: "Last Tax Year" },
  { key: "this_quarter", label: "This Quarter" },
  { key: "this_month", label: "This Month" },
  { key: "all_time", label: "All Time" },
];

type HostFilter = "ALL" | "OVER_600" | "OVER_5000" | "NO_STRIPE";

function formatTaxRate(taxType: string, rateBasisPoints: number, flatAmountCents: number): string {
  if (taxType === "PERCENTAGE") {
    return `${(rateBasisPoints / 100).toFixed(2)}%`;
  }
  const suffix = taxType === "FLAT_PER_NIGHT" ? "/night" : "/stay";
  return `${formatUsd(flatAmountCents)}${suffix}`;
}

function formatTaxTypeLabel(taxType: string): string {
  switch (taxType) {
    case "PERCENTAGE":
      return "% of stay";
    case "FLAT_PER_NIGHT":
      return "Flat / night";
    case "FLAT_PER_STAY":
      return "Flat / stay";
    default:
      return taxType;
  }
}

export default function AdminTaxSection(props: AdminTaxSectionProps) {
  const initialRange = computeAdminDatePreset("ytd");
  const [activePreset, setActivePreset] = createSignal<AdminDatePreset | "custom">("ytd");
  const [startDate, setStartDate] = createSignal(initialRange.startDate);
  const [endDate, setEndDate] = createSignal(initialRange.endDate);

  const [summary, setSummary] = createSignal<AdminTaxSummary | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [exportingType, setExportingType] = createSignal<"tax" | "1099" | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const [hostFilter, setHostFilter] = createSignal<HostFilter>("ALL");
  const [hostSearch, setHostSearch] = createSignal("");
  const [ruleSearch, setRuleSearch] = createSignal("");

  const loadTax = async (from = startDate(), to = endDate()) => {
    setLoading(true);
    setError(null);
    try {
      const token = await props.getIdToken();
      const params = new URLSearchParams({ startDate: from, endDate: to });
      const res = await fetch(`${getApiBaseUrl()}/api/admin/tax?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as AdminTaxSummary & { error?: string };
      if (!res.ok) {
        setError(data.error || "Unable to load tax and 1099 summary.");
        setSummary(null);
        return;
      }
      setSummary(data);
    } catch {
      setError("Network error loading tax and 1099 summary.");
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
      void loadTax(from, to);
    }
  );

  const applyPreset = (preset: AdminDatePreset) => {
    const range = computeAdminDatePreset(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleExport = async (report: "tax" | "1099") => {
    setExportingType(report);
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
      setExportingType(null);
    }
  };

  const filteredHosts = createMemo(() => {
    const rows = summary()?.host1099Summary ?? [];
    const filter = hostFilter();
    const q = hostSearch().trim().toLowerCase();
    return rows.filter((h) => {
      if (filter === "OVER_600" && !h.meetsIrs600Threshold) return false;
      if (filter === "OVER_5000" && !h.meetsIrs5000Threshold) return false;
      if (filter === "NO_STRIPE" && h.stripeConnectOnboarded) return false;
      if (!q) return true;
      return (
        h.hostName.toLowerCase().includes(q) ||
        h.hostEmail.toLowerCase().includes(q) ||
        (h.hostState ?? "").toLowerCase().includes(q)
      );
    });
  });

  const filteredTaxRules = createMemo(() => {
    const rows = summary()?.taxRulesAudit ?? [];
    const q = ruleSearch().trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.propertyTitle.toLowerCase().includes(q) ||
        r.propertyState.toLowerCase().includes(q) ||
        r.propertyCity.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q)
    );
  });

  return (
    <section class="space-y-6">
      {/* Header & Exports */}
      <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-bold flex items-center gap-2">
              <Receipt class="w-5 h-5 text-primary" /> Tax Compliance &amp; Host 1099-K Prep
            </h2>
            <p class="text-xs opacity-75">
              Occupancy &amp; lodging tax collection by jurisdiction, annual host payout reporting,
              and active listing tax-rule coverage audit.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-sm gap-1.5"
              disabled={loading()}
              onClick={() => void loadTax()}
            >
              <RefreshCw class={`w-3.5 h-3.5 ${loading() ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm gap-1.5"
              disabled={exportingType() !== null || loading()}
              onClick={() => void handleExport("tax")}
            >
              <Download class="w-3.5 h-3.5" />
              {exportingType() === "tax" ? "Exporting..." : "Tax Remittance CSV"}
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm gap-1.5"
              disabled={exportingType() !== null || loading()}
              onClick={() => void handleExport("1099")}
            >
              <FileSpreadsheet class="w-3.5 h-3.5" />
              {exportingType() === "1099" ? "Exporting..." : "Host 1099-K CSV"}
            </button>
          </div>
        </div>

        {/* Date Presets + Custom Pickers */}
        <div class="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-base-200">
          <div class="flex flex-wrap gap-1.5">
            <For each={TAX_PRESETS}>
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
                ariaLabel="Tax report start date"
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
                ariaLabel="Tax report end date"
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
              {/* 4 Tax KPI Cards */}
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div class="card bg-base-100 border border-primary/40 shadow-sm p-4 space-y-1">
                  <p class="text-xs font-semibold uppercase tracking-wide text-primary">
                    Total Taxes Collected
                  </p>
                  <p class="text-2xl font-bold text-primary">
                    {formatUsd(data().kpis.totalTaxCollectedCents)}
                  </p>
                  <p class="text-xs opacity-75">
                    Across {data().kpis.statesWithTaxCount} state
                    {data().kpis.statesWithTaxCount === 1 ? "" : "s"} / jurisdiction
                    {data().kpis.statesWithTaxCount === 1 ? "" : "s"}
                  </p>
                </div>

                <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                  <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                    Taxable vs. Untaxed Stays
                  </p>
                  <p class="text-2xl font-bold">
                    {data().kpis.taxableBookingsCount}{" "}
                    <span class="text-sm font-normal opacity-65">
                      / {data().kpis.untaxedConfirmedBookingsCount} untaxed
                    </span>
                  </p>
                  <p class="text-xs opacity-75">
                    Taxable base: {formatUsd(data().kpis.taxableBaseCents)}
                  </p>
                </div>

                <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                  <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                    Reportable Host Payouts
                  </p>
                  <p class="text-2xl font-bold">
                    {formatUsd(data().kpis.totalReportableHostPayoutsCents)}
                  </p>
                  <p class="text-xs opacity-75">
                    {data().kpis.hostsWithPayoutsCount} active host
                    {data().kpis.hostsWithPayoutsCount === 1 ? "" : "s"} with stays
                  </p>
                </div>

                <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-1">
                  <p class="text-xs font-semibold uppercase tracking-wide opacity-65">
                    1099-K Threshold Watch
                  </p>
                  <p class="text-2xl font-bold">
                    {data().kpis.hostsOver600Count}{" "}
                    <span class="text-sm font-normal opacity-65">≥ $600</span>
                  </p>
                  <p class="text-xs opacity-75">
                    {data().kpis.hostsOver5000Count} ≥ $5,000 ·{" "}
                    <span
                      class={
                        data().kpis.activePropertiesWithoutTaxRulesCount > 0
                          ? "text-warning font-semibold"
                          : ""
                      }
                    >
                      {data().kpis.activePropertiesWithoutTaxRulesCount} active listing
                      {data().kpis.activePropertiesWithoutTaxRulesCount === 1 ? "" : "s"} w/o tax
                      rules
                    </span>
                  </p>
                </div>
              </div>

              {/* Taxes Collected by State & Rule */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div>
                  <h3 class="font-bold text-sm">Occupancy &amp; Lodging Taxes by Jurisdiction</h3>
                  <p class="text-xs opacity-70">
                    Aggregated from booking tax line-item snapshots between{" "}
                    {formatUsDate(data().range.startDate)} and {formatUsDate(data().range.endDate)}.
                  </p>
                </div>

                <Show
                  when={data().byJurisdiction.length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/50 p-6 text-center text-xs opacity-75">
                      No lodging or occupancy taxes were collected in this date range.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-sm">
                      <thead>
                        <tr>
                          <th>State</th>
                          <th>Tax Rule Name</th>
                          <th>Type</th>
                          <th class="text-right">Stays</th>
                          <th class="text-right">Tax Collected</th>
                          <th class="text-right">Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={data().byJurisdiction}>
                          {(row) => (
                            <tr>
                              <td class="font-semibold">{row.state}</td>
                              <td>{row.ruleName}</td>
                              <td class="text-xs opacity-75">{formatTaxTypeLabel(row.taxType)}</td>
                              <td class="text-right">{row.bookingCount}</td>
                              <td class="text-right font-semibold text-primary">
                                {formatUsd(row.taxCollectedCents)}
                              </td>
                              <td class="text-right text-xs opacity-75">
                                {row.sharePercent.toFixed(1)}%
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </div>

              {/* Host 1099-K Payout Summary */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 class="font-bold text-sm">Host Payouts &amp; 1099-K Preparation</h3>
                    <p class="text-xs opacity-70">
                      Gross host stay payouts (before Stripe Connect tax reporting) grouped by host
                      for the selected period.
                    </p>
                  </div>
                  <label class="input input-bordered input-xs flex items-center gap-1.5 w-64">
                    <Search class="w-3.5 h-3.5 opacity-60" />
                    <input
                      type="text"
                      placeholder="Search host name, email, state..."
                      value={hostSearch()}
                      onInput={(e) => setHostSearch(e.currentTarget.value)}
                    />
                  </label>
                </div>

                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    class={`btn btn-xs ${hostFilter() === "ALL" ? "btn-primary" : "btn-ghost border border-base-300"}`}
                    onClick={() => setHostFilter("ALL")}
                  >
                    All Hosts ({data().host1099Summary.length})
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs ${hostFilter() === "OVER_600" ? "btn-primary" : "btn-ghost border border-base-300"}`}
                    onClick={() => setHostFilter("OVER_600")}
                  >
                    ≥ $600 ({data().kpis.hostsOver600Count})
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs ${hostFilter() === "OVER_5000" ? "btn-primary" : "btn-ghost border border-base-300"}`}
                    onClick={() => setHostFilter("OVER_5000")}
                  >
                    ≥ $5,000 ({data().kpis.hostsOver5000Count})
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs ${hostFilter() === "NO_STRIPE" ? "btn-warning" : "btn-ghost border border-base-300"}`}
                    onClick={() => setHostFilter("NO_STRIPE")}
                  >
                    Missing Stripe Connect
                  </button>
                </div>

                <Show
                  when={filteredHosts().length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/50 p-6 text-center text-xs opacity-75">
                      No hosts match the selected filter in this date range.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-xs">
                      <thead>
                        <tr>
                          <th>Host</th>
                          <th>State</th>
                          <th>Stripe Connect</th>
                          <th class="text-right">Stays</th>
                          <th class="text-right">Gross Payout</th>
                          <th class="text-right">Paid</th>
                          <th class="text-right">Held</th>
                          <th class="text-right">Taxes</th>
                          <th>1099-K Tier</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={filteredHosts()}>
                          {(h) => (
                            <tr>
                              <td>
                                <div class="font-semibold">{h.hostName}</div>
                                <div class="text-[10px] opacity-65">{h.hostEmail}</div>
                              </td>
                              <td>{h.hostState ?? "—"}</td>
                              <td>
                                <Show
                                  when={h.stripeConnectOnboarded}
                                  fallback={
                                    <span class="badge badge-warning badge-xs">Not Onboarded</span>
                                  }
                                >
                                  <span class="badge badge-success badge-outline badge-xs gap-1">
                                    <CheckCircle2 class="w-3 h-3" /> Connected
                                  </span>
                                </Show>
                              </td>
                              <td class="text-right">{h.bookingsCount}</td>
                              <td class="text-right font-semibold">
                                {formatUsd(h.grossHostPayoutCents)}
                              </td>
                              <td class="text-right text-success">{formatUsd(h.paidOutCents)}</td>
                              <td class="text-right">{formatUsd(h.heldCents)}</td>
                              <td class="text-right">{formatUsd(h.taxCollectedOnStaysCents)}</td>
                              <td>
                                <Show
                                  when={h.meetsIrs5000Threshold}
                                  fallback={
                                    <Show
                                      when={h.meetsIrs600Threshold}
                                      fallback={
                                        <span class="badge badge-ghost badge-xs">Under $600</span>
                                      }
                                    >
                                      <span class="badge badge-info badge-xs">≥ $600</span>
                                    </Show>
                                  }
                                >
                                  <span class="badge badge-primary badge-xs">≥ $5,000</span>
                                </Show>
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>

                <div class="rounded-box bg-base-200/60 border border-base-300 p-3 text-xs opacity-80 flex items-start gap-2">
                  <Info class="w-4 h-4 shrink-0 mt-0.5 text-info" />
                  <p>
                    These figures are informational summaries for accounting and tax-preparer
                    review. Confirm applicable federal/state Form 1099-K filing thresholds and
                    reconcile against official Stripe Connect 1099 tax filings before submitting
                    returns.
                  </p>
                </div>
              </div>

              {/* Active Listings Without Tax Rules Warning */}
              <Show when={data().propertiesWithoutTaxRules.length > 0}>
                <div class="card bg-warning/10 border border-warning/40 p-5 space-y-3">
                  <div class="flex items-start gap-2">
                    <ShieldAlert class="w-5 h-5 text-warning shrink-0 mt-0.5" />
                    <div>
                      <h3 class="font-bold text-sm">
                        Active Listings Without Configured Tax Rules (
                        {data().propertiesWithoutTaxRules.length})
                      </h3>
                      <p class="text-xs opacity-80">
                        These active properties currently have no active occupancy or lodging tax
                        rules. Guests booking them will be charged $0.00 in lodging tax unless a
                        host configures rules or the jurisdiction is tax-exempt.
                      </p>
                    </div>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="table table-xs bg-base-100 rounded-box">
                      <thead>
                        <tr>
                          <th>Property</th>
                          <th>Location</th>
                          <th>Host</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={data().propertiesWithoutTaxRules}>
                          {(p) => (
                            <tr>
                              <td class="font-medium">{p.propertyTitle}</td>
                              <td>
                                {p.propertyCity}, {p.propertyState}
                              </td>
                              <td>
                                {p.hostName}{" "}
                                <span class="opacity-65 text-[11px]">({p.hostEmail})</span>
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </div>
              </Show>

              {/* Configured Property Tax Rules Audit */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 class="font-bold text-sm">
                      Configured Property Tax Rules Audit ({data().taxRulesAudit.length})
                    </h3>
                    <p class="text-xs opacity-70">
                      Review active and inactive lodging tax rules configured across all listings.
                    </p>
                  </div>
                  <label class="input input-bordered input-xs flex items-center gap-1.5 w-64">
                    <Search class="w-3.5 h-3.5 opacity-60" />
                    <input
                      type="text"
                      placeholder="Filter property, state, rule, host..."
                      value={ruleSearch()}
                      onInput={(e) => setRuleSearch(e.currentTarget.value)}
                    />
                  </label>
                </div>

                <Show
                  when={filteredTaxRules().length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/50 p-6 text-center text-xs opacity-75">
                      No property tax rules found matching your filter.
                    </div>
                  }
                >
                  <div class="overflow-x-auto">
                    <table class="table table-xs">
                      <thead>
                        <tr>
                          <th>Property</th>
                          <th>Location</th>
                          <th>Host</th>
                          <th>Rule Name</th>
                          <th>Rate / Amount</th>
                          <th>Cleaning Fee</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={filteredTaxRules()}>
                          {(r) => (
                            <tr>
                              <td class="font-medium">{r.propertyTitle}</td>
                              <td>
                                {r.propertyCity}, {r.propertyState}
                              </td>
                              <td>
                                <div>{r.hostName}</div>
                                <div class="text-[10px] opacity-65">{r.hostEmail}</div>
                              </td>
                              <td class="font-medium">{r.name}</td>
                              <td>{formatTaxRate(r.taxType, r.rateBasisPoints, r.flatAmountCents)}</td>
                              <td>{r.appliesToCleaningFee ? "Taxed" : "Exempt"}</td>
                              <td>
                                <span
                                  class={`badge badge-xs ${r.isActive ? "badge-success badge-outline" : "badge-ghost"}`}
                                >
                                  {r.isActive ? "Active" : "Inactive"}
                                </span>
                              </td>
                            </tr>
                          )}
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
