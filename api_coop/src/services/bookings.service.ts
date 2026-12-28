import { and, desc, eq, inArray, isNotNull, lte, or } from "drizzle-orm";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { stripe } from "../lib/stripe.js";
import {
  bookings,
  cancellationPolicySettings,
  platformPricing,
  properties,
  propertyCalendarBlocks,
  propertyDateRestrictions,
  propertyRateOverrides,
  propertyTaxRules,
} from "../db/schema.js";
import { validateCheckInCheckOutDateRestrictions } from "./date-restrictions.service.js";
import { verifyExternalAvailabilityBeforeBooking } from "./external-calendar.service.js";
import { computeTieredForwardPacing } from "./ai-seasonal-refresh.service.js";
import type { AiPricingProfile } from "./ai-pricing-profile.js";
import { queryCoopMarketPulse } from "./market-pulse.service.js";
import { isPayPalPaymentRef } from "./paypal.service.js";
import { dispatchBookingConfirmedAutomation } from "./messaging.service.js";
import {
  pushConfirmedBookingToOwnerRez,
  verifyOwnerRezOAuthAvailabilityBeforeBooking,
} from "./ownerrez.service.js";
import { calculateBookingTaxLineItems } from "./host-financials.service.js";
import {
  calculateStayPricingWithRules,
  type PricingStrategyType,
} from "./pricing-strategy.service.js";
import type { MembershipUserLike } from "./memberships.service.js";
import { resolveEffectivePricingForEmail } from "./user-pricing.service.js";

interface CreateBookingInput {
  guestId: string;
  guestEmail?: string | undefined;
  guestMembership?: MembershipUserLike | null | undefined;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
}

export interface BookingPricingInput {
  checkIn: string;
  checkOut: string;
  baseNightlyRateCents: number;
  cleaningFeeCents: number;
  serviceFeeBasisPoints: number;
}

export interface BookingPricingResult {
  nights: number;
  subtotalCents: number;
  serviceFeeCents: number;
  totalAmountCents: number;
}

