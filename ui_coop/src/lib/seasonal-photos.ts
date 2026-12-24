export interface PropertyPhotoSeason {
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

export interface GalleryPhotoLike {
  id: string;
  storageUrl: string;
  caption: string | null;
  displayOrder: number;
  isCover: boolean;
}

export const MONTH_OPTIONS = [
  { value: 1, label: "Jan", fullLabel: "January", maxDays: 31 },
  { value: 2, label: "Feb", fullLabel: "February", maxDays: 29 },
  { value: 3, label: "Mar", fullLabel: "March", maxDays: 31 },
  { value: 4, label: "Apr", fullLabel: "April", maxDays: 30 },
  { value: 5, label: "May", fullLabel: "May", maxDays: 31 },
  { value: 6, label: "Jun", fullLabel: "June", maxDays: 30 },
  { value: 7, label: "Jul", fullLabel: "July", maxDays: 31 },
  { value: 8, label: "Aug", fullLabel: "August", maxDays: 31 },
  { value: 9, label: "Sep", fullLabel: "September", maxDays: 30 },
  { value: 10, label: "Oct", fullLabel: "October", maxDays: 31 },
  { value: 11, label: "Nov", fullLabel: "November", maxDays: 30 },
  { value: 12, label: "Dec", fullLabel: "December", maxDays: 31 },
] as const;

export function getMaxDaysForMonth(month: number): number {
  return MONTH_OPTIONS.find((m) => m.value === month)?.maxDays ?? 31;
}

export function formatMonthDay(month: number, day: number): string {
  const label = MONTH_OPTIONS.find((m) => m.value === month)?.label ?? String(month);
  return `${label} ${day}`;
}

export function formatSeasonWindow(
  season: Pick<PropertyPhotoSeason, "startMonth" | "startDay" | "endMonth" | "endDay">
): string {
  return `${formatMonthDay(season.startMonth, season.startDay)} – ${formatMonthDay(
    season.endMonth,
    season.endDay
  )}`;
}

export function isDateInPhotoSeason(
  targetDate: string | Date | null | undefined,
  season: Pick<PropertyPhotoSeason, "startMonth" | "startDay" | "endMonth" | "endDay">
): boolean {
  let month: number;
  let day: number;
  if (typeof targetDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(targetDate.trim())) {
    const parts = targetDate.trim().slice(0, 10).split("-");
    month = Number(parts[1]);
    day = Number(parts[2]);
  } else {
    const d = targetDate instanceof Date && !Number.isNaN(targetDate.getTime()) ? targetDate : new Date();
    month = d.getMonth() + 1;
    day = d.getDate();
  }
  const targetMmdd = month * 100 + day;
  const startMmdd = season.startMonth * 100 + season.startDay;
  const endMmdd = season.endMonth * 100 + season.endDay;
  if (startMmdd <= endMmdd) {
    return targetMmdd >= startMmdd && targetMmdd <= endMmdd;
  }
  return targetMmdd >= startMmdd || targetMmdd <= endMmdd;
}

export function resolveOrderedPhotosForSeason<T extends GalleryPhotoLike>(
  photos: readonly T[],
  season: Pick<PropertyPhotoSeason, "heroPhotoId" | "photoOrder">
): T[] {
  const byId = new Map<string, T>();
  for (const p of photos) byId.set(p.id, p);

  const ordered: T[] = [];
  const placed = new Set<string>();
  const push = (id: string | null | undefined) => {
    if (!id || placed.has(id)) return;
    const found = byId.get(id);
    if (!found) return;
    placed.add(id);
    ordered.push(found);
  };

  push(season.heroPhotoId);
  for (const id of season.photoOrder ?? []) push(id);
  for (const p of photos) push(p.id);

  return ordered.map((p, idx) => ({
    ...p,
    displayOrder: idx,
    isCover: idx === 0,
  }));
}

export function resolveSeasonalPhotosClient<T extends GalleryPhotoLike>(
  photos: readonly T[],
  seasons: readonly PropertyPhotoSeason[],
  targetDate?: string | Date | null
): { photos: T[]; activeSeason: PropertyPhotoSeason | null } {
  if (photos.length === 0) return { photos: [], activeSeason: null };
  const sortedSeasons = [...seasons].sort((a, b) => a.displayOrder - b.displayOrder);
  const matched = sortedSeasons.find((s) => isDateInPhotoSeason(targetDate, s)) ?? null;
  if (!matched) {
    return {
      photos: [...photos],
      activeSeason: null,
    };
  }
  return {
    photos: resolveOrderedPhotosForSeason(photos, matched),
    activeSeason: matched,
  };
}
