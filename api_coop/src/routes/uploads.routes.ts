import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { properties, propertyPhotos } from "../db/schema.js";
import {
  mediaBucket,
  extensionFromContentType,
  buildPublicCdnUrl,
} from "../lib/storage.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const createSignedUrlSchema = z
  .object({
    category: z.enum(["PROPERTY_PHOTO", "AD_BANNER"]),
    contentType: z.enum(ALLOWED_IMAGE_TYPES),
    propertyId: z.string().uuid().optional(),
  })
  .refine(
    (data) => data.category !== "PROPERTY_PHOTO" || Boolean(data.propertyId),
    {
      message: "propertyId is required when uploading a PROPERTY_PHOTO",
      path: ["propertyId"],
    }
  );

const attachPropertyPhotoSchema = z.object({
  propertyId: z.string().uuid(),
  storageUrl: z.string().url(),
  caption: z.string().max(255).optional(),
  displayOrder: z.number().int().min(0).max(100).default(0),
  isCover: z.boolean().default(false),
});

const deletePhotoParamsSchema = z.object({
  propertyId: z.string().uuid(),
  photoId: z.string().uuid(),
});

// ===========================================================================
// 1. GENERATE V4 SIGNED PUT URL FOR DIRECT CLIENT UPLOAD TO GCS
// ===========================================================================
router.post(
  "/signed-url",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: createSignedUrlSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { category, contentType, propertyId } = req.body as z.infer<
        typeof createSignedUrlSchema
      >;

      let objectPath: string;
      const ext = extensionFromContentType(contentType);
      const fileId = randomUUID();

      if (category === "PROPERTY_PHOTO") {
        // Ensure the landlord owns the target property before issuing an upload URL
        const [owned] = await db
          .select({ id: properties.id })
          .from(properties)
          .where(
            and(
              eq(properties.id, propertyId!),
              eq(properties.landlordId, user.id)
            )
          )
          .limit(1);

        if (!owned) {
          return res.status(404).json({ error: "Property not found or unauthorized" });
        }

        objectPath = `properties/${owned.id}/${fileId}.${ext}`;
      } else {
        objectPath = `ads/${user.id}/${fileId}.${ext}`;
      }

      const file = mediaBucket.file(objectPath);
      const [uploadUrl] = await file.getSignedUrl({
        version: "v4",
        action: "write",
        expires: Date.now() + 15 * 60 * 1000, // 15 minutes
        contentType,
      });

      return res.status(200).json({
        uploadUrl,
        publicUrl: buildPublicCdnUrl(objectPath),
        objectPath,
        requiredHeaders: {
          "Content-Type": contentType,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. ATTACH UPLOADED PHOTO TO PROPERTY GALLERY (property_photos)
// ===========================================================================
router.post(
  "/property-photos",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: attachPropertyPhotoSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof attachPropertyPhotoSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(
          and(
            eq(properties.id, body.propertyId),
            eq(properties.landlordId, user.id)
          )
        )
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const createdPhoto = await db.transaction(async (tx) => {
        // Ensure at most one cover photo exists per property
        if (body.isCover) {
          await tx
            .update(propertyPhotos)
            .set({ isCover: false })
            .where(eq(propertyPhotos.propertyId, owned.id));
        }

        const [inserted] = await tx
          .insert(propertyPhotos)
          .values({
            propertyId: owned.id,
            storageUrl: body.storageUrl,
            caption: body.caption ?? null,
            displayOrder: body.displayOrder,
            isCover: body.isCover,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to save property photo metadata");
        }

        return inserted;
      });

      return res.status(201).json({ photo: createdPhoto });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. DELETE PROPERTY PHOTO (DB + Best-Effort GCS Object Cleanup)
// ===========================================================================
router.delete(
  "/property-photos/:propertyId/:photoId",
  requireAuth,
  validate({ params: deletePhotoParamsSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId, photoId } = req.params as z.infer<
        typeof deletePhotoParamsSchema
      >;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(
          and(
            eq(properties.id, propertyId),
            eq(properties.landlordId, user.id)
          )
        )
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [deleted] = await db
        .delete(propertyPhotos)
        .where(
          and(
            eq(propertyPhotos.id, photoId),
            eq(propertyPhotos.propertyId, owned.id)
          )
        )
        .returning({ id: propertyPhotos.id, storageUrl: propertyPhotos.storageUrl });

      if (!deleted) {
        return res.status(404).json({ error: "Photo not found" });
      }

      // Extract object path from CDN URL and delete from GCS (ignore if already absent)
      const urlObj = new URL(deleted.storageUrl);
      const objectPath = urlObj.pathname.replace(/^\/+/, "");
      if (objectPath) {
        await mediaBucket.file(objectPath).delete({ ignoreNotFound: true });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;