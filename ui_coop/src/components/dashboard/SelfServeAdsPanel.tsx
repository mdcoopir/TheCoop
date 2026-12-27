import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  Megaphone,
  Upload,
  BarChart3,
  Pencil,
  Ban,
  Trash2,
  X,
  Check,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import StripePaymentForm from "~/components/checkout/StripePaymentForm";
import PlusSavingsPromo, { type PromoPlusPlan } from "~/components/membership/PlusSavingsPromo";
import { formatUsd, loadPlatformPricing, type PlatformPricing } from "~/lib/platform-pricing";
import { formatUsDateRange } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

type AdPlacement = "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";
type AdStatus =
  | "PENDING_PAYMENT"
  | "PENDING_REVIEW"
  | "ACTIVE"
  | "PAUSED"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";

interface MyAdCampaign {
  id: string;
  placement: AdPlacement;
  title: string;
  imageUrl: string;
  targetUrl: string;
  amountPaidCents: number;
  status: AdStatus;
  impressionsCount: number;
  clicksCount: number;
  startAt?: string | null;
  endAt?: string | null;
  createdAt: string;
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function formatDateRange(startAt?: string | null, endAt?: string | null): string | null {
  if (!startAt || !endAt) return null;
  const formatted = formatUsDateRange(startAt, endAt, " – ");
  return formatted || null;
}

export default function SelfServeAdsPanel() {
  const { user, getIdToken } = useAuth();

  const [campaigns, setCampaigns] = createSignal<MyAdCampaign[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [pricing, setPricing] = createSignal<PlatformPricing | null>(null);
  const [pricingError, setPricingError] = createSignal<string | null>(null);

  // Campaign Builder Form State
  const [title, setTitle] = createSignal("");
  const [placement, setPlacement] = createSignal<AdPlacement>("SEARCH_TOP");
  const [targetUrl, setTargetUrl] = createSignal("");
  const [imageUrl, setImageUrl] = createSignal("");
  const [startDate, setStartDate] = createSignal("");
  const [endDate, setEndDate] = createSignal("");

  const [uploadingBanner, setUploadingBanner] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const actionFb = createActionFeedback();
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [successMsg, setSuccessMsg] = createSignal<string | null>(null);
  const [paymentReady, setPaymentReady] = createSignal<{
    campaignId: string;
    clientSecret: string;
    amountCents: number;
  } | null>(null);

  // Manage Existing Campaign State (Modify / Cancel / Delete)
  const [actionErrorMsg, setActionErrorMsg] = createSignal<string | null>(null);
  const [actionSuccessMsg, setActionSuccessMsg] = createSignal<string | null>(null);
  const [busyCampaignId, setBusyCampaignId] = createSignal<string | null>(null);
  const [confirmAction, setConfirmAction] = createSignal<{
    campaignId: string;
    kind: "CANCEL" | "DELETE";
  } | null>(null);

  const [editingCampaign, setEditingCampaign] = createSignal<MyAdCampaign | null>(null);
  const [editTitle, setEditTitle] = createSignal("");
  const [editTargetUrl, setEditTargetUrl] = createSignal("");
  const [editImageUrl, setEditImageUrl] = createSignal("");
  const [editPlacement, setEditPlacement] = createSignal<AdPlacement>("SEARCH_TOP");
  const [editStartDate, setEditStartDate] = createSignal("");
  const [editEndDate, setEditEndDate] = createSignal("");
  const [uploadingEditBanner, setUploadingEditBanner] = createSignal(false);
  const [savingEdit, setSavingEdit] = createSignal(false);

  const dailyRateLabel = (rateCents: number | undefined) =>
    rateCents === undefined ? "loading" : `${formatUsd(rateCents)}/day`;

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      void (async () => {
        try {
          const token = userId ? await getIdToken().catch(() => null) : null;
          const next = await loadPlatformPricing(token);
          setPricing(next);
          setPricingError(null);
        } catch {
          setPricingError("Unable to load current ad pricing.");
        }
      })();
    }
  );

