import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  properties,
  propertyPhotos,
  propertyCalendarBlocks,
  propertyRateOverrides,
} from "../db/schema.js";
import {
  requireAuth,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------

const searchPropertiesQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusMiles: z.coerce.number().min(1).max(250).default(25),
    city: z.string().min(1).max(100).optional(),
    checkIn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    checkOut: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    guests: z.coerce.number().int().min(1).max(30).optional(),
    maxNightlyRateCents: z.coerce.number().int().positive().optional(),
    amenities: z
      .string()
      .optional()
      .transform((val) =>
        val
          ? val
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      ),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine(
    (data) => {
      if (data.checkIn && data.checkOut) return data.checkIn < data.checkOut;
      return !data.checkIn && !data.checkOut;
    },
    {
      message: "Both checkIn and checkOut must be provided together, with checkOut after checkIn",
      path: ["checkOut"],
    }
  );

const propertyIdParamSchema = z.object({
  id: z.string().uuid(),
});

const createPropertySchema = z.object({
  title: z.string().min(5).max(150),
  description: z.string().min(20).max(5000),
  propertyType: z.string().min(2).max(50),
  addressLine1: z.string().min(3).max(255),
  city: z.string().min(2).max(100),
  stateProvince: z.string().min(2).max(100),
  postalCode: z.string().min(2).max(20),
  countryCode: z.string().length(2).toUpperCase(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  maxGuests: z.number().int().min(1).max(30),
  bedrooms: z.number().int().min(0).max(20),
  beds: z.number().int().min(0).max(40),
  bathrooms: z.number().min(0).max(20),
  baseNightlyRateCents: z.number().int().min(100),
  cleaningFeeCents: z.number().int().min(0).default(0),
  securityDepositCents: z.number().int().min(0).default(0),
  amenities: z.array(z.string()).default([]),
});

const updateStatusSchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]),
});

const createCalendarBlockSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    reason: z.enum(["OWNER_BLOCK", "MAINTENANCE"]),
    notes: z.string().max(255).optional(),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: "endDate must be after startDate",
    path: ["endDate"],
  });

