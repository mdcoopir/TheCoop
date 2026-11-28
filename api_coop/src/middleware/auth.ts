import type { Request, Response, NextFunction } from "express";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { env } from "../config/env.js";

if (!getApps().length) {
  initializeApp({
    projectId: env.GCP_PROJECT_ID, // Uses Cloud Run service account automatically
  });
}

export interface AuthenticatedRequest extends Request {
  auth?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    phoneNumber?: string;
  };
  currentUser?: typeof users.$inferSelect;
}

/**
 * 1. Verifies Google Cloud Identity Platform Bearer token & loads DB user profile
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Missing or invalid Authorization header" });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      return res.status(401).json({ error: "Missing or invalid Authorization header" });
    }

    const decoded = await getAuth().verifyIdToken(token);

    req.auth = {
      uid: decoded.uid,
      emailVerified: Boolean(decoded.email_verified),
      ...(decoded.email === undefined ? {} : { email: decoded.email }),
      ...(decoded.phone_number === undefined ? {} : { phoneNumber: decoded.phone_number }),
    };

    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.authUid, decoded.uid))
      .limit(1);

    if (dbUser) {
      req.currentUser = dbUser;
    }

    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired identity token" });
  }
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
 * 3. Role-based guard (e.g., requireRole(['LANDLORD', 'BOTH']))
 */
export function requireRole(allowedRoles: Array<typeof users.$inferSelect.role>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.currentUser || !allowedRoles.includes(req.currentUser.role)) {
      return res.status(403).json({ error: "Insufficient role permissions" });
    }
    next();
  };
}