import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireVerifiedIdentity, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  cancelPendingBooking,
  confirmBookingPayment,
  createPendingBooking,
} from "../services/bookings.service.js";
import {
  listHostChangeRequests,
  respondToBookingChangeRequest,
} from "../services/booking-modifications.service.js";

const router = Router();

const bookingIdParamSchema = z.object({
  id: z.string().uuid(),
});

const changeRequestIdParamSchema = z.object({
  requestId: z.string().uuid(),
});

const respondChangeRequestSchema = z.object({
  decision: z.enum(["APPROVE", "DECLINE"]),
  responseNote: z.string().trim().max(1000).optional(),
});

const createBookingSchema = z
  .object({
    propertyId: z.string().uuid(),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    guestCount: z.number().int().min(1).max(30),
  })
  .refine((data) => data.checkIn < data.checkOut, {
    message: "checkOut date must be after checkIn date",
    path: ["checkOut"],
  });

// POST /api/bookings — Requires authenticated user with verified email + phone
router.post(
  "/",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: createBookingSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await createPendingBooking({
        guestId: req.currentUser!.id,
        guestEmail: req.currentUser!.email,
        guestMembership: req.currentUser!,
        ...req.body,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/bookings/change-requests/host — Host lists guest date-change requests for their listings
router.get(
  "/change-requests/host",
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const changeRequests = await listHostChangeRequests(
        user.id,
        user.role === "ADMIN"
      );
      return res.status(200).json({ changeRequests });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/bookings/change-requests/:requestId/respond — Host approves or declines a guest date change
router.post(
  "/change-requests/:requestId/respond",
  requireAuth,
  validate({ params: changeRequestIdParamSchema, body: respondChangeRequestSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { requestId } = req.params as z.infer<typeof changeRequestIdParamSchema>;
      const body = req.body as z.infer<typeof respondChangeRequestSchema>;

      const result = await respondToBookingChangeRequest({
        requestId,
        responderId: user.id,
        responderRole: user.role,
        decision: body.decision,
        responseNote: body.responseNote,
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/bookings/:id/confirm-payment — Verifies Stripe PaymentIntent & marks booking CONFIRMED
router.post(
  "/:id/confirm-payment",
  requireAuth,
  validate({ params: bookingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof bookingIdParamSchema>;
      const result = await confirmBookingPayment({
        bookingId: id,
        guestId: user.id,
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/bookings/:id/cancel-pending — Cancels unpaid checkout & frees calendar dates
router.post(
  "/:id/cancel-pending",
  requireAuth,
  validate({ params: bookingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof bookingIdParamSchema>;
      const result = await cancelPendingBooking({
        bookingId: id,
        guestId: user.id,
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;