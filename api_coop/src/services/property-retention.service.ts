import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { bookings, properties, propertyPhotos } from "../db/schema.js";
import { extractObjectPathFromUrl, mediaBucket } from "../lib/storage.js";

export const PROPERTY_ARCHIVE_RETENTION_YEARS = 3;

export function computeArchiveDeleteAfter(archivedAt: Date): Date {
  const target = new Date(archivedAt.getTime());
  target.setUTCFullYear(target.getUTCFullYear() + PROPERTY_ARCHIVE_RETENTION_YEARS);
  return target;
}

export function computeArchiveRetentionCutoff(now = new Date()): Date {
  const cutoff = new Date(now.getTime());
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - PROPERTY_ARCHIVE_RETENTION_YEARS);
  return cutoff;
}

export interface PurgeArchivedPropertiesResult {
  checked: number;
  deleted: number;
  skippedActiveBookings: number;
  gcsDeleted: number;
  failed: number;
}

/**
 * Permanently deletes properties that have remained ARCHIVED for at least 3 years.
 * Historical bookings (>3 years old) are removed inside the same transaction so the
 * bookings.property_id ON DELETE RESTRICT constraint is satisfied cleanly, followed by
 * best-effort GCS photo cleanup.
 */
export async function purgeExpiredArchivedProperties(options?: {
  now?: Date;
  batchLimit?: number;
}): Promise<PurgeArchivedPropertiesResult> {
  const now = options?.now ?? new Date();
  const batchLimit = options?.batchLimit ?? 100;
  const cutoff = computeArchiveRetentionCutoff(now);

  const expired = await db
    .select({
      id: properties.id,
      archivedAt: properties.archivedAt,
    })
    .from(properties)
    .where(and(eq(properties.status, "ARCHIVED"), lte(properties.archivedAt, cutoff)))
    .limit(batchLimit);

  const summary: PurgeArchivedPropertiesResult = {
    checked: expired.length,
    deleted: 0,
    skippedActiveBookings: 0,
    gcsDeleted: 0,
    failed: 0,
  };

  for (const prop of expired) {
    try {
      const [activeBooking] = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.propertyId, prop.id),
            inArray(bookings.status, ["CONFIRMED", "PENDING_PAYMENT"]),
            sql`upper(${bookings.stayDates}) > CURRENT_DATE`
          )
        )
        .limit(1);

      if (activeBooking) {
        summary.skippedActiveBookings += 1;
        continue;
      }

      const photos = await db
        .select({ storageUrl: propertyPhotos.storageUrl })
        .from(propertyPhotos)
        .where(eq(propertyPhotos.propertyId, prop.id));

      await db.transaction(async (tx) => {
        // Delete historical (>3 year old) bookings first due to ON DELETE RESTRICT
        await tx.delete(bookings).where(eq(bookings.propertyId, prop.id));
        await tx
          .delete(properties)
          .where(and(eq(properties.id, prop.id), eq(properties.status, "ARCHIVED")));
      });

      summary.deleted += 1;

      for (const photo of photos) {
        const objectPath = extractObjectPathFromUrl(photo.storageUrl);
        if (!objectPath) continue;
        try {
          await mediaBucket.file(objectPath).delete({ ignoreNotFound: true });
          summary.gcsDeleted += 1;
        } catch (gcsErr) {
          console.warn(
            `Best-effort GCS cleanup failed for purged property ${prop.id} (${objectPath}):`,
            gcsErr
          );
        }
      }
    } catch (err) {
      summary.failed += 1;
      console.error(`Failed to purge expired archived property ${prop.id}:`, err);
    }
  }

  return summary;
}
