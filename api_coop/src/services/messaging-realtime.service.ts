import crypto from "node:crypto";
import type { Response } from "express";
import { Client } from "pg";
import { databaseConnectionString, pool } from "../db/index.js";

export const MESSAGING_NOTIFY_CHANNEL = "coop_messaging_events";
const KEEPALIVE_INTERVAL_MS = 25_000;
const MAX_RECENT_EVENT_IDS = 500;
const MAX_NOTIFY_BODY_CHARS = 1_500;

export interface RealtimeMessagePayload {
  id: string;
  senderId: string;
  senderRole: "GUEST" | "HOST";
  senderName: string;
  body: string;
  bodyTruncated?: boolean;
  isAutomated: boolean;
  automationTrigger: string | null;
  sentViaEmail: boolean;
  sentViaSms: boolean;
  emailDeliveryStatus: string | null;
  smsDeliveryStatus: string | null;
  createdAt: string;
}

export type MessagingRealtimeEvent =
  | {
      eventId: string;
      type: "message";
      conversationId: string;
      recipientUserIds: string[];
      message: RealtimeMessagePayload;
    }
  | {
      eventId: string;
      type: "read";
      conversationId: string;
      recipientUserIds: string[];
      readerUserId: string;
      readerRole: "GUEST" | "HOST";
      readAt: string;
    };

export interface SseWriter {
  write: (chunk: string) => boolean | void;
  end?: () => void;
}

interface ActiveClient {
  id: string;
  userId: string;
  writer: SseWriter;
  keepaliveTimer: ReturnType<typeof setInterval> | null;
}

export function formatSseFrame(eventName: string, data: unknown): string {
  const json = JSON.stringify(data);
  return `event: ${eventName}\ndata: ${json}\n\n`;
}

export function buildRealtimeMessagePayload(input: {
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
  createdAt: Date | string;
}): RealtimeMessagePayload {
  const truncated = input.body.length > MAX_NOTIFY_BODY_CHARS;
  const safeBody = truncated ? input.body.slice(0, MAX_NOTIFY_BODY_CHARS) : input.body;
  return {
    id: input.id,
    senderId: input.senderId,
    senderRole: input.senderRole,
    senderName: input.senderName,
    body: safeBody,
    ...(truncated ? { bodyTruncated: true } : {}),
    isAutomated: Boolean(input.isAutomated),
    automationTrigger: input.automationTrigger ?? null,
    sentViaEmail: Boolean(input.sentViaEmail),
    sentViaSms: Boolean(input.sentViaSms),
    emailDeliveryStatus: input.emailDeliveryStatus ?? null,
    smsDeliveryStatus: input.smsDeliveryStatus ?? null,
    createdAt:
      input.createdAt instanceof Date ? input.createdAt.toISOString() : String(input.createdAt),
  };
}

class MessagingRealtimeBroker {
  private clientsByUser = new Map<string, Set<ActiveClient>>();
  private totalClients = 0;
  private recentEventIds = new Set<string>();
  private recentEventOrder: string[] = [];

  private pgListener: Client | null = null;
  private connecting = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private closed = false;

  private markEventSeen(eventId: string): boolean {
    if (this.recentEventIds.has(eventId)) return false;
    this.recentEventIds.add(eventId);
    this.recentEventOrder.push(eventId);
    if (this.recentEventOrder.length > MAX_RECENT_EVENT_IDS) {
      const oldest = this.recentEventOrder.shift();
      if (oldest) this.recentEventIds.delete(oldest);
    }
    return true;
  }

  public getActiveClientCount(): number {
    return this.totalClients;
  }

  public subscribe(
    userId: string,
    writer: SseWriter,
    options?: { enableKeepalive?: boolean; enablePgListener?: boolean }
  ): () => void {
    const client: ActiveClient = {
      id: crypto.randomUUID(),
      userId,
      writer,
      keepaliveTimer: null,
    };

    let set = this.clientsByUser.get(userId);
    if (!set) {
      set = new Set();
      this.clientsByUser.set(userId, set);
    }
    set.add(client);
    this.totalClients += 1;

    if (options?.enableKeepalive !== false) {
      client.keepaliveTimer = setInterval(() => {
        try {
          client.writer.write(": keepalive\n\n");
        } catch {
          unsubscribe();
        }
      }, KEEPALIVE_INTERVAL_MS);
      if (typeof client.keepaliveTimer.unref === "function") {
        client.keepaliveTimer.unref();
      }
    }

    if (options?.enablePgListener !== false && process.env.NODE_ENV !== "test") {
      void this.ensurePgListener();
    }

    let removed = false;
    const unsubscribe = () => {
      if (removed) return;
      removed = true;
      if (client.keepaliveTimer) {
        clearInterval(client.keepaliveTimer);
        client.keepaliveTimer = null;
      }
      const userSet = this.clientsByUser.get(userId);
      if (userSet) {
        userSet.delete(client);
        if (userSet.size === 0) {
          this.clientsByUser.delete(userId);
        }
      }
      this.totalClients = Math.max(0, this.totalClients - 1);
      if (this.totalClients === 0) {
        void this.teardownPgListener();
      }
    };

    return unsubscribe;
  }

