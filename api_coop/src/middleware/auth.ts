import type { Request, Response, NextFunction } from "express";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { env } from "../config/env.js";
import { sanitizeCommunicationPreferences } from "../services/communication-preferences.js";

if (!getApps().length) {
  initializeApp({
    projectId: env.FIREBASE_PROJECT_ID ?? env.GCP_PROJECT_ID,
  });
}

function isUndefinedColumnError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42703";
}

function toNullableDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function mapRawUserRow(row: Record<string, unknown>): typeof users.$inferSelect {
  return {
    id: String(row.id),
    authUid: String(row.auth_uid),
    email: String(row.email),
    emailVerifiedAt: toNullableDate(row.email_verified_at),
    phoneNumber: String(row.phone_number ?? ""),
    phoneVerifiedAt: toNullableDate(row.phone_verified_at),
    role: (row.role as typeof users.$inferSelect.role) ?? "GUEST",
    canImpersonateUsers:
      typeof row.can_impersonate_users === "boolean"
        ? row.can_impersonate_users
        : row.role === "ADMIN",
    tier: (row.tier as typeof users.$inferSelect.tier) ?? "FREE",
    stripeCustomerId: (row.stripe_customer_id as string | null | undefined) ?? null,
    stripeSubscriptionId: (row.stripe_subscription_id as string | null | undefined) ?? null,
    premiumExpiresAt: toNullableDate(row.premium_expires_at),
    guestPlusExpiresAt: toNullableDate(row.guest_plus_expires_at),
    guestPlusSubscriptionId: (row.guest_plus_subscription_id as string | null | undefined) ?? null,
    hostPlusExpiresAt: toNullableDate(row.host_plus_expires_at),
    hostPlusSubscriptionId: (row.host_plus_subscription_id as string | null | undefined) ?? null,
    adFreeExpiresAt: toNullableDate(row.ad_free_expires_at),
    adFreeSubscriptionId: (row.ad_free_subscription_id as string | null | undefined) ?? null,
    stripeConnectAccountId: (row.stripe_connect_account_id as string | null | undefined) ?? null,
    firstName: String(row.first_name ?? ""),
    lastName: String(row.last_name ?? ""),
    addressLine1: (row.address_line1 as string | null | undefined) ?? null,
    addressLine2: (row.address_line2 as string | null | undefined) ?? null,
    city: (row.city as string | null | undefined) ?? null,
    stateProvince: (row.state_province as string | null | undefined) ?? null,
    postalCode: (row.postal_code as string | null | undefined) ?? null,
    countryCode: (row.country_code as string | null | undefined) ?? null,
    birthDate:
      row.birth_date instanceof Date
        ? row.birth_date.toISOString().slice(0, 10)
        : ((row.birth_date as string | null | undefined) ?? null),
    age: typeof row.age === "number" ? row.age : null,
    vacationExperiences: Array.isArray(row.vacation_experiences)
      ? (row.vacation_experiences as string[])
      : null,
    defaultPricingStrategy:
      (row.default_pricing_strategy as typeof users.$inferSelect.defaultPricingStrategy) ?? null,
    defaultCancellationPolicy:
      row.default_cancellation_policy === "FLEXIBLE" ||
      row.default_cancellation_policy === "MODERATE" ||
      row.default_cancellation_policy === "STRICT"
        ? row.default_cancellation_policy
        : null,
    avatarUrl: (row.avatar_url as string | null | undefined) ?? null,
    emailNotificationsEnabled:
      typeof row.email_notifications_enabled === "boolean"
        ? row.email_notifications_enabled
        : true,
    smsNotificationsEnabled:
      typeof row.sms_notifications_enabled === "boolean"
        ? row.sms_notifications_enabled
        : true,
    communicationPreferences: Array.isArray(row.communication_preferences)
      ? sanitizeCommunicationPreferences(row.communication_preferences as string[])
      : null,
    communicationPreferenceNote:
      (row.communication_preference_note as string | null | undefined) ?? null,
    defaultManagementMode:
      row.default_management_mode === "OWNERREZ" ? "OWNERREZ" : "VMP",
    ownerrezUserId: (row.ownerrez_user_id as string | null | undefined) ?? null,
    ownerrezAccessToken: (row.ownerrez_access_token as string | null | undefined) ?? null,
    ownerrezRefreshToken: (row.ownerrez_refresh_token as string | null | undefined) ?? null,
    ownerrezTokenExpiresAt: toNullableDate(row.ownerrez_token_expires_at),
    ownerrezConnectedAt: toNullableDate(row.ownerrez_connected_at),
    pricelabsUserToken: (row.pricelabs_user_token as string | null | undefined) ?? null,
    pricelabsConnectedAt: toNullableDate(row.pricelabs_connected_at),
    createdAt: toNullableDate(row.created_at) ?? new Date(),
    updatedAt: toNullableDate(row.updated_at) ?? new Date(),
  };
}

