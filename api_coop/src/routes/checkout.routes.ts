import { Router, type Response } from "express";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { stripe } from "../lib/stripe.js";
import {
  buildFakeTestConnectAccountId,
  isTestFakePayoutEnabled,
} from "../lib/test-payouts.js";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import {
  users,
  properties,
  bookings,
  propertyCalendarBlocks,
  adCampaigns,
  platformPricing,
} from "../db/schema.js";
import {
  buildPayPalPaymentRef,
  capturePayPalOrder,
  createPayPalBookingOrder,
  isPayPalConfigured,
  isPayPalPaymentRef,
} from "../services/paypal.service.js";
import { dispatchBookingConfirmedAutomation } from "../services/messaging.service.js";
import { pushConfirmedBookingToOwnerRez } from "../services/ownerrez.service.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import { resolveEffectivePricingForEmail } from "../services/user-pricing.service.js";
import {
  buildPg13RejectionPayload,
  deleteRejectedGcsObjectBestEffort,
  verifyImageUrlPg13,
  verifyTextPg13,
} from "../services/content-moderation.service.js";
import { syncUserSubscription } from "./webhooks.routes.js";

const router = Router();

const bookingCheckoutSchema = z.object({
  bookingId: z.string().uuid(),
});

const premiumSubscriptionSchema = z.object({
  plan: z.enum(["GUEST_PLUS", "HOST_PLUS", "AD_FREE"]).default("GUEST_PLUS"),
  interval: z.enum(["MONTHLY", "ANNUAL"]),
});

const confirmSubscriptionSchema = z.object({
  sessionId: z.string().min(5).max(200).optional(),
});

