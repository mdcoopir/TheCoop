import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  ShieldCheck,
  Megaphone,
  BookOpen,
  Check,
  X,
  ExternalLink,
  PlusCircle,
  Trash2,
  Sparkles,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import MockExternalBookingSimulator, {
  type MockSimulatorProperty,
} from "~/components/properties/MockExternalBookingSimulator";
import AdminDiscountsAndGroupsSection from "~/components/admin/AdminDiscountsAndGroupsSection";
import AdminFinanceSection from "~/components/admin/AdminFinanceSection";
import AdminSystemBannerSection from "~/components/admin/AdminSystemBannerSection";
import AdminTaxSection from "~/components/admin/AdminTaxSection";
import AdminUsersRolesSection from "~/components/admin/AdminUsersRolesSection";
import AdminConsoleTabs, {
  type AdminConsoleTabKey,
} from "~/components/admin/AdminConsoleTabs";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import type { PlatformPricing } from "~/lib/platform-pricing";
import type {
  CancellationPolicySettings,
  CancellationPolicyTerms,
  CancellationPolicyTier,
} from "~/lib/cancellation-policies";

interface PendingAdCampaign {
  id: string;
  placement: "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";
  title: string;
  imageUrl: string;
  targetUrl: string;
  amountPaidCents: number;
  status: string;
  createdAt: string;
  advertiserEmail: string | null;
}

interface KnowledgeDoc {
  id: string;
  category: string;
  title: string;
  content: string;
  updatedAt: string;
}

interface PricingDraft {
  bookingServiceFeePercent: string;
  premiumMonthlyPrice: string;
  premiumAnnualPrice: string;
  hostPlusMonthlyPrice: string;
  hostPlusAnnualPrice: string;
  adFreeMonthlyPrice: string;
  adFreeAnnualPrice: string;
  guestPlusBookingFeeDiscountPercent: string;
  guestPlusAdDiscountPercent: string;
  guestPlusFeaturedDiscountPercent: string;
  hostPlusBookingFeeDiscountPercent: string;
  hostPlusFeaturedDiscountPercent: string;
  hostPlusAdDiscountPercent: string;
  adHomeHeroDailyPrice: string;
  adSearchTopDailyPrice: string;
  adListingSidebarDailyPrice: string;
  featuredPropertyMonthlyPrice: string;
}

type CancellationPolicyTermsDraft = Omit<
  CancellationPolicyTerms,
  | "fullRefundHoursBeforeCheckIn"
  | "partialRefundMinimumHoursBeforeCheckIn"
  | "partialAccommodationRefundPercent"
  | "partialCleaningRefundPercent"
  | "bookingGracePeriodHours"
  | "bookingGraceMinimumHoursBeforeCheckIn"
> & {
  fullRefundHoursBeforeCheckIn: string;
  partialRefundMinimumHoursBeforeCheckIn: string;
  partialAccommodationRefundPercent: string;
  partialCleaningRefundPercent: string;
  bookingGracePeriodHours: string;
  bookingGraceMinimumHoursBeforeCheckIn: string;
};

type CancellationPolicyDraft = Record<
  CancellationPolicyTier,
  CancellationPolicyTermsDraft
>;

type KnowledgeCategory =
  | "HOST_GUIDE"
  | "GUEST_FAQ"
  | "POLICIES"
  | "VERIFICATION"
  | "BILLING_ADS";

const DEFAULT_SEED_DOCS: Array<{
  category: KnowledgeCategory;
  title: string;
  content: string;
}> = [
  {
    category: "VERIFICATION",
    title: "Profile & ID Verification Requirements (Email & SMS OTP)",
    content:
      "All users on Vacation Marketplace must verify both their email address and mobile phone number via SMS OTP before booking stays, creating property listings, or purchasing self-serve ad campaigns. Hosts must also complete Stripe Connect payout onboarding before switching a listing from DRAFT to ACTIVE.",
  },
  {
    category: "POLICIES",
    title: "Booking Pricing, Service Fees, and Security Deposits",
    content:
      "Reservations include the host's nightly rate (plus any seasonal rate overrides), an optional one-time cleaning fee, and a Vacation Marketplace service fee whose current rate is configured in the admin pricing settings. The platform does not collect security deposits; any deposit collected separately must be returned in full.",
  },
  {
    category: "BILLING_ADS",
    title: "Guest Plus, Host Plus, Ad-Free Browsing & Self-Serve Ads",
    content:
      "Vacation Marketplace offers three independent subscriptions managed in the admin pricing settings: Guest Plus (booking service fee discounts, ad campaign discounts, and Guest AI tools), Host Plus (Host Listing Boost discounts, ad campaign discounts, and Host AI tools), and standalone Ad-Free Browsing (hides all sponsored banners and third-party Google AdSense ads across every page). Verified users can promote listings or businesses via Home Hero, Search Top, or Listing Sidebar campaigns, subject to admin moderation approval.",
  },
];

const CANCELLATION_POLICY_TIERS = ["FLEXIBLE", "MODERATE", "STRICT"] as const;

