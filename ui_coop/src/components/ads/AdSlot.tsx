import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { query, useNavigate } from "@solidjs/router";
import { ChevronLeft, ChevronRight } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import type { AdCampaign, AdPlacement } from "~/types/domain";
import GoogleAdSenseUnit from "~/components/ads/GoogleAdSenseUnit";

interface AdSlotProps {
  placement: AdPlacement;
  maxAds?: number;
  autoRotateMs?: number;
  compact?: boolean;
  /** When true (default), alternates customer Ad Manager ads with 3rd-party Google AdSense in the same carousel. */
  includeThirdParty?: boolean;
  class?: string;
}

export type InterleavedAdSlide =
  | { kind: "CAMPAIGN"; campaign: AdCampaign }
  | { kind: "GOOGLE"; key: string };

export function sortAdCampaignsByPriority(campaigns: AdCampaign[]): AdCampaign[] {
  return [...campaigns].sort((a, b) => {
    const rank = (item: AdCampaign) => (item.sourceType === "USER_PAID" ? 0 : 1);
    return rank(a) - rank(b);
  });
}

/**
 * Interleaves customer Ad Manager campaigns with 3rd-party Google AdSense slides
 * so customer paid ads always appear first and every other slide alternates:
 * [Customer 1, Google, Customer 2, Google, ...]
 */
export function buildInterleavedAdSlides(
  campaigns: AdCampaign[],
  includeThirdParty = true
): InterleavedAdSlide[] {
  const ordered = sortAdCampaignsByPriority(campaigns);
  if (ordered.length === 0) {
    return includeThirdParty ? [{ kind: "GOOGLE", key: "google-0" }] : [];
  }
  if (!includeThirdParty) {
    return ordered.map((campaign) => ({ kind: "CAMPAIGN", campaign }));
  }

  const slides: InterleavedAdSlide[] = [];
  ordered.forEach((campaign, idx) => {
    slides.push({ kind: "CAMPAIGN", campaign });
    slides.push({ kind: "GOOGLE", key: `google-${idx}` });
  });
  return slides;
}

const fetchActiveAds = query(
  async (params: { placement: AdPlacement; limit: number }): Promise<AdCampaign[]> => {
    const qs = new URLSearchParams({
      placement: params.placement,
      limit: String(params.limit),
    });
    const res = await fetch(`${getApiBaseUrl()}/api/ads/serve?${qs.toString()}`);
    if (res.status === 204 || !res.ok) return [];
    const data = (await res.json()) as AdCampaign & { campaigns?: AdCampaign[] };
    const list = Array.isArray(data.campaigns) ? data.campaigns : data.id ? [data] : [];
    return sortAdCampaignsByPriority(list);
  },
  "active-ads"
);

