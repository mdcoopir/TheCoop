import { Router, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  bookings,
  properties,
  propertyCalendarBlocks,
  propertyTaxRules,
  users,
} from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  TAX_RULE_TYPES,
  buildBookingsLedgerCsv,
  buildHostFinancialReport,
  buildMonthlyOccupancyCsv,
  buildTaxSummaryCsv,
  type BookingTaxLineItem,
  type HostFinancialBookingRow,
  type HostFinancialNonSellableBlock,
  type HostFinancialReport,
} from "../services/host-financials.service.js";

const router = Router();

function defaultDateWindow(): { startDate: string; endDate: string } {
  const now = new Date();
  const year = now.getUTCFullYear();
  const startDate = `${year}-01-01`;
  const endDate = now.toISOString().slice(0, 10);
  return { startDate, endDate };
}

function isMissingTableError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42P01" || code === "42703";
}

const reportQuerySchema = z
  .object({
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    propertyId: z.string().uuid().optional(),
  })
  .refine(
    (q) => !q.startDate || !q.endDate || q.startDate <= q.endDate,
    { message: "endDate must be on or after startDate", path: ["endDate"] }
  );

const exportQuerySchema = z
  .object({
    report: z.enum(["bookings", "taxes", "monthly"]).default("bookings"),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .optional(),
    propertyId: z.string().uuid().optional(),
  })
  .refine(
    (q) => !q.startDate || !q.endDate || q.startDate <= q.endDate,
    { message: "endDate must be on or after startDate", path: ["endDate"] }
  );

const propertyIdParamSchema = z.object({
  propertyId: z.string().uuid(),
});

const taxRuleParamSchema = z.object({
  propertyId: z.string().uuid(),
  taxId: z.string().uuid(),
});

const createTaxRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    taxType: z.enum(TAX_RULE_TYPES).default("PERCENTAGE"),
    rateBasisPoints: z.number().int().min(0).max(5000).default(0),
    flatAmountCents: z.number().int().min(0).max(100_000).default(0),
    appliesToCleaningFee: z.boolean().default(true),
    isActive: z.boolean().default(true),
  })
  .refine(
    (d) =>
      (d.taxType === "PERCENTAGE" && d.rateBasisPoints > 0) ||
      (d.taxType !== "PERCENTAGE" && d.flatAmountCents > 0),
    { message: "Provide a positive percentage rate or flat dollar amount for this tax rule." }
  );

const updateTaxRuleSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  taxType: z.enum(TAX_RULE_TYPES).optional(),
  rateBasisPoints: z.number().int().min(0).max(5000).optional(),
  flatAmountCents: z.number().int().min(0).max(100_000).optional(),
  appliesToCleaningFee: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

