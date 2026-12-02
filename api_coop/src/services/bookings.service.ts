import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { bookings, properties, propertyCalendarBlocks } from "../db/schema.js";

interface CreateBookingInput {
  tenantId: string;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
}

export async function createPendingBooking(input: CreateBookingInput) {
  const halfOpenRange = `[${input.checkIn},${input.checkOut})`;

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

    const nights = Math.round(
      (new Date(input.checkOut).getTime() - new Date(input.checkIn).getTime()) / (1000 * 60 * 60 * 24)
    );
    const subtotalCents = nights * property.baseNightlyRateCents;
    const serviceFeeCents = Math.round(subtotalCents * 0.12);
    const totalAmountCents = subtotalCents + property.cleaningFeeCents + serviceFeeCents;

    // 1. Insert PENDING_PAYMENT booking
    const [booking] = await tx
      .insert(bookings)
      .values({
        propertyId: property.id,
        tenantId: input.tenantId,
        stayDates: halfOpenRange,
        guestCount: input.guestCount,
        nightlyRateSnapshotCents: property.baseNightlyRateCents,
        cleaningFeeSnapshotCents: property.cleaningFeeCents,
        serviceFeeCents,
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