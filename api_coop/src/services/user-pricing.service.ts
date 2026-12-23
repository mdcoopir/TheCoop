import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { userFeeDiscounts, userGroupMembers, userGroups } from "../db/schema.js";
import {
  evaluateUserMemberships,
  resolveMembershipDiscountConfig,
  type MembershipDiscountConfig,
  type MembershipUserLike,
  type ResolvedMembershipDiscountConfig,
} from "./memberships.service.js";

export interface BasePlatformPricing extends MembershipDiscountConfig {
  bookingServiceFeeBasisPoints: number;
  premiumMonthlyPriceCents: number;
  premiumAnnualPriceCents: number;
  hostPlusMonthlyPriceCents?: number | undefined;
  hostPlusAnnualPriceCents?: number | undefined;
  adFreeMonthlyPriceCents?: number | undefined;
  adFreeAnnualPriceCents?: number | undefined;
  adHomeHeroDailyPriceCents: number;
  adSearchTopDailyPriceCents: number;
  adListingSidebarDailyPriceCents: number;
  featuredPropertyMonthlyPriceCents: number;
}

export interface DiscountRulePercentages {
  bookingServiceFeeDiscountPercent: number;
  premiumMembershipDiscountPercent: number;
  featuredPropertyDiscountPercent: number;
  adCampaignDiscountPercent: number;
}

export interface EffectivePlatformPricing
  extends Omit<BasePlatformPricing, keyof ResolvedMembershipDiscountConfig>,
    ResolvedMembershipDiscountConfig {
  hostPlusMonthlyPriceCents: number;
  hostPlusAnnualPriceCents: number;
  adFreeMonthlyPriceCents: number;
  adFreeAnnualPriceCents: number;
  appliedDiscounts: DiscountRulePercentages;
}

export const ZERO_DISCOUNTS: DiscountRulePercentages = {
  bookingServiceFeeDiscountPercent: 0,
  premiumMembershipDiscountPercent: 0,
  featuredPropertyDiscountPercent: 0,
  adCampaignDiscountPercent: 0,
};

