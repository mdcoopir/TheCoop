import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import { For, Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  Building2,
  CreditCard,
  CalendarDays,
  CalendarOff,
  ImagePlus,
  Megaphone,
  ExternalLink,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Star,
  Compass,
  RefreshCw,
  Copy,
  Sparkles,
  Pencil,
  Trash2,
  RotateCcw,
  DollarSign,
} from "@lucide/solid";
import HostDashboardTabs, {
  type HostDashboardTabKey,
} from "~/components/dashboard/HostDashboardTabs";
import HostCalendarPanel from "~/components/dashboard/HostCalendarPanel";
import HostChangeRequestsCard, {
  type HostBookingChangeRequest,
} from "~/components/dashboard/HostChangeRequestsCard";
import HostFinancialsPanel from "~/components/dashboard/HostFinancialsPanel";
import SelfServeAdsPanel from "~/components/dashboard/SelfServeAdsPanel";
import OwnerRezIntegrationPanel from "~/components/dashboard/OwnerRezIntegrationPanel";
import { MessagesPanel } from "~/routes/messages/index";
import { useAuth } from "~/lib/auth-context";
import {
  describeCancellationPolicy,
  loadCancellationPolicySettings,
  type CancellationPolicySettings,
} from "~/lib/cancellation-policies";
import { formatUsd, loadPlatformPricing, type PlatformPricing } from "~/lib/platform-pricing";
import VacationExperiencePicker from "~/components/experiences/VacationExperiencePicker";
import MockExternalBookingSimulator, {
  type MockBookingRange,
} from "~/components/properties/MockExternalBookingSimulator";
import HostDefaultPricingCard from "~/components/properties/HostDefaultPricingCard";
import HostDefaultCancellationPolicyCard from "~/components/properties/HostDefaultCancellationPolicyCard";
import PropertyJournalHighlightsPanel from "~/components/properties/PropertyJournalHighlightsPanel";
import HostPricingStrategyPanel from "~/components/properties/HostPricingStrategyPanel";
import PlusSavingsPromo from "~/components/membership/PlusSavingsPromo";
import {
  MAX_VACATION_EXPERIENCES,
  fetchPropertyExperienceSuggestions,
  loadVacationExperiencesCatalog,
  type PublicVacationExperience,
  type SuggestedPropertyExperience,
} from "~/lib/vacation-experiences";

