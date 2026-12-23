import { Show, createEffect } from "solid-js";
import { ArrowRight, Check, Sparkles, X } from "@lucide/solid";
import AnchoredHostPlusCallout from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import type { AiPropertyPricingEstimate } from "~/lib/pricing-strategies";

export interface BaseRateAiState {
  loading: boolean;
  error: string | null;
  estimate: AiPropertyPricingEstimate | null;
  selectedTier: "conservative" | "market" | "premium";
  /** When non-null, a track-changes proposal for Base Nightly Rate is awaiting Accept / Decline. */
  pendingProposedRateCents?: number | null;
  /** When non-null, a track-changes proposal for Cleaning Fee is awaiting Accept / Decline. */
  pendingCleaningFeeCents?: number | null;
  /** When non-null, a track-changes proposal for Security Deposit is awaiting Accept / Decline. */
  pendingSecurityDepositCents?: number | null;
  /** Snapshot of the host's previous Base Nightly Rate string before accepting. */
  previousRateDollars?: string | null;
  showHostPlusGate: boolean;
  anchorEl: HTMLElement | null;
}

interface BaseRateAiButtonProps {
  loading: boolean;
  isHostPlus: boolean;
  onClick: (anchorEl: HTMLElement) => void;
}

export function BaseRateAiButton(props: BaseRateAiButtonProps) {
  const actionFb = createActionFeedback();

  createEffect(
    () => props.loading,
    (isLoading, prevLoading) => {
      if (prevLoading === true && !isLoading) {
        actionFb.markDone("aiPrice");
      }
    }
  );

  return (
    <button
      type="button"
      class={`btn btn-xs gap-1 shrink-0 ${
        actionFb.isDone("aiPrice") ? "btn-success" : "btn-secondary btn-outline"
      }`}
      disabled={props.loading}
      onClick={(e) => props.onClick(e.currentTarget)}
    >
      <ActionLabel
        pending={props.loading}
        done={actionFb.isDone("aiPrice")}
        idle="Get AI Price"
        pendingText="Getting AI Price..."
        doneText="AI Price Ready!"
        idleIcon={<Sparkles class="w-3 h-3" />}
      />
      <Show when={!props.isHostPlus}>
        <span class="badge badge-warning badge-xs">Host Plus</span>
      </Show>
    </button>
  );
}