export const IMPERSONATE_USER_HEADER = "x-impersonate-user-id";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Safety gate: Admin user impersonation is ONLY permitted in Test / local environments.
 * Hard-disabled in staging and production.
 */
export function isAdminImpersonationEnabled(appEnv: string = env.APP_ENV): boolean {
  return appEnv === "local" || appEnv === "test";
}

export interface AuthenticatedRequest extends Request {
  auth?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    phoneNumber?: string;
  };
  currentUser?: typeof users.$inferSelect;
  /** The real authenticated user (differs from currentUser while an admin is impersonating). */
  actorUser?: typeof users.$inferSelect;
  /** True when an ADMIN in the Test environment is acting as another user. */
  isImpersonating?: boolean;
}

async function loadDbUser(
  field: "authUid" | "id",
  value: string
): Promise<typeof users.$inferSelect | null> {
  try {
    const [dbUser] = await db
      .select()
      .from(users)
      .where(field === "authUid" ? eq(users.authUid, value) : eq(users.id, value))
      .limit(1);
    return dbUser ?? null;
  } catch (err) {
    if (isUndefinedColumnError(err)) {
      console.error(
        "Users table is missing one or more migrated columns (PostgreSQL 42703). Falling back to SELECT * until pending migrations are applied:",
        err instanceof Error ? err.message : err
      );
      const fallback =
        field === "authUid"
          ? await db.execute(sql`SELECT * FROM users WHERE auth_uid = ${value} LIMIT 1`)
          : await db.execute(sql`SELECT * FROM users WHERE id = ${value} LIMIT 1`);
      const rows = (fallback as { rows?: Array<Record<string, unknown>> }).rows;
      if (Array.isArray(rows) && rows[0]) {
        return mapRawUserRow(rows[0]);
      }
      return null;
    }
    throw err;
  }
}

