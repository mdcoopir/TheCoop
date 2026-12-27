import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";

export const MESSAGES_UPDATED_EVENT = "coop:messages-updated";

export function notifyMessagesUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MESSAGES_UPDATED_EVENT));
}

export type StreamConnectionStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface IncomingSseMessageEvent {
  conversationId: string;
  message: {
    id: string;
    senderId: string;
    senderRole: "GUEST" | "HOST";
    senderName: string;
    body: string;
    bodyTruncated?: boolean;
    isAutomated: boolean;
    automationTrigger: string | null;
    sentViaEmail?: boolean;
    sentViaSms?: boolean;
    emailDeliveryStatus?: string | null;
    smsDeliveryStatus?: string | null;
    isMine: boolean;
    createdAt: string;
  };
}

export interface IncomingSseReadEvent {
  conversationId: string;
  readerUserId: string;
  readerRole: "GUEST" | "HOST";
  readAt: string;
}

export interface ParsedSseFrame {
  event: string;
  data: string;
}

/**
 * Parses complete SSE blocks separated by blank lines ("\n\n" or "\r\n\r\n"),
 * returning parsed frames plus any trailing partial block to retain in the buffer.
 */
export function parseSseBlocks(buffer: string): {
  frames: ParsedSseFrame[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  const frames: ParsedSseFrame[] = [];

  for (const rawBlock of parts) {
    if (!rawBlock.trim()) continue;
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of rawBlock.split("\n")) {
      if (!line || line.startsWith(":")) continue; // Comment / keepalive
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim() || "message";
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length > 0) {
      frames.push({ event: eventName, data: dataLines.join("\n") });
    }
  }

  return { frames, remainder };
}

export function getCalendarDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function formatChatDayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatUsDate(iso);

  const dayKey = getCalendarDayKey(iso);
  const todayKey = getCalendarDayKey(now.toISOString());
  if (dayKey === todayKey) return "Today";

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === getCalendarDayKey(yesterday.toISOString())) return "Yesterday";

  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function formatChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatInboxTimestamp(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const diffMs = Math.max(0, now.getTime() - d.getTime());
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m`;

  const dayKey = getCalendarDayKey(iso);
  const todayKey = getCalendarDayKey(now.toISOString());
  if (dayKey === todayKey) {
    return formatChatTime(iso);
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === getCalendarDayKey(yesterday.toISOString())) {
    return "Yesterday";
  }

  return formatUsDate(d);
}

export interface ConnectMessagingStreamOptions {
  getIdToken: () => Promise<string>;
  onStatus?: (status: StreamConnectionStatus) => void;
  onMessage?: (event: IncomingSseMessageEvent) => void;
  onRead?: (event: IncomingSseReadEvent) => void;
  onReconnected?: () => void;
}

/**
 * Connects to GET /api/messages/stream via authenticated fetch SSE streaming.
 * Automatically pauses when the browser tab is hidden, reconnects with backoff,
 * and refreshes the Firebase ID token on each reconnect.
 */
export function connectMessagingStream(options: ConnectMessagingStreamOptions): () => void {
  if (typeof window === "undefined") return () => {};

  let disposed = false;
  let controller: AbortController | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;
  let hasConnectedOnce = false;

  const clearTimer = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const abortActive = () => {
    if (controller) {
      controller.abort();
      controller = null;
    }
  };

  const scheduleReconnect = () => {
    if (disposed || document.visibilityState === "hidden") return;
    clearTimer();
    const delays = [1_000, 2_000, 5_000, 10_000, 15_000];
    const delay = delays[Math.min(attempt, delays.length - 1)] ?? 15_000;
    attempt += 1;
    options.onStatus?.("reconnecting");
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      void openStream();
    }, delay);
  };

  const openStream = async () => {
    if (disposed || document.visibilityState === "hidden") return;
    clearTimer();
    abortActive();

    const activeController = new AbortController();
    controller = activeController;
    options.onStatus?.(hasConnectedOnce ? "reconnecting" : "connecting");

    try {
      const token = await options.getIdToken();
      if (disposed || activeController.signal.aborted) return;

      const res = await fetch(`${getApiBaseUrl()}/api/messages/stream`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream",
        },
        cache: "no-store",
        signal: activeController.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`SSE HTTP ${res.status}`);
      }

      const wasReconnect = hasConnectedOnce;
      hasConnectedOnce = true;
      attempt = 0;
      options.onStatus?.("live");
      if (wasReconnect) {
        options.onReconnected?.();
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (!disposed && !activeController.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const { frames, remainder } = parseSseBlocks(buffer);
          buffer = remainder;
          for (const frame of frames) {
            if (frame.event === "message") {
              try {
                options.onMessage?.(JSON.parse(frame.data) as IncomingSseMessageEvent);
              } catch {
                // ignore malformed frame
              }
            } else if (frame.event === "read") {
              try {
                options.onRead?.(JSON.parse(frame.data) as IncomingSseReadEvent);
              } catch {
                // ignore malformed frame
              }
            }
          }
        }
      }

      if (!disposed && !activeController.signal.aborted) {
        scheduleReconnect();
      }
    } catch {
      if (!disposed && !activeController.signal.aborted) {
        scheduleReconnect();
      }
    }
  };

  const handleVisibilityChange = () => {
    if (disposed) return;
    if (document.visibilityState === "hidden") {
      clearTimer();
      abortActive();
      options.onStatus?.("offline");
    } else {
      attempt = 0;
      void openStream();
    }
  };

  document.addEventListener("visibilitychange", handleVisibilityChange);
  void openStream();

  return () => {
    disposed = true;
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    clearTimer();
    abortActive();
  };
}
