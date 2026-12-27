import { Router, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  automatedMessageDispatches,
  bookings,
  conversationMessages,
  conversations,
  hostMessageTemplates,
  properties,
  propertyPhotos,
  users,
} from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import {
  AUTOMATION_ANCHOR_EVENTS,
  AUTOMATION_TRIGGER_TYPES,
  BUILTIN_AUTOMATION_TRIGGER_TYPES,
  CUSTOM_TRIGGER_PRESETS,
  DEFAULT_AUTOMATION_TEMPLATES,
  MAX_CUSTOM_AUTOMATION_RULES_PER_HOST,
  SUPPORTED_MERGE_TAGS,
  draftAutomationTemplateWithAi,
  draftHostReplyWithAi,
  previewDueAutomatedMessages,
  processScheduledAutomatedMessages,
  resolveAnchorEvent,
} from "../services/messaging.service.js";
import {
  deliverMessageChannels,
  resolveEmailProviderMode,
  resolveSmsProviderMode,
} from "../services/notification-delivery.service.js";
import {
  buildRealtimeMessagePayload,
  messagingRealtimeBroker,
  registerMessagingSseStream,
} from "../services/messaging-realtime.service.js";
import { sanitizeCommunicationPreferences } from "../services/communication-preferences.js";
import {
  buildPg13RejectionPayload,
  verifyTextFieldsPg13,
  verifyTextPg13,
} from "../services/content-moderation.service.js";

const router = Router();

const conversationIdParamSchema = z.object({
  id: z.string().uuid(),
});

const listConversationsQuerySchema = z.object({
  role: z.enum(["ALL", "GUEST", "HOST"]).default("ALL"),
});

const startConversationSchema = z.object({
  propertyId: z.string().uuid(),
  bookingId: z.string().uuid().optional(),
  body: z.string().trim().min(1).max(5000).optional(),
});

const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  sendEmail: z.boolean().default(false),
  sendSms: z.boolean().default(false),
});

const aiReplySchema = z.object({
  hostNotes: z.string().trim().max(500).optional(),
});

const upsertAutomationSchema = z.object({
  triggerType: z.enum(BUILTIN_AUTOMATION_TRIGGER_TYPES),
  propertyId: z.string().uuid().nullable().optional(),
  anchorEvent: z.enum(AUTOMATION_ANCHOR_EVENTS).optional(),
  offsetHours: z.number().int().min(-336).max(336).default(0),
  minStayNights: z.number().int().min(1).max(90).nullable().optional(),
  title: z.string().trim().min(2).max(120),
  bodyTemplate: z.string().trim().min(5).max(5000),
  isEnabled: z.boolean().default(true),
  sendEmail: z.boolean().default(true),
  sendSms: z.boolean().default(false),
});

const createCustomAutomationSchema = z
  .object({
    propertyId: z.string().uuid().nullable().optional(),
    anchorEvent: z.enum(AUTOMATION_ANCHOR_EVENTS),
    offsetHours: z.number().int().min(-336).max(336).default(0),
    minStayNights: z.number().int().min(1).max(90).nullable().optional(),
    title: z.string().trim().min(2).max(120),
    bodyTemplate: z.string().trim().min(5).max(5000),
    isEnabled: z.boolean().default(true),
    sendEmail: z.boolean().default(true),
    sendSms: z.boolean().default(false),
  })
  .refine(
    (data) => !(data.anchorEvent === "BOOKING_CONFIRMED" && data.offsetHours < 0),
    {
      message: "Booking confirmation triggers cannot be scheduled before the booking is made.",
      path: ["offsetHours"],
    }
  );

const updateAutomationByIdSchema = z
  .object({
    anchorEvent: z.enum(AUTOMATION_ANCHOR_EVENTS).optional(),
    offsetHours: z.number().int().min(-336).max(336).optional(),
    minStayNights: z.number().int().min(1).max(90).nullable().optional(),
    title: z.string().trim().min(2).max(120).optional(),
    bodyTemplate: z.string().trim().min(5).max(5000).optional(),
    isEnabled: z.boolean().optional(),
    sendEmail: z.boolean().optional(),
    sendSms: z.boolean().optional(),
  })
  .refine(
    (data) =>
      !(
        data.anchorEvent === "BOOKING_CONFIRMED" &&
        typeof data.offsetHours === "number" &&
        data.offsetHours < 0
      ),
    {
      message: "Booking confirmation triggers cannot be scheduled before the booking is made.",
      path: ["offsetHours"],
    }
  );

const aiDraftTemplateSchema = z.object({
  triggerType: z.enum(AUTOMATION_TRIGGER_TYPES),
  anchorEvent: z.enum(AUTOMATION_ANCHOR_EVENTS).optional(),
  offsetHours: z.number().int().min(-336).max(336).optional(),
  customTitle: z.string().trim().max(120).optional(),
  propertyId: z.string().uuid().nullable().optional(),
  extraNotes: z.string().trim().max(500).optional(),
});

