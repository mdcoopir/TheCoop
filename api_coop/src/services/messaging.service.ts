import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  automatedMessageDispatches,
  bookings,
  conversationMessages,
  conversations,
  hostMessageTemplates,
  properties,
  users,
} from "../db/schema.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import {
  deliverMessageChannels,
  type MessageDeliveryRecipient,
} from "./notification-delivery.service.js";

export const AUTOMATION_TRIGGER_TYPES = [
  "BOOKING_CONFIRMED",
  "PRE_CHECKIN",
  "MID_STAY",
  "POST_CHECKOUT",
] as const;

export type AutomationTriggerType = (typeof AUTOMATION_TRIGGER_TYPES)[number];

export interface StarterAutomationTemplate {
  triggerType: AutomationTriggerType;
  label: string;
  description: string;
  defaultOffsetHours: number;
  title: string;
  bodyTemplate: string;
}

export const SUPPORTED_MERGE_TAGS = [
  { tag: "{{guest_name}}", description: "Guest's first name" },
  { tag: "{{host_name}}", description: "Host's first name" },
  { tag: "{{property_title}}", description: "Property listing title" },
  { tag: "{{city}}", description: "Property city" },
  { tag: "{{state}}", description: "Property state/province" },
  { tag: "{{address}}", description: "Street address (confirmed bookings only)" },
  { tag: "{{check_in}}", description: "Check-in date (YYYY-MM-DD)" },
  { tag: "{{check_out}}", description: "Check-out date (YYYY-MM-DD)" },
  { tag: "{{guest_count}}", description: "Number of guests" },
] as const;

export const DEFAULT_AUTOMATION_TEMPLATES: StarterAutomationTemplate[] = [
  {
    triggerType: "BOOKING_CONFIRMED",
    label: "Booking Confirmed",
    description: "Sent immediately as soon as a guest completes checkout.",
    defaultOffsetHours: 0,
    title: "Welcome & Reservation Confirmation",
    bodyTemplate:
      "Hi {{guest_name}}! Thank you for booking {{property_title}} in {{city}}, {{state}} for {{check_in}} to {{check_out}} ({{guest_count}} guest(s)). I'll send full check-in instructions, Wi-Fi, and parking details before your arrival. Reply here anytime if you have questions!",
  },
  {
    triggerType: "PRE_CHECKIN",
    label: "Pre-Check-In Instructions",
    description: "Sent automatically before check-in (default: 72 hours / 3 days before).",
    defaultOffsetHours: -72,
    title: "Check-In Details & Arrival Guide",
    bodyTemplate:
      "Hi {{guest_name}}, we're excited to host you at {{property_title}} starting {{check_in}}!\n\nAddress: {{address}}, {{city}}, {{state}}\nCheck-in time: 3:00 PM\n\nPlease message me here if you need early arrival recommendations or have any questions on your way in. Safe travels!\n— {{host_name}}",
  },
  {
    triggerType: "MID_STAY",
    label: "Mid-Stay Check-In",
    description: "Friendly check-in after arrival to catch any issues early (default: 24 hours after check-in).",
    defaultOffsetHours: 24,
    title: "Quick Mid-Stay Check-In",
    bodyTemplate:
      "Hi {{guest_name}}, just checking in to make sure everything at {{property_title}} is comfortable and going smoothly! Let me know if you need anything or would like local dining tips in {{city}}.",
  },
  {
    triggerType: "POST_CHECKOUT",
    label: "Post-Checkout Thank You & Review",
    description: "Sent after checkout to thank guests and invite a review & Trip Journal (default: 2 hours after checkout).",
    defaultOffsetHours: 2,
    title: "Thank You for Staying With Us!",
    bodyTemplate:
      "Thank you for staying at {{property_title}}, {{guest_name}}! We hope you had a wonderful trip to {{city}}. If you have a moment, we'd love a review—and you can document & share your memories in My Trips & Stays. Hope to welcome you back soon!\n— {{host_name}}",
  },
];

