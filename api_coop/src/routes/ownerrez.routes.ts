import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { properties, users } from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  generateIcalExportToken,
  isMockCalendarSimulatorEnabled,
} from "../services/external-calendar.service.js";
import {
  buildOwnerRezAuthorizeUrl,
  createSignedOwnerRezState,
  exchangeOwnerRezCodeForTokens,
  fetchOwnerRezPropertiesForHost,
  getOwnerRezOAuthStateSecret,
  importOwnerRezPropertyAsDraft,
  isOwnerRezOAuthConfigured,
  PROPERTY_MANAGEMENT_MODES,
  resolveOwnerRezRedirectUri,
  syncOwnerRezPropertyCalendar,
  syncOwnerRezPropertyRates,
  validateOwnerRezIcalUrl,
  verifyOwnerRezWebhookSecret,
  verifySignedOwnerRezState,
} from "../services/ownerrez.service.js";

const router = Router();

const updatePreferencesSchema = z.object({
  defaultManagementMode: z.enum(PROPERTY_MANAGEMENT_MODES),
});

const propertyIdParamSchema = z.object({
  propertyId: z.string().uuid(),
});

const updatePropertyOwnerRezSchema = z.object({
  managementMode: z.enum(PROPERTY_MANAGEMENT_MODES),
  ownerrezPropertyId: z.string().trim().max(64).nullable().optional(),
  ownerrezIcalUrl: z.string().trim().max(2000).nullable().optional(),
});

const oauthCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().optional(),
});

