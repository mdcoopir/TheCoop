import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, eq, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { properties, users } from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  ingestPriceLabsDailyPricing,
  isPriceLabsPartnerApiConfigured,
  PRICING_SOURCES,
  pushListingAndCalendarToPriceLabs,
  verifyPriceLabsWebhookAuth,
  type PriceLabsDailyRateInput,
} from "../services/pricelabs.service.js";

const router = Router();

const connectSchema = z.object({
  userToken: z.string().trim().min(3).max(255),
});

const propertyIdParamSchema = z.object({
  propertyId: z.string().uuid(),
});

const updatePropertyPriceLabsSchema = z.object({
  pricingSource: z.enum(PRICING_SOURCES),
  pricelabsListingId: z.string().trim().max(120).nullable().optional(),
});

// ===========================================================================
// 1. GET PRICELABS INTEGRATION STATUS & HOST PROPERTY MAPPINGS
// ===========================================================================
router.get(
  "/status",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const [partnerApiConfigured, hostProperties] = await Promise.all([
        isPriceLabsPartnerApiConfigured(),
        db
          .select({
            id: properties.id,
            title: properties.title,
            city: properties.city,
            stateProvince: properties.stateProvince,
            status: properties.status,
            managementMode: properties.managementMode,
            pricingSource: properties.pricingSource,
            pricelabsListingId: properties.pricelabsListingId,
            pricelabsSyncedAt: properties.pricelabsSyncedAt,
            pricelabsSyncError: properties.pricelabsSyncError,
          })
          .from(properties)
          .where(eq(properties.hostId, user.id))
          .orderBy(asc(properties.title)),
      ]);

      const apiBase = (
        env.API_PUBLIC_URL ?? `${req.protocol}://${req.get("host") ?? `localhost:${env.PORT}`}`
      ).replace(/\/+$/, "");

      return res.status(200).json({
        partnerApiConfigured,
        syncWebhookUrl: `${apiBase}/api/integrations/pricelabs/webhook/sync`,
        connected: Boolean(user.pricelabsUserToken),
        userToken: user.pricelabsUserToken ?? null,
        connectedAt: user.pricelabsConnectedAt?.toISOString() ?? null,
        properties: hostProperties
          .filter((p) => p.status !== "ARCHIVED")
          .map((p) => ({
            ...p,
            pricelabsSyncedAt: p.pricelabsSyncedAt?.toISOString() ?? null,
          })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. CONNECT PRICELABS ACCOUNT (USER TOKEN OR REGISTERED EMAIL)
// ===========================================================================
router.post(
  "/connect",
  requireAuth,
  validate({ body: connectSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { userToken } = req.body as z.infer<typeof connectSchema>;
      const now = new Date();

      await db
        .update(users)
        .set({
          pricelabsUserToken: userToken,
          pricelabsConnectedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));

      return res.status(200).json({
        connected: true,
        userToken,
        connectedAt: now.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. DISCONNECT PRICELABS ACCOUNT
// ===========================================================================
router.post(
  "/disconnect",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({
            pricelabsUserToken: null,
            pricelabsConnectedAt: null,
            updatedAt: now,
          })
          .where(eq(users.id, user.id));

        await tx
          .update(properties)
          .set({
            pricingSource: "VMP",
            pricelabsSyncError: null,
            updatedAt: now,
          })
          .where(and(eq(properties.hostId, user.id), eq(properties.pricingSource, "PRICELABS")));
      });

      return res.status(200).json({ disconnected: true });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. ENABLE / DISABLE PRICELABS DIRECT SYNC FOR A PROPERTY
// ===========================================================================
router.patch(
  "/properties/:propertyId",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: updatePropertyPriceLabsSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof updatePropertyPriceLabsSchema>;

      const [owned] = await db
        .select({ id: properties.id, managementMode: properties.managementMode })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized." });
      }

      const [updated] = await db
        .update(properties)
        .set({
          pricingSource: body.pricingSource,
          ...(body.pricingSource === "PRICELABS"
            ? {
                pricingStrategy: "FIXED_BASE",
                pricelabsListingId: body.pricelabsListingId?.trim() || owned.id,
              }
            : body.pricelabsListingId !== undefined
              ? { pricelabsListingId: body.pricelabsListingId || null }
              : {}),
          pricelabsSyncError: null,
          updatedAt: new Date(),
        })
        .where(eq(properties.id, owned.id))
        .returning({
          id: properties.id,
          pricingSource: properties.pricingSource,
          pricelabsListingId: properties.pricelabsListingId,
          pricelabsSyncedAt: properties.pricelabsSyncedAt,
          pricelabsSyncError: properties.pricelabsSyncError,
        });

      let pushResult: { pushed: boolean; warning?: string } | null = null;
      if (updated && updated.pricingSource === "PRICELABS") {
        pushResult = await pushListingAndCalendarToPriceLabs(updated.id).catch((err) => ({
          pushed: false,
          warning: err instanceof Error ? err.message : "PriceLabs push failed.",
        }));
      }

      return res.status(200).json({ property: updated, push: pushResult });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. PRICELABS PARTNER SYNC WEBHOOK (sync_url)
// ===========================================================================
router.post("/webhook/sync", async (req: Request, res: Response) => {
  const rawBody = JSON.stringify(req.body ?? {});
  const signedBodyHeader =
    (typeof req.headers["x-pl-signed-body"] === "string"
      ? req.headers["x-pl-signed-body"]
      : undefined) ??
    (typeof req.headers["x-pricelabs-signature"] === "string"
      ? req.headers["x-pricelabs-signature"]
      : undefined);
  const secretHeader =
    (typeof req.headers["x-pricelabs-webhook-secret"] === "string"
      ? req.headers["x-pricelabs-webhook-secret"]
      : undefined) ??
    (typeof req.query.secret === "string" ? req.query.secret : undefined);

  if (
    !verifyPriceLabsWebhookAuth({
      rawBody,
      signedBodyHeader,
      secretHeader,
      apiToken: env.PRICELABS_API_TOKEN,
      webhookSecret: env.PRICELABS_WEBHOOK_SECRET,
    })
  ) {
    return res.status(401).json({ error: "Invalid PriceLabs webhook signature." });
  }

  try {
    const body = (req.body ?? {}) as {
      listing_id?: string;
      data?: PriceLabsDailyRateInput[];
      listings?: Array<{ listing_id?: string; data?: PriceLabsDailyRateInput[] }>;
    };

    const items = Array.isArray(body.listings)
      ? body.listings
      : body.listing_id
        ? [{ listing_id: body.listing_id, data: body.data ?? [] }]
        : [];

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const results = [];
    for (const item of items) {
      if (!item.listing_id || !Array.isArray(item.data)) continue;
      const listingKey = String(item.listing_id).trim();
      const [matched] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(
          UUID_RE.test(listingKey)
            ? or(
                eq(properties.pricelabsListingId, listingKey),
                eq(properties.id, listingKey)
              )
            : eq(properties.pricelabsListingId, listingKey)
        )
        .limit(1);

      if (!matched) continue;
      const resItem = await ingestPriceLabsDailyPricing({
        propertyId: matched.id,
        rates: item.data,
      });
      results.push(resItem);
    }

    return res.status(200).json({ received: true, synced: results });
  } catch (err) {
    console.error("[PriceLabs Webhook] Error ingesting sync payload:", err);
    return res.status(500).json({ error: "Failed to process PriceLabs sync payload." });
  }
});

export default router;
