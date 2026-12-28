import { randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, isNull, ne, or, sql } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import { env } from "../config/env.js";
import { stripe } from "../lib/stripe.js";
import { db } from "../db/index.js";
import {
  bookingChangeRequests,
  bookings,
  properties,
  propertyCalendarBlocks,
  propertyPhotos,
  reviews,
  tripJournals,
  users,
} from "../db/schema.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  calculateReservationChangeQuote,
  computeCancellationRefundForBooking,
  createBookingChangeRequest,
  getLatestChangeRequestsByBookingIds,
  isMissingTableError,
  updateReservationGuestCount,
  withdrawBookingChangeRequest,
} from "../services/booking-modifications.service.js";
import { confirmBookingPayment } from "../services/bookings.service.js";
import { extractPayPalCaptureId, refundPayPalCapture } from "../services/paypal.service.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import { assistTripJournal } from "../services/journal-ai.service.js";
import {
  buildPg13RejectionPayload,
  verifyTextFieldsPg13,
  verifyTextPg13,
} from "../services/content-moderation.service.js";

const router = Router();

const sanitizeJournalHtml = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: [
      "p",
      "div",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "h2",
      "h3",
      "ul",
      "ol",
      "li",
      "blockquote",
      "mark",
      "span",
      "a",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      span: ["style"],
      p: ["style"],
      div: ["style"],
      h2: ["style"],
      h3: ["style"],
    },
    allowedStyles: {
      p: { "text-align": [/^(left|center|right|justify)$/i] },
      div: { "text-align": [/^(left|center|right|justify)$/i] },
      h2: { "text-align": [/^(left|center|right|justify)$/i] },
      h3: { "text-align": [/^(left|center|right|justify)$/i] },
      span: {
        "background-color": [
          /^#[0-9a-f]{6}$/i,
          /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i,
        ],
      },
    },
    allowedSchemes: ["http", "https", "mailto"],
  });

const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
});

const tripIdParamSchema = z.object({
  id: z.string().uuid(),
});

const withdrawChangeRequestParamSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
});

const editGuestCountSchema = z.object({
  guestCount: z.number().int().min(1).max(30),
});

const reservationChangeSchema = z
  .object({
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    guestCount: z.number().int().min(1).max(30),
    guestNote: z.string().trim().max(1000).optional(),
  })
  .refine((data) => data.checkIn < data.checkOut, {
    message: "checkOut date must be after checkIn date",
    path: ["checkOut"],
  });

const shareSlugParamSchema = z.object({
  slug: z.string().regex(/^[a-f0-9]{16,32}$/i, "Invalid share slug"),
});

const upsertJournalSchema = z.object({
  title: z.string().trim().min(1).max(160),
  contentHtml: z
    .string()
    .max(25_000)
    .transform(sanitizeJournalHtml),
  isShared: z.boolean().default(false),
});

const journalAiAssistSchema = z.object({
  action: z.enum(["DRAFT", "POLISH", "HIGHLIGHTS", "ITINERARY"]).default("POLISH"),
  currentTitle: z.string().trim().max(160).optional(),
  currentHtml: z.string().max(25_000).optional(),
  notes: z.string().trim().max(1500).optional(),
});