// ===========================================================================
// 1. GET OWNERREZ INTEGRATION STATUS & HOST PROPERTY MAPPINGS
// ===========================================================================
router.get(
  "/status",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const [oauthConfigured, redirectUri, hostProperties] = await Promise.all([
        isOwnerRezOAuthConfigured(),
        resolveOwnerRezRedirectUri(`${req.protocol}://${req.get("host") ?? "localhost:8080"}`),
        db
          .select({
            id: properties.id,
            title: properties.title,
            city: properties.city,
            stateProvince: properties.stateProvince,
            status: properties.status,
            managementMode: properties.managementMode,
            ownerrezPropertyId: properties.ownerrezPropertyId,
            ownerrezIcalUrl: properties.ownerrezIcalUrl,
            ownerrezSyncedAt: properties.ownerrezSyncedAt,
            ownerrezSyncError: properties.ownerrezSyncError,
            icalExportToken: properties.icalExportToken,
          })
          .from(properties)
          .where(eq(properties.hostId, user.id))
          .orderBy(asc(properties.title)),
      ]);

      const apiBase = (
        env.API_PUBLIC_URL ?? `${req.protocol}://${req.get("host") ?? `localhost:${env.PORT}`}`
      ).replace(/\/+$/, "");

      // Ensure every property has a persistent iCal export token so hosts can paste it into OwnerRez immediately
      const mappedProperties = await Promise.all(
        hostProperties
          .filter((p) => p.status !== "ARCHIVED")
          .map(async (p) => {
            let token = p.icalExportToken;
            if (!token) {
              token = generateIcalExportToken();
              await db
                .update(properties)
                .set({ icalExportToken: token, updatedAt: new Date() })
                .where(eq(properties.id, p.id))
                .catch(() => {});
            }
            return {
              id: p.id,
              title: p.title,
              city: p.city,
              stateProvince: p.stateProvince,
              status: p.status,
              managementMode: p.managementMode,
              ownerrezPropertyId: p.ownerrezPropertyId,
              ownerrezIcalUrl: p.ownerrezIcalUrl,
              ownerrezSyncedAt: p.ownerrezSyncedAt?.toISOString() ?? null,
              ownerrezSyncError: p.ownerrezSyncError,
              icalExportUrl: `${apiBase}/api/properties/${p.id}/calendar.ics?token=${token}`,
            };
          })
      );

      return res.status(200).json({
        oauthConfigured,
        oauthRedirectUri: redirectUri,
        webhookUrl: `${apiBase}/api/integrations/ownerrez/webhook`,
        connected: Boolean(user.ownerrezAccessToken),
        connectedAt: user.ownerrezConnectedAt?.toISOString() ?? null,
        ownerrezUserId: user.ownerrezUserId ?? null,
        defaultManagementMode: user.defaultManagementMode ?? "VMP",
        properties: mappedProperties,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. UPDATE HOST ACCOUNT DEFAULT MANAGEMENT MODE (VMP vs OWNERREZ)
// ===========================================================================
router.patch(
  "/preferences",
  requireAuth,
  validate({ body: updatePreferencesSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { defaultManagementMode } = req.body as z.infer<typeof updatePreferencesSchema>;

      await db
        .update(users)
        .set({
          defaultManagementMode,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      return res.status(200).json({ defaultManagementMode });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. START OWNERREZ OAUTH 2.0 CONNECTION
// ===========================================================================
router.get(
  "/oauth/start",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      if (!(await isOwnerRezOAuthConfigured()) || !env.OWNERREZ_CLIENT_ID) {
        return res.status(503).json({
          error:
            "OwnerRez OAuth API keys (OWNERREZ_CLIENT_ID & OWNERREZ_CLIENT_SECRET) are not configured on this server yet. You can still use OwnerRez Mode with 2-way iCal sync right now.",
          code: "OWNERREZ_OAUTH_NOT_CONFIGURED",
        });
      }

      const [redirectUri, stateSecret] = await Promise.all([
        resolveOwnerRezRedirectUri(`${req.protocol}://${req.get("host") ?? "localhost:8080"}`),
        getOwnerRezOAuthStateSecret(),
      ]);
      const state = createSignedOwnerRezState(user.id, stateSecret);
      const authorizeUrl = buildOwnerRezAuthorizeUrl({
        clientId: env.OWNERREZ_CLIENT_ID,
        oauthBaseUrl: env.OWNERREZ_OAUTH_BASE_URL,
        redirectUri,
        state,
      });

      return res.status(200).json({ authorizeUrl });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. OWNERREZ OAUTH 2.0 CALLBACK
// ===========================================================================
router.get(
  "/oauth/callback",
  validate({ query: oauthCallbackQuerySchema }),
  async (req: Request, res: Response) => {
    const frontendBase = env.FRONTEND_URL.replace(/\/+$/, "");
    const q = req.query as unknown as z.infer<typeof oauthCallbackQuerySchema>;

    if (q.error || !q.code || !q.state) {
      return res.redirect(
        `${frontendBase}/dashboard?tab=integrations&ownerrez=error&reason=${encodeURIComponent(
          q.error || "missing_code"
        )}`
      );
    }

    try {
      const stateSecret = await getOwnerRezOAuthStateSecret();
      const verified = verifySignedOwnerRezState(q.state, stateSecret);
      if (!verified.valid) {
        return res.redirect(
          `${frontendBase}/dashboard?tab=integrations&ownerrez=error&reason=${encodeURIComponent(
            verified.error
          )}`
        );
      }

      const redirectUri = await resolveOwnerRezRedirectUri(
        `${req.protocol}://${req.get("host") ?? "localhost:8080"}`
      );
      const tokens = await exchangeOwnerRezCodeForTokens(q.code, redirectUri);

      await db
        .update(users)
        .set({
          ownerrezUserId: tokens.ownerrezUserId,
          ownerrezAccessToken: tokens.accessToken,
          ownerrezRefreshToken: tokens.refreshToken,
          ownerrezTokenExpiresAt: tokens.expiresAt,
          ownerrezConnectedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, verified.userId));

      return res.redirect(`${frontendBase}/dashboard?tab=integrations&ownerrez=connected`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "oauth_exchange_failed";
      return res.redirect(
        `${frontendBase}/dashboard?tab=integrations&ownerrez=error&reason=${encodeURIComponent(
          reason
        )}`
      );
    }
  }
);

// ===========================================================================
// 5. DISCONNECT OWNERREZ OAUTH ACCOUNT
// ===========================================================================
router.post(
  "/disconnect",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      await db
        .update(users)
        .set({
          ownerrezUserId: null,
          ownerrezAccessToken: null,
          ownerrezRefreshToken: null,
          ownerrezTokenExpiresAt: null,
          ownerrezConnectedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      return res.status(200).json({ disconnected: true });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 6. LIST CONNECTED OWNERREZ PROPERTIES (OAUTH)
// ===========================================================================
router.get(
  "/properties",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const remoteProperties = await fetchOwnerRezPropertiesForHost(user.id);
      return res.status(200).json({ properties: remoteProperties });
    } catch (err) {
      if (err instanceof Error && err.message.includes("not connected")) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 7. CONFIGURE PER-PROPERTY MANAGEMENT MODE & OWNERREZ LINK / ICAL
// ===========================================================================
router.patch(
  "/properties/:propertyId",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: updatePropertyOwnerRezSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof updatePropertyOwnerRezSchema>;

      const [owned] = await db
        .select({ id: properties.id, hostId: properties.hostId })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized." });
      }

      const icalCheck = validateOwnerRezIcalUrl(
        body.ownerrezIcalUrl,
        isMockCalendarSimulatorEnabled()
      );
      if (!icalCheck.valid) {
        return res.status(400).json({ error: icalCheck.error });
      }

      const [updated] = await db
        .update(properties)
        .set({
          managementMode: body.managementMode,
          ...(body.ownerrezPropertyId !== undefined
            ? { ownerrezPropertyId: body.ownerrezPropertyId || null }
            : {}),
          ...(body.ownerrezIcalUrl !== undefined
            ? { ownerrezIcalUrl: icalCheck.normalized }
            : {}),
          ownerrezSyncError: null,
          updatedAt: new Date(),
        })
        .where(eq(properties.id, owned.id))
        .returning({
          id: properties.id,
          managementMode: properties.managementMode,
          ownerrezPropertyId: properties.ownerrezPropertyId,
          ownerrezIcalUrl: properties.ownerrezIcalUrl,
          ownerrezSyncedAt: properties.ownerrezSyncedAt,
          ownerrezSyncError: properties.ownerrezSyncError,
        });

      let syncResult = null;
      if (
        updated &&
        updated.managementMode === "OWNERREZ" &&
        (updated.ownerrezPropertyId || updated.ownerrezIcalUrl)
      ) {
        try {
          syncResult = await syncOwnerRezPropertyCalendar(updated.id);
        } catch (syncErr) {
          // Keep saved configuration and surface the sync warning cleanly
          syncResult = {
            propertyId: updated.id,
            mode: "NONE" as const,
            blocksImported: 0,
            syncedAt: new Date().toISOString(),
            warnings: [syncErr instanceof Error ? syncErr.message : "Initial sync failed."],
          };
        }
      }

      return res.status(200).json({
        property: updated,
        sync: syncResult,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 6b. 1-CLICK IMPORT OWNERREZ PROPERTY AS DRAFT LISTING
// ===========================================================================
const remoteIdParamSchema = z.object({
  remoteId: z.string().trim().min(1).max(64),
});

router.post(
  "/properties/:remoteId/import",
  requireAuth,
  validate({ params: remoteIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { remoteId } = req.params as z.infer<typeof remoteIdParamSchema>;
      const imported = await importOwnerRezPropertyAsDraft(user.id, remoteId);
      return res.status(201).json({ imported });
    } catch (err) {
      if (
        err &&
        typeof err === "object" &&
        "statusCode" in err &&
        (err as { statusCode?: number }).statusCode === 409
      ) {
        return res.status(409).json({
          error: err instanceof Error ? err.message : "Property already imported.",
        });
      }
      if (err instanceof Error && err.message.includes("Connect your OwnerRez")) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 8. MANUAL SYNC NOW FOR AN OWNERREZ-LINKED PROPERTY (CALENDAR + RATES)
// ===========================================================================
router.post(
  "/properties/:propertyId/sync",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [owned] = await db
        .select({ id: properties.id, ownerrezPropertyId: properties.ownerrezPropertyId })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized." });
      }

      const result = await syncOwnerRezPropertyCalendar(owned.id);
      const rateSync = owned.ownerrezPropertyId
        ? await syncOwnerRezPropertyRates(owned.id).catch(() => null)
        : null;
      return res.status(200).json({ sync: result, rateSync });
    } catch (err) {
      if (err instanceof Error) {
        return res.status(422).json({ error: err.message });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 9. REAL-TIME OWNERREZ WEBHOOK RECEIVER (BOOKINGS / BLOCKS / PROPERTIES)
// ===========================================================================
router.post("/webhook", async (req: Request, res: Response) => {
  const providedSecret =
    (typeof req.headers["x-ownerrez-webhook-secret"] === "string"
      ? req.headers["x-ownerrez-webhook-secret"]
      : undefined) ??
    (typeof req.query.secret === "string" ? req.query.secret : undefined);

  if (!verifyOwnerRezWebhookSecret(providedSecret, env.OWNERREZ_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: "Invalid OwnerRez webhook secret." });
  }

  try {
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const entity = (payload.entity as Record<string, unknown> | undefined) ?? payload;
    const rawPropId =
      entity.property_id ??
      (entity.property as Record<string, unknown> | undefined)?.id ??
      payload.property_id;

    if (rawPropId != null) {
      const matched = await db
        .select({ id: properties.id })
        .from(properties)
        .where(eq(properties.ownerrezPropertyId, String(rawPropId)));

      await Promise.all(
        matched.map((p) =>
          syncOwnerRezPropertyCalendar(p.id).catch((err) => {
            console.warn(
              `[OwnerRez Webhook] Sync failed for property ${p.id}:`,
              err instanceof Error ? err.message : err
            );
          })
        )
      );
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("[OwnerRez Webhook] Error handling webhook:", err);
    return res.status(200).json({ received: true });
  }
});

export default router;
