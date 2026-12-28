import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

export const PRICING_SOURCES = ["VMP", "OWNERREZ", "PRICELABS"] as const;
export type PricingSource = (typeof PRICING_SOURCES)[number];

export interface PriceLabsDailyRateInput {
  date: string;
  price: number;
  min_stay?: number | null | undefined;
  check_in?: boolean | null | undefined;
  check_out?: boolean | null | undefined;
}

export interface PriceLabsSyncIngestionResult {
  propertyId: string;
  daysIngested: number;
  rangesWritten: number;
  restrictionsWritten: number;
  syncedAt: string;
}

const PRICELABS_API_TIMEOUT_MS = 10_000;
const PRICELABS_USER_AGENT = "VacationMarketplace/1.0 (+https://vacationsmarketplace.com)";

function nextIsoDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export async function isPriceLabsPartnerApiConfigured(): Promise<boolean> {
  const { env } = await import("../config/env.js");
  return Boolean(env.PRICELABS_API_TOKEN);
}

export function verifyPriceLabsWebhookAuth(params: {
  rawBody: string;
  signedBodyHeader?: string | undefined;
  secretHeader?: string | undefined;
  apiToken?: string | undefined;
  webhookSecret?: string | undefined;
}): boolean {
  const key = params.webhookSecret ?? params.apiToken;
  if (!key) return true;

  // 1. Direct shared secret header match (if configured)
  if (params.secretHeader && params.webhookSecret) {
    const a = Buffer.from(params.secretHeader, "utf8");
    const b = Buffer.from(params.webhookSecret, "utf8");
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }

  // 2. PriceLabs HMAC-SHA256 body signature (hex or base64)
  if (params.signedBodyHeader) {
    const expectedHex = createHmac("sha256", key).update(params.rawBody, "utf8").digest("hex");
    const expectedB64 = createHmac("sha256", key).update(params.rawBody, "utf8").digest("base64");
    const provided = params.signedBodyHeader.trim();
    for (const candidate of [expectedHex, expectedB64]) {
      const a = Buffer.from(provided, "utf8");
      const b = Buffer.from(candidate, "utf8");
      if (a.length === b.length && timingSafeEqual(a, b)) return true;
    }
  }

  return false;
}

