import { Show, createMemo } from "solid-js";
import { query } from "@solidjs/router";
import { useAuth } from "~/lib/auth-context";
import type { AdCampaign, AdPlacement } from "~/types/domain";

interface AdSlotProps {
  placement: AdPlacement;
  class?: string;
}

const fetchActiveAd = query(async (placement: AdPlacement): Promise<AdCampaign | null> => {
  const res = await fetch(`${import.meta.env.VITE_API_URL}/api/ads/serve?placement=${placement}`);
  if (res.status === 204 || !res.ok) return null;
  return res.json();
}, "active-ad");

export default function AdSlot(props: AdSlotProps) {
  const { user } = useAuth();

  // Suppress ads completely for PREMIUM subscribers
  const shouldShowAds = () => !user() || user()?.tier === "FREE";

  // Solid 2.0: createMemo natively resolves async functions/promises
  const ad = createMemo(() =>
    shouldShowAds() ? fetchActiveAd(props.placement) : null
  );

  const trackClick = (campaignId: string) => {
    void fetch(`${import.meta.env.VITE_API_URL}/api/ads/${campaignId}/click`, {
      method: "POST",
      keepalive: true,
    });
  };

  return (
    <Show when={shouldShowAds()}>
      <div class={`my-4 ${props.class ?? ""}`}>
        <Show
          when={ad()}
          fallback={
            <div class="card bg-base-200 border border-base-300 p-4 text-center">
              <span class="badge badge-ghost badge-xs mb-1">Sponsored</span>
              <div
                id={`adsense-slot-${props.placement}`}
                class="min-h-22.5 flex items-center justify-center text-sm opacity-60"
              >
                3rd-Party Ad Unit ({props.placement})
              </div>
            </div>
          }
        >
          {(campaign) => (
            <a
              href={campaign().targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackClick(campaign().id)}
              class="card bg-base-100 shadow-sm border border-base-300 overflow-hidden hover:shadow-md transition"
            >
              <div class="relative">
                <img
                  src={campaign().imageUrl}
                  alt={campaign().title}
                  class="w-full h-36 object-cover"
                />
                <span class="badge badge-neutral badge-sm absolute top-2 right-2">Promoted</span>
              </div>
            </a>
          )}
        </Show>
      </div>
    </Show>
  );
}