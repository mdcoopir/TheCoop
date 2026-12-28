import { For, Show, createEffect, createSignal } from "solid-js";
import { Bot, Check, ChevronDown, ChevronUp, DollarSign, Sliders } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import AnchoredHostPlusCallout from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  DEFAULT_HOST_PRICING_STRATEGY,
  LAST_MINUTE_MODE_OPTIONS,
  PRICING_GOAL_OPTIONS,
  PRICING_STRATEGY_OPTIONS,
  STAY_MIX_OPTIONS,
  WEEKDAY_LABELS,
  formatSignedAdjustment,
  getPricingStrategyLabel,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsWeekendRates,
  type FarOutMode,
  type HostDefaultPricingStrategy,
  type LastMinuteMode,
  type OrphanGapMode,
  type PriceAdjustmentType,
  type PricingGoal,
  type PricingStrategyType,
  type StayMixPreference,
} from "~/lib/pricing-strategies";

interface HostDefaultPricingCardProps {
  getIdToken: () => Promise<string>;
  isHostPlus: boolean;
}

export default function HostDefaultPricingCard(props: HostDefaultPricingCardProps) {
  const [expanded, setExpanded] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const actionFb = createActionFeedback();
  const [hasCustomDefault, setHasCustomDefault] = createSignal(false);
  const [showHostPlusGate, setShowHostPlusGate] = createSignal(false);
  const [gateAnchorEl, setGateAnchorEl] = createSignal<HTMLElement | null>(null);
  const [notice, setNotice] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [strategy, setStrategy] = createSignal<PricingStrategyType>(
    DEFAULT_HOST_PRICING_STRATEGY.pricingStrategy
  );
  const [weekendPremiumPercent, setWeekendPremiumPercent] = createSignal(
    DEFAULT_HOST_PRICING_STRATEGY.weekendPremiumPercent
  );
  const [weekendDays, setWeekendDays] = createSignal<number[]>(
    DEFAULT_HOST_PRICING_STRATEGY.weekendDays
  );
  const [weeklyDiscountPercent, setWeeklyDiscountPercent] = createSignal(
    DEFAULT_HOST_PRICING_STRATEGY.weeklyDiscountPercent
  );
  const [monthlyDiscountPercent, setMonthlyDiscountPercent] = createSignal(
    DEFAULT_HOST_PRICING_STRATEGY.monthlyDiscountPercent
  );
  const [minNights, setMinNights] = createSignal(DEFAULT_HOST_PRICING_STRATEGY.minNights);
  const [maxNights, setMaxNights] = createSignal(DEFAULT_HOST_PRICING_STRATEGY.maxNights);
  const [aiAdjType, setAiAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
  const [aiAdjSign, setAiAdjSign] = createSignal<1 | -1>(1);
  const [aiAdjMagnitude, setAiAdjMagnitude] = createSignal("0");
  const [defaultPricingGoal, setDefaultPricingGoal] = createSignal<PricingGoal>("BALANCED_REVPAR");
  const [defaultLastMinuteMode, setDefaultLastMinuteMode] =
    createSignal<LastMinuteMode>("MARKET_DRIVEN");
  const [defaultOrphanGapMode, setDefaultOrphanGapMode] = createSignal<OrphanGapMode>("AUTO_FILL");
  const [defaultFarOutMode, setDefaultFarOutMode] = createSignal<FarOutMode>("PREMIUM");
  const [defaultStayMix, setDefaultStayMix] = createSignal<StayMixPreference>("SHORT_TERM");

  const supportsWeekend = () => strategySupportsWeekendRates(strategy());
  const supportsStayDiscounts = () => strategySupportsLengthOfStayDiscounts(strategy());
  const isAiDynamic = () => strategy() === "AI_DYNAMIC";

  const signedAiAdjValue = () => {
    const raw = Math.max(0, Number(aiAdjMagnitude()) || 0);
    const mag = aiAdjType() === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
    return aiAdjSign() * mag;
  };

  createEffect(
    () => props.getIdToken,
    (getIdToken) => {
      void (async () => {
        setLoading(true);
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-pricing-strategy`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) return;
          const data = (await res.json()) as {
            hasCustomDefault?: boolean;
            defaultPricingStrategy?: HostDefaultPricingStrategy;
          };
          if (data.defaultPricingStrategy) {
            const d = data.defaultPricingStrategy;
            setHasCustomDefault(Boolean(data.hasCustomDefault));
            setStrategy(d.pricingStrategy);
            setWeekendPremiumPercent(d.weekendPremiumPercent ?? 20);
            setWeekendDays(d.weekendDays?.length ? d.weekendDays : [5, 6]);
            setWeeklyDiscountPercent(d.weeklyDiscountPercent ?? 0);
            setMonthlyDiscountPercent(d.monthlyDiscountPercent ?? 0);
            setMinNights(d.minNights ?? 1);
            setMaxNights(d.maxNights ?? 30);
            const adjType: PriceAdjustmentType =
              d.aiPriceAdjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
            const adjVal = d.aiPriceAdjustmentValue ?? 0;
            setAiAdjType(adjType);
            setAiAdjSign(adjVal < 0 ? -1 : 1);
            setAiAdjMagnitude(
              adjType === "PERCENT"
                ? String(Math.abs(adjVal))
                : String(Math.round(Math.abs(adjVal) / 100))
            );
            if (d.aiPricingProfileDefaults) {
              if (d.aiPricingProfileDefaults.pricingGoal) {
                setDefaultPricingGoal(d.aiPricingProfileDefaults.pricingGoal);
              }
              if (d.aiPricingProfileDefaults.lastMinuteMode) {
                setDefaultLastMinuteMode(d.aiPricingProfileDefaults.lastMinuteMode);
              }
              if (d.aiPricingProfileDefaults.orphanGapMode) {
                setDefaultOrphanGapMode(d.aiPricingProfileDefaults.orphanGapMode);
              }
              if (d.aiPricingProfileDefaults.farOutMode) {
                setDefaultFarOutMode(d.aiPricingProfileDefaults.farOutMode);
              }
              if (d.aiPricingProfileDefaults.stayMix) {
                setDefaultStayMix(d.aiPricingProfileDefaults.stayMix);
              }
            }
          }
        } catch {
          // Keep defaults silently
        } finally {
          setLoading(false);
        }
      })();
    }
  );

  const toggleWeekendDay = (day: number) => {
    setWeekendDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleSelectDefaultStrategy = (
    next: PricingStrategyType,
    anchorEl?: HTMLElement | null
  ) => {
    if (next === "AI_DYNAMIC" && !props.isHostPlus) {
      setGateAnchorEl(anchorEl ?? null);
      setShowHostPlusGate(true);
      return;
    }
    setShowHostPlusGate(false);
    setGateAnchorEl(null);
    setStrategy(next);
  };

  const summaryText = () => {
    const parts: string[] = [getPricingStrategyLabel(strategy())];
    if (isAiDynamic()) {
      parts.push(`AI ${formatSignedAdjustment(aiAdjType(), signedAiAdjValue())}`);
      parts.push("AI-managed weekends & seasons");
    } else if (supportsWeekend() && weekendPremiumPercent() > 0) {
      const dayNames = weekendDays()
        .map((d) => WEEKDAY_LABELS.find((w) => w.day === d)?.label)
        .filter(Boolean)
        .join("/");
      parts.push(`+${weekendPremiumPercent()}% on ${dayNames}`);
    }
    if (supportsStayDiscounts()) {
      if (weeklyDiscountPercent() > 0) parts.push(`${weeklyDiscountPercent()}% weekly`);
      if (monthlyDiscountPercent() > 0) parts.push(`${monthlyDiscountPercent()}% monthly`);
    }
    parts.push(`${minNights()}–${maxNights()} nights`);
    return parts.join(" · ");
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (strategy() === "AI_DYNAMIC" && !props.isHostPlus) {
      setShowHostPlusGate(true);
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-pricing-strategy`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          pricingStrategy: strategy(),
          weekendPremiumPercent: supportsWeekend() ? weekendPremiumPercent() : 0,
          weekendDays: weekendDays(),
          weeklyDiscountPercent: supportsStayDiscounts() ? weeklyDiscountPercent() : 0,
          monthlyDiscountPercent: supportsStayDiscounts() ? monthlyDiscountPercent() : 0,
          minNights: minNights(),
          maxNights: maxNights(),
          aiPriceAdjustmentType: aiAdjType(),
          aiPriceAdjustmentValue: signedAiAdjValue(),
          ...(isAiDynamic()
            ? {
                aiPricingProfileDefaults: {
                  pricingGoal: defaultPricingGoal(),
                  lastMinuteMode: defaultLastMinuteMode(),
                  orphanGapMode: defaultOrphanGapMode(),
                  farOutMode: defaultFarOutMode(),
                  stayMix: defaultStayMix(),
                },
              }
            : {}),
        }),
      });
      const data = (await res.json()) as { error?: string; code?: string };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setShowHostPlusGate(true);
        return;
      }
      if (!res.ok) {
        setNotice({ type: "error", text: data.error || "Unable to save default pricing strategy." });
        return;
      }
      setHasCustomDefault(true);
      actionFb.markDone("save");
      setNotice({
        type: "success",
        text: "Default pricing strategy saved! New properties will pre-fill with this strategy, and you can still customize every property individually.",
      });
    } catch {
      setNotice({ type: "error", text: "Network error saving default pricing strategy." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start gap-2.5 min-w-0">
          <div class="p-2 rounded-box bg-primary/10 text-primary shrink-0">
            <Sliders class="w-4 h-4" />
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-bold text-sm">Starter Pricing Defaults (For Hosts Without a PMS / PriceLabs)</h2>
              <Show when={hasCustomDefault()}>
                <span class="badge badge-primary badge-outline badge-xs">Saved Default</span>
              </Show>
            </div>
            <p class="text-xs opacity-75 mt-0.5">
              {loading() ? "Loading default pricing strategy..." : summaryText()}
            </p>
            <p class="text-[11px] opacity-65">
              Already use <strong>OwnerRez</strong> or <strong>PriceLabs</strong>? Connect them on
              the{" "}
              <a href="/dashboard?tab=integrations" class="link link-primary font-medium">
                PMS &amp; Pricing Integrations
              </a>{" "}
              tab so your existing tools control rates automatically.
            </p>
          </div>
        </div>

        <button
          type="button"
          class="btn btn-outline btn-xs gap-1 shrink-0"
          onClick={() => setExpanded((prev) => !prev)}
        >
          <DollarSign class="w-3.5 h-3.5" />
          {expanded() ? "Hide Default Setup" : "Set Default Strategy"}
          <Show when={expanded()} fallback={<ChevronDown class="w-3.5 h-3.5" />}>
            <ChevronUp class="w-3.5 h-3.5" />
          </Show>
        </button>
      </div>

      <Show when={expanded()}>
        <form onSubmit={handleSave} class="space-y-4 pt-3 border-t border-base-200">
          <Show when={notice()}>
            {(msg) => (
              <div
                class={`alert text-xs py-2 ${
                  msg().type === "success" ? "alert-success" : "alert-error"
                }`}
              >
                <span>{msg().text}</span>
              </div>
            )}
          </Show>

          <div class="space-y-2">
            <div class="text-xs font-bold uppercase tracking-wide opacity-75">
              Step 1: Choose Your Default Pricing Strategy
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <For each={PRICING_STRATEGY_OPTIONS}>
                {(opt) => {
                  const active = () => strategy() === opt.id;
                  const isAiCard = opt.id === "AI_DYNAMIC";
                  const isGateTarget = () => isAiCard && showHostPlusGate();
                  return (
                    <button
                      type="button"
                      class={`text-left p-2.5 rounded-box border transition-all ${
                        isGateTarget()
                          ? "border-warning bg-warning/10 ring-2 ring-warning shadow-sm"
                          : active()
                          ? "border-primary bg-primary/10 ring-1 ring-primary"
                          : isAiCard
                          ? "border-secondary/50 bg-secondary/5 hover:border-secondary"
                          : "border-base-300 bg-base-100 hover:border-primary/50"
                      }`}
                      onClick={(e) => handleSelectDefaultStrategy(opt.id, e.currentTarget)}
                    >
                      <div class="flex items-center justify-between gap-1">
                        <span class="font-bold text-xs flex items-center gap-1">
                          <Show when={isAiCard}>
                            <Bot class="w-3.5 h-3.5 text-secondary shrink-0" />
                          </Show>
                          {opt.label}
                        </span>
                        <div class="flex items-center gap-1">
                          <Show when={opt.requiresHostPlus && !props.isHostPlus}>
                            <span class="badge badge-warning badge-xs">Host Plus</span>
                          </Show>
                          <Show when={active()}>
                            <Check class="w-3.5 h-3.5 text-primary shrink-0" />
                          </Show>
                        </div>
                      </div>
                      <p class="text-[11px] font-medium text-primary/90 mt-0.5">{opt.tagline}</p>
                      <p class="text-[11px] opacity-70 mt-1 leading-snug">{opt.description}</p>
                    </button>
                  );
                }}
              </For>
            </div>

            <Show when={showHostPlusGate()}>
              <div class="lg:ml-auto lg:w-2/3">
                <AnchoredHostPlusCallout
                  featureName="AI Smart Pricing Agent"
                  headline="Upgrade to Host Plus to use the AI Smart Pricing Agent"
                  detail="To use this feature, you have to be a Host Plus member. Host Plus unlocks our specialized AI Short-Term Rental Pricing Agent (AI market rate ± your offset, plus per-season AI pricing), AI Listing Copy, AI Trip Highlights, and Featured Boost discounts."
                  returnTo="/dashboard"
                  anchorEl={gateAnchorEl()}
                  pointerAlign="ai-grid-card"
                  onDismiss={() => setShowHostPlusGate(false)}
                />
              </div>
            </Show>
          </div>

          <div class="space-y-3 bg-base-200/50 rounded-box p-3 border border-base-300">
            <div class="text-xs font-bold uppercase tracking-wide opacity-75">
              Step 2: Configure Default Rules for {getPricingStrategyLabel(strategy())}
            </div>

            <Show when={isAiDynamic()}>
              <div class="rounded-lg bg-base-100 border border-secondary/30 p-2.5 space-y-2">
                <div class="text-xs font-semibold">
                  Default AI Price Offset (AI Generated Price ± Your Amount)
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <div class="join">
                    <button
                      type="button"
                      class={`btn btn-xs join-item ${
                        aiAdjSign() === 1 ? "btn-secondary" : "btn-outline"
                      }`}
                      onClick={() => setAiAdjSign(1)}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      class={`btn btn-xs join-item ${
                        aiAdjSign() === -1 ? "btn-secondary" : "btn-outline"
                      }`}
                      onClick={() => setAiAdjSign(-1)}
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={aiAdjType() === "PERCENT" ? 200 : 5000}
                      step="1"
                      class="input input-bordered input-xs join-item w-24"
                      value={aiAdjMagnitude()}
                      onInput={(e) => setAiAdjMagnitude(e.currentTarget.value)}
                    />
                    <select
                      class="select select-bordered select-xs join-item"
                      value={aiAdjType()}
                      onChange={(e) =>
                        setAiAdjType(e.currentTarget.value as PriceAdjustmentType)
                      }
                    >
                      <option value="DOLLARS">$</option>
                      <option value="PERCENT">%</option>
                    </select>
                  </div>
                  <span class="text-[11px] opacity-75">
                    New properties will default to AI Price{" "}
                    <strong>{formatSignedAdjustment(aiAdjType(), signedAiAdjValue())}</strong>.
                  </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-base-200">
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">
                      Default AI Pricing Goal
                    </span>
                    <select
                      class="select select-bordered select-xs w-full"
                      value={defaultPricingGoal()}
                      onChange={(e) => setDefaultPricingGoal(e.currentTarget.value as PricingGoal)}
                    >
                      <For each={PRICING_GOAL_OPTIONS}>
                        {(opt) => <option value={opt.id}>{opt.label}</option>}
                      </For>
                    </select>
                  </label>

                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">
                      Default Last-Minute Rule
                    </span>
                    <select
                      class="select select-bordered select-xs w-full"
                      value={defaultLastMinuteMode()}
                      onChange={(e) =>
                        setDefaultLastMinuteMode(e.currentTarget.value as LastMinuteMode)
                      }
                    >
                      <For each={LAST_MINUTE_MODE_OPTIONS}>
                        {(opt) => <option value={opt.id}>{opt.label} ({opt.hint})</option>}
                      </For>
                    </select>
                  </label>

                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">
                      Default Stay Mix
                    </span>
                    <select
                      class="select select-bordered select-xs w-full"
                      value={defaultStayMix()}
                      onChange={(e) => setDefaultStayMix(e.currentTarget.value as StayMixPreference)}
                    >
                      <For each={STAY_MIX_OPTIONS}>
                        {(opt) => <option value={opt.id}>{opt.label}</option>}
                      </For>
                    </select>
                  </label>
                </div>
              </div>
            </Show>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Default Minimum Stay (nights)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  class="input input-bordered input-sm w-full"
                  value={minNights()}
                  onInput={(e) => setMinNights(Math.max(1, Number(e.currentTarget.value) || 1))}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Default Maximum Stay (nights)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  class="input input-bordered input-sm w-full"
                  value={maxNights()}
                  onInput={(e) => setMaxNights(Math.max(1, Number(e.currentTarget.value) || 30))}
                />
              </label>
            </div>

            <Show when={supportsWeekend() && !isAiDynamic()}>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-base-300">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Weekend Rate Uplift (% above base rate)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    class="input input-bordered input-sm w-full"
                    value={weekendPremiumPercent()}
                    onInput={(e) =>
                      setWeekendPremiumPercent(
                        Math.max(0, Math.min(200, Number(e.currentTarget.value) || 0))
                      )
                    }
                  />
                  <span class="text-[11px] opacity-65 mt-1">
                    Automatically scales to each property&apos;s base nightly rate (e.g. +20% on a
                    $200/night home = $240/night weekends).
                  </span>
                </label>

                <div>
                  <span class="label-text text-xs font-semibold block mb-1">
                    Which nights count as weekend?
                  </span>
                  <div class="flex flex-wrap gap-1.5">
                    <For each={WEEKDAY_LABELS}>
                      {(wd) => {
                        const selected = () => weekendDays().includes(wd.day);
                        return (
                          <button
                            type="button"
                            class={`btn btn-xs ${selected() ? "btn-primary" : "btn-outline"}`}
                            onClick={() => toggleWeekendDay(wd.day)}
                          >
                            {wd.label}
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>
              </div>
            </Show>

            <Show when={supportsStayDiscounts()}>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-base-300">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Weekly Stay Discount (7+ nights, %)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={75}
                    class="input input-bordered input-sm w-full"
                    value={weeklyDiscountPercent()}
                    onInput={(e) =>
                      setWeeklyDiscountPercent(
                        Math.max(0, Math.min(75, Number(e.currentTarget.value) || 0))
                      )
                    }
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Monthly Stay Discount (28+ nights, %)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    class="input input-bordered input-sm w-full"
                    value={monthlyDiscountPercent()}
                    onInput={(e) =>
                      setMonthlyDiscountPercent(
                        Math.max(0, Math.min(80, Number(e.currentTarget.value) || 0))
                      )
                    }
                  />
                </label>
              </div>
            </Show>

            <Show
              when={
                strategy() === "SEASONAL_AND_HOLIDAY" ||
                strategy() === "SMART_BALANCED" ||
                strategy() === "AI_DYNAMIC"
              }
            >
              <p class="text-[11px] opacity-75 pt-2 border-t border-base-300">
                {strategy() === "AI_DYNAMIC"
                  ? "Local seasons and holidays are automatically managed by the AI Pricing Agent per property (with optional custom date overrides whenever you want to lock a specific date)."
                  : "Seasonal & holiday date windows (Fixed or AI Price ± Offset) are configured per property on List Your Property, Edit Property, or each property card below."}
              </p>
            </Show>
          </div>

          <div class="flex items-center justify-end gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              onClick={() => setExpanded(false)}
            >
              Close
            </button>
            <button
              type="submit"
              class={`btn btn-xs gap-1 ${actionFb.isDone("save") ? "btn-success" : "btn-primary"}`}
              disabled={saving()}
            >
              <ActionLabel
                pending={saving()}
                done={actionFb.isDone("save")}
                idle="Save Default Pricing Strategy"
                pendingText="Saving Default..."
                doneText="Saved!"
                idleIcon={<Check class="w-3.5 h-3.5" />}
              />
            </button>
          </div>
        </form>
      </Show>
    </section>
  );
}
