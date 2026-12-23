import { For, Show, createEffect, createSignal } from "solid-js";
import { AlertTriangle, CheckCircle2, Info, Megaphone, PartyPopper, Sparkles, X } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";

export type SystemBannerTone = "INFO" | "SUCCESS" | "WARNING" | "ALERT" | "CELEBRATION";
export type SystemBannerStatus = "EMPTY" | "SCHEDULED" | "ACTIVE" | "EXPIRED";

export interface SystemBannerPayload {
  id?: string | null;
  message: string;
  tone: SystemBannerTone;
  startsAt?: string | null;
  endsAt?: string | null;
  updatedAt: string | null;
  active?: boolean;
  status?: SystemBannerStatus;
}

export const SYSTEM_BANNER_DISMISS_STORAGE_KEY = "vmp_dismissed_system_banner";
export const SYSTEM_BANNER_UPDATED_EVENT = "vmp:system-banner-updated";

export function buildBannerSignature(banner: SystemBannerPayload): string {
  return `${banner.id ?? ""}::${banner.message.trim()}::${banner.updatedAt ?? ""}`;
}

function readDismissedSignatures(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(SYSTEM_BANNER_DISMISS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string");
    }
    return typeof parsed === "string" ? [parsed] : [];
  } catch {
    try {
      const fallback = window.sessionStorage.getItem(SYSTEM_BANNER_DISMISS_STORAGE_KEY);
      return fallback ? [fallback] : [];
    } catch {
      return [];
    }
  }
}

function writeDismissedSignatures(signatures: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      SYSTEM_BANNER_DISMISS_STORAGE_KEY,
      JSON.stringify(signatures)
    );
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * High-contrast WCAG AAA (>= 9:1) color palettes for every banner tone
 * so system announcements remain crisp and legible for low-vision users.
 */
export function getToneClasses(tone: SystemBannerTone): string {
  switch (tone) {
    case "SUCCESS":
      return "bg-[#0D4F2B] text-white border-[#07331B]";
    case "WARNING":
      return "bg-[#F5C451] text-[#111827] border-[#B47B09]";
    case "ALERT":
      return "bg-[#8F111A] text-white border-[#5E0A10]";
    case "CELEBRATION":
      return "system-banner-celebration text-white border-[#F5C451]";
    case "INFO":
    default:
      return "bg-[#0F3D6E] text-white border-[#082545]";
  }
}

function getCloseButtonClasses(tone: SystemBannerTone): string {
  return tone === "WARNING"
    ? "text-[#111827] border-[#111827]/40 hover:bg-black/15 focus-visible:outline-[#111827]"
    : "text-white border-white/45 hover:bg-white/20 focus-visible:outline-white";
}

function isBannerCurrentlyActive(item: SystemBannerPayload): boolean {
  if (!item.message || !item.message.trim()) return false;
  if (item.active === false) return false;
  const nowMs = Date.now();
  if (item.startsAt && nowMs < new Date(item.startsAt).getTime()) return false;
  if (item.endsAt && nowMs >= new Date(item.endsAt).getTime()) return false;
  return true;
}

const CONFETTI_PIECES = [
  { left: "2%", color: "#F5C451", delay: "0s", duration: "2.8s", shape: "ribbon" },
  { left: "7%", color: "#38BDF8", delay: "1.1s", duration: "3.4s", shape: "star" },
  { left: "13%", color: "#FB7185", delay: "0.4s", duration: "2.6s", shape: "ribbon" },
  { left: "19%", color: "#34D399", delay: "1.8s", duration: "3.1s", shape: "sparkle" },
  { left: "26%", color: "#FDE047", delay: "0.9s", duration: "2.9s", shape: "ribbon" },
  { left: "34%", color: "#C084FC", delay: "2.1s", duration: "3.3s", shape: "star" },
  { left: "42%", color: "#F5C451", delay: "0.2s", duration: "2.7s", shape: "ribbon" },
  { left: "51%", color: "#38BDF8", delay: "1.4s", duration: "3.0s", shape: "sparkle" },
  { left: "59%", color: "#FB7185", delay: "0.6s", duration: "2.8s", shape: "ribbon" },
  { left: "67%", color: "#34D399", delay: "1.9s", duration: "3.2s", shape: "star" },
  { left: "75%", color: "#FDE047", delay: "0.3s", duration: "2.6s", shape: "ribbon" },
  { left: "82%", color: "#F9A8D4", delay: "1.5s", duration: "3.1s", shape: "sparkle" },
  { left: "89%", color: "#F5C451", delay: "0.8s", duration: "2.9s", shape: "ribbon" },
  { left: "95%", color: "#38BDF8", delay: "2.0s", duration: "3.3s", shape: "star" },
] as const;

export function CelebrationDecorLayer() {
  return (
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden z-0">
      {/* Subtle festive radial starbursts */}
      <span
        class="celebration-burst text-[#FDE047] text-lg left-[6%] top-1"
        style="animation-delay: 0s"
      >
        ✦
      </span>
      <span
        class="celebration-burst text-[#F5C451] text-base right-[9%] bottom-1"
        style="animation-delay: 0.9s"
      >
        ✦
      </span>
      <span
        class="celebration-burst text-[#5EEAD4] text-sm left-[48%] top-0.5"
        style="animation-delay: 1.5s"
      >
        ★
      </span>

      {/* Falling & tumbling confetti ribbons and stars */}
      <For each={CONFETTI_PIECES}>
        {(piece) => (
          <Show
            when={piece.shape === "ribbon"}
            fallback={
              <span
                class="celebration-confetti-piece text-xs font-bold"
                style={`left:${piece.left};color:${piece.color};animation-delay:${piece.delay};animation-duration:${piece.duration}`}
              >
                {piece.shape === "star" ? "★" : "✦"}
              </span>
            }
          >
            <span
              class="celebration-confetti-piece celebration-ribbon"
              style={`left:${piece.left};background-color:${piece.color};animation-delay:${piece.delay};animation-duration:${piece.duration}`}
            />
          </Show>
        )}
      </For>
    </div>
  );
}

