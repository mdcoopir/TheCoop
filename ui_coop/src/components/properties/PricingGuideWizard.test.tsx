import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import PricingGuideWizard, {
  clearPricingGuideCheckpoint,
  loadPricingGuideCheckpoint,
  savePricingGuideCheckpoint,
  type PricingGuideCheckpoint,
} from "./PricingGuideWizard";
import {
  DEFAULT_AI_PRICING_PROFILE,
  type AiPricingProfile,
  type AiPropertyPricingEstimate,
  type DraftRateOverride,
  type PriceAdjustmentType,
  type PricingStrategyType,
} from "~/lib/pricing-strategies";

const MOCK_ESTIMATE: AiPropertyPricingEstimate = {
  aiSuggestedNightlyRateCents: 21_500,
  recommendedMinRateCents: 14_500,
  recommendedWeekendNightlyRateCents: 25_000,
  recommendedCleaningFeeCents: 13_500,
  recommendedSecurityDepositCents: 30_000,
  recommendedMinNights: 2,
  recommendedMaxNights: 30,
  recommendedWeeklyDiscountPercent: 10,
  recommendedMonthlyDiscountPercent: 20,
  positioningTiers: {
    conservativeRateCents: 19_000,
    marketRateCents: 21_500,
    premiumRateCents: 24_500,
  },
  webGrounded: true,
  confidence: "HIGH",
  marketComps: {
    compCount: 6,
    medianRateCents: 21_000,
    p25RateCents: 18_500,
    p75RateCents: 24_000,
    scopeLabel: "Kissimmee, FL comparable listings",
  },
  rationale: "Calibrated from 6 comparable 2BR Kissimmee listings.",
  seasonalSuggestions: [],
  extractionMode: "AI",
};