export async function pushListingAndCalendarToPriceLabs(
  propertyId: string
): Promise<{ pushed: boolean; warning?: string }> {
  const [{ db }, { properties, users, propertyCalendarBlocks }, { env }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
  ]);

  if (!env.PRICELABS_API_TOKEN) {
    return {
      pushed: false,
      warning:
        "PriceLabs RM Partner API token (PRICELABS_API_TOKEN) is not configured yet. Your listing is flagged for PriceLabs and ready to accept synced rates as soon as partner credentials are enabled.",
    };
  }

  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
      city: properties.city,
      stateProvince: properties.stateProvince,
      countryCode: properties.countryCode,
      lat: sql<number>`ST_Y(${properties.location}::geometry)`,
      lng: sql<number>`ST_X(${properties.location}::geometry)`,
      bedrooms: properties.bedrooms,
      baseNightlyRateCents: properties.baseNightlyRateCents,
      minNights: properties.minNights,
      pricelabsListingId: properties.pricelabsListingId,
      userToken: users.pricelabsUserToken,
      hostEmail: users.email,
    })
    .from(properties)
    .innerJoin(users, eq(properties.hostId, users.id))
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!row) {
    throw new Error("Property not found.");
  }

  const listingId = row.pricelabsListingId ?? row.id;
  const userToken = row.userToken ?? row.hostEmail;
  const apiBase = env.PRICELABS_API_BASE_URL.replace(/\/+$/, "");

  const headers = {
    "X-API-Key": env.PRICELABS_API_TOKEN,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": PRICELABS_USER_AGENT,
  };

  // 1. Register/update listing metadata in PriceLabs
  const listingRes = await fetch(`${apiBase}/listings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      listings: [
        {
          listing_id: listingId,
          user_token: userToken,
          name: row.title,
          latitude: row.lat,
          longitude: row.lng,
          city: row.city,
          state: row.stateProvince,
          country: row.countryCode,
          number_of_bedrooms: row.bedrooms,
          currency: "USD",
          status: "available",
        },
      ],
    }),
    signal: AbortSignal.timeout(PRICELABS_API_TIMEOUT_MS),
  });

  if (!listingRes.ok) {
    const errMsg = `PriceLabs /listings push failed (HTTP ${listingRes.status}).`;
    await db
      .update(properties)
      .set({ pricelabsSyncError: errMsg, updatedAt: new Date() })
      .where(eq(properties.id, row.id));
    return { pushed: false, warning: errMsg };
  }

  // 2. Push 730-day baseline calendar availability & base rate
  const blocks = await db
    .select({
      startDate: sql<string>`lower(${propertyCalendarBlocks.blockedDates})::text`,
      endDate: sql<string>`upper(${propertyCalendarBlocks.blockedDates})::text`,
    })
    .from(propertyCalendarBlocks)
    .where(eq(propertyCalendarBlocks.propertyId, row.id));

  const baseDollars = Math.max(1, Math.round(row.baseNightlyRateCents / 100));
  const today = new Date();
  const calendarDays: Array<{
    date: string;
    price: number;
    available_units: number;
    booked_units: number;
    min_stay: number;
  }> = [];

  for (let i = 0; i < 730; i += 1) {
    const d = new Date(today.getTime() + i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const isBlocked = blocks.some((b) => b.startDate <= iso && iso < b.endDate);
    calendarDays.push({
      date: iso,
      price: baseDollars,
      available_units: isBlocked ? 0 : 1,
      booked_units: isBlocked ? 1 : 0,
      min_stay: Math.max(1, row.minNights ?? 1),
    });
  }

  const calRes = await fetch(`${apiBase}/calendar`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      calendars: [
        {
          listing_id: listingId,
          currency: "USD",
          data: calendarDays,
        },
      ],
    }),
    signal: AbortSignal.timeout(PRICELABS_API_TIMEOUT_MS),
  });

  if (!calRes.ok) {
    const errMsg = `PriceLabs /calendar push failed (HTTP ${calRes.status}).`;
    await db
      .update(properties)
      .set({ pricelabsSyncError: errMsg, updatedAt: new Date() })
      .where(eq(properties.id, row.id));
    return { pushed: false, warning: errMsg };
  }

  await db
    .update(properties)
    .set({
      pricelabsListingId: listingId,
      pricelabsSyncedAt: new Date(),
      pricelabsSyncError: null,
      updatedAt: new Date(),
    })
    .where(eq(properties.id, row.id));

  return { pushed: true };
}

export async function ingestPriceLabsDailyPricing(input: {
  propertyId: string;
  rates: PriceLabsDailyRateInput[];
}): Promise<PriceLabsSyncIngestionResult> {
  const [{ db }, { properties, propertyRateOverrides, propertyDateRestrictions }] =
    await Promise.all([
      import("../db/index.js"),
      import("../db/schema.js"),
    ]);

  const now = new Date();
  const normalizedRates: Array<{
    date: string;
    cents: number;
    minNights: number | null;
    noCheckIn: boolean;
    noCheckOut: boolean;
  }> = [];

  for (const r of input.rates) {
    const dateStr = typeof r.date === "string" ? r.date.slice(0, 10) : "";
    const priceNum = Number(r.price);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Number.isFinite(priceNum) || priceNum <= 0) {
      continue;
    }
    const minNights =
      typeof r.min_stay === "number" && r.min_stay >= 1
        ? Math.min(365, Math.round(r.min_stay))
        : null;
    normalizedRates.push({
      date: dateStr,
      cents: Math.round(priceNum * 100),
      minNights,
      noCheckIn: r.check_in === false,
      noCheckOut: r.check_out === false,
    });
  }

  normalizedRates.sort((a, b) => a.date.localeCompare(b.date));

  const mergedRanges: Array<{
    startDate: string;
    endDate: string;
    nightlyRateCents: number;
    minNights: number | null;
  }> = [];

  const restrictions: Array<{
    restrictedDate: string;
    noCheckIn: boolean;
    noCheckOut: boolean;
  }> = [];

  for (const row of normalizedRates) {
    const prev = mergedRanges[mergedRanges.length - 1];
    if (
      prev &&
      prev.endDate === row.date &&
      prev.nightlyRateCents === row.cents &&
      prev.minNights === row.minNights
    ) {
      prev.endDate = nextIsoDay(row.date);
    } else {
      mergedRanges.push({
        startDate: row.date,
        endDate: nextIsoDay(row.date),
        nightlyRateCents: row.cents,
        minNights: row.minNights,
      });
    }

    if (row.noCheckIn || row.noCheckOut) {
      restrictions.push({
        restrictedDate: row.date,
        noCheckIn: row.noCheckIn,
        noCheckOut: row.noCheckOut,
      });
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(propertyRateOverrides)
      .where(
        and(
          eq(propertyRateOverrides.propertyId, input.propertyId),
          eq(propertyRateOverrides.label, "PriceLabs Sync")
        )
      );

    if (mergedRanges.length > 0) {
      await tx.insert(propertyRateOverrides).values(
        mergedRanges.map((m) => ({
          propertyId: input.propertyId,
          dateRange: `[${m.startDate},${m.endDate})`,
          nightlyRateCents: m.nightlyRateCents,
          label: "PriceLabs Sync",
          minNights: m.minNights,
          pricingMode: "FIXED",
          adjustmentType: "DOLLARS",
          adjustmentValue: 0,
          repeatAnnually: false,
        }))
      );
    }

    await tx
      .delete(propertyDateRestrictions)
      .where(
        and(
          eq(propertyDateRestrictions.propertyId, input.propertyId),
          eq(propertyDateRestrictions.label, "PriceLabs")
        )
      );

    if (restrictions.length > 0) {
      await tx.insert(propertyDateRestrictions).values(
        restrictions.map((item) => ({
          propertyId: input.propertyId,
          restrictedDate: item.restrictedDate,
          noCheckIn: item.noCheckIn,
          noCheckOut: item.noCheckOut,
          repeatAnnually: false,
          label: "PriceLabs",
        }))
      );
    }

    await tx
      .update(properties)
      .set({
        pricingSource: "PRICELABS",
        pricingStrategy: "FIXED_BASE",
        pricelabsSyncedAt: now,
        pricelabsSyncError: null,
        updatedAt: now,
      })
      .where(eq(properties.id, input.propertyId));
  });

  return {
    propertyId: input.propertyId,
    daysIngested: normalizedRates.length,
    rangesWritten: mergedRanges.length,
    restrictionsWritten: restrictions.length,
    syncedAt: now.toISOString(),
  };
}
