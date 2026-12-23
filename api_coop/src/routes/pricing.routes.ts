import { Router, type Response } from "express";
import { eq } from "drizzle-orm";
import { getAuth } from "firebase-admin/auth";
import { db } from "../db/index.js";
import { platformPricing, users } from "../db/schema.js";
import { resolveEffectivePricingForEmail } from "../services/user-pricing.service.js";
import {
  IMPERSONATE_USER_HEADER,
  isAdminImpersonationEnabled,
} from "../middleware/auth.js";

const router = Router();

router.get("/", async (req, res: Response, next) => {
  try {
    const [pricing] = await db
      .select()
      .from(platformPricing)
      .where(eq(platformPricing.id, "default"))
      .limit(1);

    if (!pricing) {
      throw new Error("Platform pricing has not been configured");
    }

    let callerEmail: string | null = null;
    let callerMembershipUser: {
      tier: "FREE" | "PREMIUM";
      premiumExpiresAt: Date | null;
      guestPlusExpiresAt: Date | null;
      guestPlusSubscriptionId: string | null;
      hostPlusExpiresAt: Date | null;
      hostPlusSubscriptionId: string | null;
      adFreeExpiresAt?: Date | null;
      adFreeSubscriptionId?: string | null;
    } | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token) {
        try {
          const decoded = await getAuth().verifyIdToken(token);
          const [actor] = await db
            .select({
              id: users.id,
              role: users.role,
              canImpersonateUsers: users.canImpersonateUsers,
              email: users.email,
              tier: users.tier,
              premiumExpiresAt: users.premiumExpiresAt,
              guestPlusExpiresAt: users.guestPlusExpiresAt,
              guestPlusSubscriptionId: users.guestPlusSubscriptionId,
              hostPlusExpiresAt: users.hostPlusExpiresAt,
              hostPlusSubscriptionId: users.hostPlusSubscriptionId,
              adFreeExpiresAt: users.adFreeExpiresAt,
              adFreeSubscriptionId: users.adFreeSubscriptionId,
            })
            .from(users)
            .where(eq(users.authUid, decoded.uid))
            .limit(1);

          let effectiveUser = actor;
          const rawImp = req.headers[IMPERSONATE_USER_HEADER];
          const targetId = typeof rawImp === "string" ? rawImp.trim() : "";
          if (
            targetId &&
            isAdminImpersonationEnabled() &&
            actor?.canImpersonateUsers &&
            targetId !== actor.id &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              targetId
            )
          ) {
            const [target] = await db
              .select({
                id: users.id,
                role: users.role,
                canImpersonateUsers: users.canImpersonateUsers,
                email: users.email,
                tier: users.tier,
                premiumExpiresAt: users.premiumExpiresAt,
                guestPlusExpiresAt: users.guestPlusExpiresAt,
                guestPlusSubscriptionId: users.guestPlusSubscriptionId,
                hostPlusExpiresAt: users.hostPlusExpiresAt,
                hostPlusSubscriptionId: users.hostPlusSubscriptionId,
                adFreeExpiresAt: users.adFreeExpiresAt,
                adFreeSubscriptionId: users.adFreeSubscriptionId,
              })
              .from(users)
              .where(eq(users.id, targetId))
              .limit(1);
            if (target && target.role !== "ADMIN") {
              effectiveUser = target;
            }
          }

          callerEmail = effectiveUser?.email ?? decoded.email ?? null;
          if (effectiveUser) {
            callerMembershipUser = effectiveUser;
          }
        } catch {
          // Public endpoint: ignore invalid/expired token and serve standard pricing
        }
      }
    }

    const effective = await resolveEffectivePricingForEmail(
      pricing,
      callerEmail,
      db,
      callerMembershipUser
    );
    return res.status(200).json({ pricing: effective });
  } catch (err) {
    next(err);
  }
});

export default router;