// ===========================================================================
// 0. PUBLIC SHARED TRIP JOURNAL (Friends & Family Link — No Auth Required)
// ===========================================================================
router.get(
  "/shared/:slug",
  validate({ params: shareSlugParamSchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { slug } = req.params as z.infer<typeof shareSlugParamSchema>;

      const [row] = await db
        .select({
          id: tripJournals.id,
          title: tripJournals.title,
          contentHtml: tripJournals.contentHtml,
          shareSlug: tripJournals.shareSlug,
          updatedAt: tripJournals.updatedAt,
          authorFirstName: users.firstName,
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          propertyId: properties.id,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
        })
        .from(tripJournals)
        .innerJoin(bookings, eq(tripJournals.bookingId, bookings.id))
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .innerJoin(users, eq(tripJournals.userId, users.id))
        .where(and(eq(tripJournals.shareSlug, slug), eq(tripJournals.isShared, true)))
        .limit(1);

      if (!row) {
        return res.status(404).json({ error: "Shared trip journal not found" });
      }

      const photos = await db
        .select({
          id: propertyPhotos.id,
          storageUrl: propertyPhotos.storageUrl,
          caption: propertyPhotos.caption,
          isCover: propertyPhotos.isCover,
        })
        .from(propertyPhotos)
        .where(eq(propertyPhotos.propertyId, row.propertyId))
        .orderBy(desc(propertyPhotos.isCover), asc(propertyPhotos.displayOrder))
        .limit(6);

      const todayIso = new Date().toISOString().slice(0, 10);
      const tripPhase: "UPCOMING" | "CURRENT" | "PAST" =
        todayIso < row.checkIn
          ? "UPCOMING"
          : todayIso < row.checkOut
          ? "CURRENT"
          : "PAST";

      return res.status(200).json({
        journal: {
          id: row.id,
          title: row.title,
          contentHtml: row.contentHtml,
          shareSlug: row.shareSlug,
          authorFirstName: row.authorFirstName,
          updatedAt: row.updatedAt,
          tripPhase,
          checkIn: row.checkIn,
          checkOut: row.checkOut,
          propertyId: row.propertyId,
          propertyTitle: row.propertyTitle,
          propertyCity: row.propertyCity,
          propertyState: row.propertyState,
          coverPhotoUrl: photos[0]?.storageUrl ?? null,
          photos,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1. LIST CURRENT GUEST'S TRIPS (UPCOMING, PAST & EXISTING REVIEWS)
// ===========================================================================
router.get(
  "/mine",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const rows = await db
        .select({
          id: bookings.id,
          propertyId: bookings.propertyId,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
          addressLine1: properties.addressLine1,
          addressLine2: properties.addressLine2,
          maxGuests: properties.maxGuests,
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          guestCount: bookings.guestCount,
          totalAmountCents: bookings.totalAmountCents,
          status: bookings.status,
          stripePaymentIntentId: bookings.stripePaymentIntentId,
          createdAt: bookings.createdAt,
          cancellationPolicy: bookings.cancellationPolicySnapshot,
          cancellationPolicyTerms: bookings.cancellationPolicyTermsSnapshot,
          coverPhotoUrl: sql<string | null>`(
            SELECT pp.storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties}."id"
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
          reviewId: reviews.id,
          reviewRating: reviews.rating,
          reviewComment: reviews.comment,
          journalId: tripJournals.id,
          journalTitle: tripJournals.title,
          journalContentHtml: tripJournals.contentHtml,
          journalShareSlug: tripJournals.shareSlug,
          journalIsShared: tripJournals.isShared,
          journalUpdatedAt: tripJournals.updatedAt,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .leftJoin(reviews, eq(reviews.bookingId, bookings.id))
        .leftJoin(tripJournals, eq(tripJournals.bookingId, bookings.id))
        .where(eq(bookings.guestId, user.id))
        .orderBy(desc(sql`lower(${bookings.stayDates})`));

      // Reconcile any PENDING_PAYMENT bookings whose Stripe PaymentIntent already succeeded
      // (covers webhook delays or test environments without a live Stripe webhook tunnel)
      const reconciledStatuses = new Map<string, typeof rows[number]["status"]>();
      await Promise.all(
        rows
          .filter((row) => row.status === "PENDING_PAYMENT" && Boolean(row.stripePaymentIntentId))
          .map(async (row) => {
            try {
              const result = await confirmBookingPayment({
                bookingId: row.id,
                guestId: user.id,
              });
              if (result.confirmed) {
                reconciledStatuses.set(row.id, result.status);
              }
            } catch {
              // Keep existing status if Stripe lookup fails transiently
            }
          })
      );

      const latestChangeRequests = await getLatestChangeRequestsByBookingIds(
        rows.map((r) => r.id)
      );

      const formatted = rows.map((row) => {
        const effectiveStatus = reconciledStatuses.get(row.id) ?? row.status;
        return {
          id: row.id,
          propertyId: row.propertyId,
          propertyTitle: row.propertyTitle,
          propertyCity: row.propertyCity,
          propertyState: row.propertyState,
          maxGuests: row.maxGuests,
          // Reveal exact street address only once reservation is CONFIRMED or COMPLETED
          addressLine1:
            effectiveStatus === "CONFIRMED" || effectiveStatus === "COMPLETED"
              ? row.addressLine1
              : null,
          addressLine2:
            effectiveStatus === "CONFIRMED" || effectiveStatus === "COMPLETED"
              ? row.addressLine2
              : null,
          checkIn: row.checkIn,
          checkOut: row.checkOut,
          guestCount: row.guestCount,
          totalAmountCents: row.totalAmountCents,
          status: effectiveStatus,
          cancellationPolicy: row.cancellationPolicy,
          cancellationPolicyTerms: row.cancellationPolicyTerms,
          coverPhotoUrl: row.coverPhotoUrl,
          latestChangeRequest: latestChangeRequests.get(row.id) ?? null,
          review: row.reviewId
            ? {
                id: row.reviewId,
                rating: row.reviewRating ?? 5,
                comment: row.reviewComment,
              }
            : null,
          journal: row.journalId
            ? {
                id: row.journalId,
                title: row.journalTitle ?? "",
                contentHtml: row.journalContentHtml ?? "",
                shareSlug: row.journalShareSlug ?? "",
                isShared: Boolean(row.journalIsShared),
                updatedAt: row.journalUpdatedAt,
              }
            : null,
        };
      });

      return res.status(200).json({ bookings: formatted });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1a. GET AVAILABILITY BLOCKS FOR EDITING A TRIP (EXCLUDING THIS BOOKING)
// ===========================================================================
router.get(
  "/:id/availability",
  requireAuth,
  validate({ params: tripIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const [booking] = await db
        .select({
          id: bookings.id,
          propertyId: bookings.propertyId,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!booking) {
        return res.status(404).json({ error: "Booking not found" });
      }

      const blockedRanges = await db
        .select({
          id: propertyCalendarBlocks.id,
          blockedDates: propertyCalendarBlocks.blockedDates,
          reason: propertyCalendarBlocks.reason,
          externalSource: propertyCalendarBlocks.externalSource,
        })
        .from(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.propertyId, booking.propertyId),
            sql`upper(${propertyCalendarBlocks.blockedDates}) >= CURRENT_DATE`,
            or(
              isNull(propertyCalendarBlocks.bookingId),
              ne(propertyCalendarBlocks.bookingId, booking.id)
            )
          )
        );

      return res.status(200).json({ blockedRanges });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1b. PREVIEW CANCELLATION REFUND BEFORE CONFIRMING
// ===========================================================================
router.get(
  "/:id/cancel-preview",
  requireAuth,
  validate({ params: tripIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const [existing] = await db
        .select({
          id: bookings.id,
          status: bookings.status,
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          totalAmountCents: bookings.totalAmountCents,
          cleaningFeeCents: bookings.cleaningFeeSnapshotCents,
          serviceFeeCents: bookings.serviceFeeCents,
          stripePaymentIntentId: bookings.stripePaymentIntentId,
          cancellationPolicy: bookings.cancellationPolicySnapshot,
          cancellationPolicyTerms: bookings.cancellationPolicyTermsSnapshot,
          createdAt: bookings.createdAt,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Booking not found" });
      }

      const preview = computeCancellationRefundForBooking({
        status: existing.status,
        checkIn: existing.checkIn,
        createdAt: existing.createdAt,
        totalAmountCents: existing.totalAmountCents,
        cleaningFeeCents: existing.cleaningFeeCents,
        serviceFeeCents: existing.serviceFeeCents,
        hasPaymentRef: Boolean(existing.stripePaymentIntentId),
        cancellationPolicy: existing.cancellationPolicy,
        cancellationPolicyTerms: existing.cancellationPolicyTerms,
      });

      return res.status(200).json(preview);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1c. EDIT RESERVATION GUEST COUNT (IMMEDIATE — NO HOST APPROVAL NEEDED)
// ===========================================================================
router.patch(
  "/:id",
  requireAuth,
  validate({ params: tripIdParamSchema, body: editGuestCountSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const { guestCount } = req.body as z.infer<typeof editGuestCountSchema>;

      const updated = await updateReservationGuestCount({
        bookingId,
        guestId: user.id,
        guestCount,
      });

      return res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1d. PREVIEW RESERVATION DATE/GUEST CHANGE (AVAILABILITY + PRICE DELTA)
// ===========================================================================
router.post(
  "/:id/change-preview",
  requireAuth,
  validate({ params: tripIdParamSchema, body: reservationChangeSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const body = req.body as z.infer<typeof reservationChangeSchema>;

      const quote = await calculateReservationChangeQuote({
        bookingId,
        guestId: user.id,
        guestEmail: user.email,
        guestMembership: user,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        guestCount: body.guestCount,
      });

      return res.status(200).json(quote);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1e. REQUEST RESERVATION DATE CHANGE (REQUIRES HOST APPROVAL)
// ===========================================================================
router.post(
  "/:id/change-request",
  requireAuth,
  validate({ params: tripIdParamSchema, body: reservationChangeSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const body = req.body as z.infer<typeof reservationChangeSchema>;

      if (body.guestNote && body.guestNote.trim().length > 0) {
        const noteCheck = await verifyTextPg13(body.guestNote, {
          context: "reservation change note",
        });
        if (!noteCheck.allowed) {
          return res
            .status(422)
            .json(buildPg13RejectionPayload("reservation change request", noteCheck));
        }
      }

      const changeRequest = await createBookingChangeRequest({
        bookingId,
        guestId: user.id,
        guestEmail: user.email,
        guestMembership: user,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        guestCount: body.guestCount,
        guestNote: body.guestNote,
      });

      return res.status(201).json({ changeRequest });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1f. WITHDRAW A PENDING DATE CHANGE REQUEST
// ===========================================================================
router.post(
  "/:id/change-request/:requestId/withdraw",
  requireAuth,
  validate({ params: withdrawChangeRequestParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId, requestId } = req.params as z.infer<
        typeof withdrawChangeRequestParamSchema
      >;

      const result = await withdrawBookingChangeRequest({
        bookingId,
        requestId,
        guestId: user.id,
      });

      return res.status(200).json({ changeRequest: result });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. CANCEL AN UPCOMING TRIP & RELEASE CALENDAR BLOCK
// ===========================================================================
router.post(
  "/:id/cancel",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      const bookingId = req.params.id;
      if (!user || typeof bookingId !== "string" || !bookingId) {
        return res.status(400).json({ error: "Invalid request" });
      }

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: bookings.id,
            status: bookings.status,
            checkIn: sql<string>`lower(${bookings.stayDates})::text`,
            totalAmountCents: bookings.totalAmountCents,
            cleaningFeeCents: bookings.cleaningFeeSnapshotCents,
            serviceFeeCents: bookings.serviceFeeCents,
            stripePaymentIntentId: bookings.stripePaymentIntentId,
            cancellationPolicy: bookings.cancellationPolicySnapshot,
            cancellationPolicyTerms: bookings.cancellationPolicyTermsSnapshot,
            createdAt: bookings.createdAt,
          })
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
          .limit(1)
          .for("update");

        if (!existing) {
          return { error: "Booking not found", status: 404 as const };
        }

        const preview = computeCancellationRefundForBooking({
          status: existing.status,
          checkIn: existing.checkIn,
          createdAt: existing.createdAt,
          totalAmountCents: existing.totalAmountCents,
          cleaningFeeCents: existing.cleaningFeeCents,
          serviceFeeCents: existing.serviceFeeCents,
          hasPaymentRef: Boolean(existing.stripePaymentIntentId),
          cancellationPolicy: existing.cancellationPolicy,
          cancellationPolicyTerms: existing.cancellationPolicyTerms,
        });

        if (!preview.canCancel) {
          return {
            error: preview.reason || "Unable to cancel this booking",
            status: 400 as const,
          };
        }

        const refundAmountCents = preview.refundAmountCents;
        if (
          existing.status === "CONFIRMED" &&
          existing.stripePaymentIntentId &&
          refundAmountCents > 0
        ) {
          const paypalCaptureId = extractPayPalCaptureId(existing.stripePaymentIntentId);
          if (paypalCaptureId) {
            await refundPayPalCapture({
              captureId: paypalCaptureId,
              amountCents: refundAmountCents,
              bookingId: existing.id,
            });
          } else {
            await stripe.refunds.create(
              {
                payment_intent: existing.stripePaymentIntentId,
                amount: refundAmountCents,
                reason: "requested_by_customer",
                metadata: { bookingId: existing.id, reason: "GUEST_CANCELLATION" },
              },
              { idempotencyKey: `booking-cancel-${existing.id}` }
            );
          }
        }

        await tx
          .update(bookings)
          .set({
            status: "CANCELLED",
            payoutStatus: "REFUNDED",
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, existing.id));

        await tx
          .delete(propertyCalendarBlocks)
          .where(eq(propertyCalendarBlocks.bookingId, existing.id));

        try {
          await tx
            .update(bookingChangeRequests)
            .set({
              status: "WITHDRAWN",
              respondedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(bookingChangeRequests.bookingId, existing.id),
                eq(bookingChangeRequests.status, "PENDING")
              )
            );
        } catch (err) {
          if (!isMissingTableError(err)) throw err;
        }

        return { cancelledId: existing.id, refundAmountCents };
      });

      if ("status" in result) {
        return res.status(result.status).json({ error: result.error });
      }

      // Notify OwnerRez asynchronously if this cancelled stay was pushed to OwnerRez
      void import("../services/ownerrez.service.js")
        .then(({ cancelOwnerRezBooking }) => cancelOwnerRezBooking(result.cancelledId))
        .catch(() => {});

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. SUBMIT RATING & WRITTEN REVIEW FOR A COMPLETED STAY
// ===========================================================================
router.post(
  "/:id/review",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: createReviewSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      const bookingId = req.params.id;
      if (!user || typeof bookingId !== "string" || !bookingId) {
        return res.status(400).json({ error: "Invalid request" });
      }

      const { rating, comment } = req.body as z.infer<typeof createReviewSchema>;

      const [booking] = await db
        .select({
          id: bookings.id,
          propertyId: bookings.propertyId,
          status: bookings.status,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!booking) {
        return res.status(404).json({ error: "Booking not found" });
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const stayFinished =
        booking.status === "COMPLETED" ||
        (booking.status === "CONFIRMED" && booking.checkOut <= todayIso);

      if (!stayFinished) {
        return res.status(400).json({
          error: "Reviews can only be submitted after your stay has completed.",
        });
      }

      if (comment && comment.trim().length > 0) {
        const reviewCheck = await verifyTextPg13(comment, { context: "guest review" });
        if (!reviewCheck.allowed) {
          return res
            .status(422)
            .json(buildPg13RejectionPayload("review", reviewCheck));
        }
      }

      const [created] = await db
        .insert(reviews)
        .values({
          bookingId: booking.id,
          propertyId: booking.propertyId,
          reviewerId: user.id,
          rating,
          comment: comment?.trim() || null,
        })
        .returning({
          id: reviews.id,
          rating: reviews.rating,
          comment: reviews.comment,
        });

      return res.status(201).json({ review: created });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. CREATE OR UPDATE TRIP JOURNAL (Reserved, Current, and Past Trips)
// ===========================================================================
router.put(
  "/:id/journal",
  requireAuth,
  validate({ params: tripIdParamSchema, body: upsertJournalSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const body = req.body as z.infer<typeof upsertJournalSchema>;

      const [booking] = await db
        .select({
          id: bookings.id,
          status: bookings.status,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!booking) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (booking.status !== "CONFIRMED" && booking.status !== "COMPLETED") {
        return res.status(400).json({
          error: "Trip journals are available for reserved, current, and past stays.",
        });
      }

      const journalCheck = await verifyTextFieldsPg13(
        [
          { label: "Journal Title", value: body.title },
          { label: "Journal Content", value: body.contentHtml },
        ],
        { context: "trip journal" }
      );
      if (!journalCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("trip journal", journalCheck));
      }

      const [existingJournal] = await db
        .select({
          id: tripJournals.id,
          shareSlug: tripJournals.shareSlug,
        })
        .from(tripJournals)
        .where(eq(tripJournals.bookingId, booking.id))
        .limit(1);

      const now = new Date();
      let saved:
        | {
            id: string;
            title: string;
            contentHtml: string;
            shareSlug: string;
            isShared: boolean;
            updatedAt: Date;
          }
        | undefined;

      if (existingJournal) {
        const [updated] = await db
          .update(tripJournals)
          .set({
            title: body.title,
            contentHtml: body.contentHtml,
            isShared: body.isShared,
            updatedAt: now,
          })
          .where(eq(tripJournals.id, existingJournal.id))
          .returning({
            id: tripJournals.id,
            title: tripJournals.title,
            contentHtml: tripJournals.contentHtml,
            shareSlug: tripJournals.shareSlug,
            isShared: tripJournals.isShared,
            updatedAt: tripJournals.updatedAt,
          });
        saved = updated;
      } else {
        const shareSlug = randomBytes(12).toString("hex");
        const [created] = await db
          .insert(tripJournals)
          .values({
            bookingId: booking.id,
            userId: user.id,
            title: body.title,
            contentHtml: body.contentHtml,
            shareSlug,
            isShared: body.isShared,
            updatedAt: now,
          })
          .returning({
            id: tripJournals.id,
            title: tripJournals.title,
            contentHtml: tripJournals.contentHtml,
            shareSlug: tripJournals.shareSlug,
            isShared: tripJournals.isShared,
            updatedAt: tripJournals.updatedAt,
          });
        saved = created;
      }

      if (!saved) {
        throw new Error("Failed to save trip journal");
      }

      const baseFrontend = env.FRONTEND_URL.replace(/\/+$/, "");
      return res.status(200).json({
        journal: saved,
        shareUrl: `${baseFrontend}/trips/shared/${saved.shareSlug}`,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. TRIP JOURNAL AI ASSISTANT (Guest Plus Membership Feature)
// ===========================================================================
router.post(
  "/:id/journal/ai-assist",
  requireAuth,
  validate({ params: tripIdParamSchema, body: journalAiAssistSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const memberships = evaluateUserMemberships(user);
      if (!memberships.hasGuestPlus) {
        return res.status(403).json({
          error:
            "Guest Plus membership required. Upgrade to Guest Plus to draft, polish, and organize your trip journals with AI.",
          code: "GUEST_PLUS_REQUIRED",
          requiredPlan: "GUEST_PLUS",
          upgradeUrl: "/account/subscription?plan=guest_plus",
        });
      }

      const { id: bookingId } = req.params as z.infer<typeof tripIdParamSchema>;
      const body = req.body as z.infer<typeof journalAiAssistSchema>;

      const [row] = await db
        .select({
          bookingId: bookings.id,
          status: bookings.status,
          guestCount: bookings.guestCount,
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!row) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (row.status !== "CONFIRMED" && row.status !== "COMPLETED") {
        return res.status(400).json({
          error: "Trip journals are available for reserved, current, and past stays.",
        });
      }

      const assisted = await assistTripJournal({
        action: body.action,
        propertyTitle: row.propertyTitle,
        propertyCity: row.propertyCity,
        propertyState: row.propertyState,
        checkIn: row.checkIn,
        checkOut: row.checkOut,
        guestCount: row.guestCount,
        ...(body.currentTitle !== undefined ? { currentTitle: body.currentTitle } : {}),
        ...(body.currentHtml !== undefined ? { currentHtml: body.currentHtml } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      });

      return res.status(200).json({
        title: assisted.title,
        contentHtml: sanitizeJournalHtml(assisted.contentHtml),
        extractionMode: assisted.extractionMode,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;