import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GUEST_PLUS_AD_DISCOUNT_PERCENT,
  GUEST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT,
  HOST_PLUS_AD_DISCOUNT_PERCENT,
  HOST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT,
  evaluateUserMemberships,
} from "../src/services/memberships.service.js";
import {
  computeEffectivePricing,
  combineDiscountRules,
  type BasePlatformPricing,
} from "../src/services/user-pricing.service.js";
import { calculateBookingPricing } from "../src/services/bookings.service.js";

const BASE_PRICING: BasePlatformPricing = {
  bookingServiceFeeBasisPoints: 700, // 7.00%
  premiumMonthlyPriceCents: 499,
  premiumAnnualPriceCents: 4900,
  hostPlusMonthlyPriceCents: 999,
  hostPlusAnnualPriceCents: 9900,
  adHomeHeroDailyPriceCents: 1200,
  adSearchTopDailyPriceCents: 700,
  adListingSidebarDailyPriceCents: 400,
  featuredPropertyMonthlyPriceCents: 1900,
};

describe("Guest Plus & Host Plus memberships", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const future = new Date("2027-06-01T00:00:00Z");
  const past = new Date("2026-01-01T00:00:00Z");

  it("grants zero discounts and no AI access to Free tier users", () => {
    const result = evaluateUserMemberships(
      {
        tier: "FREE",
        premiumExpiresAt: null,
        guestPlusExpiresAt: null,
        hostPlusExpiresAt: null,
      },
      now
    );

    assert.equal(result.hasGuestPlus, false);
    assert.equal(result.hasHostPlus, false);
    assert.equal(result.hasAnyPlus, false);
    assert.equal(result.hasGuestAiAccess, false);
    assert.equal(result.hasHostAiAccess, false);
    assert.deepEqual(result.membershipDiscounts, {
      bookingServiceFeeDiscountPercent: 0,
      premiumMembershipDiscountPercent: 0,
      featuredPropertyDiscountPercent: 0,
      adCampaignDiscountPercent: 0,
    });
  });

  it("applies 20% booking service fee discount & 10% ad discount for Guest Plus without reducing host payout", () => {
    const result = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: future,
        guestPlusExpiresAt: future,
        hostPlusExpiresAt: null,
      },
      now
    );

    assert.equal(result.hasGuestPlus, true);
    assert.equal(result.hasHostPlus, false);
    assert.equal(result.hasGuestAiAccess, true);
    assert.equal(result.hasHostAiAccess, false);
    assert.equal(
      result.membershipDiscounts.bookingServiceFeeDiscountPercent,
      GUEST_PLUS_BOOKING_FEE_DISCOUNT_PERCENT
    );
    assert.equal(
      result.membershipDiscounts.adCampaignDiscountPercent,
      GUEST_PLUS_AD_DISCOUNT_PERCENT
    );
    assert.equal(result.membershipDiscounts.featuredPropertyDiscountPercent, 0);

    const effective = computeEffectivePricing(BASE_PRICING, [result.membershipDiscounts]);
    // 700 bps * 0.80 = 560 bps (5.60%)
    assert.equal(effective.bookingServiceFeeBasisPoints, 560);
    // 10% off ads
    assert.equal(effective.adHomeHeroDailyPriceCents, 1080);
    assert.equal(effective.adSearchTopDailyPriceCents, 630);
    assert.equal(effective.adListingSidebarDailyPriceCents, 360);
    // Featured boost stays full price for Guest Plus only
    assert.equal(effective.featuredPropertyMonthlyPriceCents, 1900);

    // Compare standard vs Guest Plus stay pricing: host subtotal & cleaning fee are 100% identical!
    const standardStay = calculateBookingPricing({
      checkIn: "2027-07-10",
      checkOut: "2027-07-14",
      baseNightlyRateCents: 25_000, // $250/night x 4 = $1,000
      cleaningFeeCents: 10_000, // $100
      serviceFeeBasisPoints: BASE_PRICING.bookingServiceFeeBasisPoints,
    });
    const guestPlusStay = calculateBookingPricing({
      checkIn: "2027-07-10",
      checkOut: "2027-07-14",
      baseNightlyRateCents: 25_000,
      cleaningFeeCents: 10_000,
      serviceFeeBasisPoints: effective.bookingServiceFeeBasisPoints,
    });

    assert.equal(guestPlusStay.subtotalCents, standardStay.subtotalCents);
    assert.equal(standardStay.serviceFeeCents, 7000); // $70.00
    assert.equal(guestPlusStay.serviceFeeCents, 5600); // $56.00 (20% off service fee)
    // Host payout = totalAmountCents - serviceFeeCents = subtotal + cleaningFee = $1,100 in both cases
    assert.equal(
      guestPlusStay.totalAmountCents - guestPlusStay.serviceFeeCents,
      standardStay.totalAmountCents - standardStay.serviceFeeCents
    );
  });

  it("applies 10% Host Listing Boost & 10% ad discount and Host AI access for Host Plus", () => {
    const result = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: future,
        guestPlusExpiresAt: null,
        hostPlusExpiresAt: future,
      },
      now
    );

    assert.equal(result.hasGuestPlus, false);
    assert.equal(result.hasHostPlus, true);
    assert.equal(result.hasGuestAiAccess, false);
    assert.equal(result.hasHostAiAccess, true);
    assert.equal(
      result.membershipDiscounts.featuredPropertyDiscountPercent,
      HOST_PLUS_FEATURED_BOOST_DISCOUNT_PERCENT
    );
    assert.equal(
      result.membershipDiscounts.adCampaignDiscountPercent,
      HOST_PLUS_AD_DISCOUNT_PERCENT
    );
    assert.equal(result.membershipDiscounts.bookingServiceFeeDiscountPercent, 0);

    const effective = computeEffectivePricing(BASE_PRICING, [result.membershipDiscounts]);
    assert.equal(effective.featuredPropertyMonthlyPriceCents, 1710); // $19.00 * 0.90 = $17.10
    assert.equal(effective.adHomeHeroDailyPriceCents, 1080);
    assert.equal(effective.bookingServiceFeeBasisPoints, 700); // unchanged
  });

  it("combines both Guest Plus and Host Plus benefits and lets higher admin discounts win", () => {
    const both = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: future,
        guestPlusExpiresAt: future,
        hostPlusExpiresAt: future,
      },
      now
    );

    assert.equal(both.hasGuestPlus, true);
    assert.equal(both.hasHostPlus, true);
    assert.equal(both.hasGuestAiAccess, true);
    assert.equal(both.hasHostAiAccess, true);

    const combined = combineDiscountRules([
      both.membershipDiscounts,
      {
        bookingServiceFeeDiscountPercent: 100, // Admin 100% fee waiver
        premiumMembershipDiscountPercent: 50,
        featuredPropertyDiscountPercent: 0,
        adCampaignDiscountPercent: 0,
      },
    ]);

    assert.equal(combined.bookingServiceFeeDiscountPercent, 100);
    assert.equal(combined.premiumMembershipDiscountPercent, 50);
    assert.equal(combined.featuredPropertyDiscountPercent, 10);
    assert.equal(combined.adCampaignDiscountPercent, 10);
  });

  it("treats expired plans as inactive and supports legacy PREMIUM fallback", () => {
    const expired = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: past,
        guestPlusExpiresAt: past,
        hostPlusExpiresAt: past,
      },
      now
    );
    assert.equal(expired.hasGuestPlus, false);
    assert.equal(expired.hasHostPlus, false);
    assert.equal(expired.hasAnyPlus, false);

    const legacy = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: future,
        guestPlusExpiresAt: null,
        guestPlusSubscriptionId: null,
        hostPlusExpiresAt: null,
        hostPlusSubscriptionId: null,
      },
      now
    );
    assert.equal(legacy.hasGuestPlus, true);
    assert.equal(legacy.hasHostPlus, true);
  });

  it("honors admin-configured discount percentages for each membership and each discount stream", () => {
    const customConfig = {
      guestPlusBookingFeeDiscountPercent: 35,
      guestPlusAdDiscountPercent: 15,
      guestPlusFeaturedDiscountPercent: 5,
      hostPlusBookingFeeDiscountPercent: 12,
      hostPlusFeaturedDiscountPercent: 25,
      hostPlusAdDiscountPercent: 0,
    };

    const guestOnly = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        guestPlusExpiresAt: future,
        hostPlusExpiresAt: null,
      },
      now,
      customConfig
    );
    assert.deepEqual(guestOnly.membershipDiscounts, {
      bookingServiceFeeDiscountPercent: 35,
      premiumMembershipDiscountPercent: 0,
      featuredPropertyDiscountPercent: 5,
      adCampaignDiscountPercent: 15,
    });

    const hostOnly = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        guestPlusExpiresAt: null,
        hostPlusExpiresAt: future,
      },
      now,
      customConfig
    );
    assert.deepEqual(hostOnly.membershipDiscounts, {
      bookingServiceFeeDiscountPercent: 12,
      premiumMembershipDiscountPercent: 0,
      featuredPropertyDiscountPercent: 25,
      adCampaignDiscountPercent: 0,
    });

    const effectiveHost = computeEffectivePricing(
      { ...BASE_PRICING, ...customConfig },
      [hostOnly.membershipDiscounts]
    );
    // 700 bps * 0.88 = 616 bps
    assert.equal(effectiveHost.bookingServiceFeeBasisPoints, 616);
    // $19.00 * 0.75 = $14.25
    assert.equal(effectiveHost.featuredPropertyMonthlyPriceCents, 1425);
    // 0% ad discount -> full $12.00/day
    assert.equal(effectiveHost.adHomeHeroDailyPriceCents, 1200);
    // Exposes configured membership percentages on effective pricing
    assert.equal(effectiveHost.guestPlusBookingFeeDiscountPercent, 35);
    assert.equal(effectiveHost.hostPlusFeaturedDiscountPercent, 25);
  });

  it("keeps Ad-Free Browsing strictly separate from Guest Plus and Host Plus", () => {
    const plusWithoutAdFree = evaluateUserMemberships(
      {
        tier: "PREMIUM",
        premiumExpiresAt: future,
        guestPlusExpiresAt: future,
        hostPlusExpiresAt: future,
        adFreeExpiresAt: null,
      },
      now
    );
    assert.equal(plusWithoutAdFree.hasGuestPlus, true);
    assert.equal(plusWithoutAdFree.hasHostPlus, true);
    assert.equal(plusWithoutAdFree.hasAdFree, false);

    const adFreeOnly = evaluateUserMemberships(
      {
        tier: "FREE",
        premiumExpiresAt: null,
        guestPlusExpiresAt: null,
        hostPlusExpiresAt: null,
        adFreeExpiresAt: future,
      },
      now
    );
    assert.equal(adFreeOnly.hasAdFree, true);
    assert.equal(adFreeOnly.hasGuestPlus, false);
    assert.equal(adFreeOnly.hasHostPlus, false);
    assert.equal(adFreeOnly.hasGuestAiAccess, false);
    assert.equal(adFreeOnly.hasHostAiAccess, false);
    assert.equal(adFreeOnly.hasAnyPlus, false);
    assert.equal(adFreeOnly.hasAnySubscription, true);
    assert.deepEqual(adFreeOnly.membershipDiscounts, {
      bookingServiceFeeDiscountPercent: 0,
      premiumMembershipDiscountPercent: 0,
      featuredPropertyDiscountPercent: 0,
      adCampaignDiscountPercent: 0,
    });

    const effective = computeEffectivePricing(
      { ...BASE_PRICING, adFreeMonthlyPriceCents: 299, adFreeAnnualPriceCents: 2499 },
      []
    );
    assert.equal(effective.adFreeMonthlyPriceCents, 299);
    assert.equal(effective.adFreeAnnualPriceCents, 2499);
  });
});
