import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

export const PROPERTY_MANAGEMENT_MODES = ["VMP", "OWNERREZ"] as const;
export type PropertyManagementMode = (typeof PROPERTY_MANAGEMENT_MODES)[number];

export interface OwnerRezRemoteProperty {
  id: string;
  name: string;
  address: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  lat: number | null;
  lng: number | null;
  propertyType: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  maxGuests: number | null;
  active: boolean;
}

export interface OwnerRezSyncResult {
  propertyId: string;
  mode: "OAUTH_API" | "ICAL" | "NONE";
  blocksImported: number;
  syncedAt: string;
  warnings: string[];
}

export interface OwnerRezRateSyncResult {
  propertyId: string;
  ratesImported: number;
  syncedAt: string;
  warnings: string[];
}

export interface OwnerRezImportResult {
  propertyId: string;
  title: string;
  photosImported: number;
  calendarBlocksImported: number;
  ratesImported: number;
  warnings: string[];
}

const OWNERREZ_USER_AGENT = "VacationMarketplace/1.0 (+https://vacationsmarketplace.com)";
const OWNERREZ_API_TIMEOUT_MS = 10_000;
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
const ALLOWED_OWNERREZ_ICAL_HOSTS = ["ownerrez.com", "orez.io"] as const;

export function normalizeManagementMode(value: unknown): PropertyManagementMode {
  return value === "OWNERREZ" ? "OWNERREZ" : "VMP";
}

export function validateOwnerRezIcalUrl(
  rawUrl: string | null | undefined,
  allowMock = false
): { valid: true; normalized: string | null } | { valid: false; error: string } {
  if (!rawUrl || !rawUrl.trim()) {
    return { valid: true, normalized: null };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2000) {
    return { valid: false, error: "OwnerRez iCal URL is too long (max 2000 characters)." };
  }

  if (trimmed.startsWith("mock://ownerrez")) {
    if (!allowMock) {
      return { valid: false, error: "Mock OwnerRez URLs are only allowed in local/test mode." };
    }
    return { valid: true, normalized: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "OwnerRez iCal URL must be a valid HTTPS URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "OwnerRez iCal URL must use https://." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "OwnerRez iCal URL must not include embedded credentials." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  ) {
    return { valid: false, error: "OwnerRez iCal URL must point to a public OwnerRez domain." };
  }

  const isOwnerRezHost = ALLOWED_OWNERREZ_ICAL_HOSTS.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!isOwnerRezHost) {
    return {
      valid: false,
      error: "OwnerRez iCal URL must be hosted on ownerrez.com or orez.io.",
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

export function createSignedOwnerRezState(
  userId: string,
  secret: string,
  nowMs = Date.now()
): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: nowMs }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedOwnerRezState(
  state: string,
  secret: string,
  nowMs = Date.now()
): { valid: true; userId: string } | { valid: false; error: string } {
  const parts = state.split(".");
  if (parts.length !== 2) {
    return { valid: false, error: "Malformed OAuth state parameter." };
  }
  const [payload, sig] = parts;
  if (!payload || !sig) {
    return { valid: false, error: "Malformed OAuth state parameter." };
  }

  const expectedSig = createHmac("sha256", secret).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: "Invalid OAuth state signature." };
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: unknown;
      iat?: unknown;
    };
    if (typeof decoded.uid !== "string" || !decoded.uid) {
      return { valid: false, error: "OAuth state missing user identifier." };
    }
    if (typeof decoded.iat !== "number" || nowMs - decoded.iat > OAUTH_STATE_TTL_MS) {
      return { valid: false, error: "OAuth connection request expired. Please try again." };
    }
    return { valid: true, userId: decoded.uid };
  } catch {
    return { valid: false, error: "Unable to decode OAuth state payload." };
  }
}

