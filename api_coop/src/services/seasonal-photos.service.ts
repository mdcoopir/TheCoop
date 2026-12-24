export interface PhotoItemLike {
  id: string;
  storageUrl: string;
  caption?: string | null | undefined;
  displayOrder: number;
  isCover: boolean;
}

export interface PhotoSeasonRecord {
  id: string;
  name: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  heroPhotoId: string | null;
  photoOrder: string[];
  displayOrder: number;
}

export interface ActivePhotoSeasonSummary {
  id: string;
  name: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

const MAX_DAYS_BY_MONTH: Record<number, number> = {
  1: 31,
  2: 29,
  3: 31,
  4: 30,
  5: 31,
  6: 30,
  7: 31,
  8: 31,
  9: 30,
  10: 31,
  11: 30,
  12: 31,
};

export function isValidMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  const maxDay = MAX_DAYS_BY_MONTH[month];
  if (!maxDay) return false;
  return day >= 1 && day <= maxDay;
}

function parseMonthDayFromTarget(targetDate?: string | Date | null): { month: number; day: number } {
  if (typeof targetDate === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(targetDate.trim());
    if (match) {
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (isValidMonthDay(month, day)) {
        return { month, day };
      }
    }
  }
  const d = targetDate instanceof Date && !Number.isNaN(targetDate.getTime()) ? targetDate : new Date();
  return {
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Checks whether targetDate falls inside an annually recurring [startMonth/startDay .. endMonth/endDay] window.
 * Supports year-wrapping seasons such as Winter (Nov 15 – Mar 31).
 */
export function isDateInPhotoSeason(
  targetDate: string | Date | null | undefined,
  season: Pick<PhotoSeasonRecord, "startMonth" | "startDay" | "endMonth" | "endDay">
): boolean {
  const { month, day } = parseMonthDayFromTarget(targetDate);
  const targetMmdd = month * 100 + day;
  const startMmdd = season.startMonth * 100 + season.startDay;
  const endMmdd = season.endMonth * 100 + season.endDay;

  if (startMmdd <= endMmdd) {
    return targetMmdd >= startMmdd && targetMmdd <= endMmdd;
  }
  // Wraps across Dec 31 -> Jan 1 (e.g. 11/15 through 03/31)
  return targetMmdd >= startMmdd || targetMmdd <= endMmdd;
}

export function findActivePhotoSeason<T extends PhotoSeasonRecord>(
  seasons: readonly T[],
  targetDate?: string | Date | null
): T | null {
  if (!seasons || seasons.length === 0) return null;
  const sorted = [...seasons].sort((a, b) => a.displayOrder - b.displayOrder);
  for (const season of sorted) {
    if (isDateInPhotoSeason(targetDate, season)) {
      return season;
    }
  }
  return null;
}

export function sortDefaultPhotos<T extends PhotoItemLike>(photos: readonly T[]): T[] {
  return [...photos].sort(
    (a, b) => Number(b.isCover) - Number(a.isCover) || a.displayOrder - b.displayOrder
  );
}

/**
 * Applies the active host-defined photo season (if any) for `targetDate` (defaults to today).
 * Returns photos ordered with the seasonal hero photo first (marked `isCover: true`),
 * followed by the season's custom `photoOrder`, followed by any newly uploaded photos not yet in `photoOrder`.
 */
export function resolveSeasonalPhotos<T extends PhotoItemLike>(
  photos: readonly T[],
  seasons: readonly PhotoSeasonRecord[],
  targetDate?: string | Date | null
): {
  photos: T[];
  activeSeason: ActivePhotoSeasonSummary | null;
} {
  const defaultOrdered = sortDefaultPhotos(photos);
  if (defaultOrdered.length === 0) {
    return { photos: [], activeSeason: null };
  }

  const matched = findActivePhotoSeason(seasons, targetDate);
  if (!matched) {
    return {
      photos: defaultOrdered,
      activeSeason: null,
    };
  }

  const byId = new Map<string, T>();
  for (const p of defaultOrdered) {
    byId.set(p.id, p);
  }

  const ordered: T[] = [];
  const placed = new Set<string>();

  const pushIfPresent = (id: string | null | undefined) => {
    if (!id || placed.has(id)) return;
    const found = byId.get(id);
    if (!found) return;
    placed.add(id);
    ordered.push(found);
  };

  // 1. Seasonal hero photo always goes first
  pushIfPresent(matched.heroPhotoId);

  // 2. Host's custom seasonal order
  if (Array.isArray(matched.photoOrder)) {
    for (const id of matched.photoOrder) {
      pushIfPresent(id);
    }
  }

  // 3. Any additional photos not explicitly listed in this season append in default order
  for (const p of defaultOrdered) {
    pushIfPresent(p.id);
  }

  const normalized = ordered.map((photo, idx) => ({
    ...photo,
    displayOrder: idx,
    isCover: idx === 0,
  }));

  return {
    photos: normalized,
    activeSeason: {
      id: matched.id,
      name: matched.name,
      startMonth: matched.startMonth,
      startDay: matched.startDay,
      endMonth: matched.endMonth,
      endDay: matched.endDay,
    },
  };
}

export function resolveSeasonalCoverPhotoUrl(
  photos: readonly PhotoItemLike[],
  seasons: readonly PhotoSeasonRecord[],
  targetDate?: string | Date | null
): string | null {
  const { photos: ordered } = resolveSeasonalPhotos(photos, seasons, targetDate);
  return ordered[0]?.storageUrl ?? null;
}
