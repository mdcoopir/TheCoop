import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Eye,
  MessageSquare,
  Phone,
  Plus,
  Send,
  Sparkles,
  Star,
  X,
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
import {
  formatCommunicationPreferencesSummary,
  getAdditionalCommunicationChannels,
  getCommunicationPreferenceLabel,
  getPreferredCommunicationChannel,
  type CommunicationPreferenceChannel,
} from "~/lib/communication-preferences";
import {
  connectMessagingStream,
  formatChatDayLabel,
  formatChatTime,
  formatInboxTimestamp,
  getCalendarDayKey,
  notifyMessagesUpdated,
  type StreamConnectionStatus,
} from "~/lib/messaging-stream";
import { useAuth } from "~/lib/auth-context";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

type BuiltinAutomationTriggerType =
  | "BOOKING_CONFIRMED"
  | "PRE_CHECKIN"
  | "MID_STAY"
  | "POST_CHECKOUT";

type AutomationTriggerType = BuiltinAutomationTriggerType | "CUSTOM";
type AutomationAnchorEvent = "BOOKING_CONFIRMED" | "CHECK_IN" | "CHECK_OUT";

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
  counterpartLastReadAt?: string | null;
  guestCommunicationPreferences?: CommunicationPreferenceChannel[];
  guestCommunicationPreferenceNote?: string | null;
  guestDirectContact?: {
    email: string | null;
    phoneNumber: string | null;
  } | null;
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
  pending?: boolean;
}

interface SavedAutomationTemplate {
  id: string;
  propertyId: string | null;
  triggerType: AutomationTriggerType;
  anchorEvent?: AutomationAnchorEvent | null;
  offsetHours: number;
  minStayNights?: number | null;
  title: string;
  bodyTemplate: string;
  isEnabled: boolean;
  sendEmail?: boolean;
  sendSms?: boolean;
  updatedAt: string;
}

interface StarterTemplate {
  triggerType: BuiltinAutomationTriggerType;
  anchorEvent?: AutomationAnchorEvent;
  label: string;
  description: string;
  defaultOffsetHours: number;
  title: string;
  bodyTemplate: string;
}

interface CustomTriggerPreset {
  id: string;
  label: string;
  anchorEvent: AutomationAnchorEvent;
  offsetHours: number;
  minStayNights: number | null;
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
  templateId?: string | null;
  triggerType: string;
  templateTitle?: string | null;
  dispatchedAt: string;
  propertyTitle: string;
}

interface DueAutomatedMessagePreview {
  key: string;
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  templateId: string;
  triggerType: AutomationTriggerType;
  templateTitle: string;
  timingLabel: string;
  dueAt: string;
  renderedBody: string;
  sendEmail: boolean;
  sendSms: boolean;
}

const TRIGGER_LABELS: Record<string, string> = {
  BOOKING_CONFIRMED: "Booking Confirmed",
  PRE_CHECKIN: "Pre-Check-In",
  MID_STAY: "Mid-Stay Check-In",
  POST_CHECKOUT: "Post-Checkout",
  CUSTOM: "Custom Trigger",
};

function resolveUiAnchorEvent(
  triggerType: AutomationTriggerType,
  anchorEvent?: AutomationAnchorEvent | null
): AutomationAnchorEvent {
  if (anchorEvent) return anchorEvent;
  if (triggerType === "BOOKING_CONFIRMED") return "BOOKING_CONFIRMED";
  if (triggerType === "POST_CHECKOUT") return "CHECK_OUT";
  return "CHECK_IN";
}

function formatTriggerSchedule(
  anchorEvent: AutomationAnchorEvent,
  offsetHours: number
): string {
  const anchorText =
    anchorEvent === "BOOKING_CONFIRMED"
      ? "Booking Confirmation"
      : anchorEvent === "CHECK_OUT"
        ? "Check-Out"
        : "Check-In";
  if (offsetHours === 0) {
    return anchorEvent === "BOOKING_CONFIRMED"
      ? "Immediately when booked"
      : `At ${anchorText}`;
  }
  const direction = offsetHours < 0 ? "before" : "after";
  const abs = Math.abs(offsetHours);
  if (abs % 24 === 0) {
    const days = abs / 24;
    return `${days} ${days === 1 ? "day" : "days"} ${direction} ${anchorText}`;
  }
  return `${abs} ${abs === 1 ? "hour" : "hours"} ${direction} ${anchorText}`;
}

function splitOffsetHours(offsetHours: number): {
  amount: number;
  unit: "HOURS" | "DAYS";
  direction: "BEFORE" | "AFTER";
} {
  const direction: "BEFORE" | "AFTER" = offsetHours < 0 ? "BEFORE" : "AFTER";
  const abs = Math.abs(offsetHours);
  if (abs > 0 && abs % 24 === 0) {
    return { amount: abs / 24, unit: "DAYS", direction };
  }
  return { amount: abs, unit: "HOURS", direction };
}