export interface MessageTemplateVariables {
  guestName: string;
  hostName: string;
  propertyTitle: string;
  city: string;
  state: string;
  address?: string | null | undefined;
  checkIn?: string | null | undefined;
  checkOut?: string | null | undefined;
  guestCount?: number | null | undefined;
}

export function renderMessageTemplate(
  template: string,
  vars: MessageTemplateVariables
): string {
  const replacements: Record<string, string> = {
    "{{guest_name}}": vars.guestName || "there",
    "{{host_name}}": vars.hostName || "Your Host",
    "{{property_title}}": vars.propertyTitle || "our property",
    "{{city}}": vars.city || "",
    "{{state}}": vars.state || "",
    "{{address}}": vars.address?.trim() || "(address provided after confirmation)",
    "{{check_in}}": vars.checkIn || "",
    "{{check_out}}": vars.checkOut || "",
    "{{guest_count}}": vars.guestCount ? String(vars.guestCount) : "1",
  };

  let rendered = template;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(value);
  }
  return rendered.trim();
}

/**
 * Computes the UTC timestamp when a scheduled automated message becomes due.
 * - PRE_CHECKIN & MID_STAY anchor to checkIn at 15:00 UTC + offsetHours
 * - POST_CHECKOUT anchors to checkOut at 11:00 UTC + offsetHours
 * - BOOKING_CONFIRMED is due immediately (returns null anchor -> caller dispatches immediately)
 */
export function computeTriggerDueAt(
  triggerType: AutomationTriggerType,
  checkInIso: string,
  checkOutIso: string,
  offsetHours: number
): Date | null {
  if (triggerType === "BOOKING_CONFIRMED") return null;

  const anchorIso =
    triggerType === "POST_CHECKOUT"
      ? `${checkOutIso}T11:00:00Z`
      : `${checkInIso}T15:00:00Z`;
  const anchorMs = new Date(anchorIso).getTime();
  if (Number.isNaN(anchorMs)) return null;
  return new Date(anchorMs + offsetHours * 60 * 60 * 1000);
}

export function selectEffectiveTemplate<
  T extends { propertyId: string | null; triggerType: string; isEnabled: boolean },
>(templates: T[], propertyId: string, triggerType: AutomationTriggerType): T | null {
  const propertyOverride = templates.find(
    (t) => t.triggerType === triggerType && t.propertyId === propertyId
  );
  if (propertyOverride) {
    return propertyOverride.isEnabled ? propertyOverride : null;
  }
  const globalDefault = templates.find(
    (t) => t.triggerType === triggerType && t.propertyId === null
  );
  if (globalDefault) {
    return globalDefault.isEnabled ? globalDefault : null;
  }
  return null;
}

function isMissingTableError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42P01";
}

async function ensureConversationForBooking(params: {
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  guestId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
}): Promise<string> {
  const [existing] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.bookingId, params.bookingId))
    .limit(1);

  if (existing) return existing.id;

  const now = new Date();
  const [created] = await db
    .insert(conversations)
    .values({
      propertyId: params.propertyId,
      bookingId: params.bookingId,
      guestId: params.guestId,
      hostId: params.hostId,
      subject: `${params.propertyTitle} (${params.checkIn} to ${params.checkOut})`.slice(0, 160),
      lastMessageAt: now,
      hostLastReadAt: now,
      updatedAt: now,
    })
    .returning({ id: conversations.id });

  if (!created) {
    throw new Error("Failed to create booking conversation");
  }
  return created.id;
}