  public dispatchLocal(event: MessagingRealtimeEvent): number {
    if (!this.markEventSeen(event.eventId)) return 0;

    let delivered = 0;
    const uniqueRecipients = new Set(event.recipientUserIds);
    for (const targetUserId of uniqueRecipients) {
      const clients = this.clientsByUser.get(targetUserId);
      if (!clients || clients.size === 0) continue;

      const frame =
        event.type === "message"
          ? formatSseFrame("message", {
              conversationId: event.conversationId,
              message: {
                ...event.message,
                isMine: event.message.senderId === targetUserId,
              },
            })
          : formatSseFrame("read", {
              conversationId: event.conversationId,
              readerUserId: event.readerUserId,
              readerRole: event.readerRole,
              readAt: event.readAt,
            });

      for (const client of Array.from(clients)) {
        try {
          client.writer.write(frame);
          delivered += 1;
        } catch {
          // Drop broken streams silently; close handler will clean up
        }
      }
    }
    return delivered;
  }

  public async publish(
    input:
      | Omit<Extract<MessagingRealtimeEvent, { type: "message" }>, "eventId">
      | Omit<Extract<MessagingRealtimeEvent, { type: "read" }>, "eventId">
  ): Promise<void> {
    const event: MessagingRealtimeEvent = {
      ...input,
      eventId: crypto.randomUUID(),
    } as MessagingRealtimeEvent;

    // 1. Instant local delivery for clients on this API instance
    this.dispatchLocal(event);

    // 2. Broadcast across all other Cloud Run instances via PostgreSQL LISTEN/NOTIFY
    if (process.env.NODE_ENV === "test") return;
    try {
      const payload = JSON.stringify(event);
      if (Buffer.byteLength(payload, "utf8") < 7_800) {
        await pool.query("SELECT pg_notify($1, $2)", [MESSAGING_NOTIFY_CHANNEL, payload]);
      }
    } catch (err) {
      // Never fail a message write if NOTIFY hiccups
      console.warn("Messaging pg_notify warning:", err instanceof Error ? err.message : err);
    }
  }

  private async ensurePgListener(): Promise<void> {
    if (this.closed || this.pgListener || this.connecting || this.totalClients === 0) return;
    this.connecting = true;
    try {
      const client = new Client({
        connectionString: databaseConnectionString,
      });

      client.on("notification", (msg) => {
        if (msg.channel !== MESSAGING_NOTIFY_CHANNEL || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as MessagingRealtimeEvent;
          if (parsed && typeof parsed.eventId === "string" && Array.isArray(parsed.recipientUserIds)) {
            this.dispatchLocal(parsed);
          }
        } catch {
          // Ignore malformed payloads
        }
      });

      const handleDrop = (err?: Error) => {
        if (err) {
          console.warn("Messaging PG listener disconnected:", err.message);
        }
        if (this.pgListener === client) {
          this.pgListener = null;
        }
        try {
          client.removeAllListeners();
        } catch {
          // ignore
        }
        this.scheduleReconnect();
      };

      client.on("error", handleDrop);
      client.on("end", () => handleDrop());

      await client.connect();
      if (this.closed || this.totalClients === 0) {
        await client.end().catch(() => undefined);
        return;
      }

      await client.query(`LISTEN ${MESSAGING_NOTIFY_CHANNEL}`);
      this.pgListener = client;
      this.reconnectAttempt = 0;
    } catch (err) {
      console.warn(
        "Messaging PG listener connect failed; will retry:",
        err instanceof Error ? err.message : err
      );
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.totalClients === 0 || this.reconnectTimer) return;
    const delays = [1_000, 2_000, 5_000, 10_000];
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)] ?? 10_000;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.ensurePgListener();
    }, delay);
    if (typeof this.reconnectTimer.unref === "function") {
      this.reconnectTimer.unref();
    }
  }

  private async teardownPgListener(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const client = this.pgListener;
    this.pgListener = null;
    if (client) {
      try {
        client.removeAllListeners();
        await client.end();
      } catch {
        // ignore close errors
      }
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    for (const clients of this.clientsByUser.values()) {
      for (const client of Array.from(clients)) {
        if (client.keepaliveTimer) {
          clearInterval(client.keepaliveTimer);
          client.keepaliveTimer = null;
        }
        try {
          client.writer.end?.();
        } catch {
          // ignore
        }
      }
    }
    this.clientsByUser.clear();
    this.totalClients = 0;
    await this.teardownPgListener();
  }
}

export const messagingRealtimeBroker = new MessagingRealtimeBroker();

export function registerMessagingSseStream(
  userId: string,
  res: Response,
  onCloseHook?: (cleanup: () => void) => void
): () => void {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  res.write(formatSseFrame("connected", { ok: true, connectedAt: new Date().toISOString() }));

  const unsubscribe = messagingRealtimeBroker.subscribe(userId, res);
  onCloseHook?.(unsubscribe);
  return unsubscribe;
}

export async function closeMessagingRealtimeBroker(): Promise<void> {
  await messagingRealtimeBroker.close();
}
