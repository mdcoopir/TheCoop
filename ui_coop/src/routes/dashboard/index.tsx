import { For, Show, createEffect, createSignal } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  Building2,
  CreditCard,
  CalendarOff,
  ImagePlus,
  Megaphone,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

interface ConnectStatus {
  connected: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

interface LandlordProperty {
  id: string;
  title: string;
  propertyType: string;
  city: string;
  stateProvince: string;
  maxGuests: number;
  baseNightlyRateCents: number;
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  coverPhotoUrl: string | null;
}

export default function LandlordDashboardPage() {
  const { user, getIdToken } = useAuth();

  const [connectStatus, setConnectStatus] = createSignal<ConnectStatus | null>(null);
  const [listings, setListings] = createSignal<LandlordProperty[]>([]);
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

  // Photo Upload State
  const [uploadingForId, setUploadingForId] = createSignal<string | null>(null);

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      const headers = { Authorization: `Bearer ${token}` };

      const [connectRes, propsRes] = await Promise.all([
        fetch(`${import.meta.env.VITE_API_URL}/api/connect/status`, { headers }),
        fetch(`${import.meta.env.VITE_API_URL}/api/properties/mine`, { headers }),
      ]);

      if (connectRes.ok) {
        setConnectStatus((await connectRes.json()) as ConnectStatus);
      }
      if (propsRes.ok) {
        const data = (await propsRes.json()) as { properties?: LandlordProperty[] };
        const items = data.properties ?? [];
        setListings(items);
        if (items[0] && !blockPropertyId()) {
          setBlockPropertyId(items[0].id);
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

  const startStripeOnboarding = async () => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/connect/onboard`, {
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

  const togglePropertyStatus = async (
    propertyId: string,
    nextStatus: "ACTIVE" | "PAUSED"
  ) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/properties/${propertyId}/status`, {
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

  const handlePhotoUpload = async (propertyId: string, file: File) => {
    setUploadingForId(propertyId);
    setFeedback(null);
    try {
      const token = await getIdToken();

      // 1. Request V4 signed URL from Express
      const signRes = await fetch(`${import.meta.env.VITE_API_URL}/api/uploads/signed-url`, {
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
        `${import.meta.env.VITE_API_URL}/api/uploads/property-photos`,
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
        setFeedback({ type: "error", text: "Photo uploaded, but failed to attach to listing." });
        return;
      }

      if (isCover) {
        setListings((prev) =>
          prev.map((p) =>
            p.id === propertyId ? { ...p, coverPhotoUrl: signData.publicUrl } : p
          )
        );
      }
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
        `${import.meta.env.VITE_API_URL}/api/properties/${blockPropertyId()}/calendar/blocks`,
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
    <main class="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <Title>Landlord Dashboard | The Coop</Title>

      {/* Top Header & Navigation */}
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Building2 class="w-6 h-6 text-primary" /> Host & Landlord Dashboard
          </h1>
          <p class="text-sm opacity-75">
            Manage your listings, payout onboarding, and availability blocks.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <a href="/dashboard/ads" class="btn btn-outline btn-sm gap-1.5">
            <Megaphone class="w-4 h-4" /> Ad Manager
          </a>
          <a href="/properties/new" class="btn btn-primary btn-sm">
            + New Listing
          </a>
        </div>
      </div>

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

      {/* Two-Column Layout: Listings Portfolio + Quick Calendar Blocker */}
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Properties List */}
        <div class="lg:col-span-2 space-y-4">
          <h2 class="text-lg font-bold">Your Properties ({listings().length})</h2>

          <Show
            when={!loading()}
            fallback={<div class="skeleton h-48 w-full rounded-box" />}
          >
            <Show
              when={listings().length > 0}
              fallback={
                <div class="card bg-base-200 p-8 text-center space-y-2">
                  <p class="font-semibold">You haven't created any listings yet.</p>
                  <p class="text-xs opacity-75">
                    Create a property draft and upload photos to start hosting.
                  </p>
                </div>
              }
            >
              <div class="space-y-3">
                <For each={listings()}>
                  {(prop) => (
                    <div class="card card-side bg-base-100 border border-base-300 shadow-sm overflow-hidden">
                      <figure class="w-32 sm:w-44 bg-base-200 shrink-0">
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
                              class="w-full h-full object-cover"
                            />
                          )}
                        </Show>
                      </figure>

                      <div class="card-body p-4 justify-between">
                        <div class="flex items-start justify-between gap-2">
                          <div>
                            <h3 class="font-bold text-base">{prop.title}</h3>
                            <p class="text-xs opacity-70">
                              {prop.city}, {prop.stateProvince} · $
                              {Math.round(prop.baseNightlyRateCents / 100)}/night
                            </p>
                          </div>
                          <span
                            class={`badge badge-sm ${
                              prop.status === "ACTIVE"
                                ? "badge-success"
                                : prop.status === "DRAFT"
                                ? "badge-warning"
                                : "badge-ghost"
                            }`}
                          >
                            {prop.status}
                          </span>
                        </div>

                        <div class="flex flex-wrap items-center gap-2 pt-2">
                          <a
                            href={`/properties/${prop.id}`}
                            class="btn btn-ghost btn-xs gap-1"
                          >
                            <ExternalLink class="w-3.5 h-3.5" /> View
                          </a>

                          {/* Direct GCS Photo Upload Button */}
                          <label class="btn btn-outline btn-xs gap-1 cursor-pointer">
                            <ImagePlus class="w-3.5 h-3.5" />
                            {uploadingForId() === prop.id ? "Uploading..." : "Add Photo"}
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
                        </div>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </div>

        {/* Right Column: Manual Calendar Date Blocker */}
        <div>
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
                <For each={listings()}>
                  {(prop) => <option value={prop.id}>{prop.title}</option>}
                </For>
              </select>
            </label>

            <div class="grid grid-cols-2 gap-2">
              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Start Date</span>
                <input
                  type="date"
                  class="input input-bordered input-sm w-full"
                  value={blockStart()}
                  onInput={(e) => setBlockStart(e.currentTarget.value)}
                  required
                />
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">End Date (Checkout)</span>
                <input
                  type="date"
                  class="input input-bordered input-sm w-full"
                  value={blockEnd()}
                  onInput={(e) => setBlockEnd(e.currentTarget.value)}
                  required
                />
              </label>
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
        </div>
      </div>
    </main>
  );
}