function combineOffsetHours(
  anchor: AutomationAnchorEvent,
  amount: number,
  unit: "HOURS" | "DAYS",
  direction: "BEFORE" | "AFTER"
): number {
  const safeAmount = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  const rawHours = unit === "DAYS" ? safeAmount * 24 : safeAmount;
  const clamped = Math.min(336, rawHours);
  if (anchor === "BOOKING_CONFIRMED") return clamped;
  return direction === "BEFORE" ? -clamped : clamped;
}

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
  const [streamStatus, setStreamStatus] = createSignal<StreamConnectionStatus>("connecting");
  const [mobileShowThread, setMobileShowThread] = createSignal(false);
  let messagesScrollEl: HTMLDivElement | undefined;
  const actionFb = createActionFeedback();
  const [aiReplyNotes, setAiReplyNotes] = createSignal("");
  const [draftingAiReply, setDraftingAiReply] = createSignal(false);
  const [showAiReplyUpgrade, setShowAiReplyUpgrade] = createSignal(false);
  const [aiReplyBtnEl, setAiReplyBtnEl] = createSignal<HTMLElement | null>(null);

  // Automations State
  const [savedTemplates, setSavedTemplates] = createSignal<SavedAutomationTemplate[]>([]);
  const [starterTemplates, setStarterTemplates] = createSignal<StarterTemplate[]>([]);
  const [customPresets, setCustomPresets] = createSignal<CustomTriggerPreset[]>([]);
  const [maxCustomRules, setMaxCustomRules] = createSignal(20);
  const [mergeTags, setMergeTags] = createSignal<Array<{ tag: string; description: string }>>([]);
  const [hostProperties, setHostProperties] = createSignal<HostPropertyOption[]>([]);
  const [recentDispatches, setRecentDispatches] = createSignal<RecentDispatch[]>([]);
  const [dueMessages, setDueMessages] = createSignal<DueAutomatedMessagePreview[]>([]);
  const [dueModalOpen, setDueModalOpen] = createSignal(false);
  const [loadingDuePreview, setLoadingDuePreview] = createSignal(false);
  const [selectedDueKeys, setSelectedDueKeys] = createSignal<string[]>([]);
  const [automationDeliveryConfig, setAutomationDeliveryConfig] = createSignal<{
    emailMode: string;
    smsMode: string;
  } | null>(null);
  const [loadingAutomations, setLoadingAutomations] = createSignal(false);
  const [scopePropertyId, setScopePropertyId] = createSignal<string>("ALL");
  const [editingTrigger, setEditingTrigger] =
    createSignal<AutomationTriggerType>("BOOKING_CONFIRMED");
  const [editingCustomId, setEditingCustomId] = createSignal<string | null>(null);
  const [tplTitle, setTplTitle] = createSignal("");
  const [tplBody, setTplBody] = createSignal("");
  const [tplAnchorEvent, setTplAnchorEvent] =
    createSignal<AutomationAnchorEvent>("BOOKING_CONFIRMED");
  const [tplTimingAmount, setTplTimingAmount] = createSignal(0);
  const [tplTimingUnit, setTplTimingUnit] = createSignal<"HOURS" | "DAYS">("HOURS");
  const [tplTimingDirection, setTplTimingDirection] = createSignal<"BEFORE" | "AFTER">("AFTER");
  const [tplMinStayNights, setTplMinStayNights] = createSignal("");
  const [tplEnabled, setTplEnabled] = createSignal(true);
  const [tplSendEmail, setTplSendEmail] = createSignal(true);
  const [tplSendSms, setTplSendSms] = createSignal(false);
  const [savingTemplate, setSavingTemplate] = createSignal(false);
  const [runningDue, setRunningDue] = createSignal(false);
  const [aiTemplateNotes, setAiTemplateNotes] = createSignal("");
  const [draftingAiTemplate, setDraftingAiTemplate] = createSignal(false);
  const [showAiTemplateUpgrade, setShowAiTemplateUpgrade] = createSignal(false);
  const [aiTemplateBtnEl, setAiTemplateBtnEl] = createSignal<HTMLElement | null>(null);

  const computedOffsetHours = createMemo(() =>
    combineOffsetHours(
      tplAnchorEvent(),
      tplTimingAmount(),
      tplTimingUnit(),
      tplTimingDirection()
    )
  );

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

  const scrollToBottom = (smooth = false) => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      if (!messagesScrollEl) return;
      messagesScrollEl.scrollTo({
        top: messagesScrollEl.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    });
  };

  const markConversationRead = async (id: string) => {
    try {
      const token = await getIdToken();
      await fetch(`${getApiBaseUrl()}/api/messages/conversations/${id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      setConversationsList((prev) =>
        prev.map((c) => (c.id === id ? { ...c, isUnread: false } : c))
      );
      notifyMessagesUpdated();
    } catch {
      // Non-blocking read receipt sync
    }
  };

  const loadConversations = async (silent = false) => {
    if (!silent) setLoadingInbox(true);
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
      if (!silent) setLoadingInbox(false);
    }
  };

  const loadThread = async (id: string, silent = false) => {
    if (!silent) {
      setLoadingThread(true);
      setShowAiReplyUpgrade(false);
    }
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
        // Pre-select guest's #1 preferred deliverable channel as a helpful default (never restricting host overrides)
        if (!silent && data.conversation.myRole === "HOST") {
          const preferred = getPreferredCommunicationChannel(
            data.conversation.guestCommunicationPreferences
          );
          const channels = data.conversation.recipientChannels;
          setReplySendEmail(preferred === "EMAIL" && !channels?.emailOptedOut);
          setReplySendSms(
            preferred === "TEXT_SMS" &&
              !channels?.smsOptedOut &&
              channels?.smsAvailable !== false
          );
        }
        setConversationsList((prev) =>
          prev.map((c) => (c.id === id ? { ...c, isUnread: false } : c))
        );
        notifyMessagesUpdated();
        scrollToBottom(false);
      }
    } finally {
      if (!silent) setLoadingThread(false);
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
          customPresets?: CustomTriggerPreset[];
          maxCustomRules?: number;
          mergeTags?: Array<{ tag: string; description: string }>;
          properties?: HostPropertyOption[];
          recentDispatches?: RecentDispatch[];
          dueMessages?: DueAutomatedMessagePreview[];
          deliveryConfig?: { emailMode: string; smsMode: string };
        };
        setSavedTemplates(data.templates ?? []);
        setStarterTemplates(data.starterTemplates ?? []);
        setCustomPresets(data.customPresets ?? []);
        if (typeof data.maxCustomRules === "number") setMaxCustomRules(data.maxCustomRules);
        setMergeTags(data.mergeTags ?? []);
        setHostProperties(data.properties ?? []);
        setRecentDispatches(data.recentDispatches ?? []);
        if (Array.isArray(data.dueMessages)) {
          setDueMessages(data.dueMessages);
          setSelectedDueKeys(data.dueMessages.map((m) => m.key));
        }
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

  // Real-time SSE + Postgres LISTEN/NOTIFY subscription for live chat & read receipts
  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      if (!userId) {
        setStreamStatus("offline");
        return;
      }

      return connectMessagingStream({
        getIdToken,
        onStatus: setStreamStatus,
        onMessage: (event) => {
          const isActiveConv = event.conversationId === selectedId();
          const incoming = event.message;

          if (isActiveConv) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              // Replace matching optimistic bubble if SSE arrived before POST resolved
              if (incoming.isMine) {
                const pendingIdx = prev.findIndex(
                  (m) => m.pending && m.body.trim() === incoming.body.trim()
                );
                if (pendingIdx >= 0) {
                  const next = [...prev];
                  next[pendingIdx] = incoming;
                  return next;
                }
              }
              return [...prev, incoming];
            });
            scrollToBottom(true);

            if (incoming.bodyTruncated) {
              void loadThread(event.conversationId, true);
            }
            if (!incoming.isMine) {
              void markConversationRead(event.conversationId);
            }
          }

          let foundInList = false;
          setConversationsList((prev) => {
            const updated = prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              foundInList = true;
              return {
                ...c,
                lastMessagePreview: incoming.body,
                lastMessageAutomated: incoming.isAutomated,
                lastMessageAt: incoming.createdAt,
                isUnread: !isActiveConv && !incoming.isMine ? true : c.isUnread,
              };
            });
            if (!foundInList) return prev;
            return [...updated].sort(
              (a, b) =>
                new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
            );
          });

          if (!foundInList) {
            void loadConversations(true);
          }
          notifyMessagesUpdated();
        },
        onRead: (event) => {
          if (event.conversationId === selectedId() && event.readerUserId !== userId) {
            setActiveThread((prev) =>
              prev && prev.id === event.conversationId
                ? { ...prev, counterpartLastReadAt: event.readAt }
                : prev
            );
          }
        },
        onReconnected: () => {
          void loadConversations(true);
          const currentId = selectedId();
          if (currentId) {
            void loadThread(currentId, true);
          }
          notifyMessagesUpdated();
        },
      });
    }
  );

  const lastSentMessageId = createMemo(() => {
    const list = messages();
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]!;
      if (m.isMine && !m.pending) return m.id;
    }
    return null;
  });

  const scopedCustomTemplates = createMemo(() => {
    const scope = scopePropertyId() === "ALL" ? null : scopePropertyId();
    return savedTemplates().filter(
      (t) => t.triggerType === "CUSTOM" && t.propertyId === scope
    );
  });

  const totalCustomTemplateCount = createMemo(
    () => savedTemplates().filter((t) => t.triggerType === "CUSTOM").length
  );

  // Sync automation editor fields whenever scope or trigger changes
  const activeSavedTemplate = createMemo(() => {
    const scope = scopePropertyId() === "ALL" ? null : scopePropertyId();
    if (editingTrigger() === "CUSTOM") {
      const cid = editingCustomId();
      if (!cid) return null;
      return savedTemplates().find((t) => t.id === cid && t.propertyId === scope) ?? null;
    }
    return (
      savedTemplates().find(
        (t) => t.triggerType === editingTrigger() && t.propertyId === scope
      ) ?? null
    );
  });

  const applyTimingFromHours = (anchor: AutomationAnchorEvent, hours: number) => {
    setTplAnchorEvent(anchor);
    const parts = splitOffsetHours(hours);
    setTplTimingAmount(parts.amount);
    setTplTimingUnit(parts.unit);
    setTplTimingDirection(anchor === "BOOKING_CONFIRMED" ? "AFTER" : parts.direction);
  };

  const startNewCustomTrigger = (preset?: CustomTriggerPreset) => {
    setEditingTrigger("CUSTOM");
    setEditingCustomId(null);
    setShowAiTemplateUpgrade(false);
    if (preset) {
      setTplTitle(preset.title);
      setTplBody(preset.bodyTemplate);
      applyTimingFromHours(preset.anchorEvent, preset.offsetHours);
      setTplMinStayNights(preset.minStayNights ? String(preset.minStayNights) : "");
    } else {
      setTplTitle("Day 2 Check-In");
      setTplBody(
        "Hi {{guest_name}}, hope you're having a wonderful stay at {{property_title}}! Let me know if you need anything or want local recommendations in {{city}}.\n— {{host_name}}"
      );
      applyTimingFromHours("CHECK_IN", 48);
      setTplMinStayNights("");
    }
    setTplEnabled(true);
    setTplSendEmail(true);
    setTplSendSms(false);
  };

  createEffect(
    () => ({
      trigger: editingTrigger(),
      customId: editingCustomId(),
      saved: activeSavedTemplate(),
      starters: starterTemplates(),
    }),
    ({ trigger, customId, saved, starters }) => {
      setShowAiTemplateUpgrade(false);
      if (saved) {
        const anchor = resolveUiAnchorEvent(saved.triggerType, saved.anchorEvent);
        setTplTitle(saved.title);
        setTplBody(saved.bodyTemplate);
        applyTimingFromHours(anchor, saved.offsetHours);
        setTplMinStayNights(saved.minStayNights ? String(saved.minStayNights) : "");
        setTplEnabled(saved.isEnabled);
        setTplSendEmail(saved.sendEmail ?? true);
        setTplSendSms(saved.sendSms ?? false);
      } else if (trigger !== "CUSTOM") {
        const starter = starters.find((s) => s.triggerType === trigger);
        const anchor = resolveUiAnchorEvent(trigger, starter?.anchorEvent);
        setTplTitle(starter?.title ?? "");
        setTplBody(starter?.bodyTemplate ?? "");
        applyTimingFromHours(anchor, starter?.defaultOffsetHours ?? 0);
        setTplMinStayNights("");
        setTplEnabled(true);
        setTplSendEmail(true);
        setTplSendSms(trigger === "PRE_CHECKIN");
      } else if (!customId) {
        // Creating a brand-new custom rule; keep values set by startNewCustomTrigger
      }
    }
  );

  const submitReply = async () => {
    const id = selectedId();
    const text = replyDraft().trim();
    const currentUser = user();
    const thread = activeThread();
    if (!id || !text || !currentUser || !thread || sendingReply()) return;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMessage: ThreadMessage = {
      id: tempId,
      senderId: currentUser.id,
      senderRole: thread.myRole,
      senderName: currentUser.firstName || "You",
      body: text,
      isAutomated: false,
      automationTrigger: null,
      isMine: true,
      createdAt: new Date().toISOString(),
      pending: true,
    };

    setSendingReply(true);
    setFeedback(null);
    setReplyDraft("");
    setMessages((prev) => [...prev, optimisticMessage]);
    scrollToBottom(true);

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
          sendEmail: thread.myRole === "HOST" ? replySendEmail() : false,
          sendSms: thread.myRole === "HOST" ? replySendSms() : false,
        }),
      });
      const data = (await res.json()) as { message?: ThreadMessage; error?: string };
      if (!res.ok || !data.message) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setReplyDraft(text);
        setFeedback({ type: "error", text: data.error || "Unable to send message." });
        return;
      }
      const savedMsg = data.message;
      setMessages((prev) => {
        // Deduplicate if SSE already inserted savedMsg before HTTP response returned
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        if (withoutTemp.some((m) => m.id === savedMsg.id)) return withoutTemp;
        return [...withoutTemp, savedMsg];
      });
      scrollToBottom(true);
      actionFb.markDone("sendReply");
      setConversationsList((prev) =>
        [
          ...prev.map((c) =>
            c.id === id
              ? {
                  ...c,
                  lastMessagePreview: savedMsg.body,
                  lastMessageAutomated: false,
                  lastMessageAt: savedMsg.createdAt,
                  isUnread: false,
                }
              : c
          ),
        ].sort(
          (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
        )
      );
      notifyMessagesUpdated();
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setReplyDraft(text);
      setFeedback({ type: "error", text: "Network error sending message." });
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendReply = async (e: Event) => {
    e.preventDefault();
    await submitReply();
  };

  const handleComposerKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submitReply();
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
      const parsedMinStay = tplMinStayNights().trim()
        ? Math.max(1, Math.min(90, Math.round(Number(tplMinStayNights()))))
        : null;
      const isCustom = editingTrigger() === "CUSTOM";
      const existingCustomId = isCustom ? editingCustomId() : null;

      let url = `${getApiBaseUrl()}/api/messages/automations`;
      let method: "PUT" | "POST" | "PATCH" = "PUT";
      let payload: Record<string, unknown>;

      if (isCustom && existingCustomId) {
        url = `${getApiBaseUrl()}/api/messages/automations/${existingCustomId}`;
        method = "PATCH";
        payload = {
          anchorEvent: tplAnchorEvent(),
          offsetHours: computedOffsetHours(),
          minStayNights: parsedMinStay,
          title: tplTitle().trim(),
          bodyTemplate: tplBody().trim(),
          isEnabled: tplEnabled(),
          sendEmail: tplSendEmail(),
          sendSms: tplSendSms(),
        };
      } else if (isCustom) {
        url = `${getApiBaseUrl()}/api/messages/automations/custom`;
        method = "POST";
        payload = {
          propertyId: scopePropertyId() === "ALL" ? null : scopePropertyId(),
          anchorEvent: tplAnchorEvent(),
          offsetHours: computedOffsetHours(),
          minStayNights: parsedMinStay,
          title: tplTitle().trim(),
          bodyTemplate: tplBody().trim(),
          isEnabled: tplEnabled(),
          sendEmail: tplSendEmail(),
          sendSms: tplSendSms(),
        };
      } else {
        payload = {
          triggerType: editingTrigger(),
          propertyId: scopePropertyId() === "ALL" ? null : scopePropertyId(),
          anchorEvent: tplAnchorEvent(),
          offsetHours: editingTrigger() === "BOOKING_CONFIRMED" ? 0 : computedOffsetHours(),
          minStayNights: parsedMinStay,
          title: tplTitle().trim(),
          bodyTemplate: tplBody().trim(),
          isEnabled: tplEnabled(),
          sendEmail: tplSendEmail(),
          sendSms: tplSendSms(),
        };
      }

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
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
      if (isCustom && data.template.id) {
        setEditingCustomId(data.template.id);
      }
      actionFb.markDone("saveTemplate");
      setFeedback({
        type: "success",
        text: `Saved "${data.template.title}" automation (${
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
        if (editingCustomId() === id) {
          setEditingCustomId(null);
          setEditingTrigger("BOOKING_CONFIRMED");
        }
        await loadAutomations();
        setFeedback({ type: "success", text: "Removed automation template." });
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
          anchorEvent: tplAnchorEvent(),
          offsetHours: computedOffsetHours(),
          ...(editingTrigger() === "CUSTOM" && tplTitle().trim()
            ? { customTitle: tplTitle().trim() }
            : {}),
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

  const refreshDuePreview = async () => {
    setLoadingDuePreview(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations/due`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { dueMessages?: DueAutomatedMessagePreview[] };
        const list = data.dueMessages ?? [];
        setDueMessages(list);
        setSelectedDueKeys(list.map((m) => m.key));
      }
    } catch {
      setFeedback({ type: "error", text: "Unable to load due automated messages." });
    } finally {
      setLoadingDuePreview(false);
    }
  };

  const openDuePreviewModal = () => {
    setDueModalOpen(true);
    void refreshDuePreview();
  };

  const toggleDueKey = (key: string) => {
    setSelectedDueKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleRunDueAutomations = async () => {
    const selectedSet = new Set(selectedDueKeys());
    const chosenItems = dueMessages()
      .filter((m) => selectedSet.has(m.key))
      .map((m) => ({ bookingId: m.bookingId, templateId: m.templateId }));

    if (chosenItems.length === 0) return;

    setRunningDue(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/messages/automations/run-due`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: chosenItems }),
      });
      const data = (await res.json()) as {
        summary?: { checked: number; dispatched: number; skipped: number };
        error?: string;
      };
      if (!res.ok || !data.summary) {
        setFeedback({ type: "error", text: data.error || "Failed to send due messages." });
        return;
      }
      actionFb.markDone("runDue");
      setDueModalOpen(false);
      setFeedback({
        type: "success",
        text: `Sent ${data.summary.dispatched} due automated message${
          data.summary.dispatched === 1 ? "" : "s"
        }.`,
      });
      await Promise.all([loadAutomations(), loadConversations()]);
    } catch {
      setFeedback({ type: "error", text: "Network error sending due automations." });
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
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[calc(100vh-14rem)] min-h-[540px] max-h-[760px]">
              {/* Left Sidebar: Conversations */}
              <aside
                class={`lg:col-span-4 card bg-base-100 border border-base-300 shadow-sm flex-col overflow-hidden ${
                  mobileShowThread() && selectedId() ? "hidden lg:flex" : "flex"
                }`}
              >
                <div class="p-3 border-b border-base-200 flex items-center justify-between gap-2 shrink-0">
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
                  <div class="flex items-center gap-1.5">
                    <Show when={streamStatus() === "live"}>
                      <span
                        class="inline-flex items-center gap-1 text-[10px] font-semibold text-success px-1.5 py-0.5 rounded-full bg-success/10"
                        title="Live chat connected"
                      >
                        <span class="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                        Live
                      </span>
                    </Show>
                    <Show when={streamStatus() === "reconnecting"}>
                      <span class="text-[10px] font-medium text-warning">Reconnecting…</span>
                    </Show>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      title="Refresh conversations"
                      onClick={() => void loadConversations()}
                    >
                      <RefreshCw class="w-3.5 h-3.5" />
                    </button>
                  </div>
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
                            onClick={() => {
                              setSelectedId(conv.id);
                              setMobileShowThread(true);
                            }}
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
                                <span class={`text-xs truncate ${conv.isUnread ? "font-extrabold" : "font-bold"}`}>
                                  {conv.counterpartName}
                                </span>
                                <div class="flex items-center gap-1.5 shrink-0">
                                  <span class="text-[10px] opacity-60">
                                    {formatInboxTimestamp(conv.lastMessageAt)}
                                  </span>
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
              <section
                class={`lg:col-span-8 card bg-base-100 border border-base-300 shadow-sm flex-col overflow-hidden min-h-0 ${
                  mobileShowThread() && selectedId() ? "flex" : "hidden lg:flex"
                }`}
              >
                <Show
                  when={activeThread()}
                  fallback={
                    <div class="flex-1 flex items-center justify-center p-8 text-center opacity-70 text-sm">
                      <Show
                        when={!loadingThread()}
                        fallback={<span class="loading loading-spinner loading-md" />}
                      >
                        Select a conversation on the left to chat.
                      </Show>
                    </div>
                  }
                >
                  {(thread) => (
                    <>
                      {/* Thread Header */}
                      <div class="p-3.5 border-b border-base-200 flex flex-wrap items-center justify-between gap-2 bg-base-200/40 shrink-0">
                        <div class="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs btn-square lg:hidden shrink-0"
                            aria-label="Back to conversations"
                            onClick={() => setMobileShowThread(false)}
                          >
                            <ArrowLeft class="w-4 h-4" />
                          </button>
                          <div class="min-w-0">
                            <h2 class="font-bold text-sm flex items-center gap-2 flex-wrap">
                              <span class="truncate">{thread().propertyTitle}</span>
                              <Show when={thread().bookingStatus}>
                                <span class="badge badge-primary badge-outline badge-xs">
                                  {thread().bookingStatus === "CONFIRMED"
                                    ? "Reserved"
                                    : thread().bookingStatus}
                                </span>
                              </Show>
                            </h2>
                            <p class="text-xs opacity-70 truncate">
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
                        </div>
                        <a
                          href={`/properties/${thread().propertyId}`}
                          class="btn btn-ghost btn-xs gap-1 shrink-0"
                        >
                          <ExternalLink class="w-3.5 h-3.5" /> View Property
                        </a>
                      </div>

                      {/* Guest Communication Preferences Callout (Informational — never restricts host) */}
                      <Show when={thread().myRole === "HOST"}>
                        {(() => {
                          const prefs = () => thread().guestCommunicationPreferences ?? [];
                          const preferred = () => getPreferredCommunicationChannel(prefs());
                          const additional = () => getAdditionalCommunicationChannels(prefs());
                          const note = () => thread().guestCommunicationPreferenceNote?.trim() || "";
                          const contact = () => thread().guestDirectContact;
                          return (
                            <div class="px-3.5 py-2 border-b border-base-200 bg-info/5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                              <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span class="font-semibold opacity-80">
                                  Guest communication preferences:
                                </span>
                                <Show
                                  when={preferred()}
                                  fallback={
                                    <span class="opacity-70">
                                      No preference set — use any channel
                                    </span>
                                  }
                                >
                                  {(primary) => (
                                    <>
                                      <span class="badge badge-primary badge-xs gap-1 font-semibold">
                                        <Star class="w-2.5 h-2.5 fill-current" />
                                        Preferred: {getCommunicationPreferenceLabel(primary())}
                                      </span>
                                      <Show when={additional().length > 0}>
                                        <span class="text-[11px] opacity-70">Also OK:</span>
                                        <For each={additional()}>
                                          {(ch) => (
                                            <span class="badge badge-info badge-soft badge-xs gap-1 font-medium">
                                              <Show when={ch === "IN_APP_CHAT"}>
                                                <MessageSquare class="w-2.5 h-2.5" />
                                              </Show>
                                              <Show when={ch === "TEXT_SMS"}>
                                                <Smartphone class="w-2.5 h-2.5" />
                                              </Show>
                                              <Show when={ch === "EMAIL"}>
                                                <Mail class="w-2.5 h-2.5" />
                                              </Show>
                                              <Show when={ch === "PHONE_CALL"}>
                                                <Phone class="w-2.5 h-2.5" />
                                              </Show>
                                              {getCommunicationPreferenceLabel(ch)}
                                            </span>
                                          )}
                                        </For>
                                      </Show>
                                    </>
                                  )}
                                </Show>
                                <Show when={note()}>
                                  <span class="text-[11px] opacity-80 italic">
                                    &ldquo;{note()}&rdquo;
                                  </span>
                                </Show>
                              </div>

                              <Show when={contact()?.phoneNumber || contact()?.email}>
                                <div class="flex items-center gap-1.5 shrink-0">
                                  <Show when={contact()?.phoneNumber}>
                                    {(phone) => (
                                      <a
                                        href={`tel:${phone()}`}
                                        class={`btn btn-xs gap-1 ${
                                          preferred() === "PHONE_CALL"
                                            ? "btn-primary btn-soft"
                                            : prefs().includes("PHONE_CALL")
                                              ? "btn-info btn-soft"
                                              : "btn-ghost"
                                        }`}
                                        title={`Call ${thread().guestName} (${phone()})`}
                                      >
                                        <Phone class="w-3 h-3" /> Call
                                      </a>
                                    )}
                                  </Show>
                                  <Show when={contact()?.email}>
                                    {(email) => (
                                      <a
                                        href={`mailto:${email()}`}
                                        class={`btn btn-xs gap-1 ${
                                          preferred() === "EMAIL"
                                            ? "btn-primary btn-soft"
                                            : prefs().includes("EMAIL")
                                              ? "btn-info btn-soft"
                                              : "btn-ghost"
                                        }`}
                                        title={`Email ${thread().guestName} (${email()})`}
                                      >
                                        <Mail class="w-3 h-3" /> Direct Email
                                      </a>
                                    )}
                                  </Show>
                                </div>
                              </Show>
                            </div>
                          );
                        })()}
                      </Show>

                      {/* Messages Timeline */}
                      <div
                        ref={(el) => {
                          messagesScrollEl = el;
                        }}
                        class="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5"
                      >
                        <Show
                          when={messages().length > 0}
                          fallback={
                            <p class="text-xs text-center opacity-60 py-8">
                              Send a message below to start chatting.
                            </p>
                          }
                        >
                          <For each={messages()}>
                            {(msg, idx) => {
                              const showDayDivider = () => {
                                const prev = idx() > 0 ? messages()[idx() - 1] : null;
                                return (
                                  !prev ||
                                  getCalendarDayKey(prev.createdAt) !==
                                    getCalendarDayKey(msg.createdAt)
                                );
                              };

                              const isLastSentByMe = () => msg.id === lastSentMessageId();
                              const isSeenByCounterpart = () => {
                                const readAt = thread().counterpartLastReadAt;
                                if (!readAt || msg.pending) return false;
                                return (
                                  new Date(readAt).getTime() >=
                                  new Date(msg.createdAt).getTime() - 1000
                                );
                              };

                              return (
                                <>
                                  <Show when={showDayDivider()}>
                                    <div class="flex items-center justify-center py-1">
                                      <span class="badge badge-ghost badge-xs text-[10px] font-semibold px-2.5 py-2 opacity-75">
                                        {formatChatDayLabel(msg.createdAt)}
                                      </span>
                                    </div>
                                  </Show>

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
                                      <time
                                        class="opacity-65"
                                        title={new Date(msg.createdAt).toLocaleString()}
                                      >
                                        {formatChatTime(msg.createdAt)}
                                      </time>
                                    </div>
                                    <div
                                      class={`chat-bubble text-sm whitespace-pre-wrap ${
                                        msg.isMine ? "chat-bubble-primary" : ""
                                      } ${msg.pending ? "opacity-70" : ""}`}
                                    >
                                      {msg.body}
                                    </div>
                                    <Show
                                      when={
                                        msg.pending ||
                                        isLastSentByMe() ||
                                        msg.emailDeliveryStatus ||
                                        msg.smsDeliveryStatus
                                      }
                                    >
                                      <div class="chat-footer opacity-75 text-[10px] mt-0.5 flex flex-wrap items-center gap-1.5">
                                        <Show when={msg.pending}>
                                          <span>Sending…</span>
                                        </Show>
                                        <Show when={!msg.pending && isLastSentByMe()}>
                                          <Show
                                            when={isSeenByCounterpart()}
                                            fallback={
                                              <span class="inline-flex items-center gap-0.5">
                                                <Check class="w-3 h-3" /> Sent
                                              </span>
                                            }
                                          >
                                            <span class="inline-flex items-center gap-0.5 text-primary font-medium">
                                              <CheckCheck class="w-3 h-3" />
                                              Seen
                                              {thread().counterpartLastReadAt
                                                ? ` · ${formatChatTime(thread().counterpartLastReadAt!)}`
                                                : ""}
                                            </span>
                                          </Show>
                                        </Show>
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
                                </>
                              );
                            }}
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
                          {(() => {
                            const prefs = () => thread().guestCommunicationPreferences ?? [];
                            const preferred = () => getPreferredCommunicationChannel(prefs());
                            const hasNonPreferredSelected = () =>
                              prefs().length > 0 &&
                              ((replySendEmail() && !prefs().includes("EMAIL")) ||
                                (replySendSms() && !prefs().includes("TEXT_SMS")));
                            return (
                              <div class="space-y-1">
                                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                  <span class="font-semibold opacity-75">Deliver via:</span>
                                  <span class="badge badge-ghost badge-xs gap-1">
                                    <MessageSquare class="w-3 h-3" /> In-App Chat
                                    <Show
                                      when={preferred() === "IN_APP_CHAT"}
                                      fallback={
                                        <Show when={prefs().includes("IN_APP_CHAT")}>
                                          <span class="opacity-70">· OK</span>
                                        </Show>
                                      }
                                    >
                                      <span class="text-primary font-semibold">· ★ Preferred</span>
                                    </Show>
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
                                      <Show
                                        when={preferred() === "EMAIL"}
                                        fallback={
                                          <Show when={prefs().includes("EMAIL")}>
                                            <span class="badge badge-ghost badge-xs ml-1 text-[10px]">
                                              OK
                                            </span>
                                          </Show>
                                        }
                                      >
                                        <span class="badge badge-primary badge-xs ml-1 text-[10px]">
                                          ★ Preferred
                                        </span>
                                      </Show>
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
                                      <Show
                                        when={preferred() === "TEXT_SMS"}
                                        fallback={
                                          <Show when={prefs().includes("TEXT_SMS")}>
                                            <span class="badge badge-ghost badge-xs ml-1 text-[10px]">
                                              OK
                                            </span>
                                          </Show>
                                        }
                                      >
                                        <span class="badge badge-primary badge-xs ml-1 text-[10px]">
                                          ★ Preferred
                                        </span>
                                      </Show>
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
                                <Show when={hasNonPreferredSelected()}>
                                  <p class="text-[11px] opacity-75">
                                    Heads up: {thread().guestName}&apos;s preferences are{" "}
                                    <strong>{formatCommunicationPreferencesSummary(prefs())}</strong> —
                                    you can still send via your selected options.
                                  </p>
                                </Show>
                              </div>
                            );
                          })()}
                        </Show>
                        <div class="flex gap-2 items-end">
                          <textarea
                            rows={2}
                            placeholder="Type a message… (Enter to send, Shift+Enter for new line)"
                            class="textarea textarea-bordered textarea-sm flex-1 leading-snug resize-none"
                            value={replyDraft()}
                            onInput={(e) => setReplyDraft(e.currentTarget.value)}
                            onKeyDown={handleComposerKeyDown}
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
                  class={`btn btn-sm gap-1.5 ${
                    dueMessages().length > 0 ? "btn-primary" : "btn-outline btn-primary"
                  }`}
                  onClick={() => openDuePreviewModal()}
                >
                  <Eye class="w-4 h-4" />
                  <span>Review Due Messages</span>
                  <span
                    class={`badge badge-xs ${
                      dueMessages().length > 0 ? "badge-neutral" : "badge-ghost"
                    }`}
                  >
                    {dueMessages().length}
                  </span>
                </button>
              </section>

              <Show
                when={!loadingAutomations()}
                fallback={<div class="skeleton h-72 w-full rounded-box" />}
              >
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Built-In Triggers + Host Custom Triggers */}
                  <div class="lg:col-span-4 space-y-4">
                    <div class="space-y-2">
                      <span class="text-[11px] font-bold uppercase tracking-wide opacity-65 px-1 block">
                        Starter Triggers
                      </span>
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
                              onClick={() => {
                                setEditingTrigger(starter.triggerType);
                                setEditingCustomId(null);
                              }}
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

                    {/* Custom Triggers Section */}
                    <div class="space-y-2 pt-2 border-t border-base-300">
                      <div class="flex items-center justify-between gap-2 px-1">
                        <span class="text-[11px] font-bold uppercase tracking-wide opacity-65">
                          Custom Triggers ({scopedCustomTemplates().length})
                        </span>
                        <button
                          type="button"
                          class="btn btn-primary btn-xs gap-1"
                          disabled={totalCustomTemplateCount() >= maxCustomRules()}
                          onClick={() => startNewCustomTrigger()}
                        >
                          <Plus class="w-3.5 h-3.5" /> Add Custom
                        </button>
                      </div>

                      <Show
                        when={scopedCustomTemplates().length > 0}
                        fallback={
                          <div class="rounded-box border border-dashed border-base-300 p-3 text-xs opacity-75 space-y-2">
                            <p>
                              Create your own schedule—like <strong>2 days after Check-In</strong>,{" "}
                              <strong>evening before Check-Out</strong>, or{" "}
                              <strong>3 days after Check-Out</strong>.
                            </p>
                            <button
                              type="button"
                              class="btn btn-outline btn-primary btn-xs gap-1"
                              onClick={() => startNewCustomTrigger()}
                            >
                              <Plus class="w-3 h-3" /> Create Custom Trigger
                            </button>
                          </div>
                        }
                      >
                        <For each={scopedCustomTemplates()}>
                          {(rule) => {
                            const anchor = () =>
                              resolveUiAnchorEvent(rule.triggerType, rule.anchorEvent);
                            return (
                              <button
                                type="button"
                                class={`w-full text-left card p-3 border transition ${
                                  editingTrigger() === "CUSTOM" && editingCustomId() === rule.id
                                    ? "border-primary bg-primary/5 shadow-sm"
                                    : "border-base-300 bg-base-100 hover:bg-base-200/40"
                                }`}
                                onClick={() => {
                                  setEditingTrigger("CUSTOM");
                                  setEditingCustomId(rule.id);
                                }}
                              >
                                <div class="flex items-center justify-between gap-2">
                                  <span class="font-bold text-xs truncate">{rule.title}</span>
                                  <span
                                    class={`badge badge-xs shrink-0 ${
                                      rule.isEnabled ? "badge-success" : "badge-warning"
                                    }`}
                                  >
                                    {rule.isEnabled ? "Active" : "Paused"}
                                  </span>
                                </div>
                                <p class="text-[11px] opacity-75 mt-1 flex items-center gap-1">
                                  <Clock class="w-3 h-3 shrink-0 opacity-70" />
                                  {formatTriggerSchedule(anchor(), rule.offsetHours)}
                                </p>
                                <div class="flex flex-wrap gap-1 mt-1.5">
                                  <Show when={rule.minStayNights}>
                                    {(n) => (
                                      <span class="badge badge-neutral badge-outline badge-xs">
                                        {n()}+ nights
                                      </span>
                                    )}
                                  </Show>
                                  <span class="badge badge-ghost badge-xs gap-0.5">
                                    <MessageSquare class="w-2.5 h-2.5" /> In-App
                                  </span>
                                  <Show when={rule.sendEmail !== false}>
                                    <span class="badge badge-info badge-outline badge-xs gap-0.5">
                                      <Mail class="w-2.5 h-2.5" /> Email
                                    </span>
                                  </Show>
                                  <Show when={rule.sendSms}>
                                    <span class="badge badge-primary badge-outline badge-xs gap-0.5">
                                      <Smartphone class="w-2.5 h-2.5" /> SMS
                                    </span>
                                  </Show>
                                </div>
                              </button>
                            );
                          }}
                        </For>
                      </Show>
                    </div>
                  </div>

                  {/* Right: Template Editor & Preview */}
                  <form
                    onSubmit={(e) => void handleSaveTemplate(e)}
                    class="lg:col-span-8 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 class="font-bold text-base">
                          {editingTrigger() === "CUSTOM"
                            ? editingCustomId()
                              ? "Edit Custom Trigger"
                              : "New Custom Trigger"
                            : `${TRIGGER_LABELS[editingTrigger()]} Template`}
                        </h2>
                        <p class="text-xs opacity-70">
                          {scopePropertyId() === "ALL"
                            ? "Applies to all properties unless overridden individually."
                            : `Applies to ${activeScopePropertyTitle() ?? "selected property"}.`}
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

                    {/* Quick-Start Custom Presets when creating a new custom trigger */}
                    <Show
                      when={
                        editingTrigger() === "CUSTOM" &&
                        !editingCustomId() &&
                        customPresets().length > 0
                      }
                    >
                      <div class="rounded-box bg-base-200/40 border border-base-300 p-3 space-y-1.5">
                        <span class="text-[11px] font-bold opacity-75 block">
                          Quick-Start Custom Trigger Ideas (click to fill):
                        </span>
                        <div class="flex flex-wrap gap-1.5">
                          <For each={customPresets()}>
                            {(preset) => (
                              <button
                                type="button"
                                class="btn btn-xs btn-outline bg-base-100"
                                onClick={() => startNewCustomTrigger(preset)}
                              >
                                {preset.label}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>

                    <label class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">
                        {editingTrigger() === "CUSTOM" ? "Custom Trigger / Rule Name" : "Template Name"}
                      </span>
                      <input
                        type="text"
                        required
                        maxlength={120}
                        placeholder="e.g. Evening Before Checkout Checklist"
                        class="input input-bordered input-sm w-full"
                        value={tplTitle()}
                        onInput={(e) => setTplTitle(e.currentTarget.value)}
                      />
                    </label>

                    {/* Friendly Trigger Timing Builder */}
                    <Show when={editingTrigger() !== "BOOKING_CONFIRMED"}>
                      <div class="rounded-box bg-base-200/40 border border-base-300 p-3 space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <span class="text-xs font-bold flex items-center gap-1.5">
                            <Clock class="w-3.5 h-3.5 text-primary" /> When to Send
                          </span>
                          <span class="badge badge-primary badge-soft badge-xs font-semibold">
                            {formatTriggerSchedule(tplAnchorEvent(), computedOffsetHours())}
                          </span>
                        </div>

                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">Amount</span>
                            <input
                              type="number"
                              min={0}
                              max={tplTimingUnit() === "DAYS" ? 14 : 336}
                              class="input input-bordered input-xs bg-base-100"
                              value={tplTimingAmount()}
                              onInput={(e) =>
                                setTplTimingAmount(
                                  Math.max(0, Math.round(Number(e.currentTarget.value) || 0))
                                )
                              }
                            />
                          </label>

                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">Unit</span>
                            <select
                              class="select select-bordered select-xs bg-base-100"
                              value={tplTimingUnit()}
                              onChange={(e) =>
                                setTplTimingUnit(e.currentTarget.value as "HOURS" | "DAYS")
                              }
                            >
                              <option value="DAYS">Days</option>
                              <option value="HOURS">Hours</option>
                            </select>
                          </label>

                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">Timing</span>
                            <select
                              class="select select-bordered select-xs bg-base-100"
                              disabled={tplAnchorEvent() === "BOOKING_CONFIRMED"}
                              value={
                                tplAnchorEvent() === "BOOKING_CONFIRMED"
                                  ? "AFTER"
                                  : tplTimingDirection()
                              }
                              onChange={(e) =>
                                setTplTimingDirection(
                                  e.currentTarget.value as "BEFORE" | "AFTER"
                                )
                              }
                            >
                              <Show when={tplAnchorEvent() !== "BOOKING_CONFIRMED"}>
                                <option value="BEFORE">Before</option>
                              </Show>
                              <option value="AFTER">After</option>
                            </select>
                          </label>

                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">Milestone</span>
                            <select
                              class="select select-bordered select-xs bg-base-100"
                              disabled={editingTrigger() !== "CUSTOM"}
                              value={tplAnchorEvent()}
                              onChange={(e) => {
                                const next = e.currentTarget.value as AutomationAnchorEvent;
                                setTplAnchorEvent(next);
                                if (next === "BOOKING_CONFIRMED") {
                                  setTplTimingDirection("AFTER");
                                }
                              }}
                            >
                              <option value="CHECK_IN">Check-In</option>
                              <option value="CHECK_OUT">Check-Out</option>
                              <option value="BOOKING_CONFIRMED">Booking Confirmed</option>
                            </select>
                          </label>
                        </div>

                        <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-base-300/60">
                          <label class="flex items-center gap-2 text-xs">
                            <span class="opacity-75 font-medium">
                              Optional Min Stay Filter (nights):
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={90}
                              placeholder="Any"
                              class="input input-bordered input-xs w-20 bg-base-100"
                              value={tplMinStayNights()}
                              onInput={(e) => setTplMinStayNights(e.currentTarget.value)}
                            />
                          </label>
                          <span class="text-[11px] opacity-65">
                            e.g. set 4 so a &ldquo;2 days after Check-In&rdquo; message only sends
                            on 4+ night stays.
                          </span>
                        </div>
                      </div>
                    </Show>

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
                                    {d.triggerType === "CUSTOM" && d.templateTitle
                                      ? d.templateTitle
                                      : TRIGGER_LABELS[d.triggerType] ?? d.triggerType}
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

                {/* Due Messages Review & Send Modal */}
                <Show when={dueModalOpen()}>
                  <div
                    class="modal modal-open z-50"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="due-messages-modal-title"
                  >
                    <div class="modal-box max-w-3xl w-11/12 h-[82vh] max-h-[760px] flex flex-col p-0 overflow-hidden border border-base-300 shadow-2xl">
                      <div class="px-5 py-3.5 border-b border-base-300 bg-base-200/60 flex items-center justify-between gap-3 shrink-0">
                        <div>
                          <h3
                            id="due-messages-modal-title"
                            class="font-bold text-base flex items-center gap-2"
                          >
                            <Clock class="w-4 h-4 text-primary" />
                            <span>Due Automated Messages ({dueMessages().length})</span>
                          </h3>
                          <p class="text-xs opacity-75 mt-0.5">
                            Review each message below before sending. Uncheck any message you want
                            to skip for now.
                          </p>
                        </div>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs gap-1"
                            disabled={loadingDuePreview()}
                            onClick={() => void refreshDuePreview()}
                          >
                            <RefreshCw
                              class={`w-3.5 h-3.5 ${loadingDuePreview() ? "animate-spin" : ""}`}
                            />
                            Refresh
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost btn-sm btn-circle"
                            aria-label="Close due messages preview"
                            onClick={() => setDueModalOpen(false)}
                          >
                            <X class="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
                        <Show
                          when={!loadingDuePreview()}
                          fallback={
                            <div class="py-12 flex flex-col items-center justify-center gap-2 opacity-70 text-xs">
                              <span class="loading loading-spinner loading-md text-primary" />
                              <span>Checking stays for due automated messages…</span>
                            </div>
                          }
                        >
                          <Show
                            when={dueMessages().length > 0}
                            fallback={
                              <div class="py-12 text-center space-y-2">
                                <CheckCircle2 class="w-8 h-8 text-success mx-auto opacity-80" />
                                <p class="font-semibold text-sm">All caught up!</p>
                                <p class="text-xs opacity-75 max-w-md mx-auto">
                                  No automated messages are currently due to send. When an upcoming
                                  booking reaches one of your trigger windows, it will appear here
                                  for review.
                                </p>
                              </div>
                            }
                          >
                            <div class="flex items-center justify-between text-xs pb-1 border-b border-base-200">
                              <span class="font-semibold opacity-80">
                                {selectedDueKeys().length} of {dueMessages().length} selected to
                                send
                              </span>
                              <div class="flex items-center gap-2">
                                <button
                                  type="button"
                                  class="btn btn-ghost btn-xs"
                                  onClick={() =>
                                    setSelectedDueKeys(dueMessages().map((m) => m.key))
                                  }
                                >
                                  Select All
                                </button>
                                <button
                                  type="button"
                                  class="btn btn-ghost btn-xs"
                                  onClick={() => setSelectedDueKeys([])}
                                >
                                  Deselect All
                                </button>
                              </div>
                            </div>

                            <For each={dueMessages()}>
                              {(item) => {
                                const checked = () => selectedDueKeys().includes(item.key);
                                return (
                                  <div
                                    class={`rounded-box border p-3.5 space-y-2 transition ${
                                      checked()
                                        ? "border-primary/40 bg-base-100 shadow-xs"
                                        : "border-base-300 bg-base-200/40 opacity-65"
                                    }`}
                                  >
                                    <div class="flex items-start justify-between gap-3">
                                      <label class="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                                        <input
                                          type="checkbox"
                                          class="checkbox checkbox-primary checkbox-xs mt-1 shrink-0"
                                          checked={checked()}
                                          onChange={() => toggleDueKey(item.key)}
                                        />
                                        <div class="min-w-0 space-y-0.5">
                                          <div class="flex flex-wrap items-center gap-1.5">
                                            <span class="font-bold text-xs">
                                              {item.propertyTitle}
                                            </span>
                                            <span class="text-xs opacity-70">
                                              → {item.guestName}
                                            </span>
                                            <span class="badge badge-secondary badge-outline badge-xs">
                                              {item.templateTitle}
                                            </span>
                                          </div>
                                          <div class="text-[11px] opacity-70 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <span>
                                              Stay: {formatUsDate(item.checkIn)} →{" "}
                                              {formatUsDate(item.checkOut)}
                                            </span>
                                            <span>·</span>
                                            <span>{item.timingLabel}</span>
                                            <span>·</span>
                                            <span>
                                              Due {new Date(item.dueAt).toLocaleString()}
                                            </span>
                                          </div>
                                        </div>
                                      </label>

                                      <div class="flex flex-wrap items-center justify-end gap-1 shrink-0">
                                        <span class="badge badge-ghost badge-xs gap-0.5">
                                          <MessageSquare class="w-2.5 h-2.5" /> In-App
                                        </span>
                                        <Show when={item.sendEmail}>
                                          <span class="badge badge-info badge-outline badge-xs gap-0.5">
                                            <Mail class="w-2.5 h-2.5" /> Email
                                          </span>
                                        </Show>
                                        <Show when={item.sendSms}>
                                          <span class="badge badge-primary badge-outline badge-xs gap-0.5">
                                            <Smartphone class="w-2.5 h-2.5" /> SMS
                                          </span>
                                        </Show>
                                      </div>
                                    </div>

                                    <div class="rounded-lg bg-base-200/60 border border-base-300/70 p-2.5 text-xs whitespace-pre-wrap leading-relaxed">
                                      {item.renderedBody}
                                    </div>
                                  </div>
                                );
                              }}
                            </For>
                          </Show>
                        </Show>
                      </div>

                      <div class="px-5 py-3 border-t border-base-300 bg-base-200/50 flex items-center justify-between gap-2 shrink-0">
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm"
                          onClick={() => setDueModalOpen(false)}
                        >
                          Close
                        </button>
                        <Show when={dueMessages().length > 0}>
                          <button
                            type="button"
                            class="btn btn-primary btn-sm gap-1.5"
                            disabled={runningDue() || selectedDueKeys().length === 0}
                            onClick={() => void handleRunDueAutomations()}
                          >
                            <ActionLabel
                              pending={runningDue()}
                              done={actionFb.isDone("runDue")}
                              idle={`Send ${selectedDueKeys().length} Due Message${
                                selectedDueKeys().length === 1 ? "" : "s"
                              } Now`}
                              pendingText="Sending..."
                              doneText="Sent!"
                              idleIcon={<Send class="w-3.5 h-3.5" />}
                            />
                          </button>
                        </Show>
                      </div>
                    </div>
                    <div
                      class="modal-backdrop bg-black/50"
                      onClick={() => setDueModalOpen(false)}
                    />
                  </div>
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
