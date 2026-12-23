import { getApiBaseUrl } from "~/lib/api-config";
export type CancellationPolicyTier = "FLEXIBLE" | "MODERATE" | "STRICT";

export interface CancellationPolicyTerms {
  fullRefundHoursBeforeCheckIn: number;
  partialRefundMinimumHoursBeforeCheckIn: number;
  partialAccommodationRefundPercent: number;
  partialCleaningRefundPercent: number;
  serviceFeeRefundOnFull: boolean;
  bookingGracePeriodHours: number;
  bookingGraceMinimumHoursBeforeCheckIn: number;
}

export type CancellationPolicySettings = Record<
  CancellationPolicyTier,
  CancellationPolicyTerms
>;

export async function loadCancellationPolicySettings(): Promise<CancellationPolicySettings> {
  const res = await fetch(`${getApiBaseUrl()}/api/cancellation-policies`);
  const data = (await res.json()) as {
    policies?: CancellationPolicySettings;
    error?: string;
  };
  if (!res.ok || !data.policies) {
    throw new Error(data.error || "Unable to load cancellation policies.");
  }
  return data.policies;
}

export function formatPolicyHours(hours: number): string {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

export function describeCancellationPolicy(
  policyTier: CancellationPolicyTier,
  terms: CancellationPolicyTerms
): string {
  const fullWindow = formatPolicyHours(terms.fullRefundHoursBeforeCheckIn);
  const partialWindowStart = formatPolicyHours(
    terms.partialRefundMinimumHoursBeforeCheckIn
  );
  const partialWindow =
    terms.partialRefundMinimumHoursBeforeCheckIn === 0
      ? `less than ${fullWindow} before check-in`
      : `from ${partialWindowStart} to less than ${fullWindow} before check-in`;
  const nonRefundableWindow =
    policyTier === "FLEXIBLE"
      ? terms.partialRefundMinimumHoursBeforeCheckIn === 0
        ? "on the check-in day or after check-in"
        : `less than ${partialWindowStart} before check-in, on the check-in day, or after check-in`
      : `less than ${partialWindowStart} before check-in`;
  const description = [
    `Full refund of accommodation and cleaning when canceled at least ${fullWindow} before check-in.`,
    policyTier === "FLEXIBLE"
      ? `When canceled ${partialWindow} but before check-in day, ${terms.partialAccommodationRefundPercent}% of accommodation and ${terms.partialCleaningRefundPercent}% of cleaning are refunded for unused nights.`
      : `When canceled ${partialWindow}, ${terms.partialAccommodationRefundPercent}% of accommodation and ${terms.partialCleaningRefundPercent}% of cleaning are refunded.`,
    `No accommodation or cleaning refund ${nonRefundableWindow}.`,
    `The platform service fee is ${terms.serviceFeeRefundOnFull ? "refunded only on full-refund cancellations" : "non-refundable"}.`,
    "Any security deposit collected outside the platform is always 100% refundable.",
  ];

  if (terms.bookingGracePeriodHours > 0) {
    description.push(
      `Also, a full refund is available if canceled within ${formatPolicyHours(terms.bookingGracePeriodHours)} of booking when check-in is at least ${formatPolicyHours(terms.bookingGraceMinimumHoursBeforeCheckIn)} away.`
    );
  }

  return description.join(" ");
}