async function dispatchSingleAutomation(params: {
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  city: string;
  state: string;
  address: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  guestId: string;
  guestFirstName: string;
  guestRecipient?: MessageDeliveryRecipient | undefined;
  hostId: string;
  hostFirstName: string;
  templateId: string;
  triggerType: AutomationTriggerType;
  bodyTemplate: string;
  sendEmail?: boolean | undefined;
  sendSms?: boolean | undefined;
}): Promise<boolean> {
  const [alreadySent] = await db
    .select({ id: automatedMessageDispatches.id })
    .from(automatedMessageDispatches)
    .where(
      and(
        eq(automatedMessageDispatches.bookingId, params.bookingId),
        eq(automatedMessageDispatches.triggerType, params.triggerType)
      )
    )
    .limit(1);

  if (alreadySent) return false;

  const conversationId = await ensureConversationForBooking({
    bookingId: params.bookingId,
    propertyId: params.propertyId,
    propertyTitle: params.propertyTitle,
    guestId: params.guestId,
    hostId: params.hostId,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
  });

  const renderedBody = renderMessageTemplate(params.bodyTemplate, {
    guestName: params.guestFirstName,
    hostName: params.hostFirstName,
    propertyTitle: params.propertyTitle,
    city: params.city,
    state: params.state,
    address: params.address,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    guestCount: params.guestCount,
  });

  if (!renderedBody) return false;

  const now = new Date();
  const delivery =
    params.guestRecipient && (params.sendEmail || params.sendSms)
      ? await deliverMessageChannels({
          conversationId,
          senderName: params.hostFirstName,
          propertyTitle: params.propertyTitle,
          subject: `${params.propertyTitle} (${params.checkIn} to ${params.checkOut})`,
          body: renderedBody,
          recipient: params.guestRecipient,
          sendEmail: Boolean(params.sendEmail),
          sendSms: Boolean(params.sendSms),
        })
      : {
          sentViaEmail: false,
          sentViaSms: false,
          emailDeliveryStatus: null,
          smsDeliveryStatus: null,
        };

  const [msg] = await db
    .insert(conversationMessages)
    .values({
      conversationId,
      senderId: params.hostId,
      body: renderedBody,
      isAutomated: true,
      automationTrigger: params.triggerType,
      sentViaEmail: delivery.sentViaEmail,
      sentViaSms: delivery.sentViaSms,
      emailDeliveryStatus: delivery.emailDeliveryStatus,
      smsDeliveryStatus: delivery.smsDeliveryStatus,
      createdAt: now,
    })
    .returning({ id: conversationMessages.id });

  if (!msg) return false;

  await db
    .update(conversations)
    .set({
      lastMessageAt: now,
      hostLastReadAt: now,
      updatedAt: now,
    })
    .where(eq(conversations.id, conversationId));

  await db
    .insert(automatedMessageDispatches)
    .values({
      bookingId: params.bookingId,
      templateId: params.templateId,
      triggerType: params.triggerType,
      conversationMessageId: msg.id,
      dispatchedAt: now,
    })
    .onConflictDoNothing();

  return true;
}

/**
 * Immediately sends the host's enabled BOOKING_CONFIRMED automated message
 * into the booking's conversation thread when a reservation is confirmed.
 * Fails open if messaging tables are not yet migrated.
 */