export function buildOwnerRezAuthorizeUrl(params: {
  clientId: string;
  oauthBaseUrl: string;
  redirectUri: string;
  state: string;
}): string {
  const base = params.oauthBaseUrl.replace(/\/+$/, "");
  const url = new URL(`${base}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  return url.toString();
}

export function mapOwnerRezBookingToBlock(raw: Record<string, unknown>): {
  startDate: string;
  endDate: string;
  notes: string;
} | null {
  const status = typeof raw.status === "string" ? raw.status.toLowerCase() : "active";
  if (status === "canceled" || status === "cancelled" || status === "deleted") {
    return null;
  }

  const arrivalRaw = typeof raw.arrival === "string" ? raw.arrival : "";
  const departureRaw = typeof raw.departure === "string" ? raw.departure : "";
  const startDate = arrivalRaw.slice(0, 10);
  const endDate = departureRaw.slice(0, 10);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
    startDate >= endDate
  ) {
    return null;
  }

  const isBlock = Boolean(raw.is_block);
  const title =
    typeof raw.title === "string" && raw.title.trim().length > 0
      ? raw.title.trim().slice(0, 120)
      : isBlock
        ? "OwnerRez Block"
        : "OwnerRez Reservation";

  return {
    startDate,
    endDate,
    notes: title,
  };
}

export function buildOwnerRezCreateBookingPayload(input: {
  ownerrezPropertyId: string;
  bookingId: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  guestFirstName: string;
  guestLastName: string;
  guestEmail: string;
  guestPhone?: string | null | undefined;
  totalAmountCents: number;
  hostNetCents: number;
}): Record<string, unknown> {
  const numericPropertyId = Number(input.ownerrezPropertyId);
  return {
    property_id: Number.isFinite(numericPropertyId)
      ? numericPropertyId
      : input.ownerrezPropertyId,
    arrival: input.checkIn,
    departure: input.checkOut,
    adults: Math.max(1, input.guestCount),
    is_block: false,
    title: `${input.guestFirstName} ${input.guestLastName} (VMP)`.trim(),
    notes: `Confirmed via Vacation Marketplace (Booking ID: ${input.bookingId}). Guest paid $${(
      input.totalAmountCents / 100
    ).toFixed(2)}; Host net payout via VMP Stripe Connect: $${(
      input.hostNetCents / 100
    ).toFixed(2)}.`,
    guest: {
      first_name: input.guestFirstName,
      last_name: input.guestLastName,
      email_addresses: [{ address: input.guestEmail, is_default: true }],
      ...(input.guestPhone
        ? { phones: [{ number: input.guestPhone, is_default: true }] }
        : {}),
    },
  };
}

export async function isOwnerRezOAuthConfigured(): Promise<boolean> {
  const { env } = await import("../config/env.js");
  return Boolean(env.OWNERREZ_CLIENT_ID && env.OWNERREZ_CLIENT_SECRET);
}

export async function resolveOwnerRezRedirectUri(fallbackOrigin?: string): Promise<string> {
  const { env } = await import("../config/env.js");
  const base = (env.API_PUBLIC_URL ?? fallbackOrigin ?? `http://localhost:${env.PORT}`).replace(
    /\/+$/,
    ""
  );
  return `${base}/api/integrations/ownerrez/oauth/callback`;
}

export async function getOwnerRezOAuthStateSecret(): Promise<string> {
  const { env } = await import("../config/env.js");
  return env.OWNERREZ_CLIENT_SECRET ?? env.STRIPE_WEBHOOK_SECRET;
}

export async function exchangeOwnerRezCodeForTokens(
  code: string,
  redirectUri: string
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  ownerrezUserId: string | null;
}> {
  const { env } = await import("../config/env.js");
  if (!env.OWNERREZ_CLIENT_ID || !env.OWNERREZ_CLIENT_SECRET) {
    throw new Error("OwnerRez OAuth credentials are not configured on this server.");
  }

  const tokenUrl = `${env.OWNERREZ_OAUTH_BASE_URL.replace(/\/+$/, "")}/access_token`;
  const basicAuth = Buffer.from(
    `${env.OWNERREZ_CLIENT_ID}:${env.OWNERREZ_CLIENT_SECRET}`,
    "utf8"
  ).toString("base64");

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": OWNERREZ_USER_AGENT,
    },
    body: body.toString(),
    signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user_id?: string | number;
    error_description?: string;
    error?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description ||
        data.error ||
        `OwnerRez token exchange failed (HTTP ${res.status}).`
    );
  }

  const expiresAt =
    typeof data.expires_in === "number" && data.expires_in > 0
      ? new Date(Date.now() + data.expires_in * 1000)
      : new Date(Date.now() + 29 * 24 * 60 * 60 * 1000);

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt,
    ownerrezUserId: data.user_id != null ? String(data.user_id) : null,
  };
}

export async function refreshOwnerRezAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
}> {
  const { env } = await import("../config/env.js");
  if (!env.OWNERREZ_CLIENT_ID || !env.OWNERREZ_CLIENT_SECRET) {
    throw new Error("OwnerRez OAuth credentials are not configured.");
  }

  const tokenUrl = `${env.OWNERREZ_OAUTH_BASE_URL.replace(/\/+$/, "")}/access_token`;
  const basicAuth = Buffer.from(
    `${env.OWNERREZ_CLIENT_ID}:${env.OWNERREZ_CLIENT_SECRET}`,
    "utf8"
  ).toString("base64");

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": OWNERREZ_USER_AGENT,
    },
    body: body.toString(),
    signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || `OwnerRez token refresh failed (HTTP ${res.status}).`
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: new Date(
      Date.now() + ((typeof data.expires_in === "number" ? data.expires_in : 29 * 86400) * 1000)
    ),
  };
}

