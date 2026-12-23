import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { properties, propertyCalendarBlocks } from "../db/schema.js";
import {
  queryMarketSearchCompression,
  type SearchDemandSurge,
} from "./search-demand.service.js";

export type DemandSensitivityLevel = "OFF" | "LOW" | "RECOMMENDED" | "HIGH";

export interface MarketCompressionWindow {
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD exclusive
  peakNeighborhoodOccupancyPercent: number;
  peerListingCount: number;
  searchSurgeRatio: number | null;
  compressionLiftPercent: number; // bounded 0..50
  source: "COOP_OCCUPANCY" | "SEARCH_SURGE" | "COMBINED" | "EXTERNAL_PROVIDER";
}

export interface MarketPulseSummary {
  city: string;
  stateProvince: string;
  peerListingCount: number;
  bedroomScope: string;
  /** Map of YYYY-MM-DD -> integer compression lift % (only dates with lift > 0). */
  dailyCompressionPercentByDate: Record<string, number>;
  /** Map of YYYY-MM-DD -> neighborhood peer occupancy % (0..100). */
  dailyNeighborhoodOccupancyByDate: Record<string, number>;
  compressionWindows: MarketCompressionWindow[];
  cachedAt: string;
}

/**
 * Extension hook for Step 2 (e.g., daily cached Hotel Rate-Shopper or STR comp API).
 * Returns date-keyed compression lifts (YYYY-MM-DD -> integer % 0..50).
 */
