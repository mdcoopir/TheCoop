import { Show, createEffect } from "solid-js";
import { Megaphone } from "@lucide/solid";
import type { AdPlacement } from "~/types/domain";
import { ensureAdSenseScriptLoaded, getAdSenseConfig } from "~/lib/adsense-config";

interface GoogleAdSenseUnitProps {
  placement: AdPlacement;
  compact?: boolean;
  /** When true, fills a parent carousel frame without outer card borders/shadows. */
  embedded?: boolean;
}

const PLACEMENT_LABELS: Record<AdPlacement, string> = {
  HOME_HERO: "Home Page Banner",
  SEARCH_TOP: "Search Results Banner",
  LISTING_SIDEBAR: "Listing Sidebar",
};

export default function GoogleAdSenseUnit(props: GoogleAdSenseUnitProps) {
  const config = () => getAdSenseConfig(props.placement);

  createEffect(
    () => config(),
    (cfg) => {
      if (!cfg.clientId || typeof window === "undefined") return;
      ensureAdSenseScriptLoaded(cfg.clientId);
      try {
        window.adsbygoogle = window.adsbygoogle || [];
        window.adsbygoogle.push({});
      } catch {
        // AdSense push may throw if ad blockers or duplicate mount intercept it
      }
    }
  );

  return (
    <div
      class={
        props.embedded
          ? "w-full h-full flex flex-col bg-base-100 overflow-hidden"
          : "card bg-base-100 border border-base-300/90 shadow-sm overflow-hidden"
      }
      data-ad-network="google-adsense"
      data-ad-placement={props.placement}
    >
      <div class="flex items-center justify-between gap-2 px-3 py-1.5 bg-base-200/70 border-b border-base-200 text-[11px] shrink-0">
        <span class="font-semibold uppercase tracking-wide opacity-70">
          Sponsored · Google AdSense
        </span>
        <a href="/dashboard/ads" class="link link-primary font-medium">
          Advertise Here
        </a>
      </div>

      <Show
        when={config().clientId}
        fallback={
          <div
            id={`adsense-slot-${props.placement}`}
            class={`px-10 flex-1 ${
              props.compact ? "py-3" : "py-4"
            } flex flex-col sm:flex-row items-center justify-between gap-3 bg-gradient-to-r from-base-100 via-base-200/40 to-base-100`}
          >
            <div class="flex items-center gap-3 text-left">
              <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Megaphone class="w-5 h-5" />
              </div>
              <div>
                <p class="text-sm font-semibold">
                  Google AdSense · {PLACEMENT_LABELS[props.placement]}
                </p>
                <p class="text-xs opacity-70">
                  3rd-party Google ads rotate here alongside paid Ad Manager campaigns.
                </p>
              </div>
            </div>
            <a href="/dashboard/ads" class="btn btn-outline btn-xs shrink-0">
              Launch Priority Ad
            </a>
          </div>
        }
      >
        {(clientId) => (
          <div
            id={`adsense-slot-${props.placement}`}
            class={`px-10 py-2 flex-1 flex items-center justify-center overflow-hidden ${
              props.compact ? "min-h-24" : "min-h-24 sm:min-h-28"
            }`}
          >
            <ins
              class="adsbygoogle block w-full"
              style="display:block"
              data-ad-client={clientId()}
              data-ad-slot={config().slotId ?? undefined}
              data-ad-format={props.compact ? "rectangle" : "horizontal"}
              data-full-width-responsive="true"
              data-adtest={config().testMode ? "on" : undefined}
            />
          </div>
        )}
      </Show>
    </div>
  );
}
