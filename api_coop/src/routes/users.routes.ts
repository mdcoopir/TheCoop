import { Router, type Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getAuth } from "firebase-admin/auth";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import {
  isAdminImpersonationEnabled,
  requireAuth,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import { isHostPlusMember } from "../services/journal-highlights.service.js";
import {
  MAX_VACATION_EXPERIENCES,
  VALID_EXPERIENCE_SLUGS,
  calculateAgeFromBirthDate,
  recommendDefaultExperiencesForUser,
  resolveEffectiveUserExperiences,
  sanitizeExperienceSlugs,
} from "../services/vacation-experiences.js";
import {
  PRICING_STRATEGIES,
  PRICING_STRATEGY_OPTIONS,
  resolveHostDefaultPricingStrategy,
  sanitizeWeekendDays,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsWeekendRates,
} from "../services/pricing-strategy.service.js";
import { hostDefaultAiPricingProfileSchema } from "../services/ai-pricing-profile.js";
import {
  communicationPreferenceNoteSchema,
  communicationPreferencesSchema,
  sanitizeCommunicationPreferences,
} from "../services/communication-preferences.js";
import {
  buildPg13RejectionPayload,
  verifyImageUrlPg13,
  verifyTextFieldsPg13,
} from "../services/content-moderation.service.js";

const router = Router();

const experienceSlugListSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(
    MAX_VACATION_EXPERIENCES,
    `Select at most ${MAX_VACATION_EXPERIENCES} vacation experiences`
  )
  .refine(
    (items) => items.every((slug) => VALID_EXPERIENCE_SLUGS.has(slug.toLowerCase())),
    "One or more vacation experiences are invalid"
  )
  .transform((items) => sanitizeExperienceSlugs(items));

function serializeUserProfile(user: typeof users.$inferSelect) {
  const computedAge = user.birthDate
    ? calculateAgeFromBirthDate(user.birthDate)
    : user.age;
  const effective = resolveEffectiveUserExperiences({
    age: computedAge,
    city: user.city,
    stateProvince: user.stateProvince,
    postalCode: user.postalCode,
    vacationExperiences: user.vacationExperiences,
  });
  const recommended = recommendDefaultExperiencesForUser({
    age: computedAge,
    city: user.city,
    stateProvince: user.stateProvince,
    postalCode: user.postalCode,
  });

  const memberships = evaluateUserMemberships(user);

  return {
    id: user.id,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    emailVerifiedAt: user.emailVerifiedAt,
    phoneNumber: user.phoneNumber,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    phoneVerifiedAt: user.phoneVerifiedAt,
    role: user.role,
    canImpersonateUsers: Boolean(user.canImpersonateUsers),
    tier: memberships.hasAnyPlus ? "PREMIUM" : user.tier,
    premiumExpiresAt: user.premiumExpiresAt,
    hasGuestPlus: memberships.hasGuestPlus,
    guestPlusExpiresAt: user.guestPlusExpiresAt ?? null,
    hasHostPlus: memberships.hasHostPlus,
    hostPlusExpiresAt: user.hostPlusExpiresAt ?? null,
    hasAdFree: memberships.hasAdFree,
    adFreeExpiresAt: user.adFreeExpiresAt ?? null,
    hasAnyPlus: memberships.hasAnyPlus,
    hasAnySubscription: memberships.hasAnySubscription,
    stripeConnectOnboarded: Boolean(user.stripeConnectAccountId),
    firstName: user.firstName,
    lastName: user.lastName,
    addressLine1: user.addressLine1,
    addressLine2: user.addressLine2,
    city: user.city,
    stateProvince: user.stateProvince,
    postalCode: user.postalCode,
    countryCode: user.countryCode,
    birthDate: user.birthDate ?? null,
    age: computedAge,
    vacationExperiences: user.vacationExperiences ?? null,
    effectiveVacationExperiences: effective,
    recommendedVacationExperiences: recommended,
    defaultPricingStrategy: user.defaultPricingStrategy
      ? resolveHostDefaultPricingStrategy(user.defaultPricingStrategy)
      : null,
    defaultCancellationPolicy: user.defaultCancellationPolicy ?? null,
    avatarUrl: user.avatarUrl,
    emailNotificationsEnabled: user.emailNotificationsEnabled ?? true,
    smsNotificationsEnabled: user.smsNotificationsEnabled ?? true,
    communicationPreferences: sanitizeCommunicationPreferences(user.communicationPreferences),
    communicationPreferenceNote: user.communicationPreferenceNote ?? null,
    defaultManagementMode: user.defaultManagementMode ?? "VMP",
    ownerrezConnected: Boolean(user.ownerrezAccessToken),
  };
}

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const birthDateFieldSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Birth date must use YYYY-MM-DD format")
  .refine((val) => {
    const age = calculateAgeFromBirthDate(val);
    return age !== null && age >= 18 && age <= 120;
  }, "You must be at least 18 years old (and under 120)")
  .nullable()
  .optional();

const syncUserSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  role: z.enum(["GUEST", "HOST", "BOTH"]).default("GUEST"),
  avatarUrl: z.string().url().optional(),
  addressLine1: z.string().max(255).nullable().optional(),
  addressLine2: z.string().max(255).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  stateProvince: z.string().max(100).nullable().optional(),
  postalCode: z.string().max(20).nullable().optional(),
  countryCode: z.string().length(2).toUpperCase().nullable().optional(),
  birthDate: birthDateFieldSchema,
  age: z.number().int().min(18).max(120).nullable().optional(),
  vacationExperiences: experienceSlugListSchema.nullable().optional(),
  emailNotificationsEnabled: z.boolean().optional(),
  smsNotificationsEnabled: z.boolean().optional(),
  communicationPreferences: communicationPreferencesSchema.nullable().optional(),
  communicationPreferenceNote: communicationPreferenceNoteSchema,
});

const updateProfileSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  avatarUrl: z.string().url().nullable().optional(),
  role: z.enum(["GUEST", "HOST", "BOTH"]).optional(),
  addressLine1: z.string().max(255).nullable().optional(),
  addressLine2: z.string().max(255).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  stateProvince: z.string().max(100).nullable().optional(),
  postalCode: z.string().max(20).nullable().optional(),
  countryCode: z.string().length(2).toUpperCase().nullable().optional(),
  birthDate: birthDateFieldSchema,
  age: z.number().int().min(18).max(120).nullable().optional(),
  vacationExperiences: experienceSlugListSchema.nullable().optional(),
  emailNotificationsEnabled: z.boolean().optional(),
  smsNotificationsEnabled: z.boolean().optional(),
  communicationPreferences: communicationPreferencesSchema.nullable().optional(),
  communicationPreferenceNote: communicationPreferenceNoteSchema,
  defaultManagementMode: z.enum(["VMP", "OWNERREZ"]).optional(),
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

    const actor = req.actorUser ?? user;
    return res.status(200).json({
      user: serializeUserProfile(user),
      impersonationEnabled: Boolean(isAdminImpersonationEnabled() && actor.canImpersonateUsers),
      impersonation:
        req.isImpersonating && req.actorUser
          ? {
              active: true,
              actor: {
                id: req.actorUser.id,
                email: req.actorUser.email,
                firstName: req.actorUser.firstName,
                lastName: req.actorUser.lastName,
              },
            }
          : null,
    });
  }
);

