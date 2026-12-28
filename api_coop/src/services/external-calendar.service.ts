import { randomBytes } from "node:crypto";
import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { properties, propertyCalendarBlocks } from "../db/schema.js";

export type ExternalCalendarSource = "AIRBNB" | "VRBO" | "OWNERREZ";

export interface ParsedIcalEventRange {
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string; // YYYY-MM-DD (exclusive)
  summary: string | null;
}

export interface PropertyCalendarSyncResult {
  propertyId: string;
  airbnbEventsFound: number;
  vrboEventsFound: number;
  blocksImported: number;
  syncedAt: string;
  warnings: string[];
}

export interface ExternalAvailabilityCheckResult {
  checkedSources: ExternalCalendarSource[];
  available: boolean;
  conflict?: {
    source: ExternalCalendarSource;
    startDate: string;
    endDate: string;
  };
  warnings: string[];
}

const MAX_ICAL_BYTES = 2 * 1024 * 1024; // 2 MB cap
const ICAL_FETCH_TIMEOUT_MS = 4_000;

const ALLOWED_ICAL_HOST_SUFFIXES = [
  "airbnb.com",
  "airbnb.ca",
  "airbnb.co.uk",
  "vrbo.com",
  "homeaway.com",
  "expedia.com",
  "calendar.google.com",
  "lodgify.com",
  "guesty.com",
  "hospitable.com",
  "ownerrez.com",
  "orez.io",
  "hostaway.com",
  "uplisting.io",
] as const;

export function generateIcalExportToken(): string {
  return randomBytes(24).toString("hex");
}

function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function todayIsoUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoDateOffsetUtc(days: number): string {
  return addDaysIso(todayIsoUtc(), days);
}

export function rangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  return startA < endB && endA > startB;
}

export function isMockCalendarSimulatorEnabled(appEnv: string = env.APP_ENV): boolean {
  return appEnv === "local" || appEnv === "test";
}

