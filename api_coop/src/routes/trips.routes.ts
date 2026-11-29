import { Router, type Response } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  bookings,
  properties,
  propertyCalendarBlocks,
  propertyPhotos,
  reviews,
} from "../db/schema.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
});

// ===========================================================================
// 1. LIST CURRENT TENANT'S TRIPS (UPCOMING, PAST & EXISTING REVIEWS)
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
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          guestCount: bookings.guestCount,
          totalAmountCents: bookings.totalAmountCents,
          status: bookings.status,
          createdAt: bookings.createdAt,
          coverPhotoUrl: sql<string | null>`(
            SELECT storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties.id}
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
          reviewId: reviews.id,
          reviewRating: reviews.rating,
          reviewComment: reviews.comment,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .leftJoin(reviews, eq(reviews.bookingId, bookings.id))
        .where(eq(bookings.tenantId, user.id))
        .orderBy(desc(sql`lower(${bookings.stayDates})`));

      const formatted = rows.map((row) => ({
        id: row.id,
        propertyId: row.propertyId,
        propertyTitle: row.propertyTitle,
        propertyCity: row.propertyCity,
        propertyState: row.propertyState,
        // Reveal exact street address only once reservation is CONFIRMED or COMPLETED
        addressLine1:
          row.status === "CONFIRMED" || row.status === "COMPLETED"
            ? row.addressLine1
            : null,
        checkIn: row.checkIn,
        checkOut: row.checkOut,
        guestCount: row.guestCount,
        totalAmountCents: row.totalAmountCents,
        status: row.status,
        coverPhotoUrl: row.coverPhotoUrl,
        review: row.reviewId
          ? {
              id: row.reviewId,
              rating: row.reviewRating ?? 5,
              comment: row.reviewComment,
            }
          : null,
      }));

      return res.status(200).json({ bookings: formatted });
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

      const [existing] = await db
        .select({
          id: bookings.id,
          status: bookings.status,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Booking not found" });
      }

      if (existing.status === "CANCELLED" || existing.status === "COMPLETED") {
        return res
          .status(400)
          .json({ error: `Cannot cancel a ${existing.status} booking` });
      }

      await db.transaction(async (tx) => {
        await tx
          .update(bookings)
          .set({ status: "CANCELLED", updatedAt: new Date() })
          .where(eq(bookings.id, existing.id));

        await tx
          .delete(propertyCalendarBlocks)
          .where(eq(propertyCalendarBlocks.bookingId, existing.id));
      });

      return res.status(200).json({ cancelledId: existing.id });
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
        .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, user.id)))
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

export default router;