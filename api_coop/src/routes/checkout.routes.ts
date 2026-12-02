import { Router, type Response } from "express";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { stripe } from "../lib/stripe.js";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { users, properties, bookings, adCampaigns } from "../db/schema.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// Daily placement pricing in cents (e.g., $50/day hero, $25/day search, $15/day sidebar)
const AD_DAILY_RATES_CENTS: Record<"HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR", number> = {
  HOME_HERO: 5000,
  SEARCH_TOP: 2500,
  LISTING_SIDEBAR: 1500,
};

const bookingCheckoutSchema = z.object({
  bookingId: z.string().uuid(),
});

const premiumSubscriptionSchema = z.object({
  interval: z.enum(["MONTHLY", "ANNUAL"]),
});

const adCheckoutSchema = z
  .object({
    propertyId: z.string().uuid().optional(),
    placement: z.enum(["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"]),
    title: z.string().min(3).max(150),
    imageUrl: z.string().url(),
    targetUrl: z.string().url(),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
  })
  .refine((data) => new Date(data.startAt) < new Date(data.endAt), {
    message: "endAt must be after startAt",
    path: ["endAt"],
  });

// ===========================================================================
// 1. BOOKING CHECKOUT (STRIPE CONNECT DESTINATION CHARGE)
// ===========================================================================
router.post(
  "/booking",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: bookingCheckoutSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { bookingId } = req.body as z.infer<typeof bookingCheckoutSchema>;

      // Join booking -> property -> landlord to get landlord's Stripe Connect account ID
      const [record] = await db
        .select({
          booking: bookings,
          propertyTitle: properties.title,
          landlordConnectId: users.stripeConnectAccountId,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .innerJoin(users, eq(properties.landlordId, users.id))
        .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, user.id)))
        .limit(1);

      if (!record) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (record.booking.status !== "PENDING_PAYMENT") {
        return res.status(400).json({ error: `Booking is already ${record.booking.status}` });
      }
      if (!record.landlordConnectId) {
        return res.status(400).json({ error: "Landlord payout account is not configured" });
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: record.booking.totalAmountCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        // Platform retains serviceFeeCents; remainder routes to landlord's Connect account
        application_fee_amount: record.booking.serviceFeeCents,
        transfer_data: {
          destination: record.landlordConnectId,
        },
        description: `Booking for ${record.propertyTitle}`,
        // Matches webhooks.routes.ts -> payment_intent.succeeded
        metadata: {
          type: "BOOKING",
          bookingId: record.booking.id,
        },
      });

      await db
        .update(bookings)
        .set({ stripePaymentIntentId: paymentIntent.id, updatedAt: new Date() })
        .where(eq(bookings.id, record.booking.id));

      return res.status(200).json({
        clientSecret: paymentIntent.client_secret,
        totalAmountCents: record.booking.totalAmountCents,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. SELF-SERVE USER AD CAMPAIGN CHECKOUT
// ===========================================================================
router.post(
  "/ad-campaign",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: adCheckoutSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof adCheckoutSchema>;
      const startMs = new Date(body.startAt).getTime();
      const endMs = new Date(body.endAt).getTime();
      const days = Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24)));
      const amountCents = days * AD_DAILY_RATES_CENTS[body.placement];

      // PostgreSQL tstzrange format: '["2026-12-01T00:00:00Z","2026-12-08T00:00:00Z")'
      const activeWindow = `[${body.startAt},${body.endAt})`;

      const [campaign] = await db
        .insert(adCampaigns)
        .values({
          advertiserUserId: user.id,
          propertyId: body.propertyId ?? null,
          sourceType: "USER_PAID",
          placement: body.placement,
          title: body.title,
          imageUrl: body.imageUrl,
          targetUrl: body.targetUrl,
          activeWindow,
          amountPaidCents: amountCents,
          status: "PENDING_PAYMENT",
        })
        .returning();

      if (!campaign) {
        throw new Error("Failed to create ad campaign record");
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: amountCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        description: `Ad Campaign (${body.placement}) - ${days} day(s)`,
        // Matches webhooks.routes.ts -> payment_intent.succeeded
        metadata: {
          type: "AD_CAMPAIGN",
          campaignId: campaign.id,
        },
      });

      await db
        .update(adCampaigns)
        .set({ stripePaymentIntentId: paymentIntent.id })
        .where(eq(adCampaigns.id, campaign.id));

      return res.status(201).json({
        campaignId: campaign.id,
        clientSecret: paymentIntent.client_secret,
        amountCents,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. AD-FREE PREMIUM SUBSCRIPTION CHECKOUT (STRIPE BILLING)
// ===========================================================================
router.post(
  "/premium-subscription",
  requireAuth,
  validate({ body: premiumSubscriptionSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { interval } = req.body as z.infer<typeof premiumSubscriptionSchema>;

      if (user.tier === "PREMIUM") {
        return res.status(400).json({ error: "Account is already on the Premium tier" });
      }

      // Ensure user has a Stripe Customer ID so subscription webhooks can match them
      let stripeCustomerId = user.stripeCustomerId;
      if (!stripeCustomerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
          metadata: { userId: user.id },
        });
        stripeCustomerId = customer.id;

        await db
          .update(users)
          .set({ stripeCustomerId, updatedAt: new Date() })
          .where(eq(users.id, user.id));
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: stripeCustomerId,
        line_items: [{
          price: interval === "MONTHLY"
            ? env.STRIPE_PREMIUM_MONTHLY_PRICE_ID
            : env.STRIPE_PREMIUM_ANNUAL_PRICE_ID,
          quantity: 1,
        }],
        success_url: `${env.FRONTEND_URL}/account/subscription?status=success`,
        cancel_url: `${env.FRONTEND_URL}/account/subscription?status=cancelled`,
        // Matches webhooks.routes.ts -> checkout.session.completed
        metadata: {
          userId: user.id,
        },
      });

      return res.status(200).json({ checkoutUrl: session.url });
    } catch (err) {
      next(err);
    }
  }
);

export default router;