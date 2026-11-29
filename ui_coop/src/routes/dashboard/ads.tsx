import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { Title } from "@solidjs/meta";
import { Megaphone, Upload, BarChart3, ArrowLeft } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import StripePaymentForm from "~/components/checkout/StripePaymentForm";

type AdPlacement = "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";

interface MyAdCampaign {
  id: string;
  placement: AdPlacement;
  title: string;
  imageUrl: string;
  targetUrl: string;
  amountPaidCents: number;
  status: "PENDING_PAYMENT" | "PENDING_REVIEW" | "ACTIVE" | "PAUSED" | "COMPLETED" | "REJECTED";
  impressionsCount: number;
  clicksCount: number;
  createdAt: string;
}

const PLACEMENT_RATES_DOLLARS: Record<AdPlacement, { label: string; dailyDollars: number }> = {
  HOME_HERO: { label: "Home Page Hero Banner", dailyDollars: 50 },
  SEARCH_TOP: { label: "Search Results Top Banner", dailyDollars: 25 },
  LISTING_SIDEBAR: { label: "Listing Sidebar Card", dailyDollars: 15 },
};

export default function SelfServeAdsPage() {
  const { user, getIdToken } = useAuth();

  const [campaigns, setCampaigns] = createSignal<MyAdCampaign[]>([]);
  const [loading, setLoading] = createSignal(true);

  // Campaign Builder Form State
  const [title, setTitle] = createSignal("");
  const [placement, setPlacement] = createSignal<AdPlacement>("SEARCH_TOP");
  const [targetUrl, setTargetUrl] = createSignal("");
  const [imageUrl, setImageUrl] = createSignal("");
  const [startDate, setStartDate] = createSignal("");
  const [endDate, setEndDate] = createSignal("");

  const [uploadingBanner, setUploadingBanner] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [paymentReady, setPaymentReady] = createSignal<{
    campaignId: string;
    clientSecret: string;
    amountCents: number;
  } | null>(null);

  const loadCampaigns = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/ads/my-campaigns`, {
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

  const estimatedTotalDollars = createMemo(() => {
    if (!startDate() || !endDate()) return 0;
    const ms = new Date(endDate()).getTime() - new Date(startDate()).getTime();
    if (ms <= 0) return 0;
    const days = Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)));
    return days * PLACEMENT_RATES_DOLLARS[placement()].dailyDollars;
  });

  const handleBannerUpload = async (file: File) => {
    setUploadingBanner(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();

      const signRes = await fetch(`${import.meta.env.VITE_API_URL}/api/uploads/signed-url`, {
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
        setErrorMsg(signData.error || "Unable to authorize banner upload.");
        return;
      }

      const putRes = await fetch(signData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) {
        setErrorMsg("Banner upload to Google Cloud Storage failed.");
        return;
      }

      setImageUrl(signData.publicUrl);
    } catch {
      setErrorMsg("Network error uploading ad banner.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleCreateCampaign = async (e: Event) => {
    e.preventDefault();
    setErrorMsg(null);
    setPaymentReady(null);

    if (!imageUrl()) {
      setErrorMsg("Please upload a banner image before continuing to payment.");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/checkout/ad-campaign`, {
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

  return (
    <main class="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <Title>Self-Serve Ad Manager | The Coop</Title>

      <div class="flex items-center justify-between">
        <div>
          <a href="/dashboard" class="btn btn-ghost btn-xs gap-1 mb-1">
            <ArrowLeft class="w-3.5 h-3.5" /> Back to Dashboard
          </a>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Megaphone class="w-6 h-6 text-primary" /> Self-Serve Ad Manager
          </h1>
          <p class="text-sm opacity-75">
            Promote your property or local business across Free-tier visitor sessions.
          </p>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left 2 Columns: Campaign Creation Form */}
        <form
          onSubmit={handleCreateCampaign}
          class="lg:col-span-2 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
        >
          <h2 class="font-bold text-base">Launch New Campaign</h2>

          <Show when={errorMsg()}>
            <div class="alert alert-error text-xs py-2">
              <span>{errorMsg()}</span>
            </div>
          </Show>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Ad Slot Placement</span>
            <select
              class="select select-bordered select-sm w-full"
              value={placement()}
              onChange={(e) => setPlacement(e.currentTarget.value as AdPlacement)}
            >
              <option value="HOME_HERO">Home Page Hero Banner ($50/day)</option>
              <option value="SEARCH_TOP">Search Results Top Banner ($25/day)</option>
              <option value="LISTING_SIDEBAR">Listing Sidebar Card ($15/day)</option>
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
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Start Date</span>
              <input
                type="date"
                class="input input-bordered input-sm w-full"
                value={startDate()}
                onInput={(e) => setStartDate(e.currentTarget.value)}
                required
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">End Date</span>
              <input
                type="date"
                class="input input-bordered input-sm w-full"
                value={endDate()}
                onInput={(e) => setEndDate(e.currentTarget.value)}
                required
              />
            </label>
          </div>

          {/* Direct GCS Banner Image Upload */}
          <div class="space-y-2">
            <span class="label-text text-xs font-semibold block">Banner Creative</span>
            <label class="btn btn-outline btn-sm w-full gap-2 cursor-pointer">
              <Upload class="w-4 h-4" />
              {uploadingBanner() ? "Uploading to GCS..." : "Upload Banner Image"}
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
            <strong class="text-base">${estimatedTotalDollars()}</strong>
          </div>

          <button
            type="submit"
            class="btn btn-primary btn-sm w-full"
            disabled={submitting() || uploadingBanner() || estimatedTotalDollars() <= 0}
          >
            {submitting() ? "Creating Checkout..." : "Proceed to Payment"}
          </button>

         <Show when={paymentReady()}>
          {(checkout) => (
            <div class="card bg-base-200 border border-primary p-4 space-y-3">
              <div class="text-xs font-bold">
                Campaign Created — Complete Payment to Submit for Review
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

        {/* Right 3 Columns: Campaign Performance Table */}
        <div class="lg:col-span-3 space-y-3">
          <h2 class="font-bold text-base flex items-center gap-2">
            <BarChart3 class="w-4 h-4 text-primary" /> Your Ad Campaigns
          </h2>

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
                    </tr>
                  </thead>
                  <tbody>
                    <For each={campaigns()}>
                      {(c) => {
                        const ctr = () =>
                          c.impressionsCount > 0
                            ? ((c.clicksCount / c.impressionsCount) * 100).toFixed(2)
                            : "0.00";

                        return (
                          <tr>
                            <td>
                              <div class="flex items-center gap-2.5">
                                <img
                                  src={c.imageUrl}
                                  alt={c.title}
                                  class="w-10 h-10 rounded object-cover shrink-0"
                                />
                                <div>
                                  <div class="font-semibold text-xs">{c.title}</div>
                                  <div class="text-[11px] opacity-60">
                                    ${(c.amountPaidCents / 100).toFixed(2)} paid
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td class="text-xs">{c.placement}</td>
                            <td>
                              <span
                                class={`badge badge-xs ${
                                  c.status === "ACTIVE"
                                    ? "badge-success"
                                    : c.status === "PENDING_REVIEW"
                                    ? "badge-info"
                                    : c.status === "REJECTED"
                                    ? "badge-error"
                                    : "badge-warning"
                                }`}
                              >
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
                          </tr>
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
    </main>
  );
}