export function calculateBookingPricing(
  input: BookingPricingInput
): BookingPricingResult {
  const nights = Math.round(
    (new Date(input.checkOut).getTime() - new Date(input.checkIn).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  const subtotalCents = nights * input.baseNightlyRateCents;
  const serviceFeeCents = Math.round(
    (subtotalCents * input.serviceFeeBasisPoints) / 10_000
  );
  const totalAmountCents = subtotalCents + input.cleaningFeeCents + serviceFeeCents;
  return { nights, subtotalCents, serviceFeeCents, totalAmountCents };
}

export async function createPendingBooking(input: CreateBookingInput) {
  const halfOpenRange = `[${input.checkIn},${input.checkOut})`;

  // Live pre-booking check against connected Airbnb / Vrbo iCal feeds BEFORE
  // opening a DB transaction so external HTTP latency never holds a DB lock.
  const [precheckProp] = await db
    .select({
      id: properties.id,
      hostId: properties.hostId,
      status: properties.status,
      airbnbIcalUrl: properties.airbnbIcalUrl,
      vrboIcalUrl: properties.vrboIcalUrl,
      ownerrezIcalUrl: properties.ownerrezIcalUrl,
      ownerrezPropertyId: properties.ownerrezPropertyId,
    })
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);

  if (!precheckProp || precheckProp.status !== "ACTIVE") {
    throw Object.assign(new Error("Property is not available for booking"), { statusCode: 404 });
  }

  if (precheckProp.ownerrezPropertyId) {
    await verifyOwnerRezOAuthAvailabilityBeforeBooking({
      propertyId: precheckProp.id,
      hostId: precheckProp.hostId,
      ownerrezPropertyId: precheckProp.ownerrezPropertyId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    });
  }

  if (precheckProp.airbnbIcalUrl || precheckProp.vrboIcalUrl || precheckProp.ownerrezIcalUrl) {
    await verifyExternalAvailabilityBeforeBooking({
      propertyId: precheckProp.id,
      airbnbIcalUrl: precheckProp.airbnbIcalUrl,
      vrboIcalUrl: precheckProp.vrboIcalUrl,
      ownerrezIcalUrl: precheckProp.ownerrezIcalUrl,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    });
  }

  return await db.transaction(async (tx) => {
    const [property] = await tx
      .select()
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);

    if (!property || property.status !== "ACTIVE") {
      throw Object.assign(new Error("Property is not available for booking"), { statusCode: 404 });
    }
    if (input.guestCount > property.maxGuests) {
      throw Object.assign(new Error(`Maximum guests allowed is ${property.maxGuests}`), { statusCode: 400 });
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
      const rawRules = await tx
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
      // Gracefully skip if migration is not yet applied
    }
    const restrictionCheck = validateCheckInCheckOutDateRestrictions(
      input.checkIn,
      input.checkOut,
      dateRestrictions
    );
    if (!restrictionCheck.valid) {
      throw Object.assign(
        new Error(restrictionCheck.error ?? "Check-in or check-out is restricted on the selected date."),
        { statusCode: 400 }
      );
    }

    const [pricing] = await tx
      .select()
      .from(platformPricing)
      .where(eq(platformPricing.id, "default"))
      .limit(1);
    if (!pricing) {
      throw new Error("Platform pricing has not been configured");
    }

    const [cancellationPolicyTerms] = await tx
      .select({
        fullRefundHoursBeforeCheckIn:
          cancellationPolicySettings.fullRefundHoursBeforeCheckIn,
        partialRefundMinimumHoursBeforeCheckIn:
          cancellationPolicySettings.partialRefundMinimumHoursBeforeCheckIn,
        partialAccommodationRefundPercent:
          cancellationPolicySettings.partialAccommodationRefundPercent,
        partialCleaningRefundPercent:
          cancellationPolicySettings.partialCleaningRefundPercent,
        serviceFeeRefundOnFull: cancellationPolicySettings.serviceFeeRefundOnFull,
        bookingGracePeriodHours: cancellationPolicySettings.bookingGracePeriodHours,
        bookingGraceMinimumHoursBeforeCheckIn:
          cancellationPolicySettings.bookingGraceMinimumHoursBeforeCheckIn,
      })
      .from(cancellationPolicySettings)
      .where(eq(cancellationPolicySettings.policyTier, property.cancellationPolicy))
      .limit(1);
    if (!cancellationPolicyTerms) {
      throw new Error(
        `Cancellation policy settings are missing for ${property.cancellationPolicy}`
      );
    }

    const effectivePricing = await resolveEffectivePricingForEmail(
      pricing,
      input.guestEmail,
      tx,
      input.guestMembership
    );

    const overrides = await tx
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

    let bookedDateRanges: string[] = [];
    let completedBookingsCount: number | null = null;
    let daysSinceLastBooking: number | null = null;
    let marketCompressionPercentByDate: Record<string, number> | undefined;
    let effectiveAiProfile: AiPricingProfile | null = property.aiPricingProfile ?? null;

    // Defer pricing cleanly to OwnerRez or PriceLabs when externally managed —
    // never stack VMP's built-in AI dynamic multipliers on top of external PMS/PriceLabs rates.
    const isExternallyPriced =
      property.managementMode === "OWNERREZ" || property.pricingSource === "PRICELABS";
    const effectiveStrategy: PricingStrategyType = isExternallyPriced
      ? "FIXED_BASE"
      : ((property.pricingStrategy as PricingStrategyType) ?? "FIXED_BASE");

    if (effectiveStrategy === "AI_DYNAMIC" && property.aiPricingProfile) {
      // Include BOTH internal bookings AND imported iCal blocks (Airbnb/Vrbo) for accurate orphan-gap & forward pacing
      const blocks = await tx
        .select({ blockedDates: propertyCalendarBlocks.blockedDates })
        .from(propertyCalendarBlocks)
        .where(
          and(
            eq(propertyCalendarBlocks.propertyId, property.id),
            or(
              eq(propertyCalendarBlocks.reason, "BOOKED"),
              isNotNull(propertyCalendarBlocks.externalSource)
            )
          )
        );
      bookedDateRanges = blocks.map((b) => b.blockedDates);

      try {
        const pastBookings = await tx
          .select({ createdAt: bookings.createdAt })
          .from(bookings)
          .where(
            and(
              eq(bookings.propertyId, property.id),
              inArray(bookings.status, ["CONFIRMED", "COMPLETED"])
            )
          )
          .orderBy(desc(bookings.createdAt))
          .limit(50);
        completedBookingsCount = pastBookings.length;
        const latestAt = pastBookings[0]?.createdAt;
        if (latestAt instanceof Date) {
          daysSinceLastBooking = Math.max(
            0,
            Math.round((Date.now() - latestAt.getTime()) / (24 * 60 * 60 * 1000))
          );
        }
      } catch {
        // Fallback cleanly if optional history query is unavailable in mocked test contexts
      }

      const daysActive =
        property.createdAt instanceof Date
          ? Math.max(0, Math.round((Date.now() - property.createdAt.getTime()) / (24 * 60 * 60 * 1000)))
          : 30;
      const livePacing = computeTieredForwardPacing({
        bookedDateRanges,
        asOfIso: new Date().toISOString().slice(0, 10),
        daysActive,
        daysSinceLastBooking,
        profile: property.aiPricingProfile,
      });

      effectiveAiProfile = {
        ...property.aiPricingProfile,
        tieredPacingMultipliers: {
          d0_15: livePacing.tiers.d0_15.multiplier,
          d16_30: livePacing.tiers.d16_30.multiplier,
          d31_60: livePacing.tiers.d31_60.multiplier,
        },
        bookingRecencyAdjustmentPercent: livePacing.bookingRecencyAdjustmentPercent,
      };

      if (property.aiPricingProfile.advancedOverrides?.demandSensitivity !== "OFF") {
        try {
          const marketPulse = await queryCoopMarketPulse({
            city: property.city,
            stateProvince: property.stateProvince,
            bedrooms: property.bedrooms,
            excludePropertyId: property.id,
            startDate: input.checkIn,
            endDate: input.checkOut,
            demandSensitivity: property.aiPricingProfile.advancedOverrides?.demandSensitivity,
          });
          if (Object.keys(marketPulse.dailyCompressionPercentByDate).length > 0) {
            marketCompressionPercentByDate = marketPulse.dailyCompressionPercentByDate;
          }
        } catch {
          // Graceful fallback if neighborhood compression query is unavailable
        }
      }
    }

    const stayPricing = calculateStayPricingWithRules(input.checkIn, input.checkOut, {
      pricingStrategy: effectiveStrategy,
      baseNightlyRateCents: property.baseNightlyRateCents,
      aiSuggestedNightlyRateCents: property.aiSuggestedNightlyRateCents,
      aiPriceAdjustmentType: property.aiPriceAdjustmentType,
      aiPriceAdjustmentValue: property.aiPriceAdjustmentValue,
      aiMinNightlyRateCents: property.aiMinNightlyRateCents,
      aiMaxNightlyRateCents: property.aiMaxNightlyRateCents,
      aiPricingProfile: effectiveAiProfile,
      weekendNightlyRateCents: property.weekendNightlyRateCents,
      weekendDays: property.weekendDays,
      weeklyDiscountPercent: property.weeklyDiscountPercent,
      monthlyDiscountPercent: property.monthlyDiscountPercent,
      minNights: property.minNights,
      maxNights: property.maxNights,
      cleaningFeeCents: property.cleaningFeeCents,
      serviceFeeBasisPoints: effectivePricing.bookingServiceFeeBasisPoints,
      rateOverrides: overrides,
      bookedDateRanges,
      completedBookingsCount,
      daysSinceLastBooking,
      marketCompressionPercentByDate,
    });

    if (stayPricing.checkInAllowed === false) {
      throw Object.assign(
        new Error("Check-in is not available on this day of the week for this property."),
        { statusCode: 400 }
      );
    }
    if (stayPricing.checkOutAllowed === false) {
      throw Object.assign(
        new Error("Check-out is not available on this day of the week for this property."),
        { statusCode: 400 }
      );
    }

    if (stayPricing.nights < stayPricing.effectiveMinNights) {
      throw Object.assign(
        new Error(
          `Minimum stay for these dates is ${stayPricing.effectiveMinNights} night${
            stayPricing.effectiveMinNights === 1 ? "" : "s"
          }.`
        ),
        { statusCode: 400 }
      );
    }
    if (stayPricing.nights > stayPricing.effectiveMaxNights) {
      throw Object.assign(
        new Error(
          `Maximum stay for this property is ${stayPricing.effectiveMaxNights} nights.`
        ),
        { statusCode: 400 }
      );
    }

    const { serviceFeeCents, totalAmountCents: preTaxTotalCents, subtotalCents, nights } =
      stayPricing;
    const effectiveNightlySnapshotCents = Math.round(subtotalCents / nights);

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
      activeTaxRules = await tx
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
          and(
            eq(propertyTaxRules.propertyId, property.id),
            eq(propertyTaxRules.isActive, true)
          )
        );
    } catch {
      activeTaxRules = [];
    }

    const taxCalculation = calculateBookingTaxLineItems({
      accommodationSubtotalCents: subtotalCents,
      cleaningFeeCents: property.cleaningFeeCents,
      nights,
      taxRules: activeTaxRules,
    });
    const totalAmountCents = preTaxTotalCents + taxCalculation.taxTotalCents;

    // 1. Insert PENDING_PAYMENT booking
    const [booking] = await tx
      .insert(bookings)
      .values({
        propertyId: property.id,
        guestId: input.guestId,
        stayDates: halfOpenRange,
        guestCount: input.guestCount,
        nightlyRateSnapshotCents: effectiveNightlySnapshotCents,
        pricingStrategySnapshot: property.pricingStrategy ?? "FIXED_BASE",
        cleaningFeeSnapshotCents: property.cleaningFeeCents,
        cancellationPolicySnapshot: property.cancellationPolicy,
        cancellationPolicyTermsSnapshot: cancellationPolicyTerms,
        serviceFeeCents,
        taxTotalCents: taxCalculation.taxTotalCents,
        taxLineItemsSnapshot: taxCalculation.lineItems,
        totalAmountCents,
        status: "PENDING_PAYMENT",
      })
      .returning();

    if (!booking) {
      throw new Error("Failed to create booking record");
    }

    // 2. Lock calendar dates immediately — triggers PostgreSQL 23P01 if dates overlap
    await tx.insert(propertyCalendarBlocks).values({
      propertyId: property.id,
      bookingId: booking.id,
      blockedDates: halfOpenRange,
      reason: "BOOKED",
      notes: "Checkout hold",
    });

    return { booking, totalAmountCents };
  });
}

