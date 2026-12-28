import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { stripe } from "../lib/stripe.js";
import {
  bookingChangeRequests,
  bookings,
  conversationMessages,
  conversations,
  platformPricing,
  properties,
  propertyCalendarBlocks,
  propertyDateRestrictions,
  propertyRateOverrides,
  propertyTaxRules,
  users,
  type CancellationPolicyTerms,
  type CancellationPolicyTier,
} from "../db/schema.js";
import { validateCheckInCheckOutDateRestrictions } from "./date-restrictions.service.js";
import { calculateCancellationRefundCents } from "./cancellation-policies.service.js";
import { verifyExternalAvailabilityBeforeBooking } from "./external-calendar.service.js";
import { calculateBookingTaxLineItems } from "./host-financials.service.js";
import type { MembershipUserLike } from "./memberships.service.js";
import { deliverMessageChannels } from "./notification-delivery.service.js";
import { extractPayPalCaptureId, refundPayPalCapture } from "./paypal.service.js";
import {
  calculateStayPricingWithRules,
  type PricingStrategyType,
} from "./pricing-strategy.service.js";
import { resolveEffectivePricingForEmail } from "./user-pricing.service.js";

export type ChangeRequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN";

export interface ReservationEditClassificationInput {
  currentCheckIn: string;
  currentCheckOut: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  currentGuestCount: number;
  requestedGuestCount: number;
  maxGuests: number;
  todayIso: string;
}

export type ReservationEditClassification =
  | { kind: "NO_CHANGE"; requiresHostApproval: false }
  | { kind: "GUEST_COUNT_ONLY"; requiresHostApproval: false }
  | { kind: "DATE_CHANGE"; requiresHostApproval: true };

export function classifyReservationEdit(
  input: ReservationEditClassificationInput
): ReservationEditClassification {
  if (input.requestedGuestCount < 1 || input.requestedGuestCount > input.maxGuests) {
    throw Object.assign(
      new Error(`Guest count must be between 1 and ${input.maxGuests}.`),
      { statusCode: 400 }
    );
  }

  const datesChanged =
    input.requestedCheckIn !== input.currentCheckIn ||
    input.requestedCheckOut !== input.currentCheckOut;
  const guestsChanged = input.requestedGuestCount !== input.currentGuestCount;

  if (!datesChanged && !guestsChanged) {
    return { kind: "NO_CHANGE", requiresHostApproval: false };
  }

  if (!datesChanged) {
    return { kind: "GUEST_COUNT_ONLY", requiresHostApproval: false };
  }

  if (input.requestedCheckIn >= input.requestedCheckOut) {
    throw Object.assign(
      new Error("Check-out date must be after check-in date."),
      { statusCode: 400 }
    );
  }

  if (input.requestedCheckIn < input.todayIso) {
    throw Object.assign(
      new Error("New check-in date cannot be in the past."),
      { statusCode: 400 }
    );
  }

  return { kind: "DATE_CHANGE", requiresHostApproval: true };
}

export function parseHalfOpenDateRange(
  rangeStr: string
): { start: string; end: string } | null {
  const match = rangeStr.match(/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2] };
}

export function doesDateRangeOverlapOtherBlocks(
  requestedCheckIn: string,
  requestedCheckOut: string,
  blocks: Array<{ bookingId?: string | null; blockedDates: string }>,
  excludeBookingId: string
): boolean {
  for (const block of blocks) {
    if (block.bookingId && block.bookingId === excludeBookingId) {
      continue;
    }
    const parsed = parseHalfOpenDateRange(block.blockedDates);
    if (!parsed) continue;
    if (requestedCheckIn < parsed.end && requestedCheckOut > parsed.start) {
      return true;
    }
  }
  return false;
}

export interface CancellationRefundPreview {
  canCancel: boolean;
  reason?: string;
  refundAmountCents: number;
  refundType: "FULL" | "PARTIAL" | "NONE";
  totalPaidCents: number;
}

export function computeCancellationRefundForBooking(input: {
  status: string;
  checkIn: string;
  createdAt: Date;
  totalAmountCents: number;
  cleaningFeeCents: number;
  serviceFeeCents: number;
  hasPaymentRef: boolean;
  cancellationPolicy: CancellationPolicyTier;
  cancellationPolicyTerms: CancellationPolicyTerms;
  now?: Date;
}): CancellationRefundPreview {
  const now = input.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);

  if (input.status === "CANCELLED" || input.status === "COMPLETED") {
    return {
      canCancel: false,
      reason: `Cannot cancel a ${input.status} booking.`,
      refundAmountCents: 0,
      refundType: "NONE",
      totalPaidCents: 0,
    };
  }

  if (input.checkIn <= todayIso) {
    return {
      canCancel: false,
      reason: "This reservation can no longer be cancelled on or after the check-in date.",
      refundAmountCents: 0,
      refundType: "NONE",
      totalPaidCents: input.status === "CONFIRMED" ? input.totalAmountCents : 0,
    };
  }

  if (input.status !== "CONFIRMED" || !input.hasPaymentRef) {
    return {
      canCancel: true,
      refundAmountCents: 0,
      refundType: "NONE",
      totalPaidCents: 0,
    };
  }

  const accommodationAmountCents = Math.max(
    0,
    input.totalAmountCents - input.cleaningFeeCents - input.serviceFeeCents
  );

  const refundAmountCents = calculateCancellationRefundCents({
    policyTier: input.cancellationPolicy,
    terms: input.cancellationPolicyTerms,
    checkInDate: input.checkIn,
    bookedAt: input.createdAt,
    cancelledAt: now,
    accommodationAmountCents,
    cleaningFeeCents: input.cleaningFeeCents,
    serviceFeeCents: input.serviceFeeCents,
  });

  const refundType: "FULL" | "PARTIAL" | "NONE" =
    refundAmountCents <= 0
      ? "NONE"
      : refundAmountCents >= input.totalAmountCents
      ? "FULL"
      : "PARTIAL";

  return {
    canCancel: true,
    refundAmountCents,
    refundType,
    totalPaidCents: input.totalAmountCents,
  };
}

