import type { DiscountRulePercentages } from "./user-pricing.service.js";

export type PlusPlanType = "GUEST_PLUS" | "HOST_PLUS" | "AD_FREE";

export const GUEST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT = 20;
export const GUEST_PLUS_AD_DISCOUNT_PERCENT = 10;
export const GUEST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT = 0;
export const HOST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT = 0;
export const HOST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT = 10;
export const HOST_PLUS_AD_DISCOUNT_PERCENT = 10;

export interface MembershipDiscountConfig {
  guestPlusBookingFeeDiscountPercent?: number | null | undefined;
  guestPlusAdDiscountPercent?: number | null | undefined;
  guestPlusFeaturedDiscountPercent?: number | null | undefined;
  hostPlusBookingFeeDiscountPercent?: number | null | undefined;
  hostPlusFeaturedDiscountPercent?: number | null | undefined;
  hostPlusAdDiscountPercent?: number | null | undefined;
}

export interface ResolvedMembershipDiscountConfig {
  guestPlusBookingFeeDiscountPercent: number;
  guestPlusAdDiscountPercent: number;
  guestPlusFeaturedDiscountPercent: number;
  hostPlusBookingFeeDiscountPercent: number;
  hostPlusFeaturedDiscountPercent: number;
  hostPlusAdDiscountPercent: number;
}

export const DEFAULT_MEMBERSHIP_DISCOUNT_CONFIG: ResolvedMembershipDiscountConfig = {
  guestPlusBookingFeeDiscountPercent: GUEST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT,
  guestPlusAdDiscountPercent: GUEST_PLUS_AD_DISCOUNT_PERCENT,
  guestPlusFeaturedDiscountPercent: GUEST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT,
  hostPlusBookingFeeDiscountPercent: HOST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT,
  hostPlusFeaturedDiscountPercent: HOST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT,
  hostPlusAdDiscountPercent: HOST_PLUS_AD_DISCOUNT_PERCENT,
};