/**
 * 1. Verifies Google Cloud Identity Platform Bearer token & loads DB user profile
 *    (and applies Test-environment-only admin impersonation when requested).
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await getAuth().verifyIdToken(token);
  } catch (err) {
    console.warn(
      "Identity token verification failed:",
      err instanceof Error ? err.message : err
    );
    return res.status(401).json({ error: "Invalid or expired identity token" });
  }

  req.auth = {
    uid: decoded.uid,
    emailVerified: Boolean(decoded.email_verified),
    ...(decoded.email === undefined ? {} : { email: decoded.email }),
    ...(decoded.phone_number === undefined ? {} : { phoneNumber: decoded.phone_number }),
  };

  try {
    const actorUser = await loadDbUser("authUid", decoded.uid);
    if (actorUser) {
      req.actorUser = actorUser;
      req.currentUser = actorUser;
    }
    req.isImpersonating = false;

    const rawImpersonateHeader = req.headers[IMPERSONATE_USER_HEADER];
    const requestedTargetId =
      typeof rawImpersonateHeader === "string"
        ? rawImpersonateHeader.trim()
        : Array.isArray(rawImpersonateHeader)
          ? (rawImpersonateHeader[0] ?? "").trim()
          : "";

    // Never apply impersonation to /api/admin/* or /api/impersonation/* endpoints
    // so role controls and impersonation start/stop always run as the real actor.
    const isActorOnlyRoute =
      req.originalUrl.startsWith("/api/admin") ||
      req.originalUrl.startsWith("/api/impersonation");

    if (requestedTargetId && !isActorOnlyRoute) {
      if (!isAdminImpersonationEnabled()) {
        return res.status(403).json({
          error: "User impersonation is only available in the Test environment",
          code: "IMPERSONATION_DISABLED",
        });
      }
      if (!actorUser || !actorUser.canImpersonateUsers) {
        return res.status(403).json({
          error: "The Impersonate User role is required to impersonate another user",
          code: "IMPERSONATION_FORBIDDEN",
        });
      }
      if (!UUID_REGEX.test(requestedTargetId)) {
        return res.status(400).json({
          error: "Invalid impersonation target user ID",
          code: "INVALID_IMPERSONATION_TARGET",
        });
      }
      if (requestedTargetId !== actorUser.id) {
        const targetUser = await loadDbUser("id", requestedTargetId);
        if (!targetUser) {
          return res.status(404).json({
            error: "Impersonated user not found",
            code: "IMPERSONATION_TARGET_NOT_FOUND",
          });
        }
        if (targetUser.role === "ADMIN") {
          return res.status(403).json({
            error: "Cannot impersonate another administrator account",
            code: "IMPERSONATION_TARGET_ADMIN",
          });
        }
        req.currentUser = targetUser;
        req.isImpersonating = true;
      }
    }

    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * 1B. Optional auth: populates req.currentUser (honoring Test-only impersonation)
 *     when a valid Bearer token is present, otherwise proceeds anonymously without 401.
 */
export async function optionalAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return next();
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return next();
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await getAuth().verifyIdToken(token);
  } catch {
    return next();
  }

  req.auth = {
    uid: decoded.uid,
    emailVerified: Boolean(decoded.email_verified),
    ...(decoded.email === undefined ? {} : { email: decoded.email }),
    ...(decoded.phone_number === undefined ? {} : { phoneNumber: decoded.phone_number }),
  };

  try {
    const actorUser = await loadDbUser("authUid", decoded.uid);
    if (actorUser) {
      req.actorUser = actorUser;
      req.currentUser = actorUser;
    }
    req.isImpersonating = false;

    const rawImpersonateHeader = req.headers[IMPERSONATE_USER_HEADER];
    const requestedTargetId =
      typeof rawImpersonateHeader === "string"
        ? rawImpersonateHeader.trim()
        : Array.isArray(rawImpersonateHeader)
          ? (rawImpersonateHeader[0] ?? "").trim()
          : "";

    if (
      requestedTargetId &&
      isAdminImpersonationEnabled() &&
      actorUser?.canImpersonateUsers &&
      UUID_REGEX.test(requestedTargetId) &&
      requestedTargetId !== actorUser.id
    ) {
      const targetUser = await loadDbUser("id", requestedTargetId);
      if (targetUser && targetUser.role !== "ADMIN") {
        req.currentUser = targetUser;
        req.isImpersonating = true;
      }
    }
  } catch {
    // Public/optional route: ignore lookup errors and continue unauthenticated
  }

  return next();
}

/**
 * 2. Enforces BRD high-level security: both Email AND Phone must be verified
 */
export function requireVerifiedIdentity(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const user = req.currentUser;
  if (!user) {
    return res.status(403).json({ error: "User profile onboarding incomplete" });
  }
  if (!user.emailVerifiedAt || !user.phoneVerifiedAt) {
    return res.status(403).json({
      error: "Both email and phone number verification are required for this action",
      verificationStatus: {
        emailVerified: Boolean(user.emailVerifiedAt),
        phoneVerified: Boolean(user.phoneVerifiedAt),
      },
    });
  }
  next();
}

/**
 * 3. Role-based guard (e.g., requireRole(['HOST', 'BOTH']))
 */
export function requireRole(allowedRoles: Array<typeof users.$inferSelect.role>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.currentUser || !allowedRoles.includes(req.currentUser.role)) {
      return res.status(403).json({ error: "Insufficient role permissions" });
    }
    next();
  };
}