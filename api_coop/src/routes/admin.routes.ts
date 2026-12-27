import { Router, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  adCampaigns,
  aiKnowledgeDocs,
  bookings,
  cancellationPolicySettings,
  platformPricing,
  properties,
  propertyTaxRules,
  systemMessages,
  userFeeDiscounts,
  userGroupMembers,
  userGroups,
  users,
} from "../db/schema.js";
import {
  buildAdmin1099Csv,
  buildAdminFinanceCsv,
  buildAdminFinanceSummary,
  buildAdminMonthlyFinanceCsv,
  buildAdminTaxJurisdictionCsv,
  buildAdminTaxSummary,
  buildAdminTreasuryCsv,
  type AdminFinanceBookingInput,
} from "../services/admin-finance.service.js";
import { normalizeDiscountEmail } from "../services/user-pricing.service.js";
import {
  evaluateOverlapWarningForCandidate,
  evaluateScheduleOverlapWarning,
  formatSystemMessageDto,
  pickActiveSystemMessages,
} from "../services/system-messages.service.js";
import {
  mapCancellationPolicySettings,
  type CancellationPolicySettings,
} from "../services/cancellation-policies.service.js";
import { generateDocumentEmbedding } from "../lib/vertex.js";
import {
  isAdminImpersonationEnabled,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// All routes in this router require ADMIN role
router.use(requireAuth, requireRole(["ADMIN"]));

const moderateCampaignSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});

const upsertKnowledgeDocSchema = z.object({
  category: z.enum([
    "HOST_GUIDE",
    "GUEST_FAQ",
    "POLICIES",
    "VERIFICATION",
    "BILLING_ADS",
  ]),
  title: z.string().min(3).max(200),
  content: z.string().min(20).max(15000),
});

const updatePricingSchema = z.object({
  bookingServiceFeeBasisPoints: z.number().int().min(0).max(10_000),
  premiumMonthlyPriceCents: z.number().int().min(1).max(99_999_999),
  premiumAnnualPriceCents: z.number().int().min(1).max(99_999_999),
  hostPlusMonthlyPriceCents: z.number().int().min(1).max(99_999_999).default(999),
  hostPlusAnnualPriceCents: z.number().int().min(1).max(99_999_999).default(9900),
  adFreeMonthlyPriceCents: z.number().int().min(1).max(99_999_999).default(299),
  adFreeAnnualPriceCents: z.number().int().min(1).max(99_999_999).default(2499),
  guestPlusBookingFeeDiscountPercent: z.number().int().min(0).max(100).default(20),
  guestPlusAdDiscountPercent: z.number().int().min(0).max(100).default(10),
  guestPlusFeaturedDiscountPercent: z.number().int().min(0).max(100).default(0),
  hostPlusBookingFeeDiscountPercent: z.number().int().min(0).max(100).default(0),
  hostPlusFeaturedDiscountPercent: z.number().int().min(0).max(100).default(10),
  hostPlusAdDiscountPercent: z.number().int().min(0).max(100).default(10),
  adHomeHeroDailyPriceCents: z.number().int().min(1).max(99_999_999),
  adSearchTopDailyPriceCents: z.number().int().min(1).max(99_999_999),
  adListingSidebarDailyPriceCents: z.number().int().min(1).max(99_999_999),
  featuredPropertyMonthlyPriceCents: z.number().int().min(1).max(99_999_999).default(1900),
});

const cancellationPolicyTermsSchema = z.object({
  fullRefundHoursBeforeCheckIn: z.number().int().min(1).max(8760),
  partialRefundMinimumHoursBeforeCheckIn: z.number().int().min(0).max(8759),
  partialAccommodationRefundPercent: z.number().int().min(0).max(100),
  partialCleaningRefundPercent: z.number().int().min(0).max(100),
  serviceFeeRefundOnFull: z.boolean(),
  bookingGracePeriodHours: z.number().int().min(0).max(168),
  bookingGraceMinimumHoursBeforeCheckIn: z.number().int().min(0).max(8760),
}).superRefine((terms, ctx) => {
  if (terms.partialRefundMinimumHoursBeforeCheckIn >= terms.fullRefundHoursBeforeCheckIn) {
    ctx.addIssue({
      code: "custom",
      path: ["partialRefundMinimumHoursBeforeCheckIn"],
      message: "The partial-refund window must begin before the full-refund cutoff.",
    });
  }
  if (
    (terms.bookingGracePeriodHours === 0) !==
    (terms.bookingGraceMinimumHoursBeforeCheckIn === 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["bookingGracePeriodHours"],
      message: "Set both booking-grace values to zero to disable the grace period.",
    });
  }
});

const cancellationPolicySettingsSchema = z.object({
  FLEXIBLE: cancellationPolicyTermsSchema,
  MODERATE: cancellationPolicyTermsSchema,
  STRICT: cancellationPolicyTermsSchema,
}).superRefine((settings, ctx) => {
  for (const tier of ["FLEXIBLE", "MODERATE"] as const) {
    if (
      settings[tier].bookingGracePeriodHours !== 0 ||
      settings[tier].bookingGraceMinimumHoursBeforeCheckIn !== 0
    ) {
      ctx.addIssue({
        code: "custom",
        path: [tier, "bookingGracePeriodHours"],
        message: "The booking grace period is only available for the Strict policy.",
      });
    }
  }
});