export async function getValidOwnerRezAccessTokenForHost(
  hostId: string
): Promise<string | null> {
  const [{ db }, { users }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
  ]);

  const [host] = await db
    .select({
      id: users.id,
      ownerrezAccessToken: users.ownerrezAccessToken,
      ownerrezRefreshToken: users.ownerrezRefreshToken,
      ownerrezTokenExpiresAt: users.ownerrezTokenExpiresAt,
    })
    .from(users)
    .where(eq(users.id, hostId))
    .limit(1);

  if (!host?.ownerrezAccessToken) return null;

  const expiresMs = host.ownerrezTokenExpiresAt?.getTime() ?? Infinity;
  const needsRefresh = expiresMs - Date.now() < 5 * 60 * 1000;
  if (!needsRefresh) return host.ownerrezAccessToken;

  if (!host.ownerrezRefreshToken) return host.ownerrezAccessToken;

  try {
    const refreshed = await refreshOwnerRezAccessToken(host.ownerrezRefreshToken);
    await db
      .update(users)
      .set({
        ownerrezAccessToken: refreshed.accessToken,
        ownerrezRefreshToken: refreshed.refreshToken,
        ownerrezTokenExpiresAt: refreshed.expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, host.id));
    return refreshed.accessToken;
  } catch (err) {
    console.warn(
      `[OwnerRez] Failed to refresh OAuth token for host ${hostId}:`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export async function fetchOwnerRezPropertiesForHost(
  hostId: string
): Promise<OwnerRezRemoteProperty[]> {
  const accessToken = await getValidOwnerRezAccessTokenForHost(hostId);
  if (!accessToken) {
    throw new Error("Your OwnerRez account is not connected via OAuth.");
  }

  const { env } = await import("../config/env.js");
  const url = `${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/properties?active=true&limit=100`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": OWNERREZ_USER_AGENT,
    },
    signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`OwnerRez properties request failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
  const items = Array.isArray(data.items) ? data.items : [];

  return items
    .filter((item) => item.id != null)
    .map((item) => {
      const addr = (item.address as Record<string, unknown> | undefined) ?? {};
      const rawLat = typeof addr.latitude === "number" ? addr.latitude : typeof item.latitude === "number" ? item.latitude : null;
      const rawLng = typeof addr.longitude === "number" ? addr.longitude : typeof item.longitude === "number" ? item.longitude : null;
      return {
        id: String(item.id),
        name:
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : `OwnerRez Property #${item.id}`,
        address: typeof addr.street1 === "string" ? addr.street1 : null,
        addressLine2: typeof addr.street2 === "string" && addr.street2.trim() ? addr.street2.trim() : null,
        city: typeof addr.city === "string" ? addr.city : null,
        state: typeof addr.state === "string" ? addr.state : null,
        postalCode: typeof addr.postal_code === "string" ? addr.postal_code : null,
        countryCode: typeof addr.country === "string" && addr.country.length === 2 ? addr.country.toUpperCase() : "US",
        lat: rawLat,
        lng: rawLng,
        propertyType: typeof item.property_type === "string" ? item.property_type : null,
        bedrooms: typeof item.bedrooms === "number" ? item.bedrooms : null,
        bathrooms: typeof item.bathrooms === "number" ? item.bathrooms : null,
        maxGuests: typeof item.max_guests === "number" ? item.max_guests : null,
        active: item.active !== false,
      };
    });
}

function normalizeOwnerRezPropertyType(raw: string | null | undefined): string {
  const s = (raw ?? "").toLowerCase();
  if (s.includes("condo") || s.includes("apartment")) return "condo";
  if (s.includes("cabin") || s.includes("chalet") || s.includes("cottage")) return "cabin";
  if (s.includes("villa")) return "villa";
  if (s.includes("townhouse") || s.includes("townhome")) return "townhouse";
  return "entire_home";
}

function nextIsoDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export async function verifyOwnerRezOAuthAvailabilityBeforeBooking(input: {
  propertyId: string;
  hostId: string;
  ownerrezPropertyId: string;
  checkIn: string;
  checkOut: string;
}): Promise<{ checked: boolean; warning?: string }> {
  const accessToken = await getValidOwnerRezAccessTokenForHost(input.hostId);
  if (!accessToken) {
    return { checked: false };
  }

  const { env } = await import("../config/env.js");
  try {
    const url = new URL(`${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/bookings`);
    url.searchParams.set("property_ids", input.ownerrezPropertyId);
    url.searchParams.set("from", input.checkIn);
    url.searchParams.set("to", input.checkOut);
    url.searchParams.set("include_blocks", "true");
    url.searchParams.set("limit", "100");

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "User-Agent": OWNERREZ_USER_AGENT,
      },
      signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
    });

    if (!res.ok) {
      return { checked: false, warning: `OwnerRez live check returned HTTP ${res.status}` };
    }

    const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
    for (const raw of data.items ?? []) {
      const blk = mapOwnerRezBookingToBlock(raw);
      if (!blk) continue;
      if (blk.startDate < input.checkOut && input.checkIn < blk.endDate) {
        throw Object.assign(
          new Error(
            `Those dates are no longer available — they are already booked or blocked in OwnerRez (${blk.startDate} to ${blk.endDate}).`
          ),
          { statusCode: 409 }
        );
      }
    }
    return { checked: true };
  } catch (err) {
    if (err && typeof err === "object" && "statusCode" in err && (err as { statusCode?: number }).statusCode === 409) {
      throw err;
    }
    return {
      checked: false,
      warning: err instanceof Error ? err.message : "OwnerRez live availability check unavailable",
    };
  }
}

export async function syncOwnerRezPropertyRates(
  propertyId: string
): Promise<OwnerRezRateSyncResult> {
  const [{ db }, { properties, propertyRateOverrides }, { env }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
  ]);

  const now = new Date();
  const warnings: string[] = [];

  const [prop] = await db
    .select({
      id: properties.id,
      hostId: properties.hostId,
      ownerrezPropertyId: properties.ownerrezPropertyId,
    })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!prop || !prop.ownerrezPropertyId) {
    return {
      propertyId,
      ratesImported: 0,
      syncedAt: now.toISOString(),
      warnings: ["Property is not linked to an OwnerRez property ID."],
    };
  }

  const accessToken = await getValidOwnerRezAccessTokenForHost(prop.hostId);
  if (!accessToken) {
    return {
      propertyId: prop.id,
      ratesImported: 0,
      syncedAt: now.toISOString(),
      warnings: ["Connect OwnerRez via OAuth to sync daily spot rates and min-stays."],
    };
  }

  const startIso = now.toISOString().slice(0, 10);
  const endDate = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const endIso = endDate.toISOString().slice(0, 10);

  try {
    const url = new URL(`${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/spotrates`);
    url.searchParams.set("property_ids", prop.ownerrezPropertyId);
    url.searchParams.set("start", startIso);
    url.searchParams.set("end", endIso);
    url.searchParams.set("limit", "500");

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "User-Agent": OWNERREZ_USER_AGENT,
      },
      signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
    });

    if (!res.ok) {
      warnings.push(
        `OwnerRez spot-rates endpoint returned HTTP ${res.status} (calendar sync still succeeded).`
      );
      return { propertyId: prop.id, ratesImported: 0, syncedAt: now.toISOString(), warnings };
    }

    const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
    const dailyRows: Array<{ date: string; cents: number; minNights: number | null }> = [];

    for (const item of data.items ?? []) {
      const dateStr = typeof item.date === "string" ? item.date.slice(0, 10) : "";
      const rawAmount = typeof item.amount === "number" ? item.amount : Number(item.amount);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Number.isFinite(rawAmount) || rawAmount <= 0) {
        continue;
      }
      const rawMin =
        typeof item.min_nights === "number" && item.min_nights >= 1
          ? Math.min(365, Math.round(item.min_nights))
          : null;
      dailyRows.push({
        date: dateStr,
        cents: Math.round(rawAmount * 100),
        minNights: rawMin,
      });
    }

    dailyRows.sort((a, b) => a.date.localeCompare(b.date));

    // Coalesce contiguous dates with identical rate & minNights into clean ranges
    const merged: Array<{
      startDate: string;
      endDate: string;
      nightlyRateCents: number;
      minNights: number | null;
    }> = [];

    for (const row of dailyRows) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        prev.endDate === row.date &&
        prev.nightlyRateCents === row.cents &&
        prev.minNights === row.minNights
      ) {
        prev.endDate = nextIsoDay(row.date);
      } else {
        merged.push({
          startDate: row.date,
          endDate: nextIsoDay(row.date),
          nightlyRateCents: row.cents,
          minNights: row.minNights,
        });
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .delete(propertyRateOverrides)
        .where(
          and(
            eq(propertyRateOverrides.propertyId, prop.id),
            eq(propertyRateOverrides.label, "OwnerRez Sync")
          )
        );

      if (merged.length > 0) {
        await tx.insert(propertyRateOverrides).values(
          merged.map((m) => ({
            propertyId: prop.id,
            dateRange: `[${m.startDate},${m.endDate})`,
            nightlyRateCents: m.nightlyRateCents,
            label: "OwnerRez Sync",
            minNights: m.minNights,
            pricingMode: "FIXED",
            adjustmentType: "DOLLARS",
            adjustmentValue: 0,
            repeatAnnually: false,
          }))
        );
      }
    });

    return {
      propertyId: prop.id,
      ratesImported: dailyRows.length,
      syncedAt: now.toISOString(),
      warnings,
    };
  } catch (err) {
    warnings.push(
      err instanceof Error ? `OwnerRez rate sync skipped: ${err.message}` : "OwnerRez rate sync skipped."
    );
    return { propertyId: prop.id, ratesImported: 0, syncedAt: now.toISOString(), warnings };
  }
}