const runDueAutomationsSchema = z
  .object({
    items: z
      .array(
        z.object({
          bookingId: z.string().uuid(),
          templateId: z.string().uuid(),
        })
      )
      .max(100)
      .optional(),
  })
  .optional();

function isMissingTableError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42P01";
}

// ===========================================================================
// 1. UNREAD CONVERSATION COUNT (FOR NAVBAR BADGE)
// ===========================================================================
router.get(
  "/unread-count",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(200).json({ unreadCount: 0 });

      const rows = await db
        .select({
          id: conversations.id,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
          lastMessageAt: conversations.lastMessageAt,
          guestLastReadAt: conversations.guestLastReadAt,
          hostLastReadAt: conversations.hostLastReadAt,
        })
        .from(conversations)
        .where(or(eq(conversations.guestId, user.id), eq(conversations.hostId, user.id)));

      let unreadCount = 0;
      for (const row of rows) {
        const readAt = row.guestId === user.id ? row.guestLastReadAt : row.hostLastReadAt;
        if (!readAt || row.lastMessageAt.getTime() > readAt.getTime()) {
          unreadCount += 1;
        }
      }

      return res.status(200).json({ unreadCount });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.status(200).json({ unreadCount: 0 });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 1B. REAL-TIME MESSAGE STREAM (SSE + POSTGRESQL LISTEN/NOTIFY)
// ===========================================================================
router.get("/stream", requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser;
  if (!user) return res.status(401).json({ error: "User profile not found" });

  const unsubscribe = registerMessagingSseStream(user.id, res);
  req.on("close", () => {
    unsubscribe();
  });
});