interface BaseRateTrackChangesControlProps {
  currentRateDollars: string;
  proposedRateCents: number;
  /** Human-readable field name for accessible labels/titles (defaults to "Base Nightly Rate"). */
  fieldLabel?: string;
  /** Allow $0 as a valid previous value (true for Cleaning Fee & Security Deposit). */
  allowZero?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

/**
 * Document-style "Track Changes" inline control for pricing & fee fields:
 * crosses out the old price in red, shows the AI-proposed price highlighted in green,
 * and lets the host explicitly Accept or Decline before modifying the field.
 */
export function BaseRateTrackChangesControl(props: BaseRateTrackChangesControlProps) {
  const label = () => props.fieldLabel ?? "Base Nightly Rate";
  const proposedDollars = () => Math.round(props.proposedRateCents / 100);
  const oldNum = () => {
    const trimmed = props.currentRateDollars.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return null;
    if (props.allowZero ? n < 0 : n <= 0) return null;
    return Math.round(n);
  };
  const deltaLabel = () => {
    const prev = oldNum();
    if (prev === null) return null;
    const diff = proposedDollars() - prev;
    if (diff === 0) return "Same";
    return diff > 0 ? `+$${diff}` : `-$${Math.abs(diff)}`;
  };

  return (
    <div
      class="flex flex-wrap items-center justify-between gap-1.5 rounded-btn border border-secondary/50 bg-base-100 px-2 py-1 min-h-8 shadow-xs"
      role="group"
      aria-label={`Suggested AI ${label()} change`}
    >
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        <Show
          when={oldNum() !== null}
          fallback={
            <del class="line-through text-error/70 bg-error/10 px-1.5 py-0.5 rounded text-[11px]">
              Empty
            </del>
          }
        >
          <del
            class="line-through decoration-2 text-error bg-error/10 px-1.5 py-0.5 rounded font-medium"
            title={`Current ${label()}`}
          >
            ${oldNum()}
          </del>
        </Show>
        <ArrowRight class="w-3 h-3 opacity-50 shrink-0" />
        <ins
          class="no-underline font-bold text-success bg-success/15 px-1.5 py-0.5 rounded"
          title={`AI Proposed ${label()}`}
        >
          ${proposedDollars()}
        </ins>
        <Show when={deltaLabel()}>
          {(d) => <span class="text-[10px] font-medium opacity-65">({d()})</span>}
        </Show>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          class="btn btn-success btn-xs h-6 min-h-0 px-2 gap-0.5"
          aria-label={
            props.fieldLabel
              ? `Accept AI ${props.fieldLabel} of $${proposedDollars()}`
              : `Accept AI price of $${proposedDollars()}`
          }
          onClick={() => props.onAccept()}
        >
          <Check class="w-3 h-3" />
          Accept
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-xs h-6 min-h-0 px-2 text-error hover:bg-error/10 gap-0.5"
          aria-label={
            props.fieldLabel
              ? `Decline AI ${props.fieldLabel} suggestion`
              : "Decline AI price suggestion"
          }
          onClick={() => props.onDecline()}
        >
          <X class="w-3 h-3" />
          Decline
        </button>
      </div>
    </div>
  );
}

interface BaseRateAiResultBannerProps {
  state: BaseRateAiState;
  returnTo: string;
  onSelectTier: (tier: "conservative" | "market" | "premium", rateCents: number) => void;
  onAcceptAll?: () => void;
  onDeclineAll?: () => void;
  onApplyRecommendedExtras?: (estimate: AiPropertyPricingEstimate) => void;
  onDismiss: () => void;
}

export function BaseRateAiResultBanner(props: BaseRateAiResultBannerProps) {
  const pendingCount = () =>
    (typeof props.state.pendingProposedRateCents === "number" &&
    props.state.pendingProposedRateCents >= 100
      ? 1
      : 0) +
    (typeof props.state.pendingCleaningFeeCents === "number" &&
    props.state.pendingCleaningFeeCents >= 0
      ? 1
      : 0) +
    (typeof props.state.pendingSecurityDepositCents === "number" &&
    props.state.pendingSecurityDepositCents >= 0
      ? 1
      : 0);
  const hasPendingChange = () => pendingCount() > 0;

  return (
    <>
      <Show when={props.state.showHostPlusGate}>
        <AnchoredHostPlusCallout
          featureName="AI Base Price Estimator"
          headline="Upgrade to Host Plus to get AI-powered Base Nightly Rates"
          detail="To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to research live local comps, resort ADRs, and occupancy data to recommend your ideal Base Nightly Rate."
          returnTo={props.returnTo}
          anchorEl={props.state.anchorEl}
          pointerAlign="left"
          onDismiss={props.onDismiss}
        />
      </Show>

      <Show when={props.state.error}>
        <div class="alert alert-error text-xs py-2 flex items-center justify-between gap-2">
          <span>{props.state.error}</span>
          <button type="button" class="btn btn-ghost btn-xs" onClick={props.onDismiss}>
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      </Show>

      <Show when={props.state.estimate}>
        {(est) => (
          <div class="rounded-box bg-secondary/10 border border-secondary/35 p-3 space-y-2 text-xs">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="space-y-0.5">
                <div class="font-bold flex flex-wrap items-center gap-1.5">
                  <Sparkles class="w-3.5 h-3.5 text-secondary" />
                  AI Recommended Base Price: $
                  {Math.round(
                    (props.state.pendingProposedRateCents ?? est().aiSuggestedNightlyRateCents) /
                      100
                  )}
                  /night
                  <Show when={hasPendingChange()}>
                    <span class="badge badge-info badge-xs">Pending Review</span>
                  </Show>
                  <Show when={!hasPendingChange()}>
                    <span class="badge badge-success badge-xs">Applied</span>
                  </Show>
                  <Show when={est().floorApplied}>
                    <span class="badge badge-warning badge-xs">Min Floor Applied</span>
                  </Show>
                </div>
                <p class="text-[11px] opacity-80 leading-snug">{est().rationale}</p>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <Show when={pendingCount() >= 2 && props.onAcceptAll}>
                  <button
                    type="button"
                    class="btn btn-success btn-xs gap-1"
                    onClick={() => props.onAcceptAll?.()}
                  >
                    <Check class="w-3 h-3" />
                    Accept All ({pendingCount()})
                  </button>
                </Show>
                <Show when={pendingCount() >= 2 && props.onDeclineAll}>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs text-error hover:bg-error/10 gap-1"
                    onClick={() => props.onDeclineAll?.()}
                  >
                    <X class="w-3 h-3" />
                    Decline All
                  </button>
                </Show>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-circle"
                  aria-label="Dismiss AI base price suggestion"
                  onClick={props.onDismiss}
                >
                  <X class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <Show when={est().positioningTiers}>
              {(tiers) => (
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-semibold opacity-75">Pick a tier:</span>
                  <button
                    type="button"
                    class={`btn btn-xs ${
                      props.state.selectedTier === "conservative"
                        ? "btn-secondary"
                        : "btn-outline"
                    }`}
                    onClick={() =>
                      props.onSelectTier("conservative", tiers().conservativeRateCents)
                    }
                  >
                    Conservative · ${Math.round(tiers().conservativeRateCents / 100)}/nt
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs ${
                      props.state.selectedTier === "market" ? "btn-secondary" : "btn-outline"
                    }`}
                    onClick={() => props.onSelectTier("market", tiers().marketRateCents)}
                  >
                    Market Median · ${Math.round(tiers().marketRateCents / 100)}/nt
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs ${
                      props.state.selectedTier === "premium" ? "btn-secondary" : "btn-outline"
                    }`}
                    onClick={() => props.onSelectTier("premium", tiers().premiumRateCents)}
                  >
                    Premium · ${Math.round(tiers().premiumRateCents / 100)}/nt
                  </button>
                </div>
              )}
            </Show>

            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div class="flex flex-wrap items-center gap-1.5">
                <Show when={est().webGrounded}>
                  <span class="badge badge-success badge-outline badge-xs">Live Web Comps</span>
                </Show>
                <Show when={est().marketAdrCents}>
                  <span class="badge badge-ghost badge-xs">
                    Market ADR: ${Math.round(est().marketAdrCents! / 100)}/nt
                  </span>
                </Show>
                <Show when={est().estimatedOccupancyPercent}>
                  <span class="badge badge-ghost badge-xs">
                    Est. Occupancy: {est().estimatedOccupancyPercent}%
                  </span>
                </Show>
                <Show when={typeof est().recommendedCleaningFeeCents === "number"}>
                  <span class="badge badge-ghost badge-xs">
                    Cleaning: ${Math.round(est().recommendedCleaningFeeCents! / 100)}
                  </span>
                </Show>
                <Show when={typeof est().recommendedSecurityDepositCents === "number"}>
                  <span class="badge badge-ghost badge-xs">
                    Deposit: ${Math.round(est().recommendedSecurityDepositCents! / 100)}
                  </span>
                </Show>
                <Show when={est().recommendedMinRateCents}>
                  <span class="badge badge-ghost badge-xs">
                    Suggested Floor: ${Math.round(est().recommendedMinRateCents! / 100)}/nt
                  </span>
                </Show>
                <span class="opacity-70">Confidence: {est().confidence}</span>
              </div>

              <Show when={props.onApplyRecommendedExtras}>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs text-secondary font-semibold"
                  onClick={() => props.onApplyRecommendedExtras?.(est())}
                >
                  Apply Suggested Floor ($
                  {Math.round(
                    (est().recommendedMinRateCents ?? est().aiSuggestedNightlyRateCents * 0.72) /
                      100
                  )}
                  ) &amp; Weekend ($
                  {Math.round(est().recommendedWeekendNightlyRateCents / 100)})
                </button>
              </Show>
            </div>
          </div>
        )}
      </Show>
    </>
  );
}
