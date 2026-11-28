import { Router, type Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getAuth } from "firebase-admin/auth";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const syncUserSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  role: z.enum(["TENANT", "LANDLORD", "BOTH"]).default("TENANT"),
  avatarUrl: z.string().url().optional(),
});

const updateProfileSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  avatarUrl: z.string().url().nullable().optional(),
  role: z.enum(["TENANT", "LANDLORD", "BOTH"]).optional(),
});

// ===========================================================================
// 1. GET CURRENT USER PROFILE & VERIFICATION STATUS
// ===========================================================================
router.get(
  "/me",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser;
    if (!user) {
      return res.status(404).json({
        error: "User profile not initialized",
        onboardingRequired: true,
      });
    }

    return res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        emailVerifiedAt: user.emailVerifiedAt,
        phoneNumber: user.phoneNumber,
        phoneVerified: Boolean(user.phoneVerifiedAt),
        phoneVerifiedAt: user.phoneVerifiedAt,
        role: user.role,
        tier: user.tier,
        premiumExpiresAt: user.premiumExpiresAt,
        stripeConnectOnboarded: Boolean(user.stripeConnectAccountId),
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
      },
    });
  }
);

// ===========================================================================
// 2. ONBOARD & SYNC IDENTITY VERIFICATION FROM GCP IDENTITY PLATFORM
// ===========================================================================
// Call this right after sign-up, email link confirmation, or SMS OTP verification
// on the SolidStart client (after calling user.getIdToken(true) to refresh claims)
router.post(
  "/sync",
  requireAuth,
  validate({ body: syncUserSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const authClaims = req.auth;
      if (!authClaims) {
        return res.status(401).json({ error: "Missing identity claims" });
      }

      // Fetch fresh user record directly from GCP Identity Platform to guarantee
      // up-to-date emailVerified and phoneNumber status
      const gcpUser = await getAuth().getUser(authClaims.uid);

      const email = gcpUser.email;
      const phoneNumber = gcpUser.phoneNumber;

      if (!email) {
        return res.status(400).json({
          error: "An email address must be linked to your account before syncing",
        });
      }
      if (!phoneNumber) {
        return res.status(400).json({
          error: "A verified SMS phone number must be linked to your account before syncing",
        });
      }

      const now = new Date();
      const emailVerifiedAt = gcpUser.emailVerified ? now : null;
      // GCP Identity Platform only populates gcpUser.phoneNumber after SMS OTP verification succeeds
      const phoneVerifiedAt = phoneNumber ? now : null;

      const body = req.body as z.infer<typeof syncUserSchema>;
      const existing = req.currentUser;

      if (existing) {
        const [updated] = await db
          .update(users)
          .set({
            email,
            emailVerifiedAt: existing.emailVerifiedAt ?? emailVerifiedAt,
            phoneNumber,
            phoneVerifiedAt: existing.phoneVerifiedAt ?? phoneVerifiedAt,
            firstName: body.firstName,
            lastName: body.lastName,
            role: existing.role === "ADMIN" ? "ADMIN" : body.role,
            avatarUrl: body.avatarUrl ?? existing.avatarUrl,
            updatedAt: now,
          })
          .where(eq(users.id, existing.id))
          .returning();

        if (!updated) {
          throw new Error("Failed to update user profile");
        }

        return res.status(200).json({ user: updated });
      }

      const [created] = await db
        .insert(users)
        .values({
          authUid: gcpUser.uid,
          email,
          emailVerifiedAt,
          phoneNumber,
          phoneVerifiedAt,
          role: body.role,
          tier: "FREE",
          firstName: body.firstName,
          lastName: body.lastName,
          avatarUrl: body.avatarUrl ?? gcpUser.photoURL ?? null,
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create user profile");
      }

      return res.status(201).json({ user: created });
    } catch (err: unknown) {
      // PostgreSQL 23505: unique_violation if email or phone number is already claimed
      if (typeof err === "object" && err !== null && "code" in err && err.code === "23505") {
        return res.status(409).json({
          error: "That email address or phone number is already associated with another account",
        });
      }
      next(err);
    }
  }
);

// ===========================================================================
// 3. UPDATE USER PROFILE DETAILS
// ===========================================================================
router.patch(
  "/me",
  requireAuth,
  validate({ body: updateProfileSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) {
        return res.status(404).json({ error: "User profile not found" });
      }

      const body = req.body as z.infer<typeof updateProfileSchema>;

      const [updated] = await db
        .update(users)
        .set({
          ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
          ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
          ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
          ...(body.role !== undefined && user.role !== "ADMIN" ? { role: body.role } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning();

      if (!updated) {
        throw new Error("Failed to update user profile");
      }

      return res.status(200).json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;