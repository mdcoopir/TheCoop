import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  MessageSquare,
  Send,
  Sparkles,
  Zap,
  RefreshCw,
  Clock,
  CheckCircle2,
  Trash2,
  ExternalLink,
  Mail,
  Smartphone,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { useAuth } from "~/lib/auth-context";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

type AutomationTriggerType =
  | "BOOKING_CONFIRMED"
  | "PRE_CHECKIN"
  | "MID_STAY"
  | "POST_CHECKOUT";

interface ConversationSummary {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  coverPhotoUrl: string | null;
  bookingId: string | null;
  bookingStatus: string | null;
  checkIn: string | null;
  checkOut: string | null;
  subject: string;
  myRole: "GUEST" | "HOST";
  counterpartName: string;
  lastMessagePreview: string;
  lastMessageAutomated: boolean;
  lastMessageAt: string;
  isUnread: boolean;
}

interface ThreadDetail {
  id: string;
  propertyId: string;
  bookingId: string | null;
  subject: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  bookingStatus: string | null;
  checkIn: string | null;
  checkOut: string | null;
  guestCount: number | null;
  myRole: "GUEST" | "HOST";
  guestName: string;
  hostName: string;
  recipientChannels?: {
    emailAvailable: boolean;
    emailOptedOut: boolean;
    smsAvailable: boolean;
    smsOptedOut: boolean;
  };
  deliveryConfig?: {
    emailMode: "off" | "mock" | "resend" | "sendgrid";
    smsMode: "off" | "mock" | "twilio";
  };
}

interface ThreadMessage {
  id: string;
  senderId: string;
  senderRole: "GUEST" | "HOST";
  senderName: string;
  body: string;
  isAutomated: boolean;
  automationTrigger: string | null;
  sentViaEmail?: boolean;
  sentViaSms?: boolean;
  emailDeliveryStatus?: string | null;
  smsDeliveryStatus?: string | null;
  isMine: boolean;
  createdAt: string;
}

interface SavedAutomationTemplate {
  id: string;
  propertyId: string | null;
  triggerType: AutomationTriggerType;
  offsetHours: number;
  title: string;
  bodyTemplate: string;
  isEnabled: boolean;
  sendEmail?: boolean;
  sendSms?: boolean;
  updatedAt: string;
}

interface StarterTemplate {
  triggerType: AutomationTriggerType;
  label: string;
  description: string;
  defaultOffsetHours: number;
  title: string;
  bodyTemplate: string;
}

interface HostPropertyOption {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
}

interface RecentDispatch {
  id: string;
  bookingId: string;
  triggerType: string;
  dispatchedAt: string;
  propertyTitle: string;
}

const TRIGGER_LABELS: Record<string, string> = {
  BOOKING_CONFIRMED: "Booking Confirmed",
  PRE_CHECKIN: "Pre-Check-In",
  MID_STAY: "Mid-Stay Check-In",
  POST_CHECKOUT: "Post-Checkout",
};

function renderPreview(template: string, propertyTitle?: string): string {
  const sample: Record<string, string> = {
    "{{guest_name}}": "Alex",
    "{{host_name}}": "Morgan",
    "{{property_title}}": propertyTitle || "Red Rock Canyon Villa",
    "{{city}}": "Sedona",
    "{{state}}": "AZ",
    "{{address}}": "735 Jordan Rd",
    "{{check_in}}": "2027-07-10",
    "{{check_out}}": "2027-07-14",
    "{{guest_count}}": "4",
  };
  let out = template;
  for (const [k, v] of Object.entries(sample)) {
    out = out.split(k).join(v);
  }
  return out;
}

