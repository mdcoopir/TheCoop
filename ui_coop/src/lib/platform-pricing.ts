import { getApiBaseUrl } from "~/lib/api-config";

export interface AppliedFeeDiscounts {
  bookingServiceFeeDiscountPercent: number;
  premiumMembershipDiscountPercent: number;
  featuredPropertyDiscountPercent: number;
  adCampaignDiscountPercent: number;
}

export interface PlatformPricing {
  bookingServiceFeeBasisPoints: number;
  premiumMonthlyPriceCents: number;
  premiumAnnualPriceCents: number;
  hostPlusMonthlyPriceCents?: number;
  hostPlusAnnualPriceCents?: number;
  adFreeMonthlyPriceCents?: number;
  adFreeAnnualPriceCents?: number;
  guestPlusBookingFeeDiscountPercent?: number;
  guestPlusAdDiscountPercent?: number;
  guestPlusFeaturedDiscountPercent?: number;
  hostPlusBookingFeeDiscountPercent?: number;
  hostPlusFeaturedDiscountPercent?: number;
  hostPlusAdDiscountPercent?: number;
  adHomeHeroDailyPriceCents: number;
  adSearchTopDailyPriceCents: number;
  adListingSidebarDailyPriceCents: number;
  featuredPropertyMonthlyPriceCents: number;
  appliedDiscounts?: AppliedFeeDiscounts;
}

export async function loadPlatformPricing(idToken?: string | null): Promise<PlatformPricing> {
  const headers: Record<string, string> = {};
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch(`${getApiBaseUrl()}/api/pricing`, { headers });
  const data = (await res.json()) as { pricing?: PlatformPricing; error?: string };
  if (!res.ok || !data.pricing) {
    throw new Error(data.error || "Unable to load platform pricing.");
  }
  return data.pricing;
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(cents / 100);
}
