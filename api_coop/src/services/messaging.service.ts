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
import {
  buildRealtimeMessagePayload,
  messagingRealtimeBroker,
} from "./messaging-realtime.service.js";

export const BUILTIN_AUTOMATION_TRIGGER_TYPES = [
  "BOOKING_CONFIRMED",
  "PRE_CHECKIN",
  "MID_STAY",
  "POST_CHECKOUT",
] as const;

export const AUTOMATION_TRIGGER_TYPES = [
  ...BUILTIN_AUTOMATION_TRIGGER_TYPES,
  "CUSTOM",
] as const;

export type BuiltinAutomationTriggerType =
  (typeof BUILTIN_AUTOMATION_TRIGGER_TYPES)[number];
export type AutomationTriggerType = (typeof AUTOMATION_TRIGGER_TYPES)[number];

export const AUTOMATION_ANCHOR_EVENTS = [
  "BOOKING_CONFIRMED",
  "CHECK_IN",
  "CHECK_OUT",
] as const;

export type AutomationAnchorEvent = (typeof AUTOMATION_ANCHOR_EVENTS)[number];

export const MAX_CUSTOM_AUTOMATION_RULES_PER_HOST = 20;

export interface StarterAutomationTemplate {
  triggerType: BuiltinAutomationTriggerType;
  anchorEvent: AutomationAnchorEvent;
  label: string;
  description: string;
  defaultOffsetHours: number;
  title: string;
  bodyTemplate: string;
}

export interface CustomTriggerPreset {
  id: string;
  label: string;
  anchorEvent: AutomationAnchorEvent;
  offsetHours: number;
  minStayNights: number | null;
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
    anchorEvent: "BOOKING_CONFIRMED",
    label: "Booking Confirmed",
    description: "Sent immediately as soon as a guest completes checkout.",
    defaultOffsetHours: 0,
    title: "Welcome & Reservation Confirmation",
    bodyTemplate:
      "Hi {{guest_name}}! Thank you for booking {{property_title}} in {{city}}, {{state}} for {{check_in}} to {{check_out}} ({{guest_count}} guest(s)). I'll send full check-in instructions, Wi-Fi, and parking details before your arrival. Reply here anytime if you have questions!",
  },
  {
    triggerType: "PRE_CHECKIN",
    anchorEvent: "CHECK_IN",
    label: "Pre-Check-In Instructions",
    description: "Sent automatically before check-in (default: 72 hours / 3 days before).",
    defaultOffsetHours: -72,
    title: "Check-In Details & Arrival Guide",
    bodyTemplate:
      "Hi {{guest_name}}, we're excited to host you at {{property_title}} starting {{check_in}}!\n\nAddress: {{address}}, {{city}}, {{state}}\nCheck-in time: 3:00 PM\n\nPlease message me here if you need early arrival recommendations or have any questions on your way in. Safe travels!\n— {{host_name}}",
  },
  {
    triggerType: "MID_STAY",
    anchorEvent: "CHECK_IN",
    label: "Mid-Stay Check-In",
    description: "Friendly check-in after arrival to catch any issues early (default: 24 hours after check-in).",
    defaultOffsetHours: 24,
    title: "Quick Mid-Stay Check-In",
    bodyTemplate:
      "Hi {{guest_name}}, just checking in to make sure everything at {{property_title}} is comfortable and going smoothly! Let me know if you need anything or would like local dining tips in {{city}}.",
  },
  {
    triggerType: "POST_CHECKOUT",
    anchorEvent: "CHECK_OUT",
    label: "Post-Checkout Thank You & Review",
    description: "Sent after checkout to thank guests and invite a review & Trip Journal (default: 2 hours after checkout).",
    defaultOffsetHours: 2,
    title: "Thank You for Staying With Us!",
    bodyTemplate:
      "Thank you for staying at {{property_title}}, {{guest_name}}! We hope you had a wonderful trip to {{city}}. If you have a moment, we'd love a review—and you can document & share your memories in My Trips & Stays. Hope to welcome you back soon!\n— {{host_name}}",
  },
];