export function isMissingTableError(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "42P01";
}

function formatUsDateLabel(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[2]}-${match[3]}-${match[1]}`;
}

function formatUsdLabel(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${abs}` : `$${abs}`;
}

async function notifyBookingConversation(params: {
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  guestId: string;
  hostId: string;
  senderId: string;
  recipientId: string;
  checkIn: string;
  checkOut: string;
  subject: string;
  body: string;
}): Promise<void> {
  try {
    let [conv] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.bookingId, params.bookingId))
      .limit(1);

    const now = new Date();
    if (!conv) {
      const [created] = await db
        .insert(conversations)
        .values({
          propertyId: params.propertyId,
          bookingId: params.bookingId,
          guestId: params.guestId,
          hostId: params.hostId,
          subject: `${params.propertyTitle} (${formatUsDateLabel(params.checkIn)} to ${formatUsDateLabel(params.checkOut)})`.slice(0, 160),
          lastMessageAt: now,
          guestLastReadAt: params.senderId === params.guestId ? now : null,
          hostLastReadAt: params.senderId === params.hostId ? now : null,
          updatedAt: now,
        })
        .returning({ id: conversations.id });
      conv = created;
    }

    if (!conv) return;

    const [sender, recipient] = await Promise.all([
      db
        .select({ firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(eq(users.id, params.senderId))
        .limit(1)
        .then((rows) => rows[0]),
      db
        .select({
          email: users.email,
          emailVerifiedAt: users.emailVerifiedAt,
          emailNotificationsEnabled: users.emailNotificationsEnabled,
          phoneNumber: users.phoneNumber,
          phoneVerifiedAt: users.phoneVerifiedAt,
          smsNotificationsEnabled: users.smsNotificationsEnabled,
          firstName: users.firstName,
        })
        .from(users)
        .where(eq(users.id, params.recipientId))
        .limit(1)
        .then((rows) => rows[0]),
    ]);

    const senderName =
      [sender?.firstName, sender?.lastName].filter(Boolean).join(" ").trim() || "Member";

    const delivery = recipient
      ? await deliverMessageChannels({
          conversationId: conv.id,
          senderName,
          propertyTitle: params.propertyTitle,
          subject: params.subject,
          body: params.body,
          recipient,
          sendEmail: true,
          sendSms: false,
        }).catch(() => ({
          sentViaEmail: false,
          sentViaSms: false,
          emailDeliveryStatus: null,
          smsDeliveryStatus: null,
        }))
      : {
          sentViaEmail: false,
          sentViaSms: false,
          emailDeliveryStatus: null,
          smsDeliveryStatus: null,
        };

    await db.insert(conversationMessages).values({
      conversationId: conv.id,
      senderId: params.senderId,
      body: params.body,
      isAutomated: true,
      automationTrigger: "RESERVATION_CHANGE",
      sentViaEmail: delivery.sentViaEmail,
      sentViaSms: delivery.sentViaSms,
      emailDeliveryStatus: delivery.emailDeliveryStatus,
      smsDeliveryStatus: delivery.smsDeliveryStatus,
    });

    await db
      .update(conversations)
      .set({
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(eq(conversations.id, conv.id));
  } catch (err) {
    console.warn("[BookingModificationNotification] Best-effort notify failed:", err);
  }
}

export interface ReservationChangeQuote {
  available: boolean;
  unavailableReason?: string;
  requiresHostApproval: boolean;
  kind: ReservationEditClassification["kind"];
  nights: number;
  previousTotalCents: number;
  proposedTotalCents: number;
  priceDifferenceCents: number;
  proposedNightlyRateSnapshotCents: number;
  proposedServiceFeeCents: number;
  proposedTaxTotalCents: number;
  proposedTaxLineItemsSnapshot: Array<{
    ruleId: string;
    name: string;
    taxType: "PERCENTAGE" | "FLAT_PER_NIGHT" | "FLAT_PER_STAY";
    rateBasisPoints: number;
    flatAmountCents: number;
    amountCents: number;
  }>;
}

export async function calculateReservationChangeQuote(input: {
  bookingId: string;
  guestId: string;
  guestEmail?: string | undefined;
  guestMembership?: MembershipUserLike | null | undefined;
  checkIn: string;
  checkOut: string;
  guestCount: number;
}): Promise<ReservationChangeQuote> {
  const [row] = await db
    .select({
      booking: bookings,
      currentCheckIn: sql<string>`lower(${bookings.stayDates})::text`,
      currentCheckOut: sql<string>`upper(${bookings.stayDates})::text`,
      property: properties,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.guestId, input.guestId)))
    .limit(1);

  if (!row) {
    throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
  }

  const { booking, property, currentCheckIn, currentCheckOut } = row;
  if (booking.status !== "CONFIRMED" && booking.status !== "PENDING_PAYMENT") {
    throw Object.assign(
      new Error(`Cannot modify a ${booking.status} reservation.`),
      { statusCode: 400 }
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (currentCheckOut <= todayIso) {
    throw Object.assign(
      new Error("Past reservations can no longer be edited."),
      { statusCode: 400 }
    );
  }

  const classification = classifyReservationEdit({
    currentCheckIn,
    currentCheckOut,
    requestedCheckIn: input.checkIn,
    requestedCheckOut: input.checkOut,
    currentGuestCount: booking.guestCount,
    requestedGuestCount: input.guestCount,
    maxGuests: property.maxGuests,
    todayIso,
  });

  if (classification.kind === "DATE_CHANGE" && currentCheckIn <= todayIso) {
    throw Object.assign(
      new Error("Dates cannot be changed on or after your check-in date. Please message your host."),
      { statusCode: 400 }
    );
  }

  if (classification.kind !== "DATE_CHANGE") {
    const nights = Math.max(
      1,
      Math.round(
        (new Date(`${currentCheckOut}T00:00:00Z`).getTime() -
          new Date(`${currentCheckIn}T00:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24)
      )
    );
    return {
      available: true,
      requiresHostApproval: false,
      kind: classification.kind,
      nights,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }

  // Enforce host-defined No Check-In / No Check-Out date restrictions (e.g. holidays)
  let dateRestrictions: Array<{
    id: string;
    restrictedDate: string;
    noCheckIn: boolean;
    noCheckOut: boolean;
    repeatAnnually: boolean;
    label: string | null;
  }> = [];
  try {
    const rawRules = await db
      .select({
        id: propertyDateRestrictions.id,
        restrictedDate: propertyDateRestrictions.restrictedDate,
        noCheckIn: propertyDateRestrictions.noCheckIn,
        noCheckOut: propertyDateRestrictions.noCheckOut,
        repeatAnnually: propertyDateRestrictions.repeatAnnually,
        label: propertyDateRestrictions.label,
      })
      .from(propertyDateRestrictions)
      .where(eq(propertyDateRestrictions.propertyId, property.id));
    if (Array.isArray(rawRules)) {
      dateRestrictions = rawRules.filter(
        (r) => r && typeof r.restrictedDate === "string" && typeof r.noCheckIn === "boolean"
      );
    }
  } catch {
    // Gracefully skip if migration not yet applied
  }
  const restrictionCheck = validateCheckInCheckOutDateRestrictions(
    input.checkIn,
    input.checkOut,
    dateRestrictions
  );
  if (!restrictionCheck.valid) {
    return {
      available: false,
      unavailableReason:
        restrictionCheck.error ?? "Check-in or check-out is not allowed on the selected date.",
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: 0,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }

  // Check internal calendar blocks excluding this booking's own block
  const blocks = await db
    .select({
      bookingId: propertyCalendarBlocks.bookingId,
      blockedDates: propertyCalendarBlocks.blockedDates,
    })
    .from(propertyCalendarBlocks)
    .where(eq(propertyCalendarBlocks.propertyId, property.id));

  if (doesDateRangeOverlapOtherBlocks(input.checkIn, input.checkOut, blocks, booking.id)) {
    return {
      available: false,
      unavailableReason: "Those dates overlap another reservation or blocked period on the calendar.",
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: 0,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }

  // Check external Airbnb/Vrbo iCal conflicts if configured
  if (property.airbnbIcalUrl || property.vrboIcalUrl) {
    try {
      await verifyExternalAvailabilityBeforeBooking({
        propertyId: property.id,
        airbnbIcalUrl: property.airbnbIcalUrl,
        vrboIcalUrl: property.vrboIcalUrl,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Requested dates conflict with an external calendar.";
      return {
        available: false,
        unavailableReason: msg,
        requiresHostApproval: true,
        kind: "DATE_CHANGE",
        nights: 0,
        previousTotalCents: booking.totalAmountCents,
        proposedTotalCents: booking.totalAmountCents,
        priceDifferenceCents: 0,
        proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
        proposedServiceFeeCents: booking.serviceFeeCents,
        proposedTaxTotalCents: booking.taxTotalCents,
        proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
      };
    }
  }

  const [pricing] = await db
    .select()
    .from(platformPricing)
    .where(eq(platformPricing.id, "default"))
    .limit(1);
  if (!pricing) {
    throw new Error("Platform pricing has not been configured");
  }

  const effectivePricing = await resolveEffectivePricingForEmail(
    pricing,
    input.guestEmail,
    db,
    input.guestMembership
  );

  const overrides = await db
    .select({
      dateRange: propertyRateOverrides.dateRange,
      nightlyRateCents: propertyRateOverrides.nightlyRateCents,
      label: propertyRateOverrides.label,
      minNights: propertyRateOverrides.minNights,
      pricingMode: propertyRateOverrides.pricingMode,
      aiSuggestedRateCents: propertyRateOverrides.aiSuggestedRateCents,
      adjustmentType: propertyRateOverrides.adjustmentType,
      adjustmentValue: propertyRateOverrides.adjustmentValue,
    })
    .from(propertyRateOverrides)
    .where(eq(propertyRateOverrides.propertyId, property.id));

  const isExternallyPriced =
    property.managementMode === "OWNERREZ" || property.pricingSource === "PRICELABS";
  const stayPricing = calculateStayPricingWithRules(input.checkIn, input.checkOut, {
    pricingStrategy: isExternallyPriced
      ? "FIXED_BASE"
      : ((property.pricingStrategy as PricingStrategyType) ?? "FIXED_BASE"),
    baseNightlyRateCents: property.baseNightlyRateCents,
    aiSuggestedNightlyRateCents: property.aiSuggestedNightlyRateCents,
    aiPriceAdjustmentType: property.aiPriceAdjustmentType,
    aiPriceAdjustmentValue: property.aiPriceAdjustmentValue,
    aiMinNightlyRateCents: property.aiMinNightlyRateCents,
    aiMaxNightlyRateCents: property.aiMaxNightlyRateCents,
    aiPricingProfile: property.aiPricingProfile ?? null,
    weekendNightlyRateCents: property.weekendNightlyRateCents,
    weekendDays: property.weekendDays,
    weeklyDiscountPercent: property.weeklyDiscountPercent,
    monthlyDiscountPercent: property.monthlyDiscountPercent,
    minNights: property.minNights,
    maxNights: property.maxNights,
    cleaningFeeCents: property.cleaningFeeCents,
    serviceFeeBasisPoints: effectivePricing.bookingServiceFeeBasisPoints,
    rateOverrides: overrides,
  });

  if (stayPricing.checkInAllowed === false) {
    return {
      available: false,
      unavailableReason: "Check-in is not available on this day of the week for this property.",
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: stayPricing.nights,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }
  if (stayPricing.checkOutAllowed === false) {
    return {
      available: false,
      unavailableReason: "Check-out is not available on this day of the week for this property.",
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: stayPricing.nights,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }
  if (stayPricing.nights < stayPricing.effectiveMinNights) {
    return {
      available: false,
      unavailableReason: `Minimum stay for these dates is ${stayPricing.effectiveMinNights} night${
        stayPricing.effectiveMinNights === 1 ? "" : "s"
      }.`,
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: stayPricing.nights,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }
  if (stayPricing.nights > stayPricing.effectiveMaxNights) {
    return {
      available: false,
      unavailableReason: `Maximum stay for this property is ${stayPricing.effectiveMaxNights} nights.`,
      requiresHostApproval: true,
      kind: "DATE_CHANGE",
      nights: stayPricing.nights,
      previousTotalCents: booking.totalAmountCents,
      proposedTotalCents: booking.totalAmountCents,
      priceDifferenceCents: 0,
      proposedNightlyRateSnapshotCents: booking.nightlyRateSnapshotCents,
      proposedServiceFeeCents: booking.serviceFeeCents,
      proposedTaxTotalCents: booking.taxTotalCents,
      proposedTaxLineItemsSnapshot: booking.taxLineItemsSnapshot ?? [],
    };
  }

  let activeTaxRules: Array<{
    id: string;
    name: string;
    taxType: string;
    rateBasisPoints: number;
    flatAmountCents: number;
    appliesToCleaningFee: boolean;
    isActive: boolean;
  }> = [];
  try {
    activeTaxRules = await db
      .select({
        id: propertyTaxRules.id,
        name: propertyTaxRules.name,
        taxType: propertyTaxRules.taxType,
        rateBasisPoints: propertyTaxRules.rateBasisPoints,
        flatAmountCents: propertyTaxRules.flatAmountCents,
        appliesToCleaningFee: propertyTaxRules.appliesToCleaningFee,
        isActive: propertyTaxRules.isActive,
      })
      .from(propertyTaxRules)
      .where(
        and(eq(propertyTaxRules.propertyId, property.id), eq(propertyTaxRules.isActive, true))
      );
  } catch {
    activeTaxRules = [];
  }

  const taxCalculation = calculateBookingTaxLineItems({
    accommodationSubtotalCents: stayPricing.subtotalCents,
    cleaningFeeCents: property.cleaningFeeCents,
    nights: stayPricing.nights,
    taxRules: activeTaxRules,
  });

  const proposedTotalCents = stayPricing.totalAmountCents + taxCalculation.taxTotalCents;
  const proposedNightlyRateSnapshotCents = Math.round(stayPricing.subtotalCents / stayPricing.nights);

  return {
    available: true,
    requiresHostApproval: true,
    kind: "DATE_CHANGE",
    nights: stayPricing.nights,
    previousTotalCents: booking.totalAmountCents,
    proposedTotalCents,
    priceDifferenceCents: proposedTotalCents - booking.totalAmountCents,
    proposedNightlyRateSnapshotCents,
    proposedServiceFeeCents: stayPricing.serviceFeeCents,
    proposedTaxTotalCents: taxCalculation.taxTotalCents,
    proposedTaxLineItemsSnapshot: taxCalculation.lineItems,
  };
}

export async function updateReservationGuestCount(input: {
  bookingId: string;
  guestId: string;
  guestCount: number;
}) {
  const [row] = await db
    .select({
      bookingId: bookings.id,
      status: bookings.status,
      propertyId: properties.id,
      propertyTitle: properties.title,
      hostId: properties.hostId,
      maxGuests: properties.maxGuests,
      currentGuestCount: bookings.guestCount,
      checkIn: sql<string>`lower(${bookings.stayDates})::text`,
      checkOut: sql<string>`upper(${bookings.stayDates})::text`,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.guestId, input.guestId)))
    .limit(1);

  if (!row) {
    throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
  }
  if (row.status !== "CONFIRMED" && row.status !== "PENDING_PAYMENT") {
    throw Object.assign(
      new Error(`Cannot edit a ${row.status} reservation.`),
      { statusCode: 400 }
    );
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (row.checkOut <= todayIso) {
    throw Object.assign(new Error("Past reservations cannot be edited."), { statusCode: 400 });
  }
  if (input.guestCount < 1 || input.guestCount > row.maxGuests) {
    throw Object.assign(
      new Error(`Guest count must be between 1 and ${row.maxGuests}.`),
      { statusCode: 400 }
    );
  }

  await db
    .update(bookings)
    .set({
      guestCount: input.guestCount,
      updatedAt: new Date(),
    })
    .where(eq(bookings.id, row.bookingId));

  if (input.guestCount !== row.currentGuestCount) {
    void notifyBookingConversation({
      bookingId: row.bookingId,
      propertyId: row.propertyId,
      propertyTitle: row.propertyTitle,
      guestId: input.guestId,
      hostId: row.hostId,
      senderId: input.guestId,
      recipientId: row.hostId,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      subject: `Guest count updated for ${row.propertyTitle}`,
      body: `Updated reservation guest count from ${row.currentGuestCount} to ${input.guestCount} guest${
        input.guestCount === 1 ? "" : "s"
      } for ${formatUsDateLabel(row.checkIn)} – ${formatUsDateLabel(row.checkOut)}.`,
    });
  }

  return {
    bookingId: row.bookingId,
    guestCount: input.guestCount,
  };
}

export async function createBookingChangeRequest(input: {
  bookingId: string;
  guestId: string;
  guestEmail?: string | undefined;
  guestMembership?: MembershipUserLike | null | undefined;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  guestNote?: string | undefined;
}) {
  const quote = await calculateReservationChangeQuote(input);

  if (quote.kind === "NO_CHANGE") {
    throw Object.assign(new Error("No reservation changes were specified."), { statusCode: 400 });
  }
  if (!quote.requiresHostApproval) {
    throw Object.assign(
      new Error("Guest count changes do not require host approval — use PATCH /api/trips/:id."),
      { statusCode: 400 }
    );
  }
  if (!quote.available) {
    throw Object.assign(
      new Error(quote.unavailableReason || "Requested dates are unavailable."),
      { statusCode: 409 }
    );
  }

  const [row] = await db
    .select({
      booking: bookings,
      currentCheckIn: sql<string>`lower(${bookings.stayDates})::text`,
      currentCheckOut: sql<string>`upper(${bookings.stayDates})::text`,
      propertyId: properties.id,
      propertyTitle: properties.title,
      hostId: properties.hostId,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.guestId, input.guestId)))
    .limit(1);

  if (!row) {
    throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
  }

  const [existingPending] = await db
    .select({ id: bookingChangeRequests.id })
    .from(bookingChangeRequests)
    .where(
      and(
        eq(bookingChangeRequests.bookingId, row.booking.id),
        eq(bookingChangeRequests.status, "PENDING")
      )
    )
    .limit(1);

  if (existingPending) {
    throw Object.assign(
      new Error(
        "You already have a pending date change request for this reservation. Withdraw it first to submit new dates."
      ),
      { statusCode: 409 }
    );
  }

  const requestedRange = `[${input.checkIn},${input.checkOut})`;
  const [created] = await db
    .insert(bookingChangeRequests)
    .values({
      bookingId: row.booking.id,
      propertyId: row.propertyId,
      guestId: input.guestId,
      hostId: row.hostId,
      currentStayDates: row.booking.stayDates,
      requestedStayDates: requestedRange,
      currentGuestCount: row.booking.guestCount,
      requestedGuestCount: input.guestCount,
      previousTotalCents: quote.previousTotalCents,
      proposedTotalCents: quote.proposedTotalCents,
      priceDifferenceCents: quote.priceDifferenceCents,
      proposedNightlyRateSnapshotCents: quote.proposedNightlyRateSnapshotCents,
      proposedServiceFeeCents: quote.proposedServiceFeeCents,
      proposedTaxTotalCents: quote.proposedTaxTotalCents,
      proposedTaxLineItemsSnapshot: quote.proposedTaxLineItemsSnapshot,
      guestNote: input.guestNote?.trim() || null,
      status: "PENDING",
    })
    .returning();

  if (!created) {
    throw new Error("Failed to create reservation change request");
  }

  const priceDeltaText =
    quote.priceDifferenceCents === 0
      ? "No price change"
      : quote.priceDifferenceCents > 0
      ? `+${formatUsdLabel(quote.priceDifferenceCents)} (new total ${formatUsdLabel(quote.proposedTotalCents)})`
      : `${formatUsdLabel(quote.priceDifferenceCents)} refund (new total ${formatUsdLabel(quote.proposedTotalCents)})`;

  void notifyBookingConversation({
    bookingId: row.booking.id,
    propertyId: row.propertyId,
    propertyTitle: row.propertyTitle,
    guestId: input.guestId,
    hostId: row.hostId,
    senderId: input.guestId,
    recipientId: row.hostId,
    checkIn: row.currentCheckIn,
    checkOut: row.currentCheckOut,
    subject: `Date change request for ${row.propertyTitle}`,
    body: [
      `Requested to change reservation dates from ${formatUsDateLabel(row.currentCheckIn)} – ${formatUsDateLabel(row.currentCheckOut)} to ${formatUsDateLabel(input.checkIn)} – ${formatUsDateLabel(input.checkOut)} (${input.guestCount} guest${input.guestCount === 1 ? "" : "s"}).`,
      `Price adjustment: ${priceDeltaText}.`,
      input.guestNote?.trim() ? `Guest note: "${input.guestNote.trim()}"` : "",
      "Please review and approve or decline this request on your Host Dashboard.",
    ]
      .filter(Boolean)
      .join("\n"),
  });

  return {
    id: created.id,
    bookingId: created.bookingId,
    status: created.status as ChangeRequestStatus,
    currentCheckIn: row.currentCheckIn,
    currentCheckOut: row.currentCheckOut,
    requestedCheckIn: input.checkIn,
    requestedCheckOut: input.checkOut,
    currentGuestCount: created.currentGuestCount,
    requestedGuestCount: created.requestedGuestCount,
    previousTotalCents: created.previousTotalCents,
    proposedTotalCents: created.proposedTotalCents,
    priceDifferenceCents: created.priceDifferenceCents,
    guestNote: created.guestNote,
    hostResponseNote: created.hostResponseNote,
    createdAt: created.createdAt,
    respondedAt: created.respondedAt,
  };
}

export async function withdrawBookingChangeRequest(input: {
  bookingId: string;
  requestId: string;
  guestId: string;
}) {
  const [updated] = await db
    .update(bookingChangeRequests)
    .set({
      status: "WITHDRAWN",
      respondedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(bookingChangeRequests.id, input.requestId),
        eq(bookingChangeRequests.bookingId, input.bookingId),
        eq(bookingChangeRequests.guestId, input.guestId),
        eq(bookingChangeRequests.status, "PENDING")
      )
    )
    .returning({ id: bookingChangeRequests.id, status: bookingChangeRequests.status });

  if (!updated) {
    throw Object.assign(
      new Error("Pending change request not found or already resolved."),
      { statusCode: 404 }
    );
  }

  return updated;
}

export async function listHostChangeRequests(hostId: string, isAdmin: boolean) {
  try {
    const query = db
      .select({
        id: bookingChangeRequests.id,
        bookingId: bookingChangeRequests.bookingId,
        propertyId: bookingChangeRequests.propertyId,
        propertyTitle: properties.title,
        propertyCity: properties.city,
        propertyState: properties.stateProvince,
        guestId: bookingChangeRequests.guestId,
        guestFirstName: users.firstName,
        guestLastName: users.lastName,
        guestEmail: users.email,
        currentCheckIn: sql<string>`lower(${bookingChangeRequests.currentStayDates})::text`,
        currentCheckOut: sql<string>`upper(${bookingChangeRequests.currentStayDates})::text`,
        requestedCheckIn: sql<string>`lower(${bookingChangeRequests.requestedStayDates})::text`,
        requestedCheckOut: sql<string>`upper(${bookingChangeRequests.requestedStayDates})::text`,
        currentGuestCount: bookingChangeRequests.currentGuestCount,
        requestedGuestCount: bookingChangeRequests.requestedGuestCount,
        previousTotalCents: bookingChangeRequests.previousTotalCents,
        proposedTotalCents: bookingChangeRequests.proposedTotalCents,
        priceDifferenceCents: bookingChangeRequests.priceDifferenceCents,
        guestNote: bookingChangeRequests.guestNote,
        hostResponseNote: bookingChangeRequests.hostResponseNote,
        status: bookingChangeRequests.status,
        bookingStatus: bookings.status,
        createdAt: bookingChangeRequests.createdAt,
        respondedAt: bookingChangeRequests.respondedAt,
      })
      .from(bookingChangeRequests)
      .innerJoin(bookings, eq(bookingChangeRequests.bookingId, bookings.id))
      .innerJoin(properties, eq(bookingChangeRequests.propertyId, properties.id))
      .innerJoin(users, eq(bookingChangeRequests.guestId, users.id));

    const rows = isAdmin
      ? await query.orderBy(desc(bookingChangeRequests.createdAt)).limit(100)
      : await query
          .where(eq(bookingChangeRequests.hostId, hostId))
          .orderBy(desc(bookingChangeRequests.createdAt))
          .limit(100);

    return rows.map((r) => ({
      id: r.id,
      bookingId: r.bookingId,
      propertyId: r.propertyId,
      propertyTitle: r.propertyTitle,
      propertyCity: r.propertyCity,
      propertyState: r.propertyState,
      guestId: r.guestId,
      guestName: [r.guestFirstName, r.guestLastName].filter(Boolean).join(" ").trim() || r.guestEmail,
      guestEmail: r.guestEmail,
      currentCheckIn: r.currentCheckIn,
      currentCheckOut: r.currentCheckOut,
      requestedCheckIn: r.requestedCheckIn,
      requestedCheckOut: r.requestedCheckOut,
      currentGuestCount: r.currentGuestCount,
      requestedGuestCount: r.requestedGuestCount,
      previousTotalCents: r.previousTotalCents,
      proposedTotalCents: r.proposedTotalCents,
      priceDifferenceCents: r.priceDifferenceCents,
      guestNote: r.guestNote,
      hostResponseNote: r.hostResponseNote,
      status: r.status as ChangeRequestStatus,
      bookingStatus: r.bookingStatus,
      createdAt: r.createdAt,
      respondedAt: r.respondedAt,
    }));
  } catch (err) {
    if (isMissingTableError(err)) {
      return [];
    }
    throw err;
  }
}

export async function respondToBookingChangeRequest(input: {
  requestId: string;
  responderId: string;
  responderRole: string;
  decision: "APPROVE" | "DECLINE";
  responseNote?: string | undefined;
}) {
  const [precheck] = await db
    .select({
      request: bookingChangeRequests,
      requestedCheckIn: sql<string>`lower(${bookingChangeRequests.requestedStayDates})::text`,
      requestedCheckOut: sql<string>`upper(${bookingChangeRequests.requestedStayDates})::text`,
      currentCheckIn: sql<string>`lower(${bookingChangeRequests.currentStayDates})::text`,
      currentCheckOut: sql<string>`upper(${bookingChangeRequests.currentStayDates})::text`,
      propertyTitle: properties.title,
      airbnbIcalUrl: properties.airbnbIcalUrl,
      vrboIcalUrl: properties.vrboIcalUrl,
    })
    .from(bookingChangeRequests)
    .innerJoin(properties, eq(bookingChangeRequests.propertyId, properties.id))
    .where(eq(bookingChangeRequests.id, input.requestId))
    .limit(1);

  if (!precheck) {
    throw Object.assign(new Error("Change request not found"), { statusCode: 404 });
  }

  if (
    precheck.request.hostId !== input.responderId &&
    input.responderRole !== "ADMIN"
  ) {
    throw Object.assign(
      new Error("Only the listing host can respond to this date change request."),
      { statusCode: 403 }
    );
  }

  if (precheck.request.status !== "PENDING") {
    throw Object.assign(
      new Error(`This change request has already been ${precheck.request.status.toLowerCase()}.`),
      { statusCode: 400 }
    );
  }

  if (input.decision === "APPROVE" && (precheck.airbnbIcalUrl || precheck.vrboIcalUrl)) {
    await verifyExternalAvailabilityBeforeBooking({
      propertyId: precheck.request.propertyId,
      airbnbIcalUrl: precheck.airbnbIcalUrl,
      vrboIcalUrl: precheck.vrboIcalUrl,
      checkIn: precheck.requestedCheckIn,
      checkOut: precheck.requestedCheckOut,
    });
  }

  const trimmedNote = input.responseNote?.trim() || null;

  const outcome = await db.transaction(async (tx) => {
    const [reqRow] = await tx
      .select()
      .from(bookingChangeRequests)
      .where(eq(bookingChangeRequests.id, input.requestId))
      .limit(1)
      .for("update");

    if (!reqRow || reqRow.status !== "PENDING") {
      throw Object.assign(
        new Error("This change request is no longer pending."),
        { statusCode: 400 }
      );
    }

    const [bookingRow] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, reqRow.bookingId))
      .limit(1)
      .for("update");

    if (!bookingRow) {
      throw Object.assign(new Error("Associated booking not found."), { statusCode: 404 });
    }

    const now = new Date();

    if (input.decision === "DECLINE") {
      await tx
        .update(bookingChangeRequests)
        .set({
          status: "DECLINED",
          hostResponseNote: trimmedNote,
          respondedAt: now,
          updatedAt: now,
        })
        .where(eq(bookingChangeRequests.id, reqRow.id));

      return {
        requestId: reqRow.id,
        bookingId: bookingRow.id,
        status: "DECLINED" as const,
        refundAmountCents: 0,
      };
    }

    if (bookingRow.status !== "CONFIRMED" && bookingRow.status !== "PENDING_PAYMENT") {
      throw Object.assign(
        new Error(`Cannot approve date change for a ${bookingRow.status} booking.`),
        { statusCode: 400 }
      );
    }

    const otherBlocks = await tx
      .select({
        bookingId: propertyCalendarBlocks.bookingId,
        blockedDates: propertyCalendarBlocks.blockedDates,
      })
      .from(propertyCalendarBlocks)
      .where(
        and(
          eq(propertyCalendarBlocks.propertyId, reqRow.propertyId),
          or(
            isNull(propertyCalendarBlocks.bookingId),
            ne(propertyCalendarBlocks.bookingId, bookingRow.id)
          )
        )
      );

    if (
      doesDateRangeOverlapOtherBlocks(
        precheck.requestedCheckIn,
        precheck.requestedCheckOut,
        otherBlocks,
        bookingRow.id
      )
    ) {
      throw Object.assign(
        new Error(
          "Those requested dates are no longer available because another reservation or block overlaps them."
        ),
        { statusCode: 409 }
      );
    }

    // Update or create the booking's calendar block
    try {
      const updatedBlocks = await tx
        .update(propertyCalendarBlocks)
        .set({
          blockedDates: reqRow.requestedStayDates,
        })
        .where(eq(propertyCalendarBlocks.bookingId, bookingRow.id))
        .returning({ id: propertyCalendarBlocks.id });

      if (updatedBlocks.length === 0) {
        await tx.insert(propertyCalendarBlocks).values({
          propertyId: reqRow.propertyId,
          bookingId: bookingRow.id,
          blockedDates: reqRow.requestedStayDates,
          reason: "BOOKED",
        });
      }
    } catch (err: unknown) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23P01") {
        throw Object.assign(
          new Error("Those requested dates conflict with another calendar block."),
          { statusCode: 409 }
        );
      }
      throw err;
    }

    let refundAmountCents = 0;
    if (
      reqRow.priceDifferenceCents < 0 &&
      bookingRow.status === "CONFIRMED" &&
      bookingRow.stripePaymentIntentId
    ) {
      refundAmountCents = Math.abs(reqRow.priceDifferenceCents);
      const paypalCaptureId = extractPayPalCaptureId(bookingRow.stripePaymentIntentId);
      if (paypalCaptureId) {
        await refundPayPalCapture({
          captureId: paypalCaptureId,
          amountCents: refundAmountCents,
          bookingId: bookingRow.id,
        });
      } else {
        await stripe.refunds.create(
          {
            payment_intent: bookingRow.stripePaymentIntentId,
            amount: refundAmountCents,
            reason: "requested_by_customer",
            metadata: {
              bookingId: bookingRow.id,
              changeRequestId: reqRow.id,
              reason: "APPROVED_DATE_CHANGE_REFUND",
            },
          },
          { idempotencyKey: `booking-change-refund-${reqRow.id}` }
        );
      }
    }

    await tx
      .update(bookings)
      .set({
        stayDates: reqRow.requestedStayDates,
        guestCount: reqRow.requestedGuestCount,
        nightlyRateSnapshotCents: reqRow.proposedNightlyRateSnapshotCents,
        serviceFeeCents: reqRow.proposedServiceFeeCents,
        taxTotalCents: reqRow.proposedTaxTotalCents,
        taxLineItemsSnapshot: reqRow.proposedTaxLineItemsSnapshot,
        totalAmountCents: reqRow.proposedTotalCents,
        updatedAt: now,
      })
      .where(eq(bookings.id, bookingRow.id));

    await tx
      .update(bookingChangeRequests)
      .set({
        status: "APPROVED",
        hostResponseNote: trimmedNote,
        respondedAt: now,
        updatedAt: now,
      })
      .where(eq(bookingChangeRequests.id, reqRow.id));

    return {
      requestId: reqRow.id,
      bookingId: bookingRow.id,
      status: "APPROVED" as const,
      refundAmountCents,
    };
  });

  const bodyLines =
    outcome.status === "APPROVED"
      ? [
          `Your host approved your reservation date change for ${precheck.propertyTitle}!`,
          `New dates: ${formatUsDateLabel(precheck.requestedCheckIn)} – ${formatUsDateLabel(precheck.requestedCheckOut)} (${precheck.request.requestedGuestCount} guest${precheck.request.requestedGuestCount === 1 ? "" : "s"}).`,
          `Updated total: ${formatUsdLabel(precheck.request.proposedTotalCents)}${
            outcome.refundAmountCents > 0
              ? ` (a ${formatUsdLabel(outcome.refundAmountCents)} refund has been initiated)`
              : precheck.request.priceDifferenceCents > 0
              ? ` (+${formatUsdLabel(precheck.request.priceDifferenceCents)} balance adjustment)`
              : ""
          }.`,
          trimmedNote ? `Host note: "${trimmedNote}"` : "",
        ]
      : [
          `Your host declined your date change request (${formatUsDateLabel(precheck.requestedCheckIn)} – ${formatUsDateLabel(precheck.requestedCheckOut)}) for ${precheck.propertyTitle}.`,
          `Your original reservation (${formatUsDateLabel(precheck.currentCheckIn)} – ${formatUsDateLabel(precheck.currentCheckOut)}) remains confirmed.`,
          trimmedNote ? `Host note: "${trimmedNote}"` : "",
        ];

  void notifyBookingConversation({
    bookingId: precheck.request.bookingId,
    propertyId: precheck.request.propertyId,
    propertyTitle: precheck.propertyTitle,
    guestId: precheck.request.guestId,
    hostId: precheck.request.hostId,
    senderId: input.responderId,
    recipientId: precheck.request.guestId,
    checkIn:
      outcome.status === "APPROVED" ? precheck.requestedCheckIn : precheck.currentCheckIn,
    checkOut:
      outcome.status === "APPROVED" ? precheck.requestedCheckOut : precheck.currentCheckOut,
    subject:
      outcome.status === "APPROVED"
        ? `Date change approved for ${precheck.propertyTitle}`
        : `Date change declined for ${precheck.propertyTitle}`,
    body: bodyLines.filter(Boolean).join("\n"),
  });

  if (outcome.status === "APPROVED") {
    void import("./ownerrez.service.js")
      .then(({ updateOwnerRezBookingDates }) =>
        updateOwnerRezBookingDates({
          bookingId: precheck.request.bookingId,
          checkIn: precheck.requestedCheckIn,
          checkOut: precheck.requestedCheckOut,
          guestCount: precheck.request.requestedGuestCount,
        })
      )
      .catch(() => {});
  }

  return outcome;
}

export async function getLatestChangeRequestsByBookingIds(bookingIds: string[]) {
  const byBookingId = new Map<
    string,
    {
      id: string;
      status: ChangeRequestStatus;
      currentCheckIn: string;
      currentCheckOut: string;
      requestedCheckIn: string;
      requestedCheckOut: string;
      currentGuestCount: number;
      requestedGuestCount: number;
      previousTotalCents: number;
      proposedTotalCents: number;
      priceDifferenceCents: number;
      guestNote: string | null;
      hostResponseNote: string | null;
      createdAt: Date;
      respondedAt: Date | null;
    }
  >();

  if (bookingIds.length === 0) return byBookingId;

  try {
    const rows = await db
      .select({
        id: bookingChangeRequests.id,
        bookingId: bookingChangeRequests.bookingId,
        status: bookingChangeRequests.status,
        currentCheckIn: sql<string>`lower(${bookingChangeRequests.currentStayDates})::text`,
        currentCheckOut: sql<string>`upper(${bookingChangeRequests.currentStayDates})::text`,
        requestedCheckIn: sql<string>`lower(${bookingChangeRequests.requestedStayDates})::text`,
        requestedCheckOut: sql<string>`upper(${bookingChangeRequests.requestedStayDates})::text`,
        currentGuestCount: bookingChangeRequests.currentGuestCount,
        requestedGuestCount: bookingChangeRequests.requestedGuestCount,
        previousTotalCents: bookingChangeRequests.previousTotalCents,
        proposedTotalCents: bookingChangeRequests.proposedTotalCents,
        priceDifferenceCents: bookingChangeRequests.priceDifferenceCents,
        guestNote: bookingChangeRequests.guestNote,
        hostResponseNote: bookingChangeRequests.hostResponseNote,
        createdAt: bookingChangeRequests.createdAt,
        respondedAt: bookingChangeRequests.respondedAt,
      })
      .from(bookingChangeRequests)
      .where(inArray(bookingChangeRequests.bookingId, bookingIds))
      .orderBy(desc(bookingChangeRequests.createdAt));

    for (const row of rows) {
      if (byBookingId.has(row.bookingId)) continue;
      byBookingId.set(row.bookingId, {
        id: row.id,
        status: row.status as ChangeRequestStatus,
        currentCheckIn: row.currentCheckIn,
        currentCheckOut: row.currentCheckOut,
        requestedCheckIn: row.requestedCheckIn,
        requestedCheckOut: row.requestedCheckOut,
        currentGuestCount: row.currentGuestCount,
        requestedGuestCount: row.requestedGuestCount,
        previousTotalCents: row.previousTotalCents,
        proposedTotalCents: row.proposedTotalCents,
        priceDifferenceCents: row.priceDifferenceCents,
        guestNote: row.guestNote,
        hostResponseNote: row.hostResponseNote,
        createdAt: row.createdAt,
        respondedAt: row.respondedAt,
      });
    }
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  return byBookingId;
}
