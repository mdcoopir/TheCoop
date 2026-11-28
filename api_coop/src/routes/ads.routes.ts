import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { adCampaigns } from "../db/schema.js";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const serveAdQuerySchema = z.object({
  placement: z.enum(["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"]),
});

const campaignIdParamSchema = z.object({
  id: z.string().uuid(),
});

const moderateAdSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});

// ===========================================================================
// 1. SERVE ACTIVE AD FOR <AdSlot/> (Public)
// ===========================================================================
router.get(
  "/serve",
  validate({ query: serveAdQuerySchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { placement } = req.query as z.infer<typeof serveAdQuerySchema>;

      // Select a random ACTIVE campaign within its scheduled TSTZRANGE window
      const [campaign] = await db
        .select({
          id: adCampaigns.id,
          placement: adCampaigns.placement,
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
        .orderBy(sql`RANDOM()`)
        .limit(1);

      // Return 204 No Content when inventory is empty so <AdSlot/> renders Google AdSense fallback
      if (!campaign) {
        return res.status(204).send();
      }

      // Increment impressions asynchronously (or swap with Redis INCR buffer at high scale)
      await db
        .update(adCampaigns)
        .set({
          impressionsCount: sql`${adCampaigns.impressionsCount} + 1`,
        })
        .where(eq(adCampaigns.id, campaign.id));

      return res.status(200).json(campaign);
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

      const campaigns = await db
        .select()
        .from(adCampaigns)
        .where(eq(adCampaigns.advertiserUserId, user.id))
        .orderBy(desc(adCampaigns.createdAt));

      return res.status(200).json({ campaigns });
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