export const CUSTOM_TRIGGER_PRESETS: CustomTriggerPreset[] = [
  {
    id: "morning-door-code",
    label: "Morning of Check-In (4h before)",
    anchorEvent: "CHECK_IN",
    offsetHours: -4,
    minStayNights: null,
    title: "Door Code & Arrival Reminder",
    bodyTemplate:
      "Hi {{guest_name}}! Your stay at {{property_title}} starts today ({{check_in}}). Here are your quick arrival reminders and entry details—reply here anytime if you need help getting settled in!\n— {{host_name}}",
  },
  {
    id: "two-days-after-checkin",
    label: "2 Days After Check-In (4+ nt stays)",
    anchorEvent: "CHECK_IN",
    offsetHours: 48,
    minStayNights: 4,
    title: "Day 2 Stay Check-In & Local Tips",
    bodyTemplate:
      "Hi {{guest_name}}, hope you're settling in nicely at {{property_title}}! Since you're with us for a few days, let me know if you need fresh towels, extra supplies, or favorite local spots around {{city}}.\n— {{host_name}}",
  },
  {
    id: "night-before-checkout",
    label: "Evening Before Check-Out (14h before)",
    anchorEvent: "CHECK_OUT",
    offsetHours: -14,
    minStayNights: null,
    title: "Friendly Checkout Reminder",
    bodyTemplate:
      "Hi {{guest_name}}, we hope you've had an amazing time in {{city}}! Just a gentle reminder that checkout from {{property_title}} is tomorrow ({{check_out}}) by 11:00 AM. Please lock up when you head out and message us once you're on the road. Safe travels!\n— {{host_name}}",
  },
  {
    id: "three-days-after-checkout",
    label: "3 Days After Check-Out Follow-Up",
    anchorEvent: "CHECK_OUT",
    offsetHours: 72,
    minStayNights: null,
    title: "Review Reminder & Welcome Back",
    bodyTemplate:
      "Hi {{guest_name}}, thanks again for choosing {{property_title}}! If you haven't had a chance yet, a quick review really helps our family business and future guests visiting {{city}}. We'd love to host you again anytime!\n— {{host_name}}",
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

export function resolveAnchorEvent(
  triggerType: string,
  anchorEvent?: string | null
): AutomationAnchorEvent {
  if (
    anchorEvent === "BOOKING_CONFIRMED" ||
    anchorEvent === "CHECK_IN" ||
    anchorEvent === "CHECK_OUT"
  ) {
    return anchorEvent;
  }
  if (triggerType === "BOOKING_CONFIRMED") return "BOOKING_CONFIRMED";
  if (triggerType === "POST_CHECKOUT") return "CHECK_OUT";
  return "CHECK_IN";
}

export function formatAutomationTimingLabel(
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
      ? "Immediately at Booking Confirmation"
      : `At ${anchorText}`;
  }

  const direction = offsetHours < 0 ? "before" : "after";
  const absHours = Math.abs(offsetHours);
  if (absHours % 24 === 0) {
    const days = absHours / 24;
    return `${days} ${days === 1 ? "day" : "days"} ${direction} ${anchorText}`;
  }
  return `${absHours} ${absHours === 1 ? "hour" : "hours"} ${direction} ${anchorText}`;
}

export function countStayNights(checkInIso: string, checkOutIso: string): number {
  const startMs = new Date(`${checkInIso}T00:00:00Z`).getTime();
  const endMs = new Date(`${checkOutIso}T00:00:00Z`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.max(0, Math.round((endMs - startMs) / 86_400_000));
}

/**
 * Computes the UTC timestamp when a scheduled automated message becomes due.
 * - CHECK_IN anchors to checkIn at 15:00 UTC + offsetHours
 * - CHECK_OUT anchors to checkOut at 11:00 UTC + offsetHours
 * - BOOKING_CONFIRMED with offsetHours <= 0 is due immediately (returns null)
 * - BOOKING_CONFIRMED with offsetHours > 0 anchors to bookedAt + offsetHours
 */
export function computeTriggerDueAt(
  triggerType: AutomationTriggerType,
  checkInIso: string,
  checkOutIso: string,
  offsetHours: number,
  options?: {
    anchorEvent?: AutomationAnchorEvent | null | undefined;
    bookedAt?: Date | string | null | undefined;
  }
): Date | null {
  const anchor = resolveAnchorEvent(triggerType, options?.anchorEvent);

  if (anchor === "BOOKING_CONFIRMED") {
    if (offsetHours <= 0) return null;
    if (!options?.bookedAt) return null;
    const bookedMs =
      options.bookedAt instanceof Date
        ? options.bookedAt.getTime()
        : new Date(options.bookedAt).getTime();
    if (Number.isNaN(bookedMs)) return null;
    return new Date(bookedMs + offsetHours * 60 * 60 * 1000);
  }

  const anchorIso =
    anchor === "CHECK_OUT"
      ? `${checkOutIso}T11:00:00Z`
      : `${checkInIso}T15:00:00Z`;
  const anchorMs = new Date(anchorIso).getTime();
  if (Number.isNaN(anchorMs)) return null;
  return new Date(anchorMs + offsetHours * 60 * 60 * 1000);
}

/**
 * Guardrail check determining whether a scheduled rule should fire for a booking at `now`.
 */
export function shouldFireScheduledRule(input: {
  triggerType: AutomationTriggerType;
  anchorEvent: AutomationAnchorEvent;
  offsetHours: number;
  minStayNights?: number | null | undefined;
  checkInIso: string;
  checkOutIso: string;
  bookedAt?: Date | string | null | undefined;
  now: Date;
}): boolean {
  const stayNights = countStayNights(input.checkInIso, input.checkOutIso);
  if (input.minStayNights && input.minStayNights > 0 && stayNights < input.minStayNights) {
    return false;
  }

  const dueAt = computeTriggerDueAt(
    input.triggerType,
    input.checkInIso,
    input.checkOutIso,
    input.offsetHours,
    { anchorEvent: input.anchorEvent, bookedAt: input.bookedAt }
  );
  if (!dueAt || dueAt.getTime() > input.now.getTime()) {
    return false;
  }

  // Never send a CHECK_IN or pre-checkout message after checkout has already passed
  const checkOutEndMs = new Date(`${input.checkOutIso}T23:59:59Z`).getTime();
  const isBeforeCheckOut =
    input.anchorEvent === "CHECK_IN" ||
    (input.anchorEvent === "CHECK_OUT" && input.offsetHours < 0) ||
    input.anchorEvent === "BOOKING_CONFIRMED";
  if (isBeforeCheckOut && !Number.isNaN(checkOutEndMs) && input.now.getTime() > checkOutEndMs) {
    return false;
  }

  // For last-minute bookings, skip stale pre-arrival rules whose due time was already before booking creation
  if (input.bookedAt && input.offsetHours < 0) {
    const bookedMs =
      input.bookedAt instanceof Date
        ? input.bookedAt.getTime()
        : new Date(input.bookedAt).getTime();
    if (!Number.isNaN(bookedMs) && dueAt.getTime() < bookedMs - 60 * 60 * 1000) {
      return false;
    }
  }

  return true;
}

export function selectEffectiveTemplate<
  T extends { propertyId: string | null; triggerType: string; isEnabled: boolean },
>(templates: T[], propertyId: string, triggerType: BuiltinAutomationTriggerType): T | null {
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

export function selectActiveCustomTemplatesForProperty<
  T extends { propertyId: string | null; triggerType: string; isEnabled: boolean },
>(templates: T[], propertyId: string): T[] {
  return templates.filter(
    (t) =>
      t.triggerType === "CUSTOM" &&
      t.isEnabled &&
      (t.propertyId === null || t.propertyId === propertyId)
  );
}

function isMissingTableOrColumnError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42P01" || code === "42703";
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
  automationLabel?: string | undefined;
  bodyTemplate: string;
  sendEmail?: boolean | undefined;
  sendSms?: boolean | undefined;
}): Promise<boolean> {
  const [alreadySent] = await db
    .select({ id: automatedMessageDispatches.id })
    .from(automatedMessageDispatches)
    .where(
      params.triggerType === "CUSTOM"
        ? and(
            eq(automatedMessageDispatches.bookingId, params.bookingId),
            eq(automatedMessageDispatches.templateId, params.templateId)
          )
        : and(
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

  const displayTrigger =
    params.triggerType === "CUSTOM"
      ? (params.automationLabel || "Custom").slice(0, 40)
      : params.triggerType;

  const [msg] = await db
    .insert(conversationMessages)
    .values({
      conversationId,
      senderId: params.hostId,
      body: renderedBody,
      isAutomated: true,
      automationTrigger: displayTrigger,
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

  void messagingRealtimeBroker.publish({
    type: "message",
    conversationId,
    recipientUserIds: [params.guestId, params.hostId],
    message: buildRealtimeMessagePayload({
      id: msg.id,
      senderId: params.hostId,
      senderRole: "HOST",
      senderName: params.hostFirstName,
      body: renderedBody,
      isAutomated: true,
      automationTrigger: displayTrigger,
      sentViaEmail: delivery.sentViaEmail,
      sentViaSms: delivery.sentViaSms,
      emailDeliveryStatus: delivery.emailDeliveryStatus,
      smsDeliveryStatus: delivery.smsDeliveryStatus,
      createdAt: now,
    }),
  });

  return true;
}

/**
 * Immediately sends the host's enabled BOOKING_CONFIRMED automated message
 * (plus any immediate CUSTOM rules anchored to BOOKING_CONFIRMED with offsetHours <= 0)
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
        managementMode: properties.managementMode,
      })
      .from(bookings)
      .innerJoin(properties, eq(bookings.propertyId, properties.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!row || (row.status !== "CONFIRMED" && row.status !== "COMPLETED")) {
      return false;
    }
    // Skip VMP automated messages when the property is managed by OwnerRez to prevent duplicate guest messages
    if (row.managementMode === "OWNERREZ") {
      return false;
    }

    const templates = await db
      .select({
        id: hostMessageTemplates.id,
        propertyId: hostMessageTemplates.propertyId,
        triggerType: hostMessageTemplates.triggerType,
        anchorEvent: hostMessageTemplates.anchorEvent,
        offsetHours: hostMessageTemplates.offsetHours,
        minStayNights: hostMessageTemplates.minStayNights,
        title: hostMessageTemplates.title,
        bodyTemplate: hostMessageTemplates.bodyTemplate,
        isEnabled: hostMessageTemplates.isEnabled,
        sendEmail: hostMessageTemplates.sendEmail,
        sendSms: hostMessageTemplates.sendSms,
      })
      .from(hostMessageTemplates)
      .where(
        and(
          eq(hostMessageTemplates.hostId, row.hostId),
          inArray(hostMessageTemplates.triggerType, ["BOOKING_CONFIRMED", "CUSTOM"])
        )
      );

    const stayNights = countStayNights(row.checkIn, row.checkOut);
    const chosenBuiltin = selectEffectiveTemplate(templates, row.propertyId, "BOOKING_CONFIRMED");
    const immediateCustom = selectActiveCustomTemplatesForProperty(templates, row.propertyId).filter(
      (t) =>
        resolveAnchorEvent(t.triggerType, t.anchorEvent) === "BOOKING_CONFIRMED" &&
        t.offsetHours <= 0 &&
        (!t.minStayNights || stayNights >= t.minStayNights)
    );

    const rulesToSend = [
      ...(chosenBuiltin ? [chosenBuiltin] : []),
      ...immediateCustom,
    ];
    if (rulesToSend.length === 0) return false;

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

    let sentAny = false;
    for (const rule of rulesToSend) {
      const sent = await dispatchSingleAutomation({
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
        templateId: rule.id,
        triggerType: rule.triggerType as AutomationTriggerType,
        automationLabel: rule.title,
        bodyTemplate: rule.bodyTemplate,
        sendEmail: rule.sendEmail,
        sendSms: rule.sendSms,
      });
      if (sent) sentAny = true;
    }

    return sentAny;
  } catch (err) {
    if (isMissingTableOrColumnError(err)) return false;
    console.warn(`Booking confirmed automation failed for booking ${bookingId}:`, err);
    return false;
  }
}

export interface ScheduledDispatchSummary {
  checked: number;
  dispatched: number;
  skipped: number;
}

export interface DueAutomatedMessagePreview {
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

interface DueAutomationCandidate {
  booking: {
    bookingId: string;
    status: string;
    guestCount: number;
    guestId: string;
    bookedAt: Date;
    checkIn: string;
    checkOut: string;
    propertyId: string;
    propertyTitle: string;
    city: string;
    state: string;
    address: string;
    addressLine2: string | null;
    hostId: string;
  };
  rule: {
    id: string;
    hostId: string;
    propertyId: string | null;
    triggerType: string;
    anchorEvent: string | null;
    offsetHours: number;
    minStayNights: number | null;
    title: string;
    bodyTemplate: string;
    isEnabled: boolean;
    sendEmail: boolean;
    sendSms: boolean;
  };
  anchorEvent: AutomationAnchorEvent;
  dueAt: Date;
  guestFirstName: string;
  guestLastName: string;
  guestRecipient: MessageDeliveryRecipient | undefined;
  hostFirstName: string;
  renderedBody: string;
}

async function collectDueScheduledCandidates(options?: {
  hostId?: string | undefined;
  now?: Date | undefined;
}): Promise<{ checked: number; skippedBeforeReady: number; candidates: DueAutomationCandidate[] }> {
  const now = options?.now ?? new Date();
  const scheduledBuiltinTriggers: BuiltinAutomationTriggerType[] = [
    "PRE_CHECKIN",
    "MID_STAY",
    "POST_CHECKOUT",
  ];
  const scheduledQueryTypes: AutomationTriggerType[] = [
    ...scheduledBuiltinTriggers,
    "CUSTOM",
  ];

  const templateRows = await db
    .select({
      id: hostMessageTemplates.id,
      hostId: hostMessageTemplates.hostId,
      propertyId: hostMessageTemplates.propertyId,
      triggerType: hostMessageTemplates.triggerType,
      anchorEvent: hostMessageTemplates.anchorEvent,
      offsetHours: hostMessageTemplates.offsetHours,
      minStayNights: hostMessageTemplates.minStayNights,
      title: hostMessageTemplates.title,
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
            inArray(hostMessageTemplates.triggerType, scheduledQueryTypes)
          )
        : inArray(hostMessageTemplates.triggerType, scheduledQueryTypes)
    );

  if (templateRows.length === 0) {
    return { checked: 0, skippedBeforeReady: 0, candidates: [] };
  }

  const hostIds = Array.from(new Set(templateRows.map((t) => t.hostId)));
  const templatesByHost = new Map<string, typeof templateRows>();
  for (const tpl of templateRows) {
    const list = templatesByHost.get(tpl.hostId) ?? [];
    list.push(tpl);
    templatesByHost.set(tpl.hostId, list);
  }

  // Inspect stays within -16 days past checkout through +30 days before check-in
  const bookingRows = await db
    .select({
      bookingId: bookings.id,
      status: bookings.status,
      guestCount: bookings.guestCount,
      guestId: bookings.guestId,
      bookedAt: bookings.createdAt,
      checkIn: sql<string>`lower(${bookings.stayDates})::text`,
      checkOut: sql<string>`upper(${bookings.stayDates})::text`,
      propertyId: properties.id,
      propertyTitle: properties.title,
      city: properties.city,
      state: properties.stateProvince,
      address: properties.addressLine1,
      addressLine2: properties.addressLine2,
      hostId: properties.hostId,
      managementMode: properties.managementMode,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(
      and(
        inArray(properties.hostId, hostIds),
        inArray(bookings.status, ["CONFIRMED", "COMPLETED"]),
        sql`COALESCE(${properties.managementMode}, 'VMP') <> 'OWNERREZ'`,
        sql`upper(${bookings.stayDates}) >= CURRENT_DATE - INTERVAL '16 days'`,
        sql`lower(${bookings.stayDates}) <= CURRENT_DATE + INTERVAL '30 days'`
      )
    );

  if (bookingRows.length === 0) {
    return { checked: 0, skippedBeforeReady: 0, candidates: [] };
  }

  const bookingIds = bookingRows.map((b) => b.bookingId);
  const userIds = Array.from(
    new Set(bookingRows.flatMap((b) => [b.guestId, b.hostId]))
  );

  const [participantRows, existingDispatches] = await Promise.all([
    db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        emailVerifiedAt: users.emailVerifiedAt,
        emailNotificationsEnabled: users.emailNotificationsEnabled,
        phoneNumber: users.phoneNumber,
        phoneVerifiedAt: users.phoneVerifiedAt,
        smsNotificationsEnabled: users.smsNotificationsEnabled,
      })
      .from(users)
      .where(inArray(users.id, userIds)),
    db
      .select({
        bookingId: automatedMessageDispatches.bookingId,
        templateId: automatedMessageDispatches.templateId,
        triggerType: automatedMessageDispatches.triggerType,
      })
      .from(automatedMessageDispatches)
      .where(inArray(automatedMessageDispatches.bookingId, bookingIds)),
  ]);

  const participantMap = new Map(participantRows.map((u) => [u.id, u]));
  const sentBuiltinKeys = new Set<string>();
  const sentCustomKeys = new Set<string>();
  for (const d of existingDispatches) {
    if (d.triggerType === "CUSTOM" && d.templateId) {
      sentCustomKeys.add(`${d.bookingId}:${d.templateId}`);
    } else if (d.triggerType !== "CUSTOM") {
      sentBuiltinKeys.add(`${d.bookingId}:${d.triggerType}`);
    }
  }

  let checked = 0;
  let skippedBeforeReady = 0;
  const candidates: DueAutomationCandidate[] = [];

  for (const booking of bookingRows) {
    const hostTemplates = templatesByHost.get(booking.hostId) ?? [];

    const candidateRules: typeof templateRows = [];
    for (const trigger of scheduledBuiltinTriggers) {
      const effective = selectEffectiveTemplate(hostTemplates, booking.propertyId, trigger);
      if (effective) candidateRules.push(effective);
    }
    const customRules = selectActiveCustomTemplatesForProperty(
      hostTemplates,
      booking.propertyId
    ).filter((r) => {
      const anchor = resolveAnchorEvent(r.triggerType, r.anchorEvent);
      return !(anchor === "BOOKING_CONFIRMED" && r.offsetHours <= 0);
    });
    candidateRules.push(...customRules);

    for (const rule of candidateRules) {
      checked += 1;
      const anchorEvent = resolveAnchorEvent(rule.triggerType, rule.anchorEvent);
      const alreadyDispatched =
        rule.triggerType === "CUSTOM"
          ? sentCustomKeys.has(`${booking.bookingId}:${rule.id}`)
          : sentBuiltinKeys.has(`${booking.bookingId}:${rule.triggerType}`);

      if (alreadyDispatched) {
        skippedBeforeReady += 1;
        continue;
      }

      const ready = shouldFireScheduledRule({
        triggerType: rule.triggerType as AutomationTriggerType,
        anchorEvent,
        offsetHours: rule.offsetHours,
        minStayNights: rule.minStayNights,
        checkInIso: booking.checkIn,
        checkOutIso: booking.checkOut,
        bookedAt: booking.bookedAt,
        now,
      });

      const dueAt = computeTriggerDueAt(
        rule.triggerType as AutomationTriggerType,
        booking.checkIn,
        booking.checkOut,
        rule.offsetHours,
        { anchorEvent, bookedAt: booking.bookedAt }
      );

      if (!ready || !dueAt) {
        skippedBeforeReady += 1;
        continue;
      }

      const guestUser = participantMap.get(booking.guestId);
      const hostUser = participantMap.get(booking.hostId);
      const guestFirstName = guestUser?.firstName ?? "there";
      const guestLastName = guestUser?.lastName ?? "";
      const hostFirstName = hostUser?.firstName ?? "Your Host";

      const renderedBody = renderMessageTemplate(rule.bodyTemplate, {
        guestName: guestFirstName,
        hostName: hostFirstName,
        propertyTitle: booking.propertyTitle,
        city: booking.city,
        state: booking.state,
        address: [booking.address, booking.addressLine2].filter(Boolean).join(", "),
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guestCount: booking.guestCount,
      });

      if (!renderedBody) {
        skippedBeforeReady += 1;
        continue;
      }

      candidates.push({
        booking,
        rule,
        anchorEvent,
        dueAt,
        guestFirstName,
        guestLastName,
        guestRecipient: guestUser,
        hostFirstName,
        renderedBody,
      });
    }
  }

  candidates.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  return { checked, skippedBeforeReady, candidates };
}

/**
 * Previews every scheduled automated message that is currently due without sending anything.
 */
export async function previewDueAutomatedMessages(options?: {
  hostId?: string | undefined;
  now?: Date | undefined;
}): Promise<DueAutomatedMessagePreview[]> {
  try {
    const { candidates } = await collectDueScheduledCandidates(options);
    return candidates.map((c) => ({
      key: `${c.booking.bookingId}:${c.rule.id}`,
      bookingId: c.booking.bookingId,
      propertyId: c.booking.propertyId,
      propertyTitle: c.booking.propertyTitle,
      guestName: c.guestLastName
        ? `${c.guestFirstName} ${c.guestLastName.slice(0, 1)}.`
        : c.guestFirstName,
      checkIn: c.booking.checkIn,
      checkOut: c.booking.checkOut,
      templateId: c.rule.id,
      triggerType: c.rule.triggerType as AutomationTriggerType,
      templateTitle: c.rule.title,
      timingLabel: formatAutomationTimingLabel(c.anchorEvent, c.rule.offsetHours),
      dueAt: c.dueAt.toISOString(),
      renderedBody: c.renderedBody,
      sendEmail: c.rule.sendEmail,
      sendSms: c.rule.sendSms,
    }));
  } catch (err) {
    if (isMissingTableOrColumnError(err)) return [];
    throw err;
  }
}

/**
 * Processes due PRE_CHECKIN, MID_STAY, POST_CHECKOUT, and CUSTOM automated messages.
 * Optionally scoped to a single hostId and/or specific selected (bookingId, templateId) items.
 */
export async function processScheduledAutomatedMessages(options?: {
  hostId?: string | undefined;
  now?: Date | undefined;
  selectedItems?: Array<{ bookingId: string; templateId: string }> | undefined;
}): Promise<ScheduledDispatchSummary> {
  const { checked, skippedBeforeReady, candidates } = await collectDueScheduledCandidates({
    hostId: options?.hostId,
    now: options?.now,
  });

  const selectionSet =
    options?.selectedItems && options.selectedItems.length > 0
      ? new Set(options.selectedItems.map((i) => `${i.bookingId}:${i.templateId}`))
      : null;

  let dispatched = 0;
  let skipped = skippedBeforeReady;

  for (const c of candidates) {
    if (selectionSet && !selectionSet.has(`${c.booking.bookingId}:${c.rule.id}`)) {
      skipped += 1;
      continue;
    }

    const sent = await dispatchSingleAutomation({
      bookingId: c.booking.bookingId,
      propertyId: c.booking.propertyId,
      propertyTitle: c.booking.propertyTitle,
      city: c.booking.city,
      state: c.booking.state,
      address: [c.booking.address, c.booking.addressLine2].filter(Boolean).join(", "),
      checkIn: c.booking.checkIn,
      checkOut: c.booking.checkOut,
      guestCount: c.booking.guestCount,
      guestId: c.booking.guestId,
      guestFirstName: c.guestFirstName,
      guestRecipient: c.guestRecipient,
      hostId: c.booking.hostId,
      hostFirstName: c.hostFirstName,
      templateId: c.rule.id,
      triggerType: c.rule.triggerType as AutomationTriggerType,
      automationLabel: c.rule.title,
      bodyTemplate: c.rule.bodyTemplate,
      sendEmail: c.rule.sendEmail,
      sendSms: c.rule.sendSms,
    });

    if (sent) dispatched += 1;
    else skipped += 1;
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
  anchorEvent?: AutomationAnchorEvent | undefined;
  offsetHours?: number | undefined;
  customTitle?: string | undefined;
  propertyTitle?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  extraNotes?: string | undefined;
}): Promise<{ title: string; bodyTemplate: string; extractionMode: "AI" | "FALLBACK" }> {
  const starter =
    DEFAULT_AUTOMATION_TEMPLATES.find((t) => t.triggerType === input.triggerType) ??
    DEFAULT_AUTOMATION_TEMPLATES[0]!;

  const resolvedAnchor = resolveAnchorEvent(input.triggerType, input.anchorEvent);
  const resolvedOffset =
    typeof input.offsetHours === "number" ? input.offsetHours : starter.defaultOffsetHours;
  const timingDesc = formatAutomationTimingLabel(resolvedAnchor, resolvedOffset);
  const isCustom = input.triggerType === "CUSTOM";

  const fallbackTitle = isCustom
    ? input.customTitle?.trim() || `Automated Message (${timingDesc})`
    : starter.title;
  const fallbackBody = isCustom
    ? `Hi {{guest_name}}, hope you're enjoying everything with your stay at {{property_title}} in {{city}}, {{state}}!${
        input.extraNotes?.trim() ? `\n\n${input.extraNotes.trim()}` : ""
      }\n\nPlease reply here anytime if you need anything!\n— {{host_name}}`
    : input.extraNotes?.trim()
      ? `${starter.bodyTemplate}\n\n${input.extraNotes.trim()}`
      : starter.bodyTemplate;

  const prompt = [
    "You are the Vacation Marketplace Host Plus AI Automation Template Writer.",
    isCustom
      ? `Create a polished automated guest message template for a custom host trigger named "${fallbackTitle}", scheduled to send: ${timingDesc}.`
      : `Create a polished automated guest message template for trigger: ${starter.label} (${starter.description}).`,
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
      return { title: fallbackTitle, bodyTemplate: fallbackBody, extractionMode: "FALLBACK" };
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
        : fallbackTitle;
    const bodyTemplate =
      typeof parsed.bodyTemplate === "string" && parsed.bodyTemplate.trim()
        ? parsed.bodyTemplate.trim().slice(0, 4000)
        : fallbackBody;
    return { title, bodyTemplate, extractionMode: "AI" };
  } catch {
    return { title: fallbackTitle, bodyTemplate: fallbackBody, extractionMode: "FALLBACK" };
  }
}

export { isNull };