export function resolveLinkTarget(
  rawUrl: string,
  campaignTitle?: string
): { href: string; isExternal: boolean } {
  const appendAdLabelIfSearch = (pathWithQuery: string): string => {
    const trimmedTitle = campaignTitle?.trim();
    if (!trimmedTitle) return pathWithQuery;
    try {
      const parsed = new URL(pathWithQuery, "https://vmp.local");
      if (parsed.pathname === "/search" && !parsed.searchParams.has("ad")) {
        parsed.searchParams.set("ad", trimmedTitle);
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
    } catch {
      // Keep original path if unparseable
    }
    return pathWithQuery;
  };

  if (rawUrl.startsWith("/")) {
    return { href: appendAdLabelIfSearch(rawUrl), isExternal: false };
  }
  try {
    const parsed = new URL(rawUrl);
    const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
    if (
      currentOrigin &&
      (parsed.origin === currentOrigin ||
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1")
    ) {
      return {
        href: appendAdLabelIfSearch(`${parsed.pathname}${parsed.search}${parsed.hash}`),
        isExternal: false,
      };
    }
  } catch {
    // Keep raw URL if unparseable
  }
  return { href: rawUrl, isExternal: true };
}

export default function AdSlot(props: AdSlotProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeIndex, setActiveIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  // Suppress ads only for standalone Ad-Free Browsing subscribers (not Guest Plus / Host Plus)
  const shouldShowAds = () => !user()?.hasAdFree;
  const maxAds = () => props.maxAds ?? 5;
  const autoRotateMs = () => props.autoRotateMs ?? 7000;
  const includeThirdParty = () => props.includeThirdParty ?? true;

  // Solid 2.0: createMemo natively resolves async functions/promises
  const ads = createMemo(() =>
    shouldShowAds()
      ? fetchActiveAds({ placement: props.placement, limit: maxAds() })
      : []
  );

  const campaigns = () => ads() ?? [];
  const slides = createMemo(() =>
    buildInterleavedAdSlides(campaigns(), includeThirdParty())
  );

  const trackClick = (campaignId: string) => {
    void fetch(`${getApiBaseUrl()}/api/ads/${campaignId}/click`, {
      method: "POST",
      keepalive: true,
    });
  };

  createEffect(
    () => ({
      count: slides().length,
      isPaused: paused(),
      intervalMs: autoRotateMs(),
    }),
    ({ count, isPaused, intervalMs }) => {
      if (count <= 1) {
        setActiveIndex(0);
        return;
      }
      if (activeIndex() >= count) {
        setActiveIndex(0);
      }
      if (isPaused || intervalMs <= 0 || typeof window === "undefined") {
        return;
      }
      const timer = window.setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % count);
      }, intervalMs);
      return () => window.clearInterval(timer);
    }
  );

  const goPrev = (count: number) => {
    setActiveIndex((prev) => (prev - 1 + count) % count);
  };

  const goNext = (count: number) => {
    setActiveIndex((prev) => (prev + 1) % count);
  };

  const currentSlide = () => {
    const list = slides();
    if (list.length === 0) return null;
    return list[activeIndex() % list.length] ?? list[0] ?? null;
  };

  const isGoogleActive = () => currentSlide()?.kind === "GOOGLE";
  const activeCampaignId = () => {
    const slide = currentSlide();
    return slide?.kind === "CAMPAIGN" ? slide.campaign.id : null;
  };

  return (
    <Show when={shouldShowAds() && slides().length > 0}>
      <section
        aria-label="Sponsored advertisements"
        aria-roledescription={slides().length > 1 ? "carousel" : undefined}
        class={`relative card bg-base-100 shadow-sm border border-base-300 overflow-hidden hover:shadow-md transition ${
          props.class ?? ""
        }`}
        data-ad-placement={props.placement}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusIn={() => setPaused(true)}
        onFocusOut={() => setPaused(false)}
      >
        <div
          class={`relative w-full ${
            props.compact ? "h-40" : "h-36 sm:h-44"
          } overflow-hidden bg-base-100`}
        >
          {/* Customer Ad Manager Campaign Layers (Crossfade) */}
          <For each={campaigns()}>
            {(campaign) => {
              const linkTarget = () => resolveLinkTarget(campaign.targetUrl, campaign.title);
              const isActive = () => activeCampaignId() === campaign.id;

              return (
                <div
                  aria-hidden={isActive() ? undefined : "true"}
                  data-ad-network="vmp-ad-manager"
                  data-ad-active={isActive() ? "true" : "false"}
                  class={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
                    isActive() ? "opacity-100 z-10" : "opacity-0 pointer-events-none z-0"
                  }`}
                >
                  <a
                    href={linkTarget().href}
                    target={linkTarget().isExternal ? "_blank" : undefined}
                    rel={linkTarget().isExternal ? "noopener noreferrer" : undefined}
                    tabindex={isActive() ? 0 : -1}
                    onClick={(e) => {
                      trackClick(campaign.id);
                      if (
                        !linkTarget().isExternal &&
                        !e.metaKey &&
                        !e.ctrlKey &&
                        !e.shiftKey &&
                        !e.altKey &&
                        e.button === 0
                      ) {
                        e.preventDefault();
                        navigate(linkTarget().href, { scroll: false });
                      }
                    }}
                    class="block relative w-full h-full"
                  >
                    <img
                      src={campaign.imageUrl}
                      alt={campaign.title}
                      class="w-full h-full object-cover"
                    />
                    <div class="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent pointer-events-none" />
                    <div class="absolute bottom-3 left-12 right-24 text-left text-white">
                      <p class="font-bold text-sm sm:text-base drop-shadow line-clamp-1">
                        {campaign.title}
                      </p>
                    </div>
                    <div class="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <Show when={slides().length > 1}>
                        <span class="badge badge-base-100/90 badge-sm text-xs font-medium shadow">
                          {(activeIndex() % slides().length) + 1} / {slides().length}
                        </span>
                      </Show>
                      <span class="badge badge-neutral badge-sm shadow">
                        {campaign.sourceType === "USER_PAID"
                          ? "Sponsored · Advertiser"
                          : "Sponsored"}
                      </span>
                    </div>
                  </a>
                </div>
              );
            }}
          </For>

          {/* Single Persistent 3rd-Party Google AdSense Layer (Mounted Once, Fades In on Every Other Slide) */}
          <Show when={includeThirdParty()}>
            <div
              aria-hidden={isGoogleActive() ? undefined : "true"}
              data-ad-active={isGoogleActive() ? "true" : "false"}
              class={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
                isGoogleActive() ? "opacity-100 z-10" : "opacity-0 pointer-events-none z-0"
              }`}
            >
              <GoogleAdSenseUnit
                placement={props.placement}
                compact={props.compact ?? false}
                embedded
              />
              <Show when={slides().length > 1}>
                <span class="badge badge-base-100/90 badge-xs font-medium shadow absolute bottom-2 left-3 z-20">
                  {(activeIndex() % slides().length) + 1} / {slides().length}
                </span>
              </Show>
            </div>
          </Show>

          {/* Unified Carousel Navigation Controls */}
          <Show when={slides().length > 1}>
            <button
              type="button"
              aria-label="Previous ad"
              class="btn btn-circle btn-xs sm:btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 absolute left-2 top-1/2 -translate-y-1/2 z-20 shadow"
              onClick={() => goPrev(slides().length)}
            >
              <ChevronLeft class="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next ad"
              class="btn btn-circle btn-xs sm:btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 absolute right-2 top-1/2 -translate-y-1/2 z-20 shadow"
              onClick={() => goNext(slides().length)}
            >
              <ChevronRight class="w-4 h-4" />
            </button>

            <div class="absolute bottom-2 right-3 z-20 flex items-center gap-1.5 bg-base-300/65 backdrop-blur-xs rounded-full px-2 py-1">
              <For each={slides()}>
                {(slide, idx) => {
                  const isCurrent = () => activeIndex() % slides().length === idx();
                  const label =
                    slide.kind === "CAMPAIGN"
                      ? `Show ad ${idx() + 1} of ${slides().length}: ${slide.campaign.title}`
                      : `Show ad ${idx() + 1} of ${slides().length}: Google AdSense`;
                  return (
                    <button
                      type="button"
                      aria-label={label}
                      aria-current={isCurrent() ? "true" : undefined}
                      onClick={() => setActiveIndex(idx())}
                      class={`h-2 rounded-full transition-all cursor-pointer ${
                        isCurrent()
                          ? "w-5 bg-primary"
                          : "w-2 bg-base-content/35 hover:bg-base-content/65"
                      }`}
                    />
                  );
                }}
              </For>
            </div>
          </Show>
        </div>
      </section>
    </Show>
  );
}
