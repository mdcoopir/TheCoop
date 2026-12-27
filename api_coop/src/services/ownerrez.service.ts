import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

export const PROPERTY_MANAGEMENT_MODES = ["VMP", "OWNERREZ"] as const;
export type PropertyManagementMode = (typeof PROPERTY_MANAGEMENT_MODES)[number];

export interface OwnerRezRemoteProperty {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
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

const OWNERREZ_USER_AGENT = "VacationMarketplace/1.0 (+https://vacationmarketplace.app)";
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
      return {
        id: String(item.id),
        name:
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : `OwnerRez Property #${item.id}`,
        address: typeof addr.street1 === "string" ? addr.street1 : null,
        city: typeof addr.city === "string" ? addr.city : null,
        state: typeof addr.state === "string" ? addr.state : null,
        bedrooms: typeof item.bedrooms === "number" ? item.bedrooms : null,
        bathrooms: typeof item.bathrooms === "number" ? item.bathrooms : null,
        maxGuests: typeof item.max_guests === "number" ? item.max_guests : null,
        active: item.active !== false,
      };
    });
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
