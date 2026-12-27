import { For, Show, createSignal } from "solid-js";
import { ChevronDown, ChevronUp, RotateCcw, Sliders } from "@lucide/solid";
import {
  DEFAULT_AI_PRICING_PROFILE,
  LAST_MINUTE_MODE_OPTIONS,
  PRICING_GOAL_OPTIONS,
  PROPERTY_TIER_OPTIONS,
  STAY_MIX_OPTIONS,
  VALUE_BOOSTER_OPTIONS,
  WEEKDAY_LABELS,
  hasCustomAdvancedOverrides,
  type AiPricingAdvancedOverrides,
  type AiPricingProfile,
  type AutoCalibrationMode,
  type DemandSensitivity,
  type DynamicMinStayMode,
  type FarOutMode,
  type OrphanGapMode,
  type PriceRoundingMode,
  type SeasonalitySensitivity,
  type ValueBooster,
} from "~/lib/pricing-strategies";

interface AiPricingProfilePanelProps {
  profile: AiPricingProfile;
  onChange: (next: AiPricingProfile) => void;
  defaultOpen?: boolean;
}

export default function AiPricingProfilePanel(props: AiPricingProfilePanelProps) {
  const [onboardingToggle, setOnboardingToggle] = createSignal<boolean | null>(null);
  const [showAdvanced, setShowAdvanced] = createSignal(false);

  const showOnboarding = () => onboardingToggle() ?? (props.defaultOpen ?? true);

  const updateProfile = (patch: Partial<AiPricingProfile>) => {
    props.onChange({
      ...props.profile,
      ...patch,
      profileVersion: 1,
      completedAt: new Date().toISOString(),
    });
  };

  const updateAdvanced = (patch: Partial<AiPricingAdvancedOverrides>) => {
    const prevAdv = props.profile.advancedOverrides ?? {};
    updateProfile({
      advancedOverrides: {
        ...prevAdv,
        ...patch,
      },
    });
  };

  const toggleBooster = (id: ValueBooster) => {
    const current = props.profile.valueBoosters ?? [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    updateProfile({ valueBoosters: next });
  };

  const toggleAllowedDay = (
    field: "allowedCheckInDays" | "allowedCheckOutDays",
    day: number
  ) => {
    const current = props.profile.advancedOverrides?.[field] ?? [0, 1, 2, 3, 4, 5, 6];
    let next: number[];
    if (current.includes(day)) {
      if (current.length <= 1) return;
      next = current.filter((d) => d !== day);
    } else {
      next = [...current, day].sort((a, b) => a - b);
    }
    updateAdvanced({ [field]: next.length === 7 ? null : next });
  };

  const updateDayOfWeekPercent = (day: number, raw: string) => {
    const prev = { ...(props.profile.advancedOverrides?.dayOfWeekAdjustments ?? {}) };
    if (!raw.trim()) {
      delete prev[day];
    } else {
      const parsed = Math.max(-40, Math.min(60, Math.round(Number(raw) || 0)));
      prev[day] = parsed;
    }
    updateAdvanced({
      dayOfWeekAdjustments: Object.keys(prev).length > 0 ? prev : null,
    });
  };

  const resetAdvancedToRecommended = () => {
    updateProfile({ advancedOverrides: null });
  };

  const hasCustomAdv = () => hasCustomAdvancedOverrides(props.profile);

  const summaryLine = () => {
    const tier =
      PROPERTY_TIER_OPTIONS.find((t) => t.id === props.profile.propertyTier)?.label ?? "Midscale";
    const goal =
      PRICING_GOAL_OPTIONS.find((g) => g.id === props.profile.pricingGoal)?.label ??
      "Balanced Revenue";
    const lm =
      LAST_MINUTE_MODE_OPTIONS.find((l) => l.id === props.profile.lastMinuteMode)?.label ??
      "Market-Driven";
    return `${tier} · ${goal} · Last-Min: ${lm}`;
  };

  return (
    <div class="rounded-lg border border-secondary/30 bg-base-200/40 p-3 space-y-3">
      {/* Header */}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-xs font-bold flex items-center gap-1.5">
            <Sliders class="w-3.5 h-3.5 text-secondary" />
            Personalize Your AI Pricing
            <span class="badge badge-secondary badge-outline badge-xs font-normal">
              Helps AI calibrate accuracy
            </span>
          </div>
          <p class="text-[11px] opacity-75 mt-0.5">{summaryLine()}</p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-xs gap-1"
          onClick={() => setOnboardingToggle(!showOnboarding())}
        >
          {showOnboarding() ? "Hide Questions" : "Edit Preferences"}
          <Show when={showOnboarding()} fallback={<ChevronDown class="w-3.5 h-3.5" />}>
            <ChevronUp class="w-3.5 h-3.5" />
          </Show>
        </button>
      </div>

      {/* Onboarding Questions Q1, Q2, Q4, Q5 (Q3 Floor & Ceiling are right below) */}
      <Show when={showOnboarding()}>
        <div class="space-y-3 pt-2 border-t border-base-300">
          {/* Q1: Property Tier */}
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold">
              1. How does your property compare to nearby rentals of the same size?
            </div>
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
              <For each={PROPERTY_TIER_OPTIONS}>
                {(opt) => {
                  const active = () => props.profile.propertyTier === opt.id;
                  return (
                    <button
                      type="button"
                      class={`text-left rounded-box border px-2.5 py-1.5 transition ${
                        active()
                          ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                          : "border-base-300 bg-base-100 hover:border-secondary/50"
                      }`}
                      onClick={() => updateProfile({ propertyTier: opt.id })}
                    >
                      <div class="text-[11px] font-bold leading-tight">{opt.label}</div>
                      <div class="text-[10px] opacity-70 leading-tight mt-0.5">{opt.hint}</div>
                    </button>
                  );
                }}
              </For>
            </div>
          </div>

          {/* Q2: Revenue Goal */}
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold">2. What is your main pricing goal?</div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <For each={PRICING_GOAL_OPTIONS}>
                {(opt) => {
                  const active = () => props.profile.pricingGoal === opt.id;
                  return (
                    <button
                      type="button"
                      class={`text-left rounded-box border px-2.5 py-1.5 transition ${
                        active()
                          ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                          : "border-base-300 bg-base-100 hover:border-secondary/50"
                      }`}
                      onClick={() => updateProfile({ pricingGoal: opt.id })}
                    >
                      <div class="text-[11px] font-bold leading-tight">{opt.label}</div>
                      <div class="text-[10px] opacity-70 leading-tight mt-0.5">{opt.hint}</div>
                    </button>
                  );
                }}
              </For>
            </div>
          </div>

          {/* Q4: Last-Minute, Orphan Gaps, Far-Out */}
          <div class="space-y-2">
            <div class="text-[11px] font-bold">
              3. How should the AI handle last-minute nights, short gaps &amp; early bookings?
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div class="space-y-1">
                <span class="text-[10px] font-semibold uppercase tracking-wide opacity-75 block">
                  Last-Minute Discounts (≤14d)
                </span>
                <div class="flex flex-wrap gap-1">
                  <For each={LAST_MINUTE_MODE_OPTIONS}>
                    {(opt) => (
                      <button
                        type="button"
                        title={opt.hint}
                        class={`btn btn-xs ${
                          props.profile.lastMinuteMode === opt.id
                            ? "btn-secondary"
                            : "btn-outline"
                        }`}
                        onClick={() => updateProfile({ lastMinuteMode: opt.id })}
                      >
                        {opt.label}
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <div class="space-y-1">
                <span class="text-[10px] font-semibold uppercase tracking-wide opacity-75 block">
                  Short Orphan Gaps (1–2 nt)
                </span>
                <div class="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "AUTO_FILL", label: "Auto-Fill Gaps" },
                      { id: "STRICT", label: "Keep Min-Stay" },
                    ] as Array<{ id: OrphanGapMode; label: string }>
                  ).map((opt) => (
                    <button
                      type="button"
                      class={`btn btn-xs ${
                        props.profile.orphanGapMode === opt.id ? "btn-secondary" : "btn-outline"
                      }`}
                      onClick={() => updateProfile({ orphanGapMode: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div class="space-y-1">
                <span class="text-[10px] font-semibold uppercase tracking-wide opacity-75 block">
                  Far-Out Bookings (90+ days)
                </span>
                <div class="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "PREMIUM", label: "Hold Premium (+10%)" },
                      { id: "STANDARD", label: "Standard Rate" },
                    ] as Array<{ id: FarOutMode; label: string }>
                  ).map((opt) => (
                    <button
                      type="button"
                      class={`btn btn-xs ${
                        props.profile.farOutMode === opt.id ? "btn-secondary" : "btn-outline"
                      }`}
                      onClick={() => updateProfile({ farOutMode: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Q5: Stay Mix & Standout Value Boosters */}
          <div class="space-y-2">
            <div class="text-[11px] font-bold">
              4. Preferred stay length &amp; standout property perks (optional)
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-semibold uppercase opacity-75 mr-1">Stay Mix:</span>
              <For each={STAY_MIX_OPTIONS}>
                {(opt) => (
                  <button
                    type="button"
                    title={opt.hint}
                    class={`btn btn-xs ${
                      props.profile.stayMix === opt.id ? "btn-secondary" : "btn-outline"
                    }`}
                    onClick={() => updateProfile({ stayMix: opt.id })}
                  >
                    {opt.label}
                  </button>
                )}
              </For>
            </div>

            <div class="flex flex-wrap items-center gap-1">
              <span class="text-[10px] font-semibold uppercase opacity-75 mr-1">
                Standout Perks:
              </span>
              <For each={VALUE_BOOSTER_OPTIONS}>
                {(booster) => {
                  const selected = () => (props.profile.valueBoosters ?? []).includes(booster.id);
                  return (
                    <button
                      type="button"
                      class={`btn btn-xs ${selected() ? "btn-primary" : "btn-ghost border border-base-300"}`}
                      onClick={() => toggleBooster(booster.id)}
                    >
                      {selected() ? "✓ " : "+ "}
                      {booster.label}
                    </button>
                  );
                }}
              </For>
            </div>
          </div>
        </div>
      </Show>

      {/* Part 3: Collapsible Advanced Power-User Override Controls */}
      <div class="pt-2 border-t border-base-300 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-xs gap-1 px-1"
            onClick={() => setShowAdvanced((prev) => !prev)}
          >
            <Show when={showAdvanced()} fallback={<ChevronDown class="w-3.5 h-3.5" />}>
              <ChevronUp class="w-3.5 h-3.5" />
            </Show>
            <span class="font-bold">Advanced AI Customizations</span>
            <span
              class={`badge badge-xs ${
                hasCustomAdv() ? "badge-warning" : "badge-ghost"
              }`}
            >
              {hasCustomAdv() ? "Custom Override" : "Auto (from Profile)"}
            </span>
          </button>

          <Show when={hasCustomAdv()}>
            <button
              type="button"
              class="btn btn-ghost btn-xs gap-1 text-[11px]"
              onClick={resetAdvancedToRecommended}
            >
              <RotateCcw class="w-3 h-3" />
              Reset to AI Recommended
            </button>
          </Show>
        </div>

        <Show when={showAdvanced()}>
          <div class="rounded-box bg-base-100 border border-base-300 p-3 space-y-3 text-xs">
            {/* Sensitivity, Rounding & Auto-Calibration */}
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Auto-Calibration Mode
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={props.profile.advancedOverrides?.autoCalibrationMode ?? "AUTO"}
                  onChange={(e) =>
                    updateAdvanced({
                      autoCalibrationMode: e.currentTarget.value as AutoCalibrationMode,
                    })
                  }
                >
                  <option value="AUTO">Auto-Adjust (Bounded ±12%)</option>
                  <option value="SUGGEST_ONLY">Suggest Only (Notify Me)</option>
                  <option value="PAUSED">Paused (Manual)</option>
                </select>
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Seasonality Swing
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={props.profile.advancedOverrides?.seasonalitySensitivity ?? ""}
                  onChange={(e) =>
                    updateAdvanced({
                      seasonalitySensitivity: (e.currentTarget.value ||
                        null) as SeasonalitySensitivity | null,
                    })
                  }
                >
                  <option value="">Auto (from Goal)</option>
                  <option value="CONSERVATIVE">Conservative</option>
                  <option value="RECOMMENDED">Recommended</option>
                  <option value="AGGRESSIVE">Aggressive</option>
                  <option value="FLAT">Flat (No Seasonality)</option>
                </select>
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Event / Demand Sensitivity
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={props.profile.advancedOverrides?.demandSensitivity ?? ""}
                  onChange={(e) =>
                    updateAdvanced({
                      demandSensitivity: (e.currentTarget.value ||
                        null) as DemandSensitivity | null,
                    })
                  }
                >
                  <option value="">Recommended</option>
                  <option value="LOW">Low (Steadier)</option>
                  <option value="RECOMMENDED">Recommended</option>
                  <option value="HIGH">High (Max Event Spikes)</option>
                  <option value="OFF">Off</option>
                </select>
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">Price Rounding</span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={props.profile.advancedOverrides?.priceRounding ?? "NEAREST_1"}
                  onChange={(e) =>
                    updateAdvanced({
                      priceRounding:
                        e.currentTarget.value === "NEAREST_1"
                          ? null
                          : (e.currentTarget.value as PriceRoundingMode),
                    })
                  }
                >
                  <option value="NEAREST_1">Nearest $1 (Default)</option>
                  <option value="NEAREST_5">Nearest $5</option>
                  <option value="PSYCHOLOGICAL_99">Ending in 9 ($99 / $149)</option>
                </select>
              </label>
            </div>

            {/* Custom Lead-Time & Orphan Overrides */}
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-base-200">
              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Custom Last-Min Max (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  placeholder="Auto"
                  class="input input-bordered input-xs w-full"
                  value={props.profile.advancedOverrides?.customLastMinuteMaxDiscountPercent ?? ""}
                  onInput={(e) =>
                    updateAdvanced({
                      customLastMinuteMaxDiscountPercent: e.currentTarget.value.trim()
                        ? Math.max(0, Math.min(50, Math.round(Number(e.currentTarget.value) || 0)))
                        : null,
                    })
                  }
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Last-Min Window (days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  placeholder="14"
                  class="input input-bordered input-xs w-full"
                  value={props.profile.advancedOverrides?.customLastMinuteWindowDays ?? ""}
                  onInput={(e) =>
                    updateAdvanced({
                      customLastMinuteWindowDays: e.currentTarget.value.trim()
                        ? Math.max(1, Math.min(30, Math.round(Number(e.currentTarget.value) || 14)))
                        : null,
                    })
                  }
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Custom Far-Out (+%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  placeholder="Auto"
                  class="input input-bordered input-xs w-full"
                  value={props.profile.advancedOverrides?.customFarOutPremiumPercent ?? ""}
                  onInput={(e) =>
                    updateAdvanced({
                      customFarOutPremiumPercent: e.currentTarget.value.trim()
                        ? Math.max(0, Math.min(40, Math.round(Number(e.currentTarget.value) || 0)))
                        : null,
                    })
                  }
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Orphan Gap Discount (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  placeholder="12"
                  class="input input-bordered input-xs w-full"
                  value={props.profile.advancedOverrides?.customOrphanDiscountPercent ?? ""}
                  onInput={(e) =>
                    updateAdvanced({
                      customOrphanDiscountPercent: e.currentTarget.value.trim()
                        ? Math.max(0, Math.min(40, Math.round(Number(e.currentTarget.value) || 12)))
                        : null,
                    })
                  }
                />
              </label>
            </div>

            {/* Optional Minimum Weekend & Far-Out Floor Guardrails */}
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-base-200">
              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Min Weekend Floor ($)
                </span>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  placeholder="None"
                  class="input input-bordered input-xs w-full"
                  value={
                    props.profile.advancedOverrides?.minWeekendRateCents != null
                      ? Math.round(props.profile.advancedOverrides.minWeekendRateCents / 100)
                      : ""
                  }
                  onInput={(e) => {
                    const val = e.currentTarget.value.trim();
                    const dollars = Number(val);
                    updateAdvanced({
                      minWeekendRateCents:
                        val && Number.isFinite(dollars) && dollars >= 1
                          ? Math.round(dollars * 100)
                          : null,
                    });
                  }}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Far-Out Floor Starts (days)
                </span>
                <input
                  type="number"
                  min={7}
                  max={365}
                  placeholder="30"
                  class="input input-bordered input-xs w-full"
                  value={props.profile.advancedOverrides?.minFarOutWindowDays ?? ""}
                  onInput={(e) =>
                    updateAdvanced({
                      minFarOutWindowDays: e.currentTarget.value.trim()
                        ? Math.max(7, Math.min(365, Math.round(Number(e.currentTarget.value) || 30)))
                        : null,
                    })
                  }
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Far-Out Min Weekday ($)
                </span>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  placeholder="None"
                  class="input input-bordered input-xs w-full"
                  value={
                    props.profile.advancedOverrides?.minFarOutWeekdayRateCents != null
                      ? Math.round(props.profile.advancedOverrides.minFarOutWeekdayRateCents / 100)
                      : ""
                  }
                  onInput={(e) => {
                    const val = e.currentTarget.value.trim();
                    const dollars = Number(val);
                    updateAdvanced({
                      minFarOutWeekdayRateCents:
                        val && Number.isFinite(dollars) && dollars >= 1
                          ? Math.round(dollars * 100)
                          : null,
                    });
                  }}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Far-Out Min Weekend ($)
                </span>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  placeholder="None"
                  class="input input-bordered input-xs w-full"
                  value={
                    props.profile.advancedOverrides?.minFarOutWeekendRateCents != null
                      ? Math.round(props.profile.advancedOverrides.minFarOutWeekendRateCents / 100)
                      : ""
                  }
                  onInput={(e) => {
                    const val = e.currentTarget.value.trim();
                    const dollars = Number(val);
                    updateAdvanced({
                      minFarOutWeekendRateCents:
                        val && Number.isFinite(dollars) && dollars >= 1
                          ? Math.round(dollars * 100)
                          : null,
                    });
                  }}
                />
              </label>
            </div>

            {/* Dynamic Min-Stay Cascade, Booking Recency & New-Listing Launch Ramp */}
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-base-200">
              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Dynamic Min-Stay Cascade
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={props.profile.advancedOverrides?.dynamicMinStayMode ?? "OFF"}
                  onChange={(e) =>
                    updateAdvanced({
                      dynamicMinStayMode:
                        e.currentTarget.value === "OFF"
                          ? null
                          : (e.currentTarget.value as DynamicMinStayMode),
                    })
                  }
                >
                  <option value="OFF">Off (Use fixed min nights)</option>
                  <option value="BALANCED">Balanced (1nt ≤6d, 2nt wknd &amp; &gt;90d)</option>
                  <option value="STRICT_FAR_OUT">Protect Peak (1nt ≤6d, 2nt wknd, 3nt &gt;90d)</option>
                </select>
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  Booking Recency Nudge
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={
                    props.profile.advancedOverrides?.bookingRecencyDiscountEnabled === false
                      ? "OFF"
                      : "ON"
                  }
                  onChange={(e) =>
                    updateAdvanced({
                      bookingRecencyDiscountEnabled:
                        e.currentTarget.value === "OFF" ? false : null,
                    })
                  }
                >
                  <option value="ON">Auto (-5% to -15% if 14+d cold)</option>
                  <option value="OFF">Off</option>
                </select>
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-1">
                  New Listing Launch Ramp
                </span>
                <select
                  class="select select-bordered select-xs w-full"
                  value={
                    props.profile.advancedOverrides?.launchRampEnabled
                      ? String(props.profile.advancedOverrides?.launchRampDiscountPercent ?? 10)
                      : "OFF"
                  }
                  onChange={(e) => {
                    const val = e.currentTarget.value;
                    if (val === "OFF") {
                      updateAdvanced({ launchRampEnabled: null, launchRampDiscountPercent: null });
                    } else {
                      updateAdvanced({
                        launchRampEnabled: true,
                        launchRampDiscountPercent: Number(val) || 10,
                      });
                    }
                  }}
                >
                  <option value="OFF">Off</option>
                  <option value="10">Standard (-10% for first 3 stays)</option>
                  <option value="15">Bold (-15% for first 3 stays)</option>
                </select>
              </label>
            </div>

            {/* Per-Day-of-Week % Adjustments */}
            <div class="pt-2 border-t border-base-200 space-y-1.5">
              <div class="text-[11px] font-semibold">
                Per-Day-of-Week Adjustments (% vs. Base — optional)
              </div>
              <div class="grid grid-cols-7 gap-1">
                <For each={WEEKDAY_LABELS}>
                  {(wd) => (
                    <label class="form-control">
                      <span class="text-[10px] opacity-75 text-center mb-0.5">{wd.label}</span>
                      <input
                        type="number"
                        min={-40}
                        max={60}
                        placeholder="0%"
                        class="input input-bordered input-xs px-1 text-center w-full"
                        value={
                          props.profile.advancedOverrides?.dayOfWeekAdjustments?.[wd.day] ?? ""
                        }
                        onInput={(e) => updateDayOfWeekPercent(wd.day, e.currentTarget.value)}
                      />
                    </label>
                  )}
                </For>
              </div>
            </div>

            {/* Allowed Check-In / Check-Out Days */}
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-base-200">
              <div>
                <span class="text-[11px] font-semibold block mb-1">Allowed Check-In Days</span>
                <div class="flex flex-wrap gap-1">
                  <For each={WEEKDAY_LABELS}>
                    {(wd) => {
                      const allowed = () =>
                        (
                          props.profile.advancedOverrides?.allowedCheckInDays ?? [
                            0, 1, 2, 3, 4, 5, 6,
                          ]
                        ).includes(wd.day);
                      return (
                        <button
                          type="button"
                          class={`btn btn-xs ${allowed() ? "btn-primary" : "btn-outline opacity-60"}`}
                          onClick={() => toggleAllowedDay("allowedCheckInDays", wd.day)}
                        >
                          {wd.label}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>

              <div>
                <span class="text-[11px] font-semibold block mb-1">Allowed Check-Out Days</span>
                <div class="flex flex-wrap gap-1">
                  <For each={WEEKDAY_LABELS}>
                    {(wd) => {
                      const allowed = () =>
                        (
                          props.profile.advancedOverrides?.allowedCheckOutDays ?? [
                            0, 1, 2, 3, 4, 5, 6,
                          ]
                        ).includes(wd.day);
                      return (
                        <button
                          type="button"
                          class={`btn btn-xs ${allowed() ? "btn-primary" : "btn-outline opacity-60"}`}
                          onClick={() => toggleAllowedDay("allowedCheckOutDays", wd.day)}
                        >
                          {wd.label}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </div>

            {/* Local Context Note for AI */}
            <label class="form-control pt-2 border-t border-base-200">
              <span class="label-text text-[11px] font-semibold mb-1">
                Local Context Note for the AI (optional, max 240 chars)
              </span>
              <textarea
                rows={2}
                maxlength={240}
                placeholder="e.g. Across from Lakefront Amphitheater; HOA requires 2-night minimum; newly remodeled kitchen in 2026."
                class="textarea textarea-bordered textarea-xs w-full"
                value={props.profile.advancedOverrides?.localContextNote ?? ""}
                onInput={(e) =>
                  updateAdvanced({
                    localContextNote: e.currentTarget.value.trim()
                      ? e.currentTarget.value.slice(0, 240)
                      : null,
                  })
                }
              />
            </label>
          </div>
        </Show>
      </div>
    </div>
  );
}

export { DEFAULT_AI_PRICING_PROFILE };
