import { For, Show, createEffect, createMemo, createSignal, untrack } from "solid-js";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Crown,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from "@lucide/solid";
import { formatUsDate } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import {
  LAST_MINUTE_MODE_OPTIONS,
  PRICING_GOAL_OPTIONS,
  PRICING_STRATEGY_OPTIONS,
  PROPERTY_TIER_OPTIONS,
  STAY_MIX_OPTIONS,
  VALUE_BOOSTER_OPTIONS,
  WEEKDAY_LABELS,
  getPricingStrategyLabel,
  hasCustomAdvancedOverrides,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsSeasonalOverrides,
  strategySupportsWeekendRates,
  type AiPricingAdvancedOverrides,
  type AiPricingProfile,
  type AiPropertyPricingEstimate,
  type AutoCalibrationMode,
  type DemandSensitivity,
  type DraftRateOverride,
  type DynamicMinStayMode,
  type FarOutMode,
  type OrphanGapMode,
  type PriceAdjustmentType,
  type PriceRoundingMode,
  type PricingStrategyType,
  type SeasonalitySensitivity,
  type ValueBooster,
} from "~/lib/pricing-strategies";
import {
  getPricingGuideFieldInfo,
  getRecommendedBaseDollars,
  getRecommendedCleaningDollars,
  getRecommendedDepositDollars,
  getRecommendedMaxCeilingDollars,
  getRecommendedMaxNights,
  getRecommendedMinFloorDollars,
  getRecommendedMinNights,
  getRecommendedMonthlyDiscount,
  getRecommendedWeekendDollars,
  getRecommendedWeeklyDiscount,
  type GuidedTextBlock,
  type PricingGuideContext,
} from "~/lib/pricing-guide-content";

export interface PricingGuideWizardProps {
  open: boolean;
  onClose: () => void;

  // Property context for smart & AI recommendations
  city: string;
  stateProvince: string;
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;

  // Core rates & fees
  baseRateDollars: string;
  onBaseRateDollarsChange: (next: string) => void;
  cleaningFeeDollars: string;
  onCleaningFeeDollarsChange: (next: string) => void;
  securityDepositDollars: string;
  onSecurityDepositDollarsChange: (next: string) => void;

  // Strategy & stay rules
  strategy: PricingStrategyType;
  onStrategyChange: (next: PricingStrategyType) => void;
  minNights: number;
  onMinNightsChange: (next: number) => void;
  maxNights: number;
  onMaxNightsChange: (next: number) => void;

  // Weekend rates
  weekendRateDollars: string;
  onWeekendRateDollarsChange: (next: string) => void;
  weekendDays: number[];
  onWeekendDaysChange: (next: number[]) => void;

  // Discounts
  weeklyDiscountPercent: number;
  onWeeklyDiscountPercentChange: (next: number) => void;
  monthlyDiscountPercent: number;
  onMonthlyDiscountPercentChange: (next: number) => void;

  // Seasonal overrides
  rateOverrides: DraftRateOverride[];
  onAddOverride: (override: Omit<DraftRateOverride, "id">) => void;
  onRemoveOverride: (id: string) => void;

  // AI Smart Pricing fields
  aiPriceAdjustmentType: PriceAdjustmentType;
  onAiPriceAdjustmentTypeChange: (next: PriceAdjustmentType) => void;
  aiPriceAdjustmentValue: number;
  onAiPriceAdjustmentValueChange: (next: number) => void;
  aiMinRateDollars: string;
  onAiMinRateDollarsChange: (next: string) => void;
  aiMaxRateDollars: string;
  onAiMaxRateDollarsChange: (next: string) => void;
  aiPricingProfile: AiPricingProfile;
  onAiPricingProfileChange: (next: AiPricingProfile) => void;

  // Live AI estimate integration
  estimate: AiPropertyPricingEstimate | null;
  onLoadLiveAiEstimate?: () => Promise<AiPropertyPricingEstimate | null>;
  isHostPlus: boolean;
  returnTo?: string;

  // Finish Later / Resume support
  resumeCheckpoint?: PricingGuideCheckpoint | null;
  onFinishLater?: (checkpoint: PricingGuideCheckpoint) => void;
  onComplete?: () => void;
  onRestart?: () => void;
}

export type PricingGuideStepId =
  | "baseRate"
  | "cleaningFee"
  | "securityDeposit"
  | "pricingStrategy"
  | "minNights"
  | "maxNights"
  | "weekendRate"
  | "weekendDays"
  | "weeklyDiscount"
  | "monthlyDiscount"
  | "seasonalOverrides"
  | "aiOffset"
  | "aiMinFloor"
  | "aiMaxCeiling"
  | "propertyTier"
  | "pricingGoal"
  | "lastMinuteMode"
  | "orphanGapMode"
  | "farOutMode"
  | "stayMixAndPerks"
  | "advancedGate"
  | "advAutoCalibration"
  | "advSeasonalitySwing"
  | "advDemandSensitivity"
  | "advPriceRounding"
  | "advLeadTimeOverrides"
  | "advFloorGuardrails"
  | "advDynamicMinStayAndPacing"
  | "advDayOfWeekAndCheckInOut"
  | "summary";

export interface PricingGuidePricingSnapshot {
  baseRateDollars: string;
  cleaningFeeDollars: string;
  securityDepositDollars: string;
  strategy: PricingStrategyType;
  minNights: number;
  maxNights: number;
  weekendRateDollars: string;
  weekendDays: number[];
  weeklyDiscountPercent: number;
  monthlyDiscountPercent: number;
  rateOverrides: DraftRateOverride[];
  aiPriceAdjustmentType: PriceAdjustmentType;
  aiPriceAdjustmentValue: number;
  aiMinRateDollars: string;
  aiMaxRateDollars: string;
  aiPricingProfile: AiPricingProfile;
}

export interface PricingGuideCheckpoint {
  stepId: PricingGuideStepId;
  stepTitle: string;
  stepNumber: number;
  totalSteps: number;
  includeAdvanced: boolean;
  savedAt: string;
  pricingSnapshot: PricingGuidePricingSnapshot;
}

export function loadPricingGuideCheckpoint(storageKey: string): PricingGuideCheckpoint | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PricingGuideCheckpoint>;
    if (!parsed || typeof parsed.stepId !== "string" || !parsed.pricingSnapshot) return null;
    return parsed as PricingGuideCheckpoint;
  } catch {
    return null;
  }
}

export function savePricingGuideCheckpoint(
  storageKey: string,
  checkpoint: PricingGuideCheckpoint
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(checkpoint));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearPricingGuideCheckpoint(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors
  }
}

type WizardStepId = PricingGuideStepId;

function ExpandableGuideCard(props: {
  title: string;
  block: GuidedTextBlock;
  expanded: boolean;
  onToggle: () => void;
  accentClass?: string;
}) {
  return (
    <div class={`rounded-lg border p-3 space-y-1.5 ${props.accentClass ?? "border-base-300 bg-base-100"}`}>
      <div class="flex items-start justify-between gap-2">
        <div class="text-[11px] font-bold uppercase tracking-wide opacity-75">{props.title}</div>
        <Show when={props.block.moreDetails.trim().length > 0}>
          <button
            type="button"
            class="btn btn-ghost btn-xs h-5 min-h-0 px-1.5 text-[11px] gap-0.5 text-primary"
            onClick={() => props.onToggle()}
            aria-expanded={props.expanded ? "true" : "false"}
          >
            {props.expanded ? "Less details" : "More details"}
            <Show when={props.expanded} fallback={<ChevronDown class="w-3 h-3" />}>
              <ChevronUp class="w-3 h-3" />
            </Show>
          </button>
        </Show>
      </div>
      <p class="text-xs leading-relaxed">{props.block.summary}</p>
      <Show when={props.expanded && props.block.moreDetails.trim().length > 0}>
        <div class="pt-1.5 mt-1 border-t border-base-300/70 text-xs opacity-85 leading-relaxed">
          {props.block.moreDetails}
        </div>
      </Show>
    </div>
  );
}