export interface ExternalCompressionProvider {
  readonly name: string;
  isEnabled(): boolean;
  fetchDailyCompressionPercent(input: {
    city: string;
    stateProvince: string;
    startDate: string;
    endDate: string;
  }): Promise<Record<string, number>>;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MARKET_PULSE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_CACHE_ENTRIES = 500;
const MAX_WINDOW_DAYS = 370;

interface CacheEntry {
  value: MarketPulseSummary;
  expiresAt: number;
}

const marketPulseCache = new Map<string, CacheEntry>();
const externalProviders: ExternalCompressionProvider[] = [];

export function clearMarketPulseCache(): void {
  marketPulseCache.clear();
}

export function registerExternalCompressionProvider(provider: ExternalCompressionProvider): void {
  if (!externalProviders.some((p) => p.name === provider.name)) {
    externalProviders.push(provider);
  }
}

function getCachedPulse(key: string): MarketPulseSummary | null {
  const entry = marketPulseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    marketPulseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedPulse(key: string, value: MarketPulseSummary): void {
  if (marketPulseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = marketPulseCache.keys().next().value;
    if (oldest !== undefined) marketPulseCache.delete(oldest);
  }
  marketPulseCache.set(key, {
    value,
    expiresAt: Date.now() + MARKET_PULSE_CACHE_TTL_MS,
  });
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

function sensitivityScale(level: DemandSensitivityLevel | null | undefined): number {
  switch (level) {
    case "OFF":
      return 0;
    case "LOW":
      return 0.6;
    case "HIGH":
      return 1.25;
    case "RECOMMENDED":
    default:
      return 1.0;
  }
}

/**
 * Converts neighborhood peer occupancy % (0..100) into a raw compression lift %.
 * Only fires at >= 70% neighborhood occupancy (true compression / approaching sell-out):
 * - 70–79%: +8% to +15%
 * - 80–89%: +16% to +28%
 * - 90–100%: +29% to +45%
 */
function rawOccupancyCompressionLift(occPct: number): number {
  if (occPct < 70) return 0;
  if (occPct < 80) {
    return 8 + ((occPct - 70) / 9) * 7;
  }
  if (occPct < 90) {
    return 16 + ((occPct - 80) / 9) * 12;
  }
  return 29 + Math.min(1, (occPct - 90) / 10) * 16;
}

/**
 * Pure Coop Market Pulse engine:
 * Aggregates booked/iCal-blocked nights across neighborhood peer listings + internal search demand surges
 * (plus any optional external hotel/STR compression map) into deterministic daily compression lifts
 * and contiguous MarketCompressionWindow summaries.
 */
export function computeNeighborhoodCompression(input: {
  city: string;
  stateProvince: string;
  bedroomScope?: string | undefined;
  peerPropertyIds: string[];
  peerBookedBlocks: Array<{ propertyId: string; blockedDates: string }>;
  searchDemandSurges?: SearchDemandSurge[] | undefined;
  externalCompressionByDate?: Record<string, number> | undefined;
  windowStart: string;
  windowEnd: string;
  demandSensitivity?: DemandSensitivityLevel | null | undefined;
  minPeers?: number | undefined;
}): MarketPulseSummary {
  const sensitivity = input.demandSensitivity ?? "RECOMMENDED";
  const scale = sensitivityScale(sensitivity);
  const minPeers = Math.max(1, input.minPeers ?? 3);
  const peerSet = new Set(input.peerPropertyIds);
  const peerCount = peerSet.size;

  const empty: MarketPulseSummary = {
    city: input.city,
    stateProvince: input.stateProvince,
    peerListingCount: peerCount,
    bedroomScope: input.bedroomScope ?? "All metro listings",
    dailyCompressionPercentByDate: {},
    dailyNeighborhoodOccupancyByDate: {},
    compressionWindows: [],
    cachedAt: new Date().toISOString(),
  };

  if (scale === 0 || input.windowEnd <= input.windowStart) {
    return empty;
  }

  const startMs = Date.parse(`${input.windowStart}T00:00:00Z`);
  const endMs = Date.parse(`${input.windowEnd}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return empty;
  }

  const totalDays = Math.min(MAX_WINDOW_DAYS, Math.round((endMs - startMs) / MS_PER_DAY));
  const clampedEndIso = addDaysIso(input.windowStart, totalDays);

  // Deduplicate occupied peer listings per date so overlapping booking + iCal rows never double-count
  const occupiedPeersByDay = new Map<string, Set<string>>();
  if (peerCount >= minPeers) {
    for (const block of input.peerBookedBlocks) {
      if (!peerSet.has(block.propertyId)) continue;
      const parsed = parseHalfOpenRange(block.blockedDates);
      if (!parsed) continue;
      let cur = parsed.start < input.windowStart ? input.windowStart : parsed.start;
      const stop = parsed.end > clampedEndIso ? clampedEndIso : parsed.end;
      let guard = 0;
      while (cur < stop && guard < MAX_WINDOW_DAYS) {
        let set = occupiedPeersByDay.get(cur);
        if (!set) {
          set = new Set<string>();
          occupiedPeersByDay.set(cur, set);
        }
        set.add(block.propertyId);
        cur = addDaysIso(cur, 1);
        guard += 1;
      }
    }
  }

  // Index search demand surge lifts per day
  const searchLiftByDay = new Map<string, { lift: number; ratio: number }>();
  for (const surge of input.searchDemandSurges ?? []) {
    let cur = surge.startDate < input.windowStart ? input.windowStart : surge.startDate;
    const stop = surge.endDate > clampedEndIso ? clampedEndIso : surge.endDate;
    let guard = 0;
    while (cur < stop && guard < 90) {
      const prev = searchLiftByDay.get(cur);
      if (!prev || surge.suggestedLiftPercent > prev.lift) {
        searchLiftByDay.set(cur, {
          lift: surge.suggestedLiftPercent,
          ratio: surge.surgeRatio,
        });
      }
      cur = addDaysIso(cur, 1);
      guard += 1;
    }
  }

  const sampleConfidence = peerCount >= minPeers ? Math.min(1, peerCount / 8) : 0;
  const dailyCompressionPercentByDate: Record<string, number> = {};
  const dailyNeighborhoodOccupancyByDate: Record<string, number> = {};

  interface DaySignal {
    date: string;
    occPct: number;
    searchRatio: number | null;
    liftPct: number;
    source: MarketCompressionWindow["source"];
  }
  const compressedDays: DaySignal[] = [];

  for (let i = 0; i < totalDays; i++) {
    const iso = addDaysIso(input.windowStart, i);
    const bookedPeers = occupiedPeersByDay.get(iso)?.size ?? 0;
    const occPct = peerCount >= minPeers ? Math.round((bookedPeers / peerCount) * 100) : 0;
    if (occPct > 0) {
      dailyNeighborhoodOccupancyByDate[iso] = occPct;
    }

    const occLift = rawOccupancyCompressionLift(occPct) * sampleConfidence;
    const searchSignal = searchLiftByDay.get(iso) ?? null;
    const searchLift = searchSignal?.lift ?? 0;
    const externalLift = Math.max(
      0,
      Math.min(50, input.externalCompressionByDate?.[iso] ?? 0)
    );

    let combinedLift = 0;
    let source: MarketCompressionWindow["source"] = "COOP_OCCUPANCY";

    if (externalLift > 0 && externalLift >= Math.max(occLift, searchLift)) {
      combinedLift = externalLift + (occLift > 0 || searchLift > 0 ? 3 : 0);
      source = occLift > 0 || searchLift > 0 ? "COMBINED" : "EXTERNAL_PROVIDER";
    } else if (occLift > 0 && searchLift > 0) {
      combinedLift = Math.max(occLift, searchLift) + 5; // Confluence bonus
      source = "COMBINED";
    } else if (occLift > 0) {
      combinedLift = occLift;
      source = "COOP_OCCUPANCY";
    } else if (searchLift > 0) {
      combinedLift = searchLift;
      source = "SEARCH_SURGE";
    }

    const finalLift = Math.max(0, Math.min(50, Math.round(combinedLift * scale)));
    if (finalLift > 0) {
      dailyCompressionPercentByDate[iso] = finalLift;
      if (finalLift >= 5) {
        compressedDays.push({
          date: iso,
          occPct,
          searchRatio: searchSignal?.ratio ?? null,
          liftPct: finalLift,
          source,
        });
      }
    }
  }

  // Group consecutive compressed nights into contiguous [startDate, endDate) windows
  const windows: MarketCompressionWindow[] = [];
  if (compressedDays.length > 0) {
    let runStart = compressedDays[0]!.date;
    let runPrev = runStart;
    let peakOcc = compressedDays[0]!.occPct;
    let peakSearchRatio = compressedDays[0]!.searchRatio;
    let peakLift = compressedDays[0]!.liftPct;
    let runSource = compressedDays[0]!.source;

    const flush = () => {
      windows.push({
        startDate: runStart,
        endDate: addDaysIso(runPrev, 1),
        peakNeighborhoodOccupancyPercent: peakOcc,
        peerListingCount: peerCount,
        searchSurgeRatio: peakSearchRatio,
        compressionLiftPercent: peakLift,
        source: runSource,
      });
    };

    for (let i = 1; i < compressedDays.length; i++) {
      const cur = compressedDays[i]!;
      if (cur.date === addDaysIso(runPrev, 1)) {
        runPrev = cur.date;
        if (cur.occPct > peakOcc) peakOcc = cur.occPct;
        if (
          cur.searchRatio !== null &&
          (peakSearchRatio === null || cur.searchRatio > peakSearchRatio)
        ) {
          peakSearchRatio = cur.searchRatio;
        }
        if (cur.liftPct > peakLift) peakLift = cur.liftPct;
        if (cur.source === "COMBINED" || cur.source !== runSource) {
          runSource = "COMBINED";
        }
      } else {
        flush();
        runStart = cur.date;
        runPrev = cur.date;
        peakOcc = cur.occPct;
        peakSearchRatio = cur.searchRatio;
        peakLift = cur.liftPct;
        runSource = cur.source;
      }
    }
    flush();
  }

  return {
    city: input.city,
    stateProvince: input.stateProvince,
    peerListingCount: peerCount,
    bedroomScope: input.bedroomScope ?? "All metro listings",
    dailyCompressionPercentByDate,
    dailyNeighborhoodOccupancyByDate,
    compressionWindows: windows
      .sort((a, b) => b.compressionLiftPercent - a.compressionLiftPercent)
      .slice(0, 10),
    cachedAt: new Date().toISOString(),
  };
}

/**
 * Queries live Coop Market Pulse (cached 6h per metro + bedroom bucket):
 * - Combines all active Coop peer listings' bookings + imported Airbnb/Vrbo iCal blocks
 *   (strictly excluding OWNER_BLOCK & MAINTENANCE so personal host holds never fake sell-outs)
 * - Blends with last-14-day guest search demand surges and any registered external providers.
 */
export async function queryCoopMarketPulse(input: {
  city: string;
  stateProvince: string;
  bedrooms?: number | null | undefined;
  excludePropertyId?: string | null | undefined;
  startDate: string;
  endDate: string;
  demandSensitivity?: DemandSensitivityLevel | null | undefined;
  searchDemandSurges?: SearchDemandSurge[] | undefined;
  /** Explicit override for cross-host peer occupancy pooling (defaults to env.ENABLE_CROSS_HOST_MARKET_PULSE, which is false). */
  includeCrossHostPeers?: boolean | undefined;
}): Promise<MarketPulseSummary> {
  const city = input.city.trim();
  const state = input.stateProvince.trim().toUpperCase();
  const sensitivity = input.demandSensitivity ?? "RECOMMENDED";
  const allowCrossHostPeers =
    input.includeCrossHostPeers ?? env.ENABLE_CROSS_HOST_MARKET_PULSE;

  const empty: MarketPulseSummary = {
    city,
    stateProvince: state,
    peerListingCount: 0,
    bedroomScope: allowCrossHostPeers ? "All metro listings" : "Search & public signals only",
    dailyCompressionPercentByDate: {},
    dailyNeighborhoodOccupancyByDate: {},
    compressionWindows: [],
    cachedAt: new Date().toISOString(),
  };

  if (!city || !state || sensitivity === "OFF" || input.endDate <= input.startDate) {
    return empty;
  }

  const bedroomBucket =
    typeof input.bedrooms === "number" && Number.isFinite(input.bedrooms)
      ? Math.max(0, Math.min(10, Math.round(input.bedrooms)))
      : -1;
  const cacheKey = `${city.toLowerCase()}|${state}|br:${bedroomBucket}|${input.startDate}|${input.endDate}|${sensitivity}|peers:${allowCrossHostPeers ? 1 : 0}`;
  const cached = getCachedPulse(cacheKey);
  if (cached) return cached;

  try {
    let peerIds: string[] = [];
    let bedroomScope = "Search & public signals only";

    if (allowCrossHostPeers) {
      const propConditions = [
        eq(properties.status, "ACTIVE"),
        sql`lower(${properties.city}) = ${city.toLowerCase()}`,
        sql`upper(${properties.stateProvince}) = ${state}`,
      ];
      if (input.excludePropertyId) {
        propConditions.push(ne(properties.id, input.excludePropertyId));
      }

      const peerRows = await db
        .select({
          id: properties.id,
          bedrooms: properties.bedrooms,
        })
        .from(properties)
        .where(and(...propConditions))
        .limit(200);

      const bedroomMatched =
        bedroomBucket >= 0
          ? peerRows.filter((p) => Math.abs((p.bedrooms ?? bedroomBucket) - bedroomBucket) <= 2)
          : peerRows;
      const selectedPeers = bedroomMatched.length >= 3 ? bedroomMatched : peerRows;
      peerIds = selectedPeers.map((p) => p.id);
      bedroomScope =
        bedroomMatched.length >= 3 && bedroomBucket >= 0
          ? `${Math.max(0, bedroomBucket - 2)}–${bedroomBucket + 2}BR neighborhood peers`
          : "All active metro listings";
    }

    const [peerBlocks, searchSurges, externalMaps] = await Promise.all([
      peerIds.length >= 3
        ? db
            .select({
              propertyId: propertyCalendarBlocks.propertyId,
              blockedDates: propertyCalendarBlocks.blockedDates,
            })
            .from(propertyCalendarBlocks)
            .where(
              and(
                inArray(propertyCalendarBlocks.propertyId, peerIds),
                or(
                  eq(propertyCalendarBlocks.reason, "BOOKED"),
                  isNotNull(propertyCalendarBlocks.externalSource)
                ),
                sql`${propertyCalendarBlocks.blockedDates} && daterange(${input.startDate}::date, ${input.endDate}::date, '[)')`
              )
            )
            .limit(4000)
        : Promise.resolve<Array<{ propertyId: string; blockedDates: string }>>([]),
      input.searchDemandSurges
        ? Promise.resolve(input.searchDemandSurges)
        : queryMarketSearchCompression({
            city,
            stateProvince: state,
            startDate: input.startDate,
            endDate: input.endDate,
          }),
      Promise.all(
        externalProviders
          .filter((p) => p.isEnabled())
          .map((p) =>
            p
              .fetchDailyCompressionPercent({
                city,
                stateProvince: state,
                startDate: input.startDate,
                endDate: input.endDate,
              })
              .catch(() => ({} as Record<string, number>))
          )
      ),
    ]);

    const mergedExternal: Record<string, number> = {};
    for (const map of externalMaps) {
      for (const [date, pct] of Object.entries(map)) {
        if (typeof pct === "number" && Number.isFinite(pct) && pct > (mergedExternal[date] ?? 0)) {
          mergedExternal[date] = pct;
        }
      }
    }

    const result = computeNeighborhoodCompression({
      city,
      stateProvince: state,
      bedroomScope,
      peerPropertyIds: peerIds,
      peerBookedBlocks: peerBlocks,
      searchDemandSurges: searchSurges,
      externalCompressionByDate: mergedExternal,
      windowStart: input.startDate,
      windowEnd: input.endDate,
      demandSensitivity: sensitivity,
    });

    setCachedPulse(cacheKey, result);
    return result;
  } catch {
    return empty;
  }
}

export function formatMarketPulsePromptBlock(pulse: MarketPulseSummary | null | undefined): string[] {
  if (!pulse || pulse.compressionWindows.length === 0) return [];
  const lines = [
    "",
    `COOP MARKET PULSE — LIVE NEIGHBORHOOD OCCUPANCY & COMPRESSION (${pulse.city}, ${pulse.stateProvince}; ${pulse.peerListingCount} peer listings — ${pulse.bedroomScope}):`,
  ];
  for (const w of pulse.compressionWindows.slice(0, 6)) {
    const occPart =
      w.peakNeighborhoodOccupancyPercent > 0
        ? `${w.peakNeighborhoodOccupancyPercent}% neighborhood booked`
        : "guest search surge";
    const searchPart =
      w.searchSurgeRatio !== null ? `, ${w.searchSurgeRatio}× search volume` : "";
    lines.push(
      `- ${w.startDate} to ${w.endDate}: ${occPart}${searchPart} -> +${w.compressionLiftPercent}% live market compression`
    );
  }
  return lines;
}
