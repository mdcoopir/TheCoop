import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db/index.js";
import { mediaBucket } from "../src/lib/storage.js";
import {
  computeArchiveDeleteAfter,
  computeArchiveRetentionCutoff,
  purgeExpiredArchivedProperties,
} from "../src/services/property-retention.service.js";
import { chainQuery } from "./helpers/drizzle-mock.js";

describe("property-retention.service (3-year archive then delete)", () => {
  it("computes exact 3-year retention cutoff and deleteAfter dates", () => {
    const archivedAt = new Date("2026-12-16T12:00:00.000Z");
    const deleteAfter = computeArchiveDeleteAfter(archivedAt);
    assert.equal(deleteAfter.toISOString(), "2029-12-16T12:00:00.000Z");

    const cutoff = computeArchiveRetentionCutoff(new Date("2029-12-16T12:00:00.000Z"));
    assert.equal(cutoff.toISOString(), "2026-12-16T12:00:00.000Z");
  });

  it("permanently deletes properties archived > 3 years ago and cleans up GCS photos", async () => {
    const propId = "11111111-1111-4111-8111-111111111111";
    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      // 1: expired archived properties
      if (selectIdx === 1) {
        return chainQuery([
          { id: propId, archivedAt: new Date("2023-01-01T00:00:00.000Z") },
        ]);
      }
      // 2: activeBooking check -> none
      if (selectIdx === 2) {
        return chainQuery([]);
      }
      // 3: property photos
      return chainQuery([
        {
          storageUrl:
            "https://storage.googleapis.com/coop-media-vmp-test-517517/properties/11111111-1111-4111-8111-111111111111/photo1.jpg",
        },
      ]);
    });

    let deletedTablesCount = 0;
    const txMock = mock.method(db, "transaction", async (cb: any) => {
      const tx = {
        delete: () => {
          deletedTablesCount += 1;
          return chainQuery([]);
        },
      };
      return await cb(tx);
    });

    const deletedPaths: string[] = [];
    const bucketMock = mock.method(mediaBucket, "file", (objectPath: string) => ({
      delete: async () => {
        deletedPaths.push(objectPath);
      },
    }) as any);

    try {
      const result = await purgeExpiredArchivedProperties({
        now: new Date("2026-12-16T00:00:00.000Z"),
      });
      assert.equal(result.checked, 1);
      assert.equal(result.deleted, 1);
      assert.equal(result.skippedActiveBookings, 0);
      assert.equal(result.gcsDeleted, 1);
      assert.equal(result.failed, 0);
      // Deletes historical bookings first, then the property row
      assert.equal(deletedTablesCount, 2);
      assert.deepEqual(deletedPaths, [
        "properties/11111111-1111-4111-8111-111111111111/photo1.jpg",
      ]);
    } finally {
      selectMock.mock.restore();
      txMock.mock.restore();
      bucketMock.mock.restore();
    }
  });
});