function toCancellationPolicyDraft(
  settings: CancellationPolicySettings
): CancellationPolicyDraft {
  const toTermsDraft = (tier: CancellationPolicyTier): CancellationPolicyTermsDraft => ({
    ...settings[tier],
    fullRefundHoursBeforeCheckIn: String(settings[tier].fullRefundHoursBeforeCheckIn),
    partialRefundMinimumHoursBeforeCheckIn: String(
      settings[tier].partialRefundMinimumHoursBeforeCheckIn
    ),
    partialAccommodationRefundPercent: String(
      settings[tier].partialAccommodationRefundPercent
    ),
    partialCleaningRefundPercent: String(settings[tier].partialCleaningRefundPercent),
    bookingGracePeriodHours: String(settings[tier].bookingGracePeriodHours),
    bookingGraceMinimumHoursBeforeCheckIn: String(
      settings[tier].bookingGraceMinimumHoursBeforeCheckIn
    ),
  });
  return {
    FLEXIBLE: toTermsDraft("FLEXIBLE"),
    MODERATE: toTermsDraft("MODERATE"),
    STRICT: toTermsDraft("STRICT"),
  };
}

function toCancellationPolicyPayload(
  draft: CancellationPolicyDraft
): CancellationPolicySettings {
  const toTerms = (terms: CancellationPolicyTermsDraft): CancellationPolicyTerms => ({
    fullRefundHoursBeforeCheckIn: Number(terms.fullRefundHoursBeforeCheckIn),
    partialRefundMinimumHoursBeforeCheckIn: Number(
      terms.partialRefundMinimumHoursBeforeCheckIn
    ),
    partialAccommodationRefundPercent: Number(
      terms.partialAccommodationRefundPercent
    ),
    partialCleaningRefundPercent: Number(terms.partialCleaningRefundPercent),
    serviceFeeRefundOnFull: terms.serviceFeeRefundOnFull,
    bookingGracePeriodHours: Number(terms.bookingGracePeriodHours),
    bookingGraceMinimumHoursBeforeCheckIn: Number(
      terms.bookingGraceMinimumHoursBeforeCheckIn
    ),
  });
  return {
    FLEXIBLE: toTerms(draft.FLEXIBLE),
    MODERATE: toTerms(draft.MODERATE),
    STRICT: toTerms(draft.STRICT),
  };
}

function resolveInitialAdminTab(queryTab?: string | string[]): AdminConsoleTabKey {
  const raw = typeof queryTab === "string" ? queryTab : "";
  if (
    raw === "pricing" ||
    raw === "finance" ||
    raw === "tax" ||
    raw === "discounts" ||
    raw === "banners" ||
    raw === "policies" ||
    raw === "ads" ||
    raw === "knowledge" ||
    raw === "users" ||
    raw === "tools"
  ) {
    return raw;
  }
  return "pricing";
}