async function loadHostFinancialReportForUser(params: {
  hostId: string;
  startDate: string;
  endDate: string;
  propertyId?: string | undefined;
}): Promise<{
  report: HostFinancialReport;
  properties: Array<{
    id: string;
    title: string;
    city: string;
    stateProvince: string;
    status: string;
  }>;
  taxRules: Array<{
    id: string;
    propertyId: string;
    name: string;
    taxType: string;
    rateBasisPoints: number;
    flatAmountCents: number;
    appliesToCleaningFee: boolean;
    isActive: boolean;
  }>;
}> {
  const hostProperties = await db
    .select({
      id: properties.id,
      title: properties.title,
      city: properties.city,
      stateProvince: properties.stateProvince,
      status: properties.status,
      pricingStrategy: properties.pricingStrategy,
    })
    .from(properties)
    .where(eq(properties.hostId, params.hostId))
    .orderBy(asc(properties.title));

  const propertyIds = hostProperties.map((p) => p.id);
  if (propertyIds.length === 0) {
    return {
      report: buildHostFinancialReport({
        startDate: params.startDate,
        endDate: params.endDate,
        propertyId: params.propertyId ?? null,
        properties: [],
        bookings: [],
      }),
      properties: [],
      taxRules: [],
    };
  }

  const targetPropertyIds = params.propertyId
    ? propertyIds.filter((id) => id === params.propertyId)
    : propertyIds;

  if (targetPropertyIds.length === 0) {
    return {
      report: buildHostFinancialReport({
        startDate: params.startDate,
        endDate: params.endDate,
        propertyId: params.propertyId ?? null,
        properties: [],
        bookings: [],
      }),
      properties: hostProperties,
      taxRules: [],
    };
  }

  let bookingRows: Array<{
    id: string;
    propertyId: string;
    propertyTitle: string;
    propertyCity: string;
    propertyState: string;
    guestFirstName: string;
    guestLastName: string;
    checkIn: string;
    checkOut: string;
    guestCount: number;
    status: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
    payoutStatus: "HELD" | "PROCESSING" | "PAID" | "FAILED" | "REFUNDED";
    payoutAt: Date | null;
    nightlyRateSnapshotCents: number;
    pricingStrategySnapshot?: string | null;
    cleaningFeeSnapshotCents: number;
    serviceFeeCents: number;
    taxTotalCents: number;
    taxLineItemsSnapshot: unknown;
    totalAmountCents: number;
    createdAt: Date;
  }> = [];

  try {
    bookingRows = await db
      .select({
        id: bookings.id,
        propertyId: bookings.propertyId,
        propertyTitle: properties.title,
        propertyCity: properties.city,
        propertyState: properties.stateProvince,
        guestFirstName: users.firstName,
        guestLastName: users.lastName,
        checkIn: sql<string>`lower(${bookings.stayDates})::text`,
        checkOut: sql<string>`upper(${bookings.stayDates})::text`,
        guestCount: bookings.guestCount,
        status: bookings.status,
        payoutStatus: bookings.payoutStatus,
        payoutAt: bookings.payoutAt,
        nightlyRateSnapshotCents: bookings.nightlyRateSnapshotCents,
        pricingStrategySnapshot: bookings.pricingStrategySnapshot,
        cleaningFeeSnapshotCents: bookings.cleaningFeeSnapshotCents,
        serviceFeeCents: bookings.serviceFeeCents,
        taxTotalCents: bookings.taxTotalCents,
        taxLineItemsSnapshot: bookings.taxLineItemsSnapshot,
        totalAmountCents: bookings.totalAmountCents,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(properties, eq(bookings.propertyId, properties.id))
      .innerJoin(users, eq(bookings.guestId, users.id))
      .where(inArray(bookings.propertyId, targetPropertyIds))
      .orderBy(desc(bookings.createdAt));
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    bookingRows = await db
      .select({
        id: bookings.id,
        propertyId: bookings.propertyId,
        propertyTitle: properties.title,
        propertyCity: properties.city,
        propertyState: properties.stateProvince,
        guestFirstName: users.firstName,
        guestLastName: users.lastName,
        checkIn: sql<string>`lower(${bookings.stayDates})::text`,
        checkOut: sql<string>`upper(${bookings.stayDates})::text`,
        guestCount: bookings.guestCount,
        status: bookings.status,
        payoutStatus: bookings.payoutStatus,
        payoutAt: bookings.payoutAt,
        nightlyRateSnapshotCents: bookings.nightlyRateSnapshotCents,
        cleaningFeeSnapshotCents: bookings.cleaningFeeSnapshotCents,
        serviceFeeCents: bookings.serviceFeeCents,
        taxTotalCents: bookings.taxTotalCents,
        taxLineItemsSnapshot: bookings.taxLineItemsSnapshot,
        totalAmountCents: bookings.totalAmountCents,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(properties, eq(bookings.propertyId, properties.id))
      .innerJoin(users, eq(bookings.guestId, users.id))
      .where(inArray(bookings.propertyId, targetPropertyIds))
      .orderBy(desc(bookings.createdAt));
  }

  let nonSellableBlocks: HostFinancialNonSellableBlock[] = [];
  try {
    const blockRows = await db
      .select({
        propertyId: propertyCalendarBlocks.propertyId,
        startDate: sql<string>`lower(${propertyCalendarBlocks.blockedDates})::text`,
        endDate: sql<string>`upper(${propertyCalendarBlocks.blockedDates})::text`,
        reason: propertyCalendarBlocks.reason,
      })
      .from(propertyCalendarBlocks)
      .where(
        and(
          inArray(propertyCalendarBlocks.propertyId, targetPropertyIds),
          inArray(propertyCalendarBlocks.reason, ["OWNER_BLOCK", "MAINTENANCE"])
        )
      );
    nonSellableBlocks = blockRows;
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  let taxRules: Array<{
    id: string;
    propertyId: string;
    name: string;
    taxType: string;
    rateBasisPoints: number;
    flatAmountCents: number;
    appliesToCleaningFee: boolean;
    isActive: boolean;
  }> = [];

  try {
    taxRules = await db
      .select({
        id: propertyTaxRules.id,
        propertyId: propertyTaxRules.propertyId,
        name: propertyTaxRules.name,
        taxType: propertyTaxRules.taxType,
        rateBasisPoints: propertyTaxRules.rateBasisPoints,
        flatAmountCents: propertyTaxRules.flatAmountCents,
        appliesToCleaningFee: propertyTaxRules.appliesToCleaningFee,
        isActive: propertyTaxRules.isActive,
      })
      .from(propertyTaxRules)
      .where(inArray(propertyTaxRules.propertyId, propertyIds))
      .orderBy(asc(propertyTaxRules.name));
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  const normalizedBookings: HostFinancialBookingRow[] = bookingRows.map((row) => ({
    id: row.id,
    propertyId: row.propertyId,
    propertyTitle: row.propertyTitle,
    propertyCity: row.propertyCity,
    propertyState: row.propertyState,
    guestName: `${row.guestFirstName} ${row.guestLastName.slice(0, 1)}.`,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    guestCount: row.guestCount,
    status: row.status,
    payoutStatus: row.payoutStatus,
    payoutAt: row.payoutAt ? row.payoutAt.toISOString() : null,
    nightlyRateSnapshotCents: row.nightlyRateSnapshotCents,
    pricingStrategySnapshot: row.pricingStrategySnapshot ?? null,
    cleaningFeeSnapshotCents: row.cleaningFeeSnapshotCents,
    serviceFeeCents: row.serviceFeeCents,
    taxTotalCents: row.taxTotalCents ?? 0,
    taxLineItemsSnapshot: Array.isArray(row.taxLineItemsSnapshot)
      ? (row.taxLineItemsSnapshot as BookingTaxLineItem[])
      : [],
    totalAmountCents: row.totalAmountCents,
    createdAt: row.createdAt.toISOString(),
  }));

  const report = buildHostFinancialReport({
    startDate: params.startDate,
    endDate: params.endDate,
    propertyId: params.propertyId ?? null,
    properties: hostProperties,
    bookings: normalizedBookings,
    nonSellableBlocks,
  });

  return { report, properties: hostProperties, taxRules };
}

// ===========================================================================
// 1. HOST EARNINGS, OCCUPANCY & TAX REPORT SUMMARY
// ===========================================================================
router.get(
  "/host/summary",
  requireAuth,
  validate({ query: reportQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const q = res.locals.validatedQuery as z.infer<typeof reportQuerySchema>;
      const defaults = defaultDateWindow();
      const startDate = q.startDate ?? defaults.startDate;
      const endDate = q.endDate ?? defaults.endDate;

      const data = await loadHostFinancialReportForUser({
        hostId: user.id,
        startDate,
        endDate,
        ...(q.propertyId ? { propertyId: q.propertyId } : {}),
      });

      return res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 2. HOST FINANCIAL & TAX CSV EXPORT (RFC 4180 + FORMULA SAFE)
// ===========================================================================
router.get(
  "/host/export.csv",
  requireAuth,
  validate({ query: exportQuerySchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const q = res.locals.validatedQuery as z.infer<typeof exportQuerySchema>;
      const defaults = defaultDateWindow();
      const startDate = q.startDate ?? defaults.startDate;
      const endDate = q.endDate ?? defaults.endDate;

      const { report } = await loadHostFinancialReportForUser({
        hostId: user.id,
        startDate,
        endDate,
        ...(q.propertyId ? { propertyId: q.propertyId } : {}),
      });

      let csv: string;
      let filePrefix: string;
      if (q.report === "taxes") {
        csv = buildTaxSummaryCsv(report);
        filePrefix = "vmp-host-tax-report";
      } else if (q.report === "monthly") {
        csv = buildMonthlyOccupancyCsv(report);
        filePrefix = "vmp-host-monthly-occupancy";
      } else {
        csv = buildBookingsLedgerCsv(report);
        filePrefix = "vmp-host-earnings-ledger";
      }

      const filename = `${filePrefix}-${startDate}-to-${endDate}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================================
// 3. PER-PROPERTY LOCAL TAX RULES (CRUD FOR HOST)
// ===========================================================================
router.get(
  "/properties/:propertyId/taxes",
  requireAuth,
  validate({ params: propertyIdParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.params as z.infer<typeof propertyIdParamSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const rules = await db
        .select()
        .from(propertyTaxRules)
        .where(eq(propertyTaxRules.propertyId, owned.id))
        .orderBy(asc(propertyTaxRules.name));

      return res.status(200).json({ taxRules: rules });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/properties/:propertyId/taxes",
  requireAuth,
  validate({ params: propertyIdParamSchema, body: createTaxRuleSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId } = req.params as z.infer<typeof propertyIdParamSchema>;
      const body = req.body as z.infer<typeof createTaxRuleSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [created] = await db
        .insert(propertyTaxRules)
        .values({
          propertyId: owned.id,
          name: body.name,
          taxType: body.taxType,
          rateBasisPoints: body.taxType === "PERCENTAGE" ? body.rateBasisPoints : 0,
          flatAmountCents: body.taxType !== "PERCENTAGE" ? body.flatAmountCents : 0,
          appliesToCleaningFee: body.appliesToCleaningFee,
          isActive: body.isActive,
          updatedAt: new Date(),
        })
        .returning();

      return res.status(201).json({ taxRule: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/properties/:propertyId/taxes/:taxId",
  requireAuth,
  validate({ params: taxRuleParamSchema, body: updateTaxRuleSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId, taxId } = req.params as z.infer<typeof taxRuleParamSchema>;
      const body = req.body as z.infer<typeof updateTaxRuleSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [updated] = await db
        .update(propertyTaxRules)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.taxType !== undefined ? { taxType: body.taxType } : {}),
          ...(body.rateBasisPoints !== undefined ? { rateBasisPoints: body.rateBasisPoints } : {}),
          ...(body.flatAmountCents !== undefined ? { flatAmountCents: body.flatAmountCents } : {}),
          ...(body.appliesToCleaningFee !== undefined
            ? { appliesToCleaningFee: body.appliesToCleaningFee }
            : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(eq(propertyTaxRules.id, taxId), eq(propertyTaxRules.propertyId, owned.id))
        )
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Local tax rule not found" });
      }

      return res.status(200).json({ taxRule: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/properties/:propertyId/taxes/:taxId",
  requireAuth,
  validate({ params: taxRuleParamSchema }),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const user = req.currentUser;
      if (!user) return res.status(401).json({ error: "User profile not found" });

      const { propertyId, taxId } = req.params as z.infer<typeof taxRuleParamSchema>;

      const [owned] = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.hostId, user.id)))
        .limit(1);

      if (!owned) {
        return res.status(404).json({ error: "Property not found or unauthorized" });
      }

      const [deleted] = await db
        .delete(propertyTaxRules)
        .where(
          and(eq(propertyTaxRules.id, taxId), eq(propertyTaxRules.propertyId, owned.id))
        )
        .returning({ id: propertyTaxRules.id });

      if (!deleted) {
        return res.status(404).json({ error: "Local tax rule not found" });
      }

      return res.status(200).json({ deletedId: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