export default function PricingGuideWizard(props: PricingGuideWizardProps) {
  const [stepIndex, setStepIndex] = createSignal(0);
  const [includeAdvanced, setIncludeAdvanced] = createSignal(false);
  const [expandedCards, setExpandedCards] = createSignal<Record<string, boolean>>({});
  const [loadingAi, setLoadingAi] = createSignal(false);
  const [aiError, setAiError] = createSignal<string | null>(null);
  const [showHostPlusMessage, setShowHostPlusMessage] = createSignal(false);
  const [appliedFlash, setAppliedFlash] = createSignal<string | null>(null);
  const [localEstimate, setLocalEstimate] = createSignal<AiPropertyPricingEstimate | null>(null);
  const [resumedBanner, setResumedBanner] = createSignal(false);

  // Quick seasonal window draft inside the wizard
  const [newOvLabel, setNewOvLabel] = createSignal("");
  const [newOvStart, setNewOvStart] = createSignal("");
  const [newOvEnd, setNewOvEnd] = createSignal("");
  const [newOvRate, setNewOvRate] = createSignal("");
  const [newOvError, setNewOvError] = createSignal<string | null>(null);

  const effectiveEstimate = () => props.estimate ?? localEstimate();

  const upgradeHref = () =>
    `/account/subscription?plan=host_plus&action=subscribe&returnTo=${encodeURIComponent(
      props.returnTo || "/properties/new"
    )}`;

  const computeStepsList = (
    strategy: PricingStrategyType,
    withAdvanced: boolean
  ): WizardStepId[] => {
    const list: WizardStepId[] = [
      "baseRate",
      "cleaningFee",
      "securityDeposit",
      "pricingStrategy",
      "minNights",
      "maxNights",
    ];

    if (strategySupportsWeekendRates(strategy) && strategy !== "AI_DYNAMIC") {
      list.push("weekendRate", "weekendDays");
    }

    if (strategySupportsLengthOfStayDiscounts(strategy)) {
      list.push("weeklyDiscount", "monthlyDiscount");
    }

    if (strategySupportsSeasonalOverrides(strategy)) {
      list.push("seasonalOverrides");
    }

    if (strategy === "AI_DYNAMIC") {
      list.push(
        "aiOffset",
        "aiMinFloor",
        "aiMaxCeiling",
        "propertyTier",
        "pricingGoal",
        "lastMinuteMode",
        "orphanGapMode",
        "farOutMode",
        "stayMixAndPerks",
        "advancedGate"
      );

      if (withAdvanced) {
        list.push(
          "advAutoCalibration",
          "advSeasonalitySwing",
          "advDemandSensitivity",
          "advPriceRounding",
          "advLeadTimeOverrides",
          "advFloorGuardrails",
          "advDynamicMinStayAndPacing",
          "advDayOfWeekAndCheckInOut"
        );
      }
    }

    list.push("summary");
    return list;
  };

  // Restore saved Finish Later checkpoint (or start fresh at Step 1) whenever modal opens
  createEffect(
    () => props.open,
    (isOpen) => {
      if (isOpen) {
        setExpandedCards({});
        setAiError(null);
        setShowHostPlusMessage(false);
        setAppliedFlash(null);

        const checkpoint = untrack(() => props.resumeCheckpoint ?? null);
        const currentStrategy = untrack(() => props.strategy);
        const withAdvanced = checkpoint
          ? Boolean(checkpoint.includeAdvanced)
          : untrack(() => hasCustomAdvancedOverrides(props.aiPricingProfile));
        setIncludeAdvanced(withAdvanced);

        if (checkpoint) {
          const restoredSteps = computeStepsList(currentStrategy, withAdvanced);
          const idx = restoredSteps.indexOf(checkpoint.stepId);
          setStepIndex(idx >= 0 ? idx : 0);
          setResumedBanner(idx > 0);
        } else {
          setStepIndex(0);
          setResumedBanner(false);
        }
      }
    }
  );

  const steps = createMemo<WizardStepId[]>(() =>
    computeStepsList(props.strategy, includeAdvanced())
  );

  const safeStepIndex = createMemo(() =>
    Math.min(Math.max(0, stepIndex()), Math.max(0, steps().length - 1))
  );

  const currentStepId = createMemo<WizardStepId>(() => steps()[safeStepIndex()] ?? "baseRate");

  // Reset expanded details & applied badge whenever changing step
  createEffect(
    () => currentStepId(),
    () => {
      setExpandedCards({});
      setAppliedFlash(null);
    }
  );

  const guideContext = createMemo<PricingGuideContext>(() => ({
    city: props.city,
    stateProvince: props.stateProvince,
    propertyType: props.propertyType,
    bedrooms: props.bedrooms,
    bathrooms: props.bathrooms,
    maxGuests: props.maxGuests,
    baseRateDollars: Number(props.baseRateDollars) || 0,
    strategy: props.strategy,
    profile: props.aiPricingProfile,
    estimate: effectiveEstimate(),
    isHostPlus: props.isHostPlus,
  }));

  const currentFieldInfo = createMemo(() => {
    const id = currentStepId();
    if (id === "advancedGate" || id === "summary") return null;
    return getPricingGuideFieldInfo(id, guideContext());
  });

  const progressPercent = createMemo(() => {
    const total = steps().length;
    if (total <= 1) return 100;
    return Math.round(((safeStepIndex() + 1) / total) * 100);
  });

  const toggleDetailCard = (key: string) => {
    setExpandedCards((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const triggerAppliedFlash = (label = "Applied AI recommendation") => {
    setAppliedFlash(label);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        setAppliedFlash((curr) => (curr === label ? null : curr));
      }, 2200);
    }
  };

  const handleLoadLiveAi = async () => {
    setAiError(null);
    if (!props.isHostPlus) {
      setShowHostPlusMessage(true);
      return;
    }
    if (!props.onLoadLiveAiEstimate) return;
    setLoadingAi(true);
    setShowHostPlusMessage(false);
    try {
      const est = await props.onLoadLiveAiEstimate();
      if (est) {
        setLocalEstimate(est);
      }
    } catch (err) {
      if ((err as { code?: string })?.code === "HOST_PLUS_REQUIRED") {
        setShowHostPlusMessage(true);
        return;
      }
      setAiError(
        err instanceof Error ? err.message : "Unable to load live AI recommendations right now."
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const updateProfile = (patch: Partial<AiPricingProfile>) => {
    props.onAiPricingProfileChange({
      ...props.aiPricingProfile,
      ...patch,
      profileVersion: 1,
      completedAt: new Date().toISOString(),
    });
  };

  const updateAdvanced = (patch: Partial<AiPricingAdvancedOverrides>) => {
    const prevAdv = props.aiPricingProfile.advancedOverrides ?? {};
    updateProfile({
      advancedOverrides: {
        ...prevAdv,
        ...patch,
      },
    });
  };

  const toggleBooster = (id: ValueBooster) => {
    const current = props.aiPricingProfile.valueBoosters ?? [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    updateProfile({ valueBoosters: next });
  };

  const toggleWeekendDay = (day: number) => {
    const current = props.weekendDays;
    if (current.includes(day)) {
      if (current.length <= 1) return;
      props.onWeekendDaysChange(current.filter((d) => d !== day));
    } else {
      props.onWeekendDaysChange([...current, day].sort((a, b) => a - b));
    }
  };

  const toggleAllowedDay = (
    field: "allowedCheckInDays" | "allowedCheckOutDays",
    day: number
  ) => {
    const current = props.aiPricingProfile.advancedOverrides?.[field] ?? [0, 1, 2, 3, 4, 5, 6];
    let next: number[];
    if (current.includes(day)) {
      if (current.length <= 1) return;
      next = current.filter((d) => d !== day);
    } else {
      next = [...current, day].sort((a, b) => a - b);
    }
    updateAdvanced({ [field]: next.length === 7 ? null : next });
  };

  const updateDayOfWeekPercent = (day: number, raw: string) => {
    const prev = { ...(props.aiPricingProfile.advancedOverrides?.dayOfWeekAdjustments ?? {}) };
    if (!raw.trim()) {
      delete prev[day];
    } else {
      const parsed = Math.max(-40, Math.min(60, Math.round(Number(raw) || 0)));
      prev[day] = parsed;
    }
    updateAdvanced({
      dayOfWeekAdjustments: Object.keys(prev).length > 0 ? prev : null,
    });
  };

  const handleSelectStrategyInWizard = (next: PricingStrategyType) => {
    if (next === "AI_DYNAMIC" && !props.isHostPlus) {
      setShowHostPlusMessage(true);
      return;
    }
    setShowHostPlusMessage(false);
    props.onStrategyChange(next);
    if (next === "AI_DYNAMIC" && !props.aiMinRateDollars.trim()) {
      const recFloor = getRecommendedMinFloorDollars(guideContext());
      props.onAiMinRateDollarsChange(String(recFloor));
    }
  };

  const applyAiRecommendationForStep = (step: WizardStepId) => {
    const ctx = guideContext();
    switch (step) {
      case "baseRate":
        props.onBaseRateDollarsChange(String(getRecommendedBaseDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "cleaningFee":
        props.onCleaningFeeDollarsChange(String(getRecommendedCleaningDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "securityDeposit":
        props.onSecurityDepositDollarsChange(String(getRecommendedDepositDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "pricingStrategy":
        if (props.isHostPlus) {
          handleSelectStrategyInWizard("AI_DYNAMIC");
          triggerAppliedFlash("Selected AI Smart Pricing Agent");
        } else {
          handleSelectStrategyInWizard("SMART_BALANCED");
          triggerAppliedFlash("Selected Full Dynamic Strategy");
        }
        break;
      case "minNights":
        props.onMinNightsChange(getRecommendedMinNights(ctx));
        triggerAppliedFlash();
        break;
      case "maxNights":
        props.onMaxNightsChange(getRecommendedMaxNights(ctx));
        triggerAppliedFlash();
        break;
      case "weekendRate":
        props.onWeekendRateDollarsChange(String(getRecommendedWeekendDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "weekendDays":
        props.onWeekendDaysChange([5, 6]);
        triggerAppliedFlash("Set to Fri & Sat");
        break;
      case "weeklyDiscount":
        props.onWeeklyDiscountPercentChange(getRecommendedWeeklyDiscount(ctx));
        triggerAppliedFlash();
        break;
      case "monthlyDiscount":
        props.onMonthlyDiscountPercentChange(getRecommendedMonthlyDiscount(ctx));
        triggerAppliedFlash();
        break;
      case "aiOffset":
        props.onAiPriceAdjustmentTypeChange("DOLLARS");
        props.onAiPriceAdjustmentValueChange(0);
        triggerAppliedFlash("Set offset to $0");
        break;
      case "aiMinFloor":
        props.onAiMinRateDollarsChange(String(getRecommendedMinFloorDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "aiMaxCeiling":
        props.onAiMaxRateDollarsChange(String(getRecommendedMaxCeilingDollars(ctx)));
        triggerAppliedFlash();
        break;
      case "propertyTier":
        updateProfile({ propertyTier: "MIDSCALE" });
        triggerAppliedFlash("Set to Midscale");
        break;
      case "pricingGoal":
        updateProfile({ pricingGoal: "BALANCED_REVPAR" });
        triggerAppliedFlash("Set to Balanced Revenue");
        break;
      case "lastMinuteMode":
        updateProfile({ lastMinuteMode: "MARKET_DRIVEN" });
        triggerAppliedFlash("Set to Market-Driven");
        break;
      case "orphanGapMode":
        updateProfile({ orphanGapMode: "AUTO_FILL" });
        triggerAppliedFlash("Set to Auto-Fill Gaps");
        break;
      case "farOutMode":
        updateProfile({ farOutMode: "PREMIUM" });
        triggerAppliedFlash("Set to Hold Premium (+10%)");
        break;
      case "stayMixAndPerks":
        updateProfile({ stayMix: "SHORT_TERM" });
        triggerAppliedFlash("Set Stay Mix to Short-Term");
        break;
      case "advAutoCalibration":
        updateAdvanced({ autoCalibrationMode: "AUTO" });
        triggerAppliedFlash("Set to Auto-Calibrate");
        break;
      case "advSeasonalitySwing":
        updateAdvanced({ seasonalitySensitivity: null });
        triggerAppliedFlash("Set to Recommended");
        break;
      case "advDemandSensitivity":
        updateAdvanced({ demandSensitivity: null });
        triggerAppliedFlash("Set to Recommended");
        break;
      case "advPriceRounding":
        updateAdvanced({ priceRounding: null });
        triggerAppliedFlash("Set to Exact ($1)");
        break;
      case "advLeadTimeOverrides":
        updateAdvanced({
          customLastMinuteMaxDiscountPercent: null,
          customLastMinuteWindowDays: null,
          customFarOutPremiumPercent: null,
          customOrphanDiscountPercent: null,
        });
        triggerAppliedFlash("Reset to Auto from Profile");
        break;
      case "advFloorGuardrails":
        updateAdvanced({
          minWeekendRateCents: null,
          minFarOutWindowDays: null,
          minFarOutWeekdayRateCents: null,
          minFarOutWeekendRateCents: null,
        });
        triggerAppliedFlash("Cleared tiered floors (using Base Floor)");
        break;
      case "advDynamicMinStayAndPacing":
        updateAdvanced({
          dynamicMinStayMode: null,
          bookingRecencyDiscountEnabled: null,
          launchRampEnabled: true,
          launchRampDiscountPercent: 10,
        });
        triggerAppliedFlash("Applied recommended automation settings");
        break;
      case "advDayOfWeekAndCheckInOut":
        updateAdvanced({
          dayOfWeekAdjustments: null,
          allowedCheckInDays: null,
          allowedCheckOutDays: null,
        });
        triggerAppliedFlash("Reset to Auto 7-day curve & all days allowed");
        break;
      default:
        break;
    }
  };

  const handleAddQuickOverride = () => {
    setNewOvError(null);
    if (!newOvStart() || !newOvEnd()) {
      setNewOvError("Choose both a start date and an end date.");
      return;
    }
    if (newOvEnd() < newOvStart()) {
      setNewOvError("End date must be on or after the start date.");
      return;
    }
    const rateNum = Number(newOvRate());
    if (!Number.isFinite(rateNum) || rateNum < 1) {
      setNewOvError("Enter a nightly rate of at least $1.");
      return;
    }
    props.onAddOverride({
      startDate: newOvStart(),
      endDate: newOvEnd(),
      nightlyRateCents: Math.round(rateNum * 100),
      label: newOvLabel().trim() || null,
      minNights: null,
      pricingMode: "FIXED",
      repeatAnnually: false,
    });
    setNewOvLabel("");
    setNewOvStart("");
    setNewOvEnd("");
    setNewOvRate("");
  };

  const canGoBack = () => safeStepIndex() > 0;
  const isLastStep = () => safeStepIndex() >= steps().length - 1;

  const goBack = () => {
    if (canGoBack()) {
      setStepIndex(safeStepIndex() - 1);
    }
  };

  const goNext = () => {
    if (!isLastStep()) {
      setStepIndex(safeStepIndex() + 1);
    } else {
      props.onComplete?.();
      props.onClose();
    }
  };

  const handleFinishLater = () => {
    const stepId = currentStepId();
    const info = currentFieldInfo();
    const stepTitle =
      stepId === "advancedGate"
        ? "Optional Advanced AI Settings"
        : stepId === "summary"
          ? "Final Pricing Review"
          : info?.title ?? "Pricing Setup";

    const checkpoint: PricingGuideCheckpoint = {
      stepId,
      stepTitle,
      stepNumber: safeStepIndex() + 1,
      totalSteps: steps().length,
      includeAdvanced: includeAdvanced(),
      savedAt: new Date().toISOString(),
      pricingSnapshot: {
        baseRateDollars: props.baseRateDollars,
        cleaningFeeDollars: props.cleaningFeeDollars,
        securityDepositDollars: props.securityDepositDollars,
        strategy: props.strategy,
        minNights: props.minNights,
        maxNights: props.maxNights,
        weekendRateDollars: props.weekendRateDollars,
        weekendDays: [...props.weekendDays],
        weeklyDiscountPercent: props.weeklyDiscountPercent,
        monthlyDiscountPercent: props.monthlyDiscountPercent,
        rateOverrides: props.rateOverrides.map((ov) => ({ ...ov })),
        aiPriceAdjustmentType: props.aiPriceAdjustmentType,
        aiPriceAdjustmentValue: props.aiPriceAdjustmentValue,
        aiMinRateDollars: props.aiMinRateDollars,
        aiMaxRateDollars: props.aiMaxRateDollars,
        aiPricingProfile: {
          ...props.aiPricingProfile,
          valueBoosters: [...(props.aiPricingProfile.valueBoosters ?? [])],
          advancedOverrides: props.aiPricingProfile.advancedOverrides
            ? { ...props.aiPricingProfile.advancedOverrides }
            : null,
        },
      },
    };
    props.onFinishLater?.(checkpoint);
    props.onClose();
  };

  const handleRestartWizard = () => {
    setIncludeAdvanced(false);
    setStepIndex(0);
    setResumedBanner(false);
    props.onRestart?.();
  };

  const goToSummary = () => {
    const idx = steps().indexOf("summary");
    if (idx >= 0) setStepIndex(idx);
  };

  const isOptionalStep = () => {
    const info = currentFieldInfo();
    return Boolean(info?.optional);
  };

  const sectionBadgeLabel = (section: string) => {
    switch (section) {
      case "CORE":
        return "Core Rates & Fees";
      case "STRATEGY":
        return "Strategy & Stay Rules";
      case "AI_CORE":
        return "AI Smart Pricing";
      case "AI_ADVANCED":
        return "Optional Advanced AI";
      default:
        return "Pricing Guide";
    }
  };

  const adv = () => props.aiPricingProfile.advancedOverrides ?? {};
  let bodyScrollEl: HTMLDivElement | undefined;

  createEffect(
    () => safeStepIndex(),
    () => {
      if (bodyScrollEl) {
        bodyScrollEl.scrollTop = 0;
      }
    }
  );

  return (
    <Show when={props.open}>
      <div
        class="modal modal-open z-50"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-guide-wizard-title"
      >
        <div class="modal-box max-w-3xl w-11/12 h-[88vh] sm:h-[85vh] max-h-[820px] flex flex-col p-0 overflow-hidden border border-base-300 shadow-2xl">
          {/* Top Header */}
          <div class="px-5 py-3.5 border-b border-base-300 bg-base-200/60 flex items-center justify-between gap-3 shrink-0">
            <div class="min-w-0">
              <h3
                id="pricing-guide-wizard-title"
                class="font-bold text-sm sm:text-base flex items-center gap-2"
              >
                <Compass class="w-4 h-4 text-primary shrink-0" />
                <span>Nightly Rate & Fees — Guided Setup</span>
              </h3>
              <div class="flex flex-wrap items-center gap-2 mt-1">
                <span class="text-[11px] opacity-75">
                  Step {safeStepIndex() + 1} of {steps().length}
                </span>
                <Show when={currentFieldInfo()}>
                  {(info) => (
                    <span class="badge badge-outline badge-xs">
                      {sectionBadgeLabel(info().section)}
                    </span>
                  )}
                </Show>
                <Show when={isOptionalStep()}>
                  <span class="badge badge-ghost badge-xs">Optional</span>
                </Show>
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <Show when={props.onLoadLiveAiEstimate}>
                <Show
                  when={effectiveEstimate()}
                  fallback={
                    <button
                      type="button"
                      class="btn btn-secondary btn-xs gap-1"
                      disabled={loadingAi()}
                      onClick={() => void handleLoadLiveAi()}
                    >
                      <Show
                        when={loadingAi()}
                        fallback={<Sparkles class="w-3.5 h-3.5" />}
                      >
                        <span class="loading loading-spinner loading-xs" />
                      </Show>
                      <span class="hidden sm:inline">Load Live AI Prices</span>
                      <span class="sm:hidden">Live AI</span>
                    </button>
                  }
                >
                  <span class="badge badge-success badge-sm gap-1 text-[11px]">
                    <Sparkles class="w-3 h-3" /> Live AI Loaded
                  </span>
                </Show>
              </Show>
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-circle"
                aria-label="Close Pricing Guide"
                onClick={() => props.onClose()}
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div class="w-full bg-base-200 h-1.5 shrink-0">
            <div
              class="bg-primary h-1.5 transition-all duration-200"
              style={{ width: `${progressPercent()}%` }}
            />
          </div>

          {/* Scrollable Body */}
          <div
            ref={(el) => {
              bodyScrollEl = el;
            }}
            class="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4"
          >
            {/* Resumed Checkpoint Notice */}
            <Show when={resumedBanner()}>
              <div class="alert alert-info text-xs py-2 flex items-center justify-between gap-2">
                <span class="flex items-center gap-1.5">
                  <Bookmark class="w-3.5 h-3.5 shrink-0" />
                  Picked up where you left off (Step {safeStepIndex() + 1} of {steps().length}).
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs gap-1 shrink-0"
                  onClick={() => handleRestartWizard()}
                >
                  <RotateCcw class="w-3 h-3" /> Start Over
                </button>
              </div>
            </Show>

            {/* Host Plus Gate Alert (shown when Free user tries an AI feature) */}
            <Show when={showHostPlusMessage()}>
              <div class="alert alert-warning text-xs py-2.5 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <Crown class="w-4 h-4 shrink-0" />
                  <span>
                    To use this feature, you have to be a <strong>Host Plus</strong> member. You can
                    still continue through the guide using our property-calibrated benchmarks.
                  </span>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <a href={upgradeHref()} class="btn btn-warning btn-xs">
                    Upgrade
                  </a>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-circle"
                    aria-label="Dismiss Host Plus message"
                    onClick={() => setShowHostPlusMessage(false)}
                  >
                    <X class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Show>

            <Show when={aiError()}>
              <div class="alert alert-error text-xs py-2">
                <span>{aiError()}</span>
              </div>
            </Show>

            {/* STEP: ADVANCED DECISION GATE */}
            <Show when={currentStepId() === "advancedGate"}>
              <div class="space-y-4 py-2">
                <div class="flex items-start gap-3">
                  <div class="p-2.5 rounded-xl bg-secondary/15 text-secondary shrink-0">
                    <Sliders class="w-5 h-5" />
                  </div>
                  <div>
                    <div class="flex items-center gap-2">
                      <h4 class="font-bold text-base">Optional: Advanced AI Customizations</h4>
                      <span class="badge badge-secondary badge-outline badge-xs">Optional</span>
                    </div>
                    <p class="text-xs opacity-80 mt-1 leading-relaxed">
                      You've finished all the essential pricing settings! The remaining 8 steps cover
                      optional power-user overrides (auto-calibration mode, seasonality swing,
                      tiered weekend/far-out floors, dynamic min-stay cascades, and per-day-of-week
                      adjustments). Most hosts leave these on Auto and finish right here.
                    </p>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    class="card text-left border-2 border-primary bg-primary/5 hover:bg-primary/10 transition p-4 space-y-1.5"
                    onClick={() => {
                      const gateIdx = steps().indexOf("advancedGate");
                      setIncludeAdvanced(false);
                      setStepIndex(gateIdx >= 0 ? gateIdx + 1 : steps().length - 1);
                    }}
                  >
                    <div class="flex items-center justify-between">
                      <span class="font-bold text-sm text-primary">
                        Skip Optional Advanced Settings
                      </span>
                      <span class="badge badge-primary badge-xs">Recommended</span>
                    </div>
                    <p class="text-xs opacity-80 leading-relaxed">
                      Keep smart AI defaults for all advanced rules and go straight to your final
                      pricing review. You can tweak them anytime later.
                    </p>
                  </button>

                  <button
                    type="button"
                    class="card text-left border border-base-300 bg-base-100 hover:border-secondary/60 transition p-4 space-y-1.5"
                    onClick={() => {
                      const gateIdx = steps().indexOf("advancedGate");
                      setIncludeAdvanced(true);
                      setStepIndex(gateIdx >= 0 ? gateIdx + 1 : safeStepIndex() + 1);
                    }}
                  >
                    <div class="flex items-center justify-between">
                      <span class="font-bold text-sm">Customize Advanced AI Settings</span>
                      <span class="badge badge-ghost badge-xs">8 optional steps</span>
                    </div>
                    <p class="text-xs opacity-80 leading-relaxed">
                      Walk through each optional advanced setting with explanations, AI
                      recommendations, and the ability to skip any individual step.
                    </p>
                  </button>
                </div>
              </div>
            </Show>

            {/* STEP: FINAL SUMMARY */}
            <Show when={currentStepId() === "summary"}>
              <div class="space-y-4">
                <div class="flex items-center gap-2.5">
                  <div class="p-2 rounded-full bg-success/15 text-success">
                    <Check class="w-5 h-5" />
                  </div>
                  <div>
                    <h4 class="font-bold text-base">Your Nightly Rate & Fees Summary</h4>
                    <p class="text-xs opacity-75">
                      Every change you made is already synced to the form. Click any item to jump
                      back and edit it, or click <strong>Done</strong> to return to the listing.
                    </p>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <button
                    type="button"
                    class="text-left rounded-lg border border-base-300 bg-base-100 hover:border-primary p-3"
                    onClick={() => setStepIndex(steps().indexOf("baseRate"))}
                  >
                    <div class="text-[11px] opacity-70">Base Nightly Rate</div>
                    <div class="font-bold text-base mt-0.5">
                      ${Number(props.baseRateDollars || 0).toLocaleString("en-US")}/nt
                    </div>
                  </button>
                  <button
                    type="button"
                    class="text-left rounded-lg border border-base-300 bg-base-100 hover:border-primary p-3"
                    onClick={() => setStepIndex(steps().indexOf("cleaningFee"))}
                  >
                    <div class="text-[11px] opacity-70">Cleaning Fee</div>
                    <div class="font-bold text-base mt-0.5">
                      ${Number(props.cleaningFeeDollars || 0).toLocaleString("en-US")}
                    </div>
                  </button>
                  <button
                    type="button"
                    class="text-left rounded-lg border border-base-300 bg-base-100 hover:border-primary p-3"
                    onClick={() => setStepIndex(steps().indexOf("securityDeposit"))}
                  >
                    <div class="text-[11px] opacity-70">Security Deposit</div>
                    <div class="font-bold text-base mt-0.5">
                      ${Number(props.securityDepositDollars || 0).toLocaleString("en-US")}
                    </div>
                  </button>
                </div>

                <div class="rounded-lg border border-base-300 bg-base-200/40 p-3.5 space-y-2 text-xs">
                  <div class="flex items-center justify-between">
                    <span class="opacity-75">Pricing Strategy</span>
                    <span class="font-semibold">{getPricingStrategyLabel(props.strategy)}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="opacity-75">Stay Length Rules</span>
                    <span class="font-semibold">
                      {props.minNights}–{props.maxNights} nights
                    </span>
                  </div>
                  <Show
                    when={
                      strategySupportsWeekendRates(props.strategy) &&
                      props.strategy !== "AI_DYNAMIC"
                    }
                  >
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">Weekend Rate</span>
                      <span class="font-semibold">
                        {props.weekendRateDollars ? `$${props.weekendRateDollars}/nt` : "Not set"}
                      </span>
                    </div>
                  </Show>
                  <Show when={strategySupportsLengthOfStayDiscounts(props.strategy)}>
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">Length-of-Stay Discounts</span>
                      <span class="font-semibold">
                        Weekly {props.weeklyDiscountPercent}% · Monthly{" "}
                        {props.monthlyDiscountPercent}%
                      </span>
                    </div>
                  </Show>
                  <Show when={strategySupportsSeasonalOverrides(props.strategy)}>
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">Seasonal / Holiday Windows</span>
                      <span class="font-semibold">
                        {props.rateOverrides.length} configured
                      </span>
                    </div>
                  </Show>
                  <Show when={props.strategy === "AI_DYNAMIC"}>
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">AI Floor / Ceiling</span>
                      <span class="font-semibold">
                        Floor: {props.aiMinRateDollars ? `$${props.aiMinRateDollars}` : "Required"}{" "}
                        · Ceiling:{" "}
                        {props.aiMaxRateDollars ? `$${props.aiMaxRateDollars}` : "No cap"}
                      </span>
                    </div>
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">AI Profile</span>
                      <span class="font-semibold">
                        {
                          PROPERTY_TIER_OPTIONS.find(
                            (o) => o.id === props.aiPricingProfile.propertyTier
                          )?.label
                        }{" "}
                        ·{" "}
                        {
                          PRICING_GOAL_OPTIONS.find(
                            (o) => o.id === props.aiPricingProfile.pricingGoal
                          )?.label
                        }
                      </span>
                    </div>
                    <div class="flex items-center justify-between">
                      <span class="opacity-75">Advanced AI Customizations</span>
                      <span class="font-semibold">
                        {hasCustomAdvancedOverrides(props.aiPricingProfile)
                          ? "Custom overrides active"
                          : "Smart AI defaults"}
                      </span>
                    </div>
                  </Show>
                </div>
              </div>
            </Show>

            {/* REGULAR FIELD STEPS */}
            <Show when={currentFieldInfo()}>
              {(info) => (
                <div class="space-y-3.5">
                  {/* Step Title & Interactive Input Area */}
                  <div class="rounded-xl border border-primary/25 bg-base-200/35 p-4 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <h4 class="font-bold text-base flex items-center gap-2">
                        <span>{info().title}</span>
                        <Show when={info().optional}>
                          <span class="badge badge-ghost badge-xs font-normal">Optional</span>
                        </Show>
                      </h4>
                      <Show when={appliedFlash()}>
                        {(msg) => (
                          <span class="badge badge-success badge-sm gap-1 text-[11px]">
                            <Check class="w-3 h-3" /> {msg()}
                          </span>
                        )}
                      </Show>
                    </div>

                    {/* Interactive Control Switch */}
                    <div>
                      {/* 1. Base Nightly Rate */}
                      <Show when={currentStepId() === "baseRate"}>
                        <div class="space-y-2.5">
                          <label class="form-control max-w-xs">
                            <span class="label-text text-xs font-semibold mb-1">
                              Your Base Nightly Rate (USD)
                            </span>
                            <input
                              type="number"
                              min={1}
                              step="1"
                              class="input input-bordered input-sm w-full"
                              value={props.baseRateDollars}
                              onInput={(e) => props.onBaseRateDollarsChange(e.currentTarget.value)}
                            />
                          </label>
                          <Show when={effectiveEstimate()?.positioningTiers}>
                            {(tiers) => (
                              <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span class="opacity-70">Quick AI tiers:</span>
                                <button
                                  type="button"
                                  class="btn btn-outline btn-xs"
                                  onClick={() => {
                                    props.onBaseRateDollarsChange(
                                      String(Math.round(tiers().conservativeRateCents / 100))
                                    );
                                    triggerAppliedFlash("Applied Conservative tier");
                                  }}
                                >
                                  Conservative $
                                  {Math.round(tiers().conservativeRateCents / 100)}
                                </button>
                                <button
                                  type="button"
                                  class="btn btn-secondary btn-outline btn-xs"
                                  onClick={() => {
                                    props.onBaseRateDollarsChange(
                                      String(Math.round(tiers().marketRateCents / 100))
                                    );
                                    triggerAppliedFlash("Applied Market tier");
                                  }}
                                >
                                  Market ${Math.round(tiers().marketRateCents / 100)}
                                </button>
                                <button
                                  type="button"
                                  class="btn btn-outline btn-xs"
                                  onClick={() => {
                                    props.onBaseRateDollarsChange(
                                      String(Math.round(tiers().premiumRateCents / 100))
                                    );
                                    triggerAppliedFlash("Applied Premium tier");
                                  }}
                                >
                                  Premium ${Math.round(tiers().premiumRateCents / 100)}
                                </button>
                              </div>
                            )}
                          </Show>
                        </div>
                      </Show>

                      {/* 2. Cleaning Fee */}
                      <Show when={currentStepId() === "cleaningFee"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Your Cleaning Fee (USD per stay)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.cleaningFeeDollars}
                            onInput={(e) =>
                              props.onCleaningFeeDollarsChange(e.currentTarget.value)
                            }
                          />
                        </label>
                      </Show>

                      {/* 3. Security Deposit */}
                      <Show when={currentStepId() === "securityDeposit"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Your Security Deposit (USD, handled separately)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.securityDepositDollars}
                            onInput={(e) =>
                              props.onSecurityDepositDollarsChange(e.currentTarget.value)
                            }
                          />
                        </label>
                      </Show>

                      {/* 4. Pricing Strategy */}
                      <Show when={currentStepId() === "pricingStrategy"}>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <For each={PRICING_STRATEGY_OPTIONS}>
                            {(opt) => {
                              const selected = () => props.strategy === opt.id;
                              return (
                                <button
                                  type="button"
                                  class={`text-left rounded-lg border p-2.5 transition ${
                                    selected()
                                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                                      : "border-base-300 bg-base-100 hover:border-primary/50"
                                  }`}
                                  onClick={() => handleSelectStrategyInWizard(opt.id)}
                                >
                                  <div class="flex items-center justify-between gap-1.5">
                                    <span class="text-xs font-bold">{opt.label}</span>
                                    <Show when={opt.requiresHostPlus}>
                                      <span class="badge badge-secondary badge-xs gap-0.5">
                                        <Crown class="w-2.5 h-2.5" /> Host Plus
                                      </span>
                                    </Show>
                                  </div>
                                  <div class="text-[11px] opacity-75 mt-0.5">{opt.tagline}</div>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </Show>

                      {/* 5. Minimum Stay */}
                      <Show when={currentStepId() === "minNights"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Minimum Stay (nights)
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.minNights}
                            onInput={(e) =>
                              props.onMinNightsChange(
                                Math.max(1, Math.min(365, Math.round(Number(e.currentTarget.value) || 1)))
                              )
                            }
                          />
                        </label>
                      </Show>

                      {/* 6. Maximum Stay */}
                      <Show when={currentStepId() === "maxNights"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Maximum Stay (nights)
                          </span>
                          <input
                            type="number"
                            min={props.minNights}
                            max={365}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.maxNights}
                            onInput={(e) =>
                              props.onMaxNightsChange(
                                Math.max(
                                  props.minNights,
                                  Math.min(365, Math.round(Number(e.currentTarget.value) || 30))
                                )
                              )
                            }
                          />
                        </label>
                      </Show>

                      {/* 7. Weekend Rate */}
                      <Show when={currentStepId() === "weekendRate"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Weekend Nightly Rate (USD)
                          </span>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            placeholder={String(getRecommendedWeekendDollars(guideContext()))}
                            value={props.weekendRateDollars}
                            onInput={(e) =>
                              props.onWeekendRateDollarsChange(e.currentTarget.value)
                            }
                          />
                        </label>
                      </Show>

                      {/* 8. Weekend Days */}
                      <Show when={currentStepId() === "weekendDays"}>
                        <div class="space-y-1.5">
                          <div class="text-xs font-semibold">Select Weekend Nights</div>
                          <div class="flex flex-wrap gap-1.5">
                            <For each={WEEKDAY_LABELS}>
                              {(item) => {
                                const active = () => props.weekendDays.includes(item.day);
                                return (
                                  <button
                                    type="button"
                                    class={`btn btn-xs ${
                                      active() ? "btn-primary" : "btn-outline border-base-300"
                                    }`}
                                    onClick={() => toggleWeekendDay(item.day)}
                                  >
                                    {item.label}
                                  </button>
                                );
                              }}
                            </For>
                          </div>
                        </div>
                      </Show>

                      {/* 9. Weekly Discount */}
                      <Show when={currentStepId() === "weeklyDiscount"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Weekly Discount (% for 7+ nights)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.weeklyDiscountPercent}
                            onInput={(e) =>
                              props.onWeeklyDiscountPercentChange(
                                Math.max(0, Math.min(60, Math.round(Number(e.currentTarget.value) || 0)))
                              )
                            }
                          />
                        </label>
                      </Show>

                      {/* 10. Monthly Discount */}
                      <Show when={currentStepId() === "monthlyDiscount"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Monthly Discount (% for 28+ nights)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={75}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.monthlyDiscountPercent}
                            onInput={(e) =>
                              props.onMonthlyDiscountPercentChange(
                                Math.max(0, Math.min(75, Math.round(Number(e.currentTarget.value) || 0)))
                              )
                            }
                          />
                        </label>
                      </Show>

                      {/* 11. Seasonal & Holiday Windows */}
                      <Show when={currentStepId() === "seasonalOverrides"}>
                        <div class="space-y-3">
                          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              class="input input-bordered input-xs w-full"
                              placeholder="Label (e.g. July 4th)"
                              value={newOvLabel()}
                              onInput={(e) => setNewOvLabel(e.currentTarget.value)}
                            />
                            <DateInput
                              size="xs"
                              ariaLabel="Season start date"
                              value={newOvStart()}
                              onChange={setNewOvStart}
                            />
                            <DateInput
                              size="xs"
                              align="right"
                              ariaLabel="Season end date"
                              value={newOvEnd()}
                              onChange={setNewOvEnd}
                            />
                            <div class="flex gap-1">
                              <input
                                type="number"
                                min={1}
                                step="1"
                                class="input input-bordered input-xs w-full"
                                placeholder="Rate ($)"
                                value={newOvRate()}
                                onInput={(e) => setNewOvRate(e.currentTarget.value)}
                              />
                              <button
                                type="button"
                                class="btn btn-primary btn-xs shrink-0"
                                onClick={() => handleAddQuickOverride()}
                              >
                                <Plus class="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <Show when={newOvError()}>
                            <div class="text-[11px] text-error">{newOvError()}</div>
                          </Show>
                          <Show
                            when={props.rateOverrides.length > 0}
                            fallback={
                              <p class="text-[11px] opacity-70">
                                No custom windows added yet — you can skip this step or add one
                                above.
                              </p>
                            }
                          >
                            <div class="space-y-1.5">
                              <For each={props.rateOverrides}>
                                {(ov) => (
                                  <div class="flex items-center justify-between gap-2 rounded-md border border-base-300 bg-base-100 px-2.5 py-1.5 text-xs">
                                    <div>
                                      <span class="font-semibold">
                                        {ov.label || "Seasonal Window"}
                                      </span>{" "}
                                      <span class="opacity-70">
                                        ({formatUsDate(ov.startDate)} to {formatUsDate(ov.endDate)})
                                      </span>{" "}
                                      — <strong>${Math.round(ov.nightlyRateCents / 100)}/nt</strong>
                                    </div>
                                    <button
                                      type="button"
                                      class="btn btn-ghost btn-xs text-error"
                                      aria-label="Remove seasonal window"
                                      onClick={() => props.onRemoveOverride(ov.id)}
                                    >
                                      <Trash2 class="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      </Show>

                      {/* 12. AI Offset */}
                      <Show when={currentStepId() === "aiOffset"}>
                        <div class="flex flex-wrap items-end gap-2">
                          <label class="form-control w-36">
                            <span class="label-text text-xs font-semibold mb-1">Offset Type</span>
                            <select
                              class="select select-bordered select-sm"
                              value={props.aiPriceAdjustmentType}
                              onChange={(e) =>
                                props.onAiPriceAdjustmentTypeChange(
                                  e.currentTarget.value as PriceAdjustmentType
                                )
                              }
                            >
                              <option value="DOLLARS">Fixed ($)</option>
                              <option value="PERCENT">Percentage (%)</option>
                            </select>
                          </label>
                          <label class="form-control w-40">
                            <span class="label-text text-xs font-semibold mb-1">
                              Offset Amount ({props.aiPriceAdjustmentType === "PERCENT" ? "%" : "$"})
                            </span>
                            <input
                              type="number"
                              step="1"
                              class="input input-bordered input-sm"
                              value={
                                props.aiPriceAdjustmentType === "PERCENT"
                                  ? props.aiPriceAdjustmentValue
                                  : Math.round(props.aiPriceAdjustmentValue / 100)
                              }
                              onInput={(e) => {
                                const raw = Number(e.currentTarget.value) || 0;
                                props.onAiPriceAdjustmentValueChange(
                                  props.aiPriceAdjustmentType === "PERCENT"
                                    ? Math.max(-50, Math.min(100, Math.round(raw)))
                                    : Math.round(raw * 100)
                                );
                              }}
                            />
                          </label>
                        </div>
                      </Show>

                      {/* 13. AI Min Floor */}
                      <Show when={currentStepId() === "aiMinFloor"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Minimum Acceptable Price Floor (USD — required)
                          </span>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            value={props.aiMinRateDollars}
                            onInput={(e) =>
                              props.onAiMinRateDollarsChange(e.currentTarget.value)
                            }
                          />
                        </label>
                      </Show>

                      {/* 14. AI Max Ceiling */}
                      <Show when={currentStepId() === "aiMaxCeiling"}>
                        <label class="form-control max-w-xs">
                          <span class="label-text text-xs font-semibold mb-1">
                            Maximum Price Ceiling (USD — leave blank for no cap)
                          </span>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            class="input input-bordered input-sm w-full"
                            placeholder={`e.g. ${getRecommendedMaxCeilingDollars(guideContext())}`}
                            value={props.aiMaxRateDollars}
                            onInput={(e) =>
                              props.onAiMaxRateDollarsChange(e.currentTarget.value)
                            }
                          />
                        </label>
                      </Show>

                      {/* 15. Property Tier */}
                      <Show when={currentStepId() === "propertyTier"}>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <For each={PROPERTY_TIER_OPTIONS}>
                            {(opt) => {
                              const active = () => props.aiPricingProfile.propertyTier === opt.id;
                              return (
                                <button
                                  type="button"
                                  class={`text-left rounded-lg border p-2.5 transition ${
                                    active()
                                      ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                      : "border-base-300 bg-base-100 hover:border-secondary/50"
                                  }`}
                                  onClick={() => updateProfile({ propertyTier: opt.id })}
                                >
                                  <div class="text-xs font-bold">{opt.label}</div>
                                  <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </Show>

                      {/* 16. Pricing Goal */}
                      <Show when={currentStepId() === "pricingGoal"}>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <For each={PRICING_GOAL_OPTIONS}>
                            {(opt) => {
                              const active = () => props.aiPricingProfile.pricingGoal === opt.id;
                              return (
                                <button
                                  type="button"
                                  class={`text-left rounded-lg border p-2.5 transition ${
                                    active()
                                      ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                      : "border-base-300 bg-base-100 hover:border-secondary/50"
                                  }`}
                                  onClick={() => updateProfile({ pricingGoal: opt.id })}
                                >
                                  <div class="text-xs font-bold">{opt.label}</div>
                                  <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </Show>

                      {/* 17. Last-Minute Mode */}
                      <Show when={currentStepId() === "lastMinuteMode"}>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <For each={LAST_MINUTE_MODE_OPTIONS}>
                            {(opt) => {
                              const active = () => props.aiPricingProfile.lastMinuteMode === opt.id;
                              return (
                                <button
                                  type="button"
                                  class={`text-left rounded-lg border p-2.5 transition ${
                                    active()
                                      ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                      : "border-base-300 bg-base-100 hover:border-secondary/50"
                                  }`}
                                  onClick={() => updateProfile({ lastMinuteMode: opt.id })}
                                >
                                  <div class="text-xs font-bold">{opt.label}</div>
                                  <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </Show>

                      {/* 18. Orphan Gap Mode */}
                      <Show when={currentStepId() === "orphanGapMode"}>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(
                            [
                              {
                                id: "AUTO_FILL" as OrphanGapMode,
                                label: "Auto-Fill Gaps",
                                hint: "Relax min-stay & discount trapped 1–2 night gaps",
                              },
                              {
                                id: "STRICT" as OrphanGapMode,
                                label: "Keep Min-Stay",
                                hint: "Keep standard minimum stay and rate on short gaps",
                              },
                            ] as const
                          ).map((opt) => (
                            <button
                              type="button"
                              class={`text-left rounded-lg border p-2.5 transition ${
                                props.aiPricingProfile.orphanGapMode === opt.id
                                  ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                  : "border-base-300 bg-base-100 hover:border-secondary/50"
                              }`}
                              onClick={() => updateProfile({ orphanGapMode: opt.id })}
                            >
                              <div class="text-xs font-bold">{opt.label}</div>
                              <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                            </button>
                          ))}
                        </div>
                      </Show>

                      {/* 19. Far-Out Mode */}
                      <Show when={currentStepId() === "farOutMode"}>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(
                            [
                              {
                                id: "PREMIUM" as FarOutMode,
                                label: "Hold Premium (+10%)",
                                hint: "Protect peak dates booked 90+ days ahead",
                              },
                              {
                                id: "STANDARD" as FarOutMode,
                                label: "Standard Rate",
                                hint: "No extra surcharge for early planners",
                              },
                            ] as const
                          ).map((opt) => (
                            <button
                              type="button"
                              class={`text-left rounded-lg border p-2.5 transition ${
                                props.aiPricingProfile.farOutMode === opt.id
                                  ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                  : "border-base-300 bg-base-100 hover:border-secondary/50"
                              }`}
                              onClick={() => updateProfile({ farOutMode: opt.id })}
                            >
                              <div class="text-xs font-bold">{opt.label}</div>
                              <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                            </button>
                          ))}
                        </div>
                      </Show>

                      {/* 20. Stay Mix & Standout Perks */}
                      <Show when={currentStepId() === "stayMixAndPerks"}>
                        <div class="space-y-3">
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <For each={STAY_MIX_OPTIONS}>
                              {(opt) => {
                                const active = () => props.aiPricingProfile.stayMix === opt.id;
                                return (
                                  <button
                                    type="button"
                                    class={`text-left rounded-lg border p-2.5 transition ${
                                      active()
                                        ? "border-secondary bg-secondary/15 ring-1 ring-secondary/40"
                                        : "border-base-300 bg-base-100 hover:border-secondary/50"
                                    }`}
                                    onClick={() => updateProfile({ stayMix: opt.id })}
                                  >
                                    <div class="text-xs font-bold">{opt.label}</div>
                                    <div class="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                                  </button>
                                );
                              }}
                            </For>
                          </div>
                          <div>
                            <div class="text-xs font-semibold mb-1.5">
                              Standout Perks (select any that apply)
                            </div>
                            <div class="flex flex-wrap gap-1.5">
                              <For each={VALUE_BOOSTER_OPTIONS}>
                                {(booster) => {
                                  const active = () =>
                                    (props.aiPricingProfile.valueBoosters ?? []).includes(
                                      booster.id
                                    );
                                  return (
                                    <button
                                      type="button"
                                      class={`btn btn-xs ${
                                        active() ? "btn-secondary" : "btn-outline border-base-300"
                                      }`}
                                      onClick={() => toggleBooster(booster.id)}
                                    >
                                      {booster.label}
                                    </button>
                                  );
                                }}
                              </For>
                            </div>
                          </div>
                        </div>
                      </Show>

                      {/* 21. Advanced: Auto-Calibration */}
                      <Show when={currentStepId() === "advAutoCalibration"}>
                        <select
                          class="select select-bordered select-sm max-w-xs w-full"
                          value={adv().autoCalibrationMode ?? "AUTO"}
                          onChange={(e) =>
                            updateAdvanced({
                              autoCalibrationMode: e.currentTarget.value as AutoCalibrationMode,
                            })
                          }
                        >
                          <option value="AUTO">Auto-Calibrate (Recommended)</option>
                          <option value="SUGGEST_ONLY">Suggest Only</option>
                          <option value="PAUSED">Paused</option>
                        </select>
                      </Show>

                      {/* 22. Advanced: Seasonality Swing */}
                      <Show when={currentStepId() === "advSeasonalitySwing"}>
                        <select
                          class="select select-bordered select-sm max-w-xs w-full"
                          value={adv().seasonalitySensitivity ?? "RECOMMENDED"}
                          onChange={(e) =>
                            updateAdvanced({
                              seasonalitySensitivity:
                                e.currentTarget.value === "RECOMMENDED"
                                  ? null
                                  : (e.currentTarget.value as SeasonalitySensitivity),
                            })
                          }
                        >
                          <option value="RECOMMENDED">Recommended (Full Market Curve)</option>
                          <option value="CONSERVATIVE">Conservative (Gentler Swings)</option>
                          <option value="AGGRESSIVE">Aggressive (Steeper Peak/Low)</option>
                          <option value="FLAT">Flat (Minimal Seasonal Swing)</option>
                        </select>
                      </Show>

                      {/* 23. Advanced: Event & Demand Sensitivity */}
                      <Show when={currentStepId() === "advDemandSensitivity"}>
                        <select
                          class="select select-bordered select-sm max-w-xs w-full"
                          value={adv().demandSensitivity ?? "RECOMMENDED"}
                          onChange={(e) =>
                            updateAdvanced({
                              demandSensitivity:
                                e.currentTarget.value === "RECOMMENDED"
                                  ? null
                                  : (e.currentTarget.value as DemandSensitivity),
                            })
                          }
                        >
                          <option value="RECOMMENDED">Recommended (Balanced Event Spikes)</option>
                          <option value="HIGH">High (Max Spike on Major Events)</option>
                          <option value="LOW">Low (Smaller Event Bumps)</option>
                          <option value="OFF">Off (Ignore Local Events)</option>
                        </select>
                      </Show>

                      {/* 24. Advanced: Price Rounding */}
                      <Show when={currentStepId() === "advPriceRounding"}>
                        <select
                          class="select select-bordered select-sm max-w-xs w-full"
                          value={adv().priceRounding ?? "NEAREST_1"}
                          onChange={(e) =>
                            updateAdvanced({
                              priceRounding:
                                e.currentTarget.value === "NEAREST_1"
                                  ? null
                                  : (e.currentTarget.value as PriceRoundingMode),
                            })
                          }
                        >
                          <option value="NEAREST_1">Exact ($1 — Default)</option>
                          <option value="NEAREST_5">Nearest $5 (e.g. $185, $190)</option>
                          <option value="PSYCHOLOGICAL_99">Ending in 9 (e.g. $179, $189)</option>
                        </select>
                      </Show>

                      {/* 25. Advanced: Lead-Time & Orphan Overrides */}
                      <Show when={currentStepId() === "advLeadTimeOverrides"}>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Last-Min Max %
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              class="input input-bordered input-xs"
                              placeholder="Auto"
                              value={adv().customLastMinuteMaxDiscountPercent ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  customLastMinuteMaxDiscountPercent: e.currentTarget.value.trim()
                                    ? Math.max(0, Math.min(50, Math.round(Number(e.currentTarget.value))))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Last-Min Window (d)
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={45}
                              class="input input-bordered input-xs"
                              placeholder="14"
                              value={adv().customLastMinuteWindowDays ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  customLastMinuteWindowDays: e.currentTarget.value.trim()
                                    ? Math.max(1, Math.min(45, Math.round(Number(e.currentTarget.value))))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Far-Out Premium +%
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={40}
                              class="input input-bordered input-xs"
                              placeholder="Auto"
                              value={adv().customFarOutPremiumPercent ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  customFarOutPremiumPercent: e.currentTarget.value.trim()
                                    ? Math.max(0, Math.min(40, Math.round(Number(e.currentTarget.value))))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Orphan Gap %
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={40}
                              class="input input-bordered input-xs"
                              placeholder="Auto"
                              value={adv().customOrphanDiscountPercent ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  customOrphanDiscountPercent: e.currentTarget.value.trim()
                                    ? Math.max(0, Math.min(40, Math.round(Number(e.currentTarget.value))))
                                    : null,
                                })
                              }
                            />
                          </label>
                        </div>
                      </Show>

                      {/* 26. Advanced: Floor Guardrails */}
                      <Show when={currentStepId() === "advFloorGuardrails"}>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Min Weekend ($)
                            </span>
                            <input
                              type="number"
                              min={1}
                              class="input input-bordered input-xs"
                              placeholder="Base Floor"
                              value={
                                typeof adv().minWeekendRateCents === "number"
                                  ? Math.round(adv().minWeekendRateCents! / 100)
                                  : ""
                              }
                              onInput={(e) =>
                                updateAdvanced({
                                  minWeekendRateCents: e.currentTarget.value.trim()
                                    ? Math.max(100, Math.round(Number(e.currentTarget.value) * 100))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Far-Out Starts (d)
                            </span>
                            <input
                              type="number"
                              min={7}
                              max={365}
                              class="input input-bordered input-xs"
                              placeholder="30"
                              value={adv().minFarOutWindowDays ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  minFarOutWindowDays: e.currentTarget.value.trim()
                                    ? Math.max(7, Math.min(365, Math.round(Number(e.currentTarget.value))))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Far-Out Weekday ($)
                            </span>
                            <input
                              type="number"
                              min={1}
                              class="input input-bordered input-xs"
                              placeholder="Base Floor"
                              value={
                                typeof adv().minFarOutWeekdayRateCents === "number"
                                  ? Math.round(adv().minFarOutWeekdayRateCents! / 100)
                                  : ""
                              }
                              onInput={(e) =>
                                updateAdvanced({
                                  minFarOutWeekdayRateCents: e.currentTarget.value.trim()
                                    ? Math.max(100, Math.round(Number(e.currentTarget.value) * 100))
                                    : null,
                                })
                              }
                            />
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Far-Out Weekend ($)
                            </span>
                            <input
                              type="number"
                              min={1}
                              class="input input-bordered input-xs"
                              placeholder="Base Floor"
                              value={
                                typeof adv().minFarOutWeekendRateCents === "number"
                                  ? Math.round(adv().minFarOutWeekendRateCents! / 100)
                                  : ""
                              }
                              onInput={(e) =>
                                updateAdvanced({
                                  minFarOutWeekendRateCents: e.currentTarget.value.trim()
                                    ? Math.max(100, Math.round(Number(e.currentTarget.value) * 100))
                                    : null,
                                })
                              }
                            />
                          </label>
                        </div>
                      </Show>

                      {/* 27. Advanced: Dynamic Min-Stay, Recency & Launch Ramp */}
                      <Show when={currentStepId() === "advDynamicMinStayAndPacing"}>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Dynamic Min-Stay
                            </span>
                            <select
                              class="select select-bordered select-xs"
                              value={adv().dynamicMinStayMode ?? "OFF"}
                              onChange={(e) =>
                                updateAdvanced({
                                  dynamicMinStayMode:
                                    e.currentTarget.value === "OFF"
                                      ? null
                                      : (e.currentTarget.value as DynamicMinStayMode),
                                })
                              }
                            >
                              <option value="OFF">Off (Fixed Min Stay)</option>
                              <option value="BALANCED">Balanced Cascade</option>
                              <option value="STRICT_FAR_OUT">Protect Peak Far-Out</option>
                            </select>
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Booking Recency Nudge
                            </span>
                            <select
                              class="select select-bordered select-xs"
                              value={
                                adv().bookingRecencyDiscountEnabled === false ? "OFF" : "AUTO"
                              }
                              onChange={(e) =>
                                updateAdvanced({
                                  bookingRecencyDiscountEnabled:
                                    e.currentTarget.value === "OFF" ? false : null,
                                })
                              }
                            >
                              <option value="AUTO">Auto (-5% to -15% on cold streaks)</option>
                              <option value="OFF">Off</option>
                            </select>
                          </label>
                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              New Listing Launch Ramp
                            </span>
                            <select
                              class="select select-bordered select-xs"
                              value={
                                adv().launchRampEnabled
                                  ? String(adv().launchRampDiscountPercent ?? 10)
                                  : "OFF"
                              }
                              onChange={(e) => {
                                const val = e.currentTarget.value;
                                updateAdvanced({
                                  launchRampEnabled: val !== "OFF",
                                  launchRampDiscountPercent: val === "OFF" ? null : Number(val),
                                });
                              }}
                            >
                              <option value="OFF">Off</option>
                              <option value="10">On (-10% first 3 stays)</option>
                              <option value="15">On (-15% first 3 stays)</option>
                            </select>
                          </label>
                        </div>
                      </Show>

                      {/* 28. Advanced: Per-Day-of-Week %, Check-In/Out, Local Note */}
                      <Show when={currentStepId() === "advDayOfWeekAndCheckInOut"}>
                        <div class="space-y-3">
                          <div>
                            <div class="text-[11px] font-semibold mb-1">
                              Per-Day-of-Week % Override (leave blank for AI auto curve)
                            </div>
                            <div class="grid grid-cols-7 gap-1">
                              <For each={WEEKDAY_LABELS}>
                                {(d) => (
                                  <label class="form-control">
                                    <span class="text-[10px] text-center opacity-75">
                                      {d.label}
                                    </span>
                                    <input
                                      type="number"
                                      min={-40}
                                      max={60}
                                      class="input input-bordered input-xs px-1 text-center"
                                      placeholder="Auto"
                                      value={adv().dayOfWeekAdjustments?.[d.day] ?? ""}
                                      onInput={(e) =>
                                        updateDayOfWeekPercent(d.day, e.currentTarget.value)
                                      }
                                    />
                                  </label>
                                )}
                              </For>
                            </div>
                          </div>

                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <div class="text-[11px] font-semibold mb-1">Allowed Check-In Days</div>
                              <div class="flex flex-wrap gap-1">
                                <For each={WEEKDAY_LABELS}>
                                  {(d) => {
                                    const active = () =>
                                      (adv().allowedCheckInDays ?? [0, 1, 2, 3, 4, 5, 6]).includes(
                                        d.day
                                      );
                                    return (
                                      <button
                                        type="button"
                                        class={`btn btn-xs px-2 ${
                                          active()
                                            ? "btn-secondary"
                                            : "btn-outline border-base-300 opacity-50"
                                        }`}
                                        onClick={() => toggleAllowedDay("allowedCheckInDays", d.day)}
                                      >
                                        {d.label}
                                      </button>
                                    );
                                  }}
                                </For>
                              </div>
                            </div>
                            <div>
                              <div class="text-[11px] font-semibold mb-1">Allowed Check-Out Days</div>
                              <div class="flex flex-wrap gap-1">
                                <For each={WEEKDAY_LABELS}>
                                  {(d) => {
                                    const active = () =>
                                      (
                                        adv().allowedCheckOutDays ?? [0, 1, 2, 3, 4, 5, 6]
                                      ).includes(d.day);
                                    return (
                                      <button
                                        type="button"
                                        class={`btn btn-xs px-2 ${
                                          active()
                                            ? "btn-secondary"
                                            : "btn-outline border-base-300 opacity-50"
                                        }`}
                                        onClick={() =>
                                          toggleAllowedDay("allowedCheckOutDays", d.day)
                                        }
                                      >
                                        {d.label}
                                      </button>
                                    );
                                  }}
                                </For>
                              </div>
                            </div>
                          </div>

                          <label class="form-control">
                            <span class="label-text text-[11px] font-semibold mb-1">
                              Local Context Note for AI (optional)
                            </span>
                            <input
                              type="text"
                              maxlength={240}
                              class="input input-bordered input-xs w-full"
                              placeholder="e.g. Walkable to theme park shuttle, HOA enforces 2-night minimum"
                              value={adv().localContextNote ?? ""}
                              onInput={(e) =>
                                updateAdvanced({
                                  localContextNote: e.currentTarget.value.trim()
                                    ? e.currentTarget.value
                                    : null,
                                })
                              }
                            />
                          </label>
                        </div>
                      </Show>
                    </div>
                  </div>

                  {/* AI Recommended Value Bar */}
                  <div class="rounded-lg border border-secondary/35 bg-secondary/10 p-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div class="flex items-start gap-2 min-w-0">
                      <Sparkles class="w-4 h-4 text-secondary shrink-0 mt-0.5" />
                      <div>
                        <div class="text-[11px] font-bold uppercase tracking-wide text-secondary flex items-center gap-1.5">
                          <span>AI Recommended Value</span>
                          <span class="badge badge-secondary badge-outline badge-xs font-normal normal-case">
                            {effectiveEstimate() ? "Live AI" : "Smart Benchmark"}
                          </span>
                        </div>
                        <div class="text-sm font-bold mt-0.5">{info().aiRecommendedLabel}</div>
                      </div>
                    </div>

                    <Show when={currentStepId() !== "seasonalOverrides"}>
                      <button
                        type="button"
                        class="btn btn-secondary btn-xs gap-1 shrink-0"
                        onClick={() => applyAiRecommendationForStep(currentStepId())}
                      >
                        <Check class="w-3.5 h-3.5" />
                        Use AI Value
                      </button>
                    </Show>
                  </div>

                  {/* 4 Concise Guided Explanation Blocks with Expandable "More details" */}
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <ExpandableGuideCard
                      title="What It Is"
                      block={info().whatItIs}
                      expanded={Boolean(expandedCards()["whatItIs"])}
                      onToggle={() => toggleDetailCard("whatItIs")}
                    />
                    <ExpandableGuideCard
                      title="How It's Used"
                      block={info().howItIsUsed}
                      expanded={Boolean(expandedCards()["howItIsUsed"])}
                      onToggle={() => toggleDetailCard("howItIsUsed")}
                    />
                    <ExpandableGuideCard
                      title="Why AI Recommends This"
                      block={info().whyAiRecommended}
                      expanded={Boolean(expandedCards()["whyAiRecommended"])}
                      onToggle={() => toggleDetailCard("whyAiRecommended")}
                      accentClass="border-secondary/25 bg-secondary/5"
                    />
                    <ExpandableGuideCard
                      title="When to Use Another Value"
                      block={info().whenToUseOther}
                      expanded={Boolean(expandedCards()["whenToUseOther"])}
                      onToggle={() => toggleDetailCard("whenToUseOther")}
                      accentClass="border-info/25 bg-info/5"
                    />
                  </div>
                </div>
              )}
            </Show>
          </div>

          {/* Footer Navigation */}
          <div class="px-5 py-3 border-t border-base-300 bg-base-200/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="btn btn-ghost btn-sm gap-1"
                disabled={!canGoBack()}
                onClick={() => goBack()}
              >
                <ChevronLeft class="w-4 h-4" />
                Back
              </button>

              <Show when={!isLastStep()}>
                <button
                  type="button"
                  class="btn btn-outline btn-sm gap-1 text-xs"
                  onClick={() => handleFinishLater()}
                >
                  <Bookmark class="w-3.5 h-3.5" />
                  Finish Later
                </button>
              </Show>
            </div>

            <div class="flex items-center gap-2">
              <Show when={isOptionalStep()}>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm text-xs"
                  onClick={() => goNext()}
                >
                  Skip Optional
                </button>
              </Show>

              <Show when={currentStepId().startsWith("adv") && currentStepId() !== "advancedGate"}>
                <button
                  type="button"
                  class="btn btn-outline btn-sm text-xs"
                  onClick={() => goToSummary()}
                >
                  Finish Early
                </button>
              </Show>

              <Show
                when={currentStepId() !== "advancedGate"}
                fallback={
                  <button
                    type="button"
                    class="btn btn-primary btn-sm gap-1"
                    onClick={() => {
                      const gateIdx = steps().indexOf("advancedGate");
                      setIncludeAdvanced(false);
                      setStepIndex(gateIdx >= 0 ? gateIdx + 1 : steps().length - 1);
                    }}
                  >
                    Skip & Review
                    <ChevronRight class="w-4 h-4" />
                  </button>
                }
              >
                <button
                  type="button"
                  class="btn btn-primary btn-sm gap-1"
                  onClick={() => goNext()}
                >
                  <Show when={isLastStep()} fallback={<>Next <ChevronRight class="w-4 h-4" /></>}>
                    <Check class="w-4 h-4" /> Done — Return to Form
                  </Show>
                </button>
              </Show>
            </div>
          </div>
        </div>

        {/* Backdrop click to close */}
        <div
          class="modal-backdrop bg-black/50"
          onClick={() => props.onClose()}
        />
      </div>
    </Show>
  );
}
