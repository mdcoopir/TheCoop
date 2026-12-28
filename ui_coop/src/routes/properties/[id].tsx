import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createSignal } from "solid-js";
import { useParams, useNavigate, useSearchParams } from "@solidjs/router";
import StripePaymentForm from "~/components/checkout/StripePaymentForm";
import PayPalVenmoButtons from "~/components/checkout/PayPalVenmoButtons";
import { Title, Meta, Link } from "@solidjs/meta";
import {
  MapPin,
  Users,
  BedDouble,
  Bath,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Sparkles,
  Quote,
  Pencil,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  Rocket,
} from "@lucide/solid";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import BookingCalendar, {
  type CalendarBlockRange,
  type PropertyTaxRule,
  type RateOverrideRange,
} from "~/components/properties/BookingCalendar";
import PropertyJournalHighlightsPanel, {
  type PropertyJournalHighlightItem,
} from "~/components/properties/PropertyJournalHighlightsPanel";
import PlusSavingsPromo from "~/components/membership/PlusSavingsPromo";
import VacationExperienceCarousel from "~/components/experiences/VacationExperienceCarousel";
import AdSlot from "~/components/ads/AdSlot";
import { useAuth } from "~/lib/auth-context";
import {
  describeCancellationPolicy,
  loadCancellationPolicySettings,
  type CancellationPolicySettings,
  type CancellationPolicyTier,
} from "~/lib/cancellation-policies";
import { richTextToPlainText, sanitizeRichText } from "~/lib/rich-text";
import { getBedTypeLabel, type BedConfigurationItem } from "~/lib/bed-configurations";
import type { PropertyDateRestriction } from "~/lib/date-restrictions";

interface PropertyPhoto {
  id: string;
  storageUrl: string;
  caption: string | null;
  displayOrder: number;
  isCover: boolean;
}

interface PropertyDetailResponse {
  property: {
    id: string;
    hostId: string;
    title: string;
    description: string;
    propertyType: string;
    city: string;
    stateProvince: string;
    countryCode: string;
    lat: number;
    lng: number;
    maxGuests: number;
    bedrooms: number;
    beds: number;
    bedConfigurations?: BedConfigurationItem[];
    bathrooms: string;
    baseNightlyRateCents: number;
    pricingStrategy?: string;
    weekendNightlyRateCents?: number | null;
    weekendDays?: number[] | null;
    weeklyDiscountPercent?: number | null;
    monthlyDiscountPercent?: number | null;
    minNights?: number | null;
    maxNights?: number | null;
    cleaningFeeCents: number;
    securityDepositCents: number;
    cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT";
    amenities: string[];
    hasExternalCalendarSync?: boolean;
    externalCalendarSyncedAt?: string | null;
    status: string;
  };
  previewMode?: boolean;
  hostStripeConnected?: boolean;
  photos: PropertyPhoto[];
  activePhotoSeason?: {
    id: string;
    name: string;
    startMonth: number;
    startDay: number;
    endMonth: number;
    endDay: number;
  } | null;
  journalHighlights?: Array<{
    id: string;
    headline: string;
    highlightText: string;
    guestFirstName: string | null;
    stayMonthLabel: string | null;
    displayOrder: number;
  }>;
  calendar: {
    blockedRanges: CalendarBlockRange[];
    rateOverrides: RateOverrideRange[];
    dateRestrictions?: PropertyDateRestriction[];
    syncStale?: boolean;
  };
  taxRules?: PropertyTaxRule[];
}