export default function AdminDashboardPage() {
  const { user, loading, getIdToken, impersonation, stopImpersonation } = useAuth();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = createSignal<AdminConsoleTabKey>(
    resolveInitialAdminTab(searchParams.tab)
  );

  const handleSelectTab = (tab: AdminConsoleTabKey) => {
    setActiveTab(tab);
    setFeedback(null);
    if (typeof window !== "undefined") {
      const nextUrl = tab === "pricing" ? "/admin" : `/admin?tab=${tab}`;
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
    }
  };

  const [pendingAds, setPendingAds] = createSignal<PendingAdCampaign[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = createSignal<KnowledgeDoc[]>([]);
  const [mockCalendarTargets, setMockCalendarTargets] = createSignal<MockSimulatorProperty[]>([]);
  const [pricingConfig, setPricingConfig] = createSignal<PlatformPricing | null>(null);
  const [cancellationPolicyDraft, setCancellationPolicyDraft] =
    createSignal<CancellationPolicyDraft | null>(null);
  const [pricingDraft, setPricingDraft] = createSignal<PricingDraft>({
    bookingServiceFeePercent: "",
    premiumMonthlyPrice: "",
    premiumAnnualPrice: "",
    hostPlusMonthlyPrice: "",
    hostPlusAnnualPrice: "",
    adFreeMonthlyPrice: "",
    adFreeAnnualPrice: "",
    guestPlusBookingFeeDiscountPercent: "20",
    guestPlusAdDiscountPercent: "10",
    guestPlusFeaturedDiscountPercent: "0",
    hostPlusBookingFeeDiscountPercent: "0",
    hostPlusFeaturedDiscountPercent: "10",
    hostPlusAdDiscountPercent: "10",
    adHomeHeroDailyPrice: "",
    adSearchTopDailyPrice: "",
    adListingSidebarDailyPrice: "",
    featuredPropertyMonthlyPrice: "",
  });
  const [fetching, setFetching] = createSignal(true);
  const [moderatingId, setModeratingId] = createSignal<string | null>(null);
  const [savingPricing, setSavingPricing] = createSignal(false);
  const [savingCancellationPolicies, setSavingCancellationPolicies] = createSignal(false);
  const actionFb = createActionFeedback();

  // Knowledge Doc Form State
  const [docCategory, setDocCategory] = createSignal<KnowledgeCategory>("GUEST_FAQ");
  const [docTitle, setDocTitle] = createSignal("");
  const [docContent, setDocContent] = createSignal("");
  const [savingDoc, setSavingDoc] = createSignal(false);
  const [seedingDefaults, setSeedingDefaults] = createSignal(false);

  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const isAdmin = () => user()?.role === "ADMIN";

  const updateCancellationPolicyField = <
    K extends keyof CancellationPolicyTermsDraft,
  >(
    tier: CancellationPolicyTier,
    field: K,
    value: CancellationPolicyTermsDraft[K]
  ) => {
    setCancellationPolicyDraft((current) =>
      current
        ? {
            ...current,
            [tier]: { ...current[tier], [field]: value },
          }
        : current
    );
  };

  const loadAdminData = async () => {
    setFetching(true);
    try {
      const token = await getIdToken();
      const headers = { Authorization: `Bearer ${token}` };

      const [adsRes, docsRes, pricingRes, policiesRes, mockTargetsRes] = await Promise.all([
        fetch(`${getApiBaseUrl()}/api/admin/ads/pending`, { headers }),
        fetch(`${getApiBaseUrl()}/api/admin/knowledge-docs`, { headers }),
        fetch(`${getApiBaseUrl()}/api/admin/pricing`, { headers }),
        fetch(`${getApiBaseUrl()}/api/admin/cancellation-policies`, { headers }),
        fetch(`${getApiBaseUrl()}/api/properties/mock-calendar-targets`, { headers }),
      ]);

      if (!pricingRes.ok || !policiesRes.ok) {
        const errData = (await (!pricingRes.ok ? pricingRes : policiesRes).json()) as {
          error?: string;
        };
        throw new Error(errData.error || "Unable to load admin pricing settings.");
      }
      const pricingData = (await pricingRes.json()) as { pricing?: PlatformPricing };
      const policiesData = (await policiesRes.json()) as {
        policies?: CancellationPolicySettings;
      };
      if (!pricingData.pricing || !policiesData.policies) {
        throw new Error("Admin pricing settings are missing from the response.");
      }
      const currentPricing = pricingData.pricing;
      setPricingConfig(currentPricing);
      setCancellationPolicyDraft(toCancellationPolicyDraft(policiesData.policies));
      setPricingDraft({
        bookingServiceFeePercent: (currentPricing.bookingServiceFeeBasisPoints / 100).toString(),
        premiumMonthlyPrice: (currentPricing.premiumMonthlyPriceCents / 100).toFixed(2),
        premiumAnnualPrice: (currentPricing.premiumAnnualPriceCents / 100).toFixed(2),
        hostPlusMonthlyPrice: (
          (currentPricing.hostPlusMonthlyPriceCents ?? 999) / 100
        ).toFixed(2),
        hostPlusAnnualPrice: (
          (currentPricing.hostPlusAnnualPriceCents ?? 9900) / 100
        ).toFixed(2),
        adFreeMonthlyPrice: (
          (currentPricing.adFreeMonthlyPriceCents ?? 299) / 100
        ).toFixed(2),
        adFreeAnnualPrice: (
          (currentPricing.adFreeAnnualPriceCents ?? 2499) / 100
        ).toFixed(2),
        guestPlusBookingFeeDiscountPercent: String(
          currentPricing.guestPlusBookingFeeDiscountPercent ?? 20
        ),
        guestPlusAdDiscountPercent: String(
          currentPricing.guestPlusAdDiscountPercent ?? 10
        ),
        guestPlusFeaturedDiscountPercent: String(
          currentPricing.guestPlusFeaturedDiscountPercent ?? 0
        ),
        hostPlusBookingFeeDiscountPercent: String(
          currentPricing.hostPlusBookingFeeDiscountPercent ?? 0
        ),
        hostPlusFeaturedDiscountPercent: String(
          currentPricing.hostPlusFeaturedDiscountPercent ?? 10
        ),
        hostPlusAdDiscountPercent: String(
          currentPricing.hostPlusAdDiscountPercent ?? 10
        ),
        adHomeHeroDailyPrice: (currentPricing.adHomeHeroDailyPriceCents / 100).toFixed(2),
        adSearchTopDailyPrice: (currentPricing.adSearchTopDailyPriceCents / 100).toFixed(2),
        adListingSidebarDailyPrice: (currentPricing.adListingSidebarDailyPriceCents / 100).toFixed(2),
        featuredPropertyMonthlyPrice: (
          (currentPricing.featuredPropertyMonthlyPriceCents ?? 1900) / 100
        ).toFixed(2),
      });

      if (adsRes.ok) {
        const adsData = (await adsRes.json()) as { campaigns?: PendingAdCampaign[] };
        setPendingAds(adsData.campaigns ?? []);
      }
      if (docsRes.ok) {
        const docsData = (await docsRes.json()) as { docs?: KnowledgeDoc[] };
        setKnowledgeDocs(docsData.docs ?? []);
      }
      if (mockTargetsRes.ok) {
        const mockData = (await mockTargetsRes.json()) as {
          properties?: MockSimulatorProperty[];
        };
        setMockCalendarTargets(mockData.properties ?? []);
      } else {
        setMockCalendarTargets([]);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Unable to load admin data.",
      });
    } finally {
      setFetching(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser?.role === "ADMIN") {
        void loadAdminData();
      } else if (currentUser) {
        setFetching(false);
      }
    }
  );

  const handleSavePricing = async (e: Event) => {
    e.preventDefault();
    setSavingPricing(true);
    setFeedback(null);

    try {
      const draft = pricingDraft();
      const toCents = (value: string) => Math.round(Number(value) * 100);
      const payload = {
        bookingServiceFeeBasisPoints: Math.round(Number(draft.bookingServiceFeePercent) * 100),
        premiumMonthlyPriceCents: toCents(draft.premiumMonthlyPrice),
        premiumAnnualPriceCents: toCents(draft.premiumAnnualPrice),
        hostPlusMonthlyPriceCents: toCents(draft.hostPlusMonthlyPrice),
        hostPlusAnnualPriceCents: toCents(draft.hostPlusAnnualPrice),
        adFreeMonthlyPriceCents: toCents(draft.adFreeMonthlyPrice),
        adFreeAnnualPriceCents: toCents(draft.adFreeAnnualPrice),
        guestPlusBookingFeeDiscountPercent: Math.round(
          Number(draft.guestPlusBookingFeeDiscountPercent)
        ),
        guestPlusAdDiscountPercent: Math.round(
          Number(draft.guestPlusAdDiscountPercent)
        ),
        guestPlusFeaturedDiscountPercent: Math.round(
          Number(draft.guestPlusFeaturedDiscountPercent)
        ),
        hostPlusBookingFeeDiscountPercent: Math.round(
          Number(draft.hostPlusBookingFeeDiscountPercent)
        ),
        hostPlusFeaturedDiscountPercent: Math.round(
          Number(draft.hostPlusFeaturedDiscountPercent)
        ),
        hostPlusAdDiscountPercent: Math.round(
          Number(draft.hostPlusAdDiscountPercent)
        ),
        adHomeHeroDailyPriceCents: toCents(draft.adHomeHeroDailyPrice),
        adSearchTopDailyPriceCents: toCents(draft.adSearchTopDailyPrice),
        adListingSidebarDailyPriceCents: toCents(draft.adListingSidebarDailyPrice),
        featuredPropertyMonthlyPriceCents: toCents(draft.featuredPropertyMonthlyPrice),
      };

      if (Object.values(payload).some((value) => !Number.isFinite(value))) {
        setFeedback({ type: "error", text: "Enter valid numeric values for every price." });
        return;
      }

      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/pricing`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { pricing?: PlatformPricing; error?: string };
      if (!res.ok || !data.pricing) {
        setFeedback({ type: "error", text: data.error || "Unable to save platform pricing." });
        return;
      }

      setPricingConfig(data.pricing);
      actionFb.markDone("pricing");
      setFeedback({ type: "success", text: "Platform pricing updated." });
    } catch {
      setFeedback({ type: "error", text: "Network error saving platform pricing." });
    } finally {
      setSavingPricing(false);
    }
  };

  const handleSaveCancellationPolicies = async (e: Event) => {
    e.preventDefault();
    const draft = cancellationPolicyDraft();
    if (!draft) return;

    setSavingCancellationPolicies(true);
    setFeedback(null);
    try {
      const payload = toCancellationPolicyPayload(draft);
      const values = CANCELLATION_POLICY_TIERS.flatMap((tier) =>
        Object.values(payload[tier]).filter((value) => typeof value === "number")
      );
      if (values.some((value) => !Number.isFinite(value))) {
        setFeedback({ type: "error", text: "Enter valid numbers for all cancellation terms." });
        return;
      }

      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/cancellation-policies`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as {
        policies?: CancellationPolicySettings;
        error?: string;
      };
      if (!res.ok || !data.policies) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to save cancellation policy terms.",
        });
        return;
      }

      setCancellationPolicyDraft(toCancellationPolicyDraft(data.policies));
      actionFb.markDone("cancellation");
      setFeedback({ type: "success", text: "Cancellation policy terms updated." });
    } catch {
      setFeedback({ type: "error", text: "Network error saving cancellation policy terms." });
    } finally {
      setSavingCancellationPolicies(false);
    }
  };

  const handleModerateAd = async (campaignId: string, decision: "APPROVE" | "REJECT") => {
    setModeratingId(campaignId);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/ads/${campaignId}/moderate`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision }),
        }
      );

      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        setFeedback({ type: "error", text: errData.error || "Failed to moderate ad campaign." });
        return;
      }

      setPendingAds((prev) => prev.filter((c) => c.id !== campaignId));
      setFeedback({
        type: "success",
        text:
          decision === "APPROVE"
            ? "Ad campaign approved and set to ACTIVE."
            : "Ad campaign rejected.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error moderating ad campaign." });
    } finally {
      setModeratingId(null);
    }
  };

  const handleCreateDoc = async (e: Event) => {
    e.preventDefault();
    setSavingDoc(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/knowledge-docs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: docCategory(),
          title: docTitle().trim(),
          content: docContent().trim(),
        }),
      });

      const data = (await res.json()) as { doc?: KnowledgeDoc; error?: string };
      if (!res.ok || !data.doc) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to embed and save knowledge document.",
        });
        return;
      }

      const createdDoc = data.doc;
      setKnowledgeDocs((prev) => [createdDoc, ...prev]);
      setDocTitle("");
      setDocContent("");
      actionFb.markDone("doc");
      setFeedback({
        type: "success",
        text: "Document embedded via Vertex AI and added to pgvector RAG knowledge base.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving knowledge document." });
    } finally {
      setSavingDoc(false);
    }
  };

  const handleSeedDefaultDocs = async () => {
    setSeedingDefaults(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      let addedCount = 0;

      for (const seed of DEFAULT_SEED_DOCS) {
        const res = await fetch(`${getApiBaseUrl()}/api/admin/knowledge-docs`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(seed),
        });
        if (res.ok) {
          addedCount += 1;
        }
      }

      await loadAdminData();
      setFeedback({
        type: "success",
        text: `Seeded ${addedCount} core platform documents into pgvector.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Error seeding default RAG documentation." });
    } finally {
      setSeedingDefaults(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/knowledge-docs/${docId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (res.ok) {
        setKnowledgeDocs((prev) => prev.filter((d) => d.id !== docId));
        setFeedback({ type: "success", text: "Knowledge document removed." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error deleting document." });
    }
  };

  return (
    <main class="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <Title>Admin Moderation & AI RAG Knowledge Base | Vacation Marketplace</Title>

      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <ShieldCheck class="w-6 h-6 text-primary" /> Platform Admin Console
          </h1>
          <p class="text-sm opacity-75">
            Manage platform pricing, finance &amp; tax reporting, users, ad moderation, and AI
            knowledge base embeddings.
          </p>
        </div>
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
        fallback={<div class="skeleton h-96 w-full rounded-box" />}
      >
        <Show
          when={isAdmin()}
          fallback={
            <div class="card bg-base-200 p-10 text-center space-y-2">
              <Show
                when={!impersonation()?.active}
                fallback={
                  <>
                    <h2 class="text-lg font-bold">Currently Impersonating Another User</h2>
                    <p class="text-sm opacity-75">
                      You are acting as <strong>{user()?.email}</strong> ({user()?.role}). End
                      impersonation to return to the Admin Console as{" "}
                      <strong>{impersonation()?.actor.email}</strong>.
                    </p>
                    <div class="pt-2">
                      <button
                        type="button"
                        class="btn btn-warning btn-sm"
                        onClick={() => void stopImpersonation()}
                      >
                        End Impersonation &amp; Return to Admin
                      </button>
                    </div>
                  </>
                }
              >
                <h2 class="text-lg font-bold">Administrator Access Required</h2>
                <p class="text-sm opacity-75">
                  Your account must have the <code>ADMIN</code> role to moderate ad campaigns or
                  manage AI knowledge docs.
                </p>
                <div class="pt-2">
                  <a href="/search" class="btn btn-primary btn-sm">
                    Return to Search
                  </a>
                </div>
              </Show>
            </div>
          }
        >
          <div class="space-y-6">
            <AdminConsoleTabs
              active={activeTab()}
              onSelect={handleSelectTab}
              pendingAdsCount={pendingAds().length}
              knowledgeDocsCount={knowledgeDocs().length}
              showTestTools={mockCalendarTargets().length > 0}
            />

            <Show when={activeTab() === "finance"}>
              <AdminFinanceSection
                getIdToken={getIdToken}
                onOpenTaxTab={() => handleSelectTab("tax")}
              />
            </Show>

            <Show when={activeTab() === "tax"}>
              <AdminTaxSection getIdToken={getIdToken} />
            </Show>

            <Show when={activeTab() === "users"}>
              <AdminUsersRolesSection getIdToken={getIdToken} />
            </Show>

            <Show when={activeTab() === "banners"}>
              <AdminSystemBannerSection getIdToken={getIdToken} />
            </Show>

            <Show when={activeTab() === "pricing"}>
            <section class="space-y-3">
              <h2 class="text-lg font-bold">Platform Pricing</h2>
              <form
                onSubmit={handleSavePricing}
                class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
              >
                <Show
                  when={pricingConfig()}
                  fallback={<div class="skeleton h-48 w-full rounded-box" />}
                >
                  <div class="space-y-5">
                    {/* Group 1: Booking Fees */}
                    <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-3">
                      <div>
                        <h3 class="font-bold text-sm">Booking Fees</h3>
                        <p class="text-xs opacity-75">
                          Platform service fee percentage added to a guest&apos;s nightly stay subtotal
                          at checkout. Hosts pay 0% commission; Stripe processing fees come out of
                          this service fee.
                        </p>
                      </div>
                      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Booking service fee (%)
                          </span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            required
                            class="input input-bordered input-sm bg-base-100"
                            value={pricingDraft().bookingServiceFeePercent}
                            onInput={(e) =>
                              setPricingDraft((draft) => ({
                                ...draft,
                                bookingServiceFeePercent: e.currentTarget.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                    </div>

                    {/* Group 2: Guest Plus & Host Plus Memberships & Per-Stream Discounts */}
                    <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-4">
                      <div>
                        <h3 class="font-bold text-sm">
                          Memberships &amp; Member Discounts (Guest Plus &amp; Host Plus)
                        </h3>
                        <p class="text-xs opacity-75">
                          Control subscription prices and the exact discount percentage (0–100%)
                          each membership receives on each platform fee stream. Booking service fee
                          discounts only reduce VMP&apos;s fee — hosts always keep 100% of their
                          nightly rate and cleaning fee.
                        </p>
                      </div>

                      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Guest Plus Sub-Card */}
                        <div class="rounded-box bg-base-100 border border-primary/30 p-3.5 space-y-3">
                          <div class="flex items-center justify-between gap-2">
                            <h4 class="font-bold text-xs uppercase tracking-wide text-primary">
                              Guest Plus
                            </h4>
                            <span class="text-[11px] opacity-70">Prices &amp; Member Discounts</span>
                          </div>
                          <div class="grid grid-cols-2 gap-3">
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Monthly (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().premiumMonthlyPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    premiumMonthlyPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Annual (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().premiumAnnualPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    premiumAnnualPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-base-200">
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Booking fee discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().guestPlusBookingFeeDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    guestPlusBookingFeeDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Website ads discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().guestPlusAdDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    guestPlusAdDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Listing boost discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().guestPlusFeaturedDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    guestPlusFeaturedDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                        </div>

                        {/* Host Plus Sub-Card */}
                        <div class="rounded-box bg-base-100 border border-secondary/30 p-3.5 space-y-3">
                          <div class="flex items-center justify-between gap-2">
                            <h4 class="font-bold text-xs uppercase tracking-wide text-secondary">
                              Host Plus
                            </h4>
                            <span class="text-[11px] opacity-70">Prices &amp; Member Discounts</span>
                          </div>
                          <div class="grid grid-cols-2 gap-3">
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Monthly (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().hostPlusMonthlyPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    hostPlusMonthlyPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Annual (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().hostPlusAnnualPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    hostPlusAnnualPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-base-200">
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Listing boost discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().hostPlusFeaturedDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    hostPlusFeaturedDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Website ads discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().hostPlusAdDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    hostPlusAdDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-[11px] font-semibold mb-1">
                                Booking fee discount (%)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-xs bg-base-100"
                                value={pricingDraft().hostPlusBookingFeeDiscountPercent}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    hostPlusBookingFeeDiscountPercent: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                        </div>

                        {/* Standalone Ad-Free Browsing Sub-Card */}
                        <div class="rounded-box bg-base-100 border border-accent/40 p-3.5 space-y-3 md:col-span-2">
                          <div class="flex items-center justify-between gap-2">
                            <h4 class="font-bold text-xs uppercase tracking-wide text-accent">
                              Ad-Free Browsing (Standalone Subscription)
                            </h4>
                            <span class="text-[11px] opacity-70">
                              Separate from Guest Plus &amp; Host Plus — hides all site &amp; Google ads
                            </span>
                          </div>
                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Monthly (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().adFreeMonthlyPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    adFreeMonthlyPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs font-semibold mb-1">
                                Annual (USD)
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                required
                                class="input input-bordered input-sm bg-base-100"
                                value={pricingDraft().adFreeAnnualPrice}
                                onInput={(e) =>
                                  setPricingDraft((draft) => ({
                                    ...draft,
                                    adFreeAnnualPrice: e.currentTarget.value,
                                  }))
                                }
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Group 3: Host Listing Boosts */}
                    <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-3">
                      <div>
                        <h3 class="font-bold text-sm">Host Listing Boosts</h3>
                        <p class="text-xs opacity-75">
                          Optional monthly subscription per property that pins a host&apos;s listing
                          into the highlighted Featured section at the top of search results.
                        </p>
                      </div>
                      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Featured Property placement (USD/month)
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            class="input input-bordered input-sm bg-base-100"
                            value={pricingDraft().featuredPropertyMonthlyPrice}
                            onInput={(e) =>
                              setPricingDraft((draft) => ({
                                ...draft,
                                featuredPropertyMonthlyPrice: e.currentTarget.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                    </div>

                    {/* Group 4: Self-Serve Ad Manager */}
                    <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-3">
                      <div>
                        <h3 class="font-bold text-sm">
                          Self-Serve Ad Manager (Daily Banner Rates)
                        </h3>
                        <p class="text-xs opacity-75">
                          Per-day rates for paid banner campaigns purchased by hosts or local
                          advertisers. Paid campaigns lead each ad carousel ahead of 3rd-party
                          Google AdSense ads.
                        </p>
                      </div>
                      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Home Hero ad (USD/day)
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            class="input input-bordered input-sm bg-base-100"
                            value={pricingDraft().adHomeHeroDailyPrice}
                            onInput={(e) =>
                              setPricingDraft((draft) => ({
                                ...draft,
                                adHomeHeroDailyPrice: e.currentTarget.value,
                              }))
                            }
                          />
                        </label>
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Search Top ad (USD/day)
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            class="input input-bordered input-sm bg-base-100"
                            value={pricingDraft().adSearchTopDailyPrice}
                            onInput={(e) =>
                              setPricingDraft((draft) => ({
                                ...draft,
                                adSearchTopDailyPrice: e.currentTarget.value,
                              }))
                            }
                          />
                        </label>
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Listing Sidebar ad (USD/day)
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            class="input input-bordered input-sm bg-base-100"
                            value={pricingDraft().adListingSidebarDailyPrice}
                            onInput={(e) =>
                              setPricingDraft((draft) => ({
                                ...draft,
                                adListingSidebarDailyPrice: e.currentTarget.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p class="text-xs opacity-70">
                      Updates apply to newly started checkouts. Existing subscriptions and already-created bookings keep their current amounts.
                    </p>
                    <button
                      type="submit"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("pricing") ? "btn-success" : "btn-primary"}`}
                      disabled={savingPricing()}
                    >
                      <ActionLabel
                        pending={savingPricing()}
                        done={actionFb.isDone("pricing")}
                        idle="Save Pricing"
                        pendingText="Saving..."
                        doneText="Saved!"
                      />
                    </button>
                  </div>
                </Show>
              </form>
            </section>
            </Show>

            <Show when={activeTab() === "discounts"}>
              <AdminDiscountsAndGroupsSection getIdToken={getIdToken} />
            </Show>

            <Show when={activeTab() === "policies"}>
            <section class="space-y-3">
              <h2 class="text-lg font-bold">Cancellation Policy Terms</h2>
              <form
                onSubmit={handleSaveCancellationPolicies}
                class="space-y-4"
              >
                <Show
                  when={cancellationPolicyDraft()}
                  fallback={<div class="skeleton h-64 w-full rounded-box" />}
                >
                  <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <For each={CANCELLATION_POLICY_TIERS}>
                      {(tier) => {
                        const draft = () => cancellationPolicyDraft()?.[tier];
                        return (
                          <section class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3">
                            <h3 class="font-bold">{tier.charAt(0) + tier.slice(1).toLowerCase()}</h3>
                            <label class="form-control">
                              <span class="label-text text-xs mb-1">Full-refund cutoff (hours before check-in)</span>
                              <input
                                type="number"
                                min="1"
                                max="8760"
                                step="1"
                                required
                                class="input input-bordered input-sm"
                                value={draft()?.fullRefundHoursBeforeCheckIn ?? ""}
                                onInput={(e) =>
                                  updateCancellationPolicyField(
                                    tier,
                                    "fullRefundHoursBeforeCheckIn",
                                    e.currentTarget.value
                                  )
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs mb-1">Partial-refund window starts (hours before check-in)</span>
                              <input
                                type="number"
                                min="0"
                                max="8759"
                                step="1"
                                required
                                class="input input-bordered input-sm"
                                value={draft()?.partialRefundMinimumHoursBeforeCheckIn ?? ""}
                                onInput={(e) =>
                                  updateCancellationPolicyField(
                                    tier,
                                    "partialRefundMinimumHoursBeforeCheckIn",
                                    e.currentTarget.value
                                  )
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs mb-1">Accommodation refund in partial window (%)</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-sm"
                                value={draft()?.partialAccommodationRefundPercent ?? ""}
                                onInput={(e) =>
                                  updateCancellationPolicyField(
                                    tier,
                                    "partialAccommodationRefundPercent",
                                    e.currentTarget.value
                                  )
                                }
                              />
                            </label>
                            <label class="form-control">
                              <span class="label-text text-xs mb-1">Cleaning refund in partial window (%)</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                required
                                class="input input-bordered input-sm"
                                value={draft()?.partialCleaningRefundPercent ?? ""}
                                onInput={(e) =>
                                  updateCancellationPolicyField(
                                    tier,
                                    "partialCleaningRefundPercent",
                                    e.currentTarget.value
                                  )
                                }
                              />
                            </label>
                            <label class="label cursor-pointer justify-start gap-2">
                              <input
                                type="checkbox"
                                class="checkbox checkbox-sm"
                                checked={draft()?.serviceFeeRefundOnFull ?? false}
                                onChange={(e) =>
                                  updateCancellationPolicyField(
                                    tier,
                                    "serviceFeeRefundOnFull",
                                    e.currentTarget.checked
                                  )
                                }
                              />
                              <span class="label-text text-xs">Refund platform fee on full-refund cancellations</span>
                            </label>
                            <Show when={tier === "STRICT"}>
                              <div class="border-t border-base-300 pt-3 space-y-3">
                                <label class="form-control">
                                  <span class="label-text text-xs mb-1">Booking grace period (hours after booking)</span>
                                  <input
                                    type="number"
                                    min="0"
                                    max="168"
                                    step="1"
                                    required
                                    class="input input-bordered input-sm"
                                    value={draft()?.bookingGracePeriodHours ?? ""}
                                    onInput={(e) =>
                                      updateCancellationPolicyField(
                                        tier,
                                        "bookingGracePeriodHours",
                                        e.currentTarget.value
                                      )
                                    }
                                  />
                                </label>
                                <label class="form-control">
                                  <span class="label-text text-xs mb-1">Minimum time to check-in for grace period (hours)</span>
                                  <input
                                    type="number"
                                    min="0"
                                    max="8760"
                                    step="1"
                                    required
                                    class="input input-bordered input-sm"
                                    value={draft()?.bookingGraceMinimumHoursBeforeCheckIn ?? ""}
                                    onInput={(e) =>
                                      updateCancellationPolicyField(
                                        tier,
                                        "bookingGraceMinimumHoursBeforeCheckIn",
                                        e.currentTarget.value
                                      )
                                    }
                                  />
                                </label>
                              </div>
                            </Show>
                          </section>
                        );
                      }}
                    </For>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <p class="text-xs opacity-70">
                      Policy terms are snapshotted for each booking. Security deposits are not collected by the platform; any deposit collected separately is always 100% refundable.
                    </p>
                    <button
                      type="submit"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("cancellation") ? "btn-success" : "btn-primary"}`}
                      disabled={savingCancellationPolicies()}
                    >
                      <ActionLabel
                        pending={savingCancellationPolicies()}
                        done={actionFb.isDone("cancellation")}
                        idle="Save Cancellation Terms"
                        pendingText="Saving..."
                        doneText="Saved!"
                      />
                    </button>
                  </div>
                </Show>
              </form>
            </section>
            </Show>

            {/* ============================================================= */}
            {/* SECTION 1: PENDING AD CAMPAIGN MODERATION QUEUE               */}
            {/* ============================================================= */}
            <Show when={activeTab() === "ads"}>
            <section class="space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <Megaphone class="w-5 h-5 text-primary" /> Ad Moderation Queue (
                  {pendingAds().length} Pending)
                </h2>
              </div>

              <Show
                when={!fetching()}
                fallback={<div class="skeleton h-40 w-full rounded-box" />}
              >
                <Show
                  when={pendingAds().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      No paid ad campaigns currently awaiting moderation review.
                    </div>
                  }
                >
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <For each={pendingAds()}>
                      {(ad) => (
                        <div class="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
                          <figure class="h-40 bg-base-200 relative">
                            <img
                              src={ad.imageUrl}
                              alt={ad.title}
                              class="w-full h-full object-cover"
                            />
                            <span class="badge badge-neutral badge-sm absolute top-2 left-2">
                              {ad.placement}
                            </span>
                            <span class="badge badge-success badge-sm absolute top-2 right-2">
                              ${(ad.amountPaidCents / 100).toFixed(2)} Paid
                            </span>
                          </figure>

                          <div class="card-body p-4 space-y-2">
                            <div>
                              <h3 class="font-bold text-base">{ad.title}</h3>
                              <p class="text-xs opacity-70">
                                Advertiser: {ad.advertiserEmail ?? "Unknown"}
                              </p>
                            </div>

                            <a
                              href={ad.targetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              class="link link-primary text-xs flex items-center gap-1 truncate"
                            >
                              <ExternalLink class="w-3.5 h-3.5 shrink-0" />
                              {ad.targetUrl}
                            </a>

                            <div class="flex items-center justify-end gap-2 pt-2 border-t border-base-200">
                              <button
                                type="button"
                                class="btn btn-error btn-outline btn-xs gap-1"
                                disabled={moderatingId() === ad.id}
                                onClick={() => void handleModerateAd(ad.id, "REJECT")}
                              >
                                <X class="w-3.5 h-3.5" /> Reject
                              </button>
                              <button
                                type="button"
                                class="btn btn-success btn-xs gap-1"
                                disabled={moderatingId() === ad.id}
                                onClick={() => void handleModerateAd(ad.id, "APPROVE")}
                              >
                                <Check class="w-3.5 h-3.5" /> Approve & Go Live
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </Show>
            </section>
            </Show>

            {/* ============================================================= */}
            {/* SECTION 2: AI RAG KNOWLEDGE BASE (ai_knowledge_docs)          */}
            {/* ============================================================= */}
            <Show when={activeTab() === "knowledge"}>
            <section class="grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* Left 2 Columns: Add / Embed New Knowledge Document */}
              <form
                onSubmit={handleCreateDoc}
                class="lg:col-span-2 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4 h-fit"
              >
                <div class="flex items-center justify-between">
                  <h2 class="font-bold text-base flex items-center gap-2">
                    <Sparkles class="w-4 h-4 text-primary" /> Add RAG Knowledge Doc
                  </h2>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    disabled={seedingDefaults()}
                    onClick={() => void handleSeedDefaultDocs()}
                  >
                    {seedingDefaults() ? "Seeding..." : "Seed Defaults"}
                  </button>
                </div>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Category</span>
                  <select
                    class="select select-bordered select-sm w-full"
                    value={docCategory()}
                    onChange={(e) => setDocCategory(e.currentTarget.value as KnowledgeCategory)}
                  >
                    <option value="GUEST_FAQ">Guest FAQ</option>
                    <option value="HOST_GUIDE">Host Guide</option>
                    <option value="POLICIES">Booking & Fee Policies</option>
                    <option value="VERIFICATION">Verification & Trust</option>
                    <option value="BILLING_ADS">Subscriptions & Ads</option>
                  </select>
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Document Title</span>
                  <input
                    type="text"
                    placeholder="e.g. Cancellation & Security Deposit Policy"
                    class="input input-bordered input-sm w-full"
                    value={docTitle()}
                    onInput={(e) => setDocTitle(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Content (Embedded via Vertex AI text-embedding)
                  </span>
                  <textarea
                    rows={6}
                    placeholder="Write clear, factual platform rules and instructions for the AI assistant to retrieve..."
                    class="textarea textarea-bordered text-xs w-full"
                    value={docContent()}
                    onInput={(e) => setDocContent(e.currentTarget.value)}
                    required
                  />
                </label>

                <button
                  type="submit"
                  class={`btn btn-sm w-full gap-1.5 ${actionFb.isDone("doc") ? "btn-success" : "btn-primary"}`}
                  disabled={savingDoc()}
                >
                  <ActionLabel
                    pending={savingDoc()}
                    done={actionFb.isDone("doc")}
                    idle="Embed & Save Document"
                    pendingText="Generating Embedding..."
                    doneText="Saved!"
                    idleIcon={<PlusCircle class="w-4 h-4" />}
                  />
                </button>
              </form>

              {/* Right 3 Columns: Indexed pgvector Documents List */}
              <div class="lg:col-span-3 space-y-3">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <BookOpen class="w-4 h-4 text-primary" /> Indexed RAG Knowledge Base (
                  {knowledgeDocs().length})
                </h2>

                <Show
                  when={!fetching()}
                  fallback={<div class="skeleton h-64 w-full rounded-box" />}
                >
                  <Show
                    when={knowledgeDocs().length > 0}
                    fallback={
                      <div class="card bg-base-200 p-8 text-center space-y-2">
                        <p class="text-sm font-semibold">Knowledge base is currently empty</p>
                        <p class="text-xs opacity-75">
                          Click "Seed Defaults" on the left to populate core verification, pricing,
                          and subscription docs for the AI assistant.
                        </p>
                      </div>
                    }
                  >
                    <div class="space-y-3">
                      <For each={knowledgeDocs()}>
                        {(doc) => (
                          <div class="card bg-base-100 border border-base-300 p-4 space-y-1.5">
                            <div class="flex items-start justify-between gap-2">
                              <div>
                                <span class="badge badge-outline badge-xs mb-1">
                                  {doc.category}
                                </span>
                                <h3 class="font-bold text-sm">{doc.title}</h3>
                              </div>
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs text-error"
                                title="Delete document"
                                onClick={() => void handleDeleteDoc(doc.id)}
                              >
                                <Trash2 class="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p class="text-xs opacity-80 whitespace-pre-line">{doc.content}</p>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                </Show>
              </div>
            </section>
            </Show>

            {/* TEST-ONLY: AIRBNB / VRBO BOOKING SIMULATOR (HIDDEN IN PRODUCTION) */}
            <Show when={activeTab() === "tools" && mockCalendarTargets().length > 0}>
              <section class="space-y-3">
                <h2 class="text-lg font-bold">
                  Test Tools: External Calendar Conflict Simulator
                </h2>
                <div class="max-w-xl">
                  <MockExternalBookingSimulator
                    properties={mockCalendarTargets()}
                    onUpdated={loadAdminData}
                  />
                </div>
              </section>
            </Show>
          </div>
        </Show>
      </Show>
    </main>
  );
}