import { For, Show, createEffect, createSignal } from "solid-js";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Plug,
  RefreshCw,
  Unlink,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import { formatUsDate } from "~/lib/date-format";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export type PropertyManagementMode = "VMP" | "OWNERREZ";

export interface OwnerRezPropertyMapping {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
  status: string;
  managementMode: PropertyManagementMode;
  ownerrezPropertyId: string | null;
  ownerrezIcalUrl: string | null;
  ownerrezSyncedAt: string | null;
  ownerrezSyncError: string | null;
  icalExportUrl: string;
}

export interface OwnerRezStatusResponse {
  oauthConfigured: boolean;
  oauthRedirectUri: string;
  webhookUrl: string;
  connected: boolean;
  connectedAt: string | null;
  ownerrezUserId: string | null;
  defaultManagementMode: PropertyManagementMode;
  properties: OwnerRezPropertyMapping[];
}

interface OwnerRezRemoteProperty {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
}

interface PropertyDraft {
  managementMode: PropertyManagementMode;
  ownerrezPropertyId: string;
  ownerrezIcalUrl: string;
}

export default function OwnerRezIntegrationPanel() {
  const { getIdToken, refreshProfile } = useAuth();
  const actionFb = createActionFeedback();

  const [status, setStatus] = createSignal<OwnerRezStatusResponse | null>(null);
  const [remoteProperties, setRemoteProperties] = createSignal<OwnerRezRemoteProperty[]>([]);
  const [drafts, setDrafts] = createSignal<Record<string, PropertyDraft>>({});
  const [loading, setLoading] = createSignal(true);
  const [savingDefault, setSavingDefault] = createSignal(false);
  const [connectingOAuth, setConnectingOAuth] = createSignal(false);
  const [disconnectingOAuth, setDisconnectingOAuth] = createSignal(false);
  const [savingPropId, setSavingPropId] = createSignal<string | null>(null);
  const [syncingPropId, setSyncingPropId] = createSignal<string | null>(null);
  const [copiedId, setCopiedId] = createSignal<string | null>(null);
  const [showSetupDetails, setShowSetupDetails] = createSignal(false);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadStatus = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/integrations/ownerrez/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as OwnerRezStatusResponse & { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to load PMS settings." });
        return;
      }
      setStatus(data);

      const nextDrafts: Record<string, PropertyDraft> = {};
      for (const p of data.properties) {
        nextDrafts[p.id] = {
          managementMode: p.managementMode ?? "VMP",
          ownerrezPropertyId: p.ownerrezPropertyId ?? "",
          ownerrezIcalUrl: p.ownerrezIcalUrl ?? "",
        };
      }
      setDrafts(nextDrafts);

      if (data.connected) {
        const remoteRes = await fetch(`${getApiBaseUrl()}/api/integrations/ownerrez/properties`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (remoteRes.ok) {
          const remoteData = (await remoteRes.json()) as {
            properties?: OwnerRezRemoteProperty[];
          };
          setRemoteProperties(remoteData.properties ?? []);
        }
      } else {
        setRemoteProperties([]);
      }
    } catch {
      setFeedback({ type: "error", text: "Network error loading PMS & OwnerRez settings." });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => true,
    () => {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const orz = params.get("ownerrez");
        if (orz === "connected") {
          setFeedback({
            type: "success",
            text: "OwnerRez account connected! Link your properties below to enable live sync.",
          });
        } else if (orz === "error") {
          setFeedback({
            type: "error",
            text: `OwnerRez connection did not complete: ${params.get("reason") || "cancelled"}.`,
          });
        }
      }
      void loadStatus();
    }
  );

  const handleSetDefaultMode = async (mode: PropertyManagementMode) => {
    setSavingDefault(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/integrations/ownerrez/preferences`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ defaultManagementMode: mode }),
      });
      const data = (await res.json()) as {
        defaultManagementMode?: PropertyManagementMode;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to update default PMS mode." });
        return;
      }
      setStatus((prev) => (prev ? { ...prev, defaultManagementMode: mode } : prev));
      actionFb.markDone(`default-${mode}`);
      void refreshProfile().catch(() => {});
      setFeedback({
        type: "success",
        text:
          mode === "OWNERREZ"
            ? "New listings will now default to OwnerRez Property Management."
            : "New listings will now default to VMP Built-In Property Management.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error updating default management mode." });
    } finally {
      setSavingDefault(false);
    }
  };

  const handleConnectOAuth = async () => {
    setConnectingOAuth(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/integrations/ownerrez/oauth/start`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { authorizeUrl?: string; error?: string };
      if (!res.ok || !data.authorizeUrl) {
        setFeedback({
          type: "error",
          text: data.error || "OwnerRez OAuth is not available right now.",
        });
        return;
      }
      window.location.href = data.authorizeUrl;
    } catch {
      setFeedback({ type: "error", text: "Network error starting OwnerRez connection." });
    } finally {
      setConnectingOAuth(false);
    }
  };

  const handleDisconnectOAuth = async () => {
    setDisconnectingOAuth(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/integrations/ownerrez/disconnect`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to disconnect OwnerRez right now." });
        return;
      }
      setFeedback({
        type: "success",
        text: "OwnerRez OAuth disconnected. Properties with iCal URLs will continue syncing via iCal.",
      });
      await loadStatus();
      void refreshProfile().catch(() => {});
    } catch {
      setFeedback({ type: "error", text: "Network error disconnecting OwnerRez." });
    } finally {
      setDisconnectingOAuth(false);
    }
  };

  const getDraft = (p: OwnerRezPropertyMapping): PropertyDraft =>
    drafts()[p.id] ?? {
      managementMode: p.managementMode,
      ownerrezPropertyId: p.ownerrezPropertyId ?? "",
      ownerrezIcalUrl: p.ownerrezIcalUrl ?? "",
    };

  const updateDraft = (propertyId: string, patch: Partial<PropertyDraft>) => {
    setDrafts((prev) => {
      const current = prev[propertyId] ?? {
        managementMode: "VMP" as PropertyManagementMode,
        ownerrezPropertyId: "",
        ownerrezIcalUrl: "",
      };
      return {
        ...prev,
        [propertyId]: { ...current, ...patch },
      };
    });
  };

  const handleSaveProperty = async (p: OwnerRezPropertyMapping) => {
    const draft = getDraft(p);
    setSavingPropId(p.id);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/integrations/ownerrez/properties/${p.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            managementMode: draft.managementMode,
            ownerrezPropertyId: draft.ownerrezPropertyId.trim() || null,
            ownerrezIcalUrl: draft.ownerrezIcalUrl.trim() || null,
          }),
        }
      );
      const data = (await res.json()) as {
        sync?: { blocksImported?: number; warnings?: string[] } | null;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to save property PMS settings." });
        return;
      }
      actionFb.markDone(`save-${p.id}`);
      const warning = data.sync?.warnings?.[0];
      setFeedback({
        type: warning ? "error" : "success",
        text: warning
          ? `Saved ${p.title}, but sync reported: ${warning}`
          : draft.managementMode === "OWNERREZ"
            ? `${p.title} is now managed by OwnerRez${
                data.sync ? ` (${data.sync.blocksImported ?? 0} calendar block(s) synced)` : ""
              }. VMP auto-messages & AI rate refreshes are paused for this listing.`
            : `${p.title} is now using VMP Built-In Property Management.`,
      });
      await loadStatus();
    } catch {
      setFeedback({ type: "error", text: "Network error saving property PMS settings." });
    } finally {
      setSavingPropId(null);
    }
  };

  const handleSyncNow = async (p: OwnerRezPropertyMapping) => {
    setSyncingPropId(p.id);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/integrations/ownerrez/properties/${p.id}/sync`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        sync?: { blocksImported?: number; mode?: string; warnings?: string[] };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "OwnerRez sync failed." });
        return;
      }
      actionFb.markDone(`sync-${p.id}`);
      setFeedback({
        type: "success",
        text: `Synced ${p.title} via ${data.sync?.mode === "OAUTH_API" ? "OwnerRez API" : "iCal"} (${data.sync?.blocksImported ?? 0} block(s) imported).`,
      });
      await loadStatus();
    } catch {
      setFeedback({ type: "error", text: "Network error syncing with OwnerRez." });
    } finally {
      setSyncingPropId(null);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        if (copiedId() === id) setCopiedId(null);
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section class="space-y-6">
      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show when={!loading()} fallback={<div class="skeleton h-80 w-full rounded-box" />}>
        <Show when={status()}>
          {(data) => (
            <div class="space-y-6">
              {/* 1. Account Default Property Management Mode */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                <div>
                  <h2 class="text-lg font-bold flex items-center gap-2">
                    <Plug class="w-5 h-5 text-primary" /> Property Management Mode (VMP vs. OwnerRez)
                  </h2>
                  <p class="text-xs opacity-75 mt-0.5">
                    Choose whether to use Vacation Marketplace&apos;s built-in property management
                    tools or connect your existing OwnerRez account. You can override this choice
                    individually for each property below.
                  </p>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* VMP Built-In Option */}
                  <button
                    type="button"
                    disabled={savingDefault()}
                    onClick={() => void handleSetDefaultMode("VMP")}
                    class={`text-left rounded-box border-2 p-4 space-y-2 transition cursor-pointer ${
                      data().defaultManagementMode === "VMP"
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-base-300 hover:border-primary/40"
                    }`}
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-bold text-sm">VMP Built-In Property Management</span>
                      <Show when={data().defaultManagementMode === "VMP"}>
                        <span class="badge badge-primary badge-xs">Default</span>
                      </Show>
                    </div>
                    <p class="text-xs opacity-80">
                      Manage calendars, AI Smart Pricing, seasonal overrides, automated guest
                      messages, and lodging taxes directly inside Vacation Marketplace.
                    </p>
                  </button>

                  {/* OwnerRez PMS Option */}
                  <button
                    type="button"
                    disabled={savingDefault()}
                    onClick={() => void handleSetDefaultMode("OWNERREZ")}
                    class={`text-left rounded-box border-2 p-4 space-y-2 transition cursor-pointer ${
                      data().defaultManagementMode === "OWNERREZ"
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-base-300 hover:border-primary/40"
                    }`}
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-bold text-sm">OwnerRez Property Management</span>
                      <Show when={data().defaultManagementMode === "OWNERREZ"}>
                        <span class="badge badge-primary badge-xs">Default</span>
                      </Show>
                    </div>
                    <p class="text-xs opacity-80">
                      Keep OwnerRez as your central PMS for calendars, messaging, and ops. Guests
                      still search, book &amp; pay on VMP while confirmed bookings sync straight to
                      OwnerRez—and VMP pauses conflicting auto-messages &amp; AI rate changes.
                    </p>
                  </button>
                </div>
              </div>

              {/* 2. OwnerRez OAuth 2.0 Connection Card */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 class="font-bold text-base flex items-center gap-2">
                      <Link2 class="w-4 h-4 text-primary" /> OwnerRez Direct API Connection (OAuth
                      2.0)
                    </h3>
                    <p class="text-xs opacity-75 mt-0.5">
                      Connect your OwnerRez account for real-time webhook calendar sync and
                      automatic VMP-to-OwnerRez booking push. (2-way iCal sync works even without
                      OAuth.)
                    </p>
                  </div>

                  <Show
                    when={data().connected}
                    fallback={
                      <Show
                        when={data().oauthConfigured}
                        fallback={
                          <span class="badge badge-info badge-outline text-xs py-3 px-3">
                            2-Way iCal Ready · OAuth Keys Not Set Yet
                          </span>
                        }
                      >
                        <button
                          type="button"
                          class="btn btn-primary btn-sm gap-1.5"
                          disabled={connectingOAuth()}
                          onClick={() => void handleConnectOAuth()}
                        >
                          <ExternalLink class="w-4 h-4" />
                          {connectingOAuth() ? "Redirecting..." : "Connect OwnerRez"}
                        </button>
                      </Show>
                    }
                  >
                    <div class="flex items-center gap-2">
                      <span class="badge badge-success badge-sm gap-1">
                        <CheckCircle2 class="w-3.5 h-3.5" /> Connected
                      </span>
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs text-error gap-1"
                        disabled={disconnectingOAuth()}
                        onClick={() => void handleDisconnectOAuth()}
                      >
                        <Unlink class="w-3.5 h-3.5" />
                        {disconnectingOAuth() ? "Disconnecting..." : "Disconnect"}
                      </button>
                    </div>
                  </Show>
                </div>

                <Show when={data().connected && data().connectedAt}>
                  <p class="text-xs opacity-70">
                    Connected on {formatUsDate(data().connectedAt)}
                    <Show when={data().ownerrezUserId}>
                      {" "}
                      · OwnerRez Account #{data().ownerrezUserId}
                    </Show>
                    {" "}
                    · {remoteProperties().length} active OwnerRez propert
                    {remoteProperties().length === 1 ? "y" : "ies"} available to link.
                  </p>
                </Show>

                <Show when={!data().oauthConfigured}>
                  <div class="rounded-box bg-base-200/60 border border-base-300 p-3 text-xs space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <span class="flex items-center gap-1.5 font-medium">
                        <Info class="w-4 h-4 text-info shrink-0" />
                        OwnerRez Mode works immediately via 2-way iCal below. Enable 1-click OAuth
                        API + Webhooks anytime.
                      </span>
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs"
                        onClick={() => setShowSetupDetails((v) => !v)}
                      >
                        {showSetupDetails() ? "Hide Setup" : "OAuth Setup Details"}
                      </button>
                    </div>
                    <Show when={showSetupDetails()}>
                      <div class="pt-2 border-t border-base-300 space-y-1.5 text-[11px] opacity-85">
                        <p>
                          Register an OAuth App in OwnerRez (Settings → Developer/API → OAuth Apps)
                          and add <code>OWNERREZ_CLIENT_ID</code>,{" "}
                          <code>OWNERREZ_CLIENT_SECRET</code>, and optional{" "}
                          <code>OWNERREZ_WEBHOOK_SECRET</code> to your API environment:
                        </p>
                        <p>
                          <strong>Redirect URI:</strong> <code>{data().oauthRedirectUri}</code>
                        </p>
                        <p>
                          <strong>Webhook URL:</strong> <code>{data().webhookUrl}</code>
                        </p>
                      </div>
                    </Show>
                  </div>
                </Show>
              </div>

              {/* 3. Per-Property Management & Sync Configuration */}
              <div class="space-y-3">
                <div>
                  <h3 class="font-bold text-base flex items-center gap-2">
                    <Building2 class="w-4 h-4 text-primary" /> Per-Property Management &amp; Sync (
                    {data().properties.length})
                  </h3>
                  <p class="text-xs opacity-75">
                    Pick <strong>VMP Managed</strong> or <strong>OwnerRez Managed</strong> for each
                    property. Guests always book &amp; pay on VMP seamlessly.
                  </p>
                </div>

                <Show
                  when={data().properties.length > 0}
                  fallback={
                    <div class="card bg-base-100 border border-base-300 p-8 text-center text-sm opacity-75">
                      You haven&apos;t created any properties yet. Create a listing first to
                      configure VMP or OwnerRez management.
                    </div>
                  }
                >
                  <div class="space-y-4">
                    <For each={data().properties}>
                      {(prop) => {
                        const draft = () => getDraft(prop);
                        const isOwnerRez = () => draft().managementMode === "OWNERREZ";

                        return (
                          <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                            <div class="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div class="flex items-center gap-2 flex-wrap">
                                  <h4 class="font-bold text-sm">{prop.title}</h4>
                                  <span
                                    class={`badge badge-xs ${
                                      prop.managementMode === "OWNERREZ"
                                        ? "badge-secondary"
                                        : "badge-primary badge-outline"
                                    }`}
                                  >
                                    {prop.managementMode === "OWNERREZ"
                                      ? "OwnerRez Managed"
                                      : "VMP Managed"}
                                  </span>
                                </div>
                                <p class="text-xs opacity-70">
                                  {prop.city}, {prop.stateProvince} · Status: {prop.status}
                                  <Show when={prop.ownerrezSyncedAt}>
                                    {" "}
                                    · Last OwnerRez sync: {formatUsDate(prop.ownerrezSyncedAt)}
                                  </Show>
                                </p>
                              </div>

                              <div class="join">
                                <button
                                  type="button"
                                  class={`btn btn-xs join-item ${
                                    !isOwnerRez() ? "btn-primary" : "btn-ghost border border-base-300"
                                  }`}
                                  onClick={() => updateDraft(prop.id, { managementMode: "VMP" })}
                                >
                                  VMP Managed
                                </button>
                                <button
                                  type="button"
                                  class={`btn btn-xs join-item ${
                                    isOwnerRez()
                                      ? "btn-secondary"
                                      : "btn-ghost border border-base-300"
                                  }`}
                                  onClick={() =>
                                    updateDraft(prop.id, { managementMode: "OWNERREZ" })
                                  }
                                >
                                  OwnerRez Managed
                                </button>
                              </div>
                            </div>

                            <Show when={prop.ownerrezSyncError}>
                              {(errMsg) => (
                                <div class="alert alert-warning py-2 text-xs">
                                  <AlertTriangle class="w-4 h-4 shrink-0" />
                                  <span>Last sync note: {errMsg()}</span>
                                </div>
                              )}
                            </Show>

                            <Show when={isOwnerRez()}>
                              <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-3">
                                <p class="text-xs opacity-80">
                                  <strong>OwnerRez Mode Active:</strong> Guests still book &amp; pay
                                  on VMP. VMP automated guest messages and AI seasonal pricing
                                  auto-updates are automatically paused for this listing so OwnerRez
                                  stays your single source of truth.
                                </p>

                                <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                  {/* OAuth Property Mapping */}
                                  <Show when={data().connected && remoteProperties().length > 0}>
                                    <label class="form-control">
                                      <span class="label-text text-xs font-semibold mb-1">
                                        Linked OwnerRez Property (API Push &amp; Webhooks)
                                      </span>
                                      <select
                                        class="select select-bordered select-sm w-full"
                                        value={draft().ownerrezPropertyId}
                                        onChange={(e) =>
                                          updateDraft(prop.id, {
                                            ownerrezPropertyId: e.currentTarget.value,
                                          })
                                        }
                                      >
                                        <option value="">— Select OwnerRez Property —</option>
                                        <For each={remoteProperties()}>
                                          {(rp) => (
                                            <option value={rp.id}>
                                              {rp.name}
                                              {rp.city ? ` (${rp.city}, ${rp.state ?? ""})` : ""}
                                            </option>
                                          )}
                                        </For>
                                      </select>
                                    </label>
                                  </Show>

                                  {/* Step 1: Import OwnerRez iCal */}
                                  <label class="form-control">
                                    <span class="label-text text-xs font-semibold mb-1">
                                      OwnerRez iCal Import URL (Blocks OwnerRez Dates in VMP)
                                    </span>
                                    <input
                                      type="text"
                                      placeholder="https://app.ownerrez.com/feeds/ical/..."
                                      class="input input-bordered input-sm w-full"
                                      value={draft().ownerrezIcalUrl}
                                      onInput={(e) =>
                                        updateDraft(prop.id, {
                                          ownerrezIcalUrl: e.currentTarget.value,
                                        })
                                      }
                                    />
                                  </label>

                                  {/* Step 2: Export VMP iCal to OwnerRez */}
                                  <div class="form-control">
                                    <span class="label-text text-xs font-semibold mb-1">
                                      VMP Calendar Export URL (Paste into OwnerRez Calendar Import)
                                    </span>
                                    <div class="join w-full">
                                      <input
                                        type="text"
                                        readonly
                                        class="input input-bordered input-sm join-item w-full text-xs bg-base-100"
                                        value={prop.icalExportUrl}
                                      />
                                      <button
                                        type="button"
                                        class="btn btn-sm join-item btn-ghost border border-base-300"
                                        onClick={() => void handleCopy(prop.id, prop.icalExportUrl)}
                                      >
                                        <Show
                                          when={copiedId() === prop.id}
                                          fallback={<Copy class="w-3.5 h-3.5" />}
                                        >
                                          <Check class="w-3.5 h-3.5 text-success" />
                                        </Show>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </Show>

                            <div class="flex flex-wrap items-center justify-end gap-2">
                              <Show
                                when={
                                  prop.managementMode === "OWNERREZ" &&
                                  (prop.ownerrezPropertyId || prop.ownerrezIcalUrl)
                                }
                              >
                                <button
                                  type="button"
                                  class="btn btn-ghost btn-xs gap-1"
                                  disabled={syncingPropId() === prop.id}
                                  onClick={() => void handleSyncNow(prop)}
                                >
                                  <ActionLabel
                                    pending={syncingPropId() === prop.id}
                                    done={actionFb.isDone(`sync-${prop.id}`)}
                                    idle="Sync Now"
                                    pendingText="Syncing..."
                                    doneText="Synced!"
                                    idleIcon={<RefreshCw class="w-3.5 h-3.5" />}
                                  />
                                </button>
                              </Show>
                              <button
                                type="button"
                                class={`btn btn-xs ${
                                  actionFb.isDone(`save-${prop.id}`) ? "btn-success" : "btn-primary"
                                }`}
                                disabled={savingPropId() === prop.id}
                                onClick={() => void handleSaveProperty(prop)}
                              >
                                <ActionLabel
                                  pending={savingPropId() === prop.id}
                                  done={actionFb.isDone(`save-${prop.id}`)}
                                  idle={isOwnerRez() ? "Save & Sync" : "Save Mode"}
                                  pendingText="Saving..."
                                  doneText="Saved!"
                                />
                              </button>
                            </div>
                          </div>
                        );
                      }}
                    </For>
                  </div>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </Show>
    </section>
  );
}
