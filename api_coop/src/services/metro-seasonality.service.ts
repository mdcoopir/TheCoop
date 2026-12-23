import { env } from "../config/env.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";

export type MetroMarketType =
  | "DESTINATION_RESORT"
  | "WEEKEND_GETAWAY"
  | "URBAN_BUSINESS"
  | "SKI_MOUNTAIN"
  | "BEACH_SEASONAL";

export interface MetroSeasonalityProfile {
  city: string;
  stateProvince: string;
  marketType: MetroMarketType;
  /** 12 monthly demand multipliers [Jan..Dec], normalized around annual average 1.00. */
  monthlyIndices: number[];
  /** 7-day % adjustments (0=Sun..6=Sat) relative to midweek weekday baseline. */
  dayOfWeekCurve: Record<number, number>;
  summary: string;
  webGrounded: boolean;
  cachedAt: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const METRO_CACHE_TTL_MS = 30 * MS_PER_DAY;
const METRO_FETCH_TIMEOUT_MS = 28_000;
const MAX_METRO_CACHE = 500;

interface CacheEntry {
  profile: MetroSeasonalityProfile;
  expiresAt: number;
}

const metroSeasonalityCache = new Map<string, CacheEntry>();
const inFlightMetroRequests = new Map<string, Promise<MetroSeasonalityProfile | null>>();

export function clearMetroSeasonalityCache(): void {
  metroSeasonalityCache.clear();
  inFlightMetroRequests.clear();
}

function getCachedMetro(key: string): {
  fresh: MetroSeasonalityProfile | null;
  stale: MetroSeasonalityProfile | null;
} {
  const entry = metroSeasonalityCache.get(key);
  if (!entry) return { fresh: null, stale: null };
  if (Date.now() > entry.expiresAt) {
    return { fresh: null, stale: entry.profile };
  }
  return { fresh: entry.profile, stale: null };
}

function setCachedMetro(key: string, profile: MetroSeasonalityProfile): void {
  if (metroSeasonalityCache.size >= MAX_METRO_CACHE) {
    const oldest = metroSeasonalityCache.keys().next().value;
    if (oldest !== undefined) metroSeasonalityCache.delete(oldest);
  }
  metroSeasonalityCache.set(key, {
    profile,
    expiresAt: Date.now() + METRO_CACHE_TTL_MS,
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref?.();
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function extractJsonObject(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const first = stripped.indexOf("{");
  const last = stripped.lastIndexOf("}");
  if (first >= 0 && last > first) return stripped.slice(first, last + 1);
  return stripped;
}

/**
 * Normalizes a 12-month demand curve so its annual average stays anchored at 1.00
 * while preserving relative peak-to-trough amplitude and clamping outliers to [0.55, 1.85].
 */
export function normalizeMonthlySeasonalityCurve(raw: number[]): number[] | null {
  if (!Array.isArray(raw) || raw.length !== 12) return null;
  if (!raw.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0.35 && n <= 2.5)) {
    return null;
  }
  const mean = raw.reduce((a, b) => a + b, 0) / 12;
  if (!Number.isFinite(mean) || mean <= 0) return null;
  return raw.map((n) => {
    const normalized = n / mean;
    return Number(Math.max(0.55, Math.min(1.85, normalized)).toFixed(3));
  });
}

export function sanitizeDayOfWeekCurve(
  raw: Record<string, unknown> | null | undefined
): Record<number, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<number, number> = {};
  let count = 0;
  for (let d = 0; d <= 6; d++) {
    const v = raw[String(d)];
    if (typeof v === "number" && Number.isFinite(v)) {
      out[d] = Math.max(-20, Math.min(35, Math.round(v)));
      count += 1;
    }
  }
  return count === 7 ? out : null;
}

/**
 * Exponential Moving Average (EMA) smoothing for 30-day metro seasonality refreshes.
 * Blends 70% previous verified curve + 30% fresh curve and caps single-refresh shifts
 * (±0.06 on monthly indices, ±3% on day-of-week curves) to prevent rate whiplash.
 */
export function blendMetroSeasonalityCurves(
  previous: Pick<MetroSeasonalityProfile, "monthlyIndices" | "dayOfWeekCurve">,
  fresh: Pick<MetroSeasonalityProfile, "monthlyIndices" | "dayOfWeekCurve">,
  previousWeight = 0.7
): { monthlyIndices: number[]; dayOfWeekCurve: Record<number, number> } {
  const wPrev = Math.max(0, Math.min(0.95, previousWeight));
  const wFresh = 1 - wPrev;

  const rawBlendedMonths = previous.monthlyIndices.map((prevVal, idx) => {
    const nextVal = fresh.monthlyIndices[idx] ?? prevVal;
    const ema = prevVal * wPrev + nextVal * wFresh;
    const clampedDelta = Math.max(-0.06, Math.min(0.06, ema - prevVal));
    return Number((prevVal + clampedDelta).toFixed(4));
  });
  const monthlyIndices =
    normalizeMonthlySeasonalityCurve(rawBlendedMonths) ?? previous.monthlyIndices;

  const dayOfWeekCurve: Record<number, number> = {};
  for (let d = 0; d <= 6; d++) {
    const prevDow = previous.dayOfWeekCurve[d] ?? 0;
    const nextDow = fresh.dayOfWeekCurve[d] ?? prevDow;
    const ema = Math.round(prevDow * wPrev + nextDow * wFresh);
    const clampedDelta = Math.max(-3, Math.min(3, ema - prevDow));
    dayOfWeekCurve[d] = Math.max(-20, Math.min(35, prevDow + clampedDelta));
  }

  return { monthlyIndices, dayOfWeekCurve };
}

/**
 * Fetches and caches (30 days per city/state) a grounded 12-month seasonality curve [Jan..Dec]
 * and 7-day demand curve (Sun..Sat) for the target STR metro.
 * Eliminates LLM run-to-run variance and enables smooth day-by-day interpolation.
 */
export async function fetchMetroSeasonalityProfile(input: {
  city: string;
  stateProvince: string;
  forceFetch?: boolean | undefined;
  previousProfile?: MetroSeasonalityProfile | null | undefined;
}): Promise<MetroSeasonalityProfile | null> {
  const city = input.city.trim();
  const state = input.stateProvince.trim().toUpperCase();
  if (!city || !state) return null;
  if (env.NODE_ENV === "test" && !input.forceFetch) return null;

  const cacheKey = `${city.toLowerCase()}|${state}`;
  const { fresh: cached, stale } = getCachedMetro(cacheKey);
  if (cached) return cached;

  const existingInFlight = inFlightMetroRequests.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const priorProfile = input.previousProfile ?? stale;

  const prompt = [
    "You are an AirDNA / PriceLabs Short-Term Rental Market Seasonality Analyst.",
    `Use Google Search to research ACTUAL monthly ADR and occupancy seasonality (Jan through Dec) plus day-of-week (Sun through Sat) pricing spreads for vacation rentals in ${city}, ${state}.`,
    "",
    "RULES:",
    "1. monthlyIndices MUST be an array of 12 decimal numbers [Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, Dec] whose average is ~1.00, representing typical NON-HOLIDAY monthly weekday ADR relative to the annual mean (e.g. 0.72 in deep off-season troughs, 1.00 in shoulder months, 1.25–1.55 in peak months).",
    "   - CRITICAL: EXCLUDE major holiday spike weeks (especially Christmas & New Year's week Dec 23–Jan 2, and Thanksgiving week) from the base Nov and Dec monthly indices — those peak weeks are layered separately as holiday spikes! December's index MUST reflect typical non-holiday early-to-mid December (Dec 1–18) demand (e.g. ~0.82–0.88 pre-holiday lull in Orlando/Kissimmee FL, vs. ~1.05–1.12 for Branson MO where Christmas shows run all month).",
    "   - Be strictly faithful to local destination calendars! Examples:",
    "     * Kissimmee/Orlando FL: Jan is post-holiday low (~0.80), Feb rises (~0.98), Mar–Apr Spring Break/Easter peak (~1.20–1.25), May shoulder (~0.95), Jun–Jul summer (~1.08–1.15), Aug drops sharply mid-month back-to-school (~0.86), Sep–Oct annual trough (~0.75–0.80), Nov non-holiday shoulder (~0.90), Dec non-holiday pre-Christmas lull (~0.85).",
    "     * Branson MO: Jan–Feb deep winter trough (~0.68–0.72), Mar–May spring shoulder (~0.88–0.98), Jun–Jul summer lake peak (~1.38–1.50), Aug late-summer cooldown (~1.02), Sep–Oct fall foliage/shoulder (~1.02–1.08), Nov–Dec Ozark Mountain Christmas show season (~1.08–1.14, excluding Christmas week spike).",
    "2. dayOfWeekCurve MUST map string keys '0' (Sun) through '6' (Sat) to integer % adjustments relative to midweek average (Mon–Wed around -4 to 0, Thu around 0 to +5, Fri & Sat reflecting true local weekend premium: +8 to +14 for 7-day destination resorts like Orlando/Disney, +18 to +28 for drive-to weekend markets like Branson/cabins/lakes).",
    "3. Classify marketType as one of: DESTINATION_RESORT, WEEKEND_GETAWAY, URBAN_BUSINESS, SKI_MOUNTAIN, BEACH_SEASONAL.",
    "",
    "Return ONLY valid JSON with shape:",
    `{ "marketType": string, "monthlyIndices": [number, ...12], "dayOfWeekCurve": { "0": number, "1": number, "2": number, "3": number, "4": number, "5": number, "6": number }, "summary": string }`,
  ].join("\n");

  const run = (async (): Promise<MetroSeasonalityProfile | null> => {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: GEMINI_CHAT_MODEL,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            responseMimeType: "application/json",
            temperature: 0,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        METRO_FETCH_TIMEOUT_MS,
        "Vertex AI metro seasonality curve"
      );
      const text = (response.text ?? "").trim();
      if (!text) return priorProfile ?? null;
      const parsed = JSON.parse(extractJsonObject(text)) as {
        marketType?: string;
        monthlyIndices?: number[];
        dayOfWeekCurve?: Record<string, unknown>;
        summary?: string;
      };

      const rawMonthlyIndices = normalizeMonthlySeasonalityCurve(parsed.monthlyIndices ?? []);
      const rawDayOfWeekCurve = sanitizeDayOfWeekCurve(parsed.dayOfWeekCurve);
      if (!rawMonthlyIndices || !rawDayOfWeekCurve) return priorProfile ?? null;

      const smoothed = priorProfile
        ? blendMetroSeasonalityCurves(priorProfile, {
            monthlyIndices: rawMonthlyIndices,
            dayOfWeekCurve: rawDayOfWeekCurve,
          })
        : { monthlyIndices: rawMonthlyIndices, dayOfWeekCurve: rawDayOfWeekCurve };
      const { monthlyIndices, dayOfWeekCurve } = smoothed;

      const validTypes: MetroMarketType[] = [
        "DESTINATION_RESORT",
        "WEEKEND_GETAWAY",
        "URBAN_BUSINESS",
        "SKI_MOUNTAIN",
        "BEACH_SEASONAL",
      ];
      const marketType = validTypes.includes(parsed.marketType as MetroMarketType)
        ? (parsed.marketType as MetroMarketType)
        : "DESTINATION_RESORT";

      const meta = (response as any)?.candidates?.[0]?.groundingMetadata;
      const webGrounded =
        (Array.isArray(meta?.groundingChunks) && meta.groundingChunks.length > 0) ||
        (Array.isArray(meta?.webSearchQueries) && meta.webSearchQueries.length > 0);

      const profile: MetroSeasonalityProfile = {
        city,
        stateProvince: state,
        marketType,
        monthlyIndices,
        dayOfWeekCurve,
        summary:
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 260)
            : `Grounded 12-month seasonality and 7-day demand profile for ${city}, ${state}.`,
        webGrounded,
        cachedAt: new Date().toISOString(),
      };
      setCachedMetro(cacheKey, profile);
      return profile;
    } catch (err) {
      console.warn(`Metro seasonality lookup failed for ${city}, ${state}:`, err);
      return priorProfile ?? null;
    } finally {
      inFlightMetroRequests.delete(cacheKey);
    }
  })();

  inFlightMetroRequests.set(cacheKey, run);
  return run;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatMetroSeasonalityPromptBlock(
  metro: MetroSeasonalityProfile | null
): string[] {
  if (!metro) return [];
  const monthStr = metro.monthlyIndices
    .map((m, idx) => `${MONTH_NAMES[idx]}=${m.toFixed(2)}×`)
    .join(", ");
  const dowStr = DOW_NAMES.map((label, idx) => {
    const pct = metro.dayOfWeekCurve[idx] ?? 0;
    return `${label}=${pct >= 0 ? "+" : ""}${pct}%`;
  }).join(", ");
  return [
    "",
    `VERIFIED METRO SEASONALITY & 7-DAY CURVE (${metro.city}, ${metro.stateProvince} — ${metro.marketType}):`,
    `- Monthly demand curve (interpolated day-by-day automatically by our engine): ${monthStr}`,
    `- 7-day demand curve (applied automatically by our engine): ${dowStr}`,
    "- IMPORTANT: Because our engine interpolates this verified 12-month curve day-by-day, keep seasonalSuggestions focused on broad reference seasons consistent with this curve PLUS short 1–14 night holiday & local event spikes!",
  ];
}
