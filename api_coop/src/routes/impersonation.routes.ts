import { Router, type Response } from "express";
import { z } from "zod";
import { desc, eq, ilike, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import {
  isAdminImpersonationEnabled,
  requireAuth,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";

const router = Router();

router.use(requireAuth, (req: AuthenticatedRequest, res: Response, next) => {
  if (!isAdminImpersonationEnabled()) {
    return res.status(403).json({
      error: "User impersonation is only available in the Test environment",
      code: "IMPERSONATION_DISABLED",
    });
  }
  const actor = req.actorUser ?? req.currentUser;
  if (!actor || !actor.canImpersonateUsers) {
    return res.status(403).json({
      error: "The Impersonate User role is required for this action",
      code: "IMPERSONATION_FORBIDDEN",
    });
  }
  return next();
});

const startImpersonationSchema = z.object({
  userId: z.string().uuid(),
});

const stopImpersonationSchema = z.object({
  targetUserId: z.string().uuid().optional(),
});

router.get("/users", async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.round(rawLimit)))
      : 50;

    const pattern = rawQ ? `%${rawQ.replace(/[%_\\]/g, "\\$&")}%` : null;

    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        role: users.role,
        tier: users.tier,
        premiumExpiresAt: users.premiumExpiresAt,
        guestPlusExpiresAt: users.guestPlusExpiresAt,
        guestPlusSubscriptionId: users.guestPlusSubscriptionId,
        hostPlusExpiresAt: users.hostPlusExpiresAt,
        hostPlusSubscriptionId: users.hostPlusSubscriptionId,
        adFreeExpiresAt: users.adFreeExpiresAt,
        adFreeSubscriptionId: users.adFreeSubscriptionId,
        emailVerifiedAt: users.emailVerifiedAt,
        phoneVerifiedAt: users.phoneVerifiedAt,
        city: users.city,
        stateProvince: users.stateProvince,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(
        pattern
          ? or(
              ilike(users.email, pattern),
              ilike(users.firstName, pattern),
              ilike(users.lastName, pattern)
            )
          : undefined
      )
      .orderBy(desc(users.createdAt))
      .limit(limit);

    const actorId = (req.actorUser ?? req.currentUser)?.id;

    return res.status(200).json({
      impersonationEnabled: true,
      users: rows
        .filter((u) => u.role !== "ADMIN" && u.id !== actorId)
        .map((u) => {
          const memberships = evaluateUserMemberships(u);
          return {
            id: u.id,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            role: u.role,
            tier: memberships.hasAnyPlus ? "PREMIUM" : u.tier,
            hasGuestPlus: memberships.hasGuestPlus,
            hasHostPlus: memberships.hasHostPlus,
            hasAdFree: memberships.hasAdFree,
            emailVerified: Boolean(u.emailVerifiedAt),
            phoneVerified: Boolean(u.phoneVerifiedAt),
            city: u.city,
            stateProvince: u.stateProvince,
            createdAt: u.createdAt,
          };
        }),
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/start",
  validate({ body: startImpersonationSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const actor = req.actorUser ?? req.currentUser;
      if (!actor) return res.status(401).json({ error: "Not authenticated" });

      const { userId } = req.body as z.infer<typeof startImpersonationSchema>;
      if (userId === actor.id) {
        return res.status(400).json({ error: "You are already signed in as this account" });
      }

      const [target] = await db
        .select({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!target) {
        return res.status(404).json({ error: "Target user not found" });
      }
      if (target.role === "ADMIN") {
        return res.status(403).json({
          error: "Cannot impersonate an administrator account",
        });
      }

      console.info(
        JSON.stringify({
          event: "USER_IMPERSONATION_START",
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetUserId: target.id,
          targetEmail: target.email,
          timestamp: new Date().toISOString(),
        })
      );

      return res.status(200).json({ targetUser: target });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/stop",
  validate({ body: stopImpersonationSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const actor = req.actorUser ?? req.currentUser;
      if (!actor) return res.status(401).json({ error: "Not authenticated" });

      const { targetUserId } = req.body as z.infer<typeof stopImpersonationSchema>;
      console.info(
        JSON.stringify({
          event: "USER_IMPERSONATION_STOP",
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          targetUserId: targetUserId ?? null,
          timestamp: new Date().toISOString(),
        })
      );

      return res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
