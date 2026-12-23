import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import PricingStrategyFields from "./PricingStrategyFields";
import type {
  AiPricingProfile,
  DraftRateOverride,
  PriceAdjustmentType,
  PricingStrategyType,
} from "~/lib/pricing-strategies";
import { DEFAULT_AI_PRICING_PROFILE } from "~/lib/pricing-strategies";

describe("PricingStrategyFields", () => {
  afterEach(() => {
    cleanup();
  });

  it("reveals strategy-specific controls and gates AI Smart Pricing & AI seasons to Host Plus", () => {
    const onApplyDefault = vi.fn();

    const { getByText, queryByText } = render(() => {
      const [strategy, setStrategy] = createSignal<PricingStrategyType>("FIXED_BASE");
      const [weekendRate, setWeekendRate] = createSignal("");
      const [weekendDays, setWeekendDays] = createSignal<number[]>([5, 6]);
      const [weekly, setWeekly] = createSignal(0);
      const [monthly, setMonthly] = createSignal(0);
      const [minNights, setMinNights] = createSignal(1);
      const [maxNights, setMaxNights] = createSignal(30);
      const [overrides, setOverrides] = createSignal<DraftRateOverride[]>([]);

      return (
        <PricingStrategyFields
          strategy={strategy()}
          onStrategyChange={setStrategy}
          baseRateDollars="200"
          weekendRateDollars={weekendRate()}
          onWeekendRateDollarsChange={setWeekendRate}
          weekendDays={weekendDays()}
          onWeekendDaysChange={setWeekendDays}
          weeklyDiscountPercent={weekly()}
          onWeeklyDiscountPercentChange={setWeekly}
          monthlyDiscountPercent={monthly()}
          onMonthlyDiscountPercentChange={setMonthly}
          minNights={minNights()}
          onMinNightsChange={setMinNights}
          maxNights={maxNights()}
          onMaxNightsChange={setMaxNights}
          rateOverrides={overrides()}
          onAddOverride={(ov) => {
            setOverrides((prev) => [...prev, { ...ov, id: "ov-1" }]);
          }}
          onRemoveOverride={(id) => {
            setOverrides((prev) => prev.filter((item) => item.id !== id));
          }}
          hasCustomDefault={true}
          defaultStrategy={{
            pricingStrategy: "WEEKEND_PREMIUM",
            weekendPremiumPercent: 25,
            weekendDays: [5, 6],
            weeklyDiscountPercent: 0,
            monthlyDiscountPercent: 0,
            minNights: 2,
            maxNights: 30,
          }}
          onApplyDefault={onApplyDefault}
          isHostPlus={false}
          returnTo="/properties/new"
        />
      );
    });

    expect(queryByText(/Weekend Nightly Rate/i)).toBeNull();
    expect(queryByText(/Seasonal & Holiday Rate Windows/i)).toBeNull();

    // Non-Host Plus clicking AI Smart Pricing Agent gets a subscribe prompt
    fireEvent.click(getByText("AI Smart Pricing Agent"));
    flush();
    expect(getByText(/Upgrade to Host Plus to unlock AI Smart Pricing Agent/i)).toBeTruthy();
    expect(getByText(/To use this feature, you have to be a Host Plus member/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Subscribe$/i })).toBeTruthy();

    // Selecting Full Dynamic Strategy unlocks weekend, seasonal, and stay discounts
    fireEvent.click(getByText("Full Dynamic Strategy"));
    flush();
    expect(getByText(/Weekend Nightly Rate/i)).toBeTruthy();
    expect(getByText(/Seasonal & Holiday Rate Windows/i)).toBeTruthy();

    // Non-Host Plus clicking AI Price ± Offset on a seasonal window also shows Host Plus prompt
    fireEvent.click(getByText(/AI Price ± Offset/i));
    flush();
    expect(getByText(/Upgrade to Host Plus to unlock AI Smart Pricing Agent/i)).toBeTruthy();

    fireEvent.click(getByText(/Apply My Default/i));
    flush();
    expect(onApplyDefault).toHaveBeenCalledTimes(1);
  });

  it("allows Host Plus members to run AI Smart Pricing Agent and apply +/- offset", async () => {
    const runAgent = vi.fn(async () => ({
      aiSuggestedNightlyRateCents: 28_000,
      recommendedWeekendNightlyRateCents: 33_500,
      recommendedMinNights: 2,
      recommendedMaxNights: 30,
      recommendedWeeklyDiscountPercent: 10,
      recommendedMonthlyDiscountPercent: 20,
      confidence: "HIGH" as const,
      marketComps: {
        compCount: 5,
        medianRateCents: 27_500,
        p25RateCents: 24_000,
        p75RateCents: 31_000,
        scopeLabel: "Sedona, AZ comparable listings",
      },
      rationale: "Strong local comps support $280/night.",
      seasonalSuggestions: [
        {
          label: "Peak Summer Season",
          startDate: "2027-06-15",
          endDate: "2027-08-15",
          aiSuggestedRateCents: 34_000,
          minNights: 3,
          demandLevel: "PEAK" as const,
          demandIndex: 1.2,
          rationale: "Peak summer demand.",
        },
      ],
      extractionMode: "AI" as const,
    }));

    const { getByText, queryByText } = render(() => {
      const [strategy, setStrategy] = createSignal<PricingStrategyType>("FIXED_BASE");
      const [base, setBase] = createSignal("200");
      const [weekendRate, setWeekendRate] = createSignal("");
      const [weekendDays, setWeekendDays] = createSignal<number[]>([5, 6]);
      const [weekly, setWeekly] = createSignal(0);
      const [monthly, setMonthly] = createSignal(0);
      const [minNights, setMinNights] = createSignal(1);
      const [maxNights, setMaxNights] = createSignal(30);
      const [aiRate, setAiRate] = createSignal<number | null>(null);
      const [adjType, setAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
      const [adjVal, setAdjVal] = createSignal(1_500); // +$15
      const [rationale, setRationale] = createSignal<string | null>(null);
      const [overrides, setOverrides] = createSignal<DraftRateOverride[]>([]);

      return (
        <PricingStrategyFields
          strategy={strategy()}
          onStrategyChange={setStrategy}
          baseRateDollars={base()}
          onBaseRateDollarsChange={setBase}
          weekendRateDollars={weekendRate()}
          onWeekendRateDollarsChange={setWeekendRate}
          weekendDays={weekendDays()}
          onWeekendDaysChange={setWeekendDays}
          weeklyDiscountPercent={weekly()}
          onWeeklyDiscountPercentChange={setWeekly}
          monthlyDiscountPercent={monthly()}
          onMonthlyDiscountPercentChange={setMonthly}
          minNights={minNights()}
          onMinNightsChange={setMinNights}
          maxNights={maxNights()}
          onMaxNightsChange={setMaxNights}
          aiSuggestedRateCents={aiRate()}
          onAiSuggestedRateCentsChange={setAiRate}
          aiPriceAdjustmentType={adjType()}
          onAiPriceAdjustmentTypeChange={setAdjType}
          aiPriceAdjustmentValue={adjVal()}
          onAiPriceAdjustmentValueChange={setAdjVal}
          aiPricingRationale={rationale()}
          onAiPricingRationaleChange={setRationale}
          onRunAiPricingAgent={runAgent}
          rateOverrides={overrides()}
          onAddOverride={(ov) => {
            setOverrides((prev) => [...prev, { ...ov, id: "ov-1" }]);
          }}
          onRemoveOverride={(id) => {
            setOverrides((prev) => prev.filter((item) => item.id !== id));
          }}
          isHostPlus={true}
        />
      );
    });

    fireEvent.click(getByText("AI Smart Pricing Agent"));
    flush();

    // Under AI_DYNAMIC, manual Weekend Nightly Rate and Seasonal & Holiday Rate Windows are hidden/collapsed
    expect(queryByText(/Weekend Nightly Rate/i)).toBeNull();
    expect(queryByText(/Seasonal & Holiday Rate Windows/i)).toBeNull();
    expect(getByText(/Custom Date Overrides \(Optional\)/i)).toBeTruthy();
    expect(getByText(/Host Responsibility Notice/i)).toBeTruthy();
    expect(getByText(/Required floor: AI rates will never drop below/i)).toBeTruthy();

    fireEvent.click(getByText("Run AI Pricing Agent"));
    await waitFor(() => {
      expect(runAgent).toHaveBeenCalledTimes(1);
      expect(getByText(/Your Effective Price: \$295\/night/i)).toBeTruthy();
      expect(getByText(/AI Weekends: \$350\/nt/i)).toBeTruthy();
      expect(getByText(/AI-Managed Local Seasons \(1 auto-applied/i)).toBeTruthy();
      expect(getByText("Peak Summer Season")).toBeTruthy();
    });
  });

  it("renders Q1-Q5 AI pricing onboarding questions and collapsible advanced overrides with reset", () => {
    const onProfileChange = vi.fn();

    const { getByText, getByLabelText } = render(() => {
      const [strategy, setStrategy] = createSignal<PricingStrategyType>("AI_DYNAMIC");
      const [profile, setProfile] = createSignal<AiPricingProfile>({
        ...DEFAULT_AI_PRICING_PROFILE,
      });

      return (
        <PricingStrategyFields
          strategy={strategy()}
          onStrategyChange={setStrategy}
          baseRateDollars="200"
          weekendRateDollars=""
          onWeekendRateDollarsChange={vi.fn()}
          weekendDays={[5, 6]}
          onWeekendDaysChange={vi.fn()}
          weeklyDiscountPercent={10}
          onWeeklyDiscountPercentChange={vi.fn()}
          monthlyDiscountPercent={20}
          onMonthlyDiscountPercentChange={vi.fn()}
          minNights={2}
          onMinNightsChange={vi.fn()}
          maxNights={30}
          onMaxNightsChange={vi.fn()}
          aiPricingProfile={profile()}
          onAiPricingProfileChange={(next) => {
            setProfile(next);
            onProfileChange(next);
          }}
          rateOverrides={[]}
          onAddOverride={vi.fn()}
          onRemoveOverride={vi.fn()}
          isHostPlus={true}
        />
      );
    });

    // Q1-Q5 onboarding questions are visible under AI_DYNAMIC
    expect(getByText(/Personalize Your AI Pricing/i)).toBeTruthy();
    fireEvent.click(getByText("Upscale / Renovated"));
    flush();
    expect(onProfileChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ propertyTier: "UPSCALE" })
    );

    fireEvent.click(getByText("Fill My Calendar"));
    flush();
    expect(onProfileChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ pricingGoal: "MAX_OCCUPANCY" })
    );

    // Open Advanced AI Customizations drawer and customize Price Rounding
    fireEvent.click(getByText("Advanced AI Customizations"));
    flush();
    const roundingSelect = getByLabelText(/Price Rounding/i) as HTMLSelectElement;
    fireEvent.change(roundingSelect, { target: { value: "PSYCHOLOGICAL_99" } });
    flush();
    expect(onProfileChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        advancedOverrides: expect.objectContaining({ priceRounding: "PSYCHOLOGICAL_99" }),
      })
    );

    // Reset button appears and clears advanced overrides
    fireEvent.click(getByText(/Reset to AI Recommended/i));
    flush();
    expect(onProfileChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ advancedOverrides: null })
    );
  });
});