  const loadCampaigns = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/ads/my-campaigns`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { campaigns?: MyAdCampaign[] };
        setCampaigns(data.campaigns ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser) {
        void loadCampaigns();
      }
    }
  );

  const campaignDays = createMemo(() => {
    if (!startDate() || !endDate()) return 0;
    const ms = new Date(endDate()).getTime() - new Date(startDate()).getTime();
    if (ms <= 0) return 0;
    return Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)));
  });

  const estimatedTotalCents = createMemo(() => {
    const currentPricing = pricing();
    const days = campaignDays();
    if (!currentPricing || days <= 0) return 0;
    const dailyRates: Record<AdPlacement, number> = {
      HOME_HERO: currentPricing.adHomeHeroDailyPriceCents,
      SEARCH_TOP: currentPricing.adSearchTopDailyPriceCents,
      LISTING_SIDEBAR: currentPricing.adListingSidebarDailyPriceCents,
    };
    return days * dailyRates[placement()];
  });

  const editCampaignDays = createMemo(() => {
    if (!editStartDate() || !editEndDate()) return 0;
    const ms = new Date(editEndDate()).getTime() - new Date(editStartDate()).getTime();
    if (ms <= 0) return 0;
    return Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)));
  });

  const editEstimatedTotalCents = createMemo(() => {
    const currentPricing = pricing();
    const days = editCampaignDays();
    if (!currentPricing || days <= 0) return 0;
    const dailyRates: Record<AdPlacement, number> = {
      HOME_HERO: currentPricing.adHomeHeroDailyPriceCents,
      SEARCH_TOP: currentPricing.adSearchTopDailyPriceCents,
      LISTING_SIDEBAR: currentPricing.adListingSidebarDailyPriceCents,
    };
    return days * dailyRates[editPlacement()];
  });

  const adPromoOffer = createMemo<{
    plan: PromoPlusPlan;
    discountPercent: number;
    savedCents: number;
  } | null>(() => {
    const p = pricing();
    const u = user();
    if (!p) return null;

    const currentAdDiscount = p.appliedDiscounts?.adCampaignDiscountPercent ?? 0;
    const hostAdPct = p.hostPlusAdDiscountPercent ?? 10;
    const guestAdPct = p.guestPlusAdDiscountPercent ?? 10;
    const hasHostPlus = Boolean(u && (u.hasHostPlus ?? u.tier === "PREMIUM"));
    const hasGuestPlus = Boolean(u && (u.hasGuestPlus ?? u.tier === "PREMIUM"));

    const preferHost = !u || u.role === "HOST" || u.role === "BOTH" || u.role === "ADMIN";
    const candidates: Array<{ plan: PromoPlusPlan; pct: number; eligible: boolean }> = preferHost
      ? [
          { plan: "HOST_PLUS", pct: hostAdPct, eligible: !hasHostPlus },
          { plan: "GUEST_PLUS", pct: guestAdPct, eligible: !hasGuestPlus },
        ]
      : [
          { plan: "GUEST_PLUS", pct: guestAdPct, eligible: !hasGuestPlus },
          { plan: "HOST_PLUS", pct: hostAdPct, eligible: !hasHostPlus },
        ];

    const best = candidates
      .filter((c) => c.eligible && c.pct > currentAdDiscount)
      .sort((a, b) => b.pct - a.pct)[0];

    if (!best) return null;
    const savedCents =
      estimatedTotalCents() > 0
        ? Math.round((estimatedTotalCents() * best.pct) / 100)
        : 0;
    return { plan: best.plan, discountPercent: best.pct, savedCents };
  });

  const uploadBannerToGcs = async (file: File): Promise<string | null> => {
    const token = await getIdToken();

    const signRes = await fetch(`${getApiBaseUrl()}/api/uploads/signed-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        category: "AD_BANNER",
        contentType: file.type,
      }),
    });
    const signData = await signRes.json();
    if (!signRes.ok) {
      throw new Error(signData.error || "Unable to authorize banner upload.");
    }

    const putRes = await fetch(signData.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error("Banner upload to Google Cloud Storage failed.");
    }

    const verifyRes = await fetch(`${getApiBaseUrl()}/api/uploads/verify-image`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        imageUrl: signData.publicUrl,
        context: "ad banner image",
      }),
    });
    if (!verifyRes.ok) {
      const verifyErr = (await verifyRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        verifyErr.error ||
          "Banner image did not pass our PG-13 content safety verifier. Please choose a different image."
      );
    }

    return signData.publicUrl as string;
  };

  const handleBannerUpload = async (file: File) => {
    setUploadingBanner(true);
    setErrorMsg(null);
    try {
      const publicUrl = await uploadBannerToGcs(file);
      if (publicUrl) {
        setImageUrl(publicUrl);
        actionFb.markDone("uploadBanner");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error uploading ad banner.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleEditBannerUpload = async (file: File) => {
    setUploadingEditBanner(true);
    setActionErrorMsg(null);
    try {
      const publicUrl = await uploadBannerToGcs(file);
      if (publicUrl) {
        setEditImageUrl(publicUrl);
        actionFb.markDone("uploadEditBanner");
      }
    } catch (err) {
      setActionErrorMsg(
        err instanceof Error ? err.message : "Network error uploading replacement banner."
      );
    } finally {
      setUploadingEditBanner(false);
    }
  };

  const handleCreateCampaign = async (e: Event) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setPaymentReady(null);

    if (!imageUrl()) {
      setErrorMsg("Please upload a banner image before continuing to payment.");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/checkout/ad-campaign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          placement: placement(),
          title: title().trim(),
          imageUrl: imageUrl(),
          targetUrl: targetUrl().trim(),
          startAt: new Date(`${startDate()}T00:00:00Z`).toISOString(),
          endAt: new Date(`${endDate()}T00:00:00Z`).toISOString(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to initialize ad campaign checkout.");
        return;
      }

      if (data.waivedFree || !data.clientSecret) {
        actionFb.markDone("submitCampaign");
        setSuccessMsg("Ad campaign submitted for admin review with 100% fee discount ($0.00 due).");
        setTitle("");
        setTargetUrl("");
        setImageUrl("");
        setStartDate("");
        setEndDate("");
        void loadCampaigns();
        return;
      }

      actionFb.markDone("submitCampaign");
      setPaymentReady({
        campaignId: data.campaignId,
        clientSecret: data.clientSecret,
        amountCents: data.amountCents,
      });
      void loadCampaigns();
    } catch {
      setErrorMsg("Network error creating ad campaign.");
    } finally {
      setSubmitting(false);
    }
  };

  const startEditingCampaign = (campaign: MyAdCampaign) => {
    setActionErrorMsg(null);
    setActionSuccessMsg(null);
    setConfirmAction(null);
    setEditingCampaign(campaign);
    setEditTitle(campaign.title);
    setEditTargetUrl(campaign.targetUrl);
    setEditImageUrl(campaign.imageUrl);
    setEditPlacement(campaign.placement);
    setEditStartDate(toDateInputValue(campaign.startAt));
    setEditEndDate(toDateInputValue(campaign.endAt));
  };

  const cancelEditingCampaign = () => {
    setEditingCampaign(null);
  };

  const handleSaveCampaignEdit = async (e: Event) => {
    e.preventDefault();
    const target = editingCampaign();
    if (!target) return;

    setActionErrorMsg(null);
    setActionSuccessMsg(null);
    setSavingEdit(true);

    try {
      const token = await getIdToken();
      const payload: Record<string, unknown> = {
        title: editTitle().trim(),
        targetUrl: editTargetUrl().trim(),
        imageUrl: editImageUrl().trim(),
      };

      if (target.status === "PENDING_PAYMENT") {
        payload.placement = editPlacement();
        if (editStartDate() && editEndDate()) {
          payload.startAt = new Date(`${editStartDate()}T00:00:00Z`).toISOString();
          payload.endAt = new Date(`${editEndDate()}T00:00:00Z`).toISOString();
        }
      }

      const res = await fetch(`${getApiBaseUrl()}/api/ads/my-campaigns/${target.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setActionErrorMsg(data.error || "Unable to save campaign changes.");
        return;
      }

      if (data.campaign) {
        setCampaigns((prev) =>
          prev.map((item) => (item.id === target.id ? (data.campaign as MyAdCampaign) : item))
        );
      } else {
        void loadCampaigns();
      }

      if (data.clientSecret) {
        setPaymentReady({
          campaignId: target.id,
          clientSecret: data.clientSecret,
          amountCents: data.amountCents,
        });
      }

      setActionSuccessMsg(data.message || "Campaign updated successfully.");
      setEditingCampaign(null);
    } catch {
      setActionErrorMsg("Network error saving campaign changes.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCancelCampaign = async (campaignId: string) => {
    setActionErrorMsg(null);
    setActionSuccessMsg(null);
    setBusyCampaignId(campaignId);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/ads/my-campaigns/${campaignId}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErrorMsg(data.error || "Unable to cancel campaign.");
        return;
      }

      if (data.campaign) {
        setCampaigns((prev) =>
          prev.map((item) => (item.id === campaignId ? (data.campaign as MyAdCampaign) : item))
        );
      } else {
        void loadCampaigns();
      }

      if (paymentReady()?.campaignId === campaignId) {
        setPaymentReady(null);
      }
      if (editingCampaign()?.id === campaignId) {
        setEditingCampaign(null);
      }

      setConfirmAction(null);
      setActionSuccessMsg(data.message || "Campaign cancelled.");
    } catch {
      setActionErrorMsg("Network error cancelling campaign.");
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleDeleteCampaign = async (campaignId: string) => {
    setActionErrorMsg(null);
    setActionSuccessMsg(null);
    setBusyCampaignId(campaignId);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/ads/my-campaigns/${campaignId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErrorMsg(data.error || "Unable to delete campaign.");
        return;
      }

      setCampaigns((prev) => prev.filter((item) => item.id !== campaignId));
      if (paymentReady()?.campaignId === campaignId) {
        setPaymentReady(null);
      }
      if (editingCampaign()?.id === campaignId) {
        setEditingCampaign(null);
      }

      setConfirmAction(null);
      setActionSuccessMsg(data.message || "Campaign deleted.");
    } catch {
      setActionErrorMsg("Network error deleting campaign.");
    } finally {
      setBusyCampaignId(null);
    }
  };

  const statusBadgeClass = (status: AdStatus) => {
    switch (status) {
      case "ACTIVE":
        return "badge-success";
      case "PENDING_REVIEW":
        return "badge-info";
      case "REJECTED":
        return "badge-error";
      case "CANCELLED":
        return "badge-neutral";
      case "COMPLETED":
        return "badge-ghost";
      default:
        return "badge-warning";
    }
  };

  const canModify = (status: AdStatus) => status !== "CANCELLED" && status !== "COMPLETED";
  const canCancel = (status: AdStatus) =>
    status === "PENDING_PAYMENT" ||
    status === "PENDING_REVIEW" ||
    status === "ACTIVE" ||
    status === "PAUSED";

  return (
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold flex items-center gap-2">
          <Megaphone class="w-5 h-5 text-primary" /> Self-Serve Ad Manager
        </h2>
        <p class="text-sm opacity-75">
          Promote your property or local business across Free-tier visitor sessions. Paid Ad
          Manager campaigns lead each ad carousel and alternate with 3rd-party Google AdSense ads.
        </p>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left 2 Columns: Campaign Creation Form */}
        <form
          onSubmit={handleCreateCampaign}
          class="lg:col-span-2 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4 self-start"
        >
          <h2 class="font-bold text-base">Launch New Campaign</h2>

          <Show when={errorMsg()}>
            <div class="alert alert-error text-xs py-2">
              <span>{errorMsg()}</span>
            </div>
          </Show>
          <Show when={successMsg()}>
            <div class="alert alert-success text-xs py-2">
              <span>{successMsg()}</span>
            </div>
          </Show>
          <Show when={pricingError()}>
            <div class="alert alert-error text-xs py-2">
              <span>{pricingError()}</span>
            </div>
          </Show>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Ad Slot Placement</span>
            <select
              class="select select-bordered select-sm w-full"
              value={placement()}
              onChange={(e) => setPlacement(e.currentTarget.value as AdPlacement)}
            >
              <option value="HOME_HERO">
                Home Page Hero Banner ({dailyRateLabel(pricing()?.adHomeHeroDailyPriceCents)})
              </option>
              <option value="SEARCH_TOP">
                Search Results Top Banner ({dailyRateLabel(pricing()?.adSearchTopDailyPriceCents)})
              </option>
              <option value="LISTING_SIDEBAR">
                Listing Sidebar Card ({dailyRateLabel(pricing()?.adListingSidebarDailyPriceCents)})
              </option>
            </select>
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Campaign Headline</span>
            <input
              type="text"
              placeholder="e.g. 20% Off Desert Villas This Weekend"
              class="input input-bordered input-sm w-full"
              value={title()}
              onInput={(e) => setTitle(e.currentTarget.value)}
              required
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Destination URL</span>
            <input
              type="url"
              placeholder="https://..."
              class="input input-bordered input-sm w-full"
              value={targetUrl()}
              onInput={(e) => setTargetUrl(e.currentTarget.value)}
              required
            />
          </label>

          <div class="grid grid-cols-2 gap-2">
            <div class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Start Date</span>
              <DateInput
                size="sm"
                ariaLabel="Campaign start date"
                value={startDate()}
                onChange={setStartDate}
                required
              />
            </div>
            <div class="form-control">
              <span class="label-text text-xs font-semibold mb-1">End Date</span>
              <DateInput
                size="sm"
                align="right"
                ariaLabel="Campaign end date"
                value={endDate()}
                onChange={setEndDate}
                required
              />
            </div>
          </div>

          {/* Direct GCS Banner Image Upload */}
          <div class="space-y-2">
            <span class="label-text text-xs font-semibold block">Banner Creative</span>
            <label class={`btn btn-sm w-full gap-2 cursor-pointer ${actionFb.isDone("uploadBanner") ? "btn-success" : "btn-outline"}`}>
              <ActionLabel
                pending={uploadingBanner()}
                done={actionFb.isDone("uploadBanner")}
                idle="Upload Banner Image"
                pendingText="Uploading..."
                doneText="Banner Uploaded!"
                idleIcon={<Upload class="w-4 h-4" />}
              />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                class="hidden"
                disabled={uploadingBanner()}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  if (file) void handleBannerUpload(file);
                }}
              />
            </label>

            <Show when={imageUrl()}>
              <img
                src={imageUrl()}
                alt="Ad preview"
                class="w-full h-28 object-cover rounded-box border border-base-300"
              />
            </Show>
          </div>

          <div class="p-3 rounded-box bg-base-200 flex items-center justify-between text-sm">
            <span>Estimated Campaign Total</span>
            <strong class="text-base">{formatUsd(estimatedTotalCents())}</strong>
          </div>

          <Show when={adPromoOffer()}>
            {(offer) => (
              <PlusSavingsPromo
                plan={offer().plan}
                compact
                returnTo="/dashboard/ads"
                headline={
                  offer().savedCents > 0
                    ? `Save ${formatUsd(offer().savedCents)} (${offer().discountPercent}% off) on this campaign with ${
                        offer().plan === "HOST_PLUS" ? "Host Plus" : "Guest Plus"
                      }`
                    : `Save ${offer().discountPercent}% on website ad campaigns with ${
                        offer().plan === "HOST_PLUS" ? "Host Plus" : "Guest Plus"
                      }`
                }
                detail={
                  offer().plan === "HOST_PLUS"
                    ? `Host Plus members get ${offer().discountPercent}% off Self-Serve Ad Manager campaigns, Host Listing Boost discounts, and all Host AI tools.`
                    : `Guest Plus members get ${offer().discountPercent}% off Self-Serve Ad Manager campaigns, booking service fee discounts, and AI assistance.`
                }
              />
            )}
          </Show>

          <button
            type="submit"
            class={`btn btn-sm w-full gap-1.5 ${actionFb.isDone("submitCampaign") ? "btn-success" : "btn-primary"}`}
            disabled={submitting() || uploadingBanner() || !pricing() || campaignDays() <= 0}
          >
            <ActionLabel
              pending={submitting()}
              done={actionFb.isDone("submitCampaign")}
              idle={
                campaignDays() > 0 && estimatedTotalCents() === 0
                  ? "Submit Campaign ($0.00 — 100% Discounted)"
                  : "Proceed to Payment"
              }
              pendingText="Submitting..."
              doneText="Campaign Ready!"
            />
          </button>

          <Show when={paymentReady()}>
            {(checkout) => (
              <div class="card bg-base-200 border border-primary p-4 space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <div class="text-xs font-bold">
                    Campaign Created — Complete Payment to Submit for Review
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs text-error"
                    disabled={busyCampaignId() === checkout().campaignId}
                    onClick={() => void handleCancelCampaign(checkout().campaignId)}
                  >
                    Cancel Payment
                  </button>
                </div>
                <StripePaymentForm
                  clientSecret={checkout().clientSecret}
                  amountCents={checkout().amountCents}
                  submitLabel={`Pay $${(checkout().amountCents / 100).toFixed(2)} & Submit Ad`}
                  returnUrl={`${window.location.origin}/dashboard/ads`}
                  onSuccess={() => {
                    setPaymentReady(null);
                    void loadCampaigns();
                  }}
                />
              </div>
            )}
          </Show>
        </form>

        {/* Right 3 Columns: Edit Panel + Campaign Performance Table */}
        <div class="lg:col-span-3 space-y-3">
          <h2 class="font-bold text-base flex items-center gap-2">
            <BarChart3 class="w-4 h-4 text-primary" /> Your Ad Campaigns
          </h2>

          <Show when={actionErrorMsg()}>
            <div class="alert alert-error text-xs py-2">
              <span>{actionErrorMsg()}</span>
            </div>
          </Show>
          <Show when={actionSuccessMsg()}>
            <div class="alert alert-success text-xs py-2">
              <span>{actionSuccessMsg()}</span>
            </div>
          </Show>

          {/* Inline Modify Campaign Panel */}
          <Show when={editingCampaign()}>
            {(target) => (
              <form
                onSubmit={handleSaveCampaignEdit}
                class="card bg-base-100 border-2 border-primary/40 shadow-sm p-4 space-y-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <h3 class="font-bold text-sm flex items-center gap-1.5">
                      <Pencil class="w-4 h-4 text-primary" /> Modify Campaign
                    </h3>
                    <p class="text-[11px] opacity-70">
                      {target().status === "PENDING_PAYMENT"
                        ? "Update creative, headline, placement, or dates before completing payment."
                        : target().status === "REJECTED"
                        ? "Update your campaign details to automatically re-submit for admin review."
                        : "Update your campaign headline, destination URL, or banner image."}
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-circle"
                    aria-label="Close edit form"
                    onClick={cancelEditingCampaign}
                  >
                    <X class="w-4 h-4" />
                  </button>
                </div>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Campaign Headline</span>
                  <input
                    type="text"
                    class="input input-bordered input-sm w-full"
                    value={editTitle()}
                    onInput={(e) => setEditTitle(e.currentTarget.value)}
                    minlength={3}
                    maxlength={150}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Destination URL</span>
                  <input
                    type="url"
                    class="input input-bordered input-sm w-full"
                    value={editTargetUrl()}
                    onInput={(e) => setEditTargetUrl(e.currentTarget.value)}
                    required
                  />
                </label>

                <Show when={target().status === "PENDING_PAYMENT"}>
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Ad Slot Placement</span>
                    <select
                      class="select select-bordered select-sm w-full"
                      value={editPlacement()}
                      onChange={(e) => setEditPlacement(e.currentTarget.value as AdPlacement)}
                    >
                      <option value="HOME_HERO">
                        Home Page Hero Banner ({dailyRateLabel(pricing()?.adHomeHeroDailyPriceCents)})
                      </option>
                      <option value="SEARCH_TOP">
                        Search Results Top Banner ({dailyRateLabel(pricing()?.adSearchTopDailyPriceCents)})
                      </option>
                      <option value="LISTING_SIDEBAR">
                        Listing Sidebar Card ({dailyRateLabel(pricing()?.adListingSidebarDailyPriceCents)})
                      </option>
                    </select>
                  </label>

                  <div class="grid grid-cols-2 gap-2">
                    <div class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">Start Date</span>
                      <DateInput
                        size="sm"
                        ariaLabel="Edit campaign start date"
                        value={editStartDate()}
                        onChange={setEditStartDate}
                        required
                      />
                    </div>
                    <div class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">End Date</span>
                      <DateInput
                        size="sm"
                        align="right"
                        ariaLabel="Edit campaign end date"
                        value={editEndDate()}
                        onChange={setEditEndDate}
                        required
                      />
                    </div>
                  </div>

                  <Show when={editCampaignDays() > 0 && pricing()}>
                    <div class="p-2.5 rounded-box bg-base-200 flex items-center justify-between text-xs">
                      <span>Updated Campaign Total ({editCampaignDays()} day{editCampaignDays() === 1 ? "" : "s"})</span>
                      <strong class="text-sm">{formatUsd(editEstimatedTotalCents())}</strong>
                    </div>
                  </Show>
                </Show>

                <div class="space-y-2">
                  <span class="label-text text-xs font-semibold block">Banner Creative</span>
                  <div class="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                    <Show when={editImageUrl()}>
                      <img
                        src={editImageUrl()}
                        alt="Edited banner preview"
                        class="w-28 h-16 object-cover rounded border border-base-300 shrink-0"
                      />
                    </Show>
                    <label class={`btn btn-xs gap-1.5 cursor-pointer ${actionFb.isDone("uploadEditBanner") ? "btn-success" : "btn-outline"}`}>
                      <ActionLabel
                        pending={uploadingEditBanner()}
                        done={actionFb.isDone("uploadEditBanner")}
                        idle="Replace Banner Image"
                        pendingText="Uploading..."
                        doneText="Banner Replaced!"
                        idleIcon={<Upload class="w-3.5 h-3.5" />}
                      />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        class="hidden"
                        disabled={uploadingEditBanner()}
                        onChange={(e) => {
                          const file = e.currentTarget.files?.[0];
                          if (file) void handleEditBannerUpload(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div class="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    onClick={cancelEditingCampaign}
                    disabled={savingEdit()}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="btn btn-primary btn-xs gap-1"
                    disabled={
                      savingEdit() ||
                      uploadingEditBanner() ||
                      (target().status === "PENDING_PAYMENT" && editCampaignDays() <= 0)
                    }
                  >
                    <ActionLabel
                      pending={savingEdit()}
                      idle="Save Changes"
                      pendingText="Saving..."
                      doneText="Saved!"
                      idleIcon={<Check class="w-3.5 h-3.5" />}
                    />
                  </button>
                </div>
              </form>
            )}
          </Show>

          <Show
            when={!loading()}
            fallback={<div class="skeleton h-64 w-full rounded-box" />}
          >
            <Show
              when={campaigns().length > 0}
              fallback={
                <div class="card bg-base-200 p-8 text-center text-sm opacity-75">
                  No ad campaigns yet. Launch your first promoted listing or banner on the left.
                </div>
              }
            >
              <div class="overflow-x-auto card bg-base-100 border border-base-300">
                <table class="table table-sm">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Placement</th>
                      <th>Status</th>
                      <th class="text-right">Impressions</th>
                      <th class="text-right">Clicks</th>
                      <th class="text-right">CTR</th>
                      <th class="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={campaigns()}>
                      {(c) => {
                        const ctr = () =>
                          c.impressionsCount > 0
                            ? ((c.clicksCount / c.impressionsCount) * 100).toFixed(2)
                            : "0.00";
                        const scheduleLabel = () => formatDateRange(c.startAt, c.endAt);
                        const isBusy = () => busyCampaignId() === c.id;
                        const pendingConfirm = () =>
                          confirmAction()?.campaignId === c.id ? confirmAction()!.kind : null;

                        return (
                          <>
                            <tr>
                              <td>
                                <div class="flex items-center gap-2.5">
                                  <img
                                    src={c.imageUrl}
                                    alt={c.title}
                                    class="w-10 h-10 rounded object-cover shrink-0"
                                  />
                                  <div class="min-w-0">
                                    <div class="font-semibold text-xs truncate max-w-[180px]">
                                      {c.title}
                                    </div>
                                    <div class="text-[11px] opacity-60">
                                      ${(c.amountPaidCents / 100).toFixed(2)}{" "}
                                      {c.status === "PENDING_PAYMENT" ? "due" : "paid"}
                                    </div>
                                    <Show when={scheduleLabel()}>
                                      {(label) => (
                                        <div class="text-[10px] opacity-55">{label()}</div>
                                      )}
                                    </Show>
                                  </div>
                                </div>
                              </td>
                              <td class="text-xs">{c.placement}</td>
                              <td>
                                <span class={`badge badge-xs ${statusBadgeClass(c.status)}`}>
                                  {c.status}
                                </span>
                              </td>
                              <td class="text-right text-xs font-mono">
                                {c.impressionsCount.toLocaleString()}
                              </td>
                              <td class="text-right text-xs font-mono">
                                {c.clicksCount.toLocaleString()}
                              </td>
                              <td class="text-right text-xs font-mono">{ctr()}%</td>
                              <td class="text-right">
                                <div class="flex items-center justify-end gap-1">
                                  <Show when={canModify(c.status)}>
                                    <button
                                      type="button"
                                      class="btn btn-ghost btn-xs gap-1"
                                      title="Modify campaign"
                                      disabled={isBusy()}
                                      onClick={() => startEditingCampaign(c)}
                                    >
                                      <Pencil class="w-3.5 h-3.5" />
                                      <span class="hidden sm:inline">Modify</span>
                                    </button>
                                  </Show>
                                  <Show when={canCancel(c.status)}>
                                    <button
                                      type="button"
                                      class="btn btn-ghost btn-xs text-warning gap-1"
                                      title="Cancel campaign"
                                      disabled={isBusy()}
                                      onClick={() =>
                                        setConfirmAction({ campaignId: c.id, kind: "CANCEL" })
                                      }
                                    >
                                      <Ban class="w-3.5 h-3.5" />
                                      <span class="hidden sm:inline">Cancel</span>
                                    </button>
                                  </Show>
                                  <button
                                    type="button"
                                    class="btn btn-ghost btn-xs text-error gap-1"
                                    title="Delete campaign"
                                    disabled={isBusy()}
                                    onClick={() =>
                                      setConfirmAction({ campaignId: c.id, kind: "DELETE" })
                                    }
                                  >
                                    <Trash2 class="w-3.5 h-3.5" />
                                    <span class="hidden sm:inline">Delete</span>
                                  </button>
                                </div>
                              </td>
                            </tr>

                            <Show when={pendingConfirm()}>
                              {(kind) => (
                                <tr class="bg-base-200/80">
                                  <td colspan="7" class="py-2.5 px-3">
                                    <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <span>
                                        {kind() === "CANCEL"
                                          ? c.status === "PENDING_PAYMENT"
                                            ? `Cancel unpaid campaign "${c.title}"? The pending checkout will be voided.`
                                            : `Cancel "${c.title}"? It will stop running immediately and any unused paid time will be refunded.`
                                          : c.status === "ACTIVE" || c.status === "PENDING_REVIEW"
                                          ? `Permanently delete "${c.title}"? It will stop running, any unused paid time will be refunded, and its history will be removed.`
                                          : `Permanently delete "${c.title}"? This action cannot be undone.`}
                                      </span>
                                      <div class="flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          class="btn btn-ghost btn-xs"
                                          disabled={isBusy()}
                                          onClick={() => setConfirmAction(null)}
                                        >
                                          Keep
                                        </button>
                                        <button
                                          type="button"
                                          class={`btn btn-xs ${
                                            kind() === "DELETE" ? "btn-error" : "btn-warning"
                                          }`}
                                          disabled={isBusy()}
                                          onClick={() =>
                                            kind() === "DELETE"
                                              ? void handleDeleteCampaign(c.id)
                                              : void handleCancelCampaign(c.id)
                                          }
                                        >
                                          {isBusy()
                                            ? kind() === "DELETE"
                                              ? "Deleting..."
                                              : "Cancelling..."
                                            : kind() === "DELETE"
                                            ? "Confirm Delete"
                                            : "Confirm Cancel"}
                                        </button>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Show>
                          </>
                        );
                      }}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
}
