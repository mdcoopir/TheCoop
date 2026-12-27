import { Router, type Request, type Response } from "express";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { stripe } from "../lib/stripe.js";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import {
  users,
  properties,
  bookings,
  propertyCalendarBlocks,
  adCampaigns,
} from "../db/schema.js";
import { dispatchBookingConfirmedAutomation } from "../services/messaging.service.js";
import { pushConfirmedBookingToOwnerRez } from "../services/ownerrez.service.js";

const router = Router();

/**
 * POST /api/webhooks/stripe
 * IMPORTANT: Must be mounted with express.raw({ type: "application/json" }) BEFORE express.json()
 */
router.post("/stripe", async (req: Request, res: Response) => {
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string") {
    return res.status(400).json({ error: "Missing stripe-signature header" });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid webhook signature";
    console.warn("Stripe webhook signature verification failed:", msg);
    return res.status(400).json({ error: `Webhook signature verification failed: ${msg}` });
  }

  try {
    switch (event.type) {
      // =====================================================================
      // 1. ONE-TIME PAYMENTS: BOOKINGS & SELF-SERVE USER AD CAMPAIGNS
      // =====================================================================
      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        const paymentType = paymentIntent.metadata?.type; // 'BOOKING' | 'AD_CAMPAIGN'

        if (paymentType === "BOOKING" && paymentIntent.metadata?.bookingId) {
          await handleBookingPaymentSucceeded(paymentIntent);
        } else if (paymentType === "AD_CAMPAIGN" && paymentIntent.metadata?.campaignId) {
          await handleAdCampaignPaymentSucceeded(paymentIntent);
        }
        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        const paymentType = paymentIntent.metadata?.type;

        if (paymentType === "BOOKING" && paymentIntent.metadata?.bookingId) {
          await handleBookingPaymentFailed(paymentIntent);
        } else if (paymentType === "AD_CAMPAIGN" && paymentIntent.metadata?.campaignId) {
          await db
            .update(adCampaigns)
            .set({ status: "REJECTED", updatedAt: new Date() })
            .where(eq(adCampaigns.id, paymentIntent.metadata.campaignId));
        }
        break;
      }

      // =====================================================================
      // 2. STRIPE BILLING: AD-FREE PREMIUM & FEATURED PROPERTY SUBSCRIPTIONS
      // =====================================================================
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === "subscription" && typeof session.subscription === "string") {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          if (
            session.metadata?.type === "FEATURED_PROPERTY" &&
            session.metadata?.propertyId
          ) {
            await syncPropertyFeaturedSubscription(
              session.metadata.propertyId,
              subscription
            );
          } else if (session.metadata?.userId) {
            const sessionPlan =
              session.metadata.planType === "GUEST_PLUS" ||
              session.metadata.planType === "HOST_PLUS" ||
              session.metadata.planType === "AD_FREE"
                ? session.metadata.planType
                : undefined;
            await syncUserSubscription(session.metadata.userId, subscription, sessionPlan);
          }
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;

        if (
          subscription.metadata?.type === "FEATURED_PROPERTY" &&
          subscription.metadata?.propertyId
        ) {
          await syncPropertyFeaturedSubscription(
            subscription.metadata.propertyId,
            subscription
          );
          break;
        }

        const customerId =
          typeof subscription.customer === "string"
            ? subscription.customer
            : subscription.customer.id;

        const [user] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.stripeCustomerId, customerId))
          .limit(1);

        if (user) {
          await syncUserSubscription(user.id, subscription);
        }
        break;
      }

      // =====================================================================
      // 3. STRIPE CONNECT: HOST PAYOUT ACCOUNT ONBOARDING
      // =====================================================================
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        if (account.charges_enabled && account.payouts_enabled) {
          const [host] = await db
            .select({ id: users.id, role: users.role })
            .from(users)
            .where(eq(users.stripeConnectAccountId, account.id))
            .limit(1);

          if (host && host.role === "GUEST") {
            await db
              .update(users)
              .set({ role: "BOTH", updatedAt: new Date() })
              .where(eq(users.id, host.id));
          }
        }
        break;
      }

      default:
        break;
    }

    return res.status(200).json({ received: true });
  } catch (err: unknown) {
    console.error(`Error processing Stripe webhook ${event.type}:`, err);
    return res.status(500).json({ error: "Webhook handler failed" });
  }
});

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

async function handleBookingPaymentSucceeded(paymentIntent: Stripe.PaymentIntent) {
  const bookingId = paymentIntent.metadata.bookingId;
  if (!bookingId) return;

  await db.transaction(async (tx) => {
    const [updatedBooking] = await tx
      .update(bookings)
      .set({
        status: "CONFIRMED",
        stripePaymentIntentId: paymentIntent.id,
        payoutStatus: "HELD",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId))
      .returning({ id: bookings.id });

    if (updatedBooking) {
      await tx
        .update(propertyCalendarBlocks)
        .set({ notes: "Confirmed booking" })
        .where(eq(propertyCalendarBlocks.bookingId, updatedBooking.id));
    }
  });

  void dispatchBookingConfirmedAutomation(bookingId).catch(() => {});
  void pushConfirmedBookingToOwnerRez(bookingId).catch(() => {});
}

async function handleBookingPaymentFailed(paymentIntent: Stripe.PaymentIntent) {
  const bookingId = paymentIntent.metadata.bookingId;
  if (!bookingId) return;

  await db.transaction(async (tx) => {
    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        payoutStatus: "REFUNDED",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId));

    // Delete the checkout hold so other guests can immediately book those dates
    await tx
      .delete(propertyCalendarBlocks)
      .where(eq(propertyCalendarBlocks.bookingId, bookingId));
  });
}

