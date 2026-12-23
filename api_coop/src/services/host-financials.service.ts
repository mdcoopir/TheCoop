export const TAX_RULE_TYPES = [
  "PERCENTAGE",
  "FLAT_PER_NIGHT",
  "FLAT_PER_STAY",
] as const;

export type TaxRuleType = (typeof TAX_RULE_TYPES)[number];

export interface PropertyTaxRuleInput {
  id: string;
  name: string;
  taxType: TaxRuleType | string;
  rateBasisPoints: number;
  flatAmountCents: number;
  appliesToCleaningFee: boolean;
  isActive?: boolean | undefined;
}

export interface BookingTaxLineItem {
  ruleId: string;
  name: string;
  taxType: TaxRuleType;
  rateBasisPoints: number;
  flatAmountCents: number;
  amountCents: number;
}

export interface BookingTaxCalculationResult {
  taxTotalCents: number;
  lineItems: BookingTaxLineItem[];
}

export function calculateBookingTaxLineItems(input: {
  accommodationSubtotalCents: number;
  cleaningFeeCents: number;
  nights: number;
  taxRules: PropertyTaxRuleInput[];
}): BookingTaxCalculationResult {
  const nights = Math.max(1, Math.round(input.nights));
  const accommodation = Math.max(0, Math.round(input.accommodationSubtotalCents));
  const cleaning = Math.max(0, Math.round(input.cleaningFeeCents));

  const lineItems: BookingTaxLineItem[] = [];
  let taxTotalCents = 0;

  for (const rule of input.taxRules) {
    if (rule.isActive === false) continue;

    const normalizedType: TaxRuleType =
      rule.taxType === "FLAT_PER_NIGHT" || rule.taxType === "FLAT_PER_STAY"
        ? rule.taxType
        : "PERCENTAGE";

    let amountCents = 0;
    if (normalizedType === "PERCENTAGE") {
      const bps = Math.max(0, Math.min(5000, Math.round(rule.rateBasisPoints || 0)));
      const taxableBase = accommodation + (rule.appliesToCleaningFee ? cleaning : 0);
      amountCents = Math.round((taxableBase * bps) / 10_000);
    } else if (normalizedType === "FLAT_PER_NIGHT") {
      const flat = Math.max(0, Math.round(rule.flatAmountCents || 0));
      amountCents = flat * nights;
    } else {
      amountCents = Math.max(0, Math.round(rule.flatAmountCents || 0));
    }

    if (amountCents <= 0) continue;

    taxTotalCents += amountCents;
    lineItems.push({
      ruleId: rule.id,
      name: rule.name,
      taxType: normalizedType,
      rateBasisPoints: Math.max(0, Math.round(rule.rateBasisPoints || 0)),
      flatAmountCents: Math.max(0, Math.round(rule.flatAmountCents || 0)),
      amountCents,
    });
  }

  return { taxTotalCents, lineItems };
}