export async function dispatchBookingConfirmedAutomation(
  bookingId: string
): Promise<boolean> {
  try {
    const [row] = await db
      .select({
        bookingId: bookings.id,
        status: bookings.status,
        guestCount: bookings.guestCount,
        guestId: bookings.guestId,
        checkIn: sql<string>`lower(${bookings.stayDates})::text`,
        checkOut: sql<string>`upper(${bookings.stayDates})::text`,
        propertyId: properties.id,
        propertyTitle: properties.title,
        city: properties.city,
        state: properties.stateProvince,
        address: properties.addressLine1,
        addressLine2: properties.addressLine2,
        hostId: properties.hostId,
      })
      .from(bookings)
      .innerJoin(properties, eq(bookings.propertyId, properties.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!row || (row.status !== "CONFIRMED" && row.status !== "COMPLETED")) {
      return false;
    }

    const templates = await db
      .select({
        id: hostMessageTemplates.id,
        propertyId: hostMessageTemplates.propertyId,
        triggerType: hostMessageTemplates.triggerType,
        bodyTemplate: hostMessageTemplates.bodyTemplate,
        isEnabled: hostMessageTemplates.isEnabled,
        sendEmail: hostMessageTemplates.sendEmail,
        sendSms: hostMessageTemplates.sendSms,
      })
      .from(hostMessageTemplates)
      .where(
        and(
          eq(hostMessageTemplates.hostId, row.hostId),
          eq(hostMessageTemplates.triggerType, "BOOKING_CONFIRMED")
        )
      );

    const chosen = selectEffectiveTemplate(templates, row.propertyId, "BOOKING_CONFIRMED");
    if (!chosen) return false;

    const participantRows = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        email: users.email,
        emailVerifiedAt: users.emailVerifiedAt,
        emailNotificationsEnabled: users.emailNotificationsEnabled,
        phoneNumber: users.phoneNumber,
        phoneVerifiedAt: users.phoneVerifiedAt,
        smsNotificationsEnabled: users.smsNotificationsEnabled,
      })
      .from(users)
      .where(inArray(users.id, [row.guestId, row.hostId]));
    const participantMap = new Map(participantRows.map((u) => [u.id, u]));
    const guestUser = participantMap.get(row.guestId);
    const hostUser = participantMap.get(row.hostId);

    return await dispatchSingleAutomation({
      bookingId: row.bookingId,
      propertyId: row.propertyId,
      propertyTitle: row.propertyTitle,
      city: row.city,
      state: row.state,
      address: [row.address, row.addressLine2].filter(Boolean).join(", "),
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      guestCount: row.guestCount,
      guestId: row.guestId,
      guestFirstName: guestUser?.firstName ?? "there",
      guestRecipient: guestUser,
      hostId: row.hostId,
      hostFirstName: hostUser?.firstName ?? "Your Host",
      templateId: chosen.id,
      triggerType: "BOOKING_CONFIRMED",
      bodyTemplate: chosen.bodyTemplate,
      sendEmail: chosen.sendEmail,
      sendSms: chosen.sendSms,
    });
  } catch (err) {
    if (isMissingTableError(err)) return false;
    console.warn(`Booking confirmed automation failed for booking ${bookingId}:`, err);
    return false;
  }
}

export interface ScheduledDispatchSummary {
  checked: number;
  dispatched: number;
  skipped: number;
}

/**
 * Processes due PRE_CHECKIN, MID_STAY, and POST_CHECKOUT automated messages.
 * Optionally scoped to a single hostId when triggered from the Host Dashboard.
 */