interface ConnectStatus {
  connected: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

interface HostProperty {
  id: string;
  title: string;
  propertyType: string;
  city: string;
  stateProvince: string;
  maxGuests: number;
  baseNightlyRateCents: number;
  cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT";
  amenities?: string[];
  vacationExperiences?: string[];
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  archivedAt?: string | null;
  deleteAfter?: string | null;
  coverPhotoUrl: string | null;
  featuredUntil?: string | null;
  isFeatured?: boolean;
  airbnbIcalUrl?: string | null;
  vrboIcalUrl?: string | null;
  managementMode?: "VMP" | "OWNERREZ";
  ownerrezPropertyId?: string | null;
  pricingSource?: "VMP" | "OWNERREZ" | "PRICELABS";
  icalExportToken?: string | null;
  externalCalendarSyncedAt?: string | null;
  mockAirbnbBookings?: MockBookingRange[];
  mockVrboBookings?: MockBookingRange[];
  selectedHighlightCount?: number;
}

function formatFeaturedMonthlyLabel(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}/mo` : `$${dollars.toFixed(2)}/mo`;
}

function formatShortDate(iso: string | null | undefined): string {
  return formatUsDate(iso);
}

function resolveInitialTab(
  explicit?: HostDashboardTabKey,
  queryTab?: string | string[]
): HostDashboardTabKey {
  if (explicit) return explicit;
  const raw = typeof queryTab === "string" ? queryTab : "";
  if (
    raw === "calendar" ||
    raw === "financials" ||
    raw === "messages" ||
    raw === "ads" ||
    raw === "integrations" ||
    raw === "overview"
  ) {
    return raw;
  }
  return "overview";
}

export function HostDashboardView(props: { initialTab?: HostDashboardTabKey }) {
  const { user, getIdToken } = useAuth();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = createSignal<HostDashboardTabKey>(
    resolveInitialTab(props.initialTab, searchParams.tab)
  );

  const handleSelectTab = (tab: HostDashboardTabKey) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const nextUrl =
        tab === "calendar"
          ? "/dashboard/calendar"
          : tab === "financials"
            ? "/dashboard/financials"
            : tab === "ads"
              ? "/dashboard/ads"
              : tab === "messages"
                ? "/dashboard?tab=messages"
                : tab === "integrations"
                  ? "/dashboard?tab=integrations"
                  : "/dashboard";
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
    }
  };

  const pageTitle = () => {
    switch (activeTab()) {
      case "calendar":
        return "Calendar | Host Dashboard | Vacation Marketplace";
      case "financials":
        return "Earnings & Taxes | Host Dashboard | Vacation Marketplace";
      case "messages":
        return "Inbox & Auto-Messages | Host Dashboard | Vacation Marketplace";
      case "ads":
        return "Ad Manager | Host Dashboard | Vacation Marketplace";
      case "integrations":
        return "PMS & OwnerRez | Host Dashboard | Vacation Marketplace";
      default:
        return "Host Dashboard | Vacation Marketplace";
    }
  };

  const [connectStatus, setConnectStatus] = createSignal<ConnectStatus | null>(null);
  const [listings, setListings] = createSignal<HostProperty[]>([]);
  const [changeRequests, setChangeRequests] = createSignal<HostBookingChangeRequest[]>([]);
  const [respondingChangeRequestId, setRespondingChangeRequestId] = createSignal<string | null>(
    null
  );
  const [mockCalendarEnabled, setMockCalendarEnabled] = createSignal(false);
  const [platformPricing, setPlatformPricing] = createSignal<PlatformPricing | null>(null);
  const [cancellationPolicySettings, setCancellationPolicySettings] =
    createSignal<CancellationPolicySettings | null>(null);
  const [cancellationPolicySettingsError, setCancellationPolicySettingsError] =
    createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Quick Manual Date Block State
  const [blockPropertyId, setBlockPropertyId] = createSignal("");
  const [blockStart, setBlockStart] = createSignal("");
  const [blockEnd, setBlockEnd] = createSignal("");
  const [blockReason, setBlockReason] = createSignal<"OWNER_BLOCK" | "MAINTENANCE">("OWNER_BLOCK");
  const [blocking, setBlocking] = createSignal(false);

  // Photo Upload & Featured Checkout State
  const [uploadingForId, setUploadingForId] = createSignal<string | null>(null);
  const [featuringForId, setFeaturingForId] = createSignal<string | null>(null);

  // Vacation Experiences Editor State
  const [experienceCatalog, setExperienceCatalog] = createSignal<PublicVacationExperience[]>([]);
  const [editingExperiencesId, setEditingExperiencesId] = createSignal<string | null>(null);
  const [experienceDraft, setExperienceDraft] = createSignal<string[]>([]);
  const [propertySuggestions, setPropertySuggestions] = createSignal<SuggestedPropertyExperience[]>([]);
  const [savingExperiences, setSavingExperiences] = createSignal(false);

  // External Calendar Sync (Airbnb / Vrbo iCal) State
  const [editingCalendarSyncId, setEditingCalendarSyncId] = createSignal<string | null>(null);
  const [airbnbIcalDraft, setAirbnbIcalDraft] = createSignal("");
  const [vrboIcalDraft, setVrboIcalDraft] = createSignal("");
  const [savingCalendarSync, setSavingCalendarSync] = createSignal(false);
  const [syncingCalendarId, setSyncingCalendarId] = createSignal<string | null>(null);
  const actionFb = createActionFeedback();

  // Host Plus: AI Trip Journal Highlights & Pricing Strategy Panel State
  const [editingHighlightsId, setEditingHighlightsId] = createSignal<string | null>(null);
  const [editingPricingId, setEditingPricingId] = createSignal<string | null>(null);
  const [calendarPropertyId, setCalendarPropertyId] = createSignal<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = createSignal<string | null>(null);
  const [removingId, setRemovingId] = createSignal<string | null>(null);
  const [restoringId, setRestoringId] = createSignal<string | null>(null);

  const activeListings = () => listings().filter((p) => p.status !== "ARCHIVED");
  const archivedListings = () => listings().filter((p) => p.status === "ARCHIVED");

  const handleRemoveProperty = async (propertyId: string) => {
    setRemovingId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        property?: {
          id: string;
          status: "ARCHIVED";
          archivedAt: string;
          deleteAfter: string;
        };
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.property) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to remove property right now.",
        });
        return;
      }

      const archived = data.property;
      setListings((prev) =>
        prev.map((p) =>
          p.id === propertyId
            ? {
                ...p,
                status: "ARCHIVED",
                archivedAt: archived.archivedAt,
                deleteAfter: archived.deleteAfter,
                isFeatured: false,
                featuredUntil: null,
              }
            : p
        )
      );
      setConfirmRemoveId(null);
      if (editingHighlightsId() === propertyId) setEditingHighlightsId(null);
      if (editingExperiencesId() === propertyId) setEditingExperiencesId(null);
      if (editingCalendarSyncId() === propertyId) setEditingCalendarSyncId(null);
      setFeedback({
        type: "success",
        text:
          data.message ||
          "Property removed and archived for 3 years before automatic permanent deletion.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error removing property." });
    } finally {
      setRemovingId(null);
    }
  };

  const handleRestoreProperty = async (propertyId: string) => {
    setRestoringId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: "DRAFT" }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to restore property.",
        });
        return;
      }
      setListings((prev) =>
        prev.map((p) =>
          p.id === propertyId
            ? { ...p, status: "DRAFT", archivedAt: null, deleteAfter: null }
            : p
        )
      );
      setFeedback({
        type: "success",
        text: "Property restored to Draft. You can review and publish it anytime.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error restoring property." });
    } finally {
      setRestoringId(null);
    }
  };
  const isHostPlus = () => {
    const u = user();
    if (!u) return false;
    if (typeof u.hasHostPlus === "boolean") return u.hasHostPlus;
    if (u.tier !== "PREMIUM") return false;
    if (!u.premiumExpiresAt) return true;
    const expiryMs = new Date(u.premiumExpiresAt).getTime();
    return Number.isNaN(expiryMs) || expiryMs > Date.now();
  };

  const [highlightsAnchorEl, setHighlightsAnchorEl] = createSignal<HTMLElement | null>(null);

  const toggleHighlightsPanel = (propertyId: string, anchorEl?: HTMLElement | null) => {
    if (editingHighlightsId() === propertyId) {
      setEditingHighlightsId(null);
      setHighlightsAnchorEl(null);
      return;
    }
    setEditingExperiencesId(null);
    setEditingCalendarSyncId(null);
    setEditingPricingId(null);
    setHighlightsAnchorEl(anchorEl ?? null);
    setEditingHighlightsId(propertyId);
  };

  const togglePricingPanel = (propertyId: string) => {
    if (editingPricingId() === propertyId) {
      setEditingPricingId(null);
      return;
    }
    setEditingExperiencesId(null);
    setEditingCalendarSyncId(null);
    setEditingHighlightsId(null);
    setEditingPricingId(propertyId);
  };

  const featuredMonthlyPriceCents = () =>
    platformPricing()?.featuredPropertyMonthlyPriceCents ?? 1900;

  const hostPlusFeaturedDiscount = () =>
    platformPricing()?.hostPlusFeaturedDiscountPercent ?? 10;

  const hostPlusAdDiscount = () =>
    platformPricing()?.hostPlusAdDiscountPercent ?? 10;

  const currentFeaturedDiscountApplied = () =>
    platformPricing()?.appliedDiscounts?.featuredPropertyDiscountPercent ?? 0;

  const showHostPlusBoostPromo = () =>
    !isHostPlus() &&
    hostPlusFeaturedDiscount() > 0 &&
    currentFeaturedDiscountApplied() < hostPlusFeaturedDiscount();

  createEffect(
    () => ({
      featured: searchParams.featured,
      draftPhotoWarning: searchParams.draftPhotoWarning,
    }),
    ({ featured, draftPhotoWarning }) => {
      if (featured === "success") {
        setFeedback({
          type: "success",
          text: "Featured placement checkout completed! Your property will appear in the Featured Properties section at the top of search results.",
        });
      } else if (featured === "cancelled") {
        setFeedback({
          type: "error",
          text: "Featured placement checkout was cancelled. No charge was made.",
        });
      } else if (draftPhotoWarning === "1") {
        setFeedback({
          type: "error",
          text: "Your property draft was saved, but one or more photos could not be uploaded. You can upload them now using the Add Photo button below.",
        });
      }
    }
  );

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      void loadCancellationPolicySettings()
        .then(setCancellationPolicySettings)
        .catch(() =>
          setCancellationPolicySettingsError("Unable to load current cancellation terms.")
        );
      void (async () => {
        try {
          const token = userId ? await getIdToken().catch(() => null) : null;
          const next = await loadPlatformPricing(token);
          setPlatformPricing(next);
        } catch {
          // Fallback to default $19/mo label if pricing endpoint is unavailable
        }
      })();
      void loadVacationExperiencesCatalog()
        .then(setExperienceCatalog)
        .catch(() => {
          // Ignore catalog load errors
        });
    }
  );

  const cancellationPolicyDescription = (policyTier: HostProperty["cancellationPolicy"]) => {
    const settings = cancellationPolicySettings();
    return settings
      ? describeCancellationPolicy(policyTier, settings[policyTier])
      : cancellationPolicySettingsError() ?? "Loading cancellation terms...";
  };

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      const headers = { Authorization: `Bearer ${token}` };

      const [connectRes, propsRes, changeReqRes] = await Promise.all([
        fetch(`${getApiBaseUrl()}/api/connect/status`, { headers }),
        fetch(`${getApiBaseUrl()}/api/properties/mine`, { headers }),
        fetch(`${getApiBaseUrl()}/api/bookings/change-requests/host`, { headers }),
      ]);

      if (connectRes.ok) {
        setConnectStatus((await connectRes.json()) as ConnectStatus);
      }
      if (changeReqRes.ok) {
        const crData = (await changeReqRes.json()) as {
          changeRequests?: HostBookingChangeRequest[];
        };
        setChangeRequests(crData.changeRequests ?? []);
      }
      if (propsRes.ok) {
        const data = (await propsRes.json()) as {
          properties?: HostProperty[];
          mockCalendarEnabled?: boolean;
        };
        const items = data.properties ?? [];
        setListings(items);
        setMockCalendarEnabled(Boolean(data.mockCalendarEnabled));
        const firstActive = items.find((p) => p.status !== "ARCHIVED");
        if (firstActive && !blockPropertyId()) {
          setBlockPropertyId(firstActive.id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser) {
        void loadDashboardData();
      }
    }
  );

  const pendingChangeRequestsCount = () =>
    changeRequests().filter((r) => r.status === "PENDING").length;

  const handleRespondChangeRequest = async (
    requestId: string,
    decision: "APPROVE" | "DECLINE",
    responseNote: string
  ) => {
    setRespondingChangeRequestId(requestId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/bookings/change-requests/${requestId}/respond`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            decision,
            responseNote: responseNote.trim() || undefined,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        refundAmountCents?: number;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to respond to date change request.",
        });
        return;
      }

      setChangeRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: decision === "APPROVE" ? "APPROVED" : "DECLINED",
                hostResponseNote: responseNote.trim() || null,
                respondedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setFeedback({
        type: "success",
        text:
          decision === "APPROVE"
            ? data.refundAmountCents && data.refundAmountCents > 0
              ? `Date change approved! Calendar updated and a ${formatUsd(data.refundAmountCents)} partial refund was initiated.`
              : "Date change approved and your property calendar has been updated."
            : "Date change request declined. The guest's original reservation remains intact.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error responding to date change request.",
      });
    } finally {
      setRespondingChangeRequestId(null);
    }
  };

  const startStripeOnboarding = async () => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/connect/onboard`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || typeof data.onboardingUrl !== "string") {
        setFeedback({ type: "error", text: data.error || "Unable to start Stripe onboarding." });
        return;
      }
      window.location.href = data.onboardingUrl;
    } catch {
      setFeedback({ type: "error", text: "Network error starting Stripe Connect onboarding." });
    }
  };

  const startFeaturedCheckout = async (propertyId: string) => {
    setFeaturingForId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/featured-property`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ propertyId }),
      });
      const data = (await res.json()) as { checkoutUrl?: string; error?: string };
      if (!res.ok || typeof data.checkoutUrl !== "string") {
        setFeedback({
          type: "error",
          text: data.error || "Unable to start Featured Property checkout.",
        });
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setFeedback({
        type: "error",
        text: "Network error starting Featured Property checkout.",
      });
    } finally {
      setFeaturingForId(null);
    }
  };

  const openExperienceEditor = (prop: HostProperty) => {
    if (editingExperiencesId() === prop.id) {
      setEditingExperiencesId(null);
      return;
    }
    setEditingExperiencesId(prop.id);
    setExperienceDraft([...(prop.vacationExperiences ?? [])]);
    setPropertySuggestions([]);
    void fetchPropertyExperienceSuggestions({
      city: prop.city,
      state: prop.stateProvince,
      propertyType: prop.propertyType,
      amenities: prop.amenities ?? [],
    })
      .then(setPropertySuggestions)
      .catch(() => {
        setPropertySuggestions([]);
      });
  };

  const savePropertyExperiences = async (propertyId: string) => {
    setSavingExperiences(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/experiences`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ vacationExperiences: experienceDraft() }),
      });
      const data = (await res.json()) as {
        property?: { vacationExperiences?: string[] };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to update vacation experiences.",
        });
        return;
      }
      const saved = data.property?.vacationExperiences ?? experienceDraft();
      setListings((prev) =>
        prev.map((p) => (p.id === propertyId ? { ...p, vacationExperiences: saved } : p))
      );
      setEditingExperiencesId(null);
      setFeedback({ type: "success", text: "Vacation experiences updated for your property." });
    } catch {
      setFeedback({ type: "error", text: "Network error saving vacation experiences." });
    } finally {
      setSavingExperiences(false);
    }
  };

  const openCalendarSyncEditor = (prop: HostProperty) => {
    if (editingCalendarSyncId() === prop.id) {
      setEditingCalendarSyncId(null);
      return;
    }
    setEditingCalendarSyncId(prop.id);
    setAirbnbIcalDraft(prop.airbnbIcalUrl ?? "");
    setVrboIcalDraft(prop.vrboIcalUrl ?? "");
  };

  const saveCalendarSync = async (propertyId: string) => {
    setSavingCalendarSync(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/calendar-sync`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          airbnbIcalUrl: airbnbIcalDraft().trim() || null,
          vrboIcalUrl: vrboIcalDraft().trim() || null,
        }),
      });
      const data = (await res.json()) as {
        property?: Partial<HostProperty>;
        sync?: { blocksImported?: number; warnings?: string[] };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to save calendar sync settings.",
        });
        return;
      }
      setListings((prev) =>
        prev.map((p) => (p.id === propertyId ? { ...p, ...data.property } : p))
      );
      const warnings = data.sync?.warnings ?? [];
      if (warnings.length === 0) actionFb.markDone(`saveSync:${propertyId}`);
      setFeedback({
        type: warnings.length > 0 ? "error" : "success",
        text:
          warnings.length > 0
            ? `Saved calendar URLs, with sync warning: ${warnings.join(" ")}`
            : `Calendar sync saved (${data.sync?.blocksImported ?? 0} external block${
                (data.sync?.blocksImported ?? 0) === 1 ? "" : "s"
              } imported).`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving calendar sync settings." });
    } finally {
      setSavingCalendarSync(false);
    }
  };

  const triggerCalendarSyncNow = async (propertyId: string) => {
    setSyncingCalendarId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/calendar-sync`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        sync?: { syncedAt?: string; blocksImported?: number; warnings?: string[] };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to sync external calendars." });
        return;
      }
      if (data.sync?.syncedAt) {
        setListings((prev) =>
          prev.map((p) =>
            p.id === propertyId ? { ...p, externalCalendarSyncedAt: data.sync?.syncedAt ?? null } : p
          )
        );
      }
      const warnings = data.sync?.warnings ?? [];
      if (warnings.length === 0) actionFb.markDone(`syncNow:${propertyId}`);
      setFeedback({
        type: warnings.length > 0 ? "error" : "success",
        text:
          warnings.length > 0
            ? `Sync completed with warning: ${warnings.join(" ")}`
            : `Synced Airbnb/Vrbo calendars (${data.sync?.blocksImported ?? 0} active block${
                (data.sync?.blocksImported ?? 0) === 1 ? "" : "s"
              }).`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error syncing external calendars." });
    } finally {
      setSyncingCalendarId(null);
    }
  };

  const buildVmpIcalExportUrl = (prop: HostProperty) =>
    prop.icalExportToken
      ? `${getApiBaseUrl()}/api/properties/${prop.id}/calendar.ics?token=${encodeURIComponent(
          prop.icalExportToken
        )}`
      : null;

  const copyIcalExportUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({
        type: "success",
        text: "Copied VMP iCal export URL. Paste it into Airbnb & Vrbo calendar import.",
      });
    } catch {
      setFeedback({ type: "error", text: "Unable to copy to clipboard." });
    }
  };

  const togglePropertyStatus = async (
    propertyId: string,
    nextStatus: "ACTIVE" | "PAUSED"
  ) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to update listing status." });
        return;
      }
      setListings((prev) =>
        prev.map((p) => (p.id === propertyId ? { ...p, status: nextStatus } : p))
      );
      setFeedback({ type: "success", text: `Listing is now ${nextStatus}.` });
    } catch {
      setFeedback({ type: "error", text: "Network error updating listing status." });
    }
  };

  const updateCancellationPolicy = async (
    propertyId: string,
    cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT"
  ) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/cancellation-policy`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ cancellationPolicy }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to update cancellation policy." });
        return;
      }
      setListings((prev) =>
        prev.map((p) => (p.id === propertyId ? { ...p, cancellationPolicy } : p))
      );
      setFeedback({ type: "success", text: "Cancellation policy updated." });
    } catch {
      setFeedback({ type: "error", text: "Network error updating cancellation policy." });
    }
  };

  const handlePhotoUpload = async (propertyId: string, file: File) => {
    setUploadingForId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();

      // 1. Request V4 signed URL from Express
      const signRes = await fetch(`${getApiBaseUrl()}/api/uploads/signed-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: "PROPERTY_PHOTO",
          contentType: file.type,
          propertyId,
        }),
      });
      const signData = await signRes.json();
      if (!signRes.ok) {
        setFeedback({ type: "error", text: signData.error || "Failed to get upload URL." });
        return;
      }

      // 2. PUT binary directly to Google Cloud Storage
      const putRes = await fetch(signData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) {
        setFeedback({ type: "error", text: "Direct upload to Google Cloud Storage failed." });
        return;
      }

      // 3. Attach CDN URL to property_photos (mark as cover if listing has no cover yet)
      const targetProp = listings().find((p) => p.id === propertyId);
      const isCover = !targetProp?.coverPhotoUrl;

      const attachRes = await fetch(
        `${getApiBaseUrl()}/api/uploads/property-photos`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            propertyId,
            storageUrl: signData.publicUrl,
            isCover,
          }),
        }
      );

      if (!attachRes.ok) {
        const attachErr = (await attachRes.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: "error",
          text: attachErr.error || "Photo uploaded, but failed to attach to listing.",
        });
        return;
      }

      if (isCover) {
        setListings((prev) =>
          prev.map((p) =>
            p.id === propertyId ? { ...p, coverPhotoUrl: signData.publicUrl } : p
          )
        );
      }
      actionFb.markDone(`photo:${propertyId}`);
      setFeedback({ type: "success", text: "Photo uploaded and attached to listing." });
    } catch {
      setFeedback({ type: "error", text: "Unexpected error during photo upload." });
    } finally {
      setUploadingForId(null);
    }
  };

  const handleManualBlock = async (e: Event) => {
    e.preventDefault();
    if (!blockPropertyId() || !blockStart() || !blockEnd()) return;

    setBlocking(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${blockPropertyId()}/calendar/blocks`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            startDate: blockStart(),
            endDate: blockEnd(),
            reason: blockReason(),
          }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Dates conflict with an existing reservation or block.",
        });
        return;
      }

      setBlockStart("");
      setBlockEnd("");
      setFeedback({ type: "success", text: "Dates blocked on your property calendar." });
    } catch {
      setFeedback({ type: "error", text: "Network error blocking dates." });
    } finally {
      setBlocking(false);
    }
  };

  return (
    <main class="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <Title>{pageTitle()}</Title>

      {/* Persistent Host Dashboard Header & In-Page Tabs */}
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 class="text-2xl font-bold flex items-center gap-2">
              <Building2 class="w-6 h-6 text-primary" /> Host Dashboard
            </h1>
            <p class="text-sm opacity-75">
              Manage your listings, OwnerRez &amp; PriceLabs sync, earnings &amp; taxes, guest
              messaging, and ad campaigns.
            </p>
          </div>

          <a href="/properties/new" class="btn btn-primary btn-sm">
            + New Listing
          </a>
        </div>

        <HostDashboardTabs
          active={activeTab()}
          onSelect={handleSelectTab}
          pendingChangeRequestsCount={pendingChangeRequestsCount()}
        />
      </div>

      {/* Tab 1: Overview & Listings */}
      <Show when={activeTab() === "overview"}>
      {/* Feedback Alert */}
      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      {/* Stripe Connect Payout Status Card */}
      <Show when={!loading()}>
        <Show
          when={connectStatus()?.payoutsEnabled}
          fallback={
            <div class="alert alert-warning shadow-sm flex flex-wrap justify-between gap-4">
              <div class="flex items-start gap-3">
                <AlertTriangle class="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <h3 class="font-bold text-sm">Stripe Connect Payout Setup Required</h3>
                  <p class="text-xs opacity-90">
                    Connect your bank account via Stripe before switching any listing from DRAFT to
                    ACTIVE.
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-sm btn-neutral gap-1.5"
                onClick={startStripeOnboarding}
              >
                <CreditCard class="w-4 h-4" /> Complete Payout Setup
              </button>
            </div>
          }
        >
          <div class="card bg-base-100 border border-base-300 p-4 flex flex-row items-center justify-between">
            <div class="flex items-center gap-2.5 text-sm">
              <CheckCircle2 class="w-5 h-5 text-success" />
              <span>
                <strong>Stripe Payouts Active:</strong> Automated rental payouts are enabled for
                your account.
              </span>
            </div>
            <span class="badge badge-success badge-sm">Connected</span>
          </div>
        </Show>
      </Show>

      {/* Guest Date-Change Requests Pending Host Approval */}
      <Show when={!loading()}>
        <HostChangeRequestsCard
          requests={changeRequests()}
          respondingId={respondingChangeRequestId()}
          onRespond={handleRespondChangeRequest}
        />
      </Show>

      {/* Host Account-Wide Default Pricing Strategy & Cancellation Policy */}
      <Show when={user()}>
        <div class="space-y-3">
          <HostDefaultPricingCard getIdToken={getIdToken} isHostPlus={isHostPlus()} />
          <HostDefaultCancellationPolicyCard getIdToken={getIdToken} />
        </div>
      </Show>

      {/* Two-Column Layout: Listings Portfolio + Quick Calendar Blocker */}
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Properties List */}
        <div class="lg:col-span-2 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-lg font-bold">Your Properties ({activeListings().length})</h2>
            <Show when={activeListings().some((p) => p.status === "DRAFT")}>
              {(() => {
                const draftCount = () =>
                  activeListings().filter((p) => p.status === "DRAFT").length;
                return (
                  <span class="badge badge-warning gap-1 font-semibold text-xs">
                    <AlertTriangle class="w-3.5 h-3.5" />
                    {draftCount()} {draftCount() === 1 ? "Draft" : "Drafts"} (Not Listed Yet)
                  </span>
                );
              })()}
            </Show>
          </div>

          <Show when={showHostPlusBoostPromo()}>
            {(() => {
              const savedPerMonthCents = () =>
                Math.round((featuredMonthlyPriceCents() * hostPlusFeaturedDiscount()) / 100);
              return (
                <PlusSavingsPromo
                  plan="HOST_PLUS"
                  compact
                  returnTo="/dashboard"
                  headline={`Save ${formatUsd(savedPerMonthCents())}/mo (${hostPlusFeaturedDiscount()}% off) on Host Listing Boosts with Host Plus`}
                  detail={`Host Plus saves you ${hostPlusFeaturedDiscount()}% on every Featured Property placement${
                    hostPlusAdDiscount() > 0 ? ` and ${hostPlusAdDiscount()}% on website ads` : ""
                  }, plus unlocks AI Listing Copy, AI Trip Highlights, and Host AI tools.`}
                />
              );
            })()}
          </Show>

          <Show
            when={!loading()}
            fallback={<div class="skeleton h-48 w-full rounded-box" />}
          >
            <Show
              when={activeListings().length > 0}
              fallback={
                <div class="card bg-base-200 p-8 text-center space-y-2">
                  <p class="font-semibold">You have no active or draft listings.</p>
                  <p class="text-xs opacity-75">
                    Create a property draft and upload photos to start hosting.
                  </p>
                </div>
              }
            >
              <div class="space-y-3">
                <For each={activeListings()}>
                  {(prop) => {
                    const isDraft = () => prop.status === "DRAFT";
                    const isPaused = () => prop.status === "PAUSED";
                    return (
                    <div
                      class={`card card-side shadow-sm overflow-hidden transition ${
                        isDraft()
                          ? "bg-warning/5 border-2 border-dashed border-warning"
                          : "bg-base-100 border border-base-300"
                      }`}
                    >
                      <a
                        href={`/properties/${prop.id}`}
                        title={`View ${prop.title}`}
                        class="relative w-32 sm:w-44 bg-base-200 shrink-0 block overflow-hidden group"
                      >
                        <figure class="w-full h-full">
                          <Show
                            when={prop.coverPhotoUrl}
                            fallback={
                              <div class="w-full h-full flex items-center justify-center text-xs opacity-50 p-2 text-center">
                                No cover photo
                              </div>
                            }
                          >
                            {(url) => (
                              <img
                                src={url()}
                                alt={prop.title}
                                class={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                                  isDraft() ? "opacity-75 grayscale-[25%]" : ""
                                }`}
                              />
                            )}
                          </Show>
                        </figure>
                        <Show when={isDraft()}>
                          <div class="absolute inset-x-0 top-0 bg-warning text-warning-content text-[10px] font-extrabold uppercase tracking-wider text-center py-1 px-1.5 shadow">
                            Draft · Not Listed
                          </div>
                        </Show>
                      </a>

                      <div class="card-body p-4 justify-between">
                        <div class="flex items-start justify-between gap-2">
                          <div>
                            <h3 class="font-bold text-base">
                              <a
                                href={`/properties/${prop.id}`}
                                class="hover:text-primary hover:underline transition-colors"
                              >
                                {prop.title}
                              </a>
                            </h3>
                            <p class="text-xs opacity-70">
                              {prop.city}, {prop.stateProvince} · $
                              {Math.round(prop.baseNightlyRateCents / 100)}/night
                            </p>
                          </div>
                          <div class="flex flex-wrap items-center gap-1.5">
                            <Show when={prop.managementMode === "OWNERREZ"}>
                              <span
                                class="badge badge-secondary badge-sm font-semibold"
                                title="Calendar, rates, and auto-messages defer to OwnerRez"
                              >
                                OwnerRez Managed
                              </span>
                            </Show>
                            <Show when={prop.pricingSource === "PRICELABS"}>
                              <span
                                class="badge badge-info badge-sm font-semibold"
                                title="Daily rates and min-stays sync from PriceLabs"
                              >
                                PriceLabs Synced
                              </span>
                            </Show>
                            <Show when={prop.isFeatured}>
                              <span
                                class="badge badge-warning badge-sm gap-1 font-semibold"
                                title={
                                  prop.featuredUntil
                                    ? `Featured through ${formatShortDate(prop.featuredUntil)}`
                                    : "Featured listing"
                                }
                              >
                                <Star class="w-3 h-3 fill-current" />
                                Featured
                                <Show when={formatShortDate(prop.featuredUntil)}>
                                  {(dateStr) => <> until {dateStr()}</>}
                                </Show>
                              </span>
                            </Show>
                            <span
                              class={`badge badge-sm font-bold ${
                                prop.status === "ACTIVE"
                                  ? "badge-success"
                                  : isDraft()
                                  ? "badge-warning"
                                  : "badge-ghost"
                              }`}
                            >
                              {isDraft()
                                ? "DRAFT · NOT LISTED"
                                : isPaused()
                                ? "PAUSED · HIDDEN"
                                : "LIVE"}
                            </span>
                          </div>
                        </div>

                        <Show when={isDraft()}>
                          <div
                            role="status"
                            class="mt-2 rounded-lg border border-warning bg-warning/15 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                          >
                            <div class="flex items-start gap-2 min-w-0">
                              <AlertTriangle class="w-4 h-4 text-warning shrink-0 mt-0.5" />
                              <div>
                                <p class="font-bold">Draft Mode — Not Visible to Guests</p>
                                <p class="text-[11px] opacity-85">
                                  This property won&apos;t appear in search results or accept
                                  bookings until you publish it live.
                                </p>
                              </div>
                            </div>
                            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                              <a
                                href={`/properties/${prop.id}`}
                                class="btn btn-outline btn-xs gap-1 bg-base-100"
                              >
                                <Eye class="w-3.5 h-3.5" /> Preview &amp; Test
                              </a>
                              <button
                                type="button"
                                class="btn btn-primary btn-xs shrink-0"
                                onClick={() => togglePropertyStatus(prop.id, "ACTIVE")}
                              >
                                Publish Live
                              </button>
                            </div>
                          </div>
                        </Show>

                        <label class="form-control pt-2">
                          <span class="label-text text-xs font-semibold mb-1">Cancellation Policy</span>
                          <select
                            class="select select-bordered select-sm w-full"
                            value={prop.cancellationPolicy}
                            disabled={!cancellationPolicySettings()}
                            onChange={(e) =>
                              void updateCancellationPolicy(
                                prop.id,
                                e.currentTarget.value as "FLEXIBLE" | "MODERATE" | "STRICT"
                              )
                            }
                          >
                            <option value="FLEXIBLE">Flexible</option>
                            <option value="MODERATE">Moderate</option>
                            <option value="STRICT">Strict</option>
                          </select>
                        </label>
                        <p class="text-xs opacity-70">
                          {cancellationPolicyDescription(prop.cancellationPolicy)}
                        </p>

                        <div class="flex flex-wrap items-center gap-2 pt-2">
                          <a
                            href={`/properties/${prop.id}`}
                            class={`btn btn-xs gap-1 ${
                              isDraft() || isPaused()
                                ? "btn-warning btn-outline"
                                : "btn-ghost"
                            }`}
                          >
                            <Show
                              when={isDraft() || isPaused()}
                              fallback={
                                <>
                                  <ExternalLink class="w-3.5 h-3.5" /> View
                                </>
                              }
                            >
                              <Eye class="w-3.5 h-3.5" /> Preview &amp; Test Draft
                            </Show>
                          </a>

                          <a
                            href={`/properties/edit/${prop.id}`}
                            class="btn btn-outline btn-xs gap-1"
                          >
                            <Pencil class="w-3.5 h-3.5" /> Edit
                          </a>

                          {/* Direct GCS Photo Upload Button */}
                          <label class={`btn btn-xs gap-1 cursor-pointer ${actionFb.isDone(`photo:${prop.id}`) ? "btn-success" : "btn-outline"}`}>
                            <ActionLabel
                              pending={uploadingForId() === prop.id}
                              done={actionFb.isDone(`photo:${prop.id}`)}
                              idle="Add Photo"
                              pendingText="Uploading..."
                              doneText="Photo Added!"
                              idleIcon={<ImagePlus class="w-3.5 h-3.5" />}
                            />
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/avif"
                              class="hidden"
                              disabled={uploadingForId() === prop.id}
                              onChange={(e) => {
                                const file = e.currentTarget.files?.[0];
                                if (file) void handlePhotoUpload(prop.id, file);
                                e.currentTarget.value = "";
                              }}
                            />
                          </label>

                          <button
                            type="button"
                            class="btn btn-outline btn-xs gap-1"
                            onClick={() => openExperienceEditor(prop)}
                          >
                            <Compass class="w-3.5 h-3.5" />
                            Experiences ({(prop.vacationExperiences ?? []).length}/
                            {MAX_VACATION_EXPERIENCES})
                          </button>

                          <button
                            type="button"
                            class={`btn btn-xs gap-1 ${
                              editingPricingId() === prop.id
                                ? "btn-primary"
                                : "btn-outline"
                            }`}
                            onClick={() => togglePricingPanel(prop.id)}
                          >
                            <DollarSign class="w-3.5 h-3.5" />
                            Pricing Strategy
                          </button>

                          <button
                            type="button"
                            class="btn btn-outline btn-xs gap-1"
                            onClick={() => {
                              setCalendarPropertyId(prop.id);
                              handleSelectTab("calendar");
                            }}
                          >
                            <CalendarDays class="w-3.5 h-3.5" />
                            Calendar
                          </button>

                          <button
                            type="button"
                            class={`btn btn-xs gap-1 ${
                              prop.airbnbIcalUrl || prop.vrboIcalUrl
                                ? "btn-success btn-outline"
                                : "btn-outline"
                            }`}
                            onClick={() => openCalendarSyncEditor(prop)}
                          >
                            <RefreshCw class="w-3.5 h-3.5" />
                            {prop.airbnbIcalUrl || prop.vrboIcalUrl
                              ? "Calendar Synced"
                              : "Calendar Sync"}
                          </button>

                          <button
                            type="button"
                            class={`btn btn-xs gap-1 ${
                              editingHighlightsId() === prop.id && !isHostPlus()
                                ? "btn-warning ring-2 ring-warning border-warning"
                                : (prop.selectedHighlightCount ?? 0) > 0
                                ? "btn-primary btn-outline"
                                : "btn-outline"
                            }`}
                            onClick={(e) => toggleHighlightsPanel(prop.id, e.currentTarget)}
                          >
                            <Sparkles class="w-3.5 h-3.5" />
                            AI Trip Highlights
                            <Show when={(prop.selectedHighlightCount ?? 0) > 0}>
                              <span>({prop.selectedHighlightCount})</span>
                            </Show>
                            <Show when={!isHostPlus()}>
                              <span class="badge badge-warning badge-xs">Host Plus</span>
                            </Show>
                          </button>

                          <Show when={!prop.isFeatured && prop.status !== "ARCHIVED"}>
                            <button
                              type="button"
                              class="btn btn-warning btn-xs gap-1"
                              disabled={featuringForId() === prop.id}
                              onClick={() => void startFeaturedCheckout(prop.id)}
                            >
                              <Star class="w-3.5 h-3.5" />
                              {featuringForId() === prop.id
                                ? "Redirecting..."
                                : `Feature (${formatFeaturedMonthlyLabel(featuredMonthlyPriceCents())})`}
                            </button>
                          </Show>

                          <Show
                            when={prop.status === "ACTIVE"}
                            fallback={
                              <button
                                type="button"
                                class="btn btn-primary btn-xs"
                                onClick={() => togglePropertyStatus(prop.id, "ACTIVE")}
                              >
                                Publish Live
                              </button>
                            }
                          >
                            <button
                              type="button"
                              class="btn btn-warning btn-outline btn-xs"
                              onClick={() => togglePropertyStatus(prop.id, "PAUSED")}
                            >
                              Pause
                            </button>
                          </Show>

                          <button
                            type="button"
                            class="btn btn-ghost btn-xs text-error gap-1"
                            onClick={() =>
                              setConfirmRemoveId((cur) => (cur === prop.id ? null : prop.id))
                            }
                          >
                            <Trash2 class="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>

                        <Show when={confirmRemoveId() === prop.id}>
                          <div class="mt-3 p-3 rounded-box border border-error/40 bg-error/5 space-y-2">
                            <p class="text-xs font-semibold text-error">
                              Remove &amp; archive &ldquo;{prop.title}&rdquo;?
                            </p>
                            <p class="text-[11px] opacity-80">
                              This removes the property from public search immediately and archives
                              it for <strong>3 years</strong> before permanent automatic deletion.
                              You can restore it to Draft anytime during those 3 years.
                            </p>
                            <div class="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs"
                                onClick={() => setConfirmRemoveId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                class="btn btn-error btn-xs gap-1"
                                disabled={removingId() === prop.id}
                                onClick={() => void handleRemoveProperty(prop.id)}
                              >
                                <Trash2 class="w-3 h-3" />
                                {removingId() === prop.id
                                  ? "Archiving..."
                                  : "Confirm Remove"}
                              </button>
                            </div>
                          </div>
                        </Show>

                        <Show when={editingExperiencesId() === prop.id}>
                          <div class="mt-3 pt-3 border-t border-base-200 space-y-3">
                            <VacationExperiencePicker
                              catalog={experienceCatalog()}
                              selected={experienceDraft()}
                              onChange={setExperienceDraft}
                              maxSelections={MAX_VACATION_EXPERIENCES}
                              suggestions={propertySuggestions()}
                              suggestionsHeading={`Suggested for ${prop.city}, ${prop.stateProvince}`}
                              applySuggestionsLabel="Select Top Suggestions"
                              compact
                            />
                            <div class="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs"
                                onClick={() => setEditingExperiencesId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                class={`btn btn-xs gap-1 ${actionFb.isDone(`exp:${prop.id}`) ? "btn-success" : "btn-primary"}`}
                                disabled={savingExperiences()}
                                onClick={() => void savePropertyExperiences(prop.id)}
                              >
                                <ActionLabel
                                  pending={savingExperiences()}
                                  done={actionFb.isDone(`exp:${prop.id}`)}
                                  idle="Save Experiences"
                                  pendingText="Saving..."
                                  doneText="Saved!"
                                />
                              </button>
                            </div>
                          </div>
                        </Show>

                        <Show when={editingCalendarSyncId() === prop.id}>
                          <div class="mt-3 pt-3 border-t border-base-200 space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                              <span class="text-xs font-bold flex items-center gap-1.5">
                                <RefreshCw class="w-3.5 h-3.5 text-primary" />
                                Two-Way Airbnb & Vrbo iCal Sync
                              </span>
                              <Show when={prop.externalCalendarSyncedAt}>
                                {(ts) => (
                                  <span class="text-[11px] opacity-65">
                                    Last synced: {formatShortDate(ts())}
                                  </span>
                                )}
                              </Show>
                            </div>

                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <label class="form-control">
                                <span class="label-text text-[11px] font-semibold mb-1">
                                  Airbnb iCal URL (.ics)
                                </span>
                                <input
                                  type="text"
                                  placeholder="https://www.airbnb.com/calendar/ical/..."
                                  class="input input-bordered input-xs w-full"
                                  value={airbnbIcalDraft()}
                                  onInput={(e) => setAirbnbIcalDraft(e.currentTarget.value)}
                                />
                              </label>
                              <label class="form-control">
                                <span class="label-text text-[11px] font-semibold mb-1">
                                  Vrbo iCal URL (.ics)
                                </span>
                                <input
                                  type="text"
                                  placeholder="https://www.vrbo.com/icalendar/..."
                                  class="input input-bordered input-xs w-full"
                                  value={vrboIcalDraft()}
                                  onInput={(e) => setVrboIcalDraft(e.currentTarget.value)}
                                />
                              </label>
                            </div>

                            <Show when={buildVmpIcalExportUrl(prop)}>
                              {(exportUrl) => (
                                <div class="rounded-lg bg-base-200 p-2.5 space-y-1">
                                  <span class="text-[11px] font-semibold block">
                                    Export VMP bookings to Airbnb & Vrbo (.ics):
                                  </span>
                                  <div class="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      readonly
                                      value={exportUrl()}
                                      class="input input-bordered input-xs flex-1 font-mono text-[11px]"
                                    />
                                    <button
                                      type="button"
                                      class="btn btn-outline btn-xs gap-1"
                                      onClick={() => void copyIcalExportUrl(exportUrl())}
                                    >
                                      <Copy class="w-3 h-3" /> Copy
                                    </button>
                                  </div>
                                </div>
                              )}
                            </Show>

                            <div class="flex flex-wrap items-center justify-end gap-2">
                              <Show when={prop.airbnbIcalUrl || prop.vrboIcalUrl}>
                                <button
                                  type="button"
                                  class={`btn btn-xs gap-1 ${actionFb.isDone(`syncNow:${prop.id}`) ? "btn-success" : "btn-outline"}`}
                                  disabled={syncingCalendarId() === prop.id}
                                  onClick={() => void triggerCalendarSyncNow(prop.id)}
                                >
                                  <ActionLabel
                                    pending={syncingCalendarId() === prop.id}
                                    done={actionFb.isDone(`syncNow:${prop.id}`)}
                                    idle="Sync Now"
                                    pendingText="Syncing..."
                                    doneText="Synced!"
                                    idleIcon={<RefreshCw class="w-3 h-3" />}
                                  />
                                </button>
                              </Show>
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs"
                                onClick={() => setEditingCalendarSyncId(null)}
                              >
                                Close
                              </button>
                              <button
                                type="button"
                                class={`btn btn-xs gap-1 ${actionFb.isDone(`saveSync:${prop.id}`) ? "btn-success" : "btn-primary"}`}
                                disabled={savingCalendarSync()}
                                onClick={() => void saveCalendarSync(prop.id)}
                              >
                                <ActionLabel
                                  pending={savingCalendarSync()}
                                  done={actionFb.isDone(`saveSync:${prop.id}`)}
                                  idle="Save & Sync"
                                  pendingText="Saving & Syncing..."
                                  doneText="Saved & Synced!"
                                />
                              </button>
                            </div>
                          </div>
                        </Show>

                        <Show when={editingPricingId() === prop.id}>
                          <HostPricingStrategyPanel
                            propertyId={prop.id}
                            propertyTitle={prop.title}
                            isHostPlus={isHostPlus()}
                            getIdToken={getIdToken}
                            onClose={() => setEditingPricingId(null)}
                            onSaved={({ baseNightlyRateCents }) => {
                              setListings((prev) =>
                                prev.map((p) =>
                                  p.id === prop.id ? { ...p, baseNightlyRateCents } : p
                                )
                              );
                            }}
                          />
                        </Show>

                        <Show when={editingHighlightsId() === prop.id}>
                          <PropertyJournalHighlightsPanel
                            propertyId={prop.id}
                            propertyTitle={prop.title}
                            isHostPlus={isHostPlus()}
                            getIdToken={getIdToken}
                            anchorEl={highlightsAnchorEl()}
                            onClose={() => {
                              setEditingHighlightsId(null);
                              setHighlightsAnchorEl(null);
                            }}
                            onSelectionSaved={(count) => {
                              setListings((prev) =>
                                prev.map((p) =>
                                  p.id === prop.id ? { ...p, selectedHighlightCount: count } : p
                                )
                              );
                            }}
                          />
                        </Show>
                      </div>
                    </div>
                    );
                  }}
                </For>
              </div>
            </Show>

            <Show when={archivedListings().length > 0}>
              <div class="pt-4 space-y-3">
                <div>
                  <h3 class="text-base font-bold opacity-85">
                    Archived Properties ({archivedListings().length})
                  </h3>
                  <p class="text-xs opacity-70">
                    Removed properties stay archived for 3 years for record retention, then are
                    permanently deleted automatically.
                  </p>
                </div>
                <div class="space-y-2.5">
                  <For each={archivedListings()}>
                    {(prop) => (
                      <div class="card bg-base-200/70 border border-base-300 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div class="space-y-0.5">
                          <div class="flex items-center gap-2">
                            <span class="font-bold text-sm">{prop.title}</span>
                            <span class="badge badge-ghost badge-xs">ARCHIVED</span>
                          </div>
                          <p class="text-xs opacity-75">
                            {prop.city}, {prop.stateProvince}
                            <Show when={prop.archivedAt}>
                              {(dt) => <> &middot; Archived {formatShortDate(dt())}</>}
                            </Show>
                            <Show when={prop.deleteAfter}>
                              {(dt) => (
                                <> &middot; Permanently deletes after {formatShortDate(dt())}</>
                              )}
                            </Show>
                          </p>
                        </div>
                        <button
                          type="button"
                          class="btn btn-outline btn-xs gap-1 shrink-0"
                          disabled={restoringId() === prop.id}
                          onClick={() => void handleRestoreProperty(prop.id)}
                        >
                          <RotateCcw class="w-3.5 h-3.5" />
                          {restoringId() === prop.id ? "Restoring..." : "Restore to Draft"}
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>
          </Show>
        </div>

        {/* Right Column: Manual Calendar Date Blocker & Test Simulator */}
        <div class="space-y-6">
          <form
            onSubmit={handleManualBlock}
            class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
          >
            <h2 class="font-bold text-base flex items-center gap-2">
              <CalendarOff class="w-4 h-4 text-primary" /> Block Personal / Maintenance Dates
            </h2>

            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Property</span>
              <select
                class="select select-bordered select-sm w-full"
                value={blockPropertyId()}
                onChange={(e) => setBlockPropertyId(e.currentTarget.value)}
                required
              >
                <For each={activeListings()}>
                  {(prop) => <option value={prop.id}>{prop.title}</option>}
                </For>
              </select>
            </label>

            <div class="grid grid-cols-2 gap-2">
              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Start Date</span>
                <DateInput
                  size="sm"
                  ariaLabel="Block start date"
                  value={blockStart()}
                  onChange={setBlockStart}
                  required
                />
              </div>

              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">End Date (Checkout)</span>
                <DateInput
                  size="sm"
                  align="right"
                  ariaLabel="Block end date"
                  value={blockEnd()}
                  onChange={setBlockEnd}
                  required
                />
              </div>
            </div>

            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Reason</span>
              <select
                class="select select-bordered select-sm w-full"
                value={blockReason()}
                onChange={(e) =>
                  setBlockReason(
                    e.currentTarget.value === "MAINTENANCE" ? "MAINTENANCE" : "OWNER_BLOCK"
                  )
                }
              >
                <option value="OWNER_BLOCK">Owner Personal Stay</option>
                <option value="MAINTENANCE">Cleaning / Maintenance</option>
              </select>
            </label>

            <button
              type="submit"
              class="btn btn-primary btn-sm w-full"
              disabled={blocking() || listings().length === 0}
            >
              {blocking() ? "Blocking Dates..." : "Block Calendar Dates"}
            </button>
          </form>

          <Show when={mockCalendarEnabled() && listings().length > 0}>
            <MockExternalBookingSimulator
              properties={listings()}
              onUpdated={loadDashboardData}
            />
          </Show>
        </div>
      </div>
      </Show>

      {/* Tab 2: Property Calendar */}
      <Show when={activeTab() === "calendar"}>
        <div class="space-y-4">
          <Show when={feedback()}>
            {(msg) => (
              <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
                <span>{msg().text}</span>
              </div>
            )}
          </Show>
          <Show when={!loading() && pendingChangeRequestsCount() > 0}>
            <HostChangeRequestsCard
              requests={changeRequests()}
              respondingId={respondingChangeRequestId()}
              onRespond={handleRespondChangeRequest}
            />
          </Show>
          <HostCalendarPanel
            properties={activeListings()}
            initialPropertyId={calendarPropertyId()}
            onSelectProperty={setCalendarPropertyId}
          />
        </div>
      </Show>

      {/* Tab 3: Earnings & Taxes */}
      <Show when={activeTab() === "financials"}>
        <HostFinancialsPanel />
      </Show>

      {/* Tab 3: Inbox & Auto-Messages */}
      <Show when={activeTab() === "messages"}>
        <MessagesPanel embedded initialSubTab="automations" />
      </Show>

      {/* Tab 4: Ad Manager */}
      <Show when={activeTab() === "ads"}>
        <SelfServeAdsPanel />
      </Show>

      {/* Tab 5: PMS & OwnerRez */}
      <Show when={activeTab() === "integrations"}>
        <OwnerRezIntegrationPanel />
      </Show>
    </main>
  );
}

export default function HostDashboardPage() {
  return <HostDashboardView />;
}