export async function importOwnerRezPropertyAsDraft(
  hostId: string,
  remotePropertyId: string
): Promise<OwnerRezImportResult> {
  const [
    { db },
    { properties, propertyPhotos },
    { env },
    { geocodeLocation },
    { generateIcalExportToken },
  ] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
    import("./geocoding.js"),
    import("./external-calendar.service.js"),
  ]);

  const accessToken = await getValidOwnerRezAccessTokenForHost(hostId);
  if (!accessToken) {
    throw new Error("Connect your OwnerRez account via OAuth before importing properties.");
  }

  // Prevent duplicate import of the same OwnerRez property for this host
  const [existingLinked] = await db
    .select({ id: properties.id, title: properties.title })
    .from(properties)
    .where(
      and(
        eq(properties.hostId, hostId),
        eq(properties.ownerrezPropertyId, remotePropertyId)
      )
    )
    .limit(1);

  if (existingLinked) {
    throw Object.assign(
      new Error(`This OwnerRez property is already linked to "${existingLinked.title}".`),
      { statusCode: 409 }
    );
  }

  const apiBase = env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "");
  const propRes = await fetch(`${apiBase}/properties/${encodeURIComponent(remotePropertyId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": OWNERREZ_USER_AGENT,
    },
    signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
  });

  if (!propRes.ok) {
    throw new Error(`OwnerRez property lookup failed (HTTP ${propRes.status}).`);
  }

  const raw = (await propRes.json()) as Record<string, unknown>;
  const addr = (raw.address as Record<string, unknown> | undefined) ?? {};
  const warnings: string[] = [];

  // Best-effort fetch of public listing content/photos if Listing Endpoints scope is enabled
  let listingDescription: string | null = null;
  let photoUrls: string[] = [];
  try {
    const listRes = await fetch(`${apiBase}/listings/${encodeURIComponent(remotePropertyId)}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "User-Agent": OWNERREZ_USER_AGENT,
      },
      signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
    });
    if (listRes.ok) {
      const listData = (await listRes.json()) as Record<string, unknown>;
      const rawDesc =
        typeof listData.description === "string"
          ? listData.description
          : typeof listData.summary === "string"
            ? listData.summary
            : null;
      if (rawDesc && rawDesc.trim().length >= 20) {
        listingDescription = rawDesc.trim().slice(0, 4900);
      }
      const rawPhotos = Array.isArray(listData.photos) ? listData.photos : [];
      photoUrls = rawPhotos
        .map((p) => {
          if (typeof p === "string") return p;
          if (p && typeof p === "object") {
            const obj = p as Record<string, unknown>;
            return typeof obj.url === "string"
              ? obj.url
              : typeof obj.original_url === "string"
                ? obj.original_url
                : null;
          }
          return null;
        })
        .filter((u): u is string => Boolean(u && /^https:\/\//i.test(u)))
        .slice(0, 15);
    }
  } catch {
    warnings.push("Listing descriptions/photos require OwnerRez Listing Endpoints access; you can review or add photos in Edit Property.");
  }

  const title = (
    (typeof raw.name === "string" && raw.name.trim()) ||
    `OwnerRez Property #${remotePropertyId}`
  ).slice(0, 150);

  const street1 =
    (typeof addr.street1 === "string" && addr.street1.trim()) || "Address synced from OwnerRez";
  const street2 =
    typeof addr.street2 === "string" && addr.street2.trim() ? addr.street2.trim() : null;
  const city = (typeof addr.city === "string" && addr.city.trim()) || "Unknown City";
  const stateProvince = (typeof addr.state === "string" && addr.state.trim()) || "US";
  const postalCode =
    (typeof addr.postal_code === "string" && addr.postal_code.trim()) || "00000";
  const countryCode =
    typeof addr.country === "string" && addr.country.trim().length === 2
      ? addr.country.trim().toUpperCase()
      : "US";

  let lat =
    typeof addr.latitude === "number"
      ? addr.latitude
      : typeof raw.latitude === "number"
        ? raw.latitude
        : null;
  let lng =
    typeof addr.longitude === "number"
      ? addr.longitude
      : typeof raw.longitude === "number"
        ? raw.longitude
        : null;

  if (lat === null || lng === null) {
    const query = [street1, city, stateProvince, postalCode, countryCode]
      .filter((part) => part && part !== "Unknown City" && part !== "00000")
      .join(", ");
    const geo = query ? await geocodeLocation(query).catch(() => null) : null;
    if (geo) {
      lat = geo.lat;
      lng = geo.lng;
    } else {
      lat = 39.8283;
      lng = -98.5795;
      warnings.push("Verify the street address on Tab 1 so map search coordinates are accurate.");
    }
  }

  const bedrooms =
    typeof raw.bedrooms === "number" && raw.bedrooms >= 0 ? Math.min(20, Math.round(raw.bedrooms)) : 2;
  const bathroomsNum =
    typeof raw.bathrooms === "number" && raw.bathrooms >= 0 ? Math.min(20, raw.bathrooms) : 1;
  const maxGuests =
    typeof raw.max_guests === "number" && raw.max_guests >= 1
      ? Math.min(60, Math.round(raw.max_guests))
      : Math.max(2, bedrooms * 2);
  const beds = Math.max(1, bedrooms);

  const fallbackDesc = `<p>${title} in ${city}, ${stateProvince}. Imported from OwnerRez—review your description, house rules, and photos before publishing live.</p>`;
  const description = listingDescription ?? fallbackDesc;

  const [created] = await db
    .insert(properties)
    .values({
      hostId,
      title,
      description,
      propertyType: normalizeOwnerRezPropertyType(
        typeof raw.property_type === "string" ? raw.property_type : null
      ),
      addressLine1: street1.slice(0, 255),
      addressLine2: street2 ? street2.slice(0, 255) : null,
      city: city.slice(0, 100),
      stateProvince: stateProvince.slice(0, 100),
      postalCode: postalCode.slice(0, 20),
      countryCode,
      location: sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`,
      maxGuests,
      bedrooms,
      beds,
      bathrooms: bathroomsNum.toFixed(1),
      baseNightlyRateCents: 15_000,
      pricingStrategy: "FIXED_BASE",
      cleaningFeeCents: 0,
      securityDepositCents: 0,
      cancellationPolicy: "MODERATE",
      amenities: [],
      vacationExperiences: [],
      status: "DRAFT",
      managementMode: "OWNERREZ",
      ownerrezPropertyId: remotePropertyId,
      icalExportToken: generateIcalExportToken(),
    })
    .returning({ id: properties.id, title: properties.title });

  if (!created) {
    throw new Error("Failed to save imported OwnerRez property.");
  }

  let photosImported = 0;
  if (photoUrls.length > 0) {
    await db.insert(propertyPhotos).values(
      photoUrls.map((url, idx) => ({
        propertyId: created.id,
        storageUrl: url,
        caption: `${created.title} - Photo ${idx + 1}`.slice(0, 255),
        displayOrder: idx,
        isCover: idx === 0,
      }))
    );
    photosImported = photoUrls.length;
  }

  let calendarBlocksImported = 0;
  try {
    const calRes = await syncOwnerRezPropertyCalendar(created.id);
    calendarBlocksImported = calRes.blocksImported;
    warnings.push(...calRes.warnings);
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : "Initial calendar sync failed.");
  }

  let ratesImported = 0;
  try {
    const rateRes = await syncOwnerRezPropertyRates(created.id);
    ratesImported = rateRes.ratesImported;
    warnings.push(...rateRes.warnings);
  } catch {
    // Non-fatal
  }

  return {
    propertyId: created.id,
    title: created.title,
    photosImported,
    calendarBlocksImported,
    ratesImported,
    warnings,
  };
}

export async function cancelOwnerRezBooking(bookingId: string): Promise<{ synced: boolean }> {
  const [{ db }, { bookings, properties }, { env }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
  ]);

  const [row] = await db
    .select({
      ownerrezBookingId: bookings.ownerrezBookingId,
      hostId: properties.hostId,
      managementMode: properties.managementMode,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!row || row.managementMode !== "OWNERREZ" || !row.ownerrezBookingId) {
    return { synced: false };
  }

  const accessToken = await getValidOwnerRezAccessTokenForHost(row.hostId);
  if (!accessToken) return { synced: false };

  try {
    const res = await fetch(
      `${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/bookings/${encodeURIComponent(
        row.ownerrezBookingId
      )}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": OWNERREZ_USER_AGENT,
        },
        body: JSON.stringify({
          is_canceled: true,
          notes: "Cancelled via Vacation Marketplace.",
        }),
        signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
      }
    );
    return { synced: res.ok };
  } catch {
    return { synced: false };
  }
}