export async function processScheduledAutomatedMessages(options?: {
  hostId?: string | undefined;
  now?: Date | undefined;
}): Promise<ScheduledDispatchSummary> {
  const now = options?.now ?? new Date();
  const scheduledTriggers: AutomationTriggerType[] = [
    "PRE_CHECKIN",
    "MID_STAY",
    "POST_CHECKOUT",
  ];

  const templateRows = await db
    .select({
      id: hostMessageTemplates.id,
      hostId: hostMessageTemplates.hostId,
      propertyId: hostMessageTemplates.propertyId,
      triggerType: hostMessageTemplates.triggerType,
      offsetHours: hostMessageTemplates.offsetHours,
      bodyTemplate: hostMessageTemplates.bodyTemplate,
      isEnabled: hostMessageTemplates.isEnabled,
      sendEmail: hostMessageTemplates.sendEmail,
      sendSms: hostMessageTemplates.sendSms,
    })
    .from(hostMessageTemplates)
    .where(
      options?.hostId
        ? and(
            eq(hostMessageTemplates.hostId, options.hostId),
            inArray(hostMessageTemplates.triggerType, scheduledTriggers)
          )
        : inArray(hostMessageTemplates.triggerType, scheduledTriggers)
    );

  if (templateRows.length === 0) {
    return { checked: 0, dispatched: 0, skipped: 0 };
  }

  const hostIds = Array.from(new Set(templateRows.map((t) => t.hostId)));
  const templatesByHost = new Map<string, typeof templateRows>();
  for (const tpl of templateRows) {
    const list = templatesByHost.get(tpl.hostId) ?? [];
    list.push(tpl);
    templatesByHost.set(tpl.hostId, list);
  }

  // Only inspect stays within a reasonable +/- 30 day window around today
  const bookingRows = await db
    .select({
      bookingId: bookings.id,
      status: bookings.status,
      guestCount: bookings.guestCount,
      guestId: bookings.guestId,
      checkIn: sql<string>`lower(${bookings.stayDates})::text`,
      checkOut: sql<string>`upper(${bookings.stayDates})::text`,
      propertyId: properties.id,
      propertyTitle: properties.title,
      city: properties.city,
      state: properties.stateProvince,
      address: properties.addressLine1,
      addressLine2: properties.addressLine2,
      hostId: properties.hostId,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(
      and(
        inArray(properties.hostId, hostIds),
        inArray(bookings.status, ["CONFIRMED", "COMPLETED"]),
        sql`upper(${bookings.stayDates}) >= CURRENT_DATE - INTERVAL '7 days'`,
        sql`lower(${bookings.stayDates}) <= CURRENT_DATE + INTERVAL '30 days'`
      )
    );

  if (bookingRows.length === 0) {
    return { checked: 0, dispatched: 0, skipped: 0 };
  }

  const userIds = Array.from(
    new Set(bookingRows.flatMap((b) => [b.guestId, b.hostId]))
  );
  const participantRows = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      emailNotificationsEnabled: users.emailNotificationsEnabled,
      phoneNumber: users.phoneNumber,
      phoneVerifiedAt: users.phoneVerifiedAt,
      smsNotificationsEnabled: users.smsNotificationsEnabled,
    })
    .from(users)
    .where(inArray(users.id, userIds));
  const participantMap = new Map(participantRows.map((u) => [u.id, u]));

  let checked = 0;
  let dispatched = 0;
  let skipped = 0;

  for (const booking of bookingRows) {
    const hostTemplates = templatesByHost.get(booking.hostId) ?? [];

    for (const trigger of scheduledTriggers) {
      const effective = selectEffectiveTemplate(hostTemplates, booking.propertyId, trigger);
      if (!effective) continue;

      checked += 1;
      const dueAt = computeTriggerDueAt(
        trigger,
        booking.checkIn,
        booking.checkOut,
        effective.offsetHours
      );
      if (!dueAt || dueAt.getTime() > now.getTime()) {
        skipped += 1;
        continue;
      }

      // Guard against sending PRE_CHECKIN after the guest has already checked out
      const checkOutMs = new Date(`${booking.checkOut}T23:59:59Z`).getTime();
      if (trigger === "PRE_CHECKIN" && now.getTime() > checkOutMs) {
        skipped += 1;
        continue;
      }

      const guestUser = participantMap.get(booking.guestId);
      const hostUser = participantMap.get(booking.hostId);
      const sent = await dispatchSingleAutomation({
        bookingId: booking.bookingId,
        propertyId: booking.propertyId,
        propertyTitle: booking.propertyTitle,
        city: booking.city,
        state: booking.state,
        address: [booking.address, booking.addressLine2].filter(Boolean).join(", "),
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guestCount: booking.guestCount,
        guestId: booking.guestId,
        guestFirstName: guestUser?.firstName ?? "there",
        guestRecipient: guestUser,
        hostId: booking.hostId,
        hostFirstName: hostUser?.firstName ?? "Your Host",
        templateId: effective.id,
        triggerType: trigger,
        bodyTemplate: effective.bodyTemplate,
        sendEmail: effective.sendEmail,
        sendSms: effective.sendSms,
      });

      if (sent) dispatched += 1;
      else skipped += 1;
    }
  }

  return { checked, dispatched, skipped };
}

