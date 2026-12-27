import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { adCampaigns, platformPricing } from "../db/schema.js";
import { stripe } from "../lib/stripe.js";
import { resolveEffectivePricingForEmail } from "../services/user-pricing.service.js";
import {
  buildPg13RejectionPayload,
  deleteRejectedGcsObjectBestEffort,
  verifyImageUrlPg13,
  verifyTextPg13,
} from "../services/content-moderation.service.js";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

export function parseActiveWindowBounds(
  activeWindow: string | null | undefined,
  explicitStartAt?: string | null,
  explicitEndAt?: string | null
): { startAt: string | null; endAt: string | null } {
  const normalizeIso = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    const cleaned = raw
      .trim()
      .replace(/^"|"$/g, "")
      .replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
    if (!cleaned) return null;
    const parsed = new Date(cleaned);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  };

  const fromExplicitStart = normalizeIso(explicitStartAt);
  const fromExplicitEnd = normalizeIso(explicitEndAt);
  if (fromExplicitStart && fromExplicitEnd) {
    return { startAt: fromExplicitStart, endAt: fromExplicitEnd };
  }

  if (typeof activeWindow === "string") {
    const match = activeWindow.match(/^[\[(]([^,]+),([^)\]]+)[\])]$/);
    if (match) {
      return {
        startAt: fromExplicitStart ?? normalizeIso(match[1]),
        endAt: fromExplicitEnd ?? normalizeIso(match[2]),
      };
    }
  }

  return { startAt: fromExplicitStart, endAt: fromExplicitEnd };
}