export function formatTaxRuleRateLabel(rule: {
  taxType: TaxRuleType | string;
  rateBasisPoints: number;
  flatAmountCents: number;
}): string {
  if (rule.taxType === "FLAT_PER_NIGHT") {
    return `$${(rule.flatAmountCents / 100).toFixed(2)}/night`;
  }
  if (rule.taxType === "FLAT_PER_STAY") {
    return `$${(rule.flatAmountCents / 100).toFixed(2)}/stay`;
  }
  return `${(rule.rateBasisPoints / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
}

export interface HostFinancialPropertyRow {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
  status: string;
  pricingStrategy?: string | null | undefined;
}

export interface HostFinancialNonSellableBlock {
  propertyId: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD exclusive
  reason: "OWNER_BLOCK" | "MAINTENANCE" | string;
}

export interface HostFinancialBookingRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  guestName: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  guestCount: number;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "REFUNDED";
  payoutStatus: "HELD" | "PROCESSING" | "PAID" | "FAILED" | "REFUNDED";
  payoutAt: string | null;
  nightlyRateSnapshotCents: number;
  pricingStrategySnapshot?: string | null | undefined;
  cleaningFeeSnapshotCents: number;
  serviceFeeCents: number;
  taxTotalCents: number;
  taxLineItemsSnapshot: BookingTaxLineItem[];
  totalAmountCents: number;
  createdAt: string;
}

export interface FinancialLedgerItem {
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  status: string;
  payoutStatus: string;
  payoutAt: string | null;
  pricingStrategy?: string | null | undefined;
  accommodationCents: number;
  cleaningCents: number;
  taxTotalCents: number;
  taxLineItems: BookingTaxLineItem[];
  serviceFeeCents: number;
  guestTotalCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
}

export interface MonthlyFinancialPoint {
  month: string; // YYYY-MM
  label: string; // e.g. "Jul 2026"
  bookingsCount: number;
  bookedNights: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
  cleaningCents: number;
  taxCollectedCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
  payoutPaidCents: number;
  payoutHeldCents: number;
}

export interface PropertyFinancialBreakdown {
  propertyId: string;
  propertyTitle: string;
  location: string;
  status: string;
  pricingStrategy?: string | null | undefined;
  bookingsCount: number;
  bookedNights: number;
  blockedNights?: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
  cleaningCents: number;
  taxCollectedCents: number;
  netHostEarningsExclTaxCents: number;
  hostPayoutInclTaxCents: number;
}

export interface PricingStrategyFinancialBreakdown {
  strategyGroup: "AI_DYNAMIC" | "MANUAL";
  label: string;
  propertiesCount: number;
  bookingsCount: number;
  bookedNights: number;
  availableNights: number;
  occupancyPercent: number;
  adrCents: number;
  revParCents: number;
  accommodationCents: number;
}

export interface TaxSummaryRow {
  propertyId: string;
  propertyTitle: string;
  location: string;
  taxName: string;
  taxType: TaxRuleType;
  rateLabel: string;
  bookingsCount: number;
  taxableRevenueCents: number;
  totalTaxCents: number;
}

export interface HostFinancialReport {
  startDate: string;
  endDate: string;
  propertyId: string | null;
  summary: {
    grossBookingVolumeCents: number;
    accommodationRevenueCents: number;
    cleaningFeeRevenueCents: number;
    netHostEarningsExclTaxCents: number;
    taxCollectedCents: number;
    totalHostPayoutInclTaxCents: number;
    payoutPaidCents: number;
    payoutHeldCents: number;
    platformServiceFeeCents: number;
    confirmedBookingsCount: number;
    cancelledBookingsCount: number;
    bookedNights: number;
    blockedNights?: number;
    availableNights: number;
    occupancyPercent: number;
    adrCents: number;
    revParCents: number;
  };
  monthly: MonthlyFinancialPoint[];
  byProperty: PropertyFinancialBreakdown[];
  byPricingStrategy?: PricingStrategyFinancialBreakdown[];
  taxSummary: TaxSummaryRow[];
  ledger: FinancialLedgerItem[];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseIsoDayMs(isoDate: string): number {
  return Date.UTC(
    Number(isoDate.slice(0, 4)),
    Number(isoDate.slice(5, 7)) - 1,
    Number(isoDate.slice(8, 10))
  );
}

function formatMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return yearMonth;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function enumerateMonths(startDate: string, endDate: string): Array<{
  month: string;
  startMs: number;
  endExclusiveMs: number;
  daysInRange: number;
}> {
  const startMs = parseIsoDayMs(startDate);
  const endInclusiveMs = parseIsoDayMs(endDate);
  const endExclusiveMs = endInclusiveMs + MS_PER_DAY;
  if (endExclusiveMs <= startMs) return [];

  const result: Array<{
    month: string;
    startMs: number;
    endExclusiveMs: number;
    daysInRange: number;
  }> = [];

  let cursorYear = Number(startDate.slice(0, 4));
  let cursorMonth = Number(startDate.slice(5, 7)) - 1;

  while (true) {
    const monthStartMs = Date.UTC(cursorYear, cursorMonth, 1);
    if (monthStartMs >= endExclusiveMs) break;
    const nextMonthStartMs = Date.UTC(cursorYear, cursorMonth + 1, 1);
    const segStart = Math.max(monthStartMs, startMs);
    const segEnd = Math.min(nextMonthStartMs, endExclusiveMs);
    const daysInRange = Math.max(0, Math.round((segEnd - segStart) / MS_PER_DAY));
    const ym = `${cursorYear}-${String(cursorMonth + 1).padStart(2, "0")}`;
    result.push({
      month: ym,
      startMs: segStart,
      endExclusiveMs: segEnd,
      daysInRange,
    });
    cursorMonth += 1;
    if (cursorMonth > 11) {
      cursorMonth = 0;
      cursorYear += 1;
    }
  }

  return result;
}

function overlapNights(
  stayStartMs: number,
  stayEndMs: number,
  windowStartMs: number,
  windowEndExclusiveMs: number
): number {
  const start = Math.max(stayStartMs, windowStartMs);
  const end = Math.min(stayEndMs, windowEndExclusiveMs);
  if (end <= start) return 0;
  return Math.round((end - start) / MS_PER_DAY);
}

export function buildHostFinancialReport(input: {
  startDate: string;
  endDate: string;
  propertyId?: string | null | undefined;
  properties: HostFinancialPropertyRow[];
  bookings: HostFinancialBookingRow[];
  nonSellableBlocks?: HostFinancialNonSellableBlock[] | undefined;
}): HostFinancialReport {
  const filteredProperties = input.propertyId
    ? input.properties.filter((p) => p.id === input.propertyId)
    : input.properties;

  const startMs = parseIsoDayMs(input.startDate);
  const endExclusiveMs = parseIsoDayMs(input.endDate) + MS_PER_DAY;
  const totalPeriodDays = Math.max(1, Math.round((endExclusiveMs - startMs) / MS_PER_DAY));

  const months = enumerateMonths(input.startDate, input.endDate);
  const activeProperties = filteredProperties.filter((p) => p.status !== "ARCHIVED");
  const occupancyProperties = activeProperties.length > 0 ? activeProperties : filteredProperties;
  const occupancyPropertyIds = new Set(occupancyProperties.map((p) => p.id));
  const propertyCountForOccupancy = Math.max(1, occupancyProperties.length);

  // Deduplicate OWNER_BLOCK / MAINTENANCE days per property within [startDate, endDate]
  const blockedDaysByProperty = new Map<string, Set<number>>();
  for (const blk of input.nonSellableBlocks ?? []) {
    if (blk.reason !== "OWNER_BLOCK" && blk.reason !== "MAINTENANCE") continue;
    if (!occupancyPropertyIds.has(blk.propertyId)) continue;
    const bStart = Math.max(startMs, parseIsoDayMs(blk.startDate));
    const bEnd = Math.min(endExclusiveMs, parseIsoDayMs(blk.endDate));
    if (bEnd <= bStart) continue;
    let daySet = blockedDaysByProperty.get(blk.propertyId);
    if (!daySet) {
      daySet = new Set<number>();
      blockedDaysByProperty.set(blk.propertyId, daySet);
    }
    for (let t = bStart; t < bEnd; t += MS_PER_DAY) {
      daySet.add(Math.floor(t / MS_PER_DAY));
    }
  }

  let totalBlockedNights = 0;
  for (const set of blockedDaysByProperty.values()) {
    totalBlockedNights += set.size;
  }

  const monthMap = new Map<string, MonthlyFinancialPoint>();
  for (const m of months) {
    const mStartDay = Math.floor(m.startMs / MS_PER_DAY);
    const mEndDay = Math.floor(m.endExclusiveMs / MS_PER_DAY);
    let monthBlockedNights = 0;
    for (const daySet of blockedDaysByProperty.values()) {
      for (const d of daySet) {
        if (d >= mStartDay && d < mEndDay) monthBlockedNights += 1;
      }
    }
    monthMap.set(m.month, {
      month: m.month,
      label: formatMonthLabel(m.month),
      bookingsCount: 0,
      bookedNights: 0,
      availableNights: Math.max(0, m.daysInRange * propertyCountForOccupancy - monthBlockedNights),
      occupancyPercent: 0,
      adrCents: 0,
      revParCents: 0,
      accommodationCents: 0,
      cleaningCents: 0,
      taxCollectedCents: 0,
      netHostEarningsExclTaxCents: 0,
      hostPayoutInclTaxCents: 0,
      payoutPaidCents: 0,
      payoutHeldCents: 0,
    });
  }

  const propertyStrategyById = new Map<string, string>();
  const propertyMap = new Map<string, PropertyFinancialBreakdown>();
  for (const prop of filteredProperties) {
    const strat = prop.pricingStrategy ?? "FIXED_BASE";
    propertyStrategyById.set(prop.id, strat);
    const propBlocked = blockedDaysByProperty.get(prop.id)?.size ?? 0;
    propertyMap.set(prop.id, {
      propertyId: prop.id,
      propertyTitle: prop.title,
      location: `${prop.city}, ${prop.stateProvince}`,
      status: prop.status,
      pricingStrategy: strat,
      bookingsCount: 0,
      bookedNights: 0,
      blockedNights: propBlocked,
      availableNights: Math.max(0, totalPeriodDays - propBlocked),
      occupancyPercent: 0,
      adrCents: 0,
      revParCents: 0,
      accommodationCents: 0,
      cleaningCents: 0,
      taxCollectedCents: 0,
      netHostEarningsExclTaxCents: 0,
      hostPayoutInclTaxCents: 0,
    });
  }

  const strategyBuckets: Record<"AI_DYNAMIC" | "MANUAL", PricingStrategyFinancialBreakdown> = {
    AI_DYNAMIC: {
      strategyGroup: "AI_DYNAMIC",
      label: "AI Smart Pricing",
      propertiesCount: 0,
      bookingsCount: 0,
      bookedNights: 0,
      availableNights: 0,
      occupancyPercent: 0,
      adrCents: 0,
      revParCents: 0,
      accommodationCents: 0,
    },
    MANUAL: {
      strategyGroup: "MANUAL",
      label: "Manual / Standard Pricing",
      propertiesCount: 0,
      bookingsCount: 0,
      bookedNights: 0,
      availableNights: 0,
      occupancyPercent: 0,
      adrCents: 0,
      revParCents: 0,
      accommodationCents: 0,
    },
  };
  for (const prop of occupancyProperties) {
    const group: "AI_DYNAMIC" | "MANUAL" =
      prop.pricingStrategy === "AI_DYNAMIC" ? "AI_DYNAMIC" : "MANUAL";
    const propBlocked = blockedDaysByProperty.get(prop.id)?.size ?? 0;
    strategyBuckets[group].propertiesCount += 1;
    strategyBuckets[group].availableNights += Math.max(0, totalPeriodDays - propBlocked);
  }

  const taxSummaryMap = new Map<string, TaxSummaryRow>();
  const ledger: FinancialLedgerItem[] = [];

  let grossBookingVolumeCents = 0;
  let accommodationRevenueCents = 0;
  let cleaningFeeRevenueCents = 0;
  let taxCollectedCents = 0;
  let platformServiceFeeCents = 0;
  let payoutPaidCents = 0;
  let payoutHeldCents = 0;
  let confirmedBookingsCount = 0;
  let cancelledBookingsCount = 0;
  let totalBookedNightsInWindow = 0;

  for (const b of input.bookings) {
    if (input.propertyId && b.propertyId !== input.propertyId) continue;
    if (b.status === "PENDING_PAYMENT") continue;

    const stayStartMs = parseIsoDayMs(b.checkIn);
    const stayEndMs = parseIsoDayMs(b.checkOut);
    const nights = Math.max(1, Math.round((stayEndMs - stayStartMs) / MS_PER_DAY));
    const windowNights = overlapNights(stayStartMs, stayEndMs, startMs, endExclusiveMs);
    const checkInInWindow = stayStartMs >= startMs && stayStartMs < endExclusiveMs;

    if (windowNights === 0 && !checkInInWindow) continue;

    if (b.status === "CANCELLED" || b.status === "REFUNDED") {
      cancelledBookingsCount += 1;
      ledger.push({
        bookingId: b.id,
        propertyId: b.propertyId,
        propertyTitle: b.propertyTitle,
        propertyLocation: `${b.propertyCity}, ${b.propertyState}`,
        guestName: b.guestName,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        nights,
        status: b.status,
        payoutStatus: b.payoutStatus,
        payoutAt: b.payoutAt,
        pricingStrategy:
          b.pricingStrategySnapshot ?? propertyStrategyById.get(b.propertyId) ?? "FIXED_BASE",
        accommodationCents: 0,
        cleaningCents: 0,
        taxTotalCents: 0,
        taxLineItems: [],
        serviceFeeCents: 0,
        guestTotalCents: b.totalAmountCents,
        netHostEarningsExclTaxCents: 0,
        hostPayoutInclTaxCents: 0,
      });
      continue;
    }

    // Confirmed or Completed booking
    confirmedBookingsCount += 1;
    const taxTotal = Math.max(0, b.taxTotalCents || 0);
    const cleaning = Math.max(0, b.cleaningFeeSnapshotCents || 0);
    const serviceFee = Math.max(0, b.serviceFeeCents || 0);
    const hostPayoutInclTax = Math.max(0, b.totalAmountCents - serviceFee);
    const accommodation = Math.max(
      0,
      hostPayoutInclTax - cleaning - taxTotal
    );
    const netHostEarningsExclTax = accommodation + cleaning;

    grossBookingVolumeCents += b.totalAmountCents;
    accommodationRevenueCents += accommodation;
    cleaningFeeRevenueCents += cleaning;
    taxCollectedCents += taxTotal;
    platformServiceFeeCents += serviceFee;
    if (b.payoutStatus === "PAID") {
      payoutPaidCents += hostPayoutInclTax;
    } else if (b.payoutStatus === "HELD" || b.payoutStatus === "PROCESSING") {
      payoutHeldCents += hostPayoutInclTax;
    }

    totalBookedNightsInWindow += windowNights;

    const checkInMonth = b.checkIn.slice(0, 7);
    const monthBucket = monthMap.get(checkInMonth);
    if (monthBucket) {
      monthBucket.bookingsCount += 1;
      monthBucket.accommodationCents += accommodation;
      monthBucket.cleaningCents += cleaning;
      monthBucket.taxCollectedCents += taxTotal;
      monthBucket.netHostEarningsExclTaxCents += netHostEarningsExclTax;
      monthBucket.hostPayoutInclTaxCents += hostPayoutInclTax;
      if (b.payoutStatus === "PAID") {
        monthBucket.payoutPaidCents += hostPayoutInclTax;
      } else if (b.payoutStatus === "HELD" || b.payoutStatus === "PROCESSING") {
        monthBucket.payoutHeldCents += hostPayoutInclTax;
      }
    }

    // Attribute exact overlapped nights to each month for accurate occupancy %
    for (const m of months) {
      const mNights = overlapNights(stayStartMs, stayEndMs, m.startMs, m.endExclusiveMs);
      if (mNights > 0) {
        const mb = monthMap.get(m.month);
        if (mb) mb.bookedNights += mNights;
      }
    }

    const propBucket = propertyMap.get(b.propertyId);
    if (propBucket) {
      propBucket.bookingsCount += 1;
      propBucket.bookedNights += windowNights;
      propBucket.accommodationCents += accommodation;
      propBucket.cleaningCents += cleaning;
      propBucket.taxCollectedCents += taxTotal;
      propBucket.netHostEarningsExclTaxCents += netHostEarningsExclTax;
      propBucket.hostPayoutInclTaxCents += hostPayoutInclTax;
    }

    const taxItems = Array.isArray(b.taxLineItemsSnapshot) ? b.taxLineItemsSnapshot : [];
    for (const item of taxItems) {
      const key = `${b.propertyId}::${item.name.toLowerCase()}::${item.taxType}::${item.rateBasisPoints}::${item.flatAmountCents}`;
      const existing = taxSummaryMap.get(key);
      if (existing) {
        existing.bookingsCount += 1;
        existing.taxableRevenueCents += accommodation + cleaning;
        existing.totalTaxCents += item.amountCents;
      } else {
        taxSummaryMap.set(key, {
          propertyId: b.propertyId,
          propertyTitle: b.propertyTitle,
          location: `${b.propertyCity}, ${b.propertyState}`,
          taxName: item.name,
          taxType: item.taxType,
          rateLabel: formatTaxRuleRateLabel(item),
          bookingsCount: 1,
          taxableRevenueCents: accommodation + cleaning,
          totalTaxCents: item.amountCents,
        });
      }
    }

    const effectiveStrat =
      b.pricingStrategySnapshot ?? propertyStrategyById.get(b.propertyId) ?? "FIXED_BASE";
    const stratGroup: "AI_DYNAMIC" | "MANUAL" =
      effectiveStrat === "AI_DYNAMIC" ? "AI_DYNAMIC" : "MANUAL";
    strategyBuckets[stratGroup].bookingsCount += 1;
    strategyBuckets[stratGroup].bookedNights += windowNights;
    strategyBuckets[stratGroup].accommodationCents += accommodation;

    ledger.push({
      bookingId: b.id,
      propertyId: b.propertyId,
      propertyTitle: b.propertyTitle,
      propertyLocation: `${b.propertyCity}, ${b.propertyState}`,
      guestName: b.guestName,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      nights,
      status: b.status,
      payoutStatus: b.payoutStatus,
      payoutAt: b.payoutAt,
      pricingStrategy:
        b.pricingStrategySnapshot ?? propertyStrategyById.get(b.propertyId) ?? "FIXED_BASE",
      accommodationCents: accommodation,
      cleaningCents: cleaning,
      taxTotalCents: taxTotal,
      taxLineItems: taxItems,
      serviceFeeCents: serviceFee,
      guestTotalCents: b.totalAmountCents,
      netHostEarningsExclTaxCents: netHostEarningsExclTax,
      hostPayoutInclTaxCents: hostPayoutInclTax,
    });
  }

  const totalAvailableNights = Math.max(
    0,
    totalPeriodDays * propertyCountForOccupancy - totalBlockedNights
  );
  const occupancyPercent =
    totalAvailableNights > 0
      ? Math.min(100, Number(((totalBookedNightsInWindow / totalAvailableNights) * 100).toFixed(1)))
      : 0;
  const adrCents =
    totalBookedNightsInWindow > 0
      ? Math.round(accommodationRevenueCents / totalBookedNightsInWindow)
      : 0;
  const revParCents =
    totalAvailableNights > 0
      ? Math.round(accommodationRevenueCents / totalAvailableNights)
      : 0;

  const monthly = Array.from(monthMap.values()).map((m) => ({
    ...m,
    occupancyPercent:
      m.availableNights > 0
        ? Math.min(100, Number(((m.bookedNights / m.availableNights) * 100).toFixed(1)))
        : 0,
    adrCents: m.bookedNights > 0 ? Math.round(m.accommodationCents / m.bookedNights) : 0,
    revParCents: m.availableNights > 0 ? Math.round(m.accommodationCents / m.availableNights) : 0,
  }));

  const byProperty = Array.from(propertyMap.values())
    .map((p) => ({
      ...p,
      occupancyPercent:
        p.availableNights > 0
          ? Math.min(100, Number(((p.bookedNights / p.availableNights) * 100).toFixed(1)))
          : 0,
      adrCents: p.bookedNights > 0 ? Math.round(p.accommodationCents / p.bookedNights) : 0,
      revParCents: p.availableNights > 0 ? Math.round(p.accommodationCents / p.availableNights) : 0,
    }))
    .sort((a, b) => b.netHostEarningsExclTaxCents - a.netHostEarningsExclTaxCents);

  const byPricingStrategy = (["AI_DYNAMIC", "MANUAL"] as const)
    .map((key) => {
      const s = strategyBuckets[key];
      return {
        ...s,
        occupancyPercent:
          s.availableNights > 0
            ? Math.min(100, Number(((s.bookedNights / s.availableNights) * 100).toFixed(1)))
            : 0,
        adrCents: s.bookedNights > 0 ? Math.round(s.accommodationCents / s.bookedNights) : 0,
        revParCents: s.availableNights > 0 ? Math.round(s.accommodationCents / s.availableNights) : 0,
      };
    })
    .filter((s) => s.propertiesCount > 0 || s.bookingsCount > 0);

  const taxSummary = Array.from(taxSummaryMap.values()).sort(
    (a, b) => b.totalTaxCents - a.totalTaxCents
  );

  ledger.sort((a, b) => (a.checkIn < b.checkIn ? 1 : a.checkIn > b.checkIn ? -1 : 0));

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    propertyId: input.propertyId ?? null,
    summary: {
      grossBookingVolumeCents,
      accommodationRevenueCents,
      cleaningFeeRevenueCents,
      netHostEarningsExclTaxCents: accommodationRevenueCents + cleaningFeeRevenueCents,
      taxCollectedCents,
      totalHostPayoutInclTaxCents: accommodationRevenueCents + cleaningFeeRevenueCents + taxCollectedCents,
      payoutPaidCents,
      payoutHeldCents,
      platformServiceFeeCents,
      confirmedBookingsCount,
      cancelledBookingsCount,
      bookedNights: totalBookedNightsInWindow,
      blockedNights: totalBlockedNights,
      availableNights: totalAvailableNights,
      occupancyPercent,
      adrCents,
      revParCents,
    },
    monthly,
    byProperty,
    byPricingStrategy,
    taxSummary,
    ledger,
  };
}

// ===========================================================================
// RFC 4180 CSV EXPORT HELPERS (WITH FORMULA-INJECTION NEUTRALIZATION)
// ===========================================================================

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function centsToCsvUsd(cents: number): string {
  return (cents / 100).toFixed(2);
}

function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

export function buildBookingsLedgerCsv(report: HostFinancialReport): string {
  const headers = [
    "Booking ID",
    "Check-In",
    "Check-Out",
    "Nights",
    "Property",
    "Location",
    "Guest",
    "Booking Status",
    "Payout Status",
    "Payout Date",
    "Accommodation (USD)",
    "Cleaning Fee (USD)",
    "Local Taxes Collected (USD)",
    "Local Tax Breakdown",
    "Platform Service Fee (USD)",
    "Guest Total (USD)",
    "Net Host Earnings Excl. Tax (USD)",
    "Total Host Payout Incl. Tax (USD)",
  ];

  const rows = report.ledger.map((item) => [
    item.bookingId,
    item.checkIn,
    item.checkOut,
    item.nights,
    item.propertyTitle,
    item.propertyLocation,
    item.guestName,
    item.status,
    item.payoutStatus,
    item.payoutAt ? item.payoutAt.slice(0, 10) : "",
    centsToCsvUsd(item.accommodationCents),
    centsToCsvUsd(item.cleaningCents),
    centsToCsvUsd(item.taxTotalCents),
    item.taxLineItems
      .map((t) => `${t.name} (${formatTaxRuleRateLabel(t)}): $${(t.amountCents / 100).toFixed(2)}`)
      .join("; "),
    centsToCsvUsd(item.serviceFeeCents),
    centsToCsvUsd(item.guestTotalCents),
    centsToCsvUsd(item.netHostEarningsExclTaxCents),
    centsToCsvUsd(item.hostPayoutInclTaxCents),
  ]);

  return buildCsv(headers, rows);
}

export function buildTaxSummaryCsv(report: HostFinancialReport): string {
  const headers = [
    "Report Start",
    "Report End",
    "Property",
    "Location",
    "Tax Line Item",
    "Tax Type",
    "Rate",
    "Taxed Bookings",
    "Taxable Revenue (USD)",
    "Total Tax Collected (USD)",
  ];

  const rows = report.taxSummary.map((row) => [
    report.startDate,
    report.endDate,
    row.propertyTitle,
    row.location,
    row.taxName,
    row.taxType,
    row.rateLabel,
    row.bookingsCount,
    centsToCsvUsd(row.taxableRevenueCents),
    centsToCsvUsd(row.totalTaxCents),
  ]);

  return buildCsv(headers, rows);
}

export function buildMonthlyOccupancyCsv(report: HostFinancialReport): string {
  const headers = [
    "Month",
    "Bookings",
    "Booked Nights",
    "Available Nights",
    "Occupancy (%)",
    "ADR (USD)",
    "RevPAR (USD)",
    "Accommodation (USD)",
    "Cleaning Fee (USD)",
    "Local Taxes Collected (USD)",
    "Net Host Earnings Excl. Tax (USD)",
    "Total Host Payout Incl. Tax (USD)",
    "Payouts Paid (USD)",
    "Payouts Pending/Held (USD)",
  ];

  const rows = report.monthly.map((m) => [
    m.month,
    m.bookingsCount,
    m.bookedNights,
    m.availableNights,
    m.occupancyPercent.toFixed(1),
    centsToCsvUsd(m.adrCents),
    centsToCsvUsd(m.revParCents),
    centsToCsvUsd(m.accommodationCents),
    centsToCsvUsd(m.cleaningCents),
    centsToCsvUsd(m.taxCollectedCents),
    centsToCsvUsd(m.netHostEarningsExclTaxCents),
    centsToCsvUsd(m.hostPayoutInclTaxCents),
    centsToCsvUsd(m.payoutPaidCents),
    centsToCsvUsd(m.payoutHeldCents),
  ]);

  return buildCsv(headers, rows);
}