function isHostAllowedForIcal(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(lower) || lower.includes(":")) {
    return false;
  }
  return ALLOWED_ICAL_HOST_SUFFIXES.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`)
  );
}

const MOCK_DATE_RANGE_PAIR_REGEX = /^(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

export function parseMockIcalDatesFromUrl(rawUrl: string | null | undefined): Array<{
  startDate: string;
  endDate: string;
}> {
  if (!rawUrl) return [];
  const trimmed = rawUrl.trim();
  if (
    !trimmed.startsWith("mock://airbnb") &&
    !trimmed.startsWith("mock://vrbo") &&
    !trimmed.startsWith("mock://ownerrez")
  ) {
    return [];
  }
  const qIdx = trimmed.indexOf("?");
  if (qIdx < 0) return [];
  const qs = new URLSearchParams(trimmed.slice(qIdx + 1));
  const datesParam = qs.get("dates");
  if (!datesParam) return [];

  const parsed: Array<{ startDate: string; endDate: string }> = [];
  for (const token of datesParam.split(",")) {
    const match = token.trim().match(MOCK_DATE_RANGE_PAIR_REGEX);
    if (!match) continue;
    const [, startDate, endDate] = match;
    if (startDate && endDate && startDate < endDate) {
      parsed.push({ startDate, endDate });
    }
  }
  return parsed;
}

export function buildMockIcalUrl(
  source: ExternalCalendarSource,
  customRanges: Array<{ startDate: string; endDate: string }>
): string {
  const base = source === "AIRBNB" ? "mock://airbnb" : "mock://vrbo";
  const unique = new Map<string, { startDate: string; endDate: string }>();
  for (const r of customRanges) {
    if (r.startDate < r.endDate) {
      unique.set(`${r.startDate}:${r.endDate}`, r);
    }
  }
  const sorted = Array.from(unique.values()).sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
  );
  if (sorted.length === 0) return base;
  return `${base}?dates=${sorted.map((r) => `${r.startDate}:${r.endDate}`).join(",")}`;
}

export function validateExternalIcalUrl(
  rawUrl: string | null | undefined,
  expectedSource?: ExternalCalendarSource,
  appEnv: string = env.APP_ENV
): { valid: true; normalized: string | null } | { valid: false; error: string } {
  if (rawUrl === null || rawUrl === undefined || rawUrl.trim() === "") {
    return { valid: true, normalized: null };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2000) {
    return { valid: false, error: "Calendar URL is too long." };
  }

  const isMockAirbnb =
    trimmed === "mock://airbnb" || trimmed.startsWith("mock://airbnb?");
  const isMockVrbo =
    trimmed === "mock://vrbo" || trimmed.startsWith("mock://vrbo?");

  if (isMockAirbnb || isMockVrbo) {
    if (!isMockCalendarSimulatorEnabled(appEnv)) {
      return {
        valid: false,
        error: "Mock calendar URLs are only allowed in local and test environments.",
      };
    }
    if (expectedSource === "AIRBNB" && !isMockAirbnb) {
      return { valid: false, error: "Use mock://airbnb for Airbnb mock calendar testing." };
    }
    if (expectedSource === "VRBO" && !isMockVrbo) {
      return { valid: false, error: "Use mock://vrbo for Vrbo mock calendar testing." };
    }
    const source: ExternalCalendarSource = isMockAirbnb ? "AIRBNB" : "VRBO";
    const customDates = parseMockIcalDatesFromUrl(trimmed);
    return { valid: true, normalized: buildMockIcalUrl(source, customDates) };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Enter a valid HTTPS calendar (.ics) URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "External calendar URLs must use HTTPS." };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Calendar URLs cannot include embedded credentials." };
  }

  if (!isHostAllowedForIcal(parsed.hostname)) {
    return {
      valid: false,
      error:
        "Calendar URL host must be an Airbnb, Vrbo/HomeAway, Google Calendar, or supported channel manager domain.",
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

// ---------------------------------------------------------------------------
// RFC 5545 iCal Parsing & Exporting
// ---------------------------------------------------------------------------

function parseIcalDateValue(rawValue: string): string | null {
  const cleaned = rawValue.trim();
  const match = cleaned.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!match) return null;
  const [, y, m, d] = match;
  const iso = `${y}-${m}-${d}`;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    return null;
  }
  return iso;
}

export function parseIcalBookedRanges(icsContent: string): ParsedIcalEventRange[] {
  // Unfold RFC 5545 folded lines (CRLF/LF followed by a single space or tab)
  const unfolded = icsContent.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const ranges: ParsedIcalEventRange[] = [];
  let inEvent = false;
  let dtStart: string | null = null;
  let dtEnd: string | null = null;
  let summary: string | null = null;
  let status: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      dtStart = null;
      dtEnd = null;
      summary = null;
      status = null;
      continue;
    }

    if (line === "END:VEVENT") {
      if (inEvent && dtStart && status !== "CANCELLED") {
        const endDate = dtEnd && dtEnd > dtStart ? dtEnd : addDaysIso(dtStart, 1);
        ranges.push({
          startDate: dtStart,
          endDate,
          summary,
        });
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;

    const propKey = line.slice(0, colonIndex).split(";")[0]?.toUpperCase();
    const propValue = line.slice(colonIndex + 1).trim();

    if (propKey === "DTSTART") {
      dtStart = parseIcalDateValue(propValue);
    } else if (propKey === "DTEND") {
      dtEnd = parseIcalDateValue(propValue);
    } else if (propKey === "SUMMARY") {
      summary = propValue
        .replace(/\\,/g, ",")
        .replace(/\\;/g, ";")
        .replace(/\\n/gi, " ")
        .slice(0, 180);
    } else if (propKey === "STATUS") {
      status = propValue.toUpperCase();
    }
  }

  return ranges;
}

function formatIcalDateCompact(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function escapeIcalText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function parsePgDateRange(pgRange: string): { startDate: string; endDate: string } | null {
  const match = pgRange.match(/^[[(](\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})[\])]$/);
  if (!match) return null;
  return { startDate: match[1]!, endDate: match[2]! };
}

export function generatePropertyIcalFeed(input: {
  propertyId: string;
  propertyTitle: string;
  blocks: Array<{
    id: string;
    blockedDates: string;
    reason: string;
    externalSource?: string | null;
  }>;
}): string {
  const dtStamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Vacation Marketplace//Property Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcalText(`VMP - ${input.propertyTitle}`)}`,
  ];

  // Export ONLY native VMP blocks (exclude imported Airbnb/Vrbo blocks to prevent sync loops)
  for (const block of input.blocks) {
    if (block.externalSource) continue;
    const parsed = parsePgDateRange(block.blockedDates);
    if (!parsed) continue;

    const summary =
      block.reason === "BOOKED"
        ? "Reserved (Vacation Marketplace)"
        : "Not Available (Vacation Marketplace)";

    lines.push(
      "BEGIN:VEVENT",
      `UID:vmp-${block.id}@vacationmarketplace.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${formatIcalDateCompact(parsed.startDate)}`,
      `DTEND;VALUE=DATE:${formatIcalDateCompact(parsed.endDate)}`,
      `SUMMARY:${escapeIcalText(summary)}`,
      "STATUS:CONFIRMED",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

// ---------------------------------------------------------------------------
// Fetching Feeds (Real HTTPS + Local/Test Mock Feeds)
// ---------------------------------------------------------------------------

function buildMockIcalRanges(
  source: ExternalCalendarSource,
  normalizedUrl: string
): ParsedIcalEventRange[] {
  const label =
    source === "AIRBNB" ? "Airbnb" : source === "VRBO" ? "Vrbo" : "OwnerRez";
  const customDates = parseMockIcalDatesFromUrl(normalizedUrl);
  const ranges: ParsedIcalEventRange[] = customDates.map((d) => ({
    startDate: d.startDate,
    endDate: d.endDate,
    summary: `${label} (Simulated Booking)`,
  }));

  // Keep default seeded mock window when no custom dates are specified
  if (ranges.length === 0) {
    if (source === "AIRBNB") {
      ranges.push({
        startDate: isoDateOffsetUtc(20),
        endDate: isoDateOffsetUtc(23),
        summary: "Airbnb (Mock Reserved)",
      });
    } else {
      ranges.push({
        startDate: isoDateOffsetUtc(35),
        endDate: isoDateOffsetUtc(38),
        summary: "Vrbo (Mock Reserved)",
      });
    }
  }
  return ranges;
}

export async function fetchExternalIcalRanges(
  url: string,
  source: ExternalCalendarSource
): Promise<ParsedIcalEventRange[]> {
  const validation = validateExternalIcalUrl(url, source);
  if (!validation.valid || !validation.normalized) {
    throw new Error(validation.valid ? "Empty calendar URL" : validation.error);
  }

  if (
    validation.normalized.startsWith("mock://airbnb") ||
    validation.normalized.startsWith("mock://vrbo") ||
    validation.normalized.startsWith("mock://ownerrez")
  ) {
    return buildMockIcalRanges(source, validation.normalized);
  }

  const res = await fetch(validation.normalized, {
    method: "GET",
    headers: {
      Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
      "User-Agent": "VacationMarketplace-CalendarSync/1.0",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(ICAL_FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`${source} calendar feed returned HTTP ${res.status}`);
  }

  // Re-validate final URL after any redirects to guard against open-redirect SSRF
  if (res.url) {
    const finalCheck = validateExternalIcalUrl(res.url);
    if (!finalCheck.valid) {
      throw new Error(`Calendar feed redirected to disallowed host: ${finalCheck.error}`);
    }
  }

  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > MAX_ICAL_BYTES) {
    throw new Error(`${source} calendar feed exceeds maximum allowed size`);
  }

  return parseIcalBookedRanges(text);
}

export async function fetchAndParseIcalUrl(url: string): Promise<ParsedIcalEventRange[]> {
  return fetchExternalIcalRanges(url, "OWNERREZ");
}

// ---------------------------------------------------------------------------
// Syncing External Ranges into property_calendar_blocks
// ---------------------------------------------------------------------------

async function replaceSourceCalendarBlocks(
  propertyId: string,
  source: ExternalCalendarSource,
  ranges: ParsedIcalEventRange[]
): Promise<number> {
  const today = todayIsoUtc();
  const activeRanges = ranges.filter((r) => r.endDate > today && r.endDate > r.startDate);

  // Deduplicate overlapping ranges from the same feed before inserting
  const sorted = [...activeRanges].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const merged: ParsedIcalEventRange[] = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && r.startDate <= prev.endDate) {
      if (r.endDate > prev.endDate) {
        prev.endDate = r.endDate;
      }
    } else {
      merged.push({ ...r });
    }
  }

  // Remove prior synced blocks for this specific external source
  await db
    .delete(propertyCalendarBlocks)
    .where(
      and(
        eq(propertyCalendarBlocks.propertyId, propertyId),
        eq(propertyCalendarBlocks.externalSource, source)
      )
    );

  const label =
    source === "AIRBNB" ? "Airbnb" : source === "VRBO" ? "Vrbo" : "OwnerRez";
  let imported = 0;

  for (const r of merged) {
    const halfOpenRange = `[${r.startDate},${r.endDate})`;
    const note = r.summary ? `${label}: ${r.summary}`.slice(0, 250) : `Booked on ${label}`;
    try {
      await db.insert(propertyCalendarBlocks).values({
        propertyId,
        blockedDates: halfOpenRange,
        reason: "OWNER_BLOCK",
        externalSource: source,
        notes: note,
      });
      imported += 1;
    } catch (err: unknown) {
      // Ignore PostgreSQL 23P01 exclusion violation if a native VMP booking or
      // the other external calendar already blocks overlapping dates
      const pgCode =
        typeof err === "object" && err !== null && "code" in err
          ? (err as { code?: string }).code
          : undefined;
      if (pgCode !== "23P01") {
        throw err;
      }
    }
  }

  return imported;
}

export async function syncPropertyExternalCalendars(
  propertyId: string
): Promise<PropertyCalendarSyncResult> {
  const [property] = await db
    .select({
      id: properties.id,
      airbnbIcalUrl: properties.airbnbIcalUrl,
      vrboIcalUrl: properties.vrboIcalUrl,
      ownerrezIcalUrl: properties.ownerrezIcalUrl,
    })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!property) {
    throw Object.assign(new Error("Property not found"), { statusCode: 404 });
  }

  const warnings: string[] = [];
  let airbnbEventsFound = 0;
  let vrboEventsFound = 0;
  let blocksImported = 0;

  if (property.airbnbIcalUrl) {
    try {
      const ranges = await fetchExternalIcalRanges(property.airbnbIcalUrl, "AIRBNB");
      airbnbEventsFound = ranges.length;
      blocksImported += await replaceSourceCalendarBlocks(property.id, "AIRBNB", ranges);
    } catch (err: unknown) {
      warnings.push(
        `Airbnb sync failed: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  } else {
    await db
      .delete(propertyCalendarBlocks)
      .where(
        and(
          eq(propertyCalendarBlocks.propertyId, property.id),
          eq(propertyCalendarBlocks.externalSource, "AIRBNB")
        )
      );
  }

  if (property.vrboIcalUrl) {
    try {
      const ranges = await fetchExternalIcalRanges(property.vrboIcalUrl, "VRBO");
      vrboEventsFound = ranges.length;
      blocksImported += await replaceSourceCalendarBlocks(property.id, "VRBO", ranges);
    } catch (err: unknown) {
      warnings.push(
        `Vrbo sync failed: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  } else {
    await db
      .delete(propertyCalendarBlocks)
      .where(
        and(
          eq(propertyCalendarBlocks.propertyId, property.id),
          eq(propertyCalendarBlocks.externalSource, "VRBO")
        )
      );
  }

  if (property.ownerrezIcalUrl) {
    try {
      const ranges = await fetchExternalIcalRanges(property.ownerrezIcalUrl, "OWNERREZ");
      blocksImported += await replaceSourceCalendarBlocks(property.id, "OWNERREZ", ranges);
    } catch (err: unknown) {
      warnings.push(
        `OwnerRez sync failed: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  }

  const syncedAt = new Date();
  await db
    .update(properties)
    .set({ externalCalendarSyncedAt: syncedAt, updatedAt: syncedAt })
    .where(eq(properties.id, property.id));

  return {
    propertyId: property.id,
    airbnbEventsFound,
    vrboEventsFound,
    blocksImported,
    syncedAt: syncedAt.toISOString(),
    warnings,
  };
}

export const DEFAULT_CALENDAR_STALE_MS = 5 * 60 * 1000;

const inFlightCalendarRefreshes = new Map<string, Promise<boolean>>();

export function isExternalCalendarStale(input: {
  airbnbIcalUrl: string | null | undefined;
  vrboIcalUrl: string | null | undefined;
  ownerrezIcalUrl?: string | null | undefined;
  externalCalendarSyncedAt: Date | null | undefined;
  maxAgeMs?: number;
}): boolean {
  if (!input.airbnbIcalUrl && !input.vrboIcalUrl && !input.ownerrezIcalUrl) {
    return false;
  }
  const maxAge = input.maxAgeMs ?? DEFAULT_CALENDAR_STALE_MS;
  const lastSyncMs = input.externalCalendarSyncedAt?.getTime() ?? 0;
  return !(lastSyncMs > 0 && Date.now() - lastSyncMs < maxAge);
}

export async function syncPropertyExternalCalendarsIfStale(input: {
  propertyId: string;
  airbnbIcalUrl: string | null | undefined;
  vrboIcalUrl: string | null | undefined;
  ownerrezIcalUrl?: string | null | undefined;
  externalCalendarSyncedAt: Date | null | undefined;
  maxAgeMs?: number;
}): Promise<boolean> {
  if (!isExternalCalendarStale(input)) {
    return false;
  }

  const existing = inFlightCalendarRefreshes.get(input.propertyId);
  if (existing) {
    return existing;
  }

  const refreshPromise = syncPropertyExternalCalendars(input.propertyId)
    .then(() => true)
    .catch((err) => {
      console.warn(`On-demand external calendar refresh failed for ${input.propertyId}:`, err);
      return false;
    })
    .finally(() => {
      inFlightCalendarRefreshes.delete(input.propertyId);
    });

  inFlightCalendarRefreshes.set(input.propertyId, refreshPromise);
  return refreshPromise;
}

export async function syncAllExternalCalendars(): Promise<{
  checked: number;
  synced: number;
  failed: number;
}> {
  const connectedProperties = await db
    .select({
      id: properties.id,
      ownerrezPropertyId: properties.ownerrezPropertyId,
      airbnbIcalUrl: properties.airbnbIcalUrl,
      vrboIcalUrl: properties.vrboIcalUrl,
      ownerrezIcalUrl: properties.ownerrezIcalUrl,
    })
    .from(properties)
    .where(
      and(
        eq(properties.status, "ACTIVE"),
        or(
          isNotNull(properties.airbnbIcalUrl),
          isNotNull(properties.vrboIcalUrl),
          isNotNull(properties.ownerrezIcalUrl),
          isNotNull(properties.ownerrezPropertyId)
        )
      )
    );

  let synced = 0;
  let failed = 0;

  for (const prop of connectedProperties) {
    try {
      let hadWarning = false;
      if (prop.ownerrezPropertyId) {
        const { syncOwnerRezPropertyCalendar, syncOwnerRezPropertyRates } = await import(
          "./ownerrez.service.js"
        );
        const orzRes = await syncOwnerRezPropertyCalendar(prop.id);
        if (orzRes.warnings.length > 0) hadWarning = true;
        await syncOwnerRezPropertyRates(prop.id).catch(() => {});
      }
      if (prop.airbnbIcalUrl || prop.vrboIcalUrl || (!prop.ownerrezPropertyId && prop.ownerrezIcalUrl)) {
        const result = await syncPropertyExternalCalendars(prop.id);
        if (result.warnings.length > 0) hadWarning = true;
      }
      if (hadWarning) {
        failed += 1;
      } else {
        synced += 1;
      }
    } catch (err) {
      failed += 1;
      console.error(`Failed to sync external calendars for property ${prop.id}:`, err);
    }
  }

  return {
    checked: connectedProperties.length,
    synced,
    failed,
  };
}

// ---------------------------------------------------------------------------
// Live Pre-Booking Availability Verification (Airbnb & Vrbo)
// ---------------------------------------------------------------------------

export async function verifyExternalAvailabilityBeforeBooking(input: {
  propertyId: string;
  airbnbIcalUrl: string | null | undefined;
  vrboIcalUrl: string | null | undefined;
  ownerrezIcalUrl?: string | null | undefined;
  checkIn: string;
  checkOut: string;
}): Promise<ExternalAvailabilityCheckResult> {
  const sources: Array<{ source: ExternalCalendarSource; url: string }> = [];
  if (input.airbnbIcalUrl) {
    sources.push({ source: "AIRBNB", url: input.airbnbIcalUrl });
  }
  if (input.vrboIcalUrl) {
    sources.push({ source: "VRBO", url: input.vrboIcalUrl });
  }
  if (input.ownerrezIcalUrl) {
    sources.push({ source: "OWNERREZ", url: input.ownerrezIcalUrl });
  }

  if (sources.length === 0) {
    return { checkedSources: [], available: true, warnings: [] };
  }

  const checkedSources: ExternalCalendarSource[] = [];
  const warnings: string[] = [];

  const outcomes = await Promise.all(
    sources.map(async ({ source, url }) => {
      try {
        const ranges = await fetchExternalIcalRanges(url, source);
        checkedSources.push(source);
        const overlapping = ranges.find((r) =>
          rangesOverlap(input.checkIn, input.checkOut, r.startDate, r.endDate)
        );
        return { source, ranges, overlapping };
      } catch (err: unknown) {
        const msg = `${source} live check unavailable: ${
          err instanceof Error ? err.message : "unknown error"
        }`;
        warnings.push(msg);
        console.warn(msg);
        return { source, ranges: null, overlapping: undefined };
      }
    })
  );

  for (const outcome of outcomes) {
    if (outcome.overlapping) {
      // Best-effort persist newly discovered external blocks so the calendar UI updates too
      if (outcome.ranges) {
        void replaceSourceCalendarBlocks(
          input.propertyId,
          outcome.source,
          outcome.ranges
        ).catch(() => {});
      }

      const providerLabel =
        outcome.source === "AIRBNB"
          ? "Airbnb"
          : outcome.source === "VRBO"
            ? "Vrbo"
            : "OwnerRez";
      throw Object.assign(
        new Error(
          `Those dates are no longer available — they are already booked on ${providerLabel} (${outcome.overlapping.startDate} to ${outcome.overlapping.endDate}).`
        ),
        { statusCode: 409 }
      );
    }
  }

  // Update last-checked timestamp if at least one live feed responded
  if (checkedSources.length > 0) {
    try {
      await db
        .update(properties)
        .set({ externalCalendarSyncedAt: sql`NOW()` })
        .where(eq(properties.id, input.propertyId));
    } catch {
      // Non-fatal timestamp update failure
    }
  }

  return {
    checkedSources,
    available: true,
    warnings,
  };
}
