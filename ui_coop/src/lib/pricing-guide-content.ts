import type {
  AiPricingProfile,
  AiPropertyPricingEstimate,
  PricingStrategyType,
} from "./pricing-strategies";

export interface GuidedTextBlock {
  summary: string;
  moreDetails: string;
}

export interface PricingGuideFieldInfo {
  id: string;
  title: string;
  section: "CORE" | "STRATEGY" | "AI_CORE" | "AI_ADVANCED";
  optional?: boolean;
  whatItIs: GuidedTextBlock;
  howItIsUsed: GuidedTextBlock;
  aiRecommendedLabel: string;
  whyAiRecommended: GuidedTextBlock;
  whenToUseOther: GuidedTextBlock;
}

export interface PricingGuideContext {
  city: string;
  stateProvince: string;
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  baseRateDollars: number;
  strategy: PricingStrategyType;
  profile: AiPricingProfile;
  estimate: AiPropertyPricingEstimate | null;
  isHostPlus: boolean;
}

function fmtDollars(centsOrDollars: number, isCents = false): string {
  const dollars = isCents ? Math.round(centsOrDollars / 100) : Math.round(centsOrDollars);
  return `$${dollars.toLocaleString("en-US")}`;
}

export function getRecommendedBaseDollars(ctx: PricingGuideContext): number {
  if (ctx.estimate) return Math.round(ctx.estimate.aiSuggestedNightlyRateCents / 100);
  const typeBase: Record<string, number> = {
    villa: 185,
    entire_home: 120,
    cabin: 115,
    condo: 95,
    private_room: 65,
  };
  const base = (typeBase[ctx.propertyType] ?? 120) + Math.max(0, ctx.bedrooms - 1) * 30;
  return Math.max(50, Math.round(base / 5) * 5);
}

export function getRecommendedCleaningDollars(ctx: PricingGuideContext): number {
  if (typeof ctx.estimate?.recommendedCleaningFeeCents === "number") {
    return Math.round(ctx.estimate.recommendedCleaningFeeCents / 100);
  }
  const base = ctx.propertyType === "condo" ? 85 : ctx.propertyType === "villa" ? 145 : 110;
  return Math.round((base + Math.max(0, ctx.bedrooms - 1) * 35) / 5) * 5;
}

export function getRecommendedDepositDollars(ctx: PricingGuideContext): number {
  if (typeof ctx.estimate?.recommendedSecurityDepositCents === "number") {
    return Math.round(ctx.estimate.recommendedSecurityDepositCents / 100);
  }
  const base = ctx.baseRateDollars || getRecommendedBaseDollars(ctx);
  return Math.max(150, Math.round((base * 1.5) / 50) * 50);
}

export function getRecommendedMinFloorDollars(ctx: PricingGuideContext): number {
  if (ctx.estimate?.recommendedMinRateCents) {
    return Math.round(ctx.estimate.recommendedMinRateCents / 100);
  }
  const base = ctx.baseRateDollars || getRecommendedBaseDollars(ctx);
  return Math.max(35, Math.round((base * 0.7) / 5) * 5);
}

export function getRecommendedMaxCeilingDollars(ctx: PricingGuideContext): number {
  const base = ctx.baseRateDollars || getRecommendedBaseDollars(ctx);
  return Math.max(base * 2, Math.round((base * 2.5) / 10) * 10);
}

export function getRecommendedWeekendDollars(ctx: PricingGuideContext): number {
  if (ctx.estimate?.recommendedWeekendNightlyRateCents) {
    return Math.round(ctx.estimate.recommendedWeekendNightlyRateCents / 100);
  }
  const base = ctx.baseRateDollars || getRecommendedBaseDollars(ctx);
  return Math.round((base * 1.18) / 5) * 5;
}

export function getRecommendedMinNights(ctx: PricingGuideContext): number {
  if (ctx.estimate?.recommendedMinNights) return ctx.estimate.recommendedMinNights;
  return ctx.profile.stayMix === "MID_TERM" ? 7 : 2;
}

export function getRecommendedMaxNights(ctx: PricingGuideContext): number {
  if (ctx.estimate?.recommendedMaxNights) return ctx.estimate.recommendedMaxNights;
  return ctx.profile.stayMix === "MID_TERM" ? 90 : 30;
}

export function getRecommendedWeeklyDiscount(ctx: PricingGuideContext): number {
  if (typeof ctx.estimate?.recommendedWeeklyDiscountPercent === "number") {
    return ctx.estimate.recommendedWeeklyDiscountPercent;
  }
  return ctx.profile.stayMix === "MID_TERM" ? 15 : 10;
}

export function getRecommendedMonthlyDiscount(ctx: PricingGuideContext): number {
  if (typeof ctx.estimate?.recommendedMonthlyDiscountPercent === "number") {
    return ctx.estimate.recommendedMonthlyDiscountPercent;
  }
  return ctx.profile.stayMix === "MID_TERM" ? 30 : 20;
}

/**
 * Returns the complete 5-part guided explanation (What, How, AI Recommendation, Why, When to change)
 * with concise summaries + expandable "More details" for every value in Section 4.
 */
