import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgresql://localhost:5432/testdb";
process.env.FIREBASE_PROJECT_ID ??= "test-project";
process.env.GCP_PROJECT_ID ??= "test-gcp-project";
process.env.GCS_MEDIA_BUCKET ??= "test-media-bucket";
process.env.CDN_BASE_URL ??= "https://cdn.example.com";
process.env.STRIPE_SECRET_KEY ??= ["sk", "test", "local", "unit"].join("_");
process.env.STRIPE_WEBHOOK_SECRET ??= ["whsec", "local", "unit"].join("_");
process.env.FRONTEND_URL ??= "https://thecoop.example.com";

const {
  classifyReservationEdit,
  doesDateRangeOverlapOtherBlocks,
  computeCancellationRefundForBooking,
} = await import("../src/services/booking-modifications.service.js");

describe("booking-modifications.service", () => {
  it("classifies guest-count-only edits as immediate and date changes as requiring host approval", () => {
    const guestOnly = classifyReservationEdit({
      currentCheckIn: "2027-06-10",
      currentCheckOut: "2027-06-14",
      requestedCheckIn: "2027-06-10",
      requestedCheckOut: "2027-06-14",
      currentGuestCount: 2,
      requestedGuestCount: 4,
      maxGuests: 6,
      todayIso: "2027-05-01",
    });
    assert.deepEqual(guestOnly, {
      kind: "GUEST_COUNT_ONLY",
      requiresHostApproval: false,
    });

    const dateChange = classifyReservationEdit({
      currentCheckIn: "2027-06-10",
      currentCheckOut: "2027-06-14",
      requestedCheckIn: "2027-06-11",
      requestedCheckOut: "2027-06-15",
      currentGuestCount: 2,
      requestedGuestCount: 2,
      maxGuests: 6,
      todayIso: "2027-05-01",
    });
    assert.deepEqual(dateChange, {
      kind: "DATE_CHANGE",
      requiresHostApproval: true,
    });

    const noChange = classifyReservationEdit({
      currentCheckIn: "2027-06-10",
      currentCheckOut: "2027-06-14",
      requestedCheckIn: "2027-06-10",
      requestedCheckOut: "2027-06-14",
      currentGuestCount: 2,
      requestedGuestCount: 2,
      maxGuests: 6,
      todayIso: "2027-05-01",
    });
    assert.deepEqual(noChange, {
      kind: "NO_CHANGE",
      requiresHostApproval: false,
    });
  });

  it("rejects invalid guest counts, reversed dates, or past check-in dates", () => {
    assert.throws(
      () =>
        classifyReservationEdit({
          currentCheckIn: "2027-06-10",
          currentCheckOut: "2027-06-14",
          requestedCheckIn: "2027-06-10",
          requestedCheckOut: "2027-06-14",
          currentGuestCount: 2,
          requestedGuestCount: 9,
          maxGuests: 6,
          todayIso: "2027-05-01",
        }),
      /between 1 and 6/i
    );

    assert.throws(
      () =>
        classifyReservationEdit({
          currentCheckIn: "2027-06-10",
          currentCheckOut: "2027-06-14",
          requestedCheckIn: "2027-06-15",
          requestedCheckOut: "2027-06-12",
          currentGuestCount: 2,
          requestedGuestCount: 2,
          maxGuests: 6,
          todayIso: "2027-05-01",
        }),
      /after check-in/i
    );

    assert.throws(
      () =>
        classifyReservationEdit({
          currentCheckIn: "2027-06-10",
          currentCheckOut: "2027-06-14",
          requestedCheckIn: "2027-04-20",
          requestedCheckOut: "2027-04-25",
          currentGuestCount: 2,
          requestedGuestCount: 2,
          maxGuests: 6,
          todayIso: "2027-05-01",
        }),
      /cannot be in the past/i
    );
  });

  it("ignores the booking's own calendar block while flagging conflicts with other blocks", () => {
    const blocks = [
      { bookingId: "booking-1", blockedDates: "[2027-06-10,2027-06-14)" },
      { bookingId: "booking-2", blockedDates: "[2027-06-18,2027-06-21)" },
      { bookingId: null, blockedDates: "[2027-06-05,2027-06-08)" },
    ];

    // Shifting booking-1 by +2 days overlaps only itself -> allowed
    assert.equal(
      doesDateRangeOverlapOtherBlocks("2027-06-12", "2027-06-16", blocks, "booking-1"),
      false
    );

    // Back-to-back checkout on 2027-06-18 (when booking-2 checks in) -> allowed
    assert.equal(
      doesDateRangeOverlapOtherBlocks("2027-06-14", "2027-06-18", blocks, "booking-1"),
      false
    );

    // Overlapping booking-2 -> blocked
    assert.equal(
      doesDateRangeOverlapOtherBlocks("2027-06-15", "2027-06-19", blocks, "booking-1"),
      true
    );

    // Overlapping owner block -> blocked
    assert.equal(
      doesDateRangeOverlapOtherBlocks("2027-06-07", "2027-06-11", blocks, "booking-1"),
      true
    );
  });

  it("computes cancellation refund previews accurately for full, partial, and ineligible bookings", () => {
    const moderateTerms = {
      fullRefundHoursBeforeCheckIn: 120, // 5 days
      partialRefundMinimumHoursBeforeCheckIn: 24,
      partialAccommodationRefundPercent: 50,
      partialCleaningRefundPercent: 100,
      serviceFeeRefundOnFull: true,
      bookingGracePeriodHours: 0,
      bookingGraceMinimumHoursBeforeCheckIn: 0,
    };

    const fullPreview = computeCancellationRefundForBooking({
      status: "CONFIRMED",
      checkIn: "2027-07-10",
      createdAt: new Date("2027-06-01T12:00:00Z"),
      totalAmountCents: 60000,
      cleaningFeeCents: 10000,
      serviceFeeCents: 5000,
      hasPaymentRef: true,
      cancellationPolicy: "MODERATE",
      cancellationPolicyTerms: moderateTerms,
      now: new Date("2027-07-01T12:00:00Z"), // 9 days before
    });
    assert.equal(fullPreview.canCancel, true);
    assert.equal(fullPreview.refundType, "FULL");
    assert.equal(fullPreview.refundAmountCents, 60000);

    const partialPreview = computeCancellationRefundForBooking({
      status: "CONFIRMED",
      checkIn: "2027-07-10",
      createdAt: new Date("2027-06-01T12:00:00Z"),
      totalAmountCents: 60000,
      cleaningFeeCents: 10000,
      serviceFeeCents: 5000,
      hasPaymentRef: true,
      cancellationPolicy: "MODERATE",
      cancellationPolicyTerms: moderateTerms,
      now: new Date("2027-07-08T00:00:00Z"), // 48 hours before
    });
    assert.equal(partialPreview.canCancel, true);
    assert.equal(partialPreview.refundType, "PARTIAL");
    // 50% of $450 accommodation ($225) + 100% of $100 cleaning ($100) = $325
    assert.equal(partialPreview.refundAmountCents, 32500);

    const sameDayPreview = computeCancellationRefundForBooking({
      status: "CONFIRMED",
      checkIn: "2027-07-10",
      createdAt: new Date("2027-06-01T12:00:00Z"),
      totalAmountCents: 60000,
      cleaningFeeCents: 10000,
      serviceFeeCents: 5000,
      hasPaymentRef: true,
      cancellationPolicy: "MODERATE",
      cancellationPolicyTerms: moderateTerms,
      now: new Date("2027-07-10T08:00:00Z"),
    });
    assert.equal(sameDayPreview.canCancel, false);
    assert.equal(sameDayPreview.refundAmountCents, 0);
  });
});