function renderWizard(options?: {
  initialStrategy?: PricingStrategyType;
  isHostPlus?: boolean;
  estimate?: AiPropertyPricingEstimate | null;
  onLoadLiveAiEstimate?: () => Promise<AiPropertyPricingEstimate | null>;
}) {
  const onClose = vi.fn();
  const state = {
    baseRate: () => "",
    cleaningFee: () => "",
    securityDeposit: () => "",
    strategy: () => "FIXED_BASE" as PricingStrategyType,
    aiMinFloor: () => "",
  };

  const rendered = render(() => {
    const [baseRate, setBaseRate] = createSignal("180");
    const [cleaningFee, setCleaningFee] = createSignal("75");
    const [securityDeposit, setSecurityDeposit] = createSignal("0");
    const [strategy, setStrategy] = createSignal<PricingStrategyType>(
      options?.initialStrategy ?? "FIXED_BASE"
    );
    const [minNights, setMinNights] = createSignal(1);
    const [maxNights, setMaxNights] = createSignal(30);
    const [weekendRate, setWeekendRate] = createSignal("");
    const [weekendDays, setWeekendDays] = createSignal<number[]>([5, 6]);
    const [weeklyDiscount, setWeeklyDiscount] = createSignal(0);
    const [monthlyDiscount, setMonthlyDiscount] = createSignal(0);
    const [overrides, setOverrides] = createSignal<DraftRateOverride[]>([]);
    const [adjType, setAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
    const [adjVal, setAdjVal] = createSignal(0);
    const [aiMinFloor, setAiMinFloor] = createSignal("");
    const [aiMaxCeiling, setAiMaxCeiling] = createSignal("");
    const [profile, setProfile] = createSignal<AiPricingProfile>({
      ...DEFAULT_AI_PRICING_PROFILE,
    });

    state.baseRate = baseRate;
    state.cleaningFee = cleaningFee;
    state.securityDeposit = securityDeposit;
    state.strategy = strategy;
    state.aiMinFloor = aiMinFloor;

    return (
      <PricingGuideWizard
        open={true}
        onClose={onClose}
        city="Kissimmee"
        stateProvince="FL"
        propertyType="entire_home"
        bedrooms={2}
        bathrooms={2}
        maxGuests={6}
        baseRateDollars={baseRate()}
        onBaseRateDollarsChange={setBaseRate}
        cleaningFeeDollars={cleaningFee()}
        onCleaningFeeDollarsChange={setCleaningFee}
        securityDepositDollars={securityDeposit()}
        onSecurityDepositDollarsChange={setSecurityDeposit}
        strategy={strategy()}
        onStrategyChange={setStrategy}
        minNights={minNights()}
        onMinNightsChange={setMinNights}
        maxNights={maxNights()}
        onMaxNightsChange={setMaxNights}
        weekendRateDollars={weekendRate()}
        onWeekendRateDollarsChange={setWeekendRate}
        weekendDays={weekendDays()}
        onWeekendDaysChange={setWeekendDays}
        weeklyDiscountPercent={weeklyDiscount()}
        onWeeklyDiscountPercentChange={setWeeklyDiscount}
        monthlyDiscountPercent={monthlyDiscount()}
        onMonthlyDiscountPercentChange={setMonthlyDiscount}
        rateOverrides={overrides()}
        onAddOverride={(ov) => setOverrides((prev) => [...prev, { ...ov, id: "ov-1" }])}
        onRemoveOverride={(id) => setOverrides((prev) => prev.filter((item) => item.id !== id))}
        aiPriceAdjustmentType={adjType()}
        onAiPriceAdjustmentTypeChange={setAdjType}
        aiPriceAdjustmentValue={adjVal()}
        onAiPriceAdjustmentValueChange={setAdjVal}
        aiMinRateDollars={aiMinFloor()}
        onAiMinRateDollarsChange={setAiMinFloor}
        aiMaxRateDollars={aiMaxCeiling()}
        onAiMaxRateDollarsChange={setAiMaxCeiling}
        aiPricingProfile={profile()}
        onAiPricingProfileChange={setProfile}
        estimate={options?.estimate ?? null}
        onLoadLiveAiEstimate={options?.onLoadLiveAiEstimate}
        isHostPlus={options?.isHostPlus ?? true}
        returnTo="/properties/new"
      />
    );
  });

  return { ...rendered, onClose, state };
}

describe("PricingGuideWizard", () => {
  afterEach(() => {
    cleanup();
  });

  it("walks through core pricing steps with 5-part guidance, More details toggles, and Use AI Value", () => {
    const { state } = renderWizard({ estimate: MOCK_ESTIMATE, isHostPlus: true });

    // Step 1: Base Nightly Rate
    expect(screen.getByText(/Base Nightly Rate \(\$\)/i)).toBeTruthy();
    expect(screen.getByText(/What It Is/i)).toBeTruthy();
    expect(screen.getByText(/How It's Used/i)).toBeTruthy();
    expect(screen.getByText(/AI Recommended Value/i)).toBeTruthy();
    expect(screen.getByText(/Why AI Recommends This/i)).toBeTruthy();
    expect(screen.getByText(/When to Use Another Value/i)).toBeTruthy();
    expect(screen.getByText(/\$215\/night/i)).toBeTruthy();

    // Expand "More details" on the first card
    const moreButtons = screen.getAllByRole("button", { name: /More details/i });
    expect(moreButtons.length).toBe(4);
    expect(screen.queryByText(/center of gravity for your entire calendar/i)).toBeNull();
    fireEvent.click(moreButtons[0]);
    flush();
    expect(screen.getByText(/center of gravity for your entire calendar/i)).toBeTruthy();

    // Click "Use AI Value" updates Base Nightly Rate
    fireEvent.click(screen.getByRole("button", { name: /Use AI Value/i }));
    flush();
    expect(state.baseRate()).toBe("215");

    // Step 2: Cleaning Fee
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    expect(screen.getByText(/Cleaning Fee \(\$\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Use AI Value/i }));
    flush();
    expect(state.cleaningFee()).toBe("135");

    // Step 3: Security Deposit
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    expect(screen.getByText(/Security Deposit \(\$\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Use AI Value/i }));
    flush();
    expect(state.securityDeposit()).toBe("300");
  });

  it("shows Host Plus upgrade message when a Free host tries Live AI or AI Smart Pricing", () => {
    const loadLiveAi = vi.fn(async () => MOCK_ESTIMATE);
    const { state } = renderWizard({
      isHostPlus: false,
      onLoadLiveAiEstimate: loadLiveAi,
    });

    // Clicking "Load Live AI Prices" as Free user shows Host Plus gate and does NOT call backend
    fireEvent.click(screen.getByRole("button", { name: /Load Live AI Prices/i }));
    flush();
    expect(loadLiveAi).not.toHaveBeenCalled();
    expect(screen.getByText(/To use this feature, you have to be a/i)).toBeTruthy();

    // Navigate to Pricing Strategy step (step 4)
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();

    fireEvent.click(screen.getByText("AI Smart Pricing Agent"));
    flush();
    expect(state.strategy()).toBe("FIXED_BASE");
    expect(screen.getByText(/To use this feature, you have to be a/i)).toBeTruthy();
  });

  it("treats Advanced AI Customizations as optional with both Skip and Walk Through paths", () => {
    renderWizard({ initialStrategy: "AI_DYNAMIC", isHostPlus: true, estimate: MOCK_ESTIMATE });

    // Advance until we reach the Optional: Advanced AI Customizations decision gate
    for (let i = 0; i < 25; i++) {
      if (screen.queryByText(/Optional: Advanced AI Customizations/i)) break;
      fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
      flush();
    }

    expect(screen.getByText(/Optional: Advanced AI Customizations/i)).toBeTruthy();

    // Path A: Walk through optional advanced steps
    fireEvent.click(screen.getByText(/Customize Advanced AI Settings/i));
    flush();
    expect(screen.getByText(/Auto-Calibration Mode/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Skip Optional/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Finish Early/i })).toBeTruthy();

    // Back to gate and take Path B: Skip Optional Advanced Settings -> straight to Summary
    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    flush();
    expect(screen.getByText(/Optional: Advanced AI Customizations/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/Skip Optional Advanced Settings/i));
    flush();
    expect(screen.getByText(/Your Nightly Rate & Fees Summary/i)).toBeTruthy();
  });

  it("supports Finish Later, resumes at the exact saved step, and clears progress on Start Over / Complete", () => {
    const storageKey = "coop.pricingGuideProgress:test-user:new";
    clearPricingGuideCheckpoint(storageKey);

    let savedCheckpoint: PricingGuideCheckpoint | null = null;
    const onComplete = vi.fn();
    const onRestart = vi.fn();

    const { unmount } = render(() => {
      const [open, setOpen] = createSignal(true);
      const [checkpoint, setCheckpoint] = createSignal<PricingGuideCheckpoint | null>(null);
      const [baseRate, setBaseRate] = createSignal("215");
      const [cleaningFee, setCleaningFee] = createSignal("135");
      const [securityDeposit, setSecurityDeposit] = createSignal("300");
      const [strategy, setStrategy] = createSignal<PricingStrategyType>("FIXED_BASE");
      const [minNights, setMinNights] = createSignal(2);
      const [maxNights, setMaxNights] = createSignal(30);

      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen Wizard
          </button>
          <PricingGuideWizard
            open={open()}
            onClose={() => setOpen(false)}
            city="Kissimmee"
            stateProvince="FL"
            propertyType="entire_home"
            bedrooms={2}
            bathrooms={2}
            maxGuests={6}
            baseRateDollars={baseRate()}
            onBaseRateDollarsChange={setBaseRate}
            cleaningFeeDollars={cleaningFee()}
            onCleaningFeeDollarsChange={setCleaningFee}
            securityDepositDollars={securityDeposit()}
            onSecurityDepositDollarsChange={setSecurityDeposit}
            strategy={strategy()}
            onStrategyChange={setStrategy}
            minNights={minNights()}
            onMinNightsChange={setMinNights}
            maxNights={maxNights()}
            onMaxNightsChange={setMaxNights}
            weekendRateDollars=""
            onWeekendRateDollarsChange={() => {}}
            weekendDays={[5, 6]}
            onWeekendDaysChange={() => {}}
            weeklyDiscountPercent={0}
            onWeeklyDiscountPercentChange={() => {}}
            monthlyDiscountPercent={0}
            onMonthlyDiscountPercentChange={() => {}}
            rateOverrides={[]}
            onAddOverride={() => {}}
            onRemoveOverride={() => {}}
            aiPriceAdjustmentType="DOLLARS"
            onAiPriceAdjustmentTypeChange={() => {}}
            aiPriceAdjustmentValue={0}
            onAiPriceAdjustmentValueChange={() => {}}
            aiMinRateDollars=""
            onAiMinRateDollarsChange={() => {}}
            aiMaxRateDollars=""
            onAiMaxRateDollarsChange={() => {}}
            aiPricingProfile={{ ...DEFAULT_AI_PRICING_PROFILE }}
            onAiPricingProfileChange={() => {}}
            estimate={MOCK_ESTIMATE}
            isHostPlus={true}
            resumeCheckpoint={checkpoint()}
            onFinishLater={(cp) => {
              savedCheckpoint = cp;
              savePricingGuideCheckpoint(storageKey, cp);
              setCheckpoint(cp);
            }}
            onComplete={() => {
              clearPricingGuideCheckpoint(storageKey);
              setCheckpoint(null);
              onComplete();
            }}
            onRestart={() => {
              clearPricingGuideCheckpoint(storageKey);
              setCheckpoint(null);
              onRestart();
            }}
          />
        </div>
      );
    });

    // Advance from Step 1 -> Step 3 (Security Deposit)
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    flush();
    expect(screen.getByText(/Security Deposit \(\$\)/i)).toBeTruthy();

    // Click Finish Later -> saves checkpoint and closes modal
    fireEvent.click(screen.getByRole("button", { name: /Finish Later/i }));
    flush();

    expect(savedCheckpoint).not.toBeNull();
    expect(savedCheckpoint!.stepId).toBe("securityDeposit");
    expect(savedCheckpoint!.stepNumber).toBe(3);
    expect(savedCheckpoint!.pricingSnapshot.baseRateDollars).toBe("215");
    expect(loadPricingGuideCheckpoint(storageKey)?.stepId).toBe("securityDeposit");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen -> picks up directly at Step 3 (Security Deposit)
    fireEvent.click(screen.getByRole("button", { name: /Reopen Wizard/i }));
    flush();
    expect(screen.getByText(/Picked up where you left off \(Step 3 of 7\)/i)).toBeTruthy();
    expect(screen.getByText(/Security Deposit \(\$\)/i)).toBeTruthy();

    // Start Over resets back to Step 1
    fireEvent.click(screen.getByRole("button", { name: /Start Over/i }));
    flush();
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Base Nightly Rate \(\$\)/i)).toBeTruthy();
    expect(loadPricingGuideCheckpoint(storageKey)).toBeNull();

    // Finish to Summary and click Done -> calls onComplete
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
      flush();
    }
    expect(screen.getByText(/Your Nightly Rate & Fees Summary/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Done — Return to Form/i }));
    flush();
    expect(onComplete).toHaveBeenCalledTimes(1);

    unmount();
  });
});
