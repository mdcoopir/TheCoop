import { env } from "../config/env.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";

export type LocalEventCategory =
  | "HOLIDAY"
  | "RELIGIOUS_BREAK"
  | "CONVENTION"
  | "SPORTS"
  | "CONCERT"
  | "FESTIVAL";

export type LocalEventSource =
  | "HOLIDAY_CALENDAR"
  | "AI_LOCAL_DISCOVERY"
  | "TICKETMASTER"
  | "SEATGEEK";

export type LocalEventImpact = "HIGH" | "MEDIUM" | "LOW";

export interface LocalDemandEvent {
  name: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD exclusive (half-open [startDate, endDate))
  category: LocalEventCategory;
  impact: LocalEventImpact;
  source: LocalEventSource;
  venueOrArea?: string | undefined;
}

export interface LocalEventsQuery {
  city: string;
  stateProvince: string;
  postalCode?: string | null | undefined;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  /** Override whether AI Google Search local-event discovery runs (defaults to true outside NODE_ENV=test). */
  includeAiDiscovery?: boolean | undefined;
}

export interface LocalEventProvider {
  readonly source: LocalEventSource;
  isEnabled(query?: LocalEventsQuery): boolean;
  fetchEvents(query: LocalEventsQuery): Promise<LocalDemandEvent[]>;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const AI_EVENT_DISCOVERY_TIMEOUT_MS = 28_000;
const EXTERNAL_API_TIMEOUT_MS = 8_000;
const AI_CACHE_TTL_MS = 14 * MS_PER_DAY;
const EXTERNAL_CACHE_TTL_MS = 7 * MS_PER_DAY;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const aiEventsCache = new Map<string, CacheEntry<LocalDemandEvent[]>>();
const inFlightAiEventRequests = new Map<string, Promise<LocalDemandEvent[]>>();
const externalEventsCache = new Map<string, CacheEntry<LocalDemandEvent[]>>();

export function clearLocalEventsCaches(): void {
  aiEventsCache.clear();
  inFlightAiEventRequests.clear();
  externalEventsCache.clear();
}

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIsoDate(year: number, month1Based: number, day: number): string {
  return `${year}-${pad2(month1Based)}-${pad2(day)}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Nth weekday of a month (weekday: 0=Sun..6=Sat, nth: 1..5) */
function nthWeekdayOfMonth(year: number, month1Based: number, weekday: number, nth: number): string {
  const firstDow = new Date(Date.UTC(year, month1Based - 1, 1)).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return toIsoDate(year, month1Based, day);
}

/** Last weekday of a month (weekday: 0=Sun..6=Sat) */
function lastWeekdayOfMonth(year: number, month1Based: number, weekday: number): string {
  const lastDate = new Date(Date.UTC(year, month1Based, 0));
  const lastDay = lastDate.getUTCDate();
  const lastDow = lastDate.getUTCDay();
  const offset = (lastDow - weekday + 7) % 7;
  return toIsoDate(year, month1Based, lastDay - offset);
}

/** Meeus/Jones/Butcher Gregorian Easter Sunday calculation */
export function computeGregorianEasterIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toIsoDate(year, month, day);
}

/** Verified Passover 8-night travel windows (15 Nisan evening through end of Chol HaMoed / 8th day) */
const PASSOVER_WINDOWS_BY_YEAR: Record<number, { startDate: string; endDate: string }> = {
  2025: { startDate: "2025-04-12", endDate: "2025-04-21" },
  2026: { startDate: "2026-04-01", endDate: "2026-04-10" },
  2027: { startDate: "2027-04-21", endDate: "2027-04-30" },
  2028: { startDate: "2028-04-10", endDate: "2028-04-19" },
  2029: { startDate: "2029-03-30", endDate: "2029-04-08" },
  2030: { startDate: "2030-04-17", endDate: "2030-04-26" },
  2031: { startDate: "2031-04-07", endDate: "2031-04-16" },
  2032: { startDate: "2032-03-26", endDate: "2032-04-04" },
  2033: { startDate: "2033-04-13", endDate: "2033-04-22" },
  2034: { startDate: "2034-04-03", endDate: "2034-04-12" },
  2035: { startDate: "2035-04-23", endDate: "2035-05-02" },
};

/**
 * Generates deterministic U.S. federal, travel, and religious holiday demand windows
 * intersecting `[startDate, endDate)`.
 */
export function buildUsTravelHolidayEvents(
  startDate: string,
  endDate: string,
  stateProvince = ""
): LocalDemandEvent[] {
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  if (!Number.isFinite(startYear) || !Number.isFinite(endYear) || startYear > endYear) {
    return [];
  }

  const state = stateProvince.trim().toUpperCase();
  const isPassoverPeakState = ["FL", "NY", "NJ", "CA", "AZ", "CO", "UT"].includes(state);
  const events: LocalDemandEvent[] = [];

  for (let y = startYear - 1; y <= endYear; y++) {
    const mlkMon = nthWeekdayOfMonth(y, 1, 1, 3);
    const presMon = nthWeekdayOfMonth(y, 2, 1, 3);
    const easterSun = computeGregorianEasterIso(y);
    const memMon = lastWeekdayOfMonth(y, 5, 1);
    const laborMon = nthWeekdayOfMonth(y, 9, 1, 1);
    const columbusMon = nthWeekdayOfMonth(y, 10, 1, 2);
    const thanksgivingThu = nthWeekdayOfMonth(y, 11, 4, 4);

    // Juneteenth (June 19) — build a 3-night holiday weekend window around June 19
    const jun19 = toIsoDate(y, 6, 19);
    const jun19Dow = new Date(`${jun19}T00:00:00Z`).getUTCDay();
    const junStart =
      jun19Dow === 0
        ? addDaysIso(jun19, -2) // Fri-Sun
        : jun19Dow === 6
          ? addDaysIso(jun19, -2) // Thu-Sun
          : jun19Dow === 5
            ? addDaysIso(jun19, -1) // Thu-Sat
            : addDaysIso(jun19, -1);
    const junEnd = addDaysIso(junStart, 3);

    // Independence Day (July 4) — 4-night peak window covering Jul 4 + adjacent weekend
    const jul4 = toIsoDate(y, 7, 4);
    const jul4Dow = new Date(`${jul4}T00:00:00Z`).getUTCDay();
    const jul4Start =
      jul4Dow === 0
        ? toIsoDate(y, 7, 2) // Fri Jul 2 - Tue Jul 6 (nights Jul 2,3,4,5)
        : jul4Dow === 1
          ? toIsoDate(y, 7, 1) // Fri Jul 1 - Tue Jul 5
          : jul4Dow === 6
            ? toIsoDate(y, 7, 2) // Thu Jul 2 - Sun Jul 5
            : toIsoDate(y, 7, 3);
    const jul4End = addDaysIso(jul4Start, 4);

    const yearEvents: LocalDemandEvent[] = [
      {
        name: "MLK Jr. Day Weekend",
        startDate: addDaysIso(mlkMon, -3), // Fri-Mon
        endDate: mlkMon,
        category: "HOLIDAY",
        impact: "MEDIUM",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Presidents' Day Weekend",
        startDate: addDaysIso(presMon, -3), // Fri-Mon
        endDate: presMon,
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Easter Holiday Weekend",
        startDate: addDaysIso(easterSun, -3), // Thu-Mon
        endDate: addDaysIso(easterSun, 1),
        category: "RELIGIOUS_BREAK",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Memorial Day Weekend",
        startDate: addDaysIso(memMon, -3), // Fri-Mon
        endDate: memMon,
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Juneteenth Holiday Weekend",
        startDate: junStart,
        endDate: junEnd,
        category: "HOLIDAY",
        impact: "MEDIUM",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Independence Day (July 4th) Holiday",
        startDate: jul4Start,
        endDate: jul4End,
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Labor Day Weekend",
        startDate: addDaysIso(laborMon, -3), // Fri-Mon
        endDate: laborMon,
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Indigenous Peoples' / Columbus Day Weekend",
        startDate: addDaysIso(columbusMon, -3), // Fri-Mon
        endDate: columbusMon,
        category: "HOLIDAY",
        impact: "MEDIUM",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Thanksgiving Holiday Week",
        startDate: addDaysIso(thanksgivingThu, -2), // Tue-Sun (nights Tue-Sat)
        endDate: addDaysIso(thanksgivingThu, 3),
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Christmas & New Year's Peak Week",
        startDate: toIsoDate(y, 12, 23),
        endDate: toIsoDate(y + 1, 1, 2),
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
    ];

    const passover = PASSOVER_WINDOWS_BY_YEAR[y];
    if (passover) {
      yearEvents.push({
        name: "Passover School & Family Travel Break",
        startDate: passover.startDate,
        endDate: passover.endDate,
        category: "RELIGIOUS_BREAK",
        impact: isPassoverPeakState ? "HIGH" : "MEDIUM",
        source: "HOLIDAY_CALENDAR",
      });
    }

    for (const ev of yearEvents) {
      if (ev.endDate > startDate && ev.startDate < endDate) {
        events.push(ev);
      }
    }
  }

  return events;
}

export const HolidayCalendarProvider: LocalEventProvider = {
  source: "HOLIDAY_CALENDAR",
  isEnabled: () => true,
  async fetchEvents(query: LocalEventsQuery): Promise<LocalDemandEvent[]> {
    return buildUsTravelHolidayEvents(query.startDate, query.endDate, query.stateProvince);
  },
};

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref?.();
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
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
  if (first >= 0 && last > first) {
    return stripped.slice(first, last + 1);
  }
  return stripped;
}

function sanitizeParsedEvent(
  raw: unknown,
  source: LocalEventSource,
  minDate: string,
  maxDate: string
): LocalDemandEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 90) : "";
  const startDate = typeof r.startDate === "string" ? r.startDate.trim() : "";
  let endDate = typeof r.endDate === "string" ? r.endDate.trim() : "";
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate <= startDate) {
    endDate = addDaysIso(startDate, 1);
  }
  if (endDate <= minDate || startDate >= maxDate) return null;

  // Guard against AI turning a whole season into a "local event" (cap at 14 nights)
  const spanDays = Math.round(
    (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / MS_PER_DAY
  );
  if (!Number.isFinite(spanDays) || spanDays < 1 || spanDays > 14) return null;

  const validCategories: LocalEventCategory[] = [
    "HOLIDAY",
    "RELIGIOUS_BREAK",
    "CONVENTION",
    "SPORTS",
    "CONCERT",
    "FESTIVAL",
  ];
  const category = validCategories.includes(r.category as LocalEventCategory)
    ? (r.category as LocalEventCategory)
    : "FESTIVAL";
  const impact: LocalEventImpact =
    r.impact === "HIGH" || r.impact === "MEDIUM" || r.impact === "LOW"
      ? r.impact
      : "MEDIUM";
  const venueOrArea =
    typeof r.venueOrArea === "string" && r.venueOrArea.trim()
      ? r.venueOrArea.trim().slice(0, 80)
      : undefined;

  return {
    name,
    startDate,
    endDate,
    category,
    impact,
    source,
    ...(venueOrArea ? { venueOrArea } : {}),
  };
}

/**
 * Option 1: City-cached Gemini + Google Search Local Event Discovery.
 * Researches major conventions, expos, marathons, youth sports championships, and regional festivals
 * within the property's metro area and caches them for 14 days per city/state.
 */
export const AiLocalEventsProvider: LocalEventProvider = {
  source: "AI_LOCAL_DISCOVERY",
  isEnabled(query?: LocalEventsQuery): boolean {
    if (query?.includeAiDiscovery === false) return false;
    if (query?.includeAiDiscovery === true) return true;
    return env.NODE_ENV !== "test";
  },
  async fetchEvents(query: LocalEventsQuery): Promise<LocalDemandEvent[]> {
    const city = query.city.trim();
    const state = query.stateProvince.trim().toUpperCase();
    if (!city || !state) return [];

    const cacheKey = `${city.toLowerCase()}|${state}|${query.startDate.slice(0, 7)}|${query.endDate.slice(0, 7)}`;
    const cached = getCached(aiEventsCache, cacheKey);
    if (cached) return cached;

    const existingInFlight = inFlightAiEventRequests.get(cacheKey);
    if (existingInFlight) return existingInFlight;

    const prompt = [
      "You are a Short-Term Rental Local Demand & Event Intelligence Researcher.",
      `Use Google Search to find the 6 to 10 HIGHEST-IMPACT local travel events driving hotel and Airbnb lodging surges in and around ${city}, ${state} (including major nearby convention centers, theme parks, stadiums, and youth sports complexes within 25 miles) between ${query.startDate} and ${query.endDate}.`,
      "Focus specifically on NON-FEDERAL lodging-surge events that a standard holiday calendar misses:",
      "- Major conventions & trade expos (e.g. IAAPA Expo, DEMA, MEGACON, CES, SXSW, state fairs)",
      "- Major youth sports championships & marathons (e.g. AAU Volleyball, Cheer/Dance World Championships, runDisney half marathons, World Series youth baseball tournaments, NASCAR/motorsports)",
      "- Major destination festivals, bowl games, and recurring signature city events (e.g. Silver Dollar City festivals, Mardi Gras, Comic-Con, Music Festivals)",
      "Do NOT include standard U.S. federal holidays (Memorial Day, July 4th, Labor Day, Thanksgiving, Christmas, New Year's, Presidents' Day) — we already track those separately.",
      "Each event must have an exact verified startDate and exclusive endDate (YYYY-MM-DD, 1 to 14 nights max).",
      "Return ONLY valid JSON with shape:",
      `{ "events": [ { "name": string, "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD", "category": "CONVENTION" | "SPORTS" | "CONCERT" | "FESTIVAL", "impact": "HIGH" | "MEDIUM", "venueOrArea": string } ] }`,
    ].join("\n");

    const run = (async (): Promise<LocalDemandEvent[]> => {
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
          AI_EVENT_DISCOVERY_TIMEOUT_MS,
          "Vertex AI local event discovery"
        );
        const text = (response.text ?? "").trim();
        if (!text) return [];
        const parsed = JSON.parse(extractJsonObject(text)) as { events?: unknown[] };
        const valid = Array.isArray(parsed.events)
          ? parsed.events
              .map((e) =>
                sanitizeParsedEvent(e, "AI_LOCAL_DISCOVERY", query.startDate, query.endDate)
              )
              .filter((e): e is LocalDemandEvent => e !== null)
              .slice(0, 10)
          : [];
        setBoundedCache(aiEventsCache, cacheKey, valid, AI_CACHE_TTL_MS);
        return valid;
      } catch (err) {
        console.warn(`AI local event discovery failed for ${city}, ${state}:`, err);
        return [];
      } finally {
        inFlightAiEventRequests.delete(cacheKey);
      }
    })();

    inFlightAiEventRequests.set(cacheKey, run);
    return run;
  },
};

function mergeConsecutiveVenueEvents(events: LocalDemandEvent[]): LocalDemandEvent[] {
  if (events.length <= 1) return events;
  const sorted = [...events].sort((a, b) =>
    a.name.localeCompare(b.name) || a.startDate.localeCompare(b.startDate)
  );
  const merged: LocalDemandEvent[] = [];
  for (const ev of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.name.toLowerCase() === ev.name.toLowerCase() &&
      prev.source === ev.source &&
      ev.startDate <= addDaysIso(prev.endDate, 1)
    ) {
      if (ev.endDate > prev.endDate) prev.endDate = ev.endDate;
      if (ev.impact === "HIGH") prev.impact = "HIGH";
    } else {
      merged.push({ ...ev });
    }
  }
  return merged;
}

/**
 * Option 2A: Ticketmaster Discovery API v2 provider (activates when TICKETMASTER_API_KEY is configured).
 * Fetches high-relevance concerts, pro sports, and arena events in the property's market.
 */
export const TicketmasterEventsProvider: LocalEventProvider = {
  source: "TICKETMASTER",
  isEnabled(): boolean {
    return Boolean(env.TICKETMASTER_API_KEY);
  },
  async fetchEvents(query: LocalEventsQuery): Promise<LocalDemandEvent[]> {
    const apiKey = env.TICKETMASTER_API_KEY;
    if (!apiKey) return [];

    const city = query.city.trim();
    const state = query.stateProvince.trim().toUpperCase();
    const cacheKey = `tm|${city.toLowerCase()}|${state}|${query.startDate.slice(0, 7)}`;
    const cached = getCached(externalEventsCache, cacheKey);
    if (cached) return cached;

    const params = new URLSearchParams({
      apikey: apiKey,
      startDateTime: `${query.startDate}T00:00:00Z`,
      endDateTime: `${query.endDate}T23:59:59Z`,
      size: "60",
      sort: "relevance,desc",
      classificationName: "Music,Sports,Arts & Theatre",
    });
    if (typeof query.latitude === "number" && typeof query.longitude === "number") {
      params.set("latlong", `${query.latitude.toFixed(4)},${query.longitude.toFixed(4)}`);
      params.set("radius", "30");
      params.set("unit", "miles");
    } else if (city && state) {
      params.set("city", city);
      params.set("stateCode", state);
    } else {
      return [];
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), EXTERNAL_API_TIMEOUT_MS);
      timer.unref?.();
      const res = await fetch(
        `https://app.ticketmaster.com/discovery/v2/events.json?${params.toString()}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        _embedded?: {
          events?: Array<{
            name?: string;
            dates?: { start?: { localDate?: string }; end?: { localDate?: string } };
            classifications?: Array<{ segment?: { name?: string } }>;
            _embedded?: { venues?: Array<{ name?: string }> };
          }>;
        };
      };

      const rawEvents = data?._embedded?.events ?? [];
      const parsed: LocalDemandEvent[] = [];
      for (const item of rawEvents) {
        const name = item.name?.trim();
        const localDate = item.dates?.start?.localDate;
        if (!name || !localDate || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) continue;
        const endDate =
          item.dates?.end?.localDate && item.dates.end.localDate > localDate
            ? addDaysIso(item.dates.end.localDate, 1)
            : addDaysIso(localDate, 1);
        const seg = (item.classifications?.[0]?.segment?.name ?? "").toLowerCase();
        const category: LocalEventCategory = seg.includes("sport")
          ? "SPORTS"
          : seg.includes("music")
            ? "CONCERT"
            : "FESTIVAL";
        const venue = item._embedded?.venues?.[0]?.name?.trim();
        const isMajorVenue =
          Boolean(venue) &&
          /(stadium|arena|center|centre|amphitheater|amphitheatre|dome|park|coliseum|speedway|convention)/i.test(
            venue ?? ""
          );
        parsed.push({
          name: name.slice(0, 90),
          startDate: localDate,
          endDate,
          category,
          impact: isMajorVenue ? "HIGH" : "MEDIUM",
          source: "TICKETMASTER",
          ...(venue ? { venueOrArea: venue.slice(0, 80) } : {}),
        });
      }

      const merged = mergeConsecutiveVenueEvents(parsed).slice(0, 10);
      setBoundedCache(externalEventsCache, cacheKey, merged, EXTERNAL_CACHE_TTL_MS);
      return merged;
    } catch (err) {
      console.warn(`Ticketmaster event lookup failed for ${city}, ${state}:`, err);
      return [];
    }
  },
};