async function settleStripeForCampaignStop(campaign: {
  id: string;
  status: string;
  amountPaidCents: number;
  stripePaymentIntentId: string | null;
  activeWindow: string;
}): Promise<{ refundedCents: number; paymentIntentCancelled: boolean }> {
  const piId = campaign.stripePaymentIntentId;
  if (!piId) {
    return { refundedCents: 0, paymentIntentCancelled: false };
  }

  if (campaign.status === "PENDING_PAYMENT") {
    try {
      await stripe.paymentIntents.cancel(piId);
      return { refundedCents: 0, paymentIntentCancelled: true };
    } catch (err) {
      console.warn(
        `[Ads] Unable to cancel unpaid PaymentIntent ${piId} for campaign ${campaign.id}:`,
        err instanceof Error ? err.message : err
      );
      return { refundedCents: 0, paymentIntentCancelled: false };
    }
  }

  if (
    (campaign.status === "PENDING_REVIEW" ||
      campaign.status === "ACTIVE" ||
      campaign.status === "PAUSED") &&
    campaign.amountPaidCents > 0
  ) {
    let refundAmountCents = 0;

    if (campaign.status === "PENDING_REVIEW") {
      refundAmountCents = campaign.amountPaidCents;
    } else {
      const bounds = parseActiveWindowBounds(campaign.activeWindow);
      const startMs = bounds.startAt ? new Date(bounds.startAt).getTime() : NaN;
      const endMs = bounds.endAt ? new Date(bounds.endAt).getTime() : NaN;
      const nowMs = Date.now();

      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
        refundAmountCents = 0;
      } else if (nowMs < startMs) {
        refundAmountCents = campaign.amountPaidCents;
      } else if (nowMs < endMs) {
        refundAmountCents = Math.round(
          campaign.amountPaidCents * ((endMs - nowMs) / (endMs - startMs))
        );
      }
    }

    if (refundAmountCents > 0) {
      try {
        await stripe.refunds.create({
          payment_intent: piId,
          amount: refundAmountCents,
          reason: "requested_by_customer",
        });
        return { refundedCents: refundAmountCents, paymentIntentCancelled: false };
      } catch (err) {
        console.warn(
          `[Ads] Unable to refund PaymentIntent ${piId} for campaign ${campaign.id}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  return { refundedCents: 0, paymentIntentCancelled: false };
}

export function resolveAdTargetUrl(
  targetUrl: string,
  sourceType: "USER_PAID" | "INTERNAL_PROMO",
  frontendUrl = env.FRONTEND_URL
): string {
  const trimmed = targetUrl.trim();
  const base = new URL(frontendUrl);

  if (trimmed.startsWith("/")) {
    return new URL(trimmed, base.origin).toString();
  }

  try {
    const parsed = new URL(trimmed);
    const isLocalhost =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (sourceType === "INTERNAL_PROMO" && isLocalhost) {
      return new URL(
        `${parsed.pathname}${parsed.search}${parsed.hash}`,
        base.origin
      ).toString();
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const serveAdQuerySchema = z.object({
  placement: z.enum(["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"]),
  limit: z.coerce.number().int().min(1).max(10).default(1),
});

const campaignIdParamSchema = z.object({
  id: z.string().uuid(),
});

const moderateAdSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});

const updateMyCampaignSchema = z
  .object({
    title: z.string().trim().min(3).max(150).optional(),
    targetUrl: z.string().trim().url().optional(),
    imageUrl: z.string().trim().url().optional(),
    placement: z.enum(["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"]).optional(),
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.targetUrl !== undefined ||
      data.imageUrl !== undefined ||
      data.placement !== undefined ||
      data.startAt !== undefined ||
      data.endAt !== undefined,
    { message: "Provide at least one field to update." }
  )
  .refine(
    (data) =>
      (data.startAt === undefined && data.endAt === undefined) ||
      (data.startAt !== undefined &&
        data.endAt !== undefined &&
        new Date(data.endAt).getTime() > new Date(data.startAt).getTime()),
    { message: "Both startAt and endAt are required when changing dates, and endAt must be after startAt." }
  );

// ===========================================================================
// 1. SERVE ACTIVE AD FOR <AdSlot/> (Public)
// ===========================================================================
router.get(
  "/serve",
  validate({ query: serveAdQuerySchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { placement, limit } = res.locals.validatedQuery as z.infer<
        typeof serveAdQuerySchema
      >;

      // Select active campaigns within their scheduled TSTZRANGE window
      const campaigns = await db
        .select({
          id: adCampaigns.id,
          placement: adCampaigns.placement,
          sourceType: adCampaigns.sourceType,
          title: adCampaigns.title,
          imageUrl: adCampaigns.imageUrl,
          targetUrl: adCampaigns.targetUrl,
        })
        .from(adCampaigns)
        .where(
          and(
            eq(adCampaigns.placement, placement),
            eq(adCampaigns.status, "ACTIVE"),
            sql`${adCampaigns.activeWindow} @> NOW()`
          )
        )
        .orderBy(
          sql`CASE WHEN ${adCampaigns.sourceType} = 'USER_PAID' THEN 0 ELSE 1 END`,
          sql`RANDOM()`
        )
        .limit(limit);

      // Return 204 No Content when inventory is empty so <AdSlot/> renders Google AdSense fallback
      if (campaigns.length === 0) {
        return res.status(204).send();
      }

      const servedIds = campaigns.map((c) => c.id);
      await db
        .update(adCampaigns)
        .set({
          impressionsCount: sql`${adCampaigns.impressionsCount} + 1`,
        })
        .where(inArray(adCampaigns.id, servedIds));

      const formatted = campaigns.map((c) => ({
        id: c.id,
        placement: c.placement,
        sourceType: c.sourceType,
        title: c.title,
        imageUrl: c.imageUrl,
        targetUrl: resolveAdTargetUrl(c.targetUrl, c.sourceType),
      }));

      // Preserve single-object shape for legacy callers while always exposing `campaigns`
      const first = formatted[0]!;
      return res.status(200).json({
        ...first,
        campaigns: formatted,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. TRACK AD CLICK (Public)
// ===========================================================================
router.post(
  "/:id/click",
  validate({ params: campaignIdParamSchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof campaignIdParamSchema>;

      await db
        .update(adCampaigns)
        .set({
          clicksCount: sql`${adCampaigns.clicksCount} + 1`,
        })
        .where(and(eq(adCampaigns.id, id), eq(adCampaigns.status, "ACTIVE")));

      return res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. ADVERTISER CAMPAIGN DASHBOARD (Authenticated User)
// ===========================================================================
router.get(
  "/my-campaigns",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const rows = await db
        .select()
        .from(adCampaigns)
        .where(eq(adCampaigns.advertiserUserId, user.id))
        .orderBy(desc(adCampaigns.createdAt));

      const campaigns = rows.map((row) => ({
        ...row,
        ...parseActiveWindowBounds(row.activeWindow),
      }));

      return res.status(200).json({ campaigns });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/my-campaigns/:id",
  requireAuth,
  validate({ params: campaignIdParamSchema, body: updateMyCampaignSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof campaignIdParamSchema>;
      const body = req.body as z.infer<typeof updateMyCampaignSchema>;

      const [existing] = await db
        .select()
        .from(adCampaigns)
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      if (existing.status === "CANCELLED" || existing.status === "COMPLETED") {
        return res.status(400).json({
          error: "Cancelled or completed campaigns cannot be modified.",
        });
      }

      const existingBounds = parseActiveWindowBounds(existing.activeWindow);
      const nextPlacement = body.placement ?? existing.placement;
      const nextStartAt = body.startAt ?? existingBounds.startAt;
      const nextEndAt = body.endAt ?? existingBounds.endAt;

      const billingFieldsChanged =
        (body.placement !== undefined && body.placement !== existing.placement) ||
        (body.startAt !== undefined && body.startAt !== existingBounds.startAt) ||
        (body.endAt !== undefined && body.endAt !== existingBounds.endAt);

      if (billingFieldsChanged && existing.status !== "PENDING_PAYMENT") {
        return res.status(400).json({
          error:
            "Placement and schedule dates can only be changed while a campaign is awaiting payment. Cancel this campaign and create a new one to change dates or placement.",
        });
      }

      const updateValues: Partial<typeof adCampaigns.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (body.title !== undefined) {
        const titleCheck = await verifyTextPg13(body.title, { context: "ad campaign title" });
        if (!titleCheck.allowed) {
          return res.status(422).json(buildPg13RejectionPayload("ad campaign", titleCheck));
        }
        updateValues.title = body.title;
      }
      if (body.targetUrl !== undefined) updateValues.targetUrl = body.targetUrl;
      if (body.imageUrl !== undefined) {
        if (body.imageUrl !== existing.imageUrl) {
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
        }
        updateValues.imageUrl = body.imageUrl;
      }

      let clientSecret: string | null = null;
      let nextAmountCents = existing.amountPaidCents;
      let reSubmittedForReview = false;

      if (billingFieldsChanged && existing.status === "PENDING_PAYMENT") {
        if (!nextStartAt || !nextEndAt) {
          return res.status(400).json({
            error: "Valid start and end dates are required to recalculate campaign pricing.",
          });
        }
        const startMs = new Date(nextStartAt).getTime();
        const endMs = new Date(nextEndAt).getTime();
        if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
          return res.status(400).json({
            error: "End date must be after start date.",
          });
        }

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
        }[nextPlacement];
        nextAmountCents = days * dailyRateCents;

        updateValues.placement = nextPlacement;
        updateValues.activeWindow = `[${nextStartAt},${nextEndAt})`;
        updateValues.amountPaidCents = nextAmountCents;

        if (existing.stripePaymentIntentId) {
          try {
            await stripe.paymentIntents.cancel(existing.stripePaymentIntentId);
          } catch (err) {
            console.warn(
              `[Ads] Unable to cancel previous PaymentIntent ${existing.stripePaymentIntentId}:`,
              err instanceof Error ? err.message : err
            );
          }
        }

        if (nextAmountCents <= 0) {
          updateValues.stripePaymentIntentId = null;
          updateValues.status = "PENDING_REVIEW";
          reSubmittedForReview = true;
        } else {
          const paymentIntent = await stripe.paymentIntents.create({
            amount: nextAmountCents,
            currency: "usd",
            automatic_payment_methods: { enabled: true },
            description: `Ad Campaign (${nextPlacement}) - ${days} day(s)`,
            metadata: {
              type: "AD_CAMPAIGN",
              campaignId: existing.id,
            },
          });
          updateValues.stripePaymentIntentId = paymentIntent.id;
          clientSecret = paymentIntent.client_secret;
        }
      } else if (existing.status === "REJECTED") {
        updateValues.status = "PENDING_REVIEW";
        reSubmittedForReview = true;
      }

      const [updated] = await db
        .update(adCampaigns)
        .set(updateValues)
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      const formatted = {
        ...updated,
        ...parseActiveWindowBounds(updated.activeWindow),
      };

      const message = reSubmittedForReview
        ? "Campaign updated and submitted for admin review."
        : clientSecret
        ? "Campaign updated. Complete payment below for the updated total."
        : "Campaign updated successfully.";

      return res.status(200).json({
        campaign: formatted,
        clientSecret,
        amountCents: nextAmountCents,
        reSubmittedForReview,
        message,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/my-campaigns/:id/cancel",
  requireAuth,
  validate({ params: campaignIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof campaignIdParamSchema>;

      const [existing] = await db
        .select()
        .from(adCampaigns)
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      if (existing.status === "CANCELLED") {
        return res.status(400).json({ error: "Campaign is already cancelled." });
      }

      if (existing.status === "COMPLETED") {
        return res.status(400).json({ error: "Completed campaigns cannot be cancelled." });
      }

      const settlement = await settleStripeForCampaignStop(existing);

      const [updated] = await db
        .update(adCampaigns)
        .set({
          status: "CANCELLED",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      const formatted = {
        ...updated,
        ...parseActiveWindowBounds(updated.activeWindow),
      };

      const message =
        settlement.refundedCents > 0
          ? `Campaign cancelled and $${(settlement.refundedCents / 100).toFixed(2)} refunded to your payment method.`
          : settlement.paymentIntentCancelled
          ? "Pending campaign payment cancelled."
          : "Campaign cancelled and removed from active ad rotation.";

      return res.status(200).json({
        campaign: formatted,
        refundedCents: settlement.refundedCents,
        paymentIntentCancelled: settlement.paymentIntentCancelled,
        message,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/my-campaigns/:id",
  requireAuth,
  validate({ params: campaignIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof campaignIdParamSchema>;

      const [existing] = await db
        .select()
        .from(adCampaigns)
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      const settlement =
        existing.status !== "CANCELLED" &&
        existing.status !== "COMPLETED" &&
        existing.status !== "REJECTED"
          ? await settleStripeForCampaignStop(existing)
          : { refundedCents: 0, paymentIntentCancelled: false };

      const [deleted] = await db
        .delete(adCampaigns)
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.advertiserUserId, user.id)
          )
        )
        .returning({ id: adCampaigns.id });

      if (!deleted) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      const message =
        settlement.refundedCents > 0
          ? `Campaign deleted and $${(settlement.refundedCents / 100).toFixed(2)} refunded to your payment method.`
          : "Campaign deleted.";

      return res.status(200).json({
        deletedId: deleted.id,
        refundedCents: settlement.refundedCents,
        paymentIntentCancelled: settlement.paymentIntentCancelled,
        message,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. ADMIN MODERATION QUEUE (List Pending + Approve/Reject)
// ===========================================================================
router.get(
  "/admin/pending",
  requireAuth,
  requireRole(["ADMIN"]),
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const pending = await db
        .select()
        .from(adCampaigns)
        .where(eq(adCampaigns.status, "PENDING_REVIEW"))
        .orderBy(desc(adCampaigns.createdAt));

      return res.status(200).json({ campaigns: pending });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/:id/moderate",
  requireAuth,
  requireRole(["ADMIN"]),
  validate({ params: campaignIdParamSchema, body: moderateAdSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof campaignIdParamSchema>;
      const { decision } = req.body as z.infer<typeof moderateAdSchema>;

      const nextStatus = decision === "APPROVE" ? "ACTIVE" : "REJECTED";

      const [updated] = await db
        .update(adCampaigns)
        .set({
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(adCampaigns.id, id),
            eq(adCampaigns.status, "PENDING_REVIEW")
          )
        )
        .returning({
          id: adCampaigns.id,
          title: adCampaigns.title,
          status: adCampaigns.status,
        });

      if (!updated) {
        return res.status(404).json({ error: "Pending campaign not found" });
      }

      return res.status(200).json({ campaign: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;