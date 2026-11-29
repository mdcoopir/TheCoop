import { Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  Crown,
  Check,
  ShieldOff,
  Sparkles,
  CreditCard,
  CheckCircle2,
  ArrowLeft,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

type BillingInterval = "MONTHLY" | "ANNUAL";

export default function SubscriptionBillingPage() {
  const { user, firebaseUser, loading, getIdToken, refreshProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [submittingPlan, setSubmittingPlan] = createSignal<BillingInterval | null>(null);
  const [openingPortal, setOpeningPortal] = createSignal(false);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Handle Stripe Checkout return query parameters (?status=success or ?status=cancelled)
  createEffect(
    () => ({
      status: typeof searchParams.status === "string" ? searchParams.status : null,
      fbUser: firebaseUser(),
    }),
    ({ status, fbUser }) => {
      if (!status || !fbUser) return;

      if (status === "success") {
        setFeedback({
          type: "success",
          text: "Welcome to Coop Premium! Your ad-free membership is active.",
        });
        void refreshProfile();
      } else if (status === "cancelled") {
        setFeedback({
          type: "error",
          text: "Subscription checkout was cancelled. No charges were made.",
        });
      }

      setSearchParams({ status: undefined, session_id: undefined });
    }
  );

  const isPremium = () => user()?.tier === "PREMIUM";

  const formattedExpiry = () => {
    const raw = user()?.premiumExpiresAt;
    if (!raw) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  };

  const handleSubscribe = async (interval: BillingInterval) => {
    setFeedback(null);
    setSubmittingPlan(interval);

    try {
      const token = await getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/checkout/premium-subscription`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            interval,
            successUrl: `${window.location.origin}/account/subscription?status=success&session_id={CHECKOUT_SESSION_ID}`,
            cancelUrl: `${window.location.origin}/account/subscription?status=cancelled`,
          }),
        }
      );

      const data = (await res.json()) as { checkoutUrl?: string; error?: string };
      if (!res.ok || typeof data.checkoutUrl !== "string") {
        setFeedback({
          type: "error",
          text: data.error || "Unable to start Stripe subscription checkout.",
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
      setSubmittingPlan(null);
    }
  };

  const handleManageBilling = async () => {
    setFeedback(null);
    setOpeningPortal(true);

    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/checkout/billing-portal`, {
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
    <main class="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <Title>Premium Membership & Billing | The Coop</Title>

      <div>
        <a href="/search" class="btn btn-ghost btn-xs gap-1 mb-1">
          <ArrowLeft class="w-3.5 h-3.5" /> Back to Explore
        </a>
        <h1 class="text-2xl font-bold flex items-center gap-2">
          <Crown class="w-6 h-6 text-primary" /> Coop Premium & Billing
        </h1>
        <p class="text-sm opacity-75">
          Enjoy a completely ad-free browsing experience across every page and device.
        </p>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-80 w-full rounded-box" />}
      >
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to manage your subscription</p>
              <p class="text-sm opacity-75">
                Log in to upgrade to an ad-free Premium membership or view your billing status.
              </p>
              <div>
                <a href="/login" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          <div class="space-y-6">
            {/* Current Plan Banner */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
              <div class="space-y-1">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-bold uppercase opacity-60">Current Tier</span>
                  <span
                    class={`badge badge-sm ${
                      isPremium() ? "badge-primary" : "badge-ghost"
                    }`}
                  >
                    {isPremium() ? "PREMIUM" : "FREE"}
                  </span>
                </div>
                <p class="text-sm">
                  <Show
                    when={isPremium()}
                    fallback="You are currently on the Free tier with sponsored banners enabled."
                  >
                    All promoted banners and 3rd-party ads are suppressed across your account
                    {formattedExpiry() ? ` through ${formattedExpiry()}.` : "."}
                  </Show>
                </p>
              </div>

              <Show when={isPremium()}>
                <button
                  type="button"
                  class="btn btn-outline btn-sm gap-1.5"
                  disabled={openingPortal()}
                  onClick={() => void handleManageBilling()}
                >
                  <CreditCard class="w-4 h-4" />
                  {openingPortal() ? "Opening Portal..." : "Manage Billing & Plan"}
                </button>
              </Show>
            </section>

            {/* Pricing Plans Grid */}
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Monthly Plan */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-6 flex flex-col justify-between space-y-6">
                <div class="space-y-4">
                  <div class="flex items-center justify-between">
                    <h2 class="text-lg font-bold">Monthly Ad-Free</h2>
                    <span class="badge badge-outline badge-sm">Flexible</span>
                  </div>

                  <div>
                    <span class="text-3xl font-extrabold">$9.99</span>
                    <span class="text-sm opacity-70"> / month</span>
                  </div>

                  <ul class="space-y-2 text-sm">
                    <li class="flex items-center gap-2">
                      <Check class="w-4 h-4 text-success shrink-0" />
                      <span>Zero user-paid or 3rd-party display ads</span>
                    </li>
                    <li class="flex items-center gap-2">
                      <Check class="w-4 h-4 text-success shrink-0" />
                      <span>Cleaner home, search, and listing pages</span>
                    </li>
                    <li class="flex items-center gap-2">
                      <Check class="w-4 h-4 text-success shrink-0" />
                      <span>Cancel anytime in one click via Stripe</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  class="btn btn-outline btn-primary w-full"
                  disabled={isPremium() || submittingPlan() !== null}
                  onClick={() => void handleSubscribe("MONTHLY")}
                >
                  {isPremium()
                    ? "Current Plan Active"
                    : submittingPlan() === "MONTHLY"
                    ? "Redirecting to Stripe..."
                    : "Choose Monthly"}
                </button>
              </div>

              {/* Annual Plan */}
              <div class="card bg-base-100 border-2 border-primary shadow-md p-6 flex flex-col justify-between space-y-6">
                <div class="space-y-4">
                  <div class="flex items-center justify-between">
                    <h2 class="text-lg font-bold">Annual Ad-Free</h2>
                    <span class="badge badge-primary badge-sm gap-1">
                      <Sparkles class="w-3 h-3" /> Best Value
                    </span>
                  </div>

                  <div>
                    <span class="text-3xl font-extrabold">$120</span>
                    <span class="text-sm opacity-70"> / year</span>
                    <p class="text-xs opacity-70">Billed annually ($10.00 per month)</p>
                  </div>

                  <ul class="space-y-2 text-sm">
                    <li class="flex items-center gap-2">
                      <ShieldOff class="w-4 h-4 text-success shrink-0" />
                      <span>Zero user-paid or 3rd-party display ads</span>
                    </li>
                    <li class="flex items-center gap-2">
                      <CheckCircle2 class="w-4 h-4 text-success shrink-0" />
                      <span>Ad-free browsing across every page and device</span>
                    </li>
                    <li class="flex items-center gap-2">
                      <Check class="w-4 h-4 text-success shrink-0" />
                      <span>Manage or cancel anytime through Stripe</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  class="btn btn-primary w-full"
                  disabled={isPremium() || submittingPlan() !== null}
                  onClick={() => void handleSubscribe("ANNUAL")}
                >
                  {isPremium()
                    ? "Current Plan Active"
                    : submittingPlan() === "ANNUAL"
                    ? "Redirecting to Stripe..."
                    : "Choose Annual"}
                </button>
              </div>
            </div>
          </div>
        </Show>
      </Show>
    </main>
  );
}