export async function updateOwnerRezBookingDates(input: {
  bookingId: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
}): Promise<{ synced: boolean }> {
  const [{ db }, { bookings, properties }, { env }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
  ]);

  const [row] = await db
    .select({
      ownerrezBookingId: bookings.ownerrezBookingId,
      hostId: properties.hostId,
      managementMode: properties.managementMode,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(eq(bookings.id, input.bookingId))
    .limit(1);

  if (!row || row.managementMode !== "OWNERREZ" || !row.ownerrezBookingId) {
    return { synced: false };
  }

  const accessToken = await getValidOwnerRezAccessTokenForHost(row.hostId);
  if (!accessToken) return { synced: false };

  try {
    const res = await fetch(
      `${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/bookings/${encodeURIComponent(
        row.ownerrezBookingId
      )}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": OWNERREZ_USER_AGENT,
        },
        body: JSON.stringify({
          arrival: input.checkIn,
          departure: input.checkOut,
          adults: Math.max(1, input.guestCount),
        }),
        signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
      }
    );
    return { synced: res.ok };
  } catch {
    return { synced: false };
  }
}

export async function syncOwnerRezPropertyCalendar(
  propertyId: string
): Promise<OwnerRezSyncResult> {
  const [{ db }, { properties, propertyCalendarBlocks }, { env }, externalCal] =
    await Promise.all([
      import("../db/index.js"),
      import("../db/schema.js"),
      import("../config/env.js"),
      import("./external-calendar.service.js"),
    ]);

  const [prop] = await db
    .select({
      id: properties.id,
      hostId: properties.hostId,
      managementMode: properties.managementMode,
      ownerrezPropertyId: properties.ownerrezPropertyId,
      ownerrezIcalUrl: properties.ownerrezIcalUrl,
    })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!prop) {
    throw new Error("Property not found.");
  }

  const now = new Date();
  const warnings: string[] = [];
  let mode: "OAUTH_API" | "ICAL" | "NONE" = "NONE";
  const importedBlocks: Array<{ startDate: string; endDate: string; notes: string }> = [];

  try {
    // 1. Prefer live OwnerRez OAuth API if host is connected and property is linked
    const accessToken = prop.ownerrezPropertyId
      ? await getValidOwnerRezAccessTokenForHost(prop.hostId)
      : null;

    if (accessToken && prop.ownerrezPropertyId) {
      mode = "OAUTH_API";
      const fromIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const url = new URL(`${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/bookings`);
      url.searchParams.set("property_ids", prop.ownerrezPropertyId);
      url.searchParams.set("since_utc", fromIso);
      url.searchParams.set("include_blocks", "true");
      url.searchParams.set("limit", "500");

      const res = await fetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
          "User-Agent": OWNERREZ_USER_AGENT,
        },
        signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
      });

      if (!res.ok) {
        throw new Error(`OwnerRez bookings API returned HTTP ${res.status}.`);
      }
      const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
      for (const raw of data.items ?? []) {
        const mapped = mapOwnerRezBookingToBlock(raw);
        if (mapped) importedBlocks.push(mapped);
      }
    } else if (prop.ownerrezIcalUrl) {
      // 2. Fallback / immediate mode: 2-way OwnerRez iCal sync
      mode = "ICAL";
      const feedEvents = await externalCal.fetchAndParseIcalUrl(prop.ownerrezIcalUrl);
      for (const ev of feedEvents) {
        importedBlocks.push({
          startDate: ev.startDate,
          endDate: ev.endDate,
          notes: ev.summary ? `OwnerRez: ${ev.summary.slice(0, 120)}` : "OwnerRez Calendar Block",
        });
      }
    } else {
      warnings.push(
        "Add an OwnerRez iCal feed URL or connect OwnerRez OAuth and link a property to sync dates."
      );
    }

    if (mode !== "NONE") {
      await db.transaction(async (tx) => {
        await tx
          .delete(propertyCalendarBlocks)
          .where(
            and(
              eq(propertyCalendarBlocks.propertyId, prop.id),
              eq(propertyCalendarBlocks.externalSource, "OWNERREZ")
            )
          );

        if (importedBlocks.length > 0) {
          await tx.insert(propertyCalendarBlocks).values(
            importedBlocks.map((blk) => ({
              propertyId: prop.id,
              bookingId: null,
              blockedDates: `[${blk.startDate},${blk.endDate})`,
              reason: "BOOKED" as const,
              externalSource: "OWNERREZ",
              notes: blk.notes.slice(0, 255),
            }))
          );
        }

        await tx
          .update(properties)
          .set({
            ownerrezSyncedAt: now,
            ownerrezSyncError: null,
            externalCalendarSyncedAt: now,
            updatedAt: now,
          })
          .where(eq(properties.id, prop.id));
      });
    }

    return {
      propertyId: prop.id,
      mode,
      blocksImported: importedBlocks.length,
      syncedAt: now.toISOString(),
      warnings,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "OwnerRez sync failed.";
    await db
      .update(properties)
      .set({
        ownerrezSyncError: errMsg.slice(0, 500),
        updatedAt: now,
      })
      .where(eq(properties.id, prop.id))
      .catch(() => {});
    throw new Error(errMsg);
  }
}

export async function pushConfirmedBookingToOwnerRez(bookingId: string): Promise<{
  pushed: boolean;
  ownerrezBookingId?: string;
  skippedReason?: string;
}> {
  const [{ db }, { bookings, properties, users }, { env }] = await Promise.all([
    import("../db/index.js"),
    import("../db/schema.js"),
    import("../config/env.js"),
  ]);

  const [row] = await db
    .select({
      bookingId: bookings.id,
      status: bookings.status,
      ownerrezBookingId: bookings.ownerrezBookingId,
      checkIn: sql<string>`lower(${bookings.stayDates})::text`,
      checkOut: sql<string>`upper(${bookings.stayDates})::text`,
      guestCount: bookings.guestCount,
      totalAmountCents: bookings.totalAmountCents,
      serviceFeeCents: bookings.serviceFeeCents,
      taxTotalCents: bookings.taxTotalCents,
      propertyId: properties.id,
      hostId: properties.hostId,
      managementMode: properties.managementMode,
      ownerrezPropertyId: properties.ownerrezPropertyId,
      guestFirstName: users.firstName,
      guestLastName: users.lastName,
      guestEmail: users.email,
      guestPhone: users.phoneNumber,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .innerJoin(users, eq(bookings.guestId, users.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!row) return { pushed: false, skippedReason: "Booking not found" };
  if (row.ownerrezBookingId) {
    return {
      pushed: false,
      ownerrezBookingId: row.ownerrezBookingId,
      skippedReason: "Already synced to OwnerRez",
    };
  }
  if (row.managementMode !== "OWNERREZ") {
    return { pushed: false, skippedReason: "Property is managed by VMP" };
  }
  if (!row.ownerrezPropertyId) {
    return { pushed: false, skippedReason: "No OwnerRez property ID linked (iCal export applies)" };
  }

  const accessToken = await getValidOwnerRezAccessTokenForHost(row.hostId);
  if (!accessToken) {
    return { pushed: false, skippedReason: "Host has not connected OwnerRez OAuth" };
  }

  const hostNetCents = Math.max(
    0,
    row.totalAmountCents - row.serviceFeeCents - row.taxTotalCents
  );
  const payload = buildOwnerRezCreateBookingPayload({
    ownerrezPropertyId: row.ownerrezPropertyId,
    bookingId: row.bookingId,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    guestCount: row.guestCount,
    guestFirstName: row.guestFirstName,
    guestLastName: row.guestLastName,
    guestEmail: row.guestEmail,
    guestPhone: row.guestPhone,
    totalAmountCents: row.totalAmountCents,
    hostNetCents,
  });

  try {
    const res = await fetch(`${env.OWNERREZ_API_BASE_URL.replace(/\/+$/, "")}/bookings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": OWNERREZ_USER_AGENT,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(OWNERREZ_API_TIMEOUT_MS),
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string | number;
      messages?: string[];
    };
    if (!res.ok || data.id == null) {
      const detail = Array.isArray(data.messages) ? data.messages.join("; ") : `HTTP ${res.status}`;
      console.warn(`[OwnerRez] Failed to push booking ${bookingId} to OwnerRez:`, detail);
      await db
        .update(properties)
        .set({
          ownerrezSyncError: `Could not push booking ${bookingId.slice(0, 8)} to OwnerRez: ${detail}`.slice(
            0,
            500
          ),
          updatedAt: new Date(),
        })
        .where(eq(properties.id, row.propertyId))
        .catch(() => {});
      return { pushed: false, skippedReason: detail };
    }

    const ownerrezBookingId = String(data.id);
    await db
      .update(bookings)
      .set({ ownerrezBookingId, updatedAt: new Date() })
      .where(eq(bookings.id, row.bookingId));

    return { pushed: true, ownerrezBookingId };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Network error";
    console.warn(`[OwnerRez] Network error pushing booking ${bookingId}:`, detail);
    return { pushed: false, skippedReason: detail };
  }
}

export function verifyOwnerRezWebhookSecret(
  providedHeader: string | undefined,
  expectedSecret: string | undefined
): boolean {
  if (!expectedSecret) return true;
  if (!providedHeader) return false;
  const a = Buffer.from(providedHeader, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
