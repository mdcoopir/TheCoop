import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyPercentDiscount,
  combineDiscountRules,
  computeEffectivePricing,
  type BasePlatformPricing,
} from "../src/services/user-pricing.service.js";
import { calculateBookingPricing } from "../src/services/bookings.service.js";

const LAUNCH_BASE_PRICING: BasePlatformPricing = {
  bookingServiceFeeBasisPoints: 700,
  premiumMonthlyPriceCents: 499,
  premiumAnnualPriceCents: 4900,
  adHomeHeroDailyPriceCents: 1200,
  adSearchTopDailyPriceCents: 700,
  adListingSidebarDailyPriceCents: 400,
  featuredPropertyMonthlyPriceCents: 1900,
};

describe("user-pricing.service (0-100% fee discounts & group rules)", () => {
  it("applies percentage discounts accurately and treats 100% as a full fee removal", () => {
    assert.equal(applyPercentDiscount(700, 0), 700);
    assert.equal(applyPercentDiscount(700, 50), 350);
    assert.equal(applyPercentDiscount(1900, 25), 1425);
    assert.equal(applyPercentDiscount(1900, 100), 0);
    assert.equal(applyPercentDiscount(499, 100), 0);
  });

  it("takes the highest discount per fee stream across individual and group rules", () => {
    const combined = combineDiscountRules([
      {
        bookingServiceFeeDiscountPercent: 50,
        premiumMembershipDiscountPercent: 0,
        featuredPropertyDiscountPercent: 25,
        adCampaignDiscountPercent: 10,
      },
      {
        bookingServiceFeeDiscountPercent: 20,
        premiumMembershipDiscountPercent: 100,
        featuredPropertyDiscountPercent: 50,
        adCampaignDiscountPercent: 75,
      },
    ]);

    assert.deepEqual(combined, {
      bookingServiceFeeDiscountPercent: 50,
      premiumMembershipDiscountPercent: 100,
      featuredPropertyDiscountPercent: 50,
      adCampaignDiscountPercent: 75,
    });
  });

  it("removes all platform fees at 100% discount while preserving 100% of host rental fees", () => {
    const effective = computeEffectivePricing(LAUNCH_BASE_PRICING, [
      {
        bookingServiceFeeDiscountPercent: 100,
        premiumMembershipDiscountPercent: 100,
        featuredPropertyDiscountPercent: 100,
        adCampaignDiscountPercent: 100,
      },
    ]);

    assert.equal(effective.bookingServiceFeeBasisPoints, 0);
    assert.equal(effective.premiumMonthlyPriceCents, 0);
    assert.equal(effective.premiumAnnualPriceCents, 0);
    assert.equal(effective.featuredPropertyMonthlyPriceCents, 0);
    assert.equal(effective.adHomeHeroDailyPriceCents, 0);
    assert.equal(effective.adSearchTopDailyPriceCents, 0);
    assert.equal(effective.adListingSidebarDailyPriceCents, 0);

    // Host nightly rate ($250 x 3 = $750) + host cleaning fee ($95) remain untouched ($845)
    const booking = calculateBookingPricing({
      checkIn: "2027-01-10",
      checkOut: "2027-01-13",
      baseNightlyRateCents: 25_000,
      cleaningFeeCents: 9_500,
      serviceFeeBasisPoints: effective.bookingServiceFeeBasisPoints,
    });
    assert.equal(booking.subtotalCents, 75_000);
    assert.equal(booking.serviceFeeCents, 0);
    assert.equal(booking.totalAmountCents, 84_500);
  });
});
