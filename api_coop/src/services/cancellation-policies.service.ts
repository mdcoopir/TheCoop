import type {
  CancellationPolicyTerms,
  CancellationPolicyTier,
} from "../db/schema.js";

type CancellationPolicySettingRow = CancellationPolicyTerms & {
  policyTier: CancellationPolicyTier;
};

export type CancellationPolicySettings = Record<
  CancellationPolicyTier,
  CancellationPolicyTerms
>;

export function mapCancellationPolicySettings(
  rows: CancellationPolicySettingRow[]
): CancellationPolicySettings {
  const flexible = rows.find((row) => row.policyTier === "FLEXIBLE");
  const moderate = rows.find((row) => row.policyTier === "MODERATE");
  const strict = rows.find((row) => row.policyTier === "STRICT");
  if (!flexible || !moderate || !strict) {
    throw new Error("Cancellation policy settings are incomplete");
  }

  const termsOnly = (row: CancellationPolicySettingRow): CancellationPolicyTerms => ({
    fullRefundHoursBeforeCheckIn: row.fullRefundHoursBeforeCheckIn,
    partialRefundMinimumHoursBeforeCheckIn: row.partialRefundMinimumHoursBeforeCheckIn,
    partialAccommodationRefundPercent: row.partialAccommodationRefundPercent,
    partialCleaningRefundPercent: row.partialCleaningRefundPercent,
    serviceFeeRefundOnFull: row.serviceFeeRefundOnFull,
    bookingGracePeriodHours: row.bookingGracePeriodHours,
    bookingGraceMinimumHoursBeforeCheckIn: row.bookingGraceMinimumHoursBeforeCheckIn,
  });

  return {
    FLEXIBLE: termsOnly(flexible),
    MODERATE: termsOnly(moderate),
    STRICT: termsOnly(strict),
  };
}

interface CancellationRefundInput {
  policyTier: CancellationPolicyTier;
  terms: CancellationPolicyTerms;
  checkInDate: string;
  bookedAt: Date;
  cancelledAt: Date;
  accommodationAmountCents: number;
  cleaningFeeCents: number;
  serviceFeeCents: number;
}

export function calculateCancellationRefundCents({
  policyTier,
  terms,
  checkInDate,
  bookedAt,
  cancelledAt,
  accommodationAmountCents,
  cleaningFeeCents,
  serviceFeeCents,
}: CancellationRefundInput): number {
  const checkInStartMs = new Date(`${checkInDate}T00:00:00Z`).getTime();
  const hoursUntilCheckIn = (checkInStartMs - cancelledAt.getTime()) / 3_600_000;
  if (cancelledAt.getTime() >= checkInStartMs) return 0;

  const hoursSinceBooking = (cancelledAt.getTime() - bookedAt.getTime()) / 3_600_000;
  const withinBookingGrace =
    policyTier === "STRICT" &&
    terms.bookingGracePeriodHours > 0 &&
    hoursSinceBooking >= 0 &&
    hoursSinceBooking <= terms.bookingGracePeriodHours &&
    hoursUntilCheckIn >= terms.bookingGraceMinimumHoursBeforeCheckIn;
  const isFullRefund =
    hoursUntilCheckIn >= terms.fullRefundHoursBeforeCheckIn || withinBookingGrace;

  if (isFullRefund) {
    return (
      accommodationAmountCents +
      cleaningFeeCents +
      (terms.serviceFeeRefundOnFull ? serviceFeeCents : 0)
    );
  }

  if (hoursUntilCheckIn < terms.partialRefundMinimumHoursBeforeCheckIn) return 0;

  return (
    Math.round(
      (accommodationAmountCents * terms.partialAccommodationRefundPercent) / 100
    ) +
    Math.round((cleaningFeeCents * terms.partialCleaningRefundPercent) / 100)
  );
}