export interface ExpiredBookingCleanupSummary {
  checked: number;
  released: number;
  skipped: number;
  failed: number;
}

/**
 * Cancels abandoned PENDING_PAYMENT bookings older than the TTL and releases
 * their calendar holds so the dates become bookable again.
 */
export async function releaseExpiredPendingBookings(
  ttlMinutes = env.PENDING_BOOKING_TTL_MINUTES
): Promise<ExpiredBookingCleanupSummary> {
  const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000);

  const staleBookings = await db
    .select({
      id: bookings.id,
      stripePaymentIntentId: bookings.stripePaymentIntentId,
    })
    .from(bookings)
    .where(and(eq(bookings.status, "PENDING_PAYMENT"), lte(bookings.createdAt, cutoff)));

  let released = 0;
  let skipped = 0;
  let failed = 0;

  for (const stale of staleBookings) {
    try {
      if (stale.stripePaymentIntentId) {
        const paymentIntent = await stripe.paymentIntents.retrieve(
          stale.stripePaymentIntentId
        );
        if (
          paymentIntent.status === "succeeded" ||
          paymentIntent.status === "processing"
        ) {
          skipped += 1;
          continue;
        }
        if (paymentIntent.status !== "canceled") {
          await stripe.paymentIntents.cancel(stale.stripePaymentIntentId, {
            cancellation_reason: "abandoned",
          });
        }
      }

      const wasReleased = await db.transaction(async (tx) => {
        const [cancelled] = await tx
          .update(bookings)
          .set({
            status: "CANCELLED",
            payoutStatus: "REFUNDED",
            updatedAt: new Date(),
          })
          .where(and(eq(bookings.id, stale.id), eq(bookings.status, "PENDING_PAYMENT")))
          .returning({ id: bookings.id });

        if (!cancelled) {
          return false;
        }

        await tx
          .delete(propertyCalendarBlocks)
          .where(eq(propertyCalendarBlocks.bookingId, stale.id));

        return true;
      });

      if (wasReleased) {
        released += 1;
      } else {
        skipped += 1;
      }
    } catch (err) {
      failed += 1;
      console.error(`Failed to release expired pending booking ${stale.id}:`, err);
    }
  }

  return {
    checked: staleBookings.length,
    released,
    skipped,
    failed,
  };
}