export default function PropertyDetailPage() {
  const params = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, firebaseUser, loading: authLoading, getIdToken } = useAuth();

  const [data, setData] = createSignal<PropertyDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = createSignal(true);
  const [reloadTick, setReloadTick] = createSignal(0);
  const reloadPropertyDetail = () => setReloadTick((n) => n + 1);

  const [notFound, setNotFound] = createSignal(false);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [publishing, setPublishing] = createSignal(false);
  const [publishError, setPublishError] = createSignal<string | null>(null);
  const [publishSuccess, setPublishSuccess] = createSignal<string | null>(null);
  const publishFb = createActionFeedback();
  const [highlightsPanelOpen, setHighlightsPanelOpen] = createSignal(false);
  const [highlightsAnchorEl, setHighlightsAnchorEl] = createSignal<HTMLElement | null>(null);
  const [savedHighlightsOverride, setSavedHighlightsOverride] =
    createSignal<PropertyJournalHighlightItem[] | null>(null);

  createEffect(
    () => params.id,
    () => {
      setHighlightsPanelOpen(false);
      setSavedHighlightsOverride(null);
    }
  );
  const [cancellationPolicySettings, setCancellationPolicySettings] =
    createSignal<CancellationPolicySettings | null>(null);
  const [cancellationPolicyError, setCancellationPolicyError] = createSignal<string | null>(null);

  const isHostPlus = () => {
    const u = user();
    if (!u) return false;
    if (typeof u.hasHostPlus === "boolean") return u.hasHostPlus;
    if (u.tier !== "PREMIUM") return false;
    if (!u.premiumExpiresAt) return true;
    const expiryMs = new Date(u.premiumExpiresAt).getTime();
    return Number.isNaN(expiryMs) || expiryMs > Date.now();
  };

  const isGuestPlus = () => {
    const u = user();
    if (!u) return false;
    if (typeof u.hasGuestPlus === "boolean") return u.hasGuestPlus;
    if (u.tier !== "PREMIUM") return false;
    if (!u.premiumExpiresAt) return true;
    const expiryMs = new Date(u.premiumExpiresAt).getTime();
    return Number.isNaN(expiryMs) || expiryMs > Date.now();
  };

  createEffect(
    () => true,
    () => {
      void loadCancellationPolicySettings()
        .then(setCancellationPolicySettings)
        .catch(() =>
          setCancellationPolicyError("Unable to load current cancellation policy terms.")
        );
    }
  );

  createEffect(
    () => ({
      id: params.id ?? "",
      checkIn: typeof searchParams.checkIn === "string" ? searchParams.checkIn : "",
      authReady: !authLoading(),
      uid: firebaseUser()?.uid ?? "",
      userId: user()?.id ?? "",
      tick: reloadTick(),
    }),
    ({ id, checkIn, authReady, uid }) => {
      if (!id) {
        setData(null);
        setNotFound(true);
        setLoadingDetail(false);
        return;
      }
      if (!authReady) {
        setLoadingDetail(true);
        return;
      }

      const controller = new AbortController();
      setLoadingDetail(true);
      setNotFound(false);
      setLoadError(null);

      void (async () => {
        try {
          const headers: Record<string, string> = {};
          if (uid) {
            const token = await getIdToken().catch(() => null);
            if (token) {
              headers.Authorization = `Bearer ${token}`;
            }
          }
          const querySuffix =
            checkIn && /^\d{4}-\d{2}-\d{2}$/.test(checkIn)
              ? `?checkIn=${encodeURIComponent(checkIn)}`
              : "";
          const res = await fetch(`${getApiBaseUrl()}/api/properties/${id}${querySuffix}`, {
            headers,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (!res.ok) {
            setData(null);
            if (res.status === 404 || res.status === 400) {
              setNotFound(true);
            } else {
              const errBody = (await res.json().catch(() => ({}))) as { error?: string };
              setLoadError(
                errBody.error ||
                  `Unable to load this property right now (HTTP ${res.status}). Please try again.`
              );
            }
            return;
          }
          const payload = (await res.json()) as PropertyDetailResponse;
          if (!controller.signal.aborted) {
            setData(payload);
            setNotFound(false);
            setLoadError(null);
          }
        } catch {
          if (!controller.signal.aborted) {
            setData(null);
            setLoadError("Network error while loading this property. Please try again.");
          }
        } finally {
          if (!controller.signal.aborted) {
            setLoadingDetail(false);
          }
        }
      })();

      return () => controller.abort();
    }
  );

  const handlePublishListing = async (propertyId: string) => {
    if (publishing()) return;
    setPublishing(true);
    setPublishError(null);
    setPublishSuccess(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: "ACTIVE" }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setPublishError(payload.error || "Unable to publish listing right now.");
        return;
      }
      publishFb.markDone("publish");
      setPublishSuccess("Your property is now LIVE and visible to guests in search!");
      reloadPropertyDetail();
    } catch {
      setPublishError("Network error while publishing your listing.");
    } finally {
      setPublishing(false);
    }
  };

  const cancellationPolicyDescription = (policyTier: CancellationPolicyTier) => {
    const settings = cancellationPolicySettings();
    return settings
      ? describeCancellationPolicy(policyTier, settings[policyTier])
      : cancellationPolicyError() ?? "Loading cancellation terms...";
  };

  const [checkoutState, setCheckoutState] = createSignal<{
    bookingId: string;
    clientSecret: string;
    totalAmountCents: number;
  } | null>(null);
  const [checkoutError, setCheckoutError] = createSignal<string | null>(null);
  const [checkoutNotice, setCheckoutNotice] = createSignal<string | null>(null);
  const [cancellingCheckout, setCancellingCheckout] = createSignal(false);
  let paymentSectionEl: HTMLDivElement | undefined;

  // Smoothly scroll the guest to the payment section as soon as Reserve & Checkout opens it
  createEffect(
    () => ({
      bookingId: checkoutState()?.bookingId ?? null,
      error: checkoutError(),
    }),
    ({ bookingId, error }) => {
      if (typeof window === "undefined") return;
      if (!bookingId && !error) return;

      const rafId = window.requestAnimationFrame(() => {
        const target =
          paymentSectionEl ?? document.getElementById("property-payment-section");
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  );
  const [refreshedBlocks, setRefreshedBlocks] = createSignal<CalendarBlockRange[] | null>(null);
  const [refreshingCalendar, setRefreshingCalendar] = createSignal(false);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = createSignal(0);

  createEffect(
    () => params.id ?? "",
    () => {
      setSelectedPhotoIndex(0);
    }
  );

  // Non-blocking background refresh when Airbnb/Vrbo synced calendar is stale
  createEffect(
    () => {
      const detail = data();
      return {
        id: detail?.property.id ?? "",
        stale: Boolean(detail?.calendar.syncStale),
      };
    },
    ({ id, stale }) => {
      setRefreshedBlocks(null);
      if (!id || !stale || typeof window === "undefined") {
        setRefreshingCalendar(false);
        return;
      }

      const controller = new AbortController();
      setRefreshingCalendar(true);
      void fetch(`${getApiBaseUrl()}/api/properties/${id}/calendar/refresh`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const payload = (await res.json()) as { blockedRanges?: CalendarBlockRange[] };
          if (Array.isArray(payload.blockedRanges)) {
            setRefreshedBlocks(payload.blockedRanges);
          }
        })
        .catch(() => {
          // Ignore transient background refresh errors; live check runs at booking time
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setRefreshingCalendar(false);
          }
        });

      return () => controller.abort();
    }
  );

  const releasePendingBooking = async (bookingId: string, token: string) => {
    const res = await fetch(
      `${getApiBaseUrl()}/api/bookings/${bookingId}/cancel-pending`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const payload = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(payload.error || "Unable to cancel checkout.");
    }
  };

  const handleBookingCreated = async (bookingId: string, totalAmountCents: number) => {
    setCheckoutError(null);
    setCheckoutNotice(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/booking`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId }),
      });

      const payload = await res.json();
      if (!res.ok || typeof payload.clientSecret !== "string") {
        // Release the temporary hold immediately if Stripe checkout failed to start
        await releasePendingBooking(bookingId, token).catch(() => {});
        if (params.id) reloadPropertyDetail();
        setCheckoutError(payload.error || "Failed to initialize Stripe payment.");
        return;
      }

      setCheckoutState({
        bookingId,
        clientSecret: payload.clientSecret,
        totalAmountCents,
      });
    } catch {
      setCheckoutError("Network error while preparing payment.");
    }
  };

  const handlePaymentSucceeded = async (bookingId: string) => {
    try {
      const token = await getIdToken();
      await fetch(`${getApiBaseUrl()}/api/bookings/${bookingId}/confirm-payment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // /api/trips/mine also reconciles succeeded Stripe payments on load
    }
    navigate("/trips");
  };

  const handleCancelCheckout = async () => {
    const session = checkoutState();
    if (!session || cancellingCheckout()) return;

    setCancellingCheckout(true);
    setCheckoutError(null);
    setCheckoutNotice(null);
    try {
      const token = await getIdToken();
      await releasePendingBooking(session.bookingId, token);
      setCheckoutState(null);
      setCheckoutNotice("Checkout cancelled and those dates are available again.");
      if (params.id) {
        reloadPropertyDetail();
      }
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : "Unable to cancel checkout right now."
      );
    } finally {
      setCancellingCheckout(false);
    }
  };

  return (
    <main class="max-w-7xl mx-auto px-4 py-6">
      <div class="mb-4">
        <a href="/search" class="btn btn-ghost btn-sm gap-1.5">
          <ArrowLeft class="w-4 h-4" /> Back to search
        </a>
      </div>

      <Show
        when={!loadError()}
        fallback={
          <div class="card bg-base-200 p-10 text-center space-y-3">
            <Title>Unable to Load Property | Vacation Marketplace</Title>
            <h1 class="text-xl font-bold">Unable to Load Property</h1>
            <p class="text-sm opacity-75">{loadError()}</p>
            <div class="pt-2 flex justify-center gap-2">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onClick={() => reloadPropertyDetail()}
              >
                Try Again
              </button>
              <a href="/search" class="btn btn-outline btn-sm">
                Browse Available Stays
              </a>
            </div>
          </div>
        }
      >
      <Show
        when={!notFound()}
        fallback={
          <div class="card bg-base-200 p-10 text-center space-y-2">
            <Title>Property Not Found | Vacation Marketplace</Title>
            <h1 class="text-xl font-bold">Property Not Found</h1>
            <p class="text-sm opacity-75">
              This listing may have been paused or removed by the host.
            </p>
            <div class="pt-2">
              <a href="/search" class="btn btn-primary btn-sm">
                Browse Available Stays
              </a>
            </div>
          </div>
        }
      >
        <Show
          when={!loadingDetail() && data()}
          fallback={<div class="skeleton h-96 w-full rounded-box" />}
        >
          {(detail) => {
            const prop = () => detail().property;
            const photos = () => detail().photos;
            const activePhotoIndex = () => {
              const list = photos();
              if (list.length === 0) return 0;
              return Math.min(selectedPhotoIndex(), list.length - 1);
            };
            const activePhoto = () => photos()[activePhotoIndex()];
            const isOwner = () => Boolean(user()?.id && prop().hostId === user()?.id);
            const isOwnerOrAdmin = () =>
              Boolean(user()?.id && (prop().hostId === user()?.id || user()?.role === "ADMIN"));
            const isPreviewMode = () =>
              Boolean(detail().previewMode || prop().status !== "ACTIVE");
            const visibleHighlights = () =>
              savedHighlightsOverride() ?? detail().journalHighlights ?? [];

            const readinessChecklist = () => {
              const plainDesc = richTextToPlainText(prop().description).trim();
              const hasTitleAndDesc = prop().title.trim().length >= 5 && plainDesc.length >= 20;
              const hasPhoto = photos().length > 0;
              const hasPricing = prop().baseNightlyRateCents > 0;
              const stripeConnected =
                detail().hostStripeConnected ?? Boolean(user()?.stripeConnectOnboarded);
              return [
                {
                  key: "details",
                  label: "Title & Description",
                  ready: hasTitleAndDesc,
                  hint: hasTitleAndDesc ? "Looks good" : "Add a title & full description",
                  href: `/properties/edit/${prop().id}`,
                },
                {
                  key: "photos",
                  label: "Cover Photo",
                  ready: hasPhoto,
                  hint: hasPhoto ? `${photos().length} photo${photos().length === 1 ? "" : "s"} uploaded` : "Add at least 1 photo",
                  href: `/properties/edit/${prop().id}`,
                },
                {
                  key: "pricing",
                  label: "Nightly Pricing",
                  ready: hasPricing,
                  hint: hasPricing ? `$${Math.round(prop().baseNightlyRateCents / 100)}/night base rate` : "Set a nightly rate",
                  href: `/properties/edit/${prop().id}`,
                },
                {
                  key: "stripe",
                  label: "Stripe Payouts",
                  ready: stripeConnected,
                  hint: stripeConnected ? "Payouts ready" : "Connect Stripe on Dashboard",
                  href: "/dashboard",
                },
              ];
            };
            const readyCount = () => readinessChecklist().filter((item) => item.ready).length;

            return (
              <div class="space-y-6">
                <Title>{prop().title} — {prop().city}, {prop().stateProvince} | Vacation Marketplace</Title>
                <Meta name="description" content={richTextToPlainText(prop().description).slice(0, 160)} />
                <Link rel="canonical" href={`https://vacationsmarketplace.com/properties/${prop().id}`} />
                <Meta property="og:title" content={`${prop().title} — ${prop().city}, ${prop().stateProvince}`} />
                <Meta property="og:description" content={richTextToPlainText(prop().description).slice(0, 160)} />
                <Meta property="og:url" content={`https://vacationsmarketplace.com/properties/${prop().id}`} />
                <Show when={photos()[0]?.storageUrl}>
                  {(imgUrl) => <Meta property="og:image" content={imgUrl()} />}
                </Show>
                <script
                  type="application/ld+json"
                  innerHTML={JSON.stringify({
                    "@context": "https://schema.org",
                    "@type": "VacationRental",
                    name: prop().title,
                    description: richTextToPlainText(prop().description).slice(0, 200),
                    url: `https://vacationsmarketplace.com/properties/${prop().id}`,
                    ...(photos().length > 0
                      ? { image: photos().slice(0, 5).map((p) => p.storageUrl) }
                      : {}),
                    address: {
                      "@type": "PostalAddress",
                      addressLocality: prop().city,
                      addressRegion: prop().stateProvince,
                      addressCountry: prop().countryCode,
                    },
                    geo: {
                      "@type": "GeoCoordinates",
                      latitude: prop().lat,
                      longitude: prop().lng,
                    },
                    offers: {
                      "@type": "Offer",
                      priceCurrency: "USD",
                      price: Math.round(prop().baseNightlyRateCents / 100),
                      availability: "https://schema.org/InStock",
                    },
                  })}
                />

                <Show when={publishSuccess()}>
                  {(msg) => (
                    <div role="status" class="alert alert-success text-sm">
                      <CheckCircle2 class="w-5 h-5 shrink-0" />
                      <span>{msg()}</span>
                    </div>
                  )}
                </Show>

                <Show when={isPreviewMode()}>
                  <section
                    role="region"
                    aria-label="Draft Preview and Test Mode"
                    class="rounded-box border-2 border-warning bg-warning/10 p-4 sm:p-5 space-y-4 shadow-sm"
                  >
                    <div class="flex flex-wrap items-start justify-between gap-3">
                      <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="badge badge-warning font-bold gap-1.5">
                            <Eye class="w-3.5 h-3.5" />
                            {prop().status === "PAUSED"
                              ? "PAUSED PREVIEW & TEST MODE"
                              : "DRAFT PREVIEW & TEST MODE"}
                          </span>
                          <span class="badge badge-outline badge-sm">
                            Only visible to you
                          </span>
                          <span class="text-xs font-semibold opacity-75">
                            Readiness: {readyCount()} / 4
                          </span>
                        </div>
                        <p class="text-sm opacity-90">
                          This listing is hidden from public search and guests cannot book it yet.
                          Review your layout, verify pricing rules, and test the booking flow in the
                          calendar on the right using the dry-run simulator.
                        </p>
                      </div>

                      <div class="flex flex-wrap items-center gap-2 shrink-0">
                        <a
                          href={`/properties/edit/${prop().id}`}
                          class="btn btn-outline btn-sm gap-1.5 bg-base-100"
                        >
                          <Pencil class="w-4 h-4" /> Edit Listing
                        </a>
                        <Show when={isOwnerOrAdmin()}>
                          <button
                            type="button"
                            class={`btn btn-sm gap-1.5 ${
                              publishFb.isDone("publish") ? "btn-success" : "btn-primary"
                            }`}
                            disabled={publishing()}
                            onClick={() => void handlePublishListing(prop().id)}
                          >
                            <ActionLabel
                              pending={publishing()}
                              done={publishFb.isDone("publish")}
                              idle="Publish Live"
                              pendingText="Publishing..."
                              doneText="Published Live!"
                              idleIcon={<Rocket class="w-4 h-4" />}
                            />
                          </button>
                        </Show>
                      </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <For each={readinessChecklist()}>
                        {(item) => (
                          <div
                            class={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 bg-base-100 ${
                              item.ready ? "border-success/50" : "border-warning"
                            }`}
                          >
                            <Show
                              when={item.ready}
                              fallback={<AlertTriangle class="w-4 h-4 text-warning shrink-0 mt-0.5" />}
                            >
                              <CheckCircle2 class="w-4 h-4 text-success shrink-0 mt-0.5" />
                            </Show>
                            <div class="min-w-0">
                              <div class="font-bold">{item.label}</div>
                              <Show
                                when={item.ready}
                                fallback={
                                  <a href={item.href} class="link link-primary opacity-90">
                                    {item.hint}
                                  </a>
                                }
                              >
                                <div class="opacity-70">{item.hint}</div>
                              </Show>
                            </div>
                          </div>
                        )}
                      </For>
                    </div>

                    <Show when={publishError()}>
                      {(err) => (
                        <div class="alert alert-error text-xs py-2">
                          <span>{err()}</span>
                        </div>
                      )}
                    </Show>
                  </section>
                </Show>

                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="badge badge-primary badge-outline capitalize">
                        {prop().propertyType.replace("_", " ")}
                      </span>
                      <span class="text-sm opacity-75 flex items-center gap-1">
                        <MapPin class="w-4 h-4" />
                        {prop().city}, {prop().stateProvince}, {prop().countryCode}
                      </span>
                    </div>
                    <h1 class="text-2xl sm:text-3xl font-bold">{prop().title}</h1>
                  </div>
                  <Show when={isOwner()}>
                    <a
                      href={`/properties/edit/${prop().id}`}
                      class="btn btn-outline btn-sm gap-1.5"
                    >
                      <Pencil class="w-4 h-4" /> Edit Listing
                    </a>
                  </Show>
                </div>

                {/* Two-Column Top & Content Layout: Photos + Details (Left) | Sticky Calendar (Right) */}
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                  <div class="lg:col-span-7 xl:col-span-8 space-y-6">
                    {/* Photo Gallery */}
                    <div class="space-y-2.5">
                      <div class="relative h-72 sm:h-96 lg:h-[26rem] rounded-box overflow-hidden bg-base-200 border border-base-300">
                        <Show
                          when={activePhoto()}
                          fallback={
                            <div class="w-full h-full flex items-center justify-center opacity-50">
                              No photos available
                            </div>
                          }
                        >
                          {(photo) => (
                            <>
                              <img
                                src={photo().storageUrl}
                                alt={photo().caption ?? prop().title}
                                class="w-full h-full object-cover"
                              />
                              <Show when={detail().activePhotoSeason}>
                                {(season) => (
                                  <div class="absolute top-3 left-3 rounded-full bg-base-100/90 backdrop-blur-sm px-2.5 py-0.5 text-xs font-semibold shadow-sm border border-base-300">
                                    {season().name} Gallery
                                  </div>
                                )}
                              </Show>
                              <Show when={photo().caption}>
                                {(caption) => (
                                  <div class="absolute bottom-3 left-3 max-w-[75%] rounded-lg bg-base-100/85 backdrop-blur-sm px-2.5 py-1 text-xs font-medium shadow-sm truncate">
                                    {caption()}
                                  </div>
                                )}
                              </Show>
                            </>
                          )}
                        </Show>

                        <Show when={photos().length > 1}>
                          <button
                            type="button"
                            aria-label="Previous photo"
                            class="btn btn-circle btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 shadow-sm absolute left-3 top-1/2 -translate-y-1/2"
                            onClick={() =>
                              setSelectedPhotoIndex((idx) => (idx - 1 + photos().length) % photos().length)
                            }
                          >
                            <ChevronLeft class="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="Next photo"
                            class="btn btn-circle btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 shadow-sm absolute right-3 top-1/2 -translate-y-1/2"
                            onClick={() =>
                              setSelectedPhotoIndex((idx) => (idx + 1) % photos().length)
                            }
                          >
                            <ChevronRight class="w-4 h-4" />
                          </button>
                          <div class="absolute bottom-3 right-3 rounded-full bg-neutral/75 text-neutral-content px-2.5 py-0.5 text-xs font-medium">
                            {activePhotoIndex() + 1} / {photos().length}
                          </div>
                        </Show>
                      </div>

                      <Show when={photos().length > 1}>
                        <div class="grid grid-cols-4 sm:grid-cols-5 gap-2">
                          <For each={photos()}>
                            {(photo, index) => (
                              <button
                                type="button"
                                aria-label={`View photo ${index() + 1}`}
                                onClick={() => setSelectedPhotoIndex(index())}
                                class={`relative h-16 sm:h-20 rounded-lg overflow-hidden border transition cursor-pointer ${
                                  activePhotoIndex() === index()
                                    ? "border-primary ring-2 ring-primary/60 opacity-100"
                                    : "border-base-300 opacity-75 hover:opacity-100"
                                }`}
                              >
                                <img
                                  src={photo.storageUrl}
                                  alt={photo.caption ?? `${prop().title} photo ${index() + 1}`}
                                  class="w-full h-full object-cover"
                                />
                              </button>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                    <div class="flex flex-wrap gap-6 py-4 border-y border-base-300 text-sm font-medium">
                      <span class="flex items-center gap-2">
                        <Users class="w-4 h-4 text-primary" /> Up to {prop().maxGuests} guests
                      </span>
                      <span class="flex items-center gap-2">
                        <BedDouble class="w-4 h-4 text-primary" /> {prop().bedrooms} bedrooms ·{" "}
                        {prop().beds} beds
                      </span>
                      <span class="flex items-center gap-2">
                        <Bath class="w-4 h-4 text-primary" /> {prop().bathrooms} baths
                      </span>
                    </div>

                    <Show when={(prop().bedConfigurations?.length ?? 0) > 0}>
                      <section class="space-y-3">
                        <h2 class="text-lg font-bold">Where you&apos;ll sleep</h2>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <For each={prop().bedConfigurations ?? []}>
                            {(bed) => (
                              <div class="rounded-box border border-base-300 bg-base-100 p-3.5 space-y-1">
                                <div class="flex items-center justify-between gap-2">
                                  <span class="text-xs font-bold uppercase tracking-wide opacity-65">
                                    {bed.roomLabel || "Sleeping Space"}
                                  </span>
                                  <span class="badge badge-primary badge-outline badge-xs">
                                    Sleeps {bed.quantity * bed.sleepCapacity}
                                  </span>
                                </div>
                                <div class="font-semibold text-sm flex items-center gap-1.5">
                                  <BedDouble class="w-4 h-4 text-primary shrink-0" />
                                  <span>
                                    {bed.quantity} × {getBedTypeLabel(bed.bedType)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>

                    <section class="space-y-2">
                      <h2 class="text-lg font-bold">About this space</h2>
                      <div
                        class="rich-text text-sm leading-relaxed text-left opacity-90"
                        innerHTML={sanitizeRichText(prop().description)}
                      />
                    </section>

                    <Show when={visibleHighlights().length > 0 || isOwner()}>
                      <section class="space-y-3 pt-4 border-t border-base-300">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <div class="flex flex-wrap items-center gap-2">
                            <h2 class="text-lg font-bold flex items-center gap-2">
                              <Sparkles class="w-4 h-4 text-primary" /> What customers are saying
                            </h2>
                            <Show when={visibleHighlights().length > 0}>
                              <span class="badge badge-outline badge-sm gap-1 opacity-80">
                                From guest trip journals
                              </span>
                            </Show>
                          </div>

                          <Show when={isOwner()}>
                            <button
                              type="button"
                              class={`btn btn-xs gap-1.5 ${
                                highlightsPanelOpen() && !isHostPlus()
                                  ? "btn-warning ring-2 ring-warning border-warning"
                                  : highlightsPanelOpen()
                                  ? "btn-primary"
                                  : "btn-outline btn-primary"
                              }`}
                              onClick={(e) => {
                                setHighlightsAnchorEl(e.currentTarget);
                                setHighlightsPanelOpen((open) => !open);
                              }}
                            >
                              <Sparkles class="w-3.5 h-3.5" />
                              {visibleHighlights().length > 0
                                ? "Edit AI Trip Highlights"
                                : "AI Trip Highlights"}
                              <Show when={!isHostPlus()}>
                                <span class="badge badge-warning badge-xs">Host Plus</span>
                              </Show>
                            </button>
                          </Show>
                        </div>

                        <Show when={isOwner() && highlightsPanelOpen()}>
                          <PropertyJournalHighlightsPanel
                            propertyId={prop().id}
                            propertyTitle={prop().title}
                            isHostPlus={isHostPlus()}
                            getIdToken={getIdToken}
                            showPreviewLink={false}
                            anchorEl={highlightsAnchorEl()}
                            onClose={() => setHighlightsPanelOpen(false)}
                            onSelectionSaved={(_count, selectedItems) => {
                              setSavedHighlightsOverride(selectedItems);
                              if (params.id) {
                                reloadPropertyDetail();
                              }
                            }}
                          />
                        </Show>

                        <Show
                          when={visibleHighlights().length > 0}
                          fallback={
                            <Show when={isOwner() && !highlightsPanelOpen()}>
                              <div class="rounded-box bg-base-200/70 border border-base-300 p-4 text-xs opacity-80">
                                No guest highlights are displayed here yet. Click{" "}
                                <strong>AI Trip Highlights</strong> above to pull standout quotes
                                from shared guest trip journals for this property and choose which
                                ones to show.
                              </div>
                            </Show>
                          }
                        >
                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <For each={visibleHighlights()}>
                              {(highlight) => (
                                <div class="card bg-base-100 border border-base-300 shadow-sm">
                                  <div class="card-body p-4 space-y-2">
                                    <h3 class="font-bold text-sm text-primary">
                                      {highlight.headline}
                                    </h3>
                                    <p class="text-sm leading-relaxed opacity-90 flex items-start gap-1.5">
                                      <Quote class="w-3.5 h-3.5 shrink-0 mt-1 opacity-50" />
                                      <span>&ldquo;{highlight.highlightText}&rdquo;</span>
                                    </p>
                                    <Show when={highlight.guestFirstName || highlight.stayMonthLabel}>
                                      <p class="text-xs opacity-65 pt-1">
                                        &mdash; {highlight.guestFirstName ?? "Guest"}
                                        <Show when={highlight.stayMonthLabel}>
                                          {(month) => <> &middot; {month()}</>}
                                        </Show>
                                      </p>
                                    </Show>
                                  </div>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>
                      </section>
                    </Show>

                    <section class="rounded-box border border-base-300 bg-base-200 p-4 text-sm">
                      <h2 class="font-bold">Cancellation Policy: {prop().cancellationPolicy}</h2>
                      <p class="mt-1 opacity-75">
                        {cancellationPolicyDescription(prop().cancellationPolicy)}
                      </p>
                    </section>

                    <Show when={prop().amenities.length > 0}>
                      <section class="space-y-3 pt-4 border-t border-base-300">
                        <h2 class="text-lg font-bold">What this place offers</h2>
                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <For each={prop().amenities}>
                            {(amenity) => (
                              <div class="flex items-center gap-2 text-sm capitalize">
                                <CheckCircle2 class="w-4 h-4 text-success shrink-0" />
                                <span>{amenity.replace("_", " ")}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>
                  </div>

                  <aside class="lg:col-span-5 xl:col-span-4 space-y-4">
                    <div class="lg:sticky lg:top-6 space-y-4">
                      <BookingCalendar
                        propertyId={prop().id}
                        baseNightlyRateCents={prop().baseNightlyRateCents}
                        pricingStrategy={prop().pricingStrategy}
                        weekendNightlyRateCents={prop().weekendNightlyRateCents}
                        weekendDays={prop().weekendDays}
                        weeklyDiscountPercent={prop().weeklyDiscountPercent}
                        monthlyDiscountPercent={prop().monthlyDiscountPercent}
                        minNights={prop().minNights}
                        maxNights={prop().maxNights}
                        cleaningFeeCents={prop().cleaningFeeCents}
                        securityDepositCents={prop().securityDepositCents}
                        maxGuests={prop().maxGuests}
                        blockedRanges={refreshedBlocks() ?? detail().calendar.blockedRanges}
                        rateOverrides={detail().calendar.rateOverrides}
                        dateRestrictions={detail().calendar.dateRestrictions ?? []}
                        taxRules={detail().taxRules ?? []}
                        previewMode={isPreviewMode()}
                        onBookingCreated={handleBookingCreated}
                      />

                      <Show when={!isPreviewMode() && (!user() || user()!.id !== prop().hostId)}>
                        <a
                          href={
                            user()
                              ? `/messages?propertyId=${prop().id}`
                              : `/login?redirect=${encodeURIComponent(`/messages?propertyId=${prop().id}`)}`
                          }
                          class="btn btn-outline btn-sm w-full gap-1.5"
                        >
                          <MessageSquare class="w-4 h-4" /> Message Host With Questions
                        </a>
                      </Show>

                      <Show when={prop().hasExternalCalendarSync}>
                        <div class="flex items-center gap-2 rounded-box bg-success/10 border border-success/30 px-3 py-2 text-xs text-success-content">
                          <Show
                            when={refreshingCalendar()}
                            fallback={<CheckCircle2 class="w-4 h-4 text-success shrink-0" />}
                          >
                            <span class="loading loading-spinner loading-xs text-success shrink-0" />
                          </Show>
                          <span>
                            {refreshingCalendar()
                              ? "Syncing latest calendar availability in the background..."
                              : "Live availability is verified against the host's connected PMS / external calendars before checkout."}
                          </span>
                        </div>
                      </Show>

                      <div
                        id="property-payment-section"
                        ref={(el) => {
                          paymentSectionEl = el;
                        }}
                        class="scroll-mt-20 space-y-4"
                      >
                        <Show when={checkoutNotice()}>
                          <div class="alert alert-info text-xs">
                            <span>{checkoutNotice()}</span>
                          </div>
                        </Show>

                        <Show when={checkoutError()}>
                          <div class="alert alert-error text-xs">
                            <span>{checkoutError()}</span>
                          </div>
                        </Show>

                        <Show when={checkoutState()}>
                          {(session) => (
                            <div class="card bg-base-200 border border-primary p-4 space-y-3">
                              <div class="flex items-center justify-between">
                                <span class="badge badge-warning badge-sm">Dates Locked</span>
                                <span class="text-xs opacity-70">
                                  Booking #{session().bookingId.slice(0, 8)}
                                </span>
                              </div>
                              <PayPalVenmoButtons
                                bookingId={session().bookingId}
                                amountCents={session().totalAmountCents}
                                onSuccess={() => navigate("/trips")}
                              />
                              <StripePaymentForm
                                clientSecret={session().clientSecret}
                                amountCents={session().totalAmountCents}
                                submitLabel={`Confirm & Pay $${(session().totalAmountCents / 100).toFixed(2)}`}
                                returnUrl={`${window.location.origin}/trips`}
                                onSuccess={() => void handlePaymentSucceeded(session().bookingId)}
                              />
                              <button
                                type="button"
                                class="btn btn-outline btn-error btn-sm w-full"
                                disabled={cancellingCheckout()}
                                onClick={() => void handleCancelCheckout()}
                              >
                                {cancellingCheckout()
                                  ? "Cancelling Checkout..."
                                  : "Cancel Checkout & Release Dates"}
                              </button>
                              <Show when={!isGuestPlus()}>
                                <PlusSavingsPromo
                                  plan="GUEST_PLUS"
                                  compact
                                  returnTo={`/properties/${prop().id}`}
                                  headline="Want a discount on booking service fees?"
                                  detail="Guest Plus members save on every Vacation Marketplace booking service fee (hosts still keep 100%) and unlock AI trip tools."
                                />
                              </Show>
                            </div>
                          )}
                        </Show>
                      </div>

                      <VacationExperienceCarousel compact />
                      <AdSlot placement="LISTING_SIDEBAR" maxAds={3} compact />
                    </div>
                  </aside>
                </div>
              </div>
            );
          }}
        </Show>
      </Show>
      </Show>
    </main>
  );
}