async function handleAdCampaignPaymentSucceeded(paymentIntent: Stripe.PaymentIntent) {
  const campaignId = paymentIntent.metadata.campaignId;
  if (!campaignId) return;

  // Move to PENDING_REVIEW so admins can approve creatives before going ACTIVE
  await db
    .update(adCampaigns)
    .set({
      status: "PENDING_REVIEW",
      stripePaymentIntentId: paymentIntent.id,
      amountPaidCents: paymentIntent.amount_received,
      updatedAt: new Date(),
    })
    .where(eq(adCampaigns.id, campaignId));
}

export async function syncUserSubscription(
  userId: string,
  subscription: Stripe.Subscription,
  fallbackPlanType?: "GUEST_PLUS" | "HOST_PLUS" | "AD_FREE"
) {
  const isPremiumActive =
    subscription.status === "active" || subscription.status === "trialing";

  const firstItem = subscription.items.data[0];
  const periodEndUnix = firstItem?.current_period_end;
  const periodEnd = periodEndUnix
    ? new Date(periodEndUnix * 1000)
    : isPremiumActive
      ? new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
      : null;

  const [existing] = await db
    .select({
      guestPlusExpiresAt: users.guestPlusExpiresAt,
      guestPlusSubscriptionId: users.guestPlusSubscriptionId,
      hostPlusExpiresAt: users.hostPlusExpiresAt,
      hostPlusSubscriptionId: users.hostPlusSubscriptionId,
      adFreeExpiresAt: users.adFreeExpiresAt,
      adFreeSubscriptionId: users.adFreeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const metaPlan =
    subscription.metadata?.planType === "GUEST_PLUS" ||
    subscription.metadata?.planType === "HOST_PLUS" ||
    subscription.metadata?.planType === "AD_FREE"
      ? subscription.metadata.planType
      : fallbackPlanType;

  const resolvedPlan: "GUEST_PLUS" | "HOST_PLUS" | "AD_FREE" | "LEGACY" =
    metaPlan ??
    (existing?.adFreeSubscriptionId === subscription.id
      ? "AD_FREE"
      : existing?.hostPlusSubscriptionId === subscription.id
        ? "HOST_PLUS"
        : existing?.guestPlusSubscriptionId === subscription.id
          ? "GUEST_PLUS"
          : "LEGACY");

  let nextGuestExpiresAt = existing?.guestPlusExpiresAt ?? null;
  let nextGuestSubId = existing?.guestPlusSubscriptionId ?? null;
  let nextHostExpiresAt = existing?.hostPlusExpiresAt ?? null;
  let nextHostSubId = existing?.hostPlusSubscriptionId ?? null;
  let nextAdFreeExpiresAt = existing?.adFreeExpiresAt ?? null;
  let nextAdFreeSubId = existing?.adFreeSubscriptionId ?? null;

  if (resolvedPlan === "AD_FREE") {
    nextAdFreeExpiresAt = isPremiumActive ? periodEnd : null;
    nextAdFreeSubId = isPremiumActive ? subscription.id : null;
  } else {
    if (resolvedPlan === "GUEST_PLUS" || resolvedPlan === "LEGACY") {
      nextGuestExpiresAt = isPremiumActive ? periodEnd : null;
      nextGuestSubId = isPremiumActive ? subscription.id : null;
    }
    if (resolvedPlan === "HOST_PLUS" || resolvedPlan === "LEGACY") {
      nextHostExpiresAt = isPremiumActive ? periodEnd : null;
      nextHostSubId = isPremiumActive ? subscription.id : null;
    }
  }

  const nowMs = Date.now();
  const isGuestStillActive = Boolean(
    nextGuestExpiresAt && nextGuestExpiresAt.getTime() > nowMs
  );
  const isHostStillActive = Boolean(
    nextHostExpiresAt && nextHostExpiresAt.getTime() > nowMs
  );
  const anyPlusActive = isGuestStillActive || isHostStillActive;
  const activeDates = [
    isGuestStillActive ? nextGuestExpiresAt : null,
    isHostStillActive ? nextHostExpiresAt : null,
  ].filter((d): d is Date => Boolean(d));
  const maxExpiry =
    activeDates.length > 0
      ? activeDates.reduce((max, d) => (d.getTime() > max.getTime() ? d : max))
      : null;

  await db
    .update(users)
    .set({
      tier: anyPlusActive ? "PREMIUM" : "FREE",
      stripeSubscriptionId: anyPlusActive
        ? (isPremiumActive && resolvedPlan !== "AD_FREE"
            ? subscription.id
            : nextHostSubId ?? nextGuestSubId)
        : null,
      premiumExpiresAt: maxExpiry,
      guestPlusExpiresAt: nextGuestExpiresAt,
      guestPlusSubscriptionId: nextGuestSubId,
      hostPlusExpiresAt: nextHostExpiresAt,
      hostPlusSubscriptionId: nextHostSubId,
      adFreeExpiresAt: nextAdFreeExpiresAt,
      adFreeSubscriptionId: nextAdFreeSubId,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

async function syncPropertyFeaturedSubscription(
  propertyId: string,
  subscription: Stripe.Subscription
) {
  const isFeaturedActive =
    subscription.status === "active" || subscription.status === "trialing";

  const firstItem = subscription.items.data[0];
  const periodEndUnix = firstItem?.current_period_end;
  const featuredUntil = periodEndUnix
    ? new Date(periodEndUnix * 1000)
    : new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);

  await db
    .update(properties)
    .set({
      featuredUntil: isFeaturedActive ? featuredUntil : null,
      featuredSubscriptionId: isFeaturedActive ? subscription.id : null,
      updatedAt: new Date(),
    })
    .where(eq(properties.id, propertyId));
}

export default router;