export interface CancelPendingBookingResult {
  bookingId: string;
  status: "CANCELLED";
  datesReleased: boolean;
}

/**
 * Cancels an unpaid PENDING_PAYMENT checkout booking belonging to the guest,
 * cancels its Stripe PaymentIntent (if created and not yet succeeded), and
 * deletes its calendar hold so the property's dates are freed immediately.
 */
export async function cancelPendingBooking(input: {
  bookingId: string;
  guestId: string;
}): Promise<CancelPendingBookingResult> {
  const [existing] = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      stripePaymentIntentId: bookings.stripePaymentIntentId,
    })
    .from(bookings)
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.guestId, input.guestId)))
    .limit(1);

  if (!existing) {
    throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
  }

  if (existing.status === "CANCELLED") {
    await db
      .delete(propertyCalendarBlocks)
      .where(eq(propertyCalendarBlocks.bookingId, existing.id));
    return {
      bookingId: existing.id,
      status: "CANCELLED",
      datesReleased: true,
    };
  }

  if (existing.status !== "PENDING_PAYMENT") {
    throw Object.assign(
      new Error("Only pending checkout bookings can be cancelled here"),
      { statusCode: 400 }
    );
  }

  if (existing.stripePaymentIntentId) {
    const paymentIntent = await stripe.paymentIntents.retrieve(
      existing.stripePaymentIntentId
    );
    if (
      paymentIntent.status === "succeeded" ||
      paymentIntent.status === "processing"
    ) {
      throw Object.assign(
        new Error("Payment has already been submitted and cannot be cancelled from checkout"),
        { statusCode: 409 }
      );
    }
    if (paymentIntent.status !== "canceled") {
      await stripe.paymentIntents.cancel(existing.stripePaymentIntentId, {
        cancellation_reason: "requested_by_customer",
      });
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        payoutStatus: "REFUNDED",
        updatedAt: new Date(),
      })
      .where(and(eq(bookings.id, existing.id), eq(bookings.status, "PENDING_PAYMENT")));

    await tx
      .delete(propertyCalendarBlocks)
      .where(eq(propertyCalendarBlocks.bookingId, existing.id));
  });

  return {
    bookingId: existing.id,
    status: "CANCELLED",
    datesReleased: true,
  };
}