router.get(
  "/cancellation-policies",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const rows = await db.select().from(cancellationPolicySettings);
      return res.status(200).json({ policies: mapCancellationPolicySettings(rows) });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/cancellation-policies",
  validate({ body: cancellationPolicySettingsSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const settings = req.body as CancellationPolicySettings;
      const rows = await db.transaction(async (tx) => {
        const updated = [];
        for (const policyTier of ["FLEXIBLE", "MODERATE", "STRICT"] as const) {
          const [row] = await tx
            .update(cancellationPolicySettings)
            .set({ ...settings[policyTier], updatedAt: new Date() })
            .where(eq(cancellationPolicySettings.policyTier, policyTier))
            .returning();
          if (!row) {
            throw new Error(`Missing ${policyTier} cancellation policy settings`);
          }
          updated.push(row);
        }
        return updated;
      });

      return res.status(200).json({ policies: mapCancellationPolicySettings(rows) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/pricing",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const [pricing] = await db
        .select()
        .from(platformPricing)
        .where(eq(platformPricing.id, "default"))
        .limit(1);

      if (!pricing) {
        throw new Error("Platform pricing has not been configured");
      }

      return res.status(200).json({ pricing });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/pricing",
  validate({ body: updatePricingSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const values = req.body as z.infer<typeof updatePricingSchema>;
      const [pricing] = await db
        .update(platformPricing)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(platformPricing.id, "default"))
        .returning();

      if (!pricing) {
        throw new Error("Platform pricing has not been configured");
      }

      return res.status(200).json({ pricing });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 1. LIST AD CAMPAIGNS AWAITING MODERATION REVIEW
// ===========================================================================
router.get(
  "/ads/pending",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const pending = await db
        .select({
          id: adCampaigns.id,
          placement: adCampaigns.placement,
          title: adCampaigns.title,
          imageUrl: adCampaigns.imageUrl,
          targetUrl: adCampaigns.targetUrl,
          amountPaidCents: adCampaigns.amountPaidCents,
          status: adCampaigns.status,
          createdAt: adCampaigns.createdAt,
          advertiserEmail: users.email,
        })
        .from(adCampaigns)
        .leftJoin(users, eq(adCampaigns.advertiserUserId, users.id))
        .where(eq(adCampaigns.status, "PENDING_REVIEW"))
        .orderBy(desc(adCampaigns.createdAt));

      return res.status(200).json({ campaigns: pending });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. APPROVE OR REJECT A PENDING AD CAMPAIGN
// ===========================================================================
router.patch(
  "/ads/:id/moderate",
  validate({ body: moderateCampaignSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const campaignId = req.params.id;
      if (typeof campaignId !== "string" || !campaignId) {
        return res.status(400).json({ error: "Campaign ID is required" });
      }

      const { decision } = req.body as z.infer<typeof moderateCampaignSchema>;
      const nextStatus = decision === "APPROVE" ? "ACTIVE" : "REJECTED";

      const [updated] = await db
        .update(adCampaigns)
        .set({
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(adCampaigns.id, campaignId))
        .returning({
          id: adCampaigns.id,
          status: adCampaigns.status,
        });

      if (!updated) {
        return res.status(404).json({ error: "Ad campaign not found" });
      }

      return res.status(200).json({ campaign: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. LIST AI KNOWLEDGE BASE DOCUMENTS (ai_knowledge_docs)
// ===========================================================================
router.get(
  "/knowledge-docs",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const docs = await db
        .select({
          id: aiKnowledgeDocs.id,
          category: aiKnowledgeDocs.category,
          title: aiKnowledgeDocs.title,
          content: aiKnowledgeDocs.content,
          updatedAt: aiKnowledgeDocs.updatedAt,
        })
        .from(aiKnowledgeDocs)
        .orderBy(desc(aiKnowledgeDocs.updatedAt));

      return res.status(200).json({ docs });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. SEED / CREATE NEW AI KNOWLEDGE DOC WITH VERTEX AI PGVECTOR EMBEDDING
// ===========================================================================
router.post(
  "/knowledge-docs",
  validate({ body: upsertKnowledgeDocSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const { category, title, content } = req.body as z.infer<
        typeof upsertKnowledgeDocSchema
      >;

      // Generate 768-dimension embedding via Vertex AI text-embedding model
      const embedding = await generateDocumentEmbedding(`${title}\n\n${content}`);

      const [created] = await db
        .insert(aiKnowledgeDocs)
        .values({
          category,
          title,
          content,
          embedding,
          updatedAt: new Date(),
        })
        .returning({
          id: aiKnowledgeDocs.id,
          category: aiKnowledgeDocs.category,
          title: aiKnowledgeDocs.title,
          content: aiKnowledgeDocs.content,
          updatedAt: aiKnowledgeDocs.updatedAt,
        });

      if (!created) {
        throw new Error("Failed to insert AI knowledge document");
      }

      return res.status(201).json({ doc: created });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. DELETE AN AI KNOWLEDGE DOC
// ===========================================================================
router.delete(
  "/knowledge-docs/:id",
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const docId = req.params.id;
      if (typeof docId !== "string" || !docId) {
        return res.status(400).json({ error: "Document ID is required" });
      }

      const [deleted] = await db
        .delete(aiKnowledgeDocs)
        .where(eq(aiKnowledgeDocs.id, docId))
        .returning({ id: aiKnowledgeDocs.id });

      if (!deleted) {
        return res.status(404).json({ error: "Knowledge document not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 6. INDIVIDUAL USER FEE DISCOUNTS (BY EMAIL, 0-100%, ADMIN-ONLY)
// ===========================================================================
const discountPercentField = z.number().int().min(0).max(100);

const upsertUserDiscountSchema = z.object({
  email: z.string().trim().email().max(255),
  bookingServiceFeeDiscountPercent: discountPercentField.default(0),
  premiumMembershipDiscountPercent: discountPercentField.default(0),
  featuredPropertyDiscountPercent: discountPercentField.default(0),
  adCampaignDiscountPercent: discountPercentField.default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});

const createUserGroupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
  bookingServiceFeeDiscountPercent: discountPercentField.default(0),
  premiumMembershipDiscountPercent: discountPercentField.default(0),
  featuredPropertyDiscountPercent: discountPercentField.default(0),
  adCampaignDiscountPercent: discountPercentField.default(0),
  memberEmails: z.array(z.string().trim().email().max(255)).max(500).optional(),
});

const updateUserGroupSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  bookingServiceFeeDiscountPercent: discountPercentField.optional(),
  premiumMembershipDiscountPercent: discountPercentField.optional(),
  featuredPropertyDiscountPercent: discountPercentField.optional(),
  adCampaignDiscountPercent: discountPercentField.optional(),
});

const addGroupMembersSchema = z.object({
  emails: z.array(z.string().trim().email().max(255)).min(1).max(200),
});

router.get(
  "/user-discounts",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const discounts = await db
        .select()
        .from(userFeeDiscounts)
        .orderBy(asc(userFeeDiscounts.email));
      return res.status(200).json({ discounts });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/user-discounts",
  validate({ body: upsertUserDiscountSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = req.body as z.infer<typeof upsertUserDiscountSchema>;
      const normalizedEmail = normalizeDiscountEmail(body.email);

      const [existing] = await db
        .select({ id: userFeeDiscounts.id })
        .from(userFeeDiscounts)
        .where(sql`lower(${userFeeDiscounts.email}) = ${normalizedEmail}`)
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(userFeeDiscounts)
          .set({
            email: normalizedEmail,
            bookingServiceFeeDiscountPercent: body.bookingServiceFeeDiscountPercent,
            premiumMembershipDiscountPercent: body.premiumMembershipDiscountPercent,
            featuredPropertyDiscountPercent: body.featuredPropertyDiscountPercent,
            adCampaignDiscountPercent: body.adCampaignDiscountPercent,
            notes: body.notes ?? null,
            updatedAt: new Date(),
          })
          .where(eq(userFeeDiscounts.id, existing.id))
          .returning();
        return res.status(200).json({ discount: updated });
      }

      const [created] = await db
        .insert(userFeeDiscounts)
        .values({
          email: normalizedEmail,
          bookingServiceFeeDiscountPercent: body.bookingServiceFeeDiscountPercent,
          premiumMembershipDiscountPercent: body.premiumMembershipDiscountPercent,
          featuredPropertyDiscountPercent: body.featuredPropertyDiscountPercent,
          adCampaignDiscountPercent: body.adCampaignDiscountPercent,
          notes: body.notes ?? null,
          updatedAt: new Date(),
        })
        .returning();

      return res.status(200).json({ discount: created });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/user-discounts/:id",
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const discountId = req.params.id;
      if (typeof discountId !== "string" || !discountId) {
        return res.status(400).json({ error: "Discount ID is required" });
      }

      const [deleted] = await db
        .delete(userFeeDiscounts)
        .where(eq(userFeeDiscounts.id, discountId))
        .returning({ id: userFeeDiscounts.id });

      if (!deleted) {
        return res.status(404).json({ error: "User fee discount not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 7. ADMIN-ONLY USER GROUPS & GROUP DISCOUNT RULES
// ===========================================================================
router.get(
  "/user-groups",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const [groups, members] = await Promise.all([
        db.select().from(userGroups).orderBy(asc(userGroups.name)),
        db.select().from(userGroupMembers).orderBy(asc(userGroupMembers.email)),
      ]);

      const membersByGroup = new Map<string, typeof members>();
      for (const member of members) {
        const list = membersByGroup.get(member.groupId) ?? [];
        list.push(member);
        membersByGroup.set(member.groupId, list);
      }

      const hydrated = groups.map((group) => ({
        ...group,
        members: membersByGroup.get(group.id) ?? [],
      }));

      return res.status(200).json({ groups: hydrated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/user-groups",
  validate({ body: createUserGroupSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = req.body as z.infer<typeof createUserGroupSchema>;
      const uniqueEmails = Array.from(
        new Set((body.memberEmails ?? []).map(normalizeDiscountEmail).filter(Boolean))
      );

      const [created] = await db
        .insert(userGroups)
        .values({
          name: body.name,
          description: body.description ?? null,
          bookingServiceFeeDiscountPercent: body.bookingServiceFeeDiscountPercent,
          premiumMembershipDiscountPercent: body.premiumMembershipDiscountPercent,
          featuredPropertyDiscountPercent: body.featuredPropertyDiscountPercent,
          adCampaignDiscountPercent: body.adCampaignDiscountPercent,
          updatedAt: new Date(),
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create user group");
      }

      let insertedMembers: Array<typeof userGroupMembers.$inferSelect> = [];
      if (uniqueEmails.length > 0) {
        insertedMembers = await db
          .insert(userGroupMembers)
          .values(uniqueEmails.map((email) => ({ groupId: created.id, email })))
          .onConflictDoNothing()
          .returning();
      }

      return res.status(201).json({
        group: {
          ...created,
          members: insertedMembers,
        },
      });
    } catch (err) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ error: "A user group with that name already exists." });
      }
      next(err);
    }
  }
);

router.patch(
  "/user-groups/:id",
  validate({ body: updateUserGroupSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const groupId = req.params.id;
      if (typeof groupId !== "string" || !groupId) {
        return res.status(400).json({ error: "Group ID is required" });
      }
      const body = req.body as z.infer<typeof updateUserGroupSchema>;

      const [updated] = await db
        .update(userGroups)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description ?? null } : {}),
          ...(body.bookingServiceFeeDiscountPercent !== undefined
            ? { bookingServiceFeeDiscountPercent: body.bookingServiceFeeDiscountPercent }
            : {}),
          ...(body.premiumMembershipDiscountPercent !== undefined
            ? { premiumMembershipDiscountPercent: body.premiumMembershipDiscountPercent }
            : {}),
          ...(body.featuredPropertyDiscountPercent !== undefined
            ? { featuredPropertyDiscountPercent: body.featuredPropertyDiscountPercent }
            : {}),
          ...(body.adCampaignDiscountPercent !== undefined
            ? { adCampaignDiscountPercent: body.adCampaignDiscountPercent }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(userGroups.id, groupId))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "User group not found" });
      }

      const members = await db
        .select()
        .from(userGroupMembers)
        .where(eq(userGroupMembers.groupId, groupId))
        .orderBy(asc(userGroupMembers.email));

      return res.status(200).json({
        group: {
          ...updated,
          members,
        },
      });
    } catch (err) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ error: "A user group with that name already exists." });
      }
      next(err);
    }
  }
);

router.delete(
  "/user-groups/:id",
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const groupId = req.params.id;
      if (typeof groupId !== "string" || !groupId) {
        return res.status(400).json({ error: "Group ID is required" });
      }

      const [deleted] = await db
        .delete(userGroups)
        .where(eq(userGroups.id, groupId))
        .returning({ id: userGroups.id });

      if (!deleted) {
        return res.status(404).json({ error: "User group not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/user-groups/:id/members",
  validate({ body: addGroupMembersSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const groupId = req.params.id;
      if (typeof groupId !== "string" || !groupId) {
        return res.status(400).json({ error: "Group ID is required" });
      }

      const [group] = await db
        .select({ id: userGroups.id })
        .from(userGroups)
        .where(eq(userGroups.id, groupId))
        .limit(1);

      if (!group) {
        return res.status(404).json({ error: "User group not found" });
      }

      const body = req.body as z.infer<typeof addGroupMembersSchema>;
      const uniqueEmails = Array.from(
        new Set(body.emails.map(normalizeDiscountEmail).filter(Boolean))
      );

      if (uniqueEmails.length > 0) {
        await db
          .insert(userGroupMembers)
          .values(uniqueEmails.map((email) => ({ groupId, email })))
          .onConflictDoNothing();
      }

      const members = await db
        .select()
        .from(userGroupMembers)
        .where(eq(userGroupMembers.groupId, groupId))
        .orderBy(asc(userGroupMembers.email));

      return res.status(200).json({ members });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/user-groups/:id/members/:memberId",
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const groupId = req.params.id;
      const memberId = req.params.memberId;
      if (typeof groupId !== "string" || !groupId || typeof memberId !== "string" || !memberId) {
        return res.status(400).json({ error: "Group ID and member ID are required" });
      }

      const [deleted] = await db
        .delete(userGroupMembers)
        .where(and(eq(userGroupMembers.id, memberId), eq(userGroupMembers.groupId, groupId)))
        .returning({ id: userGroupMembers.id });

      if (!deleted) {
        return res.status(404).json({ error: "Group member not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 8. SYSTEM-WIDE MESSAGES (MULTIPLE SCHEDULED, OVERLAPS ALLOWED WITH >3 WARNING)
// ===========================================================================
const systemMessageBodySchema = z
  .object({
    message: z.string().trim().min(1, "Message is required.").max(500),
    tone: z.enum(["INFO", "SUCCESS", "WARNING", "ALERT", "CELEBRATION"]).default("INFO"),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.startsAt && data.endsAt) {
        return new Date(data.endsAt).getTime() > new Date(data.startsAt).getTime();
      }
      return true;
    },
    {
      message: "End date/time must be after start date/time.",
      path: ["endsAt"],
    }
  );

router.get(
  "/system-messages",
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const rows = await db
        .select()
        .from(systemMessages)
        .orderBy(asc(systemMessages.startsAt), asc(systemMessages.createdAt));

      const now = new Date();
      const activeRows = pickActiveSystemMessages(rows, now);
      const overlapSummary = evaluateScheduleOverlapWarning(rows, now);

      return res.status(200).json({
        messages: rows.map((row) => formatSystemMessageDto(row, now)),
        activeBanners: activeRows.map((row) => formatSystemMessageDto(row, now)),
        maxConcurrent: overlapSummary.maxConcurrent,
        overlapWarning: overlapSummary.warning,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/system-messages",
  validate({ body: systemMessageBodySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = req.body as z.infer<typeof systemMessageBodySchema>;
      const startsAtDate = body.startsAt ? new Date(body.startsAt) : null;
      const endsAtDate = body.endsAt ? new Date(body.endsAt) : null;

      const existingRows = await db.select().from(systemMessages);
      const candidateOverlap = evaluateOverlapWarningForCandidate(
        { startsAt: startsAtDate, endsAt: endsAtDate },
        existingRows
      );

      const [created] = await db
        .insert(systemMessages)
        .values({
          message: body.message,
          tone: body.tone,
          startsAt: startsAtDate,
          endsAt: endsAtDate,
          updatedAt: new Date(),
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create system message");
      }

      const allAfter = [...existingRows, created];
      const now = new Date();
      const activeRows = pickActiveSystemMessages(allAfter, now);
      const scheduleOverlap = evaluateScheduleOverlapWarning(allAfter, now);

      return res.status(201).json({
        message: formatSystemMessageDto(created, now),
        activeBanners: activeRows.map((row) => formatSystemMessageDto(row, now)),
        peakConcurrent: candidateOverlap.peakConcurrent,
        overlapWarning: candidateOverlap.warning ?? scheduleOverlap.warning,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/system-messages/:id",
  validate({ body: systemMessageBodySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const messageId = req.params.id;
      if (typeof messageId !== "string" || !messageId) {
        return res.status(400).json({ error: "System message ID is required" });
      }

      const body = req.body as z.infer<typeof systemMessageBodySchema>;
      const startsAtDate = body.startsAt ? new Date(body.startsAt) : null;
      const endsAtDate = body.endsAt ? new Date(body.endsAt) : null;

      const existingRows = await db.select().from(systemMessages);
      if (!existingRows.some((r) => r.id === messageId)) {
        return res.status(404).json({ error: "System message not found" });
      }

      const candidateOverlap = evaluateOverlapWarningForCandidate(
        { startsAt: startsAtDate, endsAt: endsAtDate },
        existingRows,
        messageId
      );

      const [updated] = await db
        .update(systemMessages)
        .set({
          message: body.message,
          tone: body.tone,
          startsAt: startsAtDate,
          endsAt: endsAtDate,
          updatedAt: new Date(),
        })
        .where(eq(systemMessages.id, messageId))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "System message not found" });
      }

      const allAfter = existingRows.map((r) => (r.id === updated.id ? updated : r));
      const now = new Date();
      const activeRows = pickActiveSystemMessages(allAfter, now);
      const scheduleOverlap = evaluateScheduleOverlapWarning(allAfter, now);

      return res.status(200).json({
        message: formatSystemMessageDto(updated, now),
        activeBanners: activeRows.map((row) => formatSystemMessageDto(row, now)),
        peakConcurrent: candidateOverlap.peakConcurrent,
        overlapWarning: candidateOverlap.warning ?? scheduleOverlap.warning,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/system-messages/:id",
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const messageId = req.params.id;
      if (typeof messageId !== "string" || !messageId) {
        return res.status(400).json({ error: "System message ID is required" });
      }

      const [deleted] = await db
        .delete(systemMessages)
        .where(eq(systemMessages.id, messageId))
        .returning({ id: systemMessages.id });

      if (!deleted) {
        return res.status(404).json({ error: "System message not found" });
      }

      const remaining = await db.select().from(systemMessages);
      const now = new Date();
      const activeRows = pickActiveSystemMessages(remaining, now);
      const scheduleOverlap = evaluateScheduleOverlapWarning(remaining, now);

      return res.status(200).json({
        deletedId: deleted.id,
        activeBanners: activeRows.map((row) => formatSystemMessageDto(row, now)),
        overlapWarning: scheduleOverlap.warning,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 6. ADMIN USER & ROLE MANAGEMENT (Account Role + Impersonate User Role)
// ===========================================================================

const updateUserRolesSchema = z
  .object({
    role: z.enum(["GUEST", "HOST", "BOTH", "ADMIN"]).optional(),
    canImpersonateUsers: z.boolean().optional(),
  })
  .refine(
    (body) => body.role !== undefined || body.canImpersonateUsers !== undefined,
    "Provide at least one role change (role or canImpersonateUsers)"
  );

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
        canImpersonateUsers: users.canImpersonateUsers,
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

    const actorId = req.actorUser?.id ?? req.currentUser?.id;

    return res.status(200).json({
      impersonationEnvironmentEnabled: isAdminImpersonationEnabled(),
      users: rows.map((u) => {
        const memberships = evaluateUserMemberships(u);
        return {
          id: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          role: u.role,
          canImpersonateUsers: Boolean(u.canImpersonateUsers),
          tier: memberships.hasAnyPlus ? "PREMIUM" : u.tier,
          hasGuestPlus: memberships.hasGuestPlus,
          hasHostPlus: memberships.hasHostPlus,
          hasAdFree: memberships.hasAdFree,
          emailVerified: Boolean(u.emailVerifiedAt),
          phoneVerified: Boolean(u.phoneVerifiedAt),
          city: u.city,
          stateProvince: u.stateProvince,
          createdAt: u.createdAt,
          isSelf: u.id === actorId,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/users/:id/roles",
  validate({ body: updateUserRolesSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const targetId = typeof req.params.id === "string" ? req.params.id.trim() : "";
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)
      ) {
        return res.status(400).json({ error: "Invalid user ID" });
      }

      const actor = req.actorUser ?? req.currentUser;
      if (!actor || actor.role !== "ADMIN") {
        return res.status(403).json({ error: "Administrator privileges required" });
      }

      const body = req.body as z.infer<typeof updateUserRolesSchema>;
      if (targetId === actor.id && body.role !== undefined && body.role !== "ADMIN") {
        return res.status(400).json({
          error: "You cannot remove the ADMIN role from your own account.",
        });
      }

      const updates: Partial<typeof users.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.role !== undefined) updates.role = body.role;
      if (body.canImpersonateUsers !== undefined) {
        updates.canImpersonateUsers = body.canImpersonateUsers;
      }

      const [updated] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, targetId))
        .returning({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
          canImpersonateUsers: users.canImpersonateUsers,
        });

      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }

      console.info(
        JSON.stringify({
          event: "ADMIN_USER_ROLES_UPDATED",
          actorId: actor.id,
          actorEmail: actor.email,
          targetUserId: updated.id,
          targetEmail: updated.email,
          role: updated.role,
          canImpersonateUsers: updated.canImpersonateUsers,
          timestamp: new Date().toISOString(),
        })
      );

      return res.status(200).json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 11. PLATFORM FINANCE & TAX / 1099-K REPORTING
// ===========================================================================
const adminFinanceRangeQuerySchema = z.object({
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  report: z
    .enum(["finance", "finance_monthly", "treasury", "tax", "1099"])
    .optional(),
});

function resolveAdminDateRange(query: {
  startDate?: string | undefined;
  endDate?: string | undefined;
}): {
  startDate: string;
  endDate: string;
} {
  const now = new Date();
  const year = now.getUTCFullYear();
  const defaultStart = `${year}-01-01`;
  const defaultEnd = `${year}-12-31`;
  const startDate = query.startDate ?? defaultStart;
  const endDate = query.endDate ?? defaultEnd;
  return startDate <= endDate
    ? { startDate, endDate }
    : { startDate: endDate, endDate: startDate };
}

async function loadAdminFinanceInputs(startDate: string, endDate: string) {
  const [bookingRows, adRows, pricingRows, userRows, propertyRows, taxRuleRows] =
    await Promise.all([
      db
        .select({
          id: bookings.id,
          propertyId: bookings.propertyId,
          propertyTitle: properties.title,
          propertyCity: properties.city,
          propertyState: properties.stateProvince,
          hostId: properties.hostId,
          guestId: bookings.guestId,
          checkIn: sql<string>`lower(${bookings.stayDates})::text`,
          checkOut: sql<string>`upper(${bookings.stayDates})::text`,
          status: bookings.status,
          payoutStatus: bookings.payoutStatus,
          totalAmountCents: bookings.totalAmountCents,
          serviceFeeCents: bookings.serviceFeeCents,
          cleaningFeeSnapshotCents: bookings.cleaningFeeSnapshotCents,
          taxTotalCents: bookings.taxTotalCents,
          taxLineItemsSnapshot: bookings.taxLineItemsSnapshot,
          cancellationPolicySnapshot: bookings.cancellationPolicySnapshot,
          cancellationPolicyTermsSnapshot: bookings.cancellationPolicyTermsSnapshot,
          createdAt: bookings.createdAt,
          payoutAt: bookings.payoutAt,
        })
        .from(bookings)
        .innerJoin(properties, eq(bookings.propertyId, properties.id)),
      db
        .select({
          id: adCampaigns.id,
          title: adCampaigns.title,
          placement: adCampaigns.placement,
          status: adCampaigns.status,
          amountPaidCents: adCampaigns.amountPaidCents,
          createdAt: adCampaigns.createdAt,
        })
        .from(adCampaigns),
      db.select().from(platformPricing).limit(1),
      db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          stateProvince: users.stateProvince,
          stripeConnectAccountId: users.stripeConnectAccountId,
          tier: users.tier,
          premiumExpiresAt: users.premiumExpiresAt,
          guestPlusExpiresAt: users.guestPlusExpiresAt,
          hostPlusExpiresAt: users.hostPlusExpiresAt,
          adFreeExpiresAt: users.adFreeExpiresAt,
        })
        .from(users),
      db
        .select({
          id: properties.id,
          title: properties.title,
          city: properties.city,
          stateProvince: properties.stateProvince,
          hostId: properties.hostId,
          status: properties.status,
          featuredUntil: properties.featuredUntil,
        })
        .from(properties),
      db.select().from(propertyTaxRules),
    ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const propertyMap = new Map(propertyRows.map((p) => [p.id, p]));
  const nowMs = Date.now();
  const pricing = pricingRows[0];

  let guestPlusCount = 0;
  let hostPlusCount = 0;
  let adFreeCount = 0;
  for (const u of userRows) {
    const m = evaluateUserMemberships({
      tier: u.tier,
      premiumExpiresAt: u.premiumExpiresAt,
      guestPlusExpiresAt: u.guestPlusExpiresAt,
      hostPlusExpiresAt: u.hostPlusExpiresAt,
      adFreeExpiresAt: u.adFreeExpiresAt,
    });
    if (m.hasGuestPlus) guestPlusCount += 1;
    if (m.hasHostPlus) hostPlusCount += 1;
    if (m.hasAdFree) adFreeCount += 1;
  }

  const featuredPropertiesCount = propertyRows.filter(
    (p) => p.featuredUntil && p.featuredUntil.getTime() > nowMs
  ).length;

  const estimatedMrrCents =
    guestPlusCount * (pricing?.premiumMonthlyPriceCents ?? 999) +
    hostPlusCount * (pricing?.hostPlusMonthlyPriceCents ?? 999) +
    adFreeCount * (pricing?.adFreeMonthlyPriceCents ?? 299) +
    featuredPropertiesCount * (pricing?.featuredPropertyMonthlyPriceCents ?? 1900);

  const allMappedBookings: AdminFinanceBookingInput[] = bookingRows.map((b) => {
    const host = userMap.get(b.hostId);
    const guest = userMap.get(b.guestId);
    return {
      id: b.id,
      propertyId: b.propertyId,
      propertyTitle: b.propertyTitle,
      propertyCity: b.propertyCity,
      propertyState: b.propertyState,
      hostId: b.hostId,
      hostName: host ? `${host.firstName} ${host.lastName}`.trim() : "Host",
      hostEmail: host?.email ?? "",
      hostState: host?.stateProvince ?? null,
      hostStripeConnectOnboarded: Boolean(host?.stripeConnectAccountId),
      guestName: guest ? `${guest.firstName} ${guest.lastName.slice(0, 1)}.` : "Guest",
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      status: b.status,
      payoutStatus: b.payoutStatus,
      totalAmountCents: b.totalAmountCents,
      serviceFeeCents: b.serviceFeeCents,
      cleaningFeeSnapshotCents: b.cleaningFeeSnapshotCents,
      taxTotalCents: b.taxTotalCents,
      taxLineItemsSnapshot: Array.isArray(b.taxLineItemsSnapshot)
        ? b.taxLineItemsSnapshot
        : [],
      cancellationPolicySnapshot: b.cancellationPolicySnapshot,
      cancellationPolicyTermsSnapshot: b.cancellationPolicyTermsSnapshot,
      createdAt: b.createdAt.toISOString(),
      payoutAt: b.payoutAt ? b.payoutAt.toISOString() : null,
    };
  });

  const rangeStartIso = `${startDate}T00:00:00.000Z`;
  const rangeEndIso = `${endDate}T23:59:59.999Z`;
  const mappedBookings = allMappedBookings.filter(
    (b) => b.checkIn >= startDate && b.checkIn <= endDate
  );
  const allMappedAds = adRows.map((a) => ({
    ...a,
    createdAt: a.createdAt.toISOString(),
  }));
  const mappedAds = allMappedAds.filter(
    (a) => a.createdAt >= rangeStartIso && a.createdAt <= rangeEndIso
  );

  const activeRulePropertyIds = new Set(
    taxRuleRows.filter((r) => r.isActive).map((r) => r.propertyId)
  );

  const taxRulesAudit = taxRuleRows.map((r) => {
    const prop = propertyMap.get(r.propertyId);
    const host = prop ? userMap.get(prop.hostId) : undefined;
    return {
      id: r.id,
      propertyId: r.propertyId,
      propertyTitle: prop?.title ?? "Property",
      propertyCity: prop?.city ?? "",
      propertyState: prop?.stateProvince ?? "",
      hostName: host ? `${host.firstName} ${host.lastName}`.trim() : "Host",
      hostEmail: host?.email ?? "",
      name: r.name,
      taxType: r.taxType,
      rateBasisPoints: r.rateBasisPoints,
      flatAmountCents: r.flatAmountCents,
      appliesToCleaningFee: r.appliesToCleaningFee,
      isActive: r.isActive,
    };
  });

  const propertiesWithoutTaxRules = propertyRows
    .filter((p) => p.status === "ACTIVE" && !activeRulePropertyIds.has(p.id))
    .map((p) => {
      const host = userMap.get(p.hostId);
      return {
        propertyId: p.id,
        propertyTitle: p.title,
        propertyCity: p.city,
        propertyState: p.stateProvince,
        hostName: host ? `${host.firstName} ${host.lastName}`.trim() : "Host",
        hostEmail: host?.email ?? "",
      };
    });

  return {
    bookings: mappedBookings,
    allBookings: allMappedBookings,
    ads: mappedAds,
    allAds: allMappedAds,
    subscriptions: {
      guestPlusCount,
      hostPlusCount,
      adFreeCount,
      featuredPropertiesCount,
      estimatedMrrCents,
    },
    taxRulesAudit,
    propertiesWithoutTaxRules,
  };
}

router.get(
  "/finance",
  validate({ query: adminFinanceRangeQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof adminFinanceRangeQuerySchema>;
      const { startDate, endDate } = resolveAdminDateRange(q);
      const data = await loadAdminFinanceInputs(startDate, endDate);
      const summary = buildAdminFinanceSummary({
        startDate,
        endDate,
        bookings: data.bookings,
        allBookings: data.allBookings,
        ads: data.ads,
        allAds: data.allAds,
        subscriptions: data.subscriptions,
      });
      return res.status(200).json(summary);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/tax",
  validate({ query: adminFinanceRangeQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof adminFinanceRangeQuerySchema>;
      const { startDate, endDate } = resolveAdminDateRange(q);
      const data = await loadAdminFinanceInputs(startDate, endDate);
      const summary = buildAdminTaxSummary({
        startDate,
        endDate,
        bookings: data.bookings,
        taxRulesAudit: data.taxRulesAudit,
        propertiesWithoutTaxRules: data.propertiesWithoutTaxRules,
      });
      return res.status(200).json(summary);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/finance/export.csv",
  validate({ query: adminFinanceRangeQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof adminFinanceRangeQuerySchema>;
      const { startDate, endDate } = resolveAdminDateRange(q);
      const report = q.report ?? "finance";
      const data = await loadAdminFinanceInputs(startDate, endDate);

      let csv = "";
      let filename = `platform-finance-${startDate}-to-${endDate}.csv`;
      if (report === "tax") {
        const tax = buildAdminTaxSummary({
          startDate,
          endDate,
          bookings: data.bookings,
          taxRulesAudit: data.taxRulesAudit,
          propertiesWithoutTaxRules: data.propertiesWithoutTaxRules,
        });
        csv = buildAdminTaxJurisdictionCsv(tax);
        filename = `platform-tax-remittance-${startDate}-to-${endDate}.csv`;
      } else if (report === "1099") {
        const tax = buildAdminTaxSummary({
          startDate,
          endDate,
          bookings: data.bookings,
          taxRulesAudit: data.taxRulesAudit,
          propertiesWithoutTaxRules: data.propertiesWithoutTaxRules,
        });
        csv = buildAdmin1099Csv(tax);
        filename = `host-1099k-summary-${startDate}-to-${endDate}.csv`;
      } else if (report === "finance_monthly") {
        const finance = buildAdminFinanceSummary({
          startDate,
          endDate,
          bookings: data.bookings,
          allBookings: data.allBookings,
          ads: data.ads,
          allAds: data.allAds,
          subscriptions: data.subscriptions,
        });
        csv = buildAdminMonthlyFinanceCsv(finance);
        filename = `platform-finance-monthly-${startDate}-to-${endDate}.csv`;
      } else if (report === "treasury") {
        const finance = buildAdminFinanceSummary({
          startDate,
          endDate,
          bookings: data.bookings,
          allBookings: data.allBookings,
          ads: data.ads,
          allAds: data.allAds,
          subscriptions: data.subscriptions,
        });
        csv = buildAdminTreasuryCsv(finance);
        filename = `platform-treasury-obligations-${startDate}-to-${endDate}.csv`;
      } else {
        const finance = buildAdminFinanceSummary({
          startDate,
          endDate,
          bookings: data.bookings,
          allBookings: data.allBookings,
          ads: data.ads,
          allAds: data.allAds,
          subscriptions: data.subscriptions,
        });
        csv = buildAdminFinanceCsv(finance);
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }
);

export default router;