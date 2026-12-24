import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { properties, propertyPhotos } from "../db/schema.js";
import {
  mediaBucket,
  extensionFromContentType,
  buildPublicCdnUrl,
  extractObjectPathFromUrl,
} from "../lib/storage.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { validateSafePhotoImportUrl } from "../services/listing-import.service.js";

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

const importPhotoUrlSchema = z.object({
  propertyId: z.string().uuid(),
  sourceUrl: z.string().trim().min(10).max(2000),
  caption: z.string().max(255).optional(),
  displayOrder: z.number().int().min(0).max(100).default(0),
  isCover: z.boolean().default(false),
});

const MAX_IMPORTED_IMAGE_BYTES = 15 * 1024 * 1024;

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
        // Ensure the host owns the target property before issuing an upload URL
        const [owned] = await db
          .select({ id: properties.id })
          .from(properties)
          .where(
            and(
              eq(properties.id, propertyId!),
              eq(properties.hostId, user.id)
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
            eq(properties.hostId, user.id)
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
            eq(properties.hostId, user.id)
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

      // Extract bucket-relative object path from CDN/GCS URL and clean up GCS best-effort
      const objectPath = extractObjectPathFromUrl(deleted.storageUrl);
      if (objectPath) {
        try {
          await mediaBucket.file(objectPath).delete({ ignoreNotFound: true });
        } catch (gcsErr) {
          console.error(`Failed to delete GCS object ${objectPath}:`, gcsErr);
        }
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. SET COVER PHOTO FOR PROPERTY GALLERY
// ===========================================================================
router.patch(
  "/property-photos/:propertyId/:photoId/cover",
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
            eq(properties.hostId, user.id)
          )
        )
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const updatedPhoto = await db.transaction(async (tx) => {
        const [target] = await tx
          .select({ id: propertyPhotos.id })
          .from(propertyPhotos)
          .where(
            and(
              eq(propertyPhotos.id, photoId),
              eq(propertyPhotos.propertyId, owned.id)
            )
          )
          .limit(1);

        if (!target) {
          return null;
        }

        await tx
          .update(propertyPhotos)
          .set({ isCover: false })
          .where(eq(propertyPhotos.propertyId, owned.id));

        const [promoted] = await tx
          .update(propertyPhotos)
          .set({ isCover: true })
          .where(eq(propertyPhotos.id, target.id))
          .returning();

        return promoted ?? null;
      });

      if (!updatedPhoto) {
        return res.status(404).json({ error: "Photo not found" });
      }

      return res.status(200).json({ photo: updatedPhoto });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. MIRROR EXTERNAL LISTING PHOTO URL INTO GCS MEDIA BUCKET
// ===========================================================================
router.post(
  "/import-photo-url",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: importPhotoUrlSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof importPhotoUrlSchema>;
      let fetchTargetUrl: string;
      let defaultCaption = body.caption ?? null;

      if (body.sourceUrl.startsWith("streetview://")) {
        if (!env.GOOGLE_MAPS_API_KEY) {
          return res.status(422).json({
            error: "Google Street View is not configured on this server (missing GOOGLE_MAPS_API_KEY).",
          });
        }
        const location = decodeURIComponent(body.sourceUrl.slice("streetview://".length)).trim();
        if (location.length < 5 || location.length > 300) {
          return res.status(400).json({ error: "Invalid Street View address reference." });
        }
        fetchTargetUrl = `https://maps.googleapis.com/maps/api/streetview?size=1200x800&location=${encodeURIComponent(
          location
        )}&source=outdoor&return_error_code=true&key=${encodeURIComponent(env.GOOGLE_MAPS_API_KEY)}`;
        if (!defaultCaption) defaultCaption = "Property exterior view";
      } else {
        const urlCheck = validateSafePhotoImportUrl(body.sourceUrl);
        if (!urlCheck.valid) {
          return res.status(400).json({ error: urlCheck.error });
        }
        fetchTargetUrl = urlCheck.normalized;
      }

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, body.propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const imgRes = await fetch(fetchTargetUrl, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
        },
      });
      if (!imgRes.ok) {
        return res.status(422).json({
          error: `Could not download remote photo (HTTP ${imgRes.status}).`,
        });
      }

      const rawContentType = (imgRes.headers.get("content-type") ?? "")
        .split(";")[0]
        ?.trim()
        .toLowerCase();
      if (
        !rawContentType ||
        !(ALLOWED_IMAGE_TYPES as readonly string[]).includes(rawContentType)
      ) {
        return res.status(422).json({
          error: "Remote URL did not return a supported image format (JPEG, PNG, WebP, or AVIF).",
        });
      }

      const arrayBuffer = await imgRes.arrayBuffer();
      if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_IMPORTED_IMAGE_BYTES) {
        return res.status(422).json({
          error: "Remote photo must be between 1 byte and 15 MB.",
        });
      }

      const ext = extensionFromContentType(rawContentType);
      const objectPath = `properties/${owned.id}/${randomUUID()}.${ext}`;
      const buffer = Buffer.from(arrayBuffer);

      await mediaBucket.file(objectPath).save(buffer, {
        contentType: rawContentType,
        resumable: false,
      });

      const publicUrl = buildPublicCdnUrl(objectPath);
      const createdPhoto = await db.transaction(async (tx) => {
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
            storageUrl: publicUrl,
            caption: defaultCaption,
            displayOrder: body.displayOrder,
            isCover: body.isCover,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to save imported property photo metadata");
        }
        return inserted;
      });

      return res.status(201).json({ photo: createdPhoto });
    } catch (err) {
      next(err);
    }
  }
);

export default router;