import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { bookings, properties, users } from "../db/schema.js";
import { stripe } from "../lib/stripe.js";
import { isFakeTestPayoutAccount } from "../lib/test-payouts.js";

export interface PayoutRunSummary {
  checked: number;
  paid: number;
  failed: number;
}

const STALE_PROCESSING_CONDITION = and(
  eq(bookings.payoutStatus, "PROCESSING"),
  sql`${bookings.updatedAt} <= NOW() - interval '15 minutes'`
);

export async function processDueBookingPayouts(): Promise<PayoutRunSummary> {
  const claimablePayoutStatus = or(
    inArray(bookings.payoutStatus, ["HELD", "FAILED"]),
    STALE_PROCESSING_CONDITION
  );

  const dueBookings = await db
    .select({
      id: bookings.id,
      checkIn: sql<string>`lower(${bookings.stayDates})::text`,
      totalAmountCents: bookings.totalAmountCents,
      serviceFeeCents: bookings.serviceFeeCents,
      stripePaymentIntentId: bookings.stripePaymentIntentId,
      hostConnectId: users.stripeConnectAccountId,
    })
    .from(bookings)
    .innerJoin(properties, eq(bookings.propertyId, properties.id))
    .innerJoin(users, eq(properties.hostId, users.id))
    .where(
      and(
        eq(bookings.status, "CONFIRMED"),
        claimablePayoutStatus,
        sql`(lower(${bookings.stayDates})::date + interval '1 day') <= CURRENT_DATE`
      )
    );

  let paid = 0;
  let failed = 0;

  for (const booking of dueBookings) {
    const [claimed] = await db
      .update(bookings)
      .set({
        payoutStatus: "PROCESSING",
        payoutAttemptCount: sql`${bookings.payoutAttemptCount} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(bookings.id, booking.id), claimablePayoutStatus))
      .returning({ id: bookings.id });

    if (!claimed) continue;

    try {
      if (!booking.hostConnectId) {
        throw new Error("Host payout account is not configured");
      }
      if (!booking.stripePaymentIntentId) {
        throw new Error("Booking payment intent is missing");
      }

      const hostAmountCents = booking.totalAmountCents - booking.serviceFeeCents;
      if (hostAmountCents <= 0) {
        throw new Error("Host payout amount must be greater than zero");
      }

      let payoutTransferId: string;
      if (isFakeTestPayoutAccount(booking.hostConnectId)) {
        payoutTransferId = `tr_test_fake_${booking.id.replace(/-/g, "").slice(0, 16)}`;
      } else {
        // Idempotency key guarantees retries after a mid-run crash will never double-pay
        const transfer = await stripe.transfers.create(
          {
            amount: hostAmountCents,
            currency: "usd",
            destination: booking.hostConnectId,
            metadata: {
              type: "BOOKING_PAYOUT",
              bookingId: booking.id,
              paymentIntentId: booking.stripePaymentIntentId,
              checkInDate: booking.checkIn,
            },
          },
          {
            idempotencyKey: `booking-payout-${booking.id}`,
          }
        );
        payoutTransferId = transfer.id;
      }

      await db
        .update(bookings)
        .set({
          payoutStatus: "PAID",
          payoutTransferId,
          payoutAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, booking.id));

      paid += 1;
    } catch (err) {
      failed += 1;
      console.error(`Failed to pay out booking ${booking.id}:`, err);
      await db
        .update(bookings)
        .set({
          payoutStatus: "FAILED",
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, booking.id));
    }
  }

  return {
    checked: dueBookings.length,
    paid,
    failed,
  };
}