export interface ConfirmBookingPaymentResult {
  bookingId: string;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  confirmed: boolean;
}

/**
 * Verifies a pending booking's Stripe PaymentIntent directly with Stripe and
 * transitions the booking to CONFIRMED (payoutStatus = HELD) immediately so
 * guests see their reservation confirmed right after checkout without waiting
 * on async webhook delivery.
 */
export async function confirmBookingPayment(input: {
  bookingId: string;
  guestId: string;
}): Promise<ConfirmBookingPaymentResult> {
  const [existing] = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      stripePaymentIntentId: bookings.stripePaymentIntentId,
    })
    .from(bookings)
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.guestId, input.guestId)))
    .limit(1);

  if (!existing) {
    throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
  }

  if (existing.status === "CONFIRMED" || existing.status === "COMPLETED") {
    return {
      bookingId: existing.id,
      status: existing.status,
      confirmed: true,
    };
  }

  if (
    existing.status !== "PENDING_PAYMENT" ||
    !existing.stripePaymentIntentId ||
    isPayPalPaymentRef(existing.stripePaymentIntentId)
  ) {
    return {
      bookingId: existing.id,
      status: existing.status,
      confirmed: false,
    };
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(
    existing.stripePaymentIntentId
  );

  if (paymentIntent.status !== "succeeded") {
    return {
      bookingId: existing.id,
      status: existing.status,
      confirmed: false,
    };
  }

  await db.transaction(async (tx) => {
    const [updatedBooking] = await tx
      .update(bookings)
      .set({
        status: "CONFIRMED",
        payoutStatus: "HELD",
        updatedAt: new Date(),
      })
      .where(and(eq(bookings.id, existing.id), eq(bookings.status, "PENDING_PAYMENT")))
      .returning({ id: bookings.id });

    if (updatedBooking) {
      await tx
        .update(propertyCalendarBlocks)
        .set({ notes: "Confirmed booking" })
        .where(eq(propertyCalendarBlocks.bookingId, updatedBooking.id));
    }
  });

  // Fire BOOKING_CONFIRMED automated host message & OwnerRez booking push asynchronously
  void dispatchBookingConfirmedAutomation(existing.id).catch(() => {});
  void pushConfirmedBookingToOwnerRez(existing.id).catch(() => {});

  return {
    bookingId: existing.id,
    status: "CONFIRMED",
    confirmed: true,
  };
}