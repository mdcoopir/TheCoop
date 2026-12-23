import { and, gte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { searchDemandSignals } from "../db/schema.js";

export interface SearchDemandImpressionInput {
  city?: string | null | undefined;
  stateProvince?: string | null | undefined;
  locationText?: string | null | undefined;
  formattedAddress?: string | null | undefined;
  checkIn?: string | null | undefined;
  checkOut?: string | null | undefined;
  guestCount?: number | null | undefined;
}

export interface SearchDemandSurge {
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD exclusive
  peakDailySearches: number;
  baselineDailySearches: number;
  surgeRatio: number; // e.g. 2.6x baseline
  suggestedLiftPercent: number; // bounded +5..+25%
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const US_STATE_RE = /^[A-Z]{2}$/;

/**
 * Extracts normalized (city, stateProvince) from explicit query fields or a geocoded/freeform address string
 * like "Kissimmee, FL 34747, USA" or "Branson, MO".
 */
export function parseSearchDestination(input: {
  city?: string | null | undefined;
  stateProvince?: string | null | undefined;
  locationText?: string | null | undefined;
  formattedAddress?: string | null | undefined;
}): { city: string; stateProvince: string } | null {
  const explicitCity = input.city?.trim() ?? "";
  const explicitState = input.stateProvince?.trim().toUpperCase() ?? "";
  if (explicitCity && explicitState) {
    return { city: explicitCity.slice(0, 120), stateProvince: explicitState.slice(0, 60) };
  }

  const candidate = (input.formattedAddress || input.locationText || "").trim();
  if (!candidate) return null;
  const parts = candidate
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  // Walk from right to left looking for a US 2-letter state token (e.g. "FL 34747" or "MO")
  for (let i = parts.length - 1; i >= 1; i--) {
    const stateMatch = parts[i]!.match(/\b([A-Z]{2})\b/);
    if (stateMatch && US_STATE_RE.test(stateMatch[1]!)) {
      const city = parts[i - 1]!.replace(/\d+/g, "").trim();
      if (city.length >= 2) {
        return {
          city: city.slice(0, 120),
          stateProvince: stateMatch[1]!,
        };
      }
    }
  }

  return null;
}

/**
 * Non-blocking fire-and-forget logger for anonymized guest search demand impressions.
 * Never throws or slows down public property search responses.
 */
export async function recordSearchDemandImpression(
  input: SearchDemandImpressionInput
): Promise<boolean> {
  const checkIn = input.checkIn?.trim() ?? "";
  const checkOut = input.checkOut?.trim() ?? "";
  if (!ISO_DATE_RE.test(checkIn) || !ISO_DATE_RE.test(checkOut) || checkOut <= checkIn) {
    return false;
  }
  const dest = parseSearchDestination(input);
  if (!dest) return false;

  const stayNights = Math.round(
    (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000)
  );
  if (!Number.isFinite(stayNights) || stayNights < 1 || stayNights > 90) {
    return false;
  }

  try {
    await db.insert(searchDemandSignals).values({
      city: dest.city,
      stateProvince: dest.stateProvince,
      stayDates: `[${checkIn},${checkOut})`,
      guestCount:
        typeof input.guestCount === "number" && Number.isFinite(input.guestCount)
          ? Math.max(1, Math.min(50, Math.round(input.guestCount)))
          : null,
    });
    return true;
  } catch (err) {
    const code =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code !== "42P01") {
      console.warn("Search demand logging skipped:", err instanceof Error ? err.message : err);
    }
    return false;
  }
}

function parseHalfOpenRange(pgRange: string): { start: string; end: string } | null {
  const m = pgRange.match(/^[\[(](\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})[\])]$/);
  if (!m || !m[1] || !m[2] || m[2] <= m[1]) return null;
  return { start: m[1], end: m[2] };
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Pure surge detector: converts raw searched stay_dates ranges into contiguous demand surge windows
 * whenever specific nights exceed `minSurgeRatio` (default 2.0x) of the metro's median daily search volume.
 */
export function detectSearchDemandSurgesFromRanges(input: {
  stayDateRanges: string[];
  windowStart: string;
  windowEnd: string;
  minTotalSearches?: number | undefined;
  minSurgeRatio?: number | undefined;
}): SearchDemandSurge[] {
  const minTotal = input.minTotalSearches ?? 20;
  const minRatio = input.minSurgeRatio ?? 2.0;
  if (input.stayDateRanges.length < minTotal) return [];

  const countsByDay = new Map<string, number>();
  for (const raw of input.stayDateRanges) {
    const parsed = parseHalfOpenRange(raw);
    if (!parsed) continue;
    let cur = parsed.start < input.windowStart ? input.windowStart : parsed.start;
    const stop = parsed.end > input.windowEnd ? input.windowEnd : parsed.end;
    let guard = 0;
    while (cur < stop && guard < 90) {
      countsByDay.set(cur, (countsByDay.get(cur) ?? 0) + 1);
      cur = addDaysIso(cur, 1);
      guard += 1;
    }
  }

  const values = Array.from(countsByDay.values()).sort((a, b) => a - b);
  if (values.length < 5) return [];
  const mid = Math.floor(values.length / 2);
  const median =
    values.length % 2 === 0 ? (values[mid - 1]! + values[mid]!) / 2 : values[mid]!;
  const baseline = Math.max(2, median);

  const surgeDays = Array.from(countsByDay.entries())
    .filter(([, count]) => count / baseline >= minRatio)
    .sort(([a], [b]) => a.localeCompare(b));

  if (surgeDays.length === 0) return [];

  // Group consecutive surge nights into contiguous [startDate, endDate) windows
  const surges: SearchDemandSurge[] = [];
  let runStart = surgeDays[0]![0];
  let runPrev = runStart;
  let runPeak = surgeDays[0]![1];

  const flushRun = () => {
    const ratio = Number((runPeak / baseline).toFixed(2));
    const lift = Math.max(5, Math.min(25, Math.round((ratio - 1.5) * 10)));
    surges.push({
      startDate: runStart,
      endDate: addDaysIso(runPrev, 1),
      peakDailySearches: runPeak,
      baselineDailySearches: Number(baseline.toFixed(1)),
      surgeRatio: ratio,
      suggestedLiftPercent: lift,
    });
  };

  for (let i = 1; i < surgeDays.length; i++) {
    const [day, count] = surgeDays[i]!;
    if (day === addDaysIso(runPrev, 1)) {
      runPrev = day;
      if (count > runPeak) runPeak = count;
    } else {
      flushRun();
      runStart = day;
      runPrev = day;
      runPeak = count;
    }
  }
  flushRun();

  return surges.sort((a, b) => b.surgeRatio - a.surgeRatio).slice(0, 6);
}

/**
 * Queries the last 14 days of anonymized guest search impressions for a metro and detects
 * upcoming date windows experiencing unusual demand compression on Vacation Marketplace.
 */
export async function queryMarketSearchCompression(input: {
  city: string;
  stateProvince: string;
  startDate: string;
  endDate: string;
}): Promise<SearchDemandSurge[]> {
  const city = input.city.trim();
  const state = input.stateProvince.trim().toUpperCase();
  if (!city || !state) return [];

  try {
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({ stayDates: searchDemandSignals.stayDates })
      .from(searchDemandSignals)
      .where(
        and(
          sql`lower(${searchDemandSignals.city}) = ${city.toLowerCase()}`,
          sql`upper(${searchDemandSignals.stateProvince}) = ${state}`,
          gte(searchDemandSignals.searchedAt, fourteenDaysAgo)
        )
      )
      .limit(2000);

    return detectSearchDemandSurgesFromRanges({
      stayDateRanges: rows.map((r) => r.stayDates),
      windowStart: input.startDate,
      windowEnd: input.endDate,
    });
  } catch {
    return [];
  }
}

export function formatSearchCompressionPromptBlock(surges: SearchDemandSurge[]): string[] {
  if (surges.length === 0) return [];
  const lines = [
    "",
    "LIVE VACATION MARKETPLACE GUEST SEARCH SURGES (INTERNAL DEMAND COMPRESSION):",
  ];
  for (const s of surges) {
    lines.push(
      `- ${s.startDate} to ${s.endDate}: ${s.surgeRatio}× normal guest search volume (${s.peakDailySearches} peak searches vs ${s.baselineDailySearches} baseline -> consider +${s.suggestedLiftPercent}% compression lift)`
    );
  }
  return lines;
}