// ===========================================================================
// 2. ONBOARD & SYNC PROFILE & ID VERIFICATION FROM GCP IDENTITY PLATFORM
// ===========================================================================
// Call this right after sign-up, email link confirmation, or SMS OTP verification
// on the SolidStart client (after calling user.getIdToken(true) to refresh claims)
router.post(
  "/sync",
  requireAuth,
  validate({ body: syncUserSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      if (req.isImpersonating) {
        return res.status(403).json({
          error:
            "Cannot sync sign-in email or phone credentials while impersonating another user.",
        });
      }
      const authClaims = req.auth;
      if (!authClaims) {
        return res.status(401).json({ error: "Missing identity claims" });
      }

      // Fetch fresh user record directly from GCP Identity Platform when permitted;
      // fall back to the cryptographically verified Firebase ID token claims if
      // cross-project Admin lookup is unavailable.
      let email = authClaims.email;
      let phoneNumber = authClaims.phoneNumber;
      let emailVerified = authClaims.emailVerified;
      let gcpPhotoUrl: string | null = null;
      let gcpUid = authClaims.uid;

      try {
        const gcpUser = await getAuth().getUser(authClaims.uid);
        gcpUid = gcpUser.uid;
        email = gcpUser.email ?? email;
        phoneNumber = gcpUser.phoneNumber ?? phoneNumber;
        emailVerified = gcpUser.emailVerified || emailVerified;
        gcpPhotoUrl = gcpUser.photoURL ?? null;
      } catch (lookupErr) {
        console.warn(
          "Identity Platform getUser lookup failed; falling back to verified ID token claims:",
          lookupErr instanceof Error ? lookupErr.message : lookupErr
        );
      }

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
      const emailVerifiedAt = emailVerified ? now : null;
      // GCP Identity Platform only populates phoneNumber after SMS OTP verification succeeds
      const phoneVerifiedAt = phoneNumber ? now : null;

      const body = req.body as z.infer<typeof syncUserSchema>;
      const existing = req.currentUser;

      const resolvedBirthDate =
        body.birthDate !== undefined ? body.birthDate : existing?.birthDate ?? null;
      const resolvedAge =
        body.birthDate !== undefined
          ? body.birthDate
            ? calculateAgeFromBirthDate(body.birthDate)
            : null
          : body.age !== undefined
          ? body.age
          : existing?.age ?? null;

      if (existing) {
        const [updated] = await db
          .update(users)
          .set({
            email,
            emailVerifiedAt:
              existing.email === email
                ? existing.emailVerifiedAt ?? emailVerifiedAt
                : emailVerifiedAt,
            phoneNumber,
            phoneVerifiedAt:
              existing.phoneNumber === phoneNumber
                ? existing.phoneVerifiedAt ?? phoneVerifiedAt
                : phoneVerifiedAt,
            firstName: body.firstName,
            lastName: body.lastName,
            role: existing.role === "ADMIN" ? "ADMIN" : body.role,
            addressLine1:
              body.addressLine1 !== undefined ? body.addressLine1 : existing.addressLine1,
            addressLine2:
              body.addressLine2 !== undefined ? body.addressLine2 : existing.addressLine2,
            city: body.city !== undefined ? body.city : existing.city,
            stateProvince:
              body.stateProvince !== undefined ? body.stateProvince : existing.stateProvince,
            postalCode: body.postalCode !== undefined ? body.postalCode : existing.postalCode,
            countryCode: body.countryCode !== undefined ? body.countryCode : existing.countryCode,
            birthDate: resolvedBirthDate,
            age: resolvedAge,
            vacationExperiences:
              body.vacationExperiences !== undefined
                ? body.vacationExperiences && body.vacationExperiences.length > 0
                  ? body.vacationExperiences
                  : null
                : existing.vacationExperiences,
            avatarUrl: body.avatarUrl ?? existing.avatarUrl,
            ...(body.emailNotificationsEnabled !== undefined
              ? { emailNotificationsEnabled: body.emailNotificationsEnabled }
              : {}),
            ...(body.smsNotificationsEnabled !== undefined
              ? { smsNotificationsEnabled: body.smsNotificationsEnabled }
              : {}),
            ...(body.communicationPreferences !== undefined
              ? {
                  communicationPreferences:
                    body.communicationPreferences && body.communicationPreferences.length > 0
                      ? body.communicationPreferences
                      : null,
                }
              : {}),
            ...(body.communicationPreferenceNote !== undefined
              ? { communicationPreferenceNote: body.communicationPreferenceNote }
              : {}),
            updatedAt: now,
          })
          .where(eq(users.id, existing.id))
          .returning();

        if (!updated) {
          throw new Error("Failed to update user profile");
        }

        return res.status(200).json({ user: serializeUserProfile(updated) });
      }

      const [created] = await db
        .insert(users)
        .values({
          authUid: gcpUid,
          email,
          emailVerifiedAt,
          phoneNumber,
          phoneVerifiedAt,
          role: body.role,
          tier: "FREE",
          firstName: body.firstName,
          lastName: body.lastName,
          addressLine1: body.addressLine1 ?? null,
          addressLine2: body.addressLine2 ?? null,
          city: body.city ?? null,
          stateProvince: body.stateProvince ?? null,
          postalCode: body.postalCode ?? null,
          countryCode: body.countryCode ?? null,
          birthDate: resolvedBirthDate,
          age: resolvedAge,
          vacationExperiences:
            body.vacationExperiences && body.vacationExperiences.length > 0
              ? body.vacationExperiences
              : null,
          communicationPreferences:
            body.communicationPreferences && body.communicationPreferences.length > 0
              ? body.communicationPreferences
              : null,
          communicationPreferenceNote: body.communicationPreferenceNote ?? null,
          avatarUrl: body.avatarUrl ?? gcpPhotoUrl ?? null,
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create user profile");
      }

      return res.status(201).json({ user: serializeUserProfile(created) });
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

      const profileTextCheck = await verifyTextFieldsPg13(
        [
          { label: "First Name", value: body.firstName },
          { label: "Last Name", value: body.lastName },
          { label: "Communication Note", value: body.communicationPreferenceNote },
        ],
        { context: "profile" }
      );
      if (!profileTextCheck.allowed) {
        return res
          .status(422)
          .json(buildPg13RejectionPayload("profile", profileTextCheck));
      }

      if (body.avatarUrl && body.avatarUrl !== user.avatarUrl) {
        const avatarCheck = await verifyImageUrlPg13({
          imageUrl: body.avatarUrl,
          context: "profile photo",
        });
        if (!avatarCheck.allowed) {
          return res
            .status(422)
            .json(buildPg13RejectionPayload("profile photo", avatarCheck));
        }
      }

      const [updated] = await db
        .update(users)
        .set({
          ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
          ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
          ...(body.addressLine1 !== undefined ? { addressLine1: body.addressLine1 } : {}),
          ...(body.addressLine2 !== undefined ? { addressLine2: body.addressLine2 } : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.stateProvince !== undefined ? { stateProvince: body.stateProvince } : {}),
          ...(body.postalCode !== undefined ? { postalCode: body.postalCode } : {}),
          ...(body.countryCode !== undefined ? { countryCode: body.countryCode } : {}),
          ...(body.birthDate !== undefined
            ? {
                birthDate: body.birthDate,
                age: body.birthDate ? calculateAgeFromBirthDate(body.birthDate) : null,
              }
            : body.age !== undefined
            ? { age: body.age }
            : {}),
          ...(body.vacationExperiences !== undefined
            ? {
                vacationExperiences:
                  body.vacationExperiences && body.vacationExperiences.length > 0
                    ? body.vacationExperiences
                    : null,
              }
            : {}),
          ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
          ...(body.emailNotificationsEnabled !== undefined
            ? { emailNotificationsEnabled: body.emailNotificationsEnabled }
            : {}),
          ...(body.smsNotificationsEnabled !== undefined
            ? { smsNotificationsEnabled: body.smsNotificationsEnabled }
            : {}),
          ...(body.defaultManagementMode !== undefined
            ? { defaultManagementMode: body.defaultManagementMode }
            : {}),
          ...(body.communicationPreferences !== undefined
            ? {
                communicationPreferences:
                  body.communicationPreferences && body.communicationPreferences.length > 0
                    ? body.communicationPreferences
                    : null,
              }
            : {}),
          ...(body.communicationPreferenceNote !== undefined
            ? { communicationPreferenceNote: body.communicationPreferenceNote }
            : {}),
          ...(body.role !== undefined && user.role !== "ADMIN" ? { role: body.role } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning();

      if (!updated) {
        throw new Error("Failed to update user profile");
      }

      return res.status(200).json({ user: serializeUserProfile(updated) });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. HOST DEFAULT PRICING STRATEGY (ACCOUNT-WIDE DEFAULT FOR NEW LISTINGS)
// ===========================================================================
const updateHostDefaultPricingSchema = z
  .object({
    pricingStrategy: z.enum(PRICING_STRATEGIES),
    weekendPremiumPercent: z.number().int().min(0).max(200).default(20),
    weekendDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([5, 6]),
    weeklyDiscountPercent: z.number().int().min(0).max(75).default(0),
    monthlyDiscountPercent: z.number().int().min(0).max(80).default(0),
    minNights: z.number().int().min(1).max(365).default(1),
    maxNights: z.number().int().min(1).max(365).default(30),
    aiPriceAdjustmentType: z.enum(["DOLLARS", "PERCENT"]).default("DOLLARS"),
    aiPriceAdjustmentValue: z.number().int().min(-500_000).max(500_000).default(0),
    aiPricingProfileDefaults: hostDefaultAiPricingProfileSchema.optional(),
  })
  .refine((d) => d.maxNights >= d.minNights, {
    message: "Maximum nights must be greater than or equal to minimum nights",
    path: ["maxNights"],
  });

router.get(
  "/me/default-pricing-strategy",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser;
    if (!user) {
      return res.status(404).json({ error: "User profile not found" });
    }

    return res.status(200).json({
      hasCustomDefault: Boolean(user.defaultPricingStrategy),
      defaultPricingStrategy: resolveHostDefaultPricingStrategy(user.defaultPricingStrategy),
      strategies: PRICING_STRATEGY_OPTIONS,
    });
  }
);

router.put(
  "/me/default-pricing-strategy",
  requireAuth,
  validate({ body: updateHostDefaultPricingSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) {
        return res.status(404).json({ error: "User profile not found" });
      }

      const body = req.body as z.infer<typeof updateHostDefaultPricingSchema>;
      if (
        (body.pricingStrategy === "AI_DYNAMIC" || Boolean(body.aiPricingProfileDefaults)) &&
        !isHostPlusMember(user)
      ) {
        return res.status(403).json({
          error:
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Smart Pricing Agent.",
          code: "HOST_PLUS_REQUIRED",
          requiredPlan: "HOST_PLUS",
          upgradeUrl: "/account/subscription?plan=host_plus",
        });
      }

      const nextDefault = {
        pricingStrategy: body.pricingStrategy,
        weekendPremiumPercent: strategySupportsWeekendRates(body.pricingStrategy)
          ? body.weekendPremiumPercent
          : 0,
        weekendDays: sanitizeWeekendDays(body.weekendDays),
        weeklyDiscountPercent: strategySupportsLengthOfStayDiscounts(body.pricingStrategy)
          ? body.weeklyDiscountPercent
          : 0,
        monthlyDiscountPercent: strategySupportsLengthOfStayDiscounts(body.pricingStrategy)
          ? body.monthlyDiscountPercent
          : 0,
        minNights: body.minNights,
        maxNights: body.maxNights,
        aiPriceAdjustmentType: body.aiPriceAdjustmentType,
        aiPriceAdjustmentValue:
          body.aiPriceAdjustmentType === "PERCENT"
            ? Math.max(-90, Math.min(200, body.aiPriceAdjustmentValue))
            : body.aiPriceAdjustmentValue,
        ...(body.aiPricingProfileDefaults
          ? { aiPricingProfileDefaults: body.aiPricingProfileDefaults }
          : {}),
      };

      const [updated] = await db
        .update(users)
        .set({
          defaultPricingStrategy: nextDefault,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning({ defaultPricingStrategy: users.defaultPricingStrategy });

      if (!updated) {
        return res.status(404).json({ error: "User profile not found" });
      }

      return res.status(200).json({
        hasCustomDefault: true,
        defaultPricingStrategy: resolveHostDefaultPricingStrategy(updated.defaultPricingStrategy),
        strategies: PRICING_STRATEGY_OPTIONS,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. HOST DEFAULT CANCELLATION POLICY (ACCOUNT-WIDE DEFAULT FOR NEW LISTINGS)
// ===========================================================================
const updateHostDefaultCancellationPolicySchema = z.object({
  cancellationPolicy: z.enum(["FLEXIBLE", "MODERATE", "STRICT"]),
});

router.get(
  "/me/default-cancellation-policy",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser;
    if (!user) {
      return res.status(404).json({ error: "User profile not found" });
    }

    return res.status(200).json({
      hasCustomDefault: Boolean(user.defaultCancellationPolicy),
      defaultCancellationPolicy: user.defaultCancellationPolicy ?? "MODERATE",
    });
  }
);

router.put(
  "/me/default-cancellation-policy",
  requireAuth,
  validate({ body: updateHostDefaultCancellationPolicySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) {
        return res.status(404).json({ error: "User profile not found" });
      }

      const { cancellationPolicy } = req.body as z.infer<
        typeof updateHostDefaultCancellationPolicySchema
      >;

      const [updated] = await db
        .update(users)
        .set({
          defaultCancellationPolicy: cancellationPolicy,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning({ defaultCancellationPolicy: users.defaultCancellationPolicy });

      if (!updated) {
        return res.status(404).json({ error: "User profile not found" });
      }

      return res.status(200).json({
        hasCustomDefault: true,
        defaultCancellationPolicy: updated.defaultCancellationPolicy ?? cancellationPolicy,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;