// ===========================================================================
// 1. PUBLIC PROPERTY SEARCH (PostGIS Radius + Availability + Amenities)
// ===========================================================================
router.get(
  "/search",
  validate({ query: searchPropertiesQuerySchema }),
  async (req: Request, res: Response, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof searchPropertiesQuerySchema>;
      const conditions: SQL[] = [eq(properties.status, "ACTIVE")];

      // PostGIS radius filter (1 mile = 1609.344 meters)
      const hasCoords = q.lat !== undefined && q.lng !== undefined;
      if (hasCoords) {
        const radiusMeters = q.radiusMiles * 1609.344;
        conditions.push(
          sql`ST_DWithin(
            ${properties.location},
            ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography,
            ${radiusMeters}
          )`
        );
      } else if (q.city) {
        conditions.push(sql`LOWER(${properties.city}) = LOWER(${q.city})`);
      }

      if (q.guests !== undefined) {
        conditions.push(sql`${properties.maxGuests} >= ${q.guests}`);
      }

      if (q.maxNightlyRateCents !== undefined) {
        conditions.push(sql`${properties.baseNightlyRateCents} <= ${q.maxNightlyRateCents}`);
      }

      // JSONB containment operator (@>) ensures property has all requested amenities
      if (q.amenities.length > 0) {
        const amenitiesJson = JSON.stringify(q.amenities);
        conditions.push(sql`${properties.amenities} @> ${amenitiesJson}::jsonb`);
      }

      // Exclude properties with ANY overlapping block in property_calendar_blocks
      if (q.checkIn && q.checkOut) {
        const requestedRange = `[${q.checkIn},${q.checkOut})`;
        conditions.push(
          sql`NOT EXISTS (
            SELECT 1 FROM ${propertyCalendarBlocks} pcb
            WHERE pcb.property_id = ${properties.id}
              AND pcb.blocked_dates && ${requestedRange}::daterange
          )`
        );
      }

      const distanceExpr = hasCoords
        ? sql<number>`ROUND((ST_Distance(
            ${properties.location},
            ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography
          ) / 1609.344)::numeric, 1)`
        : sql<number | null>`NULL`;

      const rows = await db
        .select({
          id: properties.id,
          title: properties.title,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          maxGuests: properties.maxGuests,
          bedrooms: properties.bedrooms,
          beds: properties.beds,
          bathrooms: properties.bathrooms,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          cleaningFeeCents: properties.cleaningFeeCents,
          amenities: properties.amenities,
          distanceMiles: distanceExpr,
          coverPhotoUrl: sql<string | null>`(
            SELECT storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties.id}
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
        })
        .from(properties)
        .where(and(...conditions))
        .orderBy(hasCoords ? asc(distanceExpr) : asc(properties.createdAt))
        .limit(q.limit)
        .offset(q.offset);

      return res.status(200).json({ results: rows, count: rows.length });
    } catch (err) {
      next(err);
    }
  }
);

// Add to src/routes/properties.routes.ts (BEFORE router.get("/:id", ...))
router.get(
  "/mine",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const myProperties = await db
        .select({
          id: properties.id,
          title: properties.title,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          maxGuests: properties.maxGuests,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          status: properties.status,
          createdAt: properties.createdAt,
          coverPhotoUrl: sql<string | null>`(
            SELECT storage_url FROM ${propertyPhotos} pp
            WHERE pp.property_id = ${properties.id}
            ORDER BY pp.is_cover DESC, pp.display_order ASC
            LIMIT 1
          )`,
        })
        .from(properties)
        .where(eq(properties.landlordId, user.id))
        .orderBy(sql`${properties.createdAt} DESC`);

      return res.status(200).json({ properties: myProperties });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. GET PROPERTY DETAILS + PHOTOS + AVAILABILITY CALENDAR
// ===========================================================================
router.get(
  "/:id",
  validate({ params: propertyIdParamSchema }),
  async (req: Request, res: Response, next) => {
    try {
      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [property] = await db
        .select({
          id: properties.id,
          landlordId: properties.landlordId,
          title: properties.title,
          description: properties.description,
          propertyType: properties.propertyType,
          city: properties.city,
          stateProvince: properties.stateProvince,
          countryCode: properties.countryCode,
          lat: sql<number>`ST_Y(${properties.location}::geometry)`,
          lng: sql<number>`ST_X(${properties.location}::geometry)`,
          maxGuests: properties.maxGuests,
          bedrooms: properties.bedrooms,
          beds: properties.beds,
          bathrooms: properties.bathrooms,
          baseNightlyRateCents: properties.baseNightlyRateCents,
          cleaningFeeCents: properties.cleaningFeeCents,
          securityDepositCents: properties.securityDepositCents,
          amenities: properties.amenities,
          status: properties.status,
        })
        .from(properties)
        .where(eq(properties.id, id))
        .limit(1);

      if (!property) {
        return res.status(404).json({ error: "Property not found" });
      }

      const [photos, blocks, rateOverrides] = await Promise.all([
        db
          .select()
          .from(propertyPhotos)
          .where(eq(propertyPhotos.propertyId, id))
          .orderBy(asc(propertyPhotos.displayOrder)),
        db
          .select({
            id: propertyCalendarBlocks.id,
            blockedDates: propertyCalendarBlocks.blockedDates,
            reason: propertyCalendarBlocks.reason,
          })
          .from(propertyCalendarBlocks)
          .where(
            and(
              eq(propertyCalendarBlocks.propertyId, id),
              sql`upper(${propertyCalendarBlocks.blockedDates}) >= CURRENT_DATE`
            )
          ),
        db
          .select()
          .from(propertyRateOverrides)
          .where(
            and(
              eq(propertyRateOverrides.propertyId, id),
              sql`upper(${propertyRateOverrides.dateRange}) >= CURRENT_DATE`
            )
          ),
      ]);

      return res.status(200).json({
        property,
        photos,
        calendar: {
          blockedRanges: blocks,
          rateOverrides,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. CREATE PROPERTY LISTING (LANDLORD — DRAFT STATUS)
// ===========================================================================
router.post(
  "/",
  requireAuth,
  requireVerifiedIdentity,
  validate({ body: createPropertySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const body = req.body as z.infer<typeof createPropertySchema>;

      const [created] = await db
        .insert(properties)
        .values({
          landlordId: user.id,
          title: body.title,
          description: body.description,
          propertyType: body.propertyType,
          addressLine1: body.addressLine1,
          city: body.city,
          stateProvince: body.stateProvince,
          postalCode: body.postalCode,
          countryCode: body.countryCode,
          location: sql`ST_SetSRID(ST_MakePoint(${body.lng}, ${body.lat}), 4326)::geography`,
          maxGuests: body.maxGuests,
          bedrooms: body.bedrooms,
          beds: body.beds,
          bathrooms: body.bathrooms.toFixed(1),
          baseNightlyRateCents: body.baseNightlyRateCents,
          cleaningFeeCents: body.cleaningFeeCents,
          securityDepositCents: body.securityDepositCents,
          amenities: body.amenities,
          status: "DRAFT",
        })
        .returning({ id: properties.id, status: properties.status });

      return res.status(201).json({ property: created });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 4. PUBLISH OR PAUSE LISTING (Enforces Stripe Connect Payout Setup)
// ===========================================================================
router.patch(
  "/:id/status",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: updateStatusSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const { status } = req.body as z.infer<typeof updateStatusSchema>;

      if (status === "ACTIVE" && !user.stripeConnectAccountId) {
        return res.status(403).json({
          error: "Complete Stripe Connect payout onboarding before publishing a property",
        });
      }

      const [updated] = await db
        .update(properties)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(properties.id, id), eq(properties.landlordId, user.id)))
        .returning({ id: properties.id, status: properties.status });

      if (!updated) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      return res.status(200).json({ property: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 5. LANDLORD MANUAL CALENDAR BLOCKS (Add / Remove)
// ===========================================================================
router.post(
  "/:id/calendar/blocks",
  requireAuth,
  requireVerifiedIdentity,
  validate({ params: propertyIdParamSchema, body: createCalendarBlockSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createCalendarBlockSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.landlordId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const halfOpenRange = `[${body.startDate},${body.endDate})`;

      // If dates overlap an existing booking or block, PostgreSQL throws 23P01 -> handled as 409 Conflict
      const [block] = await db
        .insert(propertyCalendarBlocks)
        .values({
          propertyId: owned.id,
          blockedDates: halfOpenRange,
          reason: body.reason,
          notes: body.notes ?? null,
        })
        .returning();

      return res.status(201).json({ block });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:id/calendar/blocks/:blockId",
  requireAuth,
  validate({
    params: z.object({ id: z.string().uuid(), blockId: z.string().uuid() }),
  }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { id, blockId } = req.params as { id: string; blockId: string };

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, id), eq(properties.landlordId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      // Only allow deleting manual blocks (never delete guest BOOKED rows directly)
      const [deleted] = await db
        .delete(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.id, blockId),
            eq(propertyCalendarBlocks.propertyId, owned.id),
            sql`${propertyCalendarBlocks.reason} != 'BOOKED'`
          )
        )
        .returning({ id: propertyCalendarBlocks.id });

      if (!deleted) {
        return res.status(404).json({
          error: "Manual calendar block not found (active guest bookings cannot be deleted here)",
        });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;