function clampPercent(value: number | null | undefined): number {
  if (typeof value !== "number" || Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function normalizeDiscountEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function applyPercentDiscount(amount: number, discountPercent: number): number {
  const pct = clampPercent(discountPercent);
  if (pct <= 0) return amount;
  if (pct >= 100) return 0;
  return Math.max(0, Math.round((amount * (100 - pct)) / 100));
}

/**
 * Combines membership perks (Guest Plus / Host Plus), a user's direct email
 * discount rule, and all admin-configured user groups they belong to by taking
 * the highest (best) discount percentage per platform fee stream.
 * Host rental charges are never part of this calculation.
 */
export function combineDiscountRules(
  rules: DiscountRulePercentages[]
): DiscountRulePercentages {
  return rules.reduce<DiscountRulePercentages>(
    (acc, rule) => ({
      bookingServiceFeeDiscountPercent: Math.max(
        acc.bookingServiceFeeDiscountPercent,
        clampPercent(rule.bookingServiceFeeDiscountPercent)
      ),
      premiumMembershipDiscountPercent: Math.max(
        acc.premiumMembershipDiscountPercent,
        clampPercent(rule.premiumMembershipDiscountPercent)
      ),
      featuredPropertyDiscountPercent: Math.max(
        acc.featuredPropertyDiscountPercent,
        clampPercent(rule.featuredPropertyDiscountPercent)
      ),
      adCampaignDiscountPercent: Math.max(
        acc.adCampaignDiscountPercent,
        clampPercent(rule.adCampaignDiscountPercent)
      ),
    }),
    { ...ZERO_DISCOUNTS }
  );
}

export function computeEffectivePricing(
  base: BasePlatformPricing,
  rules: DiscountRulePercentages[]
): EffectivePlatformPricing {
  const applied = combineDiscountRules(rules);
  const membershipDiscountCfg = resolveMembershipDiscountConfig(base);
  const baseHostPlusMonthly = base.hostPlusMonthlyPriceCents ?? 999;
  const baseHostPlusAnnual = base.hostPlusAnnualPriceCents ?? 9900;
  const baseAdFreeMonthly = base.adFreeMonthlyPriceCents ?? 299;
  const baseAdFreeAnnual = base.adFreeAnnualPriceCents ?? 2499;

  return {
    bookingServiceFeeBasisPoints: applyPercentDiscount(
      base.bookingServiceFeeBasisPoints,
      applied.bookingServiceFeeDiscountPercent
    ),
    premiumMonthlyPriceCents: applyPercentDiscount(
      base.premiumMonthlyPriceCents,
      applied.premiumMembershipDiscountPercent
    ),
    premiumAnnualPriceCents: applyPercentDiscount(
      base.premiumAnnualPriceCents,
      applied.premiumMembershipDiscountPercent
    ),
    hostPlusMonthlyPriceCents: applyPercentDiscount(
      baseHostPlusMonthly,
      applied.premiumMembershipDiscountPercent
    ),
    hostPlusAnnualPriceCents: applyPercentDiscount(
      baseHostPlusAnnual,
      applied.premiumMembershipDiscountPercent
    ),
    adFreeMonthlyPriceCents: applyPercentDiscount(
      baseAdFreeMonthly,
      applied.premiumMembershipDiscountPercent
    ),
    adFreeAnnualPriceCents: applyPercentDiscount(
      baseAdFreeAnnual,
      applied.premiumMembershipDiscountPercent
    ),
    featuredPropertyMonthlyPriceCents: applyPercentDiscount(
      base.featuredPropertyMonthlyPriceCents,
      applied.featuredPropertyDiscountPercent
    ),
    adHomeHeroDailyPriceCents: applyPercentDiscount(
      base.adHomeHeroDailyPriceCents,
      applied.adCampaignDiscountPercent
    ),
    adSearchTopDailyPriceCents: applyPercentDiscount(
      base.adSearchTopDailyPriceCents,
      applied.adCampaignDiscountPercent
    ),
    adListingSidebarDailyPriceCents: applyPercentDiscount(
      base.adListingSidebarDailyPriceCents,
      applied.adCampaignDiscountPercent
    ),
    ...membershipDiscountCfg,
    appliedDiscounts: applied,
  };
}

/**
 * Fetches all direct-email, group-based, and active Plus membership discount
 * rules for a user and computes their effective platform pricing without
 * exposing any admin group names or notes.
 */
export async function resolveEffectivePricingForEmail(
  base: BasePlatformPricing,
  email: string | null | undefined,
  dbClient: Pick<typeof db, "select"> = db,
  membershipUser?: MembershipUserLike | null
): Promise<EffectivePlatformPricing> {
  const membershipRules = membershipUser
    ? [evaluateUserMemberships(membershipUser, new Date(), base).membershipDiscounts]
    : [];

  if (!email || !email.trim()) {
    return computeEffectivePricing(base, membershipRules);
  }
  const normalized = normalizeDiscountEmail(email);

  try {
    const [directRows, groupRows] = await Promise.all([
      dbClient
        .select({
          bookingServiceFeeDiscountPercent: userFeeDiscounts.bookingServiceFeeDiscountPercent,
          premiumMembershipDiscountPercent: userFeeDiscounts.premiumMembershipDiscountPercent,
          featuredPropertyDiscountPercent: userFeeDiscounts.featuredPropertyDiscountPercent,
          adCampaignDiscountPercent: userFeeDiscounts.adCampaignDiscountPercent,
        })
        .from(userFeeDiscounts)
        .where(sql`lower(${userFeeDiscounts.email}) = ${normalized}`),
      dbClient
        .select({
          bookingServiceFeeDiscountPercent: userGroups.bookingServiceFeeDiscountPercent,
          premiumMembershipDiscountPercent: userGroups.premiumMembershipDiscountPercent,
          featuredPropertyDiscountPercent: userGroups.featuredPropertyDiscountPercent,
          adCampaignDiscountPercent: userGroups.adCampaignDiscountPercent,
        })
        .from(userGroupMembers)
        .innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
        .where(sql`lower(${userGroupMembers.email}) = ${normalized}`),
    ]);

    return computeEffectivePricing(base, [...membershipRules, ...directRows, ...groupRows]);
  } catch (err) {
    // If migrations have not yet been applied in a brand-new environment, degrade gracefully
    const code = (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === "42P01") {
      return computeEffectivePricing(base, membershipRules);
    }
    throw err;
  }
}
