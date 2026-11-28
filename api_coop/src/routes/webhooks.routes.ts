import { Router, type Request, type Response } from "express";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { stripe } from "../lib/stripe.js";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import {
  users,
  bookings,
  propertyCalendarBlocks,
  adCampaigns,
} from "../db/schema.js";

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
      // 2. STRIPE BILLING: AD-FREE PREMIUM SUBSCRIPTIONS
      // =====================================================================
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (
          session.mode === "subscription" &&
          session.metadata?.userId &&
          typeof session.subscription === "string"
        ) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          await syncUserSubscription(session.metadata.userId, subscription);
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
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
      // 3. STRIPE CONNECT: LANDLORD PAYOUT ACCOUNT ONBOARDING
      // =====================================================================
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        if (account.charges_enabled && account.payouts_enabled) {
          const [landlord] = await db
            .select({ id: users.id, role: users.role })
            .from(users)
            .where(eq(users.stripeConnectAccountId, account.id))
            .limit(1);

          if (landlord && landlord.role === "TENANT") {
            await db
              .update(users)
              .set({ role: "BOTH", updatedAt: new Date() })
              .where(eq(users.id, landlord.id));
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
}

async function handleBookingPaymentFailed(paymentIntent: Stripe.PaymentIntent) {
  const bookingId = paymentIntent.metadata.bookingId;
  if (!bookingId) return;

  await db.transaction(async (tx) => {
    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId));

    // Delete the checkout hold so other tenants can immediately book those dates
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

async function syncUserSubscription(userId: string, subscription: Stripe.Subscription) {
  const isPremiumActive =
    subscription.status === "active" || subscription.status === "trialing";

  const firstItem = subscription.items.data[0];
  const periodEndUnix = firstItem?.current_period_end;
  const premiumExpiresAt = periodEndUnix ? new Date(periodEndUnix * 1000) : null;

  await db
    .update(users)
    .set({
      tier: isPremiumActive ? "PREMIUM" : "FREE",
      stripeSubscriptionId: isPremiumActive ? subscription.id : null,
      premiumExpiresAt: isPremiumActive ? premiumExpiresAt : null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

export default router;