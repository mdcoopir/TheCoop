import { Router, type Response } from "express";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { adCampaigns, aiKnowledgeDocs, users } from "../db/schema.js";
import { generateDocumentEmbedding } from "../lib/vertex.js";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// All routes in this router require ADMIN role
router.use(requireAuth, requireRole(["ADMIN"]));

const moderateCampaignSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});

const upsertKnowledgeDocSchema = z.object({
  category: z.enum([
    "LANDLORD_GUIDE",
    "TENANT_FAQ",
    "POLICIES",
    "VERIFICATION",
    "BILLING_ADS",
  ]),
  title: z.string().min(3).max(200),
  content: z.string().min(20).max(15000),
});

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

export default router;