// ===========================================================================
// 2. LIST USER'S CONVERSATIONS (GUEST & HOST UNIFIED INBOX)
// ===========================================================================
router.get(
  "/conversations",
  requireAuth,
  validate({ query: listConversationsQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { role } = req.query as unknown as z.infer<typeof listConversationsQuerySchema>;

      const scopeCondition =
        role === "GUEST"
          ? eq(conversations.guestId, user.id)
          : role === "HOST"
            ? eq(conversations.hostId, user.id)
            : or(eq(conversations.guestId, user.id), eq(conversations.hostId, user.id));

      const rows = await db
        .select({
          id: conversations.id,
          propertyId: conversations.propertyId,
          bookingId: conversations.bookingId,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
          subject: conversations.subject,
          lastMessageAt: conversations.lastMessageAt,
          guestLastReadAt: conversations.guestLastReadAt,
          hostLastReadAt: conversations.hostLastReadAt,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
          coverPhotoUrl: sql<string | null>`(
            SELECT pp.storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties}."id"
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
          bookingStatus: bookings.status,
          checkIn: sql<string | null>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string | null>`upper(${bookings.stayDates})::text`,
          lastMessagePreview: sql<string | null>`(
            SELECT cm.body FROM ${conversationMessages} cm
            WHERE cm.conversation_id = ${conversations}."id"
            ORDER BY cm.created_at DESC
            LIMIT 1
          )`,
          lastMessageAutomated: sql<boolean>`COALESCE((
            SELECT cm.is_automated FROM ${conversationMessages} cm
            WHERE cm.conversation_id = ${conversations}."id"
            ORDER BY cm.created_at DESC
            LIMIT 1
          ), false)`,
        })
        .from(conversations)
        .innerJoin(properties, eq(conversations.propertyId, properties.id))
        .leftJoin(bookings, eq(conversations.bookingId, bookings.id))
        .where(scopeCondition)
        .orderBy(desc(conversations.lastMessageAt))
        .limit(100);

      const counterpartIds = Array.from(
        new Set(rows.map((r) => (r.guestId === user.id ? r.hostId : r.guestId)))
      );
      const counterpartRows =
        counterpartIds.length > 0
          ? await db
              .select({
                id: users.id,
                firstName: users.firstName,
                lastName: users.lastName,
              })
              .from(users)
              .where(inArray(users.id, counterpartIds))
          : [];
      const userMap = new Map(counterpartRows.map((u) => [u.id, u]));

      const formatted = rows.map((row) => {
        const myRole: "GUEST" | "HOST" = row.hostId === user.id ? "HOST" : "GUEST";
        const counterpartId = myRole === "HOST" ? row.guestId : row.hostId;
        const counterpart = userMap.get(counterpartId);
        const lastReadAt = myRole === "HOST" ? row.hostLastReadAt : row.guestLastReadAt;
        const isUnread =
          !lastReadAt || row.lastMessageAt.getTime() > lastReadAt.getTime();

        return {
          id: row.id,
          propertyId: row.propertyId,
          propertyTitle: row.propertyTitle,
          propertyCity: row.propertyCity,
          propertyState: row.propertyState,
          coverPhotoUrl: row.coverPhotoUrl,
          bookingId: row.bookingId,
          bookingStatus: row.bookingStatus,
          checkIn: row.checkIn,
          checkOut: row.checkOut,
          subject: row.subject,
          myRole,
          counterpartName: counterpart
            ? `${counterpart.firstName} ${counterpart.lastName.slice(0, 1)}.`
            : myRole === "HOST"
              ? "Guest"
              : "Host",
          lastMessagePreview: row.lastMessagePreview ?? "",
          lastMessageAutomated: Boolean(row.lastMessageAutomated),
          lastMessageAt: row.lastMessageAt,
          isUnread,
        };
      });

      return res.status(200).json({ conversations: formatted });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.status(200).json({ conversations: [] });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 3. START OR OPEN CONVERSATION (PRE-BOOKING INQUIRY OR BOOKING THREAD)
// ===========================================================================
router.post(
  "/conversations",
  requireAuth,
  validate({ body: startConversationSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId, bookingId, body } = req.body as z.infer<
        typeof startConversationSchema
      >;

      const [prop] = await db
        .select({
          id: properties.id,
          hostId: properties.hostId,
          title: properties.title,
          status: properties.status,
        })
        .from(properties)
        .where(eq(properties.id, propertyId))
        .limit(1);

      if (!prop || prop.status === "ARCHIVED") {
        return res.status(404).json({ error: "Property not found" });
      }

      let guestId = user.id;
      let subject = `Inquiry about ${prop.title}`.slice(0, 160);

      if (bookingId) {
        const [booking] = await db
          .select({
            id: bookings.id,
            propertyId: bookings.propertyId,
            guestId: bookings.guestId,
            checkIn: sql<string>`lower(${bookings.stayDates})::text`,
            checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          })
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.propertyId, prop.id)))
          .limit(1);

        if (!booking || (booking.guestId !== user.id && prop.hostId !== user.id)) {
          return res.status(404).json({ error: "Booking not found" });
        }

        guestId = booking.guestId;
        subject = `${prop.title} (${booking.checkIn} to ${booking.checkOut})`.slice(0, 160);
      } else if (prop.hostId === user.id) {
        return res.status(400).json({
          error: "You cannot start a guest inquiry on your own property.",
        });
      }

      const [existing] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          bookingId
            ? eq(conversations.bookingId, bookingId)
            : and(
                eq(conversations.propertyId, prop.id),
                eq(conversations.guestId, guestId),
                isNull(conversations.bookingId)
              )
        )
        .limit(1);

      const now = new Date();
      let conversationId = existing?.id;

      if (!conversationId) {
        const [created] = await db
          .insert(conversations)
          .values({
            propertyId: prop.id,
            bookingId: bookingId ?? null,
            guestId,
            hostId: prop.hostId,
            subject,
            lastMessageAt: now,
            guestLastReadAt: user.id === guestId ? now : null,
            hostLastReadAt: user.id === prop.hostId ? now : null,
            updatedAt: now,
          })
          .returning({ id: conversations.id });

        if (!created) throw new Error("Failed to create conversation");
        conversationId = created.id;
      }

      let initialMessage = null;
      if (body && body.trim().length > 0) {
        const msgCheck = await verifyTextPg13(body.trim(), { context: "chat message" });
        if (!msgCheck.allowed) {
          return res
            .status(422)
            .json(buildPg13RejectionPayload("message", msgCheck));
        }

        const [msg] = await db
          .insert(conversationMessages)
          .values({
            conversationId,
            senderId: user.id,
            body: body.trim(),
            isAutomated: false,
            createdAt: now,
          })
          .returning();
        initialMessage = msg ?? null;

        await db
          .update(conversations)
          .set({
            lastMessageAt: now,
            ...(user.id === guestId ? { guestLastReadAt: now } : { hostLastReadAt: now }),
            updatedAt: now,
          })
          .where(eq(conversations.id, conversationId));

        if (initialMessage) {
          void messagingRealtimeBroker.publish({
            type: "message",
            conversationId,
            recipientUserIds: [guestId, prop.hostId],
            message: buildRealtimeMessagePayload({
              id: initialMessage.id,
              senderId: user.id,
              senderRole: user.id === prop.hostId ? "HOST" : "GUEST",
              senderName: user.firstName,
              body: initialMessage.body,
              isAutomated: false,
              automationTrigger: null,
              createdAt: initialMessage.createdAt,
            }),
          });
        }
      }

      return res.status(existing ? 200 : 201).json({
        conversationId,
        message: initialMessage,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. GET SINGLE CONVERSATION + MESSAGES (MARKS READ FOR CALLER)
// ===========================================================================
router.get(
  "/conversations/:id",
  requireAuth,
  validate({ params: conversationIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;

      const [thread] = await db
        .select({
          id: conversations.id,
          propertyId: conversations.propertyId,
          bookingId: conversations.bookingId,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
          subject: conversations.subject,
          lastMessageAt: conversations.lastMessageAt,
          guestLastReadAt: conversations.guestLastReadAt,
          hostLastReadAt: conversations.hostLastReadAt,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
          bookingStatus: bookings.status,
          checkIn: sql<string | null>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string | null>`upper(${bookings.stayDates})::text`,
          guestCount: bookings.guestCount,
        })
        .from(conversations)
        .innerJoin(properties, eq(conversations.propertyId, properties.id))
        .leftJoin(bookings, eq(conversations.bookingId, bookings.id))
        .where(eq(conversations.id, id))
        .limit(1);

      if (!thread || (thread.guestId !== user.id && thread.hostId !== user.id)) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      const myRole: "GUEST" | "HOST" = thread.hostId === user.id ? "HOST" : "GUEST";
      const counterpartId = myRole === "HOST" ? thread.guestId : thread.hostId;
      const counterpartLastReadAt =
        myRole === "HOST" ? thread.guestLastReadAt : thread.hostLastReadAt;
      const now = new Date();
      await db
        .update(conversations)
        .set(myRole === "HOST" ? { hostLastReadAt: now } : { guestLastReadAt: now })
        .where(eq(conversations.id, thread.id));

      void messagingRealtimeBroker.publish({
        type: "read",
        conversationId: thread.id,
        recipientUserIds: [counterpartId],
        readerUserId: user.id,
        readerRole: myRole,
        readAt: now.toISOString(),
      });

      const [msgs, participantRows] = await Promise.all([
        db
          .select({
            id: conversationMessages.id,
            senderId: conversationMessages.senderId,
            body: conversationMessages.body,
            isAutomated: conversationMessages.isAutomated,
            automationTrigger: conversationMessages.automationTrigger,
            sentViaEmail: conversationMessages.sentViaEmail,
            sentViaSms: conversationMessages.sentViaSms,
            emailDeliveryStatus: conversationMessages.emailDeliveryStatus,
            smsDeliveryStatus: conversationMessages.smsDeliveryStatus,
            createdAt: conversationMessages.createdAt,
          })
          .from(conversationMessages)
          .where(eq(conversationMessages.conversationId, thread.id))
          .orderBy(asc(conversationMessages.createdAt)),
        db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            email: users.email,
            emailNotificationsEnabled: users.emailNotificationsEnabled,
            phoneNumber: users.phoneNumber,
            phoneVerifiedAt: users.phoneVerifiedAt,
            smsNotificationsEnabled: users.smsNotificationsEnabled,
            communicationPreferences: users.communicationPreferences,
            communicationPreferenceNote: users.communicationPreferenceNote,
          })
          .from(users)
          .where(inArray(users.id, [thread.guestId, thread.hostId])),
      ]);

      const userMap = new Map(participantRows.map((u) => [u.id, u]));
      const guestUser = userMap.get(thread.guestId);
      const hostUser = userMap.get(thread.hostId);
      const recipientUser = myRole === "HOST" ? guestUser : hostUser;
      const canShareGuestDirectContact =
        myRole === "HOST" &&
        (thread.bookingStatus === "CONFIRMED" || thread.bookingStatus === "COMPLETED");

      return res.status(200).json({
        conversation: {
          ...thread,
          myRole,
          counterpartLastReadAt: counterpartLastReadAt
            ? counterpartLastReadAt.toISOString()
            : null,
          guestName: guestUser ? `${guestUser.firstName} ${guestUser.lastName.slice(0, 1)}.` : "Guest",
          hostName: hostUser ? `${hostUser.firstName} ${hostUser.lastName.slice(0, 1)}.` : "Host",
          guestCommunicationPreferences: sanitizeCommunicationPreferences(
            guestUser?.communicationPreferences
          ),
          guestCommunicationPreferenceNote: guestUser?.communicationPreferenceNote ?? null,
          guestDirectContact: canShareGuestDirectContact
            ? {
                email: guestUser?.email ?? null,
                phoneNumber: guestUser?.phoneNumber ?? null,
              }
            : null,
          recipientChannels: {
            emailAvailable: Boolean(
              recipientUser?.email && recipientUser.emailNotificationsEnabled !== false
            ),
            emailOptedOut: recipientUser?.emailNotificationsEnabled === false,
            smsAvailable: Boolean(
              recipientUser?.phoneNumber &&
                recipientUser.phoneVerifiedAt &&
                recipientUser.smsNotificationsEnabled !== false
            ),
            smsOptedOut: recipientUser?.smsNotificationsEnabled === false,
          },
          deliveryConfig: {
            emailMode: resolveEmailProviderMode(),
            smsMode: resolveSmsProviderMode(),
          },
        },
        messages: msgs.map((m) => ({
          ...m,
          senderRole: m.senderId === thread.hostId ? "HOST" : "GUEST",
          senderName: userMap.get(m.senderId)?.firstName ?? (m.senderId === thread.hostId ? "Host" : "Guest"),
          isMine: m.senderId === user.id,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4B. MARK CONVERSATION READ (FOR LIVE READ RECEIPTS)
// ===========================================================================
router.post(
  "/conversations/:id/read",
  requireAuth,
  validate({ params: conversationIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;
      const [thread] = await db
        .select({
          id: conversations.id,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
        })
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);

      if (!thread || (thread.guestId !== user.id && thread.hostId !== user.id)) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      const myRole: "GUEST" | "HOST" = thread.hostId === user.id ? "HOST" : "GUEST";
      const counterpartId = myRole === "HOST" ? thread.guestId : thread.hostId;
      const now = new Date();
      await db
        .update(conversations)
        .set(myRole === "HOST" ? { hostLastReadAt: now } : { guestLastReadAt: now })
        .where(eq(conversations.id, thread.id));

      void messagingRealtimeBroker.publish({
        type: "read",
        conversationId: thread.id,
        recipientUserIds: [counterpartId],
        readerUserId: user.id,
        readerRole: myRole,
        readAt: now.toISOString(),
      });

      return res.status(200).json({ ok: true, readAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. SEND REPLY IN CONVERSATION
// ===========================================================================
router.post(
  "/conversations/:id/messages",
  requireAuth,
  validate({ params: conversationIdParamSchema, body: sendMessageSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;
      const { body, sendEmail, sendSms } = req.body as z.infer<typeof sendMessageSchema>;

      const msgCheck = await verifyTextPg13(body, { context: "chat message" });
      if (!msgCheck.allowed) {
        return res.status(422).json(buildPg13RejectionPayload("message", msgCheck));
      }

      const [thread] = await db
        .select({
          id: conversations.id,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
          subject: conversations.subject,
          propertyTitle: properties.title,
        })
        .from(conversations)
        .innerJoin(properties, eq(conversations.propertyId, properties.id))
        .where(eq(conversations.id, id))
        .limit(1);

      if (!thread || (thread.guestId !== user.id && thread.hostId !== user.id)) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      const isHostSender = user.id === thread.hostId;
      const shouldEmail = isHostSender && sendEmail;
      const shouldSms = isHostSender && sendSms;

      let delivery = {
        sentViaEmail: false,
        sentViaSms: false,
        emailDeliveryStatus: null as string | null,
        smsDeliveryStatus: null as string | null,
      };

      if (shouldEmail || shouldSms) {
        const [recipient] = await db
          .select({
            firstName: users.firstName,
            email: users.email,
            emailVerifiedAt: users.emailVerifiedAt,
            emailNotificationsEnabled: users.emailNotificationsEnabled,
            phoneNumber: users.phoneNumber,
            phoneVerifiedAt: users.phoneVerifiedAt,
            smsNotificationsEnabled: users.smsNotificationsEnabled,
            communicationPreferences: users.communicationPreferences,
            communicationPreferenceNote: users.communicationPreferenceNote,
          })
          .from(users)
          .where(eq(users.id, thread.guestId))
          .limit(1);

        if (recipient) {
          delivery = await deliverMessageChannels({
            conversationId: thread.id,
            senderName: user.firstName,
            propertyTitle: thread.propertyTitle,
            subject: thread.subject,
            body: body.trim(),
            recipient,
            sendEmail: shouldEmail,
            sendSms: shouldSms,
          });
        }
      }

      const now = new Date();
      const [created] = await db
        .insert(conversationMessages)
        .values({
          conversationId: thread.id,
          senderId: user.id,
          body: body.trim(),
          isAutomated: false,
          sentViaEmail: delivery.sentViaEmail,
          sentViaSms: delivery.sentViaSms,
          emailDeliveryStatus: delivery.emailDeliveryStatus,
          smsDeliveryStatus: delivery.smsDeliveryStatus,
          createdAt: now,
        })
        .returning();

      if (!created) throw new Error("Failed to send message");

      await db
        .update(conversations)
        .set({
          lastMessageAt: now,
          ...(user.id === thread.hostId ? { hostLastReadAt: now } : { guestLastReadAt: now }),
          updatedAt: now,
        })
        .where(eq(conversations.id, thread.id));

      const senderRole: "GUEST" | "HOST" = user.id === thread.hostId ? "HOST" : "GUEST";
      void messagingRealtimeBroker.publish({
        type: "message",
        conversationId: thread.id,
        recipientUserIds: [thread.guestId, thread.hostId],
        message: buildRealtimeMessagePayload({
          id: created.id,
          senderId: user.id,
          senderRole,
          senderName: user.firstName,
          body: created.body,
          isAutomated: false,
          automationTrigger: null,
          sentViaEmail: created.sentViaEmail,
          sentViaSms: created.sentViaSms,
          emailDeliveryStatus: created.emailDeliveryStatus,
          smsDeliveryStatus: created.smsDeliveryStatus,
          createdAt: created.createdAt,
        }),
      });

      return res.status(201).json({
        message: {
          ...created,
          senderRole,
          senderName: user.firstName,
          isMine: true,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 6. HOST PLUS AI REPLY DRAFTING
// ===========================================================================
router.post(
  "/conversations/:id/ai-reply",
  requireAuth,
  validate({ params: conversationIdParamSchema, body: aiReplySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!evaluateUserMemberships(user).hasHostPlus) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to draft instant AI replies to guest messages.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;
      const { hostNotes } = req.body as z.infer<typeof aiReplySchema>;

      const [thread] = await db
        .select({
          id: conversations.id,
          guestId: conversations.guestId,
          hostId: conversations.hostId,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
          checkIn: sql<string | null>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string | null>`upper(${bookings.stayDates})::text`,
        })
        .from(conversations)
        .innerJoin(properties, eq(conversations.propertyId, properties.id))
        .leftJoin(bookings, eq(conversations.bookingId, bookings.id))
        .where(eq(conversations.id, id))
        .limit(1);

      if (!thread || thread.hostId !== user.id) {
        return res.status(404).json({ error: "Host conversation not found" });
      }

      const [recentMsgs, [guest]] = await Promise.all([
        db
          .select({
            senderId: conversationMessages.senderId,
            body: conversationMessages.body,
          })
          .from(conversationMessages)
          .where(eq(conversationMessages.conversationId, thread.id))
          .orderBy(asc(conversationMessages.createdAt))
          .limit(12),
        db
          .select({ firstName: users.firstName })
          .from(users)
          .where(eq(users.id, thread.guestId))
          .limit(1),
      ]);

      const result = await draftHostReplyWithAi({
        propertyTitle: thread.propertyTitle,
        city: thread.propertyCity,
        state: thread.propertyState,
        guestName: guest?.firstName ?? "Guest",
        hostName: user.firstName,
        checkIn: thread.checkIn,
        checkOut: thread.checkOut,
        recentMessages: recentMsgs.map((m) => ({
          senderRole: m.senderId === thread.hostId ? "HOST" : "GUEST",
          body: m.body,
        })),
        ...(hostNotes ? { hostNotes } : {}),
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 7. HOST AUTOMATED MESSAGE TEMPLATES (CRUD + AI WRITER + RUN DUE NOW)
// ===========================================================================
router.get(
  "/automations",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const [templates, hostProperties, recentDispatches, dueMessages] = await Promise.all([
        db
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
            updatedAt: hostMessageTemplates.updatedAt,
          })
          .from(hostMessageTemplates)
          .where(eq(hostMessageTemplates.hostId, user.id))
          .orderBy(asc(hostMessageTemplates.triggerType), desc(hostMessageTemplates.updatedAt)),
        db
          .select({
            id: properties.id,
            title: properties.title,
            city: properties.city,
            stateProvince: properties.stateProvince,
          })
          .from(properties)
          .where(eq(properties.hostId, user.id))
          .orderBy(asc(properties.title)),
        db
          .select({
            id: automatedMessageDispatches.id,
            bookingId: automatedMessageDispatches.bookingId,
            templateId: automatedMessageDispatches.templateId,
            triggerType: automatedMessageDispatches.triggerType,
            templateTitle: hostMessageTemplates.title,
            dispatchedAt: automatedMessageDispatches.dispatchedAt,
            propertyTitle: properties.title,
          })
          .from(automatedMessageDispatches)
          .innerJoin(bookings, eq(automatedMessageDispatches.bookingId, bookings.id))
          .innerJoin(properties, eq(bookings.propertyId, properties.id))
          .leftJoin(
            hostMessageTemplates,
            eq(automatedMessageDispatches.templateId, hostMessageTemplates.id)
          )
          .where(eq(properties.hostId, user.id))
          .orderBy(desc(automatedMessageDispatches.dispatchedAt))
          .limit(20),
        previewDueAutomatedMessages({
          hostId: user.role === "ADMIN" ? undefined : user.id,
        }),
      ]);

      return res.status(200).json({
        templates: templates.map((t) => ({
          ...t,
          anchorEvent: resolveAnchorEvent(t.triggerType, t.anchorEvent),
        })),
        starterTemplates: DEFAULT_AUTOMATION_TEMPLATES,
        customPresets: CUSTOM_TRIGGER_PRESETS,
        maxCustomRules: MAX_CUSTOM_AUTOMATION_RULES_PER_HOST,
        mergeTags: SUPPORTED_MERGE_TAGS,
        properties: hostProperties,
        recentDispatches,
        dueMessages,
        deliveryConfig: {
          emailMode: resolveEmailProviderMode(),
          smsMode: resolveSmsProviderMode(),
        },
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.status(200).json({
          templates: [],
          starterTemplates: DEFAULT_AUTOMATION_TEMPLATES,
          customPresets: CUSTOM_TRIGGER_PRESETS,
          maxCustomRules: MAX_CUSTOM_AUTOMATION_RULES_PER_HOST,
          mergeTags: SUPPORTED_MERGE_TAGS,
          properties: [],
          recentDispatches: [],
        });
      }
      next(err);
    }
  }
);

router.put(
  "/automations",
  requireAuth,
  validate({ body: upsertAutomationSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof upsertAutomationSchema>;
      const targetPropertyId = body.propertyId ?? null;

      const templateCheck = await verifyTextFieldsPg13(
        [
          { label: "Template Title", value: body.title },
          { label: "Template Body", value: body.bodyTemplate },
        ],
        { context: "automated message template" }
      );
      if (!templateCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("automated message template", templateCheck));
      }

      if (targetPropertyId) {
        const [owned] = await db
          .select({ id: properties.id })
          .from(properties)
          .where(and(eq(properties.id, targetPropertyId), eq(properties.hostId, user.id)))
          .limit(1);
        if (!owned) {
          return res.status(404).json({ error: "Property not found or unauthorized" });
        }
      }

      const [existing] = await db
        .select({ id: hostMessageTemplates.id })
        .from(hostMessageTemplates)
        .where(
          and(
            eq(hostMessageTemplates.hostId, user.id),
            eq(hostMessageTemplates.triggerType, body.triggerType),
            targetPropertyId
              ? eq(hostMessageTemplates.propertyId, targetPropertyId)
              : isNull(hostMessageTemplates.propertyId)
          )
        )
        .limit(1);

      const now = new Date();
      const resolvedAnchor = resolveAnchorEvent(body.triggerType, body.anchorEvent);
      const resolvedOffset = body.triggerType === "BOOKING_CONFIRMED" ? 0 : body.offsetHours;
      let saved;
      if (existing) {
        const [updated] = await db
          .update(hostMessageTemplates)
          .set({
            anchorEvent: resolvedAnchor,
            offsetHours: resolvedOffset,
            minStayNights: body.minStayNights ?? null,
            title: body.title,
            bodyTemplate: body.bodyTemplate,
            isEnabled: body.isEnabled,
            sendEmail: body.sendEmail,
            sendSms: body.sendSms,
            updatedAt: now,
          })
          .where(eq(hostMessageTemplates.id, existing.id))
          .returning();
        saved = updated;
      } else {
        const [created] = await db
          .insert(hostMessageTemplates)
          .values({
            hostId: user.id,
            propertyId: targetPropertyId,
            triggerType: body.triggerType,
            anchorEvent: resolvedAnchor,
            offsetHours: resolvedOffset,
            minStayNights: body.minStayNights ?? null,
            title: body.title,
            bodyTemplate: body.bodyTemplate,
            isEnabled: body.isEnabled,
            sendEmail: body.sendEmail,
            sendSms: body.sendSms,
            updatedAt: now,
          })
          .returning();
        saved = created;
      }

      return res.status(existing ? 200 : 201).json({ template: saved });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/automations/custom",
  requireAuth,
  validate({ body: createCustomAutomationSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof createCustomAutomationSchema>;
      const targetPropertyId = body.propertyId ?? null;

      const templateCheck = await verifyTextFieldsPg13(
        [
          { label: "Template Title", value: body.title },
          { label: "Template Body", value: body.bodyTemplate },
        ],
        { context: "automated message template" }
      );
      if (!templateCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("automated message template", templateCheck));
      }

      if (targetPropertyId) {
        const [owned] = await db
          .select({ id: properties.id })
          .from(properties)
          .where(and(eq(properties.id, targetPropertyId), eq(properties.hostId, user.id)))
          .limit(1);
        if (!owned) {
          return res.status(404).json({ error: "Property not found or unauthorized" });
        }
      }

      const existingCustom = await db
        .select({ id: hostMessageTemplates.id })
        .from(hostMessageTemplates)
        .where(
          and(
            eq(hostMessageTemplates.hostId, user.id),
            eq(hostMessageTemplates.triggerType, "CUSTOM")
          )
        );

      if (existingCustom.length >= MAX_CUSTOM_AUTOMATION_RULES_PER_HOST) {
        return res.status(400).json({
          error: `You can create up to ${MAX_CUSTOM_AUTOMATION_RULES_PER_HOST} custom automation triggers. Delete an unused rule to add another.`,
        });
      }

      const now = new Date();
      const [created] = await db
        .insert(hostMessageTemplates)
        .values({
          hostId: user.id,
          propertyId: targetPropertyId,
          triggerType: "CUSTOM",
          anchorEvent: body.anchorEvent,
          offsetHours: body.offsetHours,
          minStayNights: body.minStayNights ?? null,
          title: body.title,
          bodyTemplate: body.bodyTemplate,
          isEnabled: body.isEnabled,
          sendEmail: body.sendEmail,
          sendSms: body.sendSms,
          updatedAt: now,
        })
        .returning();

      return res.status(201).json({ template: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/automations/:id",
  requireAuth,
  validate({ params: conversationIdParamSchema, body: updateAutomationByIdSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;
      const body = req.body as z.infer<typeof updateAutomationByIdSchema>;

      if (body.title !== undefined || body.bodyTemplate !== undefined) {
        const templateCheck = await verifyTextFieldsPg13(
          [
            { label: "Template Title", value: body.title },
            { label: "Template Body", value: body.bodyTemplate },
          ],
          { context: "automated message template" }
        );
        if (!templateCheck.allowed) {
          return res
            .status(422)
            .json(buildPg13RejectionPayload("automated message template", templateCheck));
        }
      }

      const [existing] = await db
        .select()
        .from(hostMessageTemplates)
        .where(and(eq(hostMessageTemplates.id, id), eq(hostMessageTemplates.hostId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Automation template not found" });
      }

      const nextAnchor = resolveAnchorEvent(
        existing.triggerType,
        body.anchorEvent ?? existing.anchorEvent
      );
      const nextOffset =
        body.offsetHours !== undefined ? body.offsetHours : existing.offsetHours;
      if (nextAnchor === "BOOKING_CONFIRMED" && nextOffset < 0) {
        return res.status(400).json({
          error: "Booking confirmation triggers cannot be scheduled before the booking is made.",
        });
      }

      const [updated] = await db
        .update(hostMessageTemplates)
        .set({
          anchorEvent: nextAnchor,
          offsetHours:
            existing.triggerType === "BOOKING_CONFIRMED" ? 0 : nextOffset,
          ...(body.minStayNights !== undefined ? { minStayNights: body.minStayNights } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.bodyTemplate !== undefined ? { bodyTemplate: body.bodyTemplate } : {}),
          ...(body.isEnabled !== undefined ? { isEnabled: body.isEnabled } : {}),
          ...(body.sendEmail !== undefined ? { sendEmail: body.sendEmail } : {}),
          ...(body.sendSms !== undefined ? { sendSms: body.sendSms } : {}),
          updatedAt: new Date(),
        })
        .where(eq(hostMessageTemplates.id, existing.id))
        .returning();

      return res.status(200).json({ template: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/automations/:id",
  requireAuth,
  validate({ params: conversationIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof conversationIdParamSchema>;
      const [deleted] = await db
        .delete(hostMessageTemplates)
        .where(and(eq(hostMessageTemplates.id, id), eq(hostMessageTemplates.hostId, user.id)))
        .returning({ id: hostMessageTemplates.id });

      if (!deleted) {
        return res.status(404).json({ error: "Automation template not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/automations/ai-draft",
  requireAuth,
  validate({ body: aiDraftTemplateSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!evaluateUserMemberships(user).hasHostPlus) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to write automated guest message templates with AI.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const body = req.body as z.infer<typeof aiDraftTemplateSchema>;
      let propertyTitle: string | undefined;
      let city: string | undefined;
      let state: string | undefined;

      if (body.propertyId) {
        const [prop] = await db
          .select({
            title: properties.title,
            city: properties.city,
            stateProvince: properties.stateProvince,
          })
          .from(properties)
          .where(and(eq(properties.id, body.propertyId), eq(properties.hostId, user.id)))
          .limit(1);
        if (prop) {
          propertyTitle = prop.title;
          city = prop.city;
          state = prop.stateProvince;
        }
      }

      const result = await draftAutomationTemplateWithAi({
        triggerType: body.triggerType,
        ...(body.anchorEvent ? { anchorEvent: body.anchorEvent } : {}),
        ...(typeof body.offsetHours === "number" ? { offsetHours: body.offsetHours } : {}),
        ...(body.customTitle ? { customTitle: body.customTitle } : {}),
        ...(propertyTitle ? { propertyTitle } : {}),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        ...(body.extraNotes ? { extraNotes: body.extraNotes } : {}),
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/automations/due",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const dueMessages = await previewDueAutomatedMessages({
        hostId: user.role === "ADMIN" ? undefined : user.id,
      });

      return res.status(200).json({ dueMessages });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/automations/run-due",
  requireAuth,
  validate({ body: runDueAutomationsSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = (req.body ?? {}) as {
        items?: Array<{ bookingId: string; templateId: string }>;
      };

      const summary = await processScheduledAutomatedMessages({
        hostId: user.role === "ADMIN" ? undefined : user.id,
        ...(body.items && body.items.length > 0 ? { selectedItems: body.items } : {}),
      });

      return res.status(200).json({ summary });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
