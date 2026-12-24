import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findActivePhotoSeason,
  isDateInPhotoSeason,
  isValidMonthDay,
  resolveSeasonalCoverPhotoUrl,
  resolveSeasonalPhotos,
  type PhotoItemLike,
  type PhotoSeasonRecord,
} from "../src/services/seasonal-photos.service.js";

const SAMPLE_PHOTOS: PhotoItemLike[] = [
  { id: "p-default", storageUrl: "https://cdn.example.com/default.jpg", displayOrder: 0, isCover: true },
  { id: "p-winter", storageUrl: "https://cdn.example.com/winter-snow.jpg", displayOrder: 1, isCover: false },
  { id: "p-summer", storageUrl: "https://cdn.example.com/summer-pool.jpg", displayOrder: 2, isCover: false },
  { id: "p-kitchen", storageUrl: "https://cdn.example.com/kitchen.jpg", displayOrder: 3, isCover: false },
];

const SAMPLE_SEASONS: PhotoSeasonRecord[] = [
  {
    id: "s-winter",
    name: "Winter Ski Season",
    startMonth: 11,
    startDay: 15,
    endMonth: 3,
    endDay: 31,
    heroPhotoId: "p-winter",
    photoOrder: ["p-winter", "p-kitchen", "p-default"],
    displayOrder: 0,
  },
  {
    id: "s-summer",
    name: "Summer Lake Season",
    startMonth: 6,
    startDay: 1,
    endMonth: 8,
    endDay: 31,
    heroPhotoId: "p-summer",
    photoOrder: ["p-summer", "p-default", "p-kitchen"],
    displayOrder: 1,
  },
];

describe("seasonal-photos.service", () => {
  it("validates calendar month/day combinations including leap day", () => {
    assert.equal(isValidMonthDay(2, 29), true);
    assert.equal(isValidMonthDay(2, 30), false);
    assert.equal(isValidMonthDay(4, 30), true);
    assert.equal(isValidMonthDay(4, 31), false);
    assert.equal(isValidMonthDay(13, 1), false);
  });

  it("matches normal and New-Year-wrapping seasons accurately", () => {
    const winter = SAMPLE_SEASONS[0]!;
    const summer = SAMPLE_SEASONS[1]!;

    // Winter wraps Nov 15 -> Mar 31
    assert.equal(isDateInPhotoSeason("2026-11-15", winter), true);
    assert.equal(isDateInPhotoSeason("2026-12-25", winter), true);
    assert.equal(isDateInPhotoSeason("2027-01-10", winter), true);
    assert.equal(isDateInPhotoSeason("2027-03-31", winter), true);
    assert.equal(isDateInPhotoSeason("2027-04-01", winter), false);
    assert.equal(isDateInPhotoSeason("2026-11-14", winter), false);

    // Summer Jun 1 -> Aug 31
    assert.equal(isDateInPhotoSeason("2026-07-04", summer), true);
    assert.equal(isDateInPhotoSeason("2026-05-31", summer), false);
    assert.equal(isDateInPhotoSeason("2026-09-01", summer), false);
  });

  it("reorders photos and promotes seasonal hero photo while appending newly uploaded photos", () => {
    const winterRes = resolveSeasonalPhotos(SAMPLE_PHOTOS, SAMPLE_SEASONS, "2026-12-20");
    assert.equal(winterRes.activeSeason?.name, "Winter Ski Season");
    assert.deepEqual(
      winterRes.photos.map((p) => p.id),
      ["p-winter", "p-kitchen", "p-default", "p-summer"]
    );
    assert.equal(winterRes.photos[0]?.isCover, true);
    assert.equal(winterRes.photos[1]?.isCover, false);
    assert.equal(winterRes.photos[0]?.displayOrder, 0);
    assert.equal(winterRes.photos[3]?.displayOrder, 3);

    const summerCover = resolveSeasonalCoverPhotoUrl(SAMPLE_PHOTOS, SAMPLE_SEASONS, "2026-07-15");
    assert.equal(summerCover, "https://cdn.example.com/summer-pool.jpg");
  });

  it("falls back to default cover photo and order outside any defined season", () => {
    assert.equal(findActivePhotoSeason(SAMPLE_SEASONS, "2026-05-10"), null);
    const springRes = resolveSeasonalPhotos(SAMPLE_PHOTOS, SAMPLE_SEASONS, "2026-05-10");
    assert.equal(springRes.activeSeason, null);
    assert.deepEqual(
      springRes.photos.map((p) => p.id),
      ["p-default", "p-winter", "p-summer", "p-kitchen"]
    );
    assert.equal(springRes.photos[0]?.isCover, true);
  });
});
