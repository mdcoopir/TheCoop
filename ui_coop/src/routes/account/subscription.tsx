import { getApiBaseUrl } from "~/lib/api-config";
import { Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  Crown,
  Check,
  Sparkles,
  CreditCard,
  ArrowLeft,
  Building2,
  Compass,
  EyeOff,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { formatUsd, loadPlatformPricing, type PlatformPricing } from "~/lib/platform-pricing";
import { formatUsDate } from "~/lib/date-format";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

type BillingInterval = "MONTHLY" | "ANNUAL";
type PlusPlan = "GUEST_PLUS" | "HOST_PLUS" | "AD_FREE";

export default function SubscriptionBillingPage() {
  const { user, firebaseUser, loading, getIdToken, refreshProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [billingInterval, setBillingInterval] = createSignal<BillingInterval>("ANNUAL");
  const [submittingKey, setSubmittingKey] = createSignal<string | null>(null);
  const [openingPortal, setOpeningPortal] = createSignal(false);
  const [syncingSubscription, setSyncingSubscription] = createSignal(false);
  const actionFb = createActionFeedback();
  const [pricing, setPricing] = createSignal<PlatformPricing | null>(null);
  const [pricingError, setPricingError] = createSignal<string | null>(null);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const highlightedPlan = (): PlusPlan | null => {
    const raw = typeof searchParams.plan === "string" ? searchParams.plan.toLowerCase() : "";
    if (raw === "guest_plus") return "GUEST_PLUS";
    if (raw === "host_plus") return "HOST_PLUS";
    if (raw === "ad_free") return "AD_FREE";
    return null;
  };

  const subscribeIntent = () =>
    typeof searchParams.action === "string" &&
    searchParams.action.toLowerCase() === "subscribe";

  const safeReturnTo = () => {
    const raw = typeof searchParams.returnTo === "string" ? searchParams.returnTo : "";
    return raw.startsWith("/") && !raw.startsWith("//") ? raw : "/search";
  };

  const returnLabel = () => {
    const target = safeReturnTo();
    if (target.startsWith("/properties/")) return "Back to Property";
    if (target.startsWith("/dashboard/ads")) return "Back to Ad Manager";
    if (target.startsWith("/dashboard")) return "Back to Host Dashboard";
    if (target.startsWith("/trips")) return "Back to My Trips";
    return "Back to Explore";
  };

  createEffect(
    () => firebaseUser()?.uid ?? null,
    (uid) => {
      void (async () => {
        try {
          const token = uid ? await getIdToken().catch(() => null) : null;
          const next = await loadPlatformPricing(token);
          setPricing(next);
          setPricingError(null);
        } catch {
          setPricingError("Unable to load current membership pricing.");
        }
      })();
    }
  );

  const confirmSubscriptionWithBackend = async (sessionId?: string | null) => {
    setSyncingSubscription(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/confirm-subscription`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(sessionId ? { sessionId } : {}),
      });
      const data = (await res.json()) as {
        synced?: boolean;
        hasGuestPlus?: boolean;
        hasHostPlus?: boolean;
        error?: string;
      };
      await refreshProfile();
      return { ok: res.ok, ...data };
    } catch {
      return { ok: false, error: "Network error verifying subscription with Stripe." };
    } finally {
      setSyncingSubscription(false);
    }
  };

  // Handle Stripe Checkout return query parameters (?status=success or ?status=cancelled)
  createEffect(
    () => ({
      status: typeof searchParams.status === "string" ? searchParams.status : null,
      plan: typeof searchParams.plan === "string" ? searchParams.plan : null,
      sessionId: typeof searchParams.session_id === "string" ? searchParams.session_id : null,
      fbUser: firebaseUser(),
    }),
    ({ status, plan, sessionId, fbUser }) => {
      if (!status || !fbUser) return;

      const planLabel =
        plan?.toLowerCase() === "host_plus"
          ? "Host Plus"
          : plan?.toLowerCase() === "ad_free"
          ? "Ad-Free Browsing"
          : plan?.toLowerCase() === "guest_plus"
          ? "Guest Plus"
          : "Membership";

      if (status === "success") {
        void (async () => {
          const result = await confirmSubscriptionWithBackend(sessionId);
          if (result.ok) {
            setFeedback({
              type: "success",
              text: `Welcome to Vacation Marketplace ${planLabel}! Your subscription is now active.`,
            });
          } else {
            setFeedback({
              type: "error",
              text:
                result.error ||
                `Payment completed, but we couldn't sync your ${planLabel} status yet. Click "Sync Membership Status" below to retry.`,
            });
          }
        })();
      } else if (status === "cancelled") {
        setFeedback({
          type: "error",
          text: `${planLabel} checkout was cancelled. No charges were made.`,
        });
      }

      setSearchParams({ status: undefined, session_id: undefined });
    }
  );

  const hasGuestPlus = () => {
    const u = user();
    if (!u) return false;
    return typeof u.hasGuestPlus === "boolean" ? u.hasGuestPlus : u.tier === "PREMIUM";
  };

  const hasHostPlus = () => {
    const u = user();
    if (!u) return false;
    return typeof u.hasHostPlus === "boolean" ? u.hasHostPlus : u.tier === "PREMIUM";
  };

  const hasAdFree = () => Boolean(user()?.hasAdFree);
  const hasAnySubscription = () => hasGuestPlus() || hasHostPlus() || hasAdFree();

  const formatExpiry = (raw: string | null | undefined) => {
    const formatted = formatUsDate(raw);
    return formatted || null;
  };

  const guestPriceCents = () => {
    const p = pricing();
    if (!p) return null;
    return billingInterval() === "ANNUAL"
      ? p.premiumAnnualPriceCents
      : p.premiumMonthlyPriceCents;
  };

  const hostPriceCents = () => {
    const p = pricing();
    if (!p) return null;
    return billingInterval() === "ANNUAL"
      ? p.hostPlusAnnualPriceCents ?? 9900
      : p.hostPlusMonthlyPriceCents ?? 999;
  };

  const adFreePriceCents = () => {
    const p = pricing();
    if (!p) return null;
    return billingInterval() === "ANNUAL"
      ? p.adFreeAnnualPriceCents ?? 2499
      : p.adFreeMonthlyPriceCents ?? 299;
  };

  const guestBookingDiscount = () => pricing()?.guestPlusBookingFeeDiscountPercent ?? 20;
  const guestAdDiscount = () => pricing()?.guestPlusAdDiscountPercent ?? 10;
  const guestFeaturedDiscount = () => pricing()?.guestPlusFeaturedDiscountPercent ?? 0;
  const hostFeaturedDiscount = () => pricing()?.hostPlusFeaturedDiscountPercent ?? 10;
  const hostAdDiscount = () => pricing()?.hostPlusAdDiscountPercent ?? 10;
  const hostBookingDiscount = () => pricing()?.hostPlusBookingFeeDiscountPercent ?? 0;

  const handleSubscribe = async (plan: PlusPlan) => {
    const interval = billingInterval();
    const key = `${plan}:${interval}`;
    setFeedback(null);
    setSubmittingKey(key);

    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/premium-subscription`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan,
          interval,
        }),
      });

      const data = (await res.json()) as {
        checkoutUrl?: string;
        activatedFree?: boolean;
        error?: string;
      };
      if (!res.ok || typeof data.checkoutUrl !== "string") {
        setFeedback({
          type: "error",
          text: data.error || "Unable to start Stripe subscription checkout.",
        });
        return;
      }

      if (data.activatedFree) {
        await refreshProfile();
        const label =
          plan === "HOST_PLUS"
            ? "Host Plus"
            : plan === "AD_FREE"
            ? "Ad-Free Browsing"
            : "Guest Plus";
        setFeedback({
          type: "success",
          text: `${label} has been activated for your account!`,
        });
        return;
      }

      window.location.href = data.checkoutUrl;
    } catch {
      setFeedback({
        type: "error",
        text: "Network error connecting to billing service.",
      });
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleManageBilling = async () => {
    setFeedback(null);
    setOpeningPortal(true);

    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/billing-portal`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          returnUrl: `${window.location.origin}/account/subscription`,
        }),
      });

      const data = (await res.json()) as { portalUrl?: string; error?: string };
      if (!res.ok || typeof data.portalUrl !== "string") {
        setFeedback({
          type: "error",
          text: data.error || "Unable to open Stripe billing portal.",
        });
        return;
      }

      window.location.href = data.portalUrl;
    } catch {
      setFeedback({
        type: "error",
        text: "Network error opening billing portal.",
      });
    } finally {
      setOpeningPortal(false);
    }
  };

  return (
    <main class="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <Title>Memberships &amp; Ad-Free Browsing | Vacation Marketplace</Title>

      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <a href={safeReturnTo()} class="btn btn-ghost btn-xs gap-1 mb-1">
            <ArrowLeft class="w-3.5 h-3.5" /> {returnLabel()}
          </a>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Crown class="w-6 h-6 text-primary" /> Memberships &amp; Ad-Free Browsing
          </h1>
          <p class="text-sm opacity-75">
            Choose Guest Plus for traveler fee savings &amp; AI, Host Plus for marketplace boost
            discounts &amp; optional host AI helpers, or standalone Ad-Free Browsing — independently
            or in any combination. (OwnerRez &amp; PriceLabs integrations are included free for all
            hosts.)
          </p>
        </div>

        <Show when={user()}>
          <button
            type="button"
            class={`btn btn-xs sm:btn-sm gap-1.5 ${actionFb.isDone("sync") ? "btn-success" : "btn-outline"}`}
            disabled={syncingSubscription()}
            onClick={() => {
              void (async () => {
                setFeedback(null);
                const result = await confirmSubscriptionWithBackend();
                if (!result.ok) {
                  setFeedback({
                    type: "error",
                    text: result.error || "Unable to sync subscription status from Stripe.",
                  });
                } else if (result.synced) {
                  actionFb.markDone("sync");
                  setFeedback({
                    type: "success",
                    text: "Synced active subscription status from Stripe!",
                  });
                } else {
                  setFeedback({
                    type: "error",
                    text: "No active Stripe subscription was found for this account yet.",
                  });
                }
              })();
            }}
          >
            <ActionLabel
              pending={syncingSubscription()}
              done={actionFb.isDone("sync")}
              idle="Sync Membership Status"
              pendingText="Syncing..."
              doneText="Synced!"
            />
          </button>
        </Show>
      </div>

      <Show when={subscribeIntent() && highlightedPlan()}>
        {(plan) => {
          const planLabel = () =>
            plan() === "HOST_PLUS"
              ? "Host Plus"
              : plan() === "AD_FREE"
              ? "Ad-Free Browsing"
              : "Guest Plus";
          return (
            <div class="alert alert-info text-xs py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>
                Ready to subscribe to <strong>{planLabel()}</strong>? Pick Monthly or Annual
                billing below and click <strong>Choose {planLabel()}</strong>.
              </span>
            </div>
          );
        }}
      </Show>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>
      <Show when={pricingError()}>
        <div class="alert alert-error text-sm">
          <span>{pricingError()}</span>
        </div>
      </Show>

      <Show when={!loading()} fallback={<div class="skeleton h-80 w-full rounded-box" />}>
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to choose Guest Plus or Host Plus</p>
              <p class="text-sm opacity-75">
                Log in to activate Guest Plus or Host Plus and manage your billing.
              </p>
              <div>
                <a href="/login?redirect=/account/subscription" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          <div class="space-y-6">
            {/* Active Membership Summary */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
              <div class="space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-bold uppercase opacity-60">Your Memberships</span>
                  <Show when={hasGuestPlus()}>
                    <span class="badge badge-primary badge-sm gap-1">
                      <Compass class="w-3 h-3" /> Guest Plus Active
                    </span>
                  </Show>
                  <Show when={hasHostPlus()}>
                    <span class="badge badge-secondary badge-sm gap-1">
                      <Building2 class="w-3 h-3" /> Host Plus Active
                    </span>
                  </Show>
                  <Show when={hasAdFree()}>
                    <span class="badge badge-accent badge-sm gap-1">
                      <EyeOff class="w-3 h-3" /> Ad-Free Active
                    </span>
                  </Show>
                  <Show when={!hasAnySubscription()}>
                    <span class="badge badge-ghost badge-sm">FREE TIER</span>
                  </Show>
                </div>
                <p class="text-sm opacity-80">
                  <Show
                    when={hasAnySubscription()}
                    fallback="You are currently on the Free tier. Choose Guest Plus, Host Plus, or Ad-Free Browsing below."
                  >
                    Active subscriptions on your account:
                    <Show when={hasGuestPlus() && formatExpiry(user()?.guestPlusExpiresAt ?? user()?.premiumExpiresAt)}>
                      {" "}
                      Guest Plus renews through{" "}
                      <strong>
                        {formatExpiry(user()?.guestPlusExpiresAt ?? user()?.premiumExpiresAt)}
                      </strong>
                      .
                    </Show>
                    <Show when={hasHostPlus() && formatExpiry(user()?.hostPlusExpiresAt ?? user()?.premiumExpiresAt)}>
                      {" "}
                      Host Plus renews through{" "}
                      <strong>
                        {formatExpiry(user()?.hostPlusExpiresAt ?? user()?.premiumExpiresAt)}
                      </strong>
                      .
                    </Show>
                    <Show when={hasAdFree() && formatExpiry(user()?.adFreeExpiresAt)}>
                      {" "}
                      Ad-Free Browsing renews through{" "}
                      <strong>{formatExpiry(user()?.adFreeExpiresAt)}</strong>.
                    </Show>
                  </Show>
                </p>
              </div>

              <Show when={hasAnySubscription()}>
                <button
                  type="button"
                  class="btn btn-outline btn-sm gap-1.5"
                  disabled={openingPortal()}
                  onClick={() => void handleManageBilling()}
                >
                  <CreditCard class="w-4 h-4" />
                  {openingPortal() ? "Opening Portal..." : "Manage Billing & Plans"}
                </button>
              </Show>
            </section>

            {/* Billing Interval Toggle */}
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="join">
                <button
                  type="button"
                  class={`btn btn-sm join-item ${
                    billingInterval() === "MONTHLY" ? "btn-primary" : "btn-outline"
                  }`}
                  onClick={() => setBillingInterval("MONTHLY")}
                >
                  Monthly Billing
                </button>
                <button
                  type="button"
                  class={`btn btn-sm join-item gap-1.5 ${
                    billingInterval() === "ANNUAL" ? "btn-primary" : "btn-outline"
                  }`}
                  onClick={() => setBillingInterval("ANNUAL")}
                >
                  <Sparkles class="w-3.5 h-3.5" /> Annual Billing (Best Value)
                </button>
              </div>
              <p class="text-xs opacity-70">
                All three plans can be held independently or combined. Cancel anytime via Stripe.
              </p>
            </div>

            {/* Guest Plus, Host Plus & Ad-Free Plans Grid */}
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Guest Plus Card */}
              <div
                id="guest-plus-details"
                class={`card bg-base-100 shadow-md p-6 flex flex-col justify-between space-y-6 border-2 ${
                  highlightedPlan() === "GUEST_PLUS"
                    ? "border-primary ring-2 ring-primary/30"
                    : "border-primary/40"
                }`}
              >
                <div class="space-y-4">
                  <div class="flex items-center justify-between gap-2">
                    <h2 class="text-xl font-bold flex items-center gap-2">
                      <Compass class="w-5 h-5 text-primary" /> Guest Plus
                    </h2>
                    <span class="badge badge-primary badge-sm">For Travelers</span>
                  </div>

                  <div>
                    <span class="text-3xl font-extrabold">
                      {guestPriceCents() === null ? "Loading..." : formatUsd(guestPriceCents()!)}
                    </span>
                    <span class="text-sm opacity-70">
                      {billingInterval() === "ANNUAL" ? " / year" : " / month"}
                    </span>
                    <Show when={billingInterval() === "ANNUAL" && guestPriceCents() !== null}>
                      <p class="text-xs opacity-70 mt-0.5">
                        Billed annually ({formatUsd(Math.round(guestPriceCents()! / 12))} / month)
                      </p>
                    </Show>
                  </div>

                  <ul class="space-y-2.5 text-sm">
                    <Show when={guestBookingDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{guestBookingDiscount()}% off booking service fees</strong> on
                          every reservation (only reduces VMP&apos;s service fee — hosts still
                          receive 100% of their rate)
                        </span>
                      </li>
                    </Show>
                    <Show when={guestAdDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{guestAdDiscount()}% off website ad campaigns</strong> in the
                          Self-Serve Ad Manager
                        </span>
                      </li>
                    </Show>
                    <Show when={guestFeaturedDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{guestFeaturedDiscount()}% off Host Listing Boost</strong>{" "}
                          (Featured Property placement)
                        </span>
                      </li>
                    </Show>
                    <li class="flex items-start gap-2">
                      <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                      <span>
                        <strong>AI Assistance throughout the app</strong> — Toolbar AI Assistant
                        chat &amp; Trip Journal AI Assistant to draft and polish travel memories
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  class="btn btn-primary w-full"
                  disabled={hasGuestPlus() || submittingKey() !== null || !pricing()}
                  onClick={() => void handleSubscribe("GUEST_PLUS")}
                >
                  {hasGuestPlus()
                    ? "Guest Plus Active"
                    : submittingKey()?.startsWith("GUEST_PLUS:")
                    ? "Starting Checkout..."
                    : `Choose Guest Plus (${billingInterval() === "ANNUAL" ? "Annual" : "Monthly"})`}
                </button>
              </div>

              {/* Host Plus Card */}
              <div
                id="host-plus-details"
                class={`card bg-base-100 shadow-md p-6 flex flex-col justify-between space-y-6 border-2 ${
                  highlightedPlan() === "HOST_PLUS"
                    ? "border-secondary ring-2 ring-secondary/30"
                    : "border-secondary/40"
                }`}
              >
                <div class="space-y-4">
                  <div class="flex items-center justify-between gap-2">
                    <h2 class="text-xl font-bold flex items-center gap-2">
                      <Building2 class="w-5 h-5 text-secondary" /> Host Plus
                    </h2>
                    <span class="badge badge-secondary badge-sm">For Property Owners</span>
                  </div>

                  <div>
                    <span class="text-3xl font-extrabold">
                      {hostPriceCents() === null ? "Loading..." : formatUsd(hostPriceCents()!)}
                    </span>
                    <span class="text-sm opacity-70">
                      {billingInterval() === "ANNUAL" ? " / year" : " / month"}
                    </span>
                    <Show when={billingInterval() === "ANNUAL" && hostPriceCents() !== null}>
                      <p class="text-xs opacity-70 mt-0.5">
                        Billed annually ({formatUsd(Math.round(hostPriceCents()! / 12))} / month)
                      </p>
                    </Show>
                  </div>

                  <ul class="space-y-2.5 text-sm">
                    <Show when={hostFeaturedDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{hostFeaturedDiscount()}% off Host Listing Boost</strong>{" "}
                          (Featured Property placement at the top of search results)
                        </span>
                      </li>
                    </Show>
                    <Show when={hostAdDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{hostAdDiscount()}% off website ad campaigns</strong> in the
                          Self-Serve Ad Manager
                        </span>
                      </li>
                    </Show>
                    <Show when={hostBookingDiscount() > 0}>
                      <li class="flex items-start gap-2">
                        <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                        <span>
                          <strong>{hostBookingDiscount()}% off booking service fees</strong> on
                          every reservation (hosts still receive 100% of their rate)
                        </span>
                      </li>
                    </Show>
                    <li class="flex items-start gap-2">
                      <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                      <span>
                        <strong>Optional Host AI Helpers</strong> — AI Listing Headline &amp;
                        Description Writer, AI Trip Journal Highlights, plus optional AI Starter
                        Pricing &amp; reply drafting for solo hosts without a PMS or PriceLabs
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  class="btn btn-secondary w-full"
                  disabled={hasHostPlus() || submittingKey() !== null || !pricing()}
                  onClick={() => void handleSubscribe("HOST_PLUS")}
                >
                  {hasHostPlus()
                    ? "Host Plus Active"
                    : submittingKey()?.startsWith("HOST_PLUS:")
                    ? "Starting Checkout..."
                    : `Choose Host Plus (${billingInterval() === "ANNUAL" ? "Annual" : "Monthly"})`}
                </button>
              </div>

              {/* Standalone Ad-Free Browsing Card */}
              <div
                id="ad-free-details"
                class={`card bg-base-100 shadow-md p-6 flex flex-col justify-between space-y-6 border-2 ${
                  highlightedPlan() === "AD_FREE"
                    ? "border-accent ring-2 ring-accent/30"
                    : "border-accent/40"
                }`}
              >
                <div class="space-y-4">
                  <div class="flex items-center justify-between gap-2">
                    <h2 class="text-xl font-bold flex items-center gap-2">
                      <EyeOff class="w-5 h-5 text-accent" /> Ad-Free Browsing
                    </h2>
                    <span class="badge badge-accent badge-sm">Standalone Add-On</span>
                  </div>

                  <div>
                    <span class="text-3xl font-extrabold">
                      {adFreePriceCents() === null ? "Loading..." : formatUsd(adFreePriceCents()!)}
                    </span>
                    <span class="text-sm opacity-70">
                      {billingInterval() === "ANNUAL" ? " / year" : " / month"}
                    </span>
                    <Show when={billingInterval() === "ANNUAL" && adFreePriceCents() !== null}>
                      <p class="text-xs opacity-70 mt-0.5">
                        Billed annually ({formatUsd(Math.round(adFreePriceCents()! / 12))} / month)
                      </p>
                    </Show>
                  </div>

                  <ul class="space-y-2.5 text-sm">
                    <li class="flex items-start gap-2">
                      <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                      <span>
                        <strong>100% Ad-free browsing</strong> across the Home page, Search page,
                        and every Property listing page
                      </span>
                    </li>
                    <li class="flex items-start gap-2">
                      <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                      <span>
                        <strong>Zero sponsored banners &amp; zero 3rd-party Google AdSense ads</strong>{" "}
                        on every device while signed in
                      </span>
                    </li>
                    <li class="flex items-start gap-2">
                      <Check class="w-4 h-4 text-success shrink-0 mt-0.5" />
                      <span>
                        <strong>Independent subscription</strong> — subscribe on its own or pair with
                        Guest Plus or Host Plus anytime
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  class="btn btn-accent w-full"
                  disabled={hasAdFree() || submittingKey() !== null || !pricing()}
                  onClick={() => void handleSubscribe("AD_FREE")}
                >
                  {hasAdFree()
                    ? "Ad-Free Browsing Active"
                    : submittingKey()?.startsWith("AD_FREE:")
                    ? "Starting Checkout..."
                    : `Choose Ad-Free (${billingInterval() === "ANNUAL" ? "Annual" : "Monthly"})`}
                </button>
              </div>
            </div>
          </div>
        </Show>
      </Show>
    </main>
  );
}