const featuredPropertyCheckoutSchema = z.object({
  propertyId: z.string().uuid(),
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

      // Join booking -> property -> host to get the host's Stripe Connect account ID
      const [record] = await db
        .select({
          booking: bookings,
          propertyTitle: properties.title,
          hostId: properties.hostId,
          hostConnectId: users.stripeConnectAccountId,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .innerJoin(users, eq(properties.hostId, users.id))
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!record) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (record.booking.status !== "PENDING_PAYMENT") {
        return res.status(400).json({ error: `Booking is already ${record.booking.status}` });
      }
      let hostConnectId = record.hostConnectId;
      if (!hostConnectId && isTestFakePayoutEnabled()) {
        hostConnectId = buildFakeTestConnectAccountId(record.hostId);
        await db
          .update(users)
          .set({ stripeConnectAccountId: hostConnectId, updatedAt: new Date() })
          .where(eq(users.id, record.hostId));
      }
      if (!hostConnectId) {
        return res.status(400).json({ error: "Host payout account is not configured" });
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: record.booking.totalAmountCents,
        currency: "usd",
        ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : {}),
        receipt_email: user.email,
        automatic_payment_methods: { enabled: true },
        // Charge the guest to the platform balance now. The host transfer is
        // scheduled by the booking payout worker one day after check-in.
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
// 1B. PAYPAL & VENMO CHECKOUT FOR BOOKINGS (HOST PAYOUTS STILL VIA STRIPE CONNECT)
// ===========================================================================

const paypalCaptureBookingSchema = z.object({
  bookingId: z.string().uuid(),
  orderId: z.string().trim().min(5).max(128),
});

router.get("/paypal/config", (_req, res: Response) => {
  const enabled = isPayPalConfigured();
  return res.status(200).json({
    enabled,
    clientId: enabled ? env.PAYPAL_CLIENT_ID ?? null : null,
    env: env.PAYPAL_ENV,
  });
});

router.post(
  "/paypal/create-order",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: bookingCheckoutSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isPayPalConfigured()) {
        return res.status(503).json({
          error: "PayPal & Venmo checkout is not configured yet.",
        });
      }

      const { bookingId } = req.body as z.infer<typeof bookingCheckoutSchema>;

      const [record] = await db
        .select({
          booking: bookings,
          propertyTitle: properties.title,
          hostId: properties.hostId,
          hostConnectId: users.stripeConnectAccountId,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id))
        .innerJoin(users, eq(properties.hostId, users.id))
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!record) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (record.booking.status !== "PENDING_PAYMENT") {
        return res.status(400).json({ error: `Booking is already ${record.booking.status}` });
      }

      let hostConnectId = record.hostConnectId;
      if (!hostConnectId && isTestFakePayoutEnabled()) {
        hostConnectId = buildFakeTestConnectAccountId(record.hostId);
        await db
          .update(users)
          .set({ stripeConnectAccountId: hostConnectId, updatedAt: new Date() })
          .where(eq(users.id, record.hostId));
      }
      if (!hostConnectId) {
        return res.status(400).json({ error: "Host payout account is not configured" });
      }

      const order = await createPayPalBookingOrder({
        bookingId: record.booking.id,
        amountCents: record.booking.totalAmountCents,
        propertyTitle: record.propertyTitle,
      });

      return res.status(200).json({ orderId: order.orderId });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/paypal/capture-order",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: paypalCaptureBookingSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!isPayPalConfigured()) {
        return res.status(503).json({
          error: "PayPal & Venmo checkout is not configured yet.",
        });
      }

      const { bookingId, orderId } = req.body as z.infer<typeof paypalCaptureBookingSchema>;

      const [existing] = await db
        .select({
          id: bookings.id,
          status: bookings.status,
          totalAmountCents: bookings.totalAmountCents,
          stripePaymentIntentId: bookings.stripePaymentIntentId,
        })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.guestId, user.id)))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Booking not found" });
      }
      if (existing.status === "CONFIRMED" || existing.status === "COMPLETED") {
        return res.status(200).json({
          bookingId: existing.id,
          status: existing.status,
          confirmed: true,
        });
      }
      if (existing.status !== "PENDING_PAYMENT") {
        return res.status(400).json({ error: `Booking is already ${existing.status}` });
      }

      const captured = await capturePayPalOrder(orderId);
      if (captured.status !== "COMPLETED") {
        return res.status(402).json({
          error: `Payment was not completed (status: ${captured.status}).`,
        });
      }
      if (captured.capturedAmountCents < existing.totalAmountCents) {
        return res.status(400).json({
          error: "Captured payment amount did not match the booking total.",
        });
      }

      const previousStripePiId =
        existing.stripePaymentIntentId && !isPayPalPaymentRef(existing.stripePaymentIntentId)
          ? existing.stripePaymentIntentId
          : null;

      await db.transaction(async (tx) => {
        const [updatedBooking] = await tx
          .update(bookings)
          .set({
            status: "CONFIRMED",
            payoutStatus: "HELD",
            stripePaymentIntentId: buildPayPalPaymentRef(captured.captureId),
            updatedAt: new Date(),
          })
          .where(and(eq(bookings.id, existing.id), eq(bookings.status, "PENDING_PAYMENT")))
          .returning({ id: bookings.id });

        if (updatedBooking) {
          await tx
            .update(propertyCalendarBlocks)
            .set({
              notes:
                captured.paymentSource === "venmo"
                  ? "Confirmed booking (Venmo)"
                  : "Confirmed booking (PayPal)",
            })
            .where(eq(propertyCalendarBlocks.bookingId, updatedBooking.id));
        }
      });

      // Cancel the unused pending Stripe PaymentIntent so the guest can never be double-charged
      if (previousStripePiId) {
        void stripe.paymentIntents.cancel(previousStripePiId).catch(() => {});
      }

      // Trigger BOOKING_CONFIRMED automated host messages & OwnerRez sync asynchronously
      void dispatchBookingConfirmedAutomation(existing.id).catch(() => {});
      void pushConfirmedBookingToOwnerRez(existing.id).catch(() => {});

      return res.status(200).json({
        bookingId: existing.id,
        status: "CONFIRMED",
        confirmed: true,
        paymentSource: captured.paymentSource,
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

      const titleCheck = await verifyTextPg13(body.title, { context: "ad campaign title" });
      if (!titleCheck.allowed) {
        return res.status(422).json(buildPg13RejectionPayload("ad campaign", titleCheck));
      }
      const bannerCheck = await verifyImageUrlPg13({
        imageUrl: body.imageUrl,
        context: "ad banner image",
      });
      if (!bannerCheck.allowed) {
        await deleteRejectedGcsObjectBestEffort(body.imageUrl);
        return res
          .status(422)
          .json(buildPg13RejectionPayload("ad banner image", bannerCheck));
      }

      const startMs = new Date(body.startAt).getTime();
      const endMs = new Date(body.endAt).getTime();
      const days = Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24)));
      const [pricing] = await db
        .select()
        .from(platformPricing)
        .where(eq(platformPricing.id, "default"))
        .limit(1);
      if (!pricing) {
        throw new Error("Platform pricing has not been configured");
      }
      const effectivePricing = await resolveEffectivePricingForEmail(
        pricing,
        user.email,
        db,
        user
      );
      const dailyRateCents = {
        HOME_HERO: effectivePricing.adHomeHeroDailyPriceCents,
        SEARCH_TOP: effectivePricing.adSearchTopDailyPriceCents,
        LISTING_SIDEBAR: effectivePricing.adListingSidebarDailyPriceCents,
      }[body.placement];
      const amountCents = days * dailyRateCents;

      // PostgreSQL tstzrange format: '["2026-12-01T00:00:00Z","2026-12-08T00:00:00Z")'
      const activeWindow = `[${body.startAt},${body.endAt})`;

      const isFullyDiscounted = amountCents <= 0;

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
          status: isFullyDiscounted ? "PENDING_REVIEW" : "PENDING_PAYMENT",
        })
        .returning();

      if (!campaign) {
        throw new Error("Failed to create ad campaign record");
      }

      if (isFullyDiscounted) {
        return res.status(201).json({
          campaignId: campaign.id,
          clientSecret: null,
          amountCents: 0,
          waivedFree: true,
        });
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
// 3. GUEST PLUS & HOST PLUS SUBSCRIPTION CHECKOUT (STRIPE BILLING)
// ===========================================================================
router.post(
  "/premium-subscription",
  requireAuth,
  validate({ body: premiumSubscriptionSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { plan, interval } = req.body as z.infer<typeof premiumSubscriptionSchema>;
      const memberships = evaluateUserMemberships(user);

      if (plan === "GUEST_PLUS" && memberships.hasGuestPlus) {
        return res.status(400).json({ error: "Account already has an active Guest Plus membership" });
      }
      if (plan === "HOST_PLUS" && memberships.hasHostPlus) {
        return res.status(400).json({ error: "Account already has an active Host Plus membership" });
      }
      if (plan === "AD_FREE" && memberships.hasAdFree) {
        return res.status(400).json({ error: "Account already has an active Ad-Free Browsing subscription" });
      }

      const [pricing] = await db
        .select()
        .from(platformPricing)
        .where(eq(platformPricing.id, "default"))
        .limit(1);
      if (!pricing) {
        throw new Error("Platform pricing has not been configured");
      }

      const effectivePricing = await resolveEffectivePricingForEmail(pricing, user.email, db, user);
      const unitAmountCents =
        plan === "AD_FREE"
          ? interval === "MONTHLY"
            ? effectivePricing.adFreeMonthlyPriceCents
            : effectivePricing.adFreeAnnualPriceCents
          : plan === "HOST_PLUS"
            ? interval === "MONTHLY"
              ? effectivePricing.hostPlusMonthlyPriceCents
              : effectivePricing.hostPlusAnnualPriceCents
            : interval === "MONTHLY"
              ? effectivePricing.premiumMonthlyPriceCents
              : effectivePricing.premiumAnnualPriceCents;

      const productName =
        plan === "AD_FREE"
          ? "Vacation Marketplace Ad-Free Browsing"
          : plan === "HOST_PLUS"
            ? "Vacation Marketplace Host Plus"
            : "Vacation Marketplace Guest Plus";
      const productDescription =
        plan === "AD_FREE"
          ? "100% ad-free browsing across every page with all sponsored banners and third-party Google AdSense ads hidden."
          : plan === "HOST_PLUS"
            ? [
                effectivePricing.hostPlusFeaturedDiscountPercent > 0
                  ? `${effectivePricing.hostPlusFeaturedDiscountPercent}% off Host Listing Boost`
                  : null,
                effectivePricing.hostPlusAdDiscountPercent > 0
                  ? `${effectivePricing.hostPlusAdDiscountPercent}% off Ad Manager campaigns`
                  : null,
                effectivePricing.hostPlusBookingFeeDiscountPercent > 0
                  ? `${effectivePricing.hostPlusBookingFeeDiscountPercent}% off booking service fees`
                  : null,
                "all Host AI assistance features",
              ]
                .filter(Boolean)
                .join(", ") + "."
            : [
                effectivePricing.guestPlusBookingFeeDiscountPercent > 0
                  ? `${effectivePricing.guestPlusBookingFeeDiscountPercent}% off booking service fees`
                  : null,
                effectivePricing.guestPlusAdDiscountPercent > 0
                  ? `${effectivePricing.guestPlusAdDiscountPercent}% off Ad Manager campaigns`
                  : null,
                effectivePricing.guestPlusFeaturedDiscountPercent > 0
                  ? `${effectivePricing.guestPlusFeaturedDiscountPercent}% off Host Listing Boost`
                  : null,
                "Guest AI assistance throughout the app",
              ]
                .filter(Boolean)
                .join(", ") + ".";

      if (unitAmountCents <= 0) {
        const durationDays = interval === "ANNUAL" ? 365 : 30;
        const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
        if (plan === "AD_FREE") {
          await db
            .update(users)
            .set({
              adFreeExpiresAt: expiresAt,
              updatedAt: new Date(),
            })
            .where(eq(users.id, user.id));
        } else {
          const currentMaxExpiry = [
            user.premiumExpiresAt,
            user.guestPlusExpiresAt,
            user.hostPlusExpiresAt,
            expiresAt,
          ]
            .filter((d): d is Date => Boolean(d))
            .reduce((max, d) => (d.getTime() > max.getTime() ? d : max), expiresAt);

          await db
            .update(users)
            .set({
              tier: "PREMIUM",
              premiumExpiresAt: currentMaxExpiry,
              ...(plan === "HOST_PLUS"
                ? { hostPlusExpiresAt: expiresAt }
                : { guestPlusExpiresAt: expiresAt }),
              updatedAt: new Date(),
            })
            .where(eq(users.id, user.id));
        }

        return res.status(200).json({
          activatedFree: true,
          plan,
          checkoutUrl: `${env.FRONTEND_URL}/account/subscription?status=success&plan=${plan.toLowerCase()}`,
        });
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
          price_data: {
            currency: "usd",
            unit_amount: unitAmountCents,
            recurring: { interval: interval === "MONTHLY" ? "month" : "year" },
            product_data: {
              name: productName,
              description: productDescription,
            },
          },
          quantity: 1,
        }],
        success_url: `${env.FRONTEND_URL}/account/subscription?status=success&plan=${plan.toLowerCase()}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.FRONTEND_URL}/account/subscription?status=cancelled&plan=${plan.toLowerCase()}`,
        // Matches webhooks.routes.ts -> checkout.session.completed
        metadata: {
          userId: user.id,
          planType: plan,
        },
        subscription_data: {
          metadata: {
            userId: user.id,
            planType: plan,
          },
        },
      });

      return res.status(200).json({ checkoutUrl: session.url, plan });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3B. CONFIRM & SYNC PLUS SUBSCRIPTION DIRECTLY WITH STRIPE ON CHECKOUT RETURN
// ===========================================================================
router.post(
  "/confirm-subscription",
  requireAuth,
  validate({ body: confirmSubscriptionSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { sessionId } = req.body as z.infer<typeof confirmSubscriptionSchema>;
      let syncedCount = 0;

      if (sessionId) {
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        const sessionCustomerId =
          typeof session.customer === "string"
            ? session.customer
            : session.customer?.id ?? null;

        const ownsSession =
          session.metadata?.userId === user.id ||
          (Boolean(user.stripeCustomerId) && sessionCustomerId === user.stripeCustomerId);

        if (!ownsSession) {
          return res.status(403).json({ error: "Checkout session does not belong to this account" });
        }

        if (
          session.mode === "subscription" &&
          typeof session.subscription === "string" &&
          (session.status === "complete" || session.payment_status === "paid")
        ) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          const sessionPlan =
            session.metadata?.planType === "GUEST_PLUS" ||
            session.metadata?.planType === "HOST_PLUS" ||
            session.metadata?.planType === "AD_FREE"
              ? session.metadata.planType
              : undefined;
          await syncUserSubscription(user.id, subscription, sessionPlan);
          syncedCount += 1;
        }
      }

      if (syncedCount === 0 && user.stripeCustomerId) {
        const list = await stripe.subscriptions.list({
          customer: user.stripeCustomerId,
          status: "active",
          limit: 10,
        });

        for (const sub of list.data) {
          if (sub.metadata?.type === "FEATURED_PROPERTY") continue;
          const planMeta =
            sub.metadata?.planType === "GUEST_PLUS" ||
            sub.metadata?.planType === "HOST_PLUS" ||
            sub.metadata?.planType === "AD_FREE"
              ? sub.metadata.planType
              : undefined;
          await syncUserSubscription(user.id, sub, planMeta);
          syncedCount += 1;
        }
      }

      const [refreshed] = await db
        .select({
          tier: users.tier,
          premiumExpiresAt: users.premiumExpiresAt,
          guestPlusExpiresAt: users.guestPlusExpiresAt,
          hostPlusExpiresAt: users.hostPlusExpiresAt,
          adFreeExpiresAt: users.adFreeExpiresAt,
        })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      const memberships = refreshed
        ? evaluateUserMemberships(refreshed)
        : evaluateUserMemberships(user);

      return res.status(200).json({
        synced: syncedCount > 0,
        syncedCount,
        hasGuestPlus: memberships.hasGuestPlus,
        hasHostPlus: memberships.hasHostPlus,
        hasAdFree: memberships.hasAdFree,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. FEATURED PROPERTY MONTHLY PLACEMENT (DEFAULT $19/MONTH PER PROPERTY)
// ===========================================================================
router.post(
  "/featured-property",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: featuredPropertyCheckoutSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.body as z.infer<typeof featuredPropertyCheckoutSchema>;

      const [property] = await db
        .select({
          id: properties.id,
          title: properties.title,
          status: properties.status,
          featuredUntil: properties.featuredUntil,
        })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!property) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }
      if (property.featuredUntil && property.featuredUntil.getTime() > Date.now()) {
        return res.status(400).json({ error: "This property is already featured" });
      }

      const [pricing] = await db
        .select()
        .from(platformPricing)
        .where(eq(platformPricing.id, "default"))
        .limit(1);
      const basePricing = pricing ?? {
        bookingServiceFeeBasisPoints: 700,
        premiumMonthlyPriceCents: 499,
        premiumAnnualPriceCents: 4900,
        hostPlusMonthlyPriceCents: 999,
        hostPlusAnnualPriceCents: 9900,
        adHomeHeroDailyPriceCents: 1200,
        adSearchTopDailyPriceCents: 700,
        adListingSidebarDailyPriceCents: 400,
        featuredPropertyMonthlyPriceCents: 1900,
      };
      const effectivePricing = await resolveEffectivePricingForEmail(
        basePricing,
        user.email,
        db,
        user
      );
      const monthlyPriceCents = effectivePricing.featuredPropertyMonthlyPriceCents;

      if (monthlyPriceCents <= 0) {
        const featuredUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await db
          .update(properties)
          .set({
            featuredUntil,
            updatedAt: new Date(),
          })
          .where(eq(properties.id, property.id));

        return res.status(200).json({
          activatedFree: true,
          monthlyPriceCents: 0,
          checkoutUrl: `${env.FRONTEND_URL}/dashboard?featured=success`,
        });
      }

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
        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: monthlyPriceCents,
              recurring: { interval: "month" },
              product_data: {
                name: `Featured Property Placement — ${property.title}`,
                description:
                  "Pin this property to the Featured section at the top of VMP search results.",
              },
            },
            quantity: 1,
          },
        ],
        success_url: `${env.FRONTEND_URL}/dashboard?featured=success`,
        cancel_url: `${env.FRONTEND_URL}/dashboard?featured=cancelled`,
        metadata: {
          type: "FEATURED_PROPERTY",
          propertyId: property.id,
          hostId: user.id,
        },
        subscription_data: {
          metadata: {
            type: "FEATURED_PROPERTY",
            propertyId: property.id,
            hostId: user.id,
          },
        },
      });

      return res.status(200).json({
        checkoutUrl: session.url,
        monthlyPriceCents,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;