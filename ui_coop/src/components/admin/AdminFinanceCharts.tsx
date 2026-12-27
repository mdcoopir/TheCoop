import { For, Show, createMemo, createSignal } from "solid-js";
import { BarChart3, PieChart } from "@lucide/solid";
import { formatUsd } from "~/lib/platform-pricing";
import { formatYearMonthLabel, type AdminFinanceSummary } from "./admin-finance-helpers";

interface AdminFinanceChartsProps {
  summary: AdminFinanceSummary;
}

type ActivityChartMode = "volume" | "revenue" | "payouts";

function formatCompactUsd(cents: number): string {
  const dollars = cents / 100;
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 10_000) return `$${Math.round(dollars / 1_000)}k`;
  if (dollars >= 1_000) return `$${(dollars / 1_000).toFixed(1)}k`;
  return `$${Math.round(dollars)}`;
}

export default function AdminFinanceCharts(props: AdminFinanceChartsProps) {
  const [chartMode, setChartMode] = createSignal<ActivityChartMode>("volume");
  const [hoveredMonth, setHoveredMonth] = createSignal<string | null>(null);
  const [hoveredSlice, setHoveredSlice] = createSignal<string | null>(null);

  // Chronological monthly series (oldest -> newest)
  const chronologicalMonthly = createMemo(() =>
    [...props.summary.monthly].sort((a, b) => a.month.localeCompare(b.month))
  );

  // Donut chart slices for Live Cash & Obligations
  const treasurySlices = createMemo(() => {
    const t = props.summary.treasury;
    const raw = [
      {
        key: "free",
        label: "Free & Clear Cash",
        cents: t.freeAndClearCents,
        strokeClass: "text-success",
        dotClass: "bg-success",
      },
      {
        key: "host_held",
        label: "Held: Host Payouts",
        cents: t.heldHostPayoutsWaitingReleaseCents + t.failedHostPayoutsOwedCents,
        strokeClass: "text-warning",
        dotClass: "bg-warning",
      },
      {
        key: "taxes_held",
        label: "Held: Lodging Taxes",
        cents: t.heldTaxesOwedCents,
        strokeClass: "text-info",
        dotClass: "bg-info",
      },
      {
        key: "potential",
        label: "Potential Obligations",
        cents: t.potentialObligationsCents,
        strokeClass: "text-secondary",
        dotClass: "bg-secondary",
      },
    ];
    const total = raw.reduce((s, r) => s + r.cents, 0);
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return raw.map((item) => {
      const fraction = total > 0 ? item.cents / total : 0;
      const dash = fraction * circumference;
      const segment = {
        ...item,
        percent: total > 0 ? (item.cents / total) * 100 : 0,
        dashArray: `${dash} ${circumference}`,
        dashOffset: -offset,
      };
      offset += dash;
      return segment;
    });
  });

  const activeSliceInfo = createMemo(() => {
    const key = hoveredSlice();
    if (!key) return null;
    return treasurySlices().find((s) => s.key === key) ?? null;
  });

  // Monthly Bar Chart metrics
  const maxChartCents = createMemo(() => {
    const rows = chronologicalMonthly();
    const mode = chartMode();
    let max = 0;
    for (const r of rows) {
      if (mode === "volume") {
        max = Math.max(max, r.gmvCents, r.hostPayoutCents, r.serviceFeeCents + r.adRevenueCents);
      } else if (mode === "revenue") {
        max = Math.max(max, r.serviceFeeCents + r.adRevenueCents);
      } else {
        max = Math.max(max, r.hostPayoutCents, r.taxCollectedCents);
      }
    }
    return max > 0 ? max : 10_000;
  });

  const activeMonthRow = createMemo(() => {
    const rows = chronologicalMonthly();
    if (rows.length === 0) return null;
    const ym = hoveredMonth();
    return (ym ? rows.find((r) => r.month === ym) : null) ?? rows[rows.length - 1] ?? null;
  });

  // Host Payout Settlement Distribution
  const payoutSegments = createMemo(() => {
    const k = props.summary.kpis;
    const total = k.hostPayoutPaidCents + k.hostPayoutHeldCents + k.hostPayoutFailedCents;
    return [
      {
        key: "paid",
        label: "Paid to Hosts",
        cents: k.hostPayoutPaidCents,
        percent: total > 0 ? (k.hostPayoutPaidCents / total) * 100 : 0,
        barClass: "bg-success",
      },
      {
        key: "held",
        label: "Held (Until Day After Check-In)",
        cents: k.hostPayoutHeldCents,
        percent: total > 0 ? (k.hostPayoutHeldCents / total) * 100 : 0,
        barClass: "bg-warning",
      },
      {
        key: "failed",
        label: "Failed / Retry Needed",
        cents: k.hostPayoutFailedCents,
        percent: total > 0 ? (k.hostPayoutFailedCents / total) * 100 : 0,
        barClass: "bg-error",
      },
    ];
  });

  const chartHeight = 190;
  const chartTopPad = 16;
  const chartBottomPad = 28;
  const plotHeight = chartHeight - chartTopPad - chartBottomPad;

  const scaleY = (cents: number) => {
    const ratio = Math.min(1, Math.max(0, cents / maxChartCents()));
    return plotHeight * ratio;
  };

  return (
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left 5 Cols: Cash Allocation Donut + Settlement Bar */}
      <div class="lg:col-span-5 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm flex items-center gap-1.5">
              <PieChart class="w-4 h-4 text-primary" /> Cash Allocation &amp; Obligations
            </h3>
            <p class="text-xs opacity-70">Live split of Free &amp; Clear vs. Restricted Funds</p>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row items-center gap-4">
          <div class="relative w-36 h-36 shrink-0 flex items-center justify-center">
            <svg
              viewBox="0 0 140 140"
              class="w-36 h-36 -rotate-90"
              role="img"
              aria-label="Cash allocation donut chart"
            >
              <circle
                cx="70"
                cy="70"
                r="56"
                fill="none"
                stroke="currentColor"
                class="text-base-300"
                stroke-width="18"
              />
              <Show when={props.summary.treasury.totalFundsTrackedCents > 0}>
                <For each={treasurySlices()}>
                  {(slice) => (
                    <Show when={slice.cents > 0}>
                      <circle
                        cx="70"
                        cy="70"
                        r="56"
                        fill="none"
                        stroke="currentColor"
                        class={`${slice.strokeClass} transition-opacity cursor-pointer ${
                          hoveredSlice() && hoveredSlice() !== slice.key ? "opacity-35" : "opacity-100"
                        }`}
                        stroke-width={hoveredSlice() === slice.key ? "22" : "18"}
                        stroke-dasharray={slice.dashArray}
                        stroke-dashoffset={slice.dashOffset}
                        onMouseEnter={() => setHoveredSlice(slice.key)}
                        onMouseLeave={() => setHoveredSlice(null)}
                      />
                    </Show>
                  )}
                </For>
              </Show>
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
              <Show
                when={activeSliceInfo()}
                fallback={
                  <>
                    <span class="text-[10px] uppercase tracking-wide opacity-65">Tracked</span>
                    <span class="text-sm font-bold leading-tight">
                      {formatCompactUsd(props.summary.treasury.totalFundsTrackedCents)}
                    </span>
                  </>
                }
              >
                {(info) => (
                  <>
                    <span class="text-[10px] font-semibold leading-tight opacity-75">
                      {info().percent.toFixed(0)}%
                    </span>
                    <span class="text-xs font-bold leading-tight">
                      {formatCompactUsd(info().cents)}
                    </span>
                  </>
                )}
              </Show>
            </div>
          </div>

          <div class="flex-1 w-full space-y-2">
            <For each={treasurySlices()}>
              {(slice) => (
                <div
                  class={`flex items-center justify-between gap-2 text-xs rounded-md px-2 py-1 transition cursor-pointer ${
                    hoveredSlice() === slice.key ? "bg-base-200" : "hover:bg-base-200/60"
                  }`}
                  onMouseEnter={() => setHoveredSlice(slice.key)}
                  onMouseLeave={() => setHoveredSlice(null)}
                >
                  <span class="flex items-center gap-2 min-w-0">
                    <span class={`w-2.5 h-2.5 rounded-full shrink-0 ${slice.dotClass}`} />
                    <span class="truncate font-medium">{slice.label}</span>
                  </span>
                  <span class="font-semibold whitespace-nowrap">
                    {formatUsd(slice.cents)}{" "}
                    <span class="opacity-60 font-normal">({slice.percent.toFixed(0)}%)</span>
                  </span>
                </div>
              )}
            </For>
          </div>
        </div>

        {/* Host Payout Settlement Mix Bar */}
        <div class="pt-3 border-t border-base-200 space-y-2">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold">Period Host Payout Settlement</span>
            <span class="opacity-70">{formatUsd(props.summary.kpis.hostPayoutTotalCents)}</span>
          </div>
          <div class="w-full h-3 rounded-full bg-base-200 overflow-hidden flex">
            <For each={payoutSegments()}>
              {(seg) => (
                <Show when={seg.percent > 0}>
                  <div
                    class={`${seg.barClass} h-full transition-all`}
                    style={{ width: `${seg.percent}%` }}
                    title={`${seg.label}: ${formatUsd(seg.cents)} (${seg.percent.toFixed(1)}%)`}
                  />
                </Show>
              )}
            </For>
          </div>
          <div class="flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-80">
            <For each={payoutSegments()}>
              {(seg) => (
                <span class="flex items-center gap-1.5">
                  <span class={`w-2 h-2 rounded-full ${seg.barClass}`} />
                  {seg.label}: <strong>{formatUsd(seg.cents)}</strong>
                </span>
              )}
            </For>
          </div>
        </div>
      </div>

      {/* Right 7 Cols: Monthly Financial Activity Interactive Chart */}
      <div class="lg:col-span-7 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm flex items-center gap-1.5">
              <BarChart3 class="w-4 h-4 text-primary" /> Financial Activity Over Time
            </h3>
            <p class="text-xs opacity-70">
              Hover or tap any month to inspect exact revenue, payouts, and taxes.
            </p>
          </div>
          <div class="join">
            <button
              type="button"
              class={`btn btn-xs join-item ${chartMode() === "volume" ? "btn-primary" : "btn-ghost border border-base-300"}`}
              onClick={() => setChartMode("volume")}
            >
              GMV &amp; Revenue
            </button>
            <button
              type="button"
              class={`btn btn-xs join-item ${chartMode() === "revenue" ? "btn-primary" : "btn-ghost border border-base-300"}`}
              onClick={() => setChartMode("revenue")}
            >
              Platform Revenue
            </button>
            <button
              type="button"
              class={`btn btn-xs join-item ${chartMode() === "payouts" ? "btn-primary" : "btn-ghost border border-base-300"}`}
              onClick={() => setChartMode("payouts")}
            >
              Payouts &amp; Taxes
            </button>
          </div>
        </div>

        <Show
          when={chronologicalMonthly().length > 0}
          fallback={
            <div class="rounded-box bg-base-200/50 p-10 text-center text-xs opacity-75">
              No monthly financial activity to chart in this date range.
            </div>
          }
        >
          {/* Focused Month Readout */}
          <Show when={activeMonthRow()}>
            {(row) => (
              <div class="rounded-box bg-base-200/60 border border-base-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-bold">{formatYearMonthLabel(row().month)}</span>
                <div class="flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    GMV: <strong>{formatUsd(row().gmvCents)}</strong>
                  </span>
                  <span class="text-primary">
                    Fees: <strong>{formatUsd(row().serviceFeeCents)}</strong>
                  </span>
                  <span class="text-secondary">
                    Ads: <strong>{formatUsd(row().adRevenueCents)}</strong>
                  </span>
                  <span>
                    Host Payouts: <strong>{formatUsd(row().hostPayoutCents)}</strong>
                  </span>
                  <span class="text-info">
                    Taxes: <strong>{formatUsd(row().taxCollectedCents)}</strong>
                  </span>
                </div>
              </div>
            )}
          </Show>

          {/* Responsive SVG Bar Chart */}
          <div class="w-full overflow-x-auto">
            {(() => {
              const rows = chronologicalMonthly();
              const leftAxisWidth = 48;
              const groupWidth = Math.max(54, Math.min(84, Math.floor(540 / Math.max(rows.length, 1))));
              const svgWidth = Math.max(360, leftAxisWidth + rows.length * groupWidth + 16);
              const ticks = [0, 0.25, 0.5, 0.75, 1];

              return (
                <svg
                  viewBox={`0 0 ${svgWidth} ${chartHeight}`}
                  class="w-full min-w-[340px] h-48"
                  role="img"
                  aria-label="Monthly financial activity bar chart"
                >
                  {/* Horizontal Gridlines & Y-Axis Labels */}
                  <For each={ticks}>
                    {(t) => {
                      const y = chartTopPad + plotHeight * (1 - t);
                      return (
                        <g>
                          <line
                            x1={leftAxisWidth}
                            y1={y}
                            x2={svgWidth - 8}
                            y2={y}
                            stroke="currentColor"
                            class="text-base-300"
                            stroke-dasharray={t === 0 ? undefined : "3 3"}
                            stroke-width="1"
                          />
                          <text
                            x={leftAxisWidth - 6}
                            y={y + 3}
                            text-anchor="end"
                            font-size="9"
                            fill="currentColor"
                            class="opacity-65"
                          >
                            {formatCompactUsd(Math.round(maxChartCents() * t))}
                          </text>
                        </g>
                      );
                    }}
                  </For>

                  {/* Month Groups */}
                  <For each={rows}>
                    {(row, idx) => {
                      const x0 = () => leftAxisWidth + idx() * groupWidth;
                      const center = () => x0() + groupWidth / 2;
                      const baseY = chartTopPad + plotHeight;
                      const isFocused = () => activeMonthRow()?.month === row.month;
                      const volBarW = Math.min(14, (groupWidth - 16) / 3);
                      const volStartX = () => center() - (volBarW * 3 + 4) / 2;
                      const revBarW = Math.min(26, groupWidth - 20);
                      const payBarW = Math.min(18, (groupWidth - 14) / 2);
                      const payStartX = () => center() - (payBarW * 2 + 3) / 2;

                      return (
                        <g
                          class="cursor-pointer"
                          onMouseEnter={() => setHoveredMonth(row.month)}
                          onClick={() => setHoveredMonth(row.month)}
                        >
                          <rect
                            x={x0() + 2}
                            y={chartTopPad}
                            width={groupWidth - 4}
                            height={plotHeight}
                            rx="4"
                            fill="currentColor"
                            class={isFocused() ? "text-base-200/80" : "text-transparent"}
                          />

                          <Show when={chartMode() === "volume"}>
                            <rect
                              x={volStartX()}
                              y={baseY - scaleY(row.gmvCents)}
                              width={volBarW}
                              height={Math.max(1, scaleY(row.gmvCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-base-content/35"
                            />
                            <rect
                              x={volStartX() + volBarW + 2}
                              y={baseY - scaleY(row.hostPayoutCents)}
                              width={volBarW}
                              height={Math.max(1, scaleY(row.hostPayoutCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-warning"
                            />
                            <rect
                              x={volStartX() + (volBarW + 2) * 2}
                              y={baseY - scaleY(row.serviceFeeCents + row.adRevenueCents)}
                              width={volBarW}
                              height={Math.max(1, scaleY(row.serviceFeeCents + row.adRevenueCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-primary"
                            />
                          </Show>

                          <Show when={chartMode() === "revenue"}>
                            <rect
                              x={center() - revBarW / 2}
                              y={baseY - scaleY(row.serviceFeeCents)}
                              width={revBarW}
                              height={Math.max(row.serviceFeeCents > 0 ? 2 : 0, scaleY(row.serviceFeeCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-primary"
                            />
                            <rect
                              x={center() - revBarW / 2}
                              y={baseY - scaleY(row.serviceFeeCents) - scaleY(row.adRevenueCents)}
                              width={revBarW}
                              height={Math.max(row.adRevenueCents > 0 ? 2 : 0, scaleY(row.adRevenueCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-secondary"
                            />
                          </Show>

                          <Show when={chartMode() === "payouts"}>
                            <rect
                              x={payStartX()}
                              y={baseY - scaleY(row.hostPayoutCents)}
                              width={payBarW}
                              height={Math.max(row.hostPayoutCents > 0 ? 2 : 0, scaleY(row.hostPayoutCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-success"
                            />
                            <rect
                              x={payStartX() + payBarW + 3}
                              y={baseY - scaleY(row.taxCollectedCents)}
                              width={payBarW}
                              height={Math.max(row.taxCollectedCents > 0 ? 2 : 0, scaleY(row.taxCollectedCents))}
                              rx="2"
                              fill="currentColor"
                              class="text-info"
                            />
                          </Show>

                          <text
                            x={center()}
                            y={chartHeight - 8}
                            text-anchor="middle"
                            font-size="9.5"
                            fill="currentColor"
                            class={isFocused() ? "font-bold opacity-100" : "opacity-65"}
                          >
                            {formatYearMonthLabel(row.month)}
                          </text>
                        </g>
                      );
                    }}
                  </For>
                </svg>
              );
            })()}
          </div>

          {/* Chart Legend */}
          <div class="flex flex-wrap items-center gap-4 text-[11px] opacity-80 pt-1">
            <Show when={chartMode() === "volume"}>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-base-content/35" /> GMV
              </span>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-warning" /> Host Payouts
              </span>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-primary" /> Platform Revenue (Fees + Ads)
              </span>
            </Show>
            <Show when={chartMode() === "revenue"}>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-primary" /> Booking Service Fees
              </span>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-secondary" /> Paid Self-Serve Ads
              </span>
            </Show>
            <Show when={chartMode() === "payouts"}>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-success" /> Host Net Payouts
              </span>
              <span class="flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-sm bg-info" /> Lodging Taxes Collected
              </span>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
}