export function MessagesPanel(props: {
  embedded?: boolean;
  initialSubTab?: "inbox" | "automations";
}) {
  const { user, firebaseUser, loading, getIdToken } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const canHost = () => {
    const r = user()?.role;
    return r === "HOST" || r === "BOTH" || r === "ADMIN";
  };

  const isHostPlus = () => {
    const u = user();
    if (!u) return false;
    return typeof u.hasHostPlus === "boolean" ? u.hasHostPlus : u.tier === "PREMIUM";
  };

  const [activeTab, setActiveTab] = createSignal<"inbox" | "automations">(
    props.initialSubTab ?? "inbox"
  );
  const [roleFilter, setRoleFilter] = createSignal<"ALL" | "GUEST" | "HOST">("ALL");

  // Inbox State
  const [conversationsList, setConversationsList] = createSignal<ConversationSummary[]>([]);
  const [loadingInbox, setLoadingInbox] = createSignal(true);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [activeThread, setActiveThread] = createSignal<ThreadDetail | null>(null);
  const [messages, setMessages] = createSignal<ThreadMessage[]>([]);
  const [loadingThread, setLoadingThread] = createSignal(false);
  const [replyDraft, setReplyDraft] = createSignal("");
  const [replySendEmail, setReplySendEmail] = createSignal(false);
  const [replySendSms, setReplySendSms] = createSignal(false);
  const [sendingReply, setSendingReply] = createSignal(false);
  const actionFb = createActionFeedback();
  const [aiReplyNotes, setAiReplyNotes] = createSignal("");
  const [draftingAiReply, setDraftingAiReply] = createSignal(false);
  const [showAiReplyUpgrade, setShowAiReplyUpgrade] = createSignal(false);
  const [aiReplyBtnEl, setAiReplyBtnEl] = createSignal<HTMLElement | null>(null);

  // Automations State
  const [savedTemplates, setSavedTemplates] = createSignal<SavedAutomationTemplate[]>([]);
  const [starterTemplates, setStarterTemplates] = createSignal<StarterTemplate[]>([]);
  const [mergeTags, setMergeTags] = createSignal<Array<{ tag: string; description: string }>>([]);
  const [hostProperties, setHostProperties] = createSignal<HostPropertyOption[]>([]);
  const [recentDispatches, setRecentDispatches] = createSignal<RecentDispatch[]>([]);
  const [automationDeliveryConfig, setAutomationDeliveryConfig] = createSignal<{
    emailMode: string;
    smsMode: string;
  } | null>(null);
  const [loadingAutomations, setLoadingAutomations] = createSignal(false);
  const [scopePropertyId, setScopePropertyId] = createSignal<string>("ALL");
  const [editingTrigger, setEditingTrigger] =
    createSignal<AutomationTriggerType>("BOOKING_CONFIRMED");
  const [tplTitle, setTplTitle] = createSignal("");
  const [tplBody, setTplBody] = createSignal("");
  const [tplOffsetHours, setTplOffsetHours] = createSignal(0);
  const [tplEnabled, setTplEnabled] = createSignal(true);
  const [tplSendEmail, setTplSendEmail] = createSignal(true);
  const [tplSendSms, setTplSendSms] = createSignal(false);
  const [savingTemplate, setSavingTemplate] = createSignal(false);
  const [runningDue, setRunningDue] = createSignal(false);
  const [aiTemplateNotes, setAiTemplateNotes] = createSignal("");
  const [draftingAiTemplate, setDraftingAiTemplate] = createSignal(false);
  const [showAiTemplateUpgrade, setShowAiTemplateUpgrade] = createSignal(false);
  const [aiTemplateBtnEl, setAiTemplateBtnEl] = createSignal<HTMLElement | null>(null);

  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Sync URL query params (?tab=automations, ?conversation=<id>, ?propertyId=...&bookingId=...)
  createEffect(
    () => ({
      tab: typeof searchParams.tab === "string" ? searchParams.tab : null,
      conv: typeof searchParams.conversation === "string" ? searchParams.conversation : null,
    }),
    ({ tab, conv }) => {
      if (tab === "automations" && canHost()) {
        setActiveTab("automations");
      }
      if (conv) {
        setSelectedId(conv);
      }
    }
  );

  const loadConversations = async () => {
    setLoadingInbox(true);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/messages/conversations?role=${roleFilter()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { conversations?: ConversationSummary[] };
        const items = data.conversations ?? [];
        setConversationsList(items);
        if (!selectedId() && items.length > 0) {
          setSelectedId(items[0]!.id);
        }
      }
    } finally {
      setLoadingInbox(false);
    }
  };

  const loadThread = async (id: string) => {
    setLoadingThread(true);
    setShowAiReplyUpgrade(false);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/conversations/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          conversation: ThreadDetail;
          messages: ThreadMessage[];
        };
        setActiveThread(data.conversation);
        setMessages(data.messages);
        setConversationsList((prev) =>
          prev.map((c) => (c.id === id ? { ...c, isUnread: false } : c))
        );
      }
    } finally {
      setLoadingThread(false);
    }
  };

  const loadAutomations = async () => {
    if (!canHost()) return;
    setLoadingAutomations(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          templates?: SavedAutomationTemplate[];
          starterTemplates?: StarterTemplate[];
          mergeTags?: Array<{ tag: string; description: string }>;
          properties?: HostPropertyOption[];
          recentDispatches?: RecentDispatch[];
          deliveryConfig?: { emailMode: string; smsMode: string };
        };
        setSavedTemplates(data.templates ?? []);
        setStarterTemplates(data.starterTemplates ?? []);
        setMergeTags(data.mergeTags ?? []);
        setHostProperties(data.properties ?? []);
        setRecentDispatches(data.recentDispatches ?? []);
        if (data.deliveryConfig) setAutomationDeliveryConfig(data.deliveryConfig);
      }
    } finally {
      setLoadingAutomations(false);
    }
  };

  // Initial load & deep-link ?propertyId=...&bookingId=...
  createEffect(
    () => ({
      currentUser: user(),
      filter: roleFilter(),
    }),
    ({ currentUser }) => {
      if (!currentUser) {
        setLoadingInbox(false);
        return;
      }
      void loadConversations();
      if (canHost()) {
        void loadAutomations();
      }
    }
  );

  // Open or create a booking/property conversation from query params
  createEffect(
    () => ({
      currentUser: user(),
      propertyId: typeof searchParams.propertyId === "string" ? searchParams.propertyId : null,
      bookingId: typeof searchParams.bookingId === "string" ? searchParams.bookingId : null,
    }),
    ({ currentUser, propertyId, bookingId }) => {
      if (!currentUser || !propertyId) return;
      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/messages/conversations`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              propertyId,
              ...(bookingId ? { bookingId } : {}),
            }),
          });
          const data = (await res.json()) as { conversationId?: string; error?: string };
          if (res.ok && data.conversationId) {
            setSelectedId(data.conversationId);
            setActiveTab("inbox");
            setSearchParams({
              propertyId: undefined,
              bookingId: undefined,
              conversation: data.conversationId,
            });
            await loadConversations();
            await loadThread(data.conversationId);
          } else if (data.error) {
            setFeedback({ type: "error", text: data.error });
          }
        } catch {
          setFeedback({ type: "error", text: "Unable to open conversation right now." });
        }
      })();
    }
  );

  createEffect(
    () => ({ id: selectedId(), currentUser: user() }),
    ({ id, currentUser }) => {
      if (id && currentUser) {
        void loadThread(id);
      }
    }
  );

  // Sync automation editor fields whenever scope or trigger changes
  const activeSavedTemplate = createMemo(() => {
    const scope = scopePropertyId() === "ALL" ? null : scopePropertyId();
    return (
      savedTemplates().find(
        (t) => t.triggerType === editingTrigger() && t.propertyId === scope
      ) ?? null
    );
  });

  createEffect(
    () => ({
      trigger: editingTrigger(),
      saved: activeSavedTemplate(),
      starters: starterTemplates(),
    }),
    ({ trigger, saved, starters }) => {
      setShowAiTemplateUpgrade(false);
      if (saved) {
        setTplTitle(saved.title);
        setTplBody(saved.bodyTemplate);
        setTplOffsetHours(saved.offsetHours);
        setTplEnabled(saved.isEnabled);
        setTplSendEmail(saved.sendEmail ?? true);
        setTplSendSms(saved.sendSms ?? false);
      } else {
        const starter = starters.find((s) => s.triggerType === trigger);
        setTplTitle(starter?.title ?? "");
        setTplBody(starter?.bodyTemplate ?? "");
        setTplOffsetHours(starter?.defaultOffsetHours ?? 0);
        setTplEnabled(true);
        setTplSendEmail(true);
        setTplSendSms(trigger === "PRE_CHECKIN");
      }
    }
  );

  const handleSendReply = async (e: Event) => {
    e.preventDefault();
    const id = selectedId();
    const text = replyDraft().trim();
    if (!id || !text) return;

    setSendingReply(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/conversations/${id}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          body: text,
          sendEmail: activeThread()?.myRole === "HOST" ? replySendEmail() : false,
          sendSms: activeThread()?.myRole === "HOST" ? replySendSms() : false,
        }),
      });
      const data = (await res.json()) as { message?: ThreadMessage; error?: string };
      if (!res.ok || !data.message) {
        setFeedback({ type: "error", text: data.error || "Unable to send message." });
        return;
      }
      setMessages((prev) => [...prev, data.message!]);
      setReplyDraft("");
      actionFb.markDone("sendReply");
      setConversationsList((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                lastMessagePreview: data.message!.body,
                lastMessageAutomated: false,
                lastMessageAt: data.message!.createdAt,
                isUnread: false,
              }
            : c
        )
      );
    } catch {
      setFeedback({ type: "error", text: "Network error sending message." });
    } finally {
      setSendingReply(false);
    }
  };

  const handleAiDraftReply = async () => {
    const id = selectedId();
    if (!id) return;
    setFeedback(null);
    setShowAiReplyUpgrade(false);

    if (!isHostPlus()) {
      setShowAiReplyUpgrade(true);
      return;
    }

    setDraftingAiReply(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/conversations/${id}/ai-reply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(aiReplyNotes().trim() ? { hostNotes: aiReplyNotes().trim() } : {}),
        }),
      });
      const data = (await res.json()) as { draft?: string; code?: string; error?: string };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setShowAiReplyUpgrade(true);
        return;
      }
      if (!res.ok || !data.draft) {
        setFeedback({ type: "error", text: data.error || "Unable to draft AI reply." });
        return;
      }
      setReplyDraft(data.draft);
    } catch {
      setFeedback({ type: "error", text: "Network error drafting AI reply." });
    } finally {
      setDraftingAiReply(false);
    }
  };

  const handleSaveTemplate = async (e: Event) => {
    e.preventDefault();
    setSavingTemplate(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          triggerType: editingTrigger(),
          propertyId: scopePropertyId() === "ALL" ? null : scopePropertyId(),
          offsetHours: editingTrigger() === "BOOKING_CONFIRMED" ? 0 : tplOffsetHours(),
          title: tplTitle().trim(),
          bodyTemplate: tplBody().trim(),
          isEnabled: tplEnabled(),
          sendEmail: tplSendEmail(),
          sendSms: tplSendSms(),
        }),
      });
      const data = (await res.json()) as {
        template?: SavedAutomationTemplate;
        error?: string;
      };
      if (!res.ok || !data.template) {
        setFeedback({ type: "error", text: data.error || "Unable to save automated message." });
        return;
      }
      await loadAutomations();
      actionFb.markDone("saveTemplate");
      setFeedback({
        type: "success",
        text: `Saved ${TRIGGER_LABELS[editingTrigger()]} automation (${
          tplEnabled() ? "Active" : "Paused"
        }).`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving automated message." });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await loadAutomations();
        setFeedback({ type: "success", text: "Removed custom automation template." });
      }
    } catch {
      setFeedback({ type: "error", text: "Unable to delete template." });
    }
  };

  const handleAiDraftTemplate = async () => {
    setFeedback(null);
    setShowAiTemplateUpgrade(false);
    if (!isHostPlus()) {
      setShowAiTemplateUpgrade(true);
      return;
    }

    setDraftingAiTemplate(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations/ai-draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          triggerType: editingTrigger(),
          propertyId: scopePropertyId() === "ALL" ? null : scopePropertyId(),
          ...(aiTemplateNotes().trim() ? { extraNotes: aiTemplateNotes().trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        title?: string;
        bodyTemplate?: string;
        code?: string;
        error?: string;
      };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setShowAiTemplateUpgrade(true);
        return;
      }
      if (!res.ok || !data.bodyTemplate) {
        setFeedback({ type: "error", text: data.error || "Unable to draft template with AI." });
        return;
      }
      if (data.title) setTplTitle(data.title);
      setTplBody(data.bodyTemplate);
    } catch {
      setFeedback({ type: "error", text: "Network error drafting template." });
    } finally {
      setDraftingAiTemplate(false);
    }
  };

  const handleRunDueAutomations = async () => {
    setRunningDue(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations/run-due`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        summary?: { checked: number; dispatched: number; skipped: number };
        error?: string;
      };
      if (!res.ok || !data.summary) {
        setFeedback({ type: "error", text: data.error || "Failed to run automated messages." });
        return;
      }
      actionFb.markDone("runDue");
      setFeedback({
        type: "success",
        text: `Checked ${data.summary.checked} scheduled trigger(s) — sent ${data.summary.dispatched} due message(s).`,
      });
      await Promise.all([loadAutomations(), loadConversations()]);
    } catch {
      setFeedback({ type: "error", text: "Network error running scheduled automations." });
    } finally {
      setRunningDue(false);
    }
  };

  const activeScopePropertyTitle = () =>
    hostProperties().find((p) => p.id === scopePropertyId())?.title;

  const innerContent = (
    <>
      {/* Header & Tab Switcher */}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Show
            when={props.embedded}
            fallback={
              <h1 class="text-2xl font-bold flex items-center gap-2">
                <MessageSquare class="w-6 h-6 text-primary" /> Guest &amp; Host Messages
              </h1>
            }
          >
            <h2 class="text-xl font-bold flex items-center gap-2">
              <MessageSquare class="w-5 h-5 text-primary" /> Guest &amp; Host Messages
            </h2>
          </Show>
          <p class="text-sm opacity-75">
            Direct messaging between guests and hosts, plus automated check-in &amp; checkout
            messaging templates.
          </p>
        </div>

        <Show when={canHost()}>
          <div class="join">
            <button
              type="button"
              class={`btn btn-sm join-item gap-1.5 ${
                activeTab() === "inbox" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setActiveTab("inbox")}
            >
              <MessageSquare class="w-4 h-4" /> Inbox
            </button>
            <button
              type="button"
              class={`btn btn-sm join-item gap-1.5 ${
                activeTab() === "automations" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setActiveTab("automations")}
            >
              <Zap class="w-4 h-4" /> Automated Messages
            </button>
          </div>
        </Show>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm py-2.5`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show when={!loading()} fallback={<div class="skeleton h-96 w-full rounded-box" />}>
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to view your messages</p>
              <div>
                <a href="/login?redirect=/messages" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          {/* =============================================================== */}
          {/* TAB 1: UNIFIED INBOX                                            */}
          {/* =============================================================== */}
          <Show when={activeTab() === "inbox"}>
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
              {/* Left Sidebar: Conversations */}
              <aside class="lg:col-span-4 card bg-base-100 border border-base-300 shadow-sm flex flex-col overflow-hidden">
                <div class="p-3 border-b border-base-200 flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1">
                    <For each={["ALL", "GUEST", "HOST"] as const}>
                      {(r) => (
                        <Show when={r !== "HOST" || canHost()}>
                          <button
                            type="button"
                            class={`btn btn-xs ${
                              roleFilter() === r ? "btn-primary" : "btn-ghost"
                            }`}
                            onClick={() => setRoleFilter(r)}
                          >
                            {r === "ALL" ? "All" : r === "GUEST" ? "As Guest" : "As Host"}
                          </button>
                        </Show>
                      )}
                    </For>
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    title="Refresh inbox"
                    onClick={() => void loadConversations()}
                  >
                    <RefreshCw class="w-3.5 h-3.5" />
                  </button>
                </div>

                <div class="flex-1 overflow-y-auto divide-y divide-base-200">
                  <Show
                    when={!loadingInbox()}
                    fallback={
                      <div class="p-4 space-y-3">
                        <div class="skeleton h-16 w-full" />
                        <div class="skeleton h-16 w-full" />
                      </div>
                    }
                  >
                    <Show
                      when={conversationsList().length > 0}
                      fallback={
                        <div class="p-6 text-center space-y-2 text-sm opacity-75">
                          <p class="font-semibold">No messages yet</p>
                          <p class="text-xs">
                            Start a conversation from any property page or from your upcoming stays
                            in My Trips.
                          </p>
                          <a href="/search" class="btn btn-primary btn-xs mt-1">
                            Explore Properties
                          </a>
                        </div>
                      }
                    >
                      <For each={conversationsList()}>
                        {(conv) => (
                          <button
                            type="button"
                            class={`w-full text-left p-3 flex items-start gap-3 transition hover:bg-base-200/60 ${
                              selectedId() === conv.id ? "bg-primary/10" : ""
                            }`}
                            onClick={() => setSelectedId(conv.id)}
                          >
                            <div class="w-11 h-11 rounded-lg bg-base-200 overflow-hidden shrink-0">
                              <Show
                                when={conv.coverPhotoUrl}
                                fallback={
                                  <div class="w-full h-full flex items-center justify-center text-[10px] opacity-50">
                                    Home
                                  </div>
                                }
                              >
                                {(url) => (
                                  <img
                                    src={url()}
                                    alt={conv.propertyTitle}
                                    class="w-full h-full object-cover"
                                  />
                                )}
                              </Show>
                            </div>
                            <div class="min-w-0 flex-1 space-y-0.5">
                              <div class="flex items-center justify-between gap-2">
                                <span class="font-bold text-xs truncate">
                                  {conv.counterpartName}
                                </span>
                                <div class="flex items-center gap-1 shrink-0">
                                  <Show when={conv.isUnread}>
                                    <span
                                      class="w-2 h-2 rounded-full bg-primary"
                                      title="Unread"
                                    />
                                  </Show>
                                  <span class="badge badge-ghost badge-xs text-[10px]">
                                    {conv.myRole === "HOST" ? "Host" : "Guest"}
                                  </span>
                                </div>
                              </div>
                              <p class="text-xs font-medium truncate opacity-90">
                                {conv.propertyTitle}
                              </p>
                              <Show when={conv.checkIn && conv.checkOut}>
                                <p class="text-[10px] opacity-60">
                                  {formatUsDate(conv.checkIn)} → {formatUsDate(conv.checkOut)}
                                </p>
                              </Show>
                              <p class="text-[11px] opacity-70 truncate">
                                <Show when={conv.lastMessageAutomated}>
                                  <span class="text-primary font-semibold mr-1">[Auto]</span>
                                </Show>
                                {conv.lastMessagePreview || "No messages yet"}
                              </p>
                            </div>
                          </button>
                        )}
                      </For>
                    </Show>
                  </Show>
                </div>
              </aside>

              {/* Right Pane: Active Conversation */}
              <section class="lg:col-span-8 card bg-base-100 border border-base-300 shadow-sm flex flex-col overflow-hidden">
                <Show
                  when={activeThread()}
                  fallback={
                    <div class="flex-1 flex items-center justify-center p-8 text-center opacity-70 text-sm">
                      <Show
                        when={!loadingThread()}
                        fallback={<span class="loading loading-spinner loading-md" />}
                      >
                        Select a conversation on the left to read and reply.
                      </Show>
                    </div>
                  }
                >
                  {(thread) => (
                    <>
                      {/* Thread Header */}
                      <div class="p-4 border-b border-base-200 flex flex-wrap items-center justify-between gap-2 bg-base-200/40">
                        <div>
                          <h2 class="font-bold text-sm flex items-center gap-2">
                            <span>{thread().propertyTitle}</span>
                            <Show when={thread().bookingStatus}>
                              <span class="badge badge-primary badge-outline badge-xs">
                                {thread().bookingStatus === "CONFIRMED"
                                  ? "Reserved"
                                  : thread().bookingStatus}
                              </span>
                            </Show>
                          </h2>
                          <p class="text-xs opacity-70">
                            {thread().propertyCity}, {thread().propertyState}
                            <Show when={thread().checkIn && thread().checkOut}>
                              {" · "}
                              {formatUsDate(thread().checkIn)} to {formatUsDate(thread().checkOut)}
                            </Show>
                            {" · "}
                            {thread().myRole === "HOST"
                              ? `Guest: ${thread().guestName}`
                              : `Host: ${thread().hostName}`}
                          </p>
                        </div>
                        <a
                          href={`/properties/${thread().propertyId}`}
                          class="btn btn-ghost btn-xs gap-1"
                        >
                          <ExternalLink class="w-3.5 h-3.5" /> View Property
                        </a>
                      </div>

                      {/* Messages Timeline */}
                      <div class="flex-1 overflow-y-auto p-4 space-y-3 max-h-[420px]">
                        <Show
                          when={messages().length > 0}
                          fallback={
                            <p class="text-xs text-center opacity-60 py-8">
                              Send a message below to start the conversation.
                            </p>
                          }
                        >
                          <For each={messages()}>
                            {(msg) => (
                              <div class={`chat ${msg.isMine ? "chat-end" : "chat-start"}`}>
                                <div class="chat-header text-[11px] opacity-70 mb-0.5 flex items-center gap-1.5">
                                  <span class="font-semibold">{msg.senderName}</span>
                                  <Show when={msg.isAutomated}>
                                    <span class="badge badge-secondary badge-outline badge-xs gap-0.5">
                                      <Zap class="w-2.5 h-2.5" />
                                      Auto
                                      {msg.automationTrigger
                                        ? ` · ${TRIGGER_LABELS[msg.automationTrigger] ?? msg.automationTrigger}`
                                        : ""}
                                    </span>
                                  </Show>
                                  <time class="opacity-60">
                                    {new Date(msg.createdAt).toLocaleString()}
                                  </time>
                                </div>
                                <div
                                  class={`chat-bubble text-sm whitespace-pre-wrap ${
                                    msg.isMine ? "chat-bubble-primary" : ""
                                  }`}
                                >
                                  {msg.body}
                                </div>
                                <Show when={msg.emailDeliveryStatus || msg.smsDeliveryStatus}>
                                  <div class="chat-footer opacity-75 text-[10px] mt-0.5 flex flex-wrap items-center gap-1.5">
                                    <Show when={msg.emailDeliveryStatus}>
                                      {(st) => (
                                        <span class="inline-flex items-center gap-0.5">
                                          <Mail class="w-2.5 h-2.5" />
                                          {st() === "SENT"
                                            ? "Emailed"
                                            : st() === "MOCK_SENT"
                                            ? "Emailed (Test)"
                                            : st() === "SKIPPED_OPT_OUT"
                                            ? "Email opted out"
                                            : st() === "SKIPPED_OFF"
                                            ? "Email provider off"
                                            : "Email not sent"}
                                        </span>
                                      )}
                                    </Show>
                                    <Show when={msg.smsDeliveryStatus}>
                                      {(st) => (
                                        <span class="inline-flex items-center gap-0.5">
                                          <Smartphone class="w-2.5 h-2.5" />
                                          {st() === "SENT"
                                            ? "Texted (SMS)"
                                            : st() === "MOCK_SENT"
                                            ? "Texted (Test)"
                                            : st() === "SKIPPED_OPT_OUT"
                                            ? "SMS opted out"
                                            : st() === "SKIPPED_UNVERIFIED"
                                            ? "Phone unverified"
                                            : st() === "SKIPPED_OFF"
                                            ? "SMS provider off"
                                            : "SMS not sent"}
                                        </span>
                                      )}
                                    </Show>
                                  </div>
                                </Show>
                              </div>
                            )}
                          </For>
                        </Show>
                      </div>

                      {/* Host Plus AI Reply Bar (visible to hosts in host threads) */}
                      <Show when={thread().myRole === "HOST"}>
                        <div class="px-4 pt-3 pb-2 border-t border-base-200 bg-base-200/30 space-y-2">
                          <div class="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              placeholder="Optional note for AI reply (e.g. early check-in at 1 PM is fine)"
                              class="input input-bordered input-xs flex-1 min-w-[200px] bg-base-100"
                              value={aiReplyNotes()}
                              onInput={(e) => setAiReplyNotes(e.currentTarget.value)}
                            />
                            <button
                              type="button"
                              class={`btn btn-secondary btn-outline btn-xs gap-1 ${
                                showAiReplyUpgrade() ? "ring-2 ring-warning border-warning" : ""
                              }`}
                              disabled={draftingAiReply()}
                              onClick={(e) => {
                                setAiReplyBtnEl(e.currentTarget);
                                void handleAiDraftReply();
                              }}
                            >
                              <Sparkles class="w-3.5 h-3.5" />
                              {draftingAiReply() ? "Drafting..." : "AI Draft Reply"}
                            </button>
                          </div>
                          <Show when={showAiReplyUpgrade()}>
                            <AnchoredPlusCallout
                              plan="HOST_PLUS"
                              featureName="AI Draft Reply"
                              returnTo={`/messages?conversation=${thread().id}`}
                              headline="Draft instant guest replies with Host Plus AI"
                              detail="Host Plus unlocks AI guest reply drafting, AI automated message templates, AI listing copy & trip highlights, plus discounts on Host Listing Boosts and ads."
                              anchorEl={aiReplyBtnEl()}
                              pointerAlign="right"
                              onDismiss={() => setShowAiReplyUpgrade(false)}
                            />
                          </Show>
                        </div>
                      </Show>

                      {/* Composer */}
                      <form
                        onSubmit={(e) => void handleSendReply(e)}
                        class="p-3 border-t border-base-200 space-y-2"
                      >
                        <Show when={thread().myRole === "HOST"}>
                          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            <span class="font-semibold opacity-75">Deliver via:</span>
                            <span class="badge badge-ghost badge-xs gap-1">
                              <MessageSquare class="w-3 h-3" /> In-App Inbox
                            </span>
                            <label class="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                class="checkbox checkbox-primary checkbox-xs"
                                checked={replySendEmail()}
                                disabled={thread().recipientChannels?.emailOptedOut}
                                onChange={(e) => setReplySendEmail(e.currentTarget.checked)}
                              />
                              <Mail class="w-3.5 h-3.5 opacity-75" />
                              <span>
                                Email
                                <Show when={thread().recipientChannels?.emailOptedOut}>
                                  <span class="text-[10px] opacity-60"> (guest opted out)</span>
                                </Show>
                              </span>
                            </label>
                            <label class="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                class="checkbox checkbox-primary checkbox-xs"
                                checked={replySendSms()}
                                disabled={
                                  thread().recipientChannels?.smsOptedOut ||
                                  thread().recipientChannels?.smsAvailable === false
                                }
                                onChange={(e) => setReplySendSms(e.currentTarget.checked)}
                              />
                              <Smartphone class="w-3.5 h-3.5 opacity-75" />
                              <span>
                                Text (SMS)
                                <Show when={thread().recipientChannels?.smsOptedOut}>
                                  <span class="text-[10px] opacity-60"> (guest opted out)</span>
                                </Show>
                                <Show
                                  when={
                                    !thread().recipientChannels?.smsOptedOut &&
                                    thread().recipientChannels?.smsAvailable === false
                                  }
                                >
                                  <span class="text-[10px] opacity-60"> (phone unverified)</span>
                                </Show>
                              </span>
                            </label>
                            <Show
                              when={
                                thread().deliveryConfig?.emailMode === "mock" ||
                                thread().deliveryConfig?.smsMode === "mock"
                              }
                            >
                              <span class="badge badge-info badge-outline badge-xs">
                                Test/Mock Delivery Active
                              </span>
                            </Show>
                          </div>
                        </Show>
                        <div class="flex gap-2 items-end">
                          <textarea
                            rows={2}
                            placeholder="Write your message..."
                            class="textarea textarea-bordered textarea-sm flex-1 leading-snug"
                            value={replyDraft()}
                            onInput={(e) => setReplyDraft(e.currentTarget.value)}
                            required
                          />
                          <button
                            type="submit"
                            class={`btn btn-sm gap-1.5 ${actionFb.isDone("sendReply") ? "btn-success" : "btn-primary"}`}
                            disabled={sendingReply() || (!actionFb.isDone("sendReply") && !replyDraft().trim())}
                          >
                            <ActionLabel
                              pending={sendingReply()}
                              done={actionFb.isDone("sendReply")}
                              idle="Send"
                              pendingText="Sending..."
                              doneText="Sent!"
                              idleIcon={<Send class="w-3.5 h-3.5" />}
                            />
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </Show>
              </section>
            </div>
          </Show>

          {/* =============================================================== */}
          {/* TAB 2: HOST AUTOMATED MESSAGES                                  */}
          {/* =============================================================== */}
          <Show when={activeTab() === "automations" && canHost()}>
            <div class="space-y-5">
              {/* Top Controls Bar */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Apply Templates To</span>
                    <select
                      class="select select-bordered select-sm"
                      value={scopePropertyId()}
                      onChange={(e) => setScopePropertyId(e.currentTarget.value)}
                    >
                      <option value="ALL">All My Properties (Global Default)</option>
                      <For each={hostProperties()}>
                        {(p) => (
                          <option value={p.id}>
                            Override: {p.title} ({p.city}, {p.stateProvince})
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  class={`btn btn-sm gap-1.5 ${actionFb.isDone("runDue") ? "btn-success" : "btn-outline btn-primary"}`}
                  disabled={runningDue()}
                  onClick={() => void handleRunDueAutomations()}
                >
                  <ActionLabel
                    pending={runningDue()}
                    done={actionFb.isDone("runDue")}
                    idle="Send Due Messages Now"
                    pendingText="Checking Stays..."
                    doneText="Checked!"
                    idleIcon={<Clock class="w-4 h-4" />}
                  />
                </button>
              </section>

              <Show
                when={!loadingAutomations()}
                fallback={<div class="skeleton h-72 w-full rounded-box" />}
              >
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: 4 Trigger Selectors */}
                  <div class="lg:col-span-4 space-y-2.5">
                    <For each={starterTemplates()}>
                      {(starter) => {
                        const scope = () => (scopePropertyId() === "ALL" ? null : scopePropertyId());
                        const saved = () =>
                          savedTemplates().find(
                            (t) =>
                              t.triggerType === starter.triggerType && t.propertyId === scope()
                          );
                        return (
                          <button
                            type="button"
                            class={`w-full text-left card p-3.5 border transition ${
                              editingTrigger() === starter.triggerType
                                ? "border-primary bg-primary/5 shadow-sm"
                                : "border-base-300 bg-base-100 hover:bg-base-200/40"
                            }`}
                            onClick={() => setEditingTrigger(starter.triggerType)}
                          >
                            <div class="flex items-center justify-between gap-2">
                              <span class="font-bold text-sm">{starter.label}</span>
                              <Show
                                when={saved()}
                                fallback={
                                  <span class="badge badge-ghost badge-xs">Not Configured</span>
                                }
                              >
                                {(row) => (
                                  <span
                                    class={`badge badge-xs ${
                                      row().isEnabled ? "badge-success" : "badge-warning"
                                    }`}
                                  >
                                    {row().isEnabled ? "Active" : "Paused"}
                                  </span>
                                )}
                              </Show>
                            </div>
                            <p class="text-xs opacity-70 mt-1">{starter.description}</p>
                            <Show when={saved()}>
                              {(row) => (
                                <div class="flex flex-wrap gap-1 mt-2">
                                  <span class="badge badge-ghost badge-xs gap-0.5">
                                    <MessageSquare class="w-2.5 h-2.5" /> In-App
                                  </span>
                                  <Show when={row().sendEmail !== false}>
                                    <span class="badge badge-info badge-outline badge-xs gap-0.5">
                                      <Mail class="w-2.5 h-2.5" /> Email
                                    </span>
                                  </Show>
                                  <Show when={row().sendSms}>
                                    <span class="badge badge-primary badge-outline badge-xs gap-0.5">
                                      <Smartphone class="w-2.5 h-2.5" /> Text (SMS)
                                    </span>
                                  </Show>
                                </div>
                              )}
                            </Show>
                          </button>
                        );
                      }}
                    </For>
                  </div>

                  {/* Right: Template Editor & Preview */}
                  <form
                    onSubmit={(e) => void handleSaveTemplate(e)}
                    class="lg:col-span-8 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 class="font-bold text-base">
                          {TRIGGER_LABELS[editingTrigger()]} Template
                        </h2>
                        <p class="text-xs opacity-70">
                          {scopePropertyId() === "ALL"
                            ? "Applies to all properties unless overridden individually."
                            : `Custom override for ${activeScopePropertyTitle() ?? "selected property"}.`}
                        </p>
                      </div>

                      <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          class="toggle toggle-primary toggle-sm"
                          checked={tplEnabled()}
                          onChange={(e) => setTplEnabled(e.currentTarget.checked)}
                        />
                        {tplEnabled() ? "Enabled" : "Paused"}
                      </label>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label class="form-control sm:col-span-2">
                        <span class="label-text text-xs font-semibold mb-1">Template Name</span>
                        <input
                          type="text"
                          required
                          maxlength={120}
                          class="input input-bordered input-sm"
                          value={tplTitle()}
                          onInput={(e) => setTplTitle(e.currentTarget.value)}
                        />
                      </label>

                      <Show when={editingTrigger() !== "BOOKING_CONFIRMED"}>
                        <label class="form-control">
                          <span class="label-text text-xs font-semibold mb-1">
                            Timing Offset (hours)
                          </span>
                          <input
                            type="number"
                            min={-336}
                            max={336}
                            class="input input-bordered input-sm"
                            value={tplOffsetHours()}
                            onInput={(e) => setTplOffsetHours(Number(e.currentTarget.value) || 0)}
                          />
                          <span class="text-[10px] opacity-65 mt-0.5">
                            {editingTrigger() === "POST_CHECKOUT"
                              ? "Hours after checkout (e.g. 2)"
                              : "Negative = before check-in (e.g. -72 = 3 days before)"}
                          </span>
                        </label>
                      </Show>
                    </div>

                    {/* Delivery Channels for Automated Messages */}
                    <div class="rounded-box bg-base-200/50 border border-base-300 p-3 space-y-2">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="text-xs font-bold">Delivery Channels</span>
                        <Show
                          when={
                            automationDeliveryConfig()?.emailMode === "mock" ||
                            automationDeliveryConfig()?.smsMode === "mock"
                          }
                        >
                          <span class="badge badge-info badge-outline badge-xs">
                            Test/Mock Email &amp; SMS Active
                          </span>
                        </Show>
                      </div>
                      <div class="flex flex-wrap items-center gap-4 text-xs">
                        <span class="badge badge-ghost badge-sm gap-1">
                          <MessageSquare class="w-3.5 h-3.5" /> In-App Inbox (Always On)
                        </span>
                        <label class="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            class="checkbox checkbox-primary checkbox-xs"
                            checked={tplSendEmail()}
                            onChange={(e) => setTplSendEmail(e.currentTarget.checked)}
                          />
                          <Mail class="w-3.5 h-3.5 opacity-75" />
                          <span>Send Email to Guest</span>
                        </label>
                        <label class="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            class="checkbox checkbox-primary checkbox-xs"
                            checked={tplSendSms()}
                            onChange={(e) => setTplSendSms(e.currentTarget.checked)}
                          />
                          <Smartphone class="w-3.5 h-3.5 opacity-75" />
                          <span>Send Text (SMS) to Guest</span>
                        </label>
                      </div>
                      <p class="text-[11px] opacity-65">
                        Guest email addresses and phone numbers stay private—messages are sent
                        through Vacation Marketplace and respect each guest&apos;s opt-out settings.
                      </p>
                    </div>

                    {/* Host Plus AI Template Writer */}
                    <div class="rounded-box bg-base-200/50 border border-secondary/30 p-3 space-y-2">
                      <div class="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          placeholder="Optional details for AI (e.g. smart lock code sent separately, quiet hours 10 PM, free EV charger)"
                          class="input input-bordered input-xs flex-1 min-w-[200px] bg-base-100"
                          value={aiTemplateNotes()}
                          onInput={(e) => setAiTemplateNotes(e.currentTarget.value)}
                        />
                        <button
                          type="button"
                          class={`btn btn-secondary btn-xs gap-1 ${
                            showAiTemplateUpgrade() ? "ring-2 ring-warning border-warning" : ""
                          }`}
                          disabled={draftingAiTemplate()}
                          onClick={(e) => {
                            setAiTemplateBtnEl(e.currentTarget);
                            void handleAiDraftTemplate();
                          }}
                        >
                          <Sparkles class="w-3.5 h-3.5" />
                          {draftingAiTemplate() ? "Writing..." : "AI Write Template"}
                        </button>
                      </div>
                      <Show when={showAiTemplateUpgrade()}>
                        <AnchoredPlusCallout
                          plan="HOST_PLUS"
                          featureName="AI Write Template"
                          returnTo="/messages?tab=automations"
                          headline="Write automated guest messages with Host Plus AI"
                          detail="Host Plus unlocks AI message templates, AI guest reply drafting, AI listing copy & trip highlights, plus discounts on Host Listing Boosts and ads."
                          anchorEl={aiTemplateBtnEl()}
                          pointerAlign="right"
                          onDismiss={() => setShowAiTemplateUpgrade(false)}
                        />
                      </Show>
                    </div>

                    {/* Merge Tags Bar */}
                    <div class="space-y-1.5">
                      <span class="text-xs font-semibold block">
                        Click a merge tag to insert it into your message:
                      </span>
                      <div class="flex flex-wrap gap-1.5">
                        <For each={mergeTags()}>
                          {(item) => (
                            <button
                              type="button"
                              class="btn btn-xs btn-outline font-mono"
                              title={item.description}
                              onClick={() => setTplBody((cur) => `${cur}${cur ? " " : ""}${item.tag}`)}
                            >
                              {item.tag}
                            </button>
                          )}
                        </For>
                      </div>
                    </div>

                    <label class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">Message Template</span>
                      <textarea
                        rows={6}
                        required
                        maxlength={5000}
                        class="textarea textarea-bordered text-sm"
                        value={tplBody()}
                        onInput={(e) => setTplBody(e.currentTarget.value)}
                      />
                    </label>

                    {/* Live Preview */}
                    <div class="rounded-box bg-base-200/60 border border-base-300 p-3 space-y-1">
                      <span class="text-[11px] font-bold uppercase opacity-60">
                        Live Guest Preview (Sample Stay)
                      </span>
                      <p class="text-xs whitespace-pre-wrap leading-relaxed">
                        {renderPreview(tplBody(), activeScopePropertyTitle())}
                      </p>
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div>
                        <Show when={activeSavedTemplate()}>
                          {(row) => (
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs text-error gap-1"
                              onClick={() => void handleDeleteTemplate(row().id)}
                            >
                              <Trash2 class="w-3.5 h-3.5" /> Delete Saved Template
                            </button>
                          )}
                        </Show>
                      </div>
                      <button
                        type="submit"
                        class={`btn btn-sm gap-1.5 ${actionFb.isDone("saveTemplate") ? "btn-success" : "btn-primary"}`}
                        disabled={savingTemplate()}
                      >
                        <ActionLabel
                          pending={savingTemplate()}
                          done={actionFb.isDone("saveTemplate")}
                          idle="Save Automation"
                          pendingText="Saving..."
                          doneText="Saved!"
                          idleIcon={<CheckCircle2 class="w-4 h-4" />}
                        />
                      </button>
                    </div>
                  </form>
                </div>

                {/* Recent Dispatches Log */}
                <Show when={recentDispatches().length > 0}>
                  <section class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-2">
                    <h3 class="font-bold text-sm">Recent Automated Messages Sent</h3>
                    <div class="overflow-x-auto">
                      <table class="table table-xs">
                        <thead>
                          <tr>
                            <th>Property</th>
                            <th>Trigger</th>
                            <th>Sent At</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={recentDispatches()}>
                            {(d) => (
                              <tr>
                                <td class="font-medium">{d.propertyTitle}</td>
                                <td>
                                  <span class="badge badge-secondary badge-outline badge-xs">
                                    {TRIGGER_LABELS[d.triggerType] ?? d.triggerType}
                                  </span>
                                </td>
                                <td class="opacity-70">
                                  {new Date(d.dispatchedAt).toLocaleString()}
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>
                  </section>
                </Show>
              </Show>
            </div>
          </Show>
        </Show>
      </Show>
    </>
  );

  return (
    <Show
      when={props.embedded}
      fallback={
        <main class="max-w-6xl mx-auto px-4 py-6 space-y-5">
          <Title>Messages &amp; Automations | Vacation Marketplace</Title>
          {innerContent}
        </main>
      }
    >
      <div class="space-y-5">{innerContent}</div>
    </Show>
  );
}

export default function MessagesPage() {
  return <MessagesPanel />;
}
