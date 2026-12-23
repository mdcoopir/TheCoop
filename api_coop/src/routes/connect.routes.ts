import { Router, type Response } from "express";
import { eq } from "drizzle-orm";
import { stripe } from "../lib/stripe.js";
import { isFakeTestPayoutAccount } from "../lib/test-payouts.js";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";

const router = Router();

/**
 * POST /api/connect/onboard
 * Creates a Stripe Connect Express account (if needed) and returns the hosted onboarding URL
 */
router.post(
  "/onboard",
  requireAuth,
  requireVerifiedIdentity,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      let connectAccountId = user.stripeConnectAccountId;

      if (!connectAccountId) {
        const account = await stripe.accounts.create({
          type: "express",
          email: user.email,
          capabilities: {
            card_payments: { requested: true },
            transfers: { requested: true },
          },
          business_type: "individual",
          individual: {
            first_name: user.firstName,
            last_name: user.lastName,
            email: user.email,
          },
          metadata: { userId: user.id },
        });

        connectAccountId = account.id;

        await db
          .update(users)
          .set({
            stripeConnectAccountId: connectAccountId,
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.id));
      }

      const accountLink = await stripe.accountLinks.create({
        account: connectAccountId,
        refresh_url: `${env.FRONTEND_URL}/dashboard?connect=refresh`,
        return_url: `${env.FRONTEND_URL}/dashboard?connect=return`,
        type: "account_onboarding",
      });

      return res.status(200).json({ onboardingUrl: accountLink.url });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/connect/status
 * Checks whether the host's Stripe Connect account can receive payouts
 */
router.get(
  "/status",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!user.stripeConnectAccountId) {
        return res.status(200).json({
          connected: false,
          chargesEnabled: false,
          payoutsEnabled: false,
        });
      }

      if (isFakeTestPayoutAccount(user.stripeConnectAccountId)) {
        return res.status(200).json({
          connected: true,
          chargesEnabled: true,
          payoutsEnabled: true,
          detailsSubmitted: true,
        });
      }

      const account = await stripe.accounts.retrieve(user.stripeConnectAccountId);

      return res.status(200).json({
        connected: true,
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        detailsSubmitted: account.details_submitted,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;