export function getPricingGuideFieldInfo(
  fieldId: string,
  ctx: PricingGuideContext
): PricingGuideFieldInfo {
  const loc =
    ctx.city && ctx.stateProvince
      ? `${ctx.city}, ${ctx.stateProvince}`
      : ctx.city || ctx.stateProvince || "your local market";
  const recBase = getRecommendedBaseDollars(ctx);
  const recCleaning = getRecommendedCleaningDollars(ctx);
  const recDeposit = getRecommendedDepositDollars(ctx);
  const recFloor = getRecommendedMinFloorDollars(ctx);
  const recCeiling = getRecommendedMaxCeilingDollars(ctx);
  const recWeekend = getRecommendedWeekendDollars(ctx);
  const recMinNights = getRecommendedMinNights(ctx);
  const recMaxNights = getRecommendedMaxNights(ctx);
  const recWeekly = getRecommendedWeeklyDiscount(ctx);
  const recMonthly = getRecommendedMonthlyDiscount(ctx);
  const effectiveBase = ctx.baseRateDollars > 0 ? ctx.baseRateDollars : recBase;

  const catalog: Record<string, PricingGuideFieldInfo> = {
    baseRate: {
      id: "baseRate",
      title: "Base Nightly Rate ($)",
      section: "CORE",
      whatItIs: {
        summary: "Your standard year-round anchor price for one typical midweek night.",
        moreDetails:
          "Think of your Base Nightly Rate as the center of gravity for your entire calendar. On Steady Flat Rate it is charged every night; on dynamic strategies (including AI Smart Pricing), every seasonal curve, weekend uplift, and discount scales up or down from this anchor.",
      },
      howItIsUsed: {
        summary:
          "Displayed in search cards and used as the starting anchor for every booking quote and dynamic multiplier.",
        moreDetails:
          "When guests search dates, the checkout engine starts with your Base Nightly Rate, then layers any active weekend rate, seasonal window, length-of-stay discount, or AI lead-time/demand multipliers before adding your Cleaning Fee and taxes.",
      },
      aiRecommendedLabel: `${fmtDollars(recBase)}/night${
        ctx.estimate?.webGrounded ? " (Live Web Comps)" : ""
      }`,
      whyAiRecommended: {
        summary:
          ctx.estimate?.rationale ||
          `Calibrated for a ${ctx.bedrooms}BR ${ctx.propertyType.replace(/_/g, " ")} in ${loc} targeting balanced RevPAR (occupancy × nightly rate).`,
        moreDetails: ctx.estimate
          ? `AI analyzed live comparable rentals in ${loc}${
              ctx.estimate.marketAdrCents
                ? ` (local Market ADR ~${fmtDollars(ctx.estimate.marketAdrCents, true)}/night`
                : ""
            }${
              ctx.estimate.estimatedOccupancyPercent
                ? `, ~${ctx.estimate.estimatedOccupancyPercent}% est. occupancy)`
                : ctx.estimate.marketAdrCents
                  ? ")"
                  : ""
            }. You can also pick Conservative (${fmtDollars(
              ctx.estimate.positioningTiers?.conservativeRateCents ?? recBase * 84,
              true
            )}) for faster fill or Premium (${fmtDollars(
              ctx.estimate.positioningTiers?.premiumRateCents ?? recBase * 116,
              true
            )}) for higher margin.`
          : "Click 'Load Live AI Recommendations' above to pull live local Google Search comps, positioning tiers, and market occupancy for your exact street address.",
      },
      whenToUseOther: {
        summary:
          "Go 10–15% lower if your listing is brand new with 0 reviews; go 10–20% higher if you have rare luxury perks or prefer fewer turnovers.",
        moreDetails:
          "New listings without reviews often convert 2× faster when priced near the Conservative tier for the first 3–5 stays. Conversely, if your property has standout finishes (e.g., private heated pool, ski-in/ski-out, designer remodel) and you prioritize fewer turnovers over max occupancy, anchor closer to the Premium tier.",
      },
    },

    cleaningFee: {
      id: "cleaningFee",
      title: "Cleaning Fee ($)",
      section: "CORE",
      whatItIs: {
        summary: "A one-time flat turnover fee charged per reservation to cover professional cleaning and linens.",
        moreDetails:
          "Unlike your nightly rate, the Cleaning Fee is charged once per stay regardless of whether the guest books 2 nights or 14 nights. It offsets your housekeeping, laundry, restocking consumables, and turnover inspection costs.",
      },
      howItIsUsed: {
        summary:
          "Added once to each booking subtotal at checkout and included in your net host payout.",
        moreDetails:
          "Guests see the Cleaning Fee itemized transparently in the price breakdown before paying. Note that a high Cleaning Fee makes 1–2 night stays look much more expensive per night while rewarding longer stays with a lower average nightly total.",
      },
      aiRecommendedLabel: `${fmtDollars(recCleaning)} per stay`,
      whyAiRecommended: {
        summary: `Matches typical turnover cleaning rates for a ${ctx.bedrooms}BR / ${ctx.bathrooms}BA ${ctx.propertyType.replace(/_/g, " ")} in ${loc}.`,
        moreDetails:
          "Professional STR cleaners price by bedroom/bathroom count, laundry load, and local labor rates. Setting your fee near your actual cleaner invoice keeps your nightly rate competitive in search results while protecting your margin on short stays.",
      },
      whenToUseOther: {
        summary:
          "Lower it (or set $0) if you clean yourself or want to boost short-stay bookings; raise it only to match actual cleaner invoices.",
        moreDetails:
          "If your actual cleaning crew charges $175, set $150–$175 so you aren't losing money on 2-night stays. If you do your own turnovers or want maximum conversion on weekend trips, absorbing part of the cleaning cost into your nightly rate reduces guest sticker shock.",
      },
    },

    securityDeposit: {
      id: "securityDeposit",
      title: "Security Deposit ($)",
      section: "CORE",
      whatItIs: {
        summary: "A refundable damage-protection amount disclosed to guests and handled separately from rent.",
        moreDetails:
          "Security Deposits deter careless behavior and establish the maximum amount you may claim if a guest causes verifiable property damage beyond normal wear and tear.",
      },
      howItIsUsed: {
        summary:
          "Shown on your listing rules and booking terms (not added as non-refundable rent revenue).",
        moreDetails:
          "Guests are informed of the deposit amount prior to checkout so expectations are clear. It is kept separate from accommodation revenue and taxes in your financial statements.",
      },
      aiRecommendedLabel: `${fmtDollars(recDeposit)} refundable`,
      whyAiRecommended: {
        summary: `Scaled to ~1.5× your nightly rate (${fmtDollars(effectiveBase)}) to deter damage without scaring away bookings.`,
        moreDetails:
          "Industry benchmarks place midscale condos around $150–$300, entire homes around $250–$500, and luxury or private-pool properties around $500–$1,000. This balances meaningful protection against guest booking friction.",
      },
      whenToUseOther: {
        summary:
          "Set $0–$150 for budget/high-velocity stays or if you carry separate STR damage insurance; set $500+ for luxury furnishings, pools, or large groups.",
        moreDetails:
          "Very high deposits on modest listings can lower checkout conversion. However, properties hosting 8+ guests, pets, hot tubs, or high-end furnishings benefit from a $500–$1,000 deposit.",
      },
    },

    pricingStrategy: {
      id: "pricingStrategy",
      title: "Pricing Strategy",
      section: "STRATEGY",
      whatItIs: {
        summary: "The overarching pricing engine mode that controls whether rates stay flat or adapt to weekends, seasons, stays, and AI demand.",
        moreDetails:
          "You can choose simple manual rules (Steady Flat Rate, Weekend Premium, Seasonal Windows, Stay Discounts, Full Dynamic) or activate the Host Plus AI Smart Pricing Agent (Beta) for fully automated market-driven pricing.",
      },
      howItIsUsed: {
        summary:
          "Determines which rate modifiers (weekends, seasons, length-of-stay discounts, AI pacing/lead-time) run when quoting every booking.",
        moreDetails:
          "Every booking quote evaluates your chosen strategy strictly—for example, Steady Flat Rate ignores weekend/seasonal fields, whereas AI Smart Pricing layers metro seasonality, day-of-week demand, holidays, lead-time curves, and pacing inside your Floor & Ceiling.",
      },
      aiRecommendedLabel:
        "OwnerRez / PriceLabs Sync (if you use them) or Steady Flat Rate / Optional AI Starter Pricing",
      whyAiRecommended: {
        summary:
          "If you already use PriceLabs or OwnerRez, connect them under Host Dashboard → PMS & Pricing Integrations so they stay your single source of truth. Otherwise, our built-in starter options help solo hosts price competitively.",
        moreDetails:
          "Vacation Marketplace is built to work seamlessly alongside OwnerRez and PriceLabs rather than forcing you to rebuild your pricing setup. For solo hosts without external pricing software, optional built-in weekend, seasonal, or AI starter pricing covers the essentials.",
      },
      whenToUseOther: {
        summary:
          "Choose Steady Flat Rate or Weekly/Monthly Discounts if you prefer total predictability or host mostly 30+ night corporate/mid-term stays.",
        moreDetails:
          "Hosts who rent primarily to traveling nurses, corporate relocations, or snowbirds often prefer Length-of-Stay Discounts or Steady Flat Rate. Hosts who already know exact holiday rates they want to lock manually can use Full Dynamic Strategy.",
      },
    },

    minNights: {
      id: "minNights",
      title: "Minimum Stay (nights)",
      section: "STRATEGY",
      whatItIs: {
        summary: "The shortest reservation length a guest is allowed to book by default.",
        moreDetails:
          "Setting a minimum stay controls turnover frequency, protects weekend nights from single-night fragmentation, and enforces any HOA or municipal STR night minimums.",
      },
      howItIsUsed: {
        summary:
          "Blocks guests from checking out with fewer nights unless relaxed by a specific seasonal override or AI Orphan-Gap / Dynamic Min-Stay rule.",
        moreDetails:
          "During availability search and checkout, stays shorter than Minimum Stay are rejected. Note that under AI Smart Pricing, Auto-Fill Orphan Gaps or Dynamic Min-Stay can selectively allow 1-night bookings on trapped gaps or last-minute dates.",
      },
      aiRecommendedLabel: `${recMinNights} nights`,
      whyAiRecommended: {
        summary: `${recMinNights} nights balances high booking conversion with fewer cleanings and protects Friday–Saturday weekends from getting split.`,
        moreDetails:
          "A 1-night minimum maximizes raw bookings but triples turnover labor and can let a Saturday-only booking block a full Fri–Sun weekend. A 2-night minimum is the proven sweet spot for most leisure markets.",
      },
      whenToUseOther: {
        summary:
          "Use 1 night for urban/highway stopover markets; use 3–7+ nights for peak resort weeks, large homes, or HOA/city rules.",
        moreDetails:
          "Always verify local zoning and HOA bylaws first (many resorts/cities require 3, 7, or 30+ night minimums). Large 4+ bedroom homes also often use 3-night minimums to reduce party risk and cleaning fatigue.",
      },
    },

    maxNights: {
      id: "maxNights",
      title: "Maximum Stay (nights)",
      section: "STRATEGY",
      whatItIs: {
        summary: "The longest continuous reservation a guest can book online.",
        moreDetails:
          "Maximum Stay caps reservation length to prevent accidental tenant-rights exposure in states/cities where stays of 28–30+ days trigger long-term residential tenancy laws.",
      },
      howItIsUsed: {
        summary:
          "Prevents guests from booking date ranges exceeding this number of nights.",
        moreDetails:
          "Checked automatically at checkout. If you want to attract snowbirds or remote workers for 1–3 month stays, you can raise this to 60–90+ nights.",
      },
      aiRecommendedLabel: `${recMaxNights} nights`,
      whyAiRecommended: {
        summary: `${recMaxNights} nights lets you capture profitable 1–4 week stays while staying inside standard short-term rental boundaries.`,
        moreDetails:
          "Many U.S. jurisdictions define short-term rentals as stays under 30 consecutive nights (and stays of 28–30+ nights can become exempt from occupancy tax or trigger tenant eviction rules—check your state law).",
      },
      whenToUseOther: {
        summary:
          "Lower to 14–27 nights if your state grants tenant rights at 28–30 days; raise to 60–180 nights for mid-term / snowbird rentals.",
        moreDetails:
          "In strict tenant-protection states (e.g., CA, NY), many hosts cap online bookings at 27–29 nights unless they use a separate mid-term lease agreement.",
      },
    },

    weekendRate: {
      id: "weekendRate",
      title: "Weekend Nightly Rate ($)",
      section: "STRATEGY",
      whatItIs: {
        summary: "A dedicated higher nightly rate charged on high-demand weekend nights (typically Friday & Saturday).",
        moreDetails:
          "Leisure travelers overwhelmingly book Friday and Saturday nights. Charging a weekend rate lets you keep Sunday–Thursday competitively priced to attract midweek bookings without discounting your peak nights.",
      },
      howItIsUsed: {
        summary:
          "Replaces your Base Nightly Rate on every night matching your selected Weekend Days (unless overridden by a seasonal date window).",
        moreDetails:
          "For a Thu–Sun stay, Thursday uses your Base Nightly Rate while Friday and Saturday use your Weekend Nightly Rate. Under AI Smart Pricing, this is hidden because AI dynamically varies all 7 days of the week.",
      },
      aiRecommendedLabel: `${fmtDollars(recWeekend)}/night`,
      whyAiRecommended: {
        summary: `Reflects typical Fri–Sat demand uplift (~${Math.round(
          ((recWeekend / Math.max(1, effectiveBase)) - 1) * 100
        )}%) above your base rate in ${loc}.`,
        moreDetails:
          "Drive-to weekend destinations (lakes, cabins, Branson) typically sustain +15% to +25% weekend premiums, whereas 7-day flight/resort destinations (Disney/Orlando, Hawaii) usually see +8% to +14% spreads.",
      },
      whenToUseOther: {
        summary:
          "Keep closer to Base Rate in business-travel cities (where Tue–Thu are busiest) or push +25–35% higher in drive-to cabin/lake markets.",
        moreDetails:
          "If your Fri–Sat nights book out 60+ days ahead while weekdays sit empty, widen the gap between Base and Weekend Rate.",
      },
    },

    weekendDays: {
      id: "weekendDays",
      title: "Weekend Days",
      section: "STRATEGY",
      whatItIs: {
        summary: "Selects which nights of the week receive your Weekend Nightly Rate.",
        moreDetails:
          "By default, vacation rentals define weekend nights as Friday night and Saturday night (guests checking in Friday and checking out Sunday).",
      },
      howItIsUsed: {
        summary:
          "For each night of a guest's stay, if that night's weekday is selected here, your Weekend Nightly Rate applies.",
        moreDetails:
          "Note that Sunday night is usually a weekday travel night (guests driving home Sunday afternoon), so it is typically excluded unless you are in a holiday-heavy destination.",
      },
      aiRecommendedLabel: "Fri & Sat",
      whyAiRecommended: {
        summary: "Friday and Saturday nights represent peak leisure check-in demand in nearly all U.S. vacation markets.",
        moreDetails:
          "Including Thursday or Sunday too early can accidentally suppress 3-night Thu–Sun or Fri–Mon bookings unless local demand supports it.",
      },
      whenToUseOther: {
        summary:
          "Add Thursday if your market gets heavy 3-day weekend trips; use Tue–Thu instead if your guests are mostly weekday business travelers.",
        moreDetails:
          "Resort towns with frequent 3-night Thursday arrivals sometimes add Thu; convention/business hubs sometimes treat Tue–Wed as their highest-rate nights.",
      },
    },

    weeklyDiscount: {
      id: "weeklyDiscount",
      title: "Weekly Discount (7+ nights, %)",
      section: "STRATEGY",
      whatItIs: {
        summary: "An automatic percentage discount off the accommodation subtotal for stays of 7 to 27 nights.",
        moreDetails:
          "Weekly discounts incentivize guests to extend a 4–5 night stay into a full 7-night week, eliminating empty midweek gap nights and cutting your cleaning/turnover workload.",
      },
      howItIsUsed: {
        summary:
          "Automatically reduces the nightly accommodation subtotal by this % whenever a booking is 7+ nights (and under 28 nights).",
        moreDetails:
          "Applied after nightly rates are summed, before Cleaning Fee and service fees. Does not stack with Monthly Discount—stays of 28+ nights use the Monthly Discount instead.",
      },
      aiRecommendedLabel: `${recWeekly}% off`,
      whyAiRecommended: {
        summary: `${recWeekly}% is attractive enough to convert week-long family trips without unnecessarily discounting peak summer/holiday weeks.`,
        moreDetails:
          "A 7-night booking fills 5 slower weekday nights alongside 2 peak weekend nights. Offering 10–15% off typically produces higher net revenue than hoping those 5 weekdays book separately.",
      },
      whenToUseOther: {
        summary:
          "Set 0–5% during high-demand markets where 7-night stays already book at full price; use 15–20% in slower seasons or mid-term focus.",
        moreDetails:
          "If your property is in a beach/Disney resort where families already book full weeks at full rate, keep this modest (5–10%) so you don't give away unnecessary margin.",
      },
    },

    monthlyDiscount: {
      id: "monthlyDiscount",
      title: "Monthly Discount (28+ nights, %)",
      section: "STRATEGY",
      whatItIs: {
        summary: "An automatic percentage discount off the accommodation subtotal for extended stays of 28+ nights.",
        moreDetails:
          "Appeals to remote workers, snowbirds, traveling healthcare workers, and relocating families who expect rates closer to a furnished monthly rental than 30 individual hotel nights.",
      },
      howItIsUsed: {
        summary:
          "Automatically applies to bookings of 28 or more nights (replacing Weekly Discount) whenever your Maximum Stay allows 28+ nights.",
        moreDetails:
          "If your Maximum Stay is under 28 nights, this discount will never trigger. When enabled with 28+ Max Nights, it makes your listing competitive on extended-stay searches.",
      },
      aiRecommendedLabel: `${recMonthly}% off`,
      whyAiRecommended: {
        summary: `${recMonthly}% aligns with furnished mid-term expectations while giving you 100% occupancy and just one turnover for the entire month.`,
        moreDetails:
          "Even at 20–30% off nightly base, a 30-night stay at 100% occupancy often outperforms short-term stays at 55% occupancy once you factor in reduced vacancy and messaging overhead.",
      },
      whenToUseOther: {
        summary:
          "Set 0% if you don't want month-long guests blocking peak summer/holiday calendars; raise to 30–40% for winter off-season snowbirds.",
        moreDetails:
          "Be careful offering 35%+ monthly discounts if your Maximum Stay allows booking across peak July or Christmas weeks—use seasonal overrides or cap Max Stay if needed.",
      },
    },

    seasonalOverrides: {
      id: "seasonalOverrides",
      title: "Seasonal & Holiday Rate Windows",
      section: "STRATEGY",
      optional: true,
      whatItIs: {
        summary: "Custom date-range price rules for holidays, peak travel seasons, local events, or personal overrides.",
        moreDetails:
          "Lets you specify exact start/end dates with either a Fixed nightly rate or an AI-adjusted seasonal rate (± offset) plus an optional higher minimum stay.",
      },
      howItIsUsed: {
        summary:
          "Overrides your Base/Weekend rate on matching calendar dates; under AI Smart Pricing, AI automatically generates and refreshes local seasons while letting you pin optional manual overrides.",
        moreDetails:
          "Shorter holiday/event windows (like July 4th or Thanksgiving) automatically take priority over broader seasonal blocks, and explicit manual Fixed overrides always take top precedence.",
      },
      aiRecommendedLabel:
        ctx.strategy === "AI_DYNAMIC"
          ? "Auto-Managed by AI (Optional overrides)"
          : "Add Peak Summer, Thanksgiving & Winter Holidays",
      whyAiRecommended: {
        summary:
          ctx.strategy === "AI_DYNAMIC"
            ? "AI Smart Pricing already discovers local events, holidays, and 12-month seasonality automatically—you only need manual overrides for special personal rules."
            : "Major holiday weeks and peak seasons regularly book at 25–80% above your base rate; leaving them at base rate leaves major revenue behind.",
        moreDetails:
          "You can add the 3 one-click presets right here or customize exact local dates (Spring Break, local festivals, sports championships) anytime after listing.",
      },
      whenToUseOther: {
        summary:
          "Skip for now if you want to get listed fast (or are using AI Smart Pricing); add custom windows if you want guaranteed fixed prices on specific holidays.",
        moreDetails:
          "Manual Fixed overrides bypass dynamic discounts, which is great if you strictly refuse to discount Christmas Week or a major local event regardless of lead time.",
      },
    },

    aiOffset: {
      id: "aiOffset",
      title: "Your AI Price Offset (AI Price ± Amount)",
      section: "AI_CORE",
      whatItIs: {
        summary: "A persistent dollar (+$/-$) or percentage (+%/-%) nudge layered on top of every AI-generated rate.",
        moreDetails:
          "Gives you a simple master steering wheel over the AI engine—for example, '+$10' if you always want to test slightly higher rates, or '-5%' if you want to price slightly below market to win more bookings.",
      },
      howItIsUsed: {
        summary:
          "Applied directly to the AI market rate (and AI seasonal rates) before enforcing your Minimum Floor and Maximum Ceiling.",
        moreDetails:
          "Your offset stays locked even as the AI refreshes rates across seasons, so you never lose your personal pricing preference.",
      },
      aiRecommendedLabel: "$0 (Pure AI Market Rate)",
      whyAiRecommended: {
        summary:
          "Starting at $0 lets the AI's market comps, positioning tier, and occupancy pacing work cleanly without double-counting adjustments.",
        moreDetails:
          "Because you already select your Property Tier (Budget/Midscale/Upscale/Luxury) and Revenue Goal (Fill Calendar / Balanced / Protect Rate), $0 avoids accidentally stacking two adjustments in the same direction.",
      },
      whenToUseOther: {
        summary:
          "Use -5% to -10% to jumpstart bookings during a slow launch; use +5% to +15% if you're booking out far faster than expected.",
        moreDetails:
          "After 30 days live, check your RevPAR & Occupancy in Host Financials: if you're >85% booked months ahead, nudge +5–10%; if you're under 35% booked, nudge -5–10%.",
      },
    },

    aiMinFloor: {
      id: "aiMinFloor",
      title: "Minimum Acceptable Price Floor ($)",
      section: "AI_CORE",
      whatItIs: {
        summary: "Your hard safety floor—AI Smart Pricing will NEVER price any night below this dollar amount.",
        moreDetails:
          "This is your most important financial safeguard. Even during deep off-season lulls, last-minute discounts, or orphan-gap auto-fills, the engine strictly clamps rates at or above your Minimum Floor.",
      },
      howItIsUsed: {
        summary:
          "Required whenever AI Smart Pricing is enabled; enforced as a hard clamp at the final step of every nightly price calculation.",
        moreDetails:
          "If your dynamic rate calculates to $62 on a slow Tuesday in January and your Floor is $75, the guest is quoted $75. (For extra protection, the engine also never drops below 50% of base if unconfigured.)",
      },
      aiRecommendedLabel: `${fmtDollars(recFloor)}/night (~70% of base)`,
      whyAiRecommended: {
        summary: `At ~70% of your ${fmtDollars(effectiveBase)} base, ${fmtDollars(recFloor)} gives AI room to capture off-season & last-minute bookings while protecting your break-even costs.`,
        moreDetails:
          "Setting your floor too close to your base rate (e.g., 95% of base) prevents dynamic pricing from filling slow midweek or off-season nights. Roughly 65–75% of base is a proven industry sweet spot.",
      },
      whenToUseOther: {
        summary:
          "Raise it to your exact hard break-even (utilities + wear + minimum acceptable profit); lower it slightly if you'd rather earn something than leave a night empty.",
        moreDetails:
          "Calculate your variable cost per occupied night (utilities, consumables, wear, management fee) plus the minimum profit that makes a stay worth hosting—never set your floor below that number.",
      },
    },

    aiMaxCeiling: {
      id: "aiMaxCeiling",
      title: "Maximum Price Ceiling ($)",
      section: "AI_CORE",
      optional: true,
      whatItIs: {
        summary: "An upper price cap that prevents AI from ever pricing any night above your chosen maximum.",
        moreDetails:
          "Guards against runaway holiday/event surges, keeps pricing aligned with guest value expectations (protecting 5-star 'Value' review scores), and helps prevent accidental price-gouging during local emergencies.",
      },
      howItIsUsed: {
        summary:
          "Applied as a hard upper clamp on every AI-calculated night (if left blank, the engine still enforces a built-in 3× base sanity cap).",
        moreDetails:
          "For example, if July 4th + far-out demand calculates to $520 and your Max Ceiling is $450, the night is capped cleanly at $450.",
      },
      aiRecommendedLabel: `${fmtDollars(recCeiling)}/night (~2.5× base)`,
      whyAiRecommended: {
        summary: `2.5× your base (${fmtDollars(recCeiling)}) leaves full headroom for peak holidays like July 4th & Christmas while capping extreme spikes.`,
        moreDetails:
          "Major holidays and rare citywide events commonly command 1.8×–2.4× normal rates. Capping at ~2.5× lets you capture legitimate peak revenue without pricing yourself out of the market or triggering guest complaints.",
      },
      whenToUseOther: {
        summary:
          "Set lower (1.6×–2.0×) in price-sensitive markets or to protect 'Value' ratings; set higher (3×+) for Super Bowl / eclipse / mega-event cities.",
        moreDetails:
          "In states with strict emergency price-gouging laws (like Florida), keeping a sensible Max Ceiling is also good operational hygiene.",
      },
    },

    propertyTier: {
      id: "propertyTier",
      title: "Property Positioning Tier",
      section: "AI_CORE",
      whatItIs: {
        summary: "Tells the AI how your home's quality, finishes, and appeal compare to same-size neighboring rentals.",
        moreDetails:
          "Two 2-bedroom homes on the same street can legitimately rent for $130 vs. $210 depending on renovations, decor, views, and guest experience. Positioning Tier aligns AI to the right market percentile.",
      },
      howItIsUsed: {
        summary:
          "Targets the matching market percentile (Budget ~30th, Midscale ~50th, Upscale ~75th, Luxury ~85th+) when anchoring AI rates and comps.",
        moreDetails:
          "Used both inside the live Google Search comp prompt and inside our deterministic baseline math so AI never compares a freshly remodeled designer home against dated budget units.",
      },
      aiRecommendedLabel: "Midscale (50th percentile — or match your finishes)",
      whyAiRecommended: {
        summary:
          "Midscale anchors to the proven market median (~50th percentile) for balanced bookings until guest reviews confirm a higher tier.",
        moreDetails:
          "Most hosts slightly overestimate their tier initially. Starting honestly at Midscale (or Upscale if truly remodeled/resort-grade) keeps occupancy healthy right away.",
      },
      whenToUseOther: {
        summary:
          "Pick Budget for older/basic units; pick Upscale for newly renovated or standout-view homes; pick Luxury only for true top-10% showcase properties.",
        moreDetails:
          "Compare your listing photos objectively against the top 10 similar-bedroom listings in your ZIP code before choosing Upscale or Luxury.",
      },
    },

    pricingGoal: {
      id: "pricingGoal",
      title: "Main Pricing Goal",
      section: "AI_CORE",
      whatItIs: {
        summary: "Sets your revenue strategy bias between filling maximum nights vs. holding higher nightly rates.",
        moreDetails:
          "Controls your target occupancy, how aggressively AI discounts slow periods, and how boldly it marks up high-demand periods.",
      },
      howItIsUsed: {
        summary:
          "Adjusts your target occupancy benchmark for pacing (+10% for Fill Calendar, 0% for Balanced, -10% for Protect Rate) and scales seasonal swings.",
        moreDetails:
          "When your forward bookings fall behind your goal's target occupancy, AI gently lowers upcoming rates; when ahead, it nudges rates higher.",
      },
      aiRecommendedLabel: "Balanced Revenue (Optimize RevPAR)",
      whyAiRecommended: {
        summary:
          "Balanced Revenue maximizes total monthly income (Occupancy × Average Nightly Rate) rather than chasing cheap nights or leaving too many nights empty.",
        moreDetails:
          "Mathematically, maximum RevPAR rarely happens at 95% occupancy (too cheap) or 30% occupancy (too expensive)—it usually sits near 55–70% depending on your market.",
      },
      whenToUseOther: {
        summary:
          "Choose Fill My Calendar if you're launching a new listing or need steady cashflow; choose Protect My Rate if you live nearby/clean yourself and want fewer turnovers.",
        moreDetails:
          "Owners with high personal wear-and-tear sensitivity or luxury homes often prefer Protect My Rate so every stay yields a strong margin.",
      },
    },

    lastMinuteMode: {
      id: "lastMinuteMode",
      title: "Last-Minute Discounts (≤14 days)",
      section: "AI_CORE",
      whatItIs: {
        summary: "Controls how aggressively AI discounts unbooked nights arriving within the next 14 days.",
        moreDetails:
          "An unbooked night tonight earns $0 forever. Gradual last-minute discounts drop the price smoothly as check-in approaches to capture spontaneous travelers—never going below your Minimum Floor.",
      },
      howItIsUsed: {
        summary:
          "Applies a linear discount ramp inside the last 14 days (e.g., Gentle up to -10%, Market-Driven ~-15%, Aggressive up to -28%).",
        moreDetails:
          "The discount starts small at 14 days out and reaches its maximum on same-day / next-day nights, strictly respecting your Minimum Acceptable Price Floor.",
      },
      aiRecommendedLabel: "Market-Driven (~15% max)",
      whyAiRecommended: {
        summary:
          "Matches standard STR booking curves—strong enough to salvage empty upcoming weekends without training guests to wait for deep fire-sales.",
        moreDetails:
          "Drive-to and leisure markets see 20–35% of bookings occur within 14 days of arrival, so a gradual ~15% ramp captures real incremental revenue.",
      },
      whenToUseOther: {
        summary:
          "Pick Off/Gentle if last-minute bookings create party risk or cleaner scheduling headaches; pick Aggressive if you have flexible cleaners and want maximum fill.",
        moreDetails:
          "Luxury villas and large party-prone homes often choose Off or Gentle to attract planners rather than last-minute local bookings.",
      },
    },

    orphanGapMode: {
      id: "orphanGapMode",
      title: "Short Orphan Gaps (1–2 nights)",
      section: "AI_CORE",
      whatItIs: {
        summary: "Decides how AI handles awkward 1–2 night unbooked gaps sandwiched tightly between two existing bookings.",
        moreDetails:
          "If Booking A ends Tuesday and Booking B starts Thursday, that 2-night gap can be impossible to sell if your minimum stay is 3 nights. Auto-Fill relaxes min-stay just for that trapped gap and adds a small discount.",
      },
      howItIsUsed: {
        summary:
          "When set to Auto-Fill, automatically lowers min-nights to match the exact sandwiched gap and applies a ~12% fill discount (clamped to your Floor).",
        moreDetails:
          "Checks both TheCoop bookings and imported Airbnb/Vrbo iCal blocks so trapped gaps between cross-platform bookings get filled automatically.",
      },
      aiRecommendedLabel: "Auto-Fill Gaps",
      whyAiRecommended: {
        summary:
          "Turns otherwise unsellable 'dead nights' between reservations into pure incremental revenue (typically +4–8% annual occupancy).",
        moreDetails:
          "Because the gap is already bounded on both sides, relaxing min-stay here never fragments an open weekend.",
      },
      whenToUseOther: {
        summary:
          "Choose Keep Min-Stay if your HOA prohibits 1–2 night stays or your cleaner needs a full buffer day between bookings.",
        moreDetails:
          "Always select Keep Min-Stay if local ordinances or HOA rules legally ban stays shorter than your base Minimum Stay.",
      },
    },

    farOutMode: {
      id: "farOutMode",
      title: "Far-Out Bookings (90+ days)",
      section: "AI_CORE",
      whatItIs: {
        summary: "Adds a gradual premium for guests booking months in advance so you don't sell peak future dates too cheaply.",
        moreDetails:
          "Travelers booking 4–10 months ahead are often planning around weddings, holidays, or big events you may not even know about yet. A gradual far-out premium protects your future calendar.",
      },
      howItIsUsed: {
        summary:
          "When set to Hold Premium (+10%), linearly ramps from 0% at day 60–90 up to +10% (or AI-recommended %) for stays booked 6+ months out—without double-stacking on short peak holiday spikes.",
        moreDetails:
          "As those dates get closer, the premium smoothly fades away back to 0%, so unbooked dates automatically become more competitive in the main booking window.",
      },
      aiRecommendedLabel: "Hold Premium (+10%)",
      whyAiRecommended: {
        summary:
          "Prevents bargain hunters from locking up next year's prime dates early while still converting serious planners at a healthy premium.",
        moreDetails:
          "Industry revenue-management systems use this linear far-out ramp across most vacation markets because early bookers have lower price sensitivity. (If you already use PriceLabs, connect it under Integrations to push your exact PriceLabs rates directly.)",
      },
      whenToUseOther: {
        summary:
          "Choose Standard Rate if you prefer locking in guaranteed cashflow far ahead (e.g., snowbird/corporate bookings) over holding out for higher rates.",
        moreDetails:
          "If your market has long planning windows and heavy competition (like crowded resort corridors during shoulder months), Standard Rate can build early baseline occupancy faster.",
      },
    },

    stayMixAndPerks: {
      id: "stayMixAndPerks",
      title: "Preferred Stay Mix & Standout Perks",
      section: "AI_CORE",
      optional: true,
      whatItIs: {
        summary: "Tells AI your ideal guest trip length (Short-Term, Flexible, Mid-Term) and rare value-boosting amenities above standard comps.",
        moreDetails:
          "Standard amenities (Wi-Fi, kitchen, A/C) are already priced into local comps. Standout Perks (Private Pool, Waterfront, Ski-In/Ski-Out, Newly Remodeled) tell AI which premium comps to benchmark against.",
      },
      howItIsUsed: {
        summary:
          "Stay Mix tunes recommended Weekly/Monthly discounts & min-stay; Standout Perks lift your comp benchmark and AI baseline accurately.",
        moreDetails:
          "Only check Standout Perks that are truly private or standout differentiators—for example, don't check Private Pool for a shared condo community pool.",
      },
      aiRecommendedLabel: "Short-Term (2–7 nt) + Only True Standout Perks",
      whyAiRecommended: {
        summary:
          "Short-Term maximizes nightly ADR for typical vacation rentals, and accurate Standout Perks prevent over- or under-pricing relative to neighbors.",
        moreDetails:
          "Accurate perk tagging (like Private Pool on a resort home) helps ensure built-in starter pricing compares your listing against true peer properties.",
      },
      whenToUseOther: {
        summary:
          "Pick Mid-Term (14–30+ nt) if local laws restrict short stays or you target traveling nurses/snowbirds; pick Flexible for a mix of both.",
        moreDetails:
          "Selecting Mid-Term automatically tunes AI recommendations toward 7+ night minimums and 15% weekly / 30% monthly discounts.",
      },
    },

    // --- OPTIONAL ADVANCED AI CUSTOMIZATIONS ---
    advAutoCalibration: {
      id: "advAutoCalibration",
      title: "Auto-Calibration Mode",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Controls whether AI automatically nudges prices based on your live booking pace (0–15d, 16–30d, 31–60d occupancy).",
        moreDetails:
          "When your calendar fills faster than target, AI raises remaining rates (up to +12–15%); when slower than target, it discounts gently (down to -12–15%), bounded by your Floor & Ceiling.",
      },
      howItIsUsed: {
        summary:
          "Auto-Calibrate applies live pacing automatically; Suggest Only holds pacing neutral; Paused disables automatic pacing/recency adjustments.",
        moreDetails:
          "Combines both TheCoop reservations and synced Airbnb/Vrbo iCal blocks so cross-platform bookings count toward your true pace.",
      },
      aiRecommendedLabel: "Auto-Calibrate (Recommended)",
      whyAiRecommended: {
        summary: "Reacts automatically to real booking demand on your listing while capping swings to a safe ±12–15% band.",
        moreDetails:
          "Includes a 14-day cold-start grace period on new listings so AI never panics and discounts a brand-new listing on day 1.",
      },
      whenToUseOther: {
        summary:
          "Choose Paused if you manage pacing manually or don't sync external Airbnb/Vrbo calendars (which would make occupancy look artificially low).",
        moreDetails:
          "Important: if you also list on Airbnb/Vrbo without connecting your iCal feed, pause Auto-Calibration so un-synced bookings aren't mistaken for empty nights.",
      },
    },

    advSeasonalitySwing: {
      id: "advSeasonalitySwing",
      title: "Seasonality Swing",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Scales how sharply your rates rise in peak months and dip in slow off-season months.",
        moreDetails:
          "Multiplies the amplitude of the 12-month metro seasonality curve around 1.00× (e.g., Flat keeps all months near 1.00×, Aggressive amplifies peak premiums and off-season discounts).",
      },
      howItIsUsed: {
        summary:
          "Scales your monthly seasonality multiplier before day-of-week, lead-time, and Floor/Ceiling rules run.",
        moreDetails:
          "Leaving this on Auto derives the swing smoothly from your Main Pricing Goal.",
      },
      aiRecommendedLabel: "Recommended (Full Market Curve)",
      whyAiRecommended: {
        summary: "Follows verified 12-month local market seasonality without over-amplifying or flattening demand.",
        moreDetails:
          "Our 30-day cached metro seasonality curve already captures true destination swings (like summer peaks in Branson or Spring Break in Florida).",
      },
      whenToUseOther: {
        summary:
          "Choose Conservative/Flat in year-round business cities with steady demand; choose Aggressive in extreme ski or summer-only beach towns.",
        moreDetails:
          "If your off-season nights sit completely empty even with Recommended, Aggressive pushes winter rates closer to your Floor to win rare bookings.",
      },
    },

    advDemandSensitivity: {
      id: "advDemandSensitivity",
      title: "Event & Demand Sensitivity",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Controls how strongly AI boosts prices for detected holidays, concerts, conventions, sports championships, and search surges.",
        moreDetails:
          "Governs local event discovery (holidays, AI metro events, Ticketmaster/SeatGeek) and internal search-demand compression multipliers.",
      },
      howItIsUsed: {
        summary:
          "Recommended applies full calibrated event & compression boosts; Low dampens spikes to 60%; High amplifies to 125%; Off disables event/compression boosts.",
        moreDetails:
          "Even on High, your Maximum Price Ceiling (and 3× base sanity cap) always limits peak prices.",
      },
      aiRecommendedLabel: "Recommended",
      whyAiRecommended: {
        summary: "Captures real revenue spikes on major holidays and local events without over-shooting booked market rates.",
        moreDetails:
          "Recommended applies calibrated holiday and local event multipliers while respecting your Maximum Price Ceiling.",
      },
      whenToUseOther: {
        summary:
          "Pick High if you're near a stadium, convention center, or theme park; pick Low/Off if you prefer steadier family-friendly pricing year-round.",
        moreDetails:
          "Also consider Low/Off if you host repeat loyal guests who expect predictable holiday pricing.",
      },
    },

    advPriceRounding: {
      id: "advPriceRounding",
      title: "Price Rounding",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Formats dynamic AI nightly rates into clean whole numbers ($1, $5, or psychological '$99 / $149' endings).",
        moreDetails:
          "Dynamic multipliers often produce odd numbers like $183 or $147. Rounding polishes your calendar to look intentional and retail-friendly.",
      },
      howItIsUsed: {
        summary:
          "Applied after all dynamic multipliers and right before enforcing your Minimum Floor and Maximum Ceiling.",
        moreDetails:
          "Exact ($1 — Default) keeps exact math; Nearest $5 rounds cleanly (e.g., $185); Ending in 9 rounds to the nearest $10 minus $1 (e.g., $179, $199).",
      },
      aiRecommendedLabel: "Exact ($1 — Default)",
      whyAiRecommended: {
        summary: "Preserves exact dynamic price precision without distorting small lead-time or weekday adjustments.",
        moreDetails:
          "On lower-priced listings ($70–$120), rounding to $5 or ending in 9 can shift a price by 4–8%, whereas Exact ($1 — Default) stays pinpoint accurate.",
      },
      whenToUseOther: {
        summary:
          "Choose Ending in 9 ($99 / $149 / $199) for retail search-filter appeal (guests filtering 'under $200'); choose Nearest $5 for clean luxury calendars.",
        moreDetails:
          "Psychological '$199' pricing works especially well when your typical rate hovers right around round search thresholds like $100, $150, $200, or $300.",
      },
    },

    advLeadTimeOverrides: {
      id: "advLeadTimeOverrides",
      title: "Custom Last-Min, Far-Out & Orphan % Overrides",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Lets power users replace AI's automatic last-minute %, window days, far-out +%, and orphan-gap % with exact custom numbers.",
        moreDetails:
          "Leaving these blank lets AI use the calibrated presets from your profile (Market-Driven / Hold Premium (+10%) / Auto-Fill Gaps). Entering a number overrides that specific lever directly.",
      },
      howItIsUsed: {
        summary:
          "Any filled box overrides that exact parameter inside the nightly rate formula; blank boxes stay on Auto.",
        moreDetails:
          "Example: hosts who prefer explicit rules can enter exact values like 'Last-Min 20% over 10 days' or 'Far-Out +19%' here—or connect PriceLabs directly under Host Dashboard → Integrations to sync your PriceLabs calendar automatically.",
      },
      aiRecommendedLabel: "Leave Blank (Auto from Profile)",
      whyAiRecommended: {
        summary: "Auto curves are already calibrated from your core preferences and local market benchmarks—no manual tuning needed.",
        moreDetails:
          "Only override these if you have historical performance data showing your property responds better to a tighter or wider window.",
      },
      whenToUseOther: {
        summary:
          "Fill these in if you want tighter custom rules (e.g., a 3-day last-minute window)—or connect PriceLabs directly if you already manage dynamic pricing there.",
        moreDetails:
          "For example, Branson hosts who get lots of 4-to-7-day drive-to bookings often tighten Last-Min Window to 3–5 days so they don't discount a week ahead.",
      },
    },

    advFloorGuardrails: {
      id: "advFloorGuardrails",
      title: "Min Weekend & Far-Out Floor Guardrails",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Optional tiered price floors: a separate higher floor for weekends, plus higher weekday/weekend floors for bookings far in advance.",
        moreDetails:
          "Ensures you never sell a Saturday night or a date 60+ days away at your rock-bottom off-season floor.",
      },
      howItIsUsed: {
        summary:
          "Raises your effective Minimum Floor on Fri/Sat nights and/or dates beyond your chosen 'Far-Out Floor Starts (days)' threshold.",
        moreDetails:
          "Always takes the highest applicable floor among your base Minimum Floor, Min Weekend Floor, and Far-Out Weekday/Weekend Floors.",
      },
      aiRecommendedLabel: "Leave Blank (Use Base Floor)",
      whyAiRecommended: {
        summary: "Most hosts only need one simple Minimum Floor; tiered floors are an optional power-user tool for protecting future dates.",
        moreDetails:
          "Tiered floors let you keep a competitive last-minute midweek floor while protecting weekend and far-out booking value.",
      },
      whenToUseOther: {
        summary:
          "Set these if you want strict bottom prices for weekends or refuse to let guests book 30+ days out at your low last-minute floor.",
        moreDetails:
          "Great for hosts who want a low $50–$65 floor for desperate last-minute midweek nights, while holding a firmer $95–$120 floor for dates more than 30 days out.",
      },
    },

    advDynamicMinStayAndPacing: {
      id: "advDynamicMinStayAndPacing",
      title: "Dynamic Min-Stay, Booking Recency & Launch Ramp",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Three smart automation boosters: lead-time min-stay cascades, cold-streak discounts (14+d with no bookings), and a new-listing launch discount.",
        moreDetails:
          "Dynamic Min-Stay drops min-stay to 1 night last-minute while requiring 2–3 nights far out; Booking Recency nudges rates -5% to -15% if 14–30d pass with zero bookings; Launch Ramp discounts your first 3 stays to win early 5-star reviews.",
      },
      howItIsUsed: {
        summary:
          "Applied dynamically during quoting—Launch Ramp stops automatically after your 3rd confirmed booking; Booking Recency resets immediately upon any new booking.",
        moreDetails:
          "Every discount is bounded so they never snowball excessively and always stop at your Minimum Price Floor.",
      },
      aiRecommendedLabel: "Min-Stay: Off (or Balanced) · Recency: Auto · Launch Ramp: -10% for new listings",
      whyAiRecommended: {
        summary: "Auto Booking Recency prevents silent calendar stalls, and a -10% Launch Ramp helps brand-new listings collect their first 3 reviews fast.",
        moreDetails:
          "Listings with 3+ five-star reviews convert dramatically better than 0-review listings, making a temporary 3-stay Launch Ramp one of the highest-ROI onboarding tactics.",
      },
      whenToUseOther: {
        summary:
          "Turn Launch Ramp Off if you already have strong demand/reviews; turn Dynamic Min-Stay Off if HOA bylaws enforce a strict fixed minimum.",
        moreDetails:
          "Choose 'Protect Peak' on Dynamic Min-Stay if you want 3-night minimums for trips booked 90+ days ahead while still allowing 1-night last-minute fills.",
      },
    },

    advDayOfWeekAndCheckInOut: {
      id: "advDayOfWeekAndCheckInOut",
      title: "Per-Day-of-Week %, Check-In/Out Days & Local Note",
      section: "AI_ADVANCED",
      optional: true,
      whatItIs: {
        summary: "Fine-tune exact % adjustments for Sun–Sat, restrict which weekdays allow check-in/check-out, and give the AI a custom local note.",
        moreDetails:
          "Lets you override the metro 7-day curve for specific days (e.g., +25% Sat, -10% Tue), block Sunday turnovers if your cleaner takes Sundays off, or tell AI unique facts like '2 blocks from amphitheater'.",
      },
      howItIsUsed: {
        summary:
          "Day % overrides AI's weekday spread; Check-In/Out restrictions block disallowed arrival/departure weekdays; Local Context Note is injected directly into the AI pricing prompt.",
        moreDetails:
          "Leaving Day % blank keeps AI's automatic season-aware 7-day curve; leaving all 7 check-in/out days active allows maximum booking flexibility.",
      },
      aiRecommendedLabel: "Leave Blank (Auto 7-day curve & all days allowed)",
      whyAiRecommended: {
        summary: "All-day check-in/out maximizes guest search visibility, and AI already applies a verified 7-day demand curve for your metro.",
        moreDetails:
          "Restricting check-in days reduces search matches, so only block days when operationally necessary (e.g., Saturday-to-Saturday beach weeks or cleaner day off).",
      },
      whenToUseOther: {
        summary:
          "Block check-in/out on days your cleaner is unavailable; add a Local Context Note whenever you have a hyper-local perk (e.g., 'HOA 2-nt min' or 'walk to Disney shuttle').",
        moreDetails:
          "A crisp 1-sentence Local Context Note helps AI calibrate accurately for nuances that don't appear in standard specs.",
      },
    },
  };

  return (
    catalog[fieldId] ?? {
      id: fieldId,
      title: fieldId,
      section: "CORE",
      whatItIs: { summary: "Pricing configuration setting.", moreDetails: "" },
      howItIsUsed: { summary: "Used when calculating guest quotes.", moreDetails: "" },
      aiRecommendedLabel: "Auto",
      whyAiRecommended: { summary: "Balanced default setting.", moreDetails: "" },
      whenToUseOther: { summary: "Adjust to match your property rules.", moreDetails: "" },
    }
  );
}
