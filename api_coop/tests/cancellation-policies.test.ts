import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateCancellationRefundCents,
  mapCancellationPolicySettings,
} from "../src/services/cancellation-policies.service.js";
import type { CancellationPolicyTerms } from "../src/db/schema.js";

describe("cancellation-policies.service", () => {
  const strictTerms: CancellationPolicyTerms = {
    fullRefundHoursBeforeCheckIn: 14 * 24,
    partialRefundMinimumHoursBeforeCheckIn: 7 * 24,
    partialAccommodationRefundPercent: 50,
    partialCleaningRefundPercent: 100,
    serviceFeeRefundOnFull: true,
    bookingGracePeriodHours: 48,
    bookingGraceMinimumHoursBeforeCheckIn: 14 * 24,
  };

  it("refunds full amount including service fee before full-refund cutoff", () => {
    const refund = calculateCancellationRefundCents({
      policyTier: "STRICT",
      terms: strictTerms,
      checkInDate: "2027-02-01",
      bookedAt: new Date("2027-01-01T00:00:00Z"),
      cancelledAt: new Date("2027-01-10T00:00:00Z"),
      accommodationAmountCents: 40_000,
      cleaningFeeCents: 5_000,
      serviceFeeCents: 4_000,
    });
    assert.equal(refund, 49_000);
  });

  it("refunds partial accommodation and cleaning fee within partial window", () => {
    const refund = calculateCancellationRefundCents({
      policyTier: "STRICT",
      terms: strictTerms,
      checkInDate: "2027-02-01",
      bookedAt: new Date("2027-01-01T00:00:00Z"),
      cancelledAt: new Date("2027-01-22T00:00:00Z"), // 10 days before check-in
      accommodationAmountCents: 40_000,
      cleaningFeeCents: 5_000,
      serviceFeeCents: 4_000,
    });
    assert.equal(refund, 25_000);
  });

  it("returns zero refund after partial cutoff or on check-in day", () => {
    const lateRefund = calculateCancellationRefundCents({
      policyTier: "STRICT",
      terms: strictTerms,
      checkInDate: "2027-02-01",
      bookedAt: new Date("2027-01-01T00:00:00Z"),
      cancelledAt: new Date("2027-01-29T00:00:00Z"), // 3 days before check-in
      accommodationAmountCents: 40_000,
      cleaningFeeCents: 5_000,
      serviceFeeCents: 4_000,
    });
    assert.equal(lateRefund, 0);

    const onCheckIn = calculateCancellationRefundCents({
      policyTier: "STRICT",
      terms: strictTerms,
      checkInDate: "2027-02-01",
      bookedAt: new Date("2027-01-01T00:00:00Z"),
      cancelledAt: new Date("2027-02-01T00:00:00Z"),
      accommodationAmountCents: 40_000,
      cleaningFeeCents: 5_000,
      serviceFeeCents: 4_000,
    });
    assert.equal(onCheckIn, 0);
  });

  it("throws when policy settings rows are incomplete", () => {
    assert.throws(
      () =>
        mapCancellationPolicySettings([
          { policyTier: "FLEXIBLE", ...strictTerms },
        ]),
      /incomplete/i
    );
  });
});