export default function SystemMessageBanner() {
  const [banners, setBanners] = createSignal<SystemBannerPayload[]>([]);
  const [dismissedSigs, setDismissedSigs] = createSignal<string[]>([]);

  createEffect(
    () => true,
    () => {
      if (typeof window === "undefined") return;

      setDismissedSigs(readDismissedSignatures());

      const controller = new AbortController();
      void fetch(`${getApiBaseUrl()}/api/system-banner`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as {
            banner?: SystemBannerPayload;
            banners?: SystemBannerPayload[];
          };
          if (Array.isArray(data.banners)) {
            setBanners(data.banners);
          } else if (data.banner) {
            setBanners([data.banner]);
          }
        })
        .catch(() => {
          // Non-blocking: hide banner if API is unreachable
        });

      const handleExternalUpdate = (event: Event) => {
        const custom = event as CustomEvent<SystemBannerPayload | SystemBannerPayload[]>;
        if (!custom.detail) return;
        const nextList = Array.isArray(custom.detail) ? custom.detail : [custom.detail];
        setBanners(nextList);
      };

      window.addEventListener(SYSTEM_BANNER_UPDATED_EVENT, handleExternalUpdate);

      return () => {
        controller.abort();
        window.removeEventListener(SYSTEM_BANNER_UPDATED_EVENT, handleExternalUpdate);
      };
    }
  );

  const visibleBanners = () => {
    const dismissed = new Set(dismissedSigs());
    return banners().filter(
      (item) => isBannerCurrentlyActive(item) && !dismissed.has(buildBannerSignature(item))
    );
  };

  const handleDismiss = (current: SystemBannerPayload) => {
    const sig = buildBannerSignature(current);
    const next = Array.from(new Set([...dismissedSigs(), sig]));
    setDismissedSigs(next);
    writeDismissedSignatures(next);
  };

  return (
    <Show when={visibleBanners().length > 0}>
      <div class="w-full">
        <For each={visibleBanners()}>
          {(current) => (
            <div
              role={current.tone === "ALERT" ? "alert" : "region"}
              aria-label="System announcement"
              aria-live={current.tone === "ALERT" ? "assertive" : "polite"}
              class={`w-full border-b-2 px-4 ${
                current.tone === "CELEBRATION" ? "py-3" : "py-2.5"
              } text-sm sm:text-base ${getToneClasses(current.tone)}`}
            >
              <Show when={current.tone === "CELEBRATION"}>
                <CelebrationDecorLayer />
              </Show>
              <div class="relative z-10 max-w-7xl mx-auto flex items-center justify-between gap-3">
                <div
                  class={`flex flex-wrap items-center gap-2.5 text-left font-semibold leading-snug ${
                    current.tone === "CELEBRATION"
                      ? "bg-black/30 backdrop-blur-[2px] border border-[#F5C451]/50 rounded-full px-3.5 py-1 shadow-sm"
                      : ""
                  }`}
                >
                  <Show when={current.tone === "INFO"}>
                    <Info class="w-5 h-5 shrink-0" aria-hidden="true" />
                  </Show>
                  <Show when={current.tone === "SUCCESS"}>
                    <CheckCircle2 class="w-5 h-5 shrink-0" aria-hidden="true" />
                  </Show>
                  <Show when={current.tone === "WARNING"}>
                    <AlertTriangle class="w-5 h-5 shrink-0" aria-hidden="true" />
                  </Show>
                  <Show when={current.tone === "ALERT"}>
                    <Megaphone class="w-5 h-5 shrink-0" aria-hidden="true" />
                  </Show>
                  <Show when={current.tone === "CELEBRATION"}>
                    <PartyPopper
                      class="w-5 h-5 shrink-0 text-[#F5C451] celebration-icon-pop"
                      aria-hidden="true"
                    />
                    <span class="celebration-badge-glow inline-flex items-center gap-1 rounded-full bg-[#F5C451] text-[#111827] text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 shrink-0">
                      <Sparkles class="w-3 h-3" aria-hidden="true" /> Celebrating
                    </span>
                  </Show>
                  <span class={current.tone === "CELEBRATION" ? "text-white font-bold drop-shadow-xs" : ""}>
                    {current.message}
                  </span>
                  <Show when={current.tone === "CELEBRATION"}>
                    <PartyPopper
                      class="w-5 h-5 shrink-0 text-[#F5C451] -scale-x-100 celebration-icon-pop-mirror hidden sm:inline"
                      aria-hidden="true"
                    />
                  </Show>
                </div>
                <button
                  type="button"
                  aria-label={`Close system message: ${current.message}`}
                  title="Close for this session"
                  class={`btn btn-ghost btn-xs btn-circle shrink-0 border focus-visible:outline-2 focus-visible:outline-offset-2 ${getCloseButtonClasses(
                    current.tone
                  )}`}
                  onClick={() => handleDismiss(current)}
                >
                  <X class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}