function clampDiscountPercent(value: number | null | undefined, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveMembershipDiscountConfig(
  config?: MembershipDiscountConfig | null
): ResolvedMembershipDiscountConfig {
  return {
    guestPlusBookingFeeDiscountPercent: clampDiscountPercent(
      config?.guestPlusBookingFeeDiscountPercent,
      GUEST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT
    ),
    guestPlusAdDiscountPercent: clampDiscountPercent(
      config?.guestPlusAdDiscountPercent,
      GUEST_PLUS_AD_DISCOUNT_PERCENT
    ),
    guestPlusFeaturedDiscountPercent: clampDiscountPercent(
      config?.guestPlusFeaturedDiscountPercent,
      GUEST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT
    ),
    hostPlusBookingFeeDiscountPercent: clampDiscountPercent(
      config?.hostPlusBookingFeeDiscountPercent,
      HOST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT
    ),
    hostPlusFeaturedDiscountPercent: clampDiscountPercent(
      config?.hostPlusFeaturedDiscountPercent,
      HOST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT
    ),
    hostPlusAdDiscountPercent: clampDiscountPercent(
      config?.hostPlusAdDiscountPercent,
      HOST_PLUS_AD_DISCOUNT_PERCENT
    ),
  };
}

export interface MembershipUserLike {
  tier?: "FREE" | "PREMIUM" | null | undefined;
  premiumExpiresAt?: Date | string | null | undefined;
  guestPlusExpiresAt?: Date | string | null | undefined;
  guestPlusSubscriptionId?: string | null | undefined;
  hostPlusExpiresAt?: Date | string | null | undefined;
  hostPlusSubscriptionId?: string | null | undefined;
  adFreeExpiresAt?: Date | string | null | undefined;
  adFreeSubscriptionId?: string | null | undefined;
}

export interface EvaluatedUserMemberships {
  hasGuestPlus: boolean;
  hasHostPlus: boolean;
  hasAdFree: boolean;
  hasAnyPlus: boolean;
  hasAnySubscription: boolean;
  hasGuestAiAccess: boolean;
  hasHostAiAccess: boolean;
  membershipDiscounts: DiscountRulePercentages;
}

function isFutureDate(value: Date | string | null | undefined, nowMs: number): boolean {
  if (!value) return false;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (Number.isNaN(ms)) return false;
  return ms > nowMs;
}

/**
 * Evaluates active Guest Plus and Host Plus entitlements and their admin-configured
 * platform fee discounts. Preserves backwards compatibility for legacy PREMIUM
 * accounts that have not yet been split into separate plan columns.
 */
export function evaluateUserMemberships(
  user: MembershipUserLike | null | undefined,
  now: Date = new Date(),
  discountConfig?: MembershipDiscountConfig | null
): EvaluatedUserMemberships {
  if (!user) {
    return {
      hasGuestPlus: false,
      hasHostPlus: false,
      hasAdFree: false,
      hasAnyPlus: false,
      hasAnySubscription: false,
      hasGuestAiAccess: false,
      hasHostAiAccess: false,
      membershipDiscounts: {
        bookingServiceFeeDiscountPercent: 0,
        premiumMembershipDiscountPercent: 0,
        featuredPropertyDiscountPercent: 0,
        adCampaignDiscountPercent: 0,
      },
    };
  }

  const cfg = resolveMembershipDiscountConfig(discountConfig);
  const nowMs = now.getTime();
  const hasExplicitPlanData =
    user.guestPlusExpiresAt !== undefined && user.guestPlusExpiresAt !== null
      ? true
      : user.hostPlusExpiresAt !== undefined && user.hostPlusExpiresAt !== null
      ? true
      : Boolean(user.guestPlusSubscriptionId || user.hostPlusSubscriptionId);

  let hasGuestPlus: boolean;
  let hasHostPlus: boolean;

  if (hasExplicitPlanData) {
    hasGuestPlus = isFutureDate(user.guestPlusExpiresAt, nowMs);
    hasHostPlus = isFutureDate(user.hostPlusExpiresAt, nowMs);
  } else {
    // Legacy PREMIUM fallback before separate plan expiries were stored
    const legacyActive =
      user.tier === "PREMIUM" &&
      (!user.premiumExpiresAt || isFutureDate(user.premiumExpiresAt, nowMs));
    hasGuestPlus = legacyActive;
    hasHostPlus = legacyActive;
  }

  // Ad-Free Browsing is strictly a standalone subscription (not bundled with Guest Plus or Host Plus)
  const hasAdFree = isFutureDate(user.adFreeExpiresAt, nowMs);
  const hasAnyPlus = hasGuestPlus || hasHostPlus;
  const hasAnySubscription = hasAnyPlus || hasAdFree;

  return {
    hasGuestPlus,
    hasHostPlus,
    hasAdFree,
    hasAnyPlus,
    hasAnySubscription,
    hasGuestAiAccess: hasGuestPlus,
    hasHostAiAccess: hasHostPlus,
    membershipDiscounts: {
      bookingServiceFeeDiscountPercent: Math.max(
        hasGuestPlus ? cfg.guestPlusBookingFeeDiscountPercent : 0,
        hasHostPlus ? cfg.hostPlusBookingFeeDiscountPercent : 0
      ),
      premiumMembershipDiscountPercent: 0,
      featuredPropertyDiscountPercent: Math.max(
        hasGuestPlus ? cfg.guestPlusFeaturedDiscountPercent : 0,
        hasHostPlus ? cfg.hostPlusFeaturedDiscountPercent : 0
      ),
      adCampaignDiscountPercent: Math.max(
        hasGuestPlus ? cfg.guestPlusAdDiscountPercent : 0,
        hasHostPlus ? cfg.hostPlusAdDiscountPercent : 0
      ),
    },
  };
}