/**
 * Option 2B: SeatGeek Public Events API v2 provider (activates when SEATGEEK_CLIENT_ID is configured).
 * Filters by SeatGeek's popularity score (>= 0.65) to focus on demand-moving arena/stadium events.
 */
export const SeatGeekEventsProvider: LocalEventProvider = {
  source: "SEATGEEK",
  isEnabled(): boolean {
    return Boolean(env.SEATGEEK_CLIENT_ID);
  },
  async fetchEvents(query: LocalEventsQuery): Promise<LocalDemandEvent[]> {
    const clientId = env.SEATGEEK_CLIENT_ID;
    if (!clientId) return [];

    const city = query.city.trim();
    const state = query.stateProvince.trim().toUpperCase();
    const cacheKey = `sg|${city.toLowerCase()}|${state}|${query.startDate.slice(0, 7)}`;
    const cached = getCached(externalEventsCache, cacheKey);
    if (cached) return cached;

    const params = new URLSearchParams({
      client_id: clientId,
      "datetime_utc.gte": `${query.startDate}T00:00:00`,
      "datetime_utc.lte": `${query.endDate}T23:59:59`,
      per_page: "60",
      sort: "score.desc",
    });
    if (env.SEATGEEK_CLIENT_SECRET) {
      params.set("client_secret", env.SEATGEEK_CLIENT_SECRET);
    }
    if (typeof query.latitude === "number" && typeof query.longitude === "number") {
      params.set("lat", query.latitude.toFixed(4));
      params.set("lon", query.longitude.toFixed(4));
      params.set("range", "30mi");
    } else if (city && state) {
      params.set("venue.city", city);
      params.set("venue.state", state);
    } else {
      return [];
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), EXTERNAL_API_TIMEOUT_MS);
      timer.unref?.();
      const res = await fetch(`https://api.seatgeek.com/2/events?${params.toString()}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        events?: Array<{
          short_title?: string;
          title?: string;
          type?: string;
          score?: number;
          datetime_local?: string;
          venue?: { name?: string };
        }>;
      };

      const parsed: LocalDemandEvent[] = [];
      for (const item of data.events ?? []) {
        const score = typeof item.score === "number" ? item.score : 0;
        if (score < 0.65) continue;
        const name = (item.short_title || item.title || "").trim();
        const localDate = (item.datetime_local ?? "").slice(0, 10);
        if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) continue;
        const typeStr = (item.type ?? "").toLowerCase();
        const category: LocalEventCategory =
          typeStr.includes("concert") || typeStr.includes("music")
            ? "CONCERT"
            : typeStr.includes("festival")
              ? "FESTIVAL"
              : "SPORTS";
        const venue = item.venue?.name?.trim();
        parsed.push({
          name: name.slice(0, 90),
          startDate: localDate,
          endDate: addDaysIso(localDate, 1),
          category,
          impact: score >= 0.8 ? "HIGH" : "MEDIUM",
          source: "SEATGEEK",
          ...(venue ? { venueOrArea: venue.slice(0, 80) } : {}),
        });
      }

      const merged = mergeConsecutiveVenueEvents(parsed).slice(0, 10);
      setBoundedCache(externalEventsCache, cacheKey, merged, EXTERNAL_CACHE_TTL_MS);
      return merged;
    } catch (err) {
      console.warn(`SeatGeek event lookup failed for ${city}, ${state}:`, err);
      return [];
    }
  },
};

const DEFAULT_PROVIDERS: LocalEventProvider[] = [
  HolidayCalendarProvider,
  AiLocalEventsProvider,
  TicketmasterEventsProvider,
  SeatGeekEventsProvider,
];

function impactRank(impact: LocalEventImpact): number {
  return impact === "HIGH" ? 3 : impact === "MEDIUM" ? 2 : 1;
}

function eventTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 3 &&
        ![
          "holiday",
          "weekend",
          "week",
          "day",
          "annual",
          "the",
          "and",
          "for",
          "break",
          "festival",
          "expo",
          "event",
          "peak",
          "season",
        ].includes(t)
    );
}

function areSimilarEventNames(a: string, b: string): boolean {
  const toksA = eventTokens(a);
  const toksB = eventTokens(b);
  if (toksA.length === 0 || toksB.length === 0) return false;
  const setB = new Set(toksB);
  const shared = toksA.filter((t) => setB.has(t));
  if (shared.length === 0) return false;
  // Same key name (e.g. "independence" / "passover" / "thanksgiving") or >= 50% token overlap
  if (shared.some((t) => t.length >= 6)) return true;
  return shared.length / Math.min(toksA.length, toksB.length) >= 0.5;
}

export function deduplicateLocalEvents(events: LocalDemandEvent[]): LocalDemandEvent[] {
  const deduped: LocalDemandEvent[] = [];
  for (const ev of events) {
    const existingIdx = deduped.findIndex((other) => {
      const overlaps = ev.startDate < other.endDate && ev.endDate > other.startDate;
      if (!overlaps) return false;
      return areSimilarEventNames(ev.name, other.name);
    });
    if (existingIdx === -1) {
      deduped.push({ ...ev });
    } else {
      const existing = deduped[existingIdx]!;
      // Prefer Holiday Calendar for holidays, otherwise higher impact
      if (
        existing.source !== "HOLIDAY_CALENDAR" &&
        (ev.source === "HOLIDAY_CALENDAR" || impactRank(ev.impact) > impactRank(existing.impact))
      ) {
        deduped[existingIdx] = { ...ev };
      }
    }
  }
  return deduped.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/**
 * Queries all enabled local event providers (Holiday Calendar, City-Cached AI Discovery,
 * Ticketmaster Discovery, SeatGeek) in parallel and returns deduplicated demand events.
 */
export async function fetchLocalEventsForMarket(
  query: LocalEventsQuery,
  providers: LocalEventProvider[] = DEFAULT_PROVIDERS
): Promise<LocalDemandEvent[]> {
  const active = providers.filter((p) => p.isEnabled(query));
  if (active.length === 0) return [];

  const settled = await Promise.allSettled(active.map((p) => p.fetchEvents(query)));
  const combined: LocalDemandEvent[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled" && Array.isArray(result.value)) {
      combined.push(...result.value);
    }
  }
  return deduplicateLocalEvents(combined);
}

/**
 * Formats verified holidays & local events into a compact prompt section for the AI pricing agent.
 */
export function formatLocalEventsPromptBlock(events: LocalDemandEvent[]): string[] {
  if (events.length === 0) return [];
  const lines = [
    "",
    "VERIFIED UPCOMING HOLIDAYS & LOCAL DESTINATION EVENTS (USE THESE EXACT DATES FOR EVENT SPIKE WINDOWS):",
  ];
  for (const ev of events.slice(0, 22)) {
    const venueSuffix = ev.venueOrArea ? ` @ ${ev.venueOrArea}` : "";
    lines.push(
      `- ${ev.startDate} to ${ev.endDate}: ${ev.name} [${ev.category}, ${ev.impact} impact, source=${ev.source}]${venueSuffix}`
    );
  }
  return lines;
}