export async function draftHostReplyWithAi(input: {
  propertyTitle: string;
  city: string;
  state: string;
  guestName: string;
  hostName: string;
  checkIn?: string | null | undefined;
  checkOut?: string | null | undefined;
  recentMessages: Array<{ senderRole: "GUEST" | "HOST"; body: string }>;
  hostNotes?: string | undefined;
}): Promise<{ draft: string; extractionMode: "AI" | "FALLBACK" }> {
  const lastGuestMsg =
    [...input.recentMessages].reverse().find((m) => m.senderRole === "GUEST")?.body ?? "";

  const fallbackDraft = [
    `Hi ${input.guestName || "there"}! Thanks so much for reaching out about ${input.propertyTitle} in ${input.city}, ${input.state}.`,
    input.hostNotes?.trim()
      ? input.hostNotes.trim()
      : lastGuestMsg
        ? "I'd be happy to help with your question—let me know if there's anything else you need for planning your stay!"
        : "Please let me know if you have any questions about the home, amenities, or local area.",
    `Best,\n${input.hostName || "Your Host"}`,
  ].join("\n\n");

  const transcript = input.recentMessages
    .slice(-8)
    .map((m) => `${m.senderRole}: ${m.body}`)
    .join("\n");

  const prompt = [
    "You are the Vacation Marketplace Host Plus AI Reply Assistant.",
    `Draft a warm, helpful, concise message from host ${input.hostName} to guest ${input.guestName} regarding "${input.propertyTitle}" (${input.city}, ${input.state}).`,
    input.checkIn && input.checkOut
      ? `Stay dates: ${input.checkIn} to ${input.checkOut}`
      : "This is a pre-booking inquiry.",
    transcript ? `Recent conversation:\n${transcript}` : "",
    input.hostNotes ? `Host's key points to include: ${input.hostNotes}` : "",
    "Rules:",
    "- Write ONLY the ready-to-send plain text reply (no markdown quotes or preamble).",
    "- Keep it friendly, accurate, and under 120 words.",
    "- Never invent door codes, Wi-Fi passwords, or private street addresses unless the host gave them in key points.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: { temperature: 0.55 },
    });
    const text = (response.text ?? "").trim();
    if (!text) return { draft: fallbackDraft, extractionMode: "FALLBACK" };
    return { draft: text.slice(0, 2000), extractionMode: "AI" };
  } catch {
    return { draft: fallbackDraft, extractionMode: "FALLBACK" };
  }
}

export async function draftAutomationTemplateWithAi(input: {
  triggerType: AutomationTriggerType;
  propertyTitle?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  extraNotes?: string | undefined;
}): Promise<{ title: string; bodyTemplate: string; extractionMode: "AI" | "FALLBACK" }> {
  const starter =
    DEFAULT_AUTOMATION_TEMPLATES.find((t) => t.triggerType === input.triggerType) ??
    DEFAULT_AUTOMATION_TEMPLATES[0]!;

  const prompt = [
    "You are the Vacation Marketplace Host Plus AI Automation Template Writer.",
    `Create a polished automated guest message template for trigger: ${starter.label} (${starter.description}).`,
    input.propertyTitle ? `Property: ${input.propertyTitle}` : "Applies across all of the host's properties.",
    input.city && input.state ? `Location: ${input.city}, ${input.state}` : "",
    input.extraNotes ? `Host's custom notes to incorporate: ${input.extraNotes}` : "",
    `Available merge tags you should use naturally: ${SUPPORTED_MERGE_TAGS.map((t) => t.tag).join(", ")}`,
    'Output ONLY valid JSON: { "title": string, "bodyTemplate": string }',
    "Keep bodyTemplate warm, scannable, and under 150 words.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.6,
      },
    });
    const raw = (response.text ?? "").trim();
    if (!raw) {
      return {
        title: starter.title,
        bodyTemplate: input.extraNotes?.trim()
          ? `${starter.bodyTemplate}\n\nNote: ${input.extraNotes.trim()}`
          : starter.bodyTemplate,
        extractionMode: "FALLBACK",
      };
    }
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as { title?: unknown; bodyTemplate?: unknown };
    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, 120)
        : starter.title;
    const bodyTemplate =
      typeof parsed.bodyTemplate === "string" && parsed.bodyTemplate.trim()
        ? parsed.bodyTemplate.trim().slice(0, 4000)
        : starter.bodyTemplate;
    return { title, bodyTemplate, extractionMode: "AI" };
  } catch {
    return {
      title: starter.title,
      bodyTemplate: input.extraNotes?.trim()
        ? `${starter.bodyTemplate}\n\n${input.extraNotes.trim()}`
        : starter.bodyTemplate,
      extractionMode: "FALLBACK",
    };
  }
}

export { isNull };
