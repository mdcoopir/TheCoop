import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireVerifiedIdentity, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { createPendingBooking } from "../services/bookings.service.js";

const router = Router();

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
        tenantId: req.currentUser!.id,
        ...req.body,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;