import { Show, createEffect, createSignal } from "solid-js";
import { Crown, X } from "@lucide/solid";
import PlusSavingsPromo from "~/components/membership/PlusSavingsPromo";

export type AnchoredPlusPlan = "HOST_PLUS" | "GUEST_PLUS" | "BOTH";

export interface AnchoredPlusCalloutProps {
  plan?: AnchoredPlusPlan;
  featureName: string;
  headline: string;
  detail: string;
  returnTo?: string;
  subscribeLabel?: string;
  /** Exact DOM element (button or card) the user clicked so the arrow lines up dead-center with it */
  anchorEl?: HTMLElement | null;
  /** Fallback alignment when anchorEl isn't available (e.g. SSR or tests) */
  pointerAlign?: "ai-grid-card" | "left" | "right" | "center";
  onDismiss?: () => void;
}

export function AnchoredPlusCallout(props: AnchoredPlusCalloutProps) {
  let boxRef: HTMLDivElement | undefined;
  const [measuredLeftPx, setMeasuredLeftPx] = createSignal<number | null>(null);

  const plan = (): AnchoredPlusPlan => props.plan ?? "HOST_PLUS";

  const recomputeArrowPosition = (anchor: HTMLElement | null | undefined) => {
    if (typeof window === "undefined") return;
    if (!anchor || !boxRef) {
      setMeasuredLeftPx(null);
      return;
    }
    const targetRect = anchor.getBoundingClientRect();
    const boxRect = boxRef.getBoundingClientRect();
    if (targetRect.width <= 0 || boxRect.width <= 0) {
      setMeasuredLeftPx(null);
      return;
    }
    // CSS left: 0 starts inside the 2px left border; center of 14px arrow is +7px => subtract 9px
    const targetCenterX = targetRect.left + targetRect.width / 2;
    const rawLeft = targetCenterX - boxRect.left - 9;
    const clamped = Math.max(12, Math.min(Math.max(12, boxRect.width - 30), rawLeft));
    setMeasuredLeftPx(Math.round(clamped));
  };

  createEffect(
    () => props.anchorEl ?? null,
    (anchor) => {
      if (typeof window === "undefined") return;
      recomputeArrowPosition(anchor);
      const rafId = window.requestAnimationFrame(() => recomputeArrowPosition(anchor));
      const onResize = () => recomputeArrowPosition(anchor);
      window.addEventListener("resize", onResize);

      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined" && boxRef) {
        ro = new ResizeObserver(() => recomputeArrowPosition(anchor));
        ro.observe(boxRef);
        if (anchor) ro.observe(anchor);
      }

      return () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener("resize", onResize);
        ro?.disconnect();
      };
    }
  );

  const pointerPositionClass = () => {
    if (measuredLeftPx() !== null) return "";
    switch (props.pointerAlign) {
      case "ai-grid-card":
        return "left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-[24%] lg:right-[15%]";
      case "right":
        return "right-8";
      case "center":
        return "left-1/2 -translate-x-1/2";
      case "left":
      default:
        return "left-8";
    }
  };

  const isGuestOnly = () => plan() === "GUEST_PLUS";

  const accentBorderClass = () =>
    isGuestOnly() ? "border-primary bg-base-100" : "border-warning bg-base-100";

  const caretClass = () =>
    isGuestOnly()
      ? "bg-base-100 border-l-2 border-t-2 border-primary"
      : "bg-base-100 border-l-2 border-t-2 border-warning";

  const badgeClass = () =>
    isGuestOnly() ? "badge-primary" : "badge-warning";

  const buildHref = (targetPlan: "guest_plus" | "host_plus", mode: "subscribe" | "info") => {
    const query = new URLSearchParams({
      plan: targetPlan,
      ...(mode === "subscribe" ? { action: "subscribe" } : { view: "info" }),
    });
    if (props.returnTo) {
      query.set("returnTo", props.returnTo);
    }
    return `/account/subscription?${query.toString()}#${targetPlan === "host_plus" ? "host-plus-details" : "guest-plus-details"}`;
  };

  return (
    <div
      class="mt-3"
      role="region"
      aria-label={`${plan() === "GUEST_PLUS" ? "Guest Plus" : plan() === "HOST_PLUS" ? "Host Plus" : "Plus"} required for ${props.featureName}`}
    >
      <div
        ref={(el) => {
          boxRef = el;
          recomputeArrowPosition(props.anchorEl);
        }}
        class={`relative rounded-box border-2 p-2.5 shadow-sm ${accentBorderClass()}`}
      >
        {/* Seamless speech-bubble arrow fused directly onto the top border and aligned to anchorEl */}
        <div
          aria-hidden="true"
          style={measuredLeftPx() !== null ? { left: `${measuredLeftPx()}px` } : undefined}
          class={`pointer-events-none absolute -top-[8px] z-10 w-3.5 h-3.5 rotate-45 ${caretClass()} ${pointerPositionClass()}`}
        />

        <div class="flex items-center justify-between gap-2 px-1 pb-1.5">
          <span class={`badge badge-xs font-bold gap-1 ${badgeClass()}`}>
            For: {props.featureName}
          </span>
          <Show when={props.onDismiss}>
            <button
              type="button"
              class="btn btn-ghost btn-xs btn-circle h-5 w-5 min-h-0"
              aria-label={`Dismiss message for ${props.featureName}`}
              onClick={() => props.onDismiss?.()}
            >
              <X class="w-3 h-3" />
            </button>
          </Show>
        </div>

        <Show
          when={plan() !== "BOTH" && !props.subscribeLabel}
          fallback={
            <div class="rounded-lg bg-base-100 text-base-content border border-base-300 p-3 flex flex-wrap items-center justify-between gap-3">
              <div class="space-y-0.5 text-xs min-w-0 flex-1">
                <p class="font-bold flex items-center gap-1.5">
                  <Crown
                    class={`w-3.5 h-3.5 shrink-0 ${
                      isGuestOnly() ? "text-primary" : "text-secondary"
                    }`}
                  />
                  <span>{props.headline}</span>
                </p>
                <p class="opacity-85 leading-relaxed">{props.detail}</p>
              </div>
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <Show when={plan() === "BOTH"}>
                  <a
                    href={buildHref("guest_plus", "subscribe")}
                    class="btn btn-primary btn-xs gap-1"
                  >
                    <Crown class="w-3 h-3" /> Subscribe to Guest Plus
                  </a>
                  <a
                    href={buildHref("host_plus", "subscribe")}
                    class="btn btn-secondary btn-xs gap-1"
                  >
                    <Crown class="w-3 h-3" /> Subscribe to Host Plus
                  </a>
                  <a
                    href="/account/subscription?view=info"
                    class="btn btn-ghost btn-xs"
                  >
                    More Information
                  </a>
                </Show>
                <Show when={plan() === "HOST_PLUS"}>
                  <a
                    href={buildHref("host_plus", "subscribe")}
                    class="btn btn-secondary btn-xs gap-1"
                  >
                    <Crown class="w-3 h-3" /> {props.subscribeLabel ?? "Subscribe"}
                  </a>
                  <a
                    href={buildHref("host_plus", "info")}
                    class="btn btn-ghost btn-xs"
                  >
                    More Information
                  </a>
                </Show>
                <Show when={plan() === "GUEST_PLUS"}>
                  <a
                    href={buildHref("guest_plus", "subscribe")}
                    class="btn btn-primary btn-xs gap-1"
                  >
                    <Crown class="w-3 h-3" /> {props.subscribeLabel ?? "Subscribe"}
                  </a>
                  <a
                    href={buildHref("guest_plus", "info")}
                    class="btn btn-ghost btn-xs"
                  >
                    More Information
                  </a>
                </Show>
              </div>
            </div>
          }
        >
          <PlusSavingsPromo
            plan={plan() as "HOST_PLUS" | "GUEST_PLUS"}
            compact
            {...(props.returnTo ? { returnTo: props.returnTo } : {})}
            headline={props.headline}
            detail={props.detail}
          />
        </Show>
      </div>
    </div>
  );
}

export default AnchoredPlusCallout;
