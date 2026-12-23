import { For, Show, createMemo, createSignal } from "solid-js";
import {
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Trash2,
} from "@lucide/solid";
import AnchoredHostPlusCallout from "~/components/membership/AnchoredHostPlusCallout";
import AiPricingProfilePanel from "~/components/properties/AiPricingProfilePanel";
import { formatUsDate } from "~/lib/date-format";
import {
  DEFAULT_AI_PRICING_PROFILE,
  PRICING_STRATEGY_OPTIONS,
  WEEKDAY_LABELS,
  applyAiPriceAdjustment,
  formatSignedAdjustment,
  getPricingStrategyLabel,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsSeasonalOverrides,
  strategySupportsWeekendRates,
  type AiPricingProfile,
  type AiPropertyPricingEstimate,
  type AiSeasonPricingEstimate,
  type DraftRateOverride,
  type HostDefaultPricingStrategy,
  type PriceAdjustmentType,
  type PricingStrategyType,
  type SeasonalPricingMode,
} from "~/lib/pricing-strategies";

interface PricingStrategyFieldsProps {
  strategy: PricingStrategyType;
  onStrategyChange: (next: PricingStrategyType) => void;
  baseRateDollars: string;
  onBaseRateDollarsChange?: (next: string) => void;
  weekendRateDollars: string;
  onWeekendRateDollarsChange: (next: string) => void;
  weekendDays: number[];
  onWeekendDaysChange: (next: number[]) => void;
  weeklyDiscountPercent: number;
  onWeeklyDiscountPercentChange: (next: number) => void;
  monthlyDiscountPercent: number;
  onMonthlyDiscountPercentChange: (next: number) => void;
  minNights: number;
  onMinNightsChange: (next: number) => void;
  maxNights: number;
  onMaxNightsChange: (next: number) => void;
  // AI Smart Pricing Agent state (optional so legacy callers keep working seamlessly)
  aiSuggestedRateCents?: number | null;
  onAiSuggestedRateCentsChange?: (next: number | null) => void;
  aiPriceAdjustmentType?: PriceAdjustmentType;
  onAiPriceAdjustmentTypeChange?: (next: PriceAdjustmentType) => void;
  aiPriceAdjustmentValue?: number;
  onAiPriceAdjustmentValueChange?: (next: number) => void;
  aiMinRateDollars?: string;
  onAiMinRateDollarsChange?: (next: string) => void;
  aiMaxRateDollars?: string;
  onAiMaxRateDollarsChange?: (next: string) => void;
  aiPricingRationale?: string | null;
  onAiPricingRationaleChange?: (next: string | null) => void;
  aiPricingProfile?: AiPricingProfile | null;
  onAiPricingProfileChange?: (next: AiPricingProfile) => void;
  onRunAiPricingAgent?: () => Promise<AiPropertyPricingEstimate | null>;
  onRunAiSeasonPrice?: (season: {
    label: string;
    startDate: string;
    endDate: string;
  }) => Promise<AiSeasonPricingEstimate | null>;
  // Seasonal overrides
  rateOverrides: DraftRateOverride[];
  onAddOverride: (override: Omit<DraftRateOverride, "id">) => Promise<void> | void;
  onRemoveOverride: (id: string) => Promise<void> | void;
  addingOverride?: boolean;
  defaultStrategy?: HostDefaultPricingStrategy | null;
  hasCustomDefault?: boolean;
  prefilledFromDefault?: boolean;
  onApplyDefault?: () => void;
  onAiRecommend?: () => Promise<void>;
  aiLoading?: boolean;
  isHostPlus?: boolean;
  aiTip?: { rationale: string; seasonalTip: string } | null;
  returnTo?: string;
}

export default function PricingStrategyFields(props: PricingStrategyFieldsProps) {
  // Seasonal override form state
  const [ovPricingMode, setOvPricingMode] = createSignal<SeasonalPricingMode>("FIXED");
  const [ovLabel, setOvLabel] = createSignal("");
  const [ovStart, setOvStart] = createSignal("");
  const [ovEnd, setOvEnd] = createSignal("");
  const [ovRateDollars, setOvRateDollars] = createSignal("");
  const [ovMinNights, setOvMinNights] = createSignal("");
  const [ovAiRateCents, setOvAiRateCents] = createSignal<number | null>(null);
  const [ovAiRationale, setOvAiRationale] = createSignal<string | null>(null);
  const [ovAiDemand, setOvAiDemand] = createSignal<string | null>(null);
  const [ovAiMeta, setOvAiMeta] = createSignal<{
    marketAdrCents?: number | null;
    estimatedOccupancyPercent?: number | null;
    demandIndex?: number;
    webGrounded?: boolean;
    anchoredToBaseRateCents?: number | null;
    rawAiRateCents?: number;
    floorApplied?: boolean;
  } | null>(null);
  const [selectedTier, setSelectedTier] = createSignal<"conservative" | "market" | "premium">(
    "market"
  );
  const [ovAdjSign, setOvAdjSign] = createSignal<1 | -1>(1);
  const [ovAdjType, setOvAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
  const [ovAdjAmount, setOvAdjAmount] = createSignal("0");
  const [ovRepeatAnnually, setOvRepeatAnnually] = createSignal(true);
  const [ovAiLoading, setOvAiLoading] = createSignal(false);
  const [ovError, setOvError] = createSignal<string | null>(null);

  // AI Smart Pricing Agent run state
  const [agentLoading, setAgentLoading] = createSignal(false);
  const [agentError, setAgentError] = createSignal<string | null>(null);
  const [agentResult, setAgentResult] = createSignal<AiPropertyPricingEstimate | null>(null);
  const [showManualOverrides, setShowManualOverrides] = createSignal(false);
  const [localAiProfile, setLocalAiProfile] = createSignal<AiPricingProfile>({
    ...DEFAULT_AI_PRICING_PROFILE,
  });

  const activeAiProfile = (): AiPricingProfile => props.aiPricingProfile ?? localAiProfile();
  const handleAiProfileChange = (next: AiPricingProfile) => {
    setLocalAiProfile(next);
    props.onAiPricingProfileChange?.(next);
  };
  const [hostPlusGate, setHostPlusGate] = createSignal<{
    source: "AI_CARD" | "SEASON_AI" | "AI_RECOMMEND";
    featureName: string;
    reason: string;
    anchorEl?: HTMLElement | null;
  } | null>(null);

  const supportsWeekend = () => strategySupportsWeekendRates(props.strategy);
  const supportsSeasonal = () => strategySupportsSeasonalOverrides(props.strategy);
  const supportsStayDiscounts = () => strategySupportsLengthOfStayDiscounts(props.strategy);
  const isAiDynamic = () => props.strategy === "AI_DYNAMIC";
  const aiManagedSeasons = createMemo(() =>
    props.rateOverrides.filter((o) => o.pricingMode === "AI_ADJUSTED")
  );
  const manualOverridesCount = createMemo(() =>
    props.rateOverrides.filter((o) => o.pricingMode !== "AI_ADJUSTED").length
  );

  const aiAdjType = (): PriceAdjustmentType => props.aiPriceAdjustmentType ?? "DOLLARS";
  const aiAdjVal = (): number => props.aiPriceAdjustmentValue ?? 0;
  const aiAdjSign = (): 1 | -1 => (aiAdjVal() < 0 ? -1 : 1);
  const aiAdjMagnitudeInput = () => {
    const abs = Math.abs(aiAdjVal());
    return aiAdjType() === "PERCENT" ? String(abs) : String(Math.round(abs / 100));
  };

  const parsedMinFloorCents = createMemo(() => {
    if (!props.aiMinRateDollars?.trim()) return null;
    const cents = Math.round(Number(props.aiMinRateDollars) * 100);
    return Number.isFinite(cents) && cents >= 100 ? cents : null;
  });

  const parsedMaxCeilingCents = createMemo(() => {
    if (!props.aiMaxRateDollars?.trim()) return null;
    const cents = Math.round(Number(props.aiMaxRateDollars) * 100);
    return Number.isFinite(cents) && cents >= 100 ? cents : null;
  });

  const effectiveAiRateCents = createMemo(() => {
    const suggested = props.aiSuggestedRateCents;
    if (!suggested || suggested < 100) return null;
    return applyAiPriceAdjustment(
      suggested,
      aiAdjType(),
      aiAdjVal(),
      parsedMinFloorCents(),
      parsedMaxCeilingCents()
    );
  });

  const baseFloorApplied = createMemo(() => {
    const suggested = props.aiSuggestedRateCents;
    const floor = parsedMinFloorCents();
    if (!suggested || !floor) return false;
    const unfloored = applyAiPriceAdjustment(suggested, aiAdjType(), aiAdjVal(), null, null);
    return unfloored < floor;
  });

  const ovSignedAdjValue = createMemo(() => {
    const raw = Math.max(0, Number(ovAdjAmount()) || 0);
    const magnitude = ovAdjType() === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
    return ovAdjSign() * magnitude;
  });

  const ovEffectiveAiRateCents = createMemo(() => {
    const aiRate = ovAiRateCents();
    if (!aiRate || aiRate < 100) return null;
    return applyAiPriceAdjustment(
      aiRate,
      ovAdjType(),
      ovSignedAdjValue(),
      parsedMinFloorCents(),
      parsedMaxCeilingCents()
    );
  });

  const ovFloorApplied = createMemo(() => {
    const aiRate = ovAiRateCents();
    const floor = parsedMinFloorCents();
    if (!aiRate || !floor) return Boolean(ovAiMeta()?.floorApplied);
    const rawAi = ovAiMeta()?.rawAiRateCents ?? aiRate;
    const unfloored = applyAiPriceAdjustment(rawAi, ovAdjType(), ovSignedAdjValue(), null, null);
    return unfloored < floor || Boolean(ovAiMeta()?.floorApplied);
  });

  const syncBaseRateFromAi = (
    suggestedCents: number | null,
    nextType: PriceAdjustmentType,
    nextVal: number,
    minDollars = props.aiMinRateDollars ?? "",
    maxDollars = props.aiMaxRateDollars ?? "",
    weekendRatioOverride?: number
  ) => {
    if (!suggestedCents || suggestedCents < 100 || !props.onBaseRateDollarsChange) return;
    const minCents = minDollars.trim() ? Math.round(Number(minDollars) * 100) : null;
    const maxCents = maxDollars.trim() ? Math.round(Number(maxDollars) * 100) : null;
    const effective = applyAiPriceAdjustment(suggestedCents, nextType, nextVal, minCents, maxCents);
    props.onBaseRateDollarsChange(String(Math.round(effective / 100)));

    // Keep AI weekend rate automatically synced with the AI market spread & host offset/guardrails
    const res = agentResult();
    const ratio =
      weekendRatioOverride ??
      (res && res.aiSuggestedNightlyRateCents >= 100 && res.recommendedWeekendNightlyRateCents >= 100
        ? res.recommendedWeekendNightlyRateCents /
          (res.rawAiRateCents ?? res.aiSuggestedNightlyRateCents)
        : 1.15);
    const clampedRatio = Math.max(1.0, Math.min(1.6, ratio));
    const aiWeekendCents = applyAiPriceAdjustment(
      Math.round(suggestedCents * clampedRatio),
      nextType,
      nextVal,
      minCents,
      maxCents
    );
    props.onWeekendRateDollarsChange(String(Math.round(aiWeekendCents / 100)));
  };

  const updateAiAdjustment = (sign: 1 | -1, type: PriceAdjustmentType, magnitudeStr: string) => {
    const raw = Math.max(0, Number(magnitudeStr) || 0);
    const clampedMag =
      type === "PERCENT"
        ? Math.min(sign < 0 ? 90 : 200, Math.round(raw))
        : Math.min(500_000, Math.round(raw * 100));
    const signed = sign * clampedMag;
    props.onAiPriceAdjustmentTypeChange?.(type);
    props.onAiPriceAdjustmentValueChange?.(signed);
    if (isAiDynamic()) {
      syncBaseRateFromAi(props.aiSuggestedRateCents ?? null, type, signed);
    }
  };

  const toggleWeekendDay = (day: number) => {
    const prev = props.weekendDays;
    if (prev.includes(day)) {
      if (prev.length > 1) {
        props.onWeekendDaysChange(prev.filter((d) => d !== day));
      }
      return;
    }
    props.onWeekendDaysChange([...prev, day].sort((a, b) => a - b));
  };

  const handleSelectStrategy = (next: PricingStrategyType, anchorEl?: HTMLElement | null) => {
    if (next === "AI_DYNAMIC" && !props.isHostPlus) {
      setHostPlusGate({
        source: "AI_CARD",
        featureName: "AI Smart Pricing Agent",
        reason:
          "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to activate the AI Smart Pricing Agent and let our specialized AI compute market-driven rates plus or minus your custom offset.",
        anchorEl: anchorEl ?? null,
      });
      return;
    }
    setHostPlusGate(null);
    props.onStrategyChange(next);
    const base = Math.max(1, Number(props.baseRateDollars) || 185);
    if (next === "AI_DYNAMIC") {
      if (!props.aiMinRateDollars?.trim()) {
        props.onAiMinRateDollarsChange?.(String(Math.max(1, Math.round(base * 0.7))));
      }
      if (!props.aiMaxRateDollars?.trim()) {
        props.onAiMaxRateDollarsChange?.(String(Math.max(1, Math.round(base * 2.5))));
      }
    }
    if (strategySupportsWeekendRates(next) && !props.weekendRateDollars.trim()) {
      const uplift = props.defaultStrategy?.weekendPremiumPercent ?? 20;
      props.onWeekendRateDollarsChange(String(Math.round(base * (1 + uplift / 100))));
    }
  };

  const handleRunAgent = async (anchorEl?: HTMLElement | null) => {
    setAgentError(null);
    if (!props.isHostPlus) {
      setHostPlusGate({
        source: "AI_CARD",
        featureName: "AI Smart Pricing Agent",
        reason:
          "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to run the specialized AI Short-Term Rental Pricing Agent for your property.",
        anchorEl: anchorEl ?? null,
      });
      return;
    }
    if (!props.onRunAiPricingAgent) return;
    setHostPlusGate(null);
    setAgentLoading(true);
    try {
      const result = await props.onRunAiPricingAgent();
      if (!result) return;
      setAgentResult(result);
      const tierFromProfile =
        activeAiProfile().propertyTier === "BUDGET"
          ? "conservative"
          : activeAiProfile().propertyTier === "UPSCALE" ||
            activeAiProfile().propertyTier === "LUXURY"
          ? "premium"
          : "market";
      setSelectedTier(tierFromProfile);
      // Persist cached AI dynamic curves onto the profile
      handleAiProfileChange({
        ...activeAiProfile(),
        aiLastMinuteMaxDiscountPercent:
          result.lastMinuteDiscountPercent ?? activeAiProfile().aiLastMinuteMaxDiscountPercent ?? 15,
        aiFarOutPremiumPercent:
          result.farOutPremiumPercent ?? activeAiProfile().aiFarOutPremiumPercent ?? 10,
        aiTargetOccupancyPercent:
          result.estimatedOccupancyPercent ?? activeAiProfile().aiTargetOccupancyPercent ?? 55,
        ...(Array.isArray(result.recommendedMonthlySeasonalityCurve) &&
        result.recommendedMonthlySeasonalityCurve.length === 12
          ? { aiMonthlySeasonalityCurve: result.recommendedMonthlySeasonalityCurve }
          : {}),
        ...(result.recommendedDayOfWeekCurve
          ? { aiDayOfWeekCurve: result.recommendedDayOfWeekCurve }
          : {}),
      });
      const rawBase = result.rawAiRateCents ?? result.aiSuggestedNightlyRateCents;
      props.onAiSuggestedRateCentsChange?.(rawBase);
      props.onAiPricingRationaleChange?.(result.rationale);

      // Pre-fill safety Floor & Ceiling if not yet configured by host
      let effectiveMinStr = props.aiMinRateDollars ?? "";
      let effectiveMaxStr = props.aiMaxRateDollars ?? "";
      if (!effectiveMinStr.trim()) {
        const recMinDollars = result.recommendedMinRateCents
          ? Math.max(1, Math.round(result.recommendedMinRateCents / 100))
          : Math.max(1, Math.round((rawBase / 100) * 0.7));
        effectiveMinStr = String(recMinDollars);
        props.onAiMinRateDollarsChange?.(effectiveMinStr);
      }
      if (!effectiveMaxStr.trim()) {
        effectiveMaxStr = String(Math.max(1, Math.round((rawBase / 100) * 2.5)));
        props.onAiMaxRateDollarsChange?.(effectiveMaxStr);
      }

      const weekendRatio =
        rawBase >= 100 && result.recommendedWeekendNightlyRateCents >= 100
          ? result.recommendedWeekendNightlyRateCents / rawBase
          : 1.15;
      syncBaseRateFromAi(
        rawBase,
        aiAdjType(),
        aiAdjVal(),
        effectiveMinStr,
        effectiveMaxStr,
        weekendRatio
      );

      // Automatically apply AI-detected local seasons so hosts don't have to add them manually
      if (Array.isArray(result.seasonalSuggestions) && result.seasonalSuggestions.length > 0) {
        const existingKeys = new Set(
          props.rateOverrides.map((o) => `${o.startDate}|${o.endDate}`)
        );
        const effBaseCents = applyAiPriceAdjustment(
          rawBase,
          aiAdjType(),
          aiAdjVal(),
          parsedMinFloorCents(),
          parsedMaxCeilingCents()
        );
        for (const sug of result.seasonalSuggestions) {
          const key = `${sug.startDate}|${sug.endDate}`;
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);
          const baseSeasonCents =
            typeof sug.demandIndex === "number" && effBaseCents >= 100
              ? Math.round((effBaseCents * sug.demandIndex) / 100) * 100
              : sug.rawAiRateCents ?? sug.aiSuggestedRateCents;
          const effectiveSeasonCents = applyAiPriceAdjustment(
            baseSeasonCents,
            aiAdjType(),
            aiAdjVal(),
            parsedMinFloorCents(),
            parsedMaxCeilingCents()
          );
          await props.onAddOverride({
            startDate: sug.startDate,
            endDate: sug.endDate,
            nightlyRateCents: effectiveSeasonCents,
            label: sug.label,
            minNights: sug.minNights,
            pricingMode: "AI_ADJUSTED",
            aiSuggestedRateCents: baseSeasonCents,
            adjustmentType: aiAdjType(),
            adjustmentValue: aiAdjVal(),
            aiRationale: sug.rationale,
            repeatAnnually: true,
          });
        }
      }
    } catch (err) {
      if ((err as { code?: string })?.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGate({
          source: "AI_CARD",
          featureName: "AI Smart Pricing Agent",
          reason:
            "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to run the specialized AI Short-Term Rental Pricing Agent for your property.",
          anchorEl: anchorEl ?? null,
        });
        return;
      }
      setAgentError(
        err instanceof Error ? err.message : "Unable to run the AI Pricing Agent right now."
      );
    } finally {
      setAgentLoading(false);
    }
  };

  const handleSelectSeasonMode = (mode: SeasonalPricingMode, anchorEl?: HTMLElement | null) => {
    setOvError(null);
    if (mode === "AI_ADJUSTED" && !props.isHostPlus) {
      setHostPlusGate({
        source: "SEASON_AI",
        featureName: "AI Seasonal Pricing (± Offset)",
        reason:
          "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to price individual seasons with the AI Pricing Agent (AI-generated seasonal price plus or minus your offset).",
        anchorEl: anchorEl ?? null,
      });
      return;
    }
    setHostPlusGate(null);
    setOvPricingMode(mode);
  };

  const handleFetchAiSeasonPrice = async (anchorEl?: HTMLElement | null) => {
    setOvError(null);
    if (!props.isHostPlus) {
      setHostPlusGate({
        source: "SEASON_AI",
        featureName: "AI Seasonal Pricing (± Offset)",
        reason:
          "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to generate AI seasonal pricing for custom date ranges.",
        anchorEl: anchorEl ?? null,
      });
      return;
    }
    if (!ovStart() || !ovEnd()) {
      setOvError("Pick a start date and end date first so the AI agent can price that season.");
      return;
    }
    if (ovStart() >= ovEnd()) {
      setOvError("End date must be after start date.");
      return;
    }
    if (!props.onRunAiSeasonPrice) return;
    setHostPlusGate(null);
    setOvAiLoading(true);
    try {
      const est = await props.onRunAiSeasonPrice({
        label: ovLabel().trim() || "Seasonal Window",
        startDate: ovStart(),
        endDate: ovEnd(),
      });
      if (!est) return;
      const rawSeasonRate = est.rawAiRateCents ?? est.aiSuggestedRateCents;
      setOvAiRateCents(rawSeasonRate);
      setOvAiRationale(est.rationale);
      setOvAiDemand(est.demandLevel);
      setOvAiMeta({
        marketAdrCents: est.marketAdrCents ?? null,
        estimatedOccupancyPercent: est.estimatedOccupancyPercent ?? null,
        anchoredToBaseRateCents: est.anchoredToBaseRateCents ?? null,
        rawAiRateCents: rawSeasonRate,
        ...(typeof est.floorApplied === "boolean" ? { floorApplied: est.floorApplied } : {}),
        ...(typeof est.demandIndex === "number" ? { demandIndex: est.demandIndex } : {}),
        ...(typeof est.webGrounded === "boolean" ? { webGrounded: est.webGrounded } : {}),
      });
      if (!ovMinNights().trim()) {
        setOvMinNights(String(est.recommendedMinNights));
      }
    } catch (err) {
      if ((err as { code?: string })?.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGate({
          source: "SEASON_AI",
          featureName: "AI Seasonal Pricing (± Offset)",
          reason:
            "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to generate AI seasonal pricing for custom date ranges.",
          anchorEl: anchorEl ?? null,
        });
        return;
      }
      setOvError(
        err instanceof Error ? err.message : "Unable to generate AI seasonal price right now."
      );
    } finally {
      setOvAiLoading(false);
    }
  };

  const applySeasonalPreset = (preset: "SUMMER" | "THANKSGIVING" | "HOLIDAYS") => {
    const year = new Date().getFullYear() + 1;
    const base = Math.max(50, Number(props.baseRateDollars) || 200);
    setOvError(null);
    setOvAiRateCents(null);
    setOvAiRationale(null);
    setOvAiDemand(null);
    setOvAiMeta(null);
    if (preset === "SUMMER") {
      setOvLabel("Peak Summer");
      setOvStart(`${year}-06-15`);
      setOvEnd(`${year}-08-15`);
      setOvRateDollars(String(Math.round(base * 1.25)));
      setOvMinNights("3");
    } else if (preset === "THANKSGIVING") {
      setOvLabel("Thanksgiving Week");
      setOvStart(`${year}-11-22`);
      setOvEnd(`${year}-11-29`);
      setOvRateDollars(String(Math.round(base * 1.35)));
      setOvMinNights("3");
    } else {
      setOvLabel("Winter Holidays");
      setOvStart(`${year}-12-20`);
      setOvEnd(`${year + 1}-01-03`);
      setOvRateDollars(String(Math.round(base * 1.4)));
      setOvMinNights("4");
    }
  };

  const handleAddOverrideClick = async () => {
    setOvError(null);
    if (!ovStart() || !ovEnd()) {
      setOvError("Enter both a start date and an end date.");
      return;
    }
    if (ovStart() >= ovEnd()) {
      setOvError("End date must be after start date.");
      return;
    }

    const parsedMinNights = ovMinNights().trim() ? Number(ovMinNights()) : null;
    if (parsedMinNights !== null && (!Number.isInteger(parsedMinNights) || parsedMinNights < 1)) {
      setOvError("Minimum nights must be a positive whole number.");
      return;
    }

    if (ovPricingMode() === "AI_ADJUSTED") {
      if (!props.isHostPlus) {
        setHostPlusGate({
          source: "SEASON_AI",
          featureName: "AI Seasonal Pricing (± Offset)",
          reason:
            "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to save AI-generated seasonal pricing windows.",
        });
        return;
      }
      const aiRate = ovAiRateCents();
      const effective = ovEffectiveAiRateCents();
      if (!aiRate || !effective) {
        setOvError('Click "Get AI Season Price" first to generate the AI rate for this season.');
        return;
      }

      await props.onAddOverride({
        startDate: ovStart(),
        endDate: ovEnd(),
        nightlyRateCents: effective,
        label: ovLabel().trim() || null,
        minNights: parsedMinNights,
        pricingMode: "AI_ADJUSTED",
        aiSuggestedRateCents: aiRate,
        adjustmentType: ovAdjType(),
        adjustmentValue: ovSignedAdjValue(),
        aiRationale: ovAiRationale(),
        repeatAnnually: ovRepeatAnnually(),
      });
    } else {
      if (!ovRateDollars()) {
        setOvError("Enter a fixed nightly rate for this season.");
        return;
      }
      const rateCents = Math.round(Number(ovRateDollars()) * 100);
      if (!Number.isFinite(rateCents) || rateCents < 100) {
        setOvError("Seasonal nightly rate must be at least $1.00.");
        return;
      }

      await props.onAddOverride({
        startDate: ovStart(),
        endDate: ovEnd(),
        nightlyRateCents: rateCents,
        label: ovLabel().trim() || null,
        minNights: parsedMinNights,
        pricingMode: "FIXED",
        aiSuggestedRateCents: null,
        adjustmentType: "DOLLARS",
        adjustmentValue: 0,
        aiRationale: null,
        repeatAnnually: ovRepeatAnnually(),
      });
    }

    setOvLabel("");
    setOvStart("");
    setOvEnd("");
    setOvRateDollars("");
    setOvMinNights("");
    setOvAiRateCents(null);
    setOvAiRationale(null);
    setOvAiDemand(null);
    setOvAiMeta(null);
    setOvAdjAmount("0");
  };

  const handleAiClick = async (anchorEl?: HTMLElement | null) => {
    if (!props.onAiRecommend) return;
    if (!props.isHostPlus) {
      setHostPlusGate({
        source: "AI_RECOMMEND",
        featureName: "AI Recommend Strategy",
        reason:
          "To use this feature, you have to be a Host Plus member. Subscribe to Host Plus for AI Pricing Strategy recommendations tailored to your property and market.",
        anchorEl: anchorEl ?? null,
      });
      return;
    }
    setHostPlusGate(null);
    await props.onAiRecommend();
  };

  return (
    <div class="space-y-4 pt-3 border-t border-base-200">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="text-xs font-bold uppercase tracking-wide opacity-80">
            Pricing Strategy &amp; Date/Stay Rules (Customize for This Property)
          </div>
          <p class="text-[11px] opacity-70 mt-0.5">
            Pick a pricing strategy first—including our specialized AI Smart Pricing Agent—then
            configure date, weekend, seasonal, or stay-length options below.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <Show when={props.hasCustomDefault && props.onApplyDefault}>
            <button
              type="button"
              class="btn btn-outline btn-xs gap-1"
              onClick={() => props.onApplyDefault?.()}
            >
              <RotateCcw class="w-3 h-3" />
              Apply My Default ({getPricingStrategyLabel(props.defaultStrategy?.pricingStrategy)})
            </button>
          </Show>

          <Show when={props.onAiRecommend}>
            <button
              type="button"
              class={`btn btn-secondary btn-outline btn-xs gap-1 ${
                hostPlusGate()?.source === "AI_RECOMMEND" ? "ring-2 ring-warning border-warning" : ""
              }`}
              disabled={props.aiLoading}
              onClick={(e) => void handleAiClick(e.currentTarget)}
            >
              <Sparkles class="w-3.5 h-3.5" />
              {props.aiLoading ? "Analyzing..." : "AI Recommend Strategy"}
              <Show when={!props.isHostPlus}>
                <span class="badge badge-warning badge-xs">Host Plus</span>
              </Show>
            </button>
          </Show>
        </div>
      </div>

      <Show when={hostPlusGate()?.source === "AI_RECOMMEND"}>
        <AnchoredHostPlusCallout
          featureName={hostPlusGate()!.featureName}
          headline="Upgrade to Host Plus to unlock AI Pricing Recommendations"
          detail={hostPlusGate()!.reason}
          returnTo={props.returnTo ?? "/dashboard"}
          anchorEl={hostPlusGate()!.anchorEl ?? null}
          pointerAlign="right"
          onDismiss={() => setHostPlusGate(null)}
        />
      </Show>

      <Show when={props.prefilledFromDefault && props.hasCustomDefault}>
        <div class="alert alert-info text-xs py-2">
          <span>
            Pre-filled from your Host Dashboard Default Pricing Strategy (
            <strong>{getPricingStrategyLabel(props.defaultStrategy?.pricingStrategy)}</strong>).
            Feel free to customize any setting below specifically for this property.
          </span>
        </div>
      </Show>

      <Show when={props.aiTip}>
        {(tip) => (
          <div class="alert alert-info text-xs py-2.5 flex-col items-start gap-1">
            <div>
              <strong>AI Recommendation Applied:</strong> {tip().rationale}
            </div>
            <Show when={tip().seasonalTip}>
              <div class="opacity-85">
                <strong>Seasonal tip:</strong> {tip().seasonalTip}
              </div>
            </Show>
          </div>
        )}
      </Show>

      {/* Step 1: Strategy Cards */}
      <div class="space-y-1">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <For each={PRICING_STRATEGY_OPTIONS}>
            {(opt) => {
              const active = () => props.strategy === opt.id;
              const isAiCard = opt.id === "AI_DYNAMIC";
              const isGateTarget = () => isAiCard && hostPlusGate()?.source === "AI_CARD";
              return (
                <button
                  type="button"
                  class={`text-left p-2.5 rounded-box border transition-all ${
                    isGateTarget()
                      ? "border-warning bg-warning/10 ring-2 ring-warning shadow-sm"
                      : active()
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : isAiCard
                      ? "border-secondary/50 bg-secondary/5 hover:border-secondary"
                      : "border-base-300 bg-base-100 hover:border-primary/50"
                  }`}
                  onClick={(e) => handleSelectStrategy(opt.id, e.currentTarget)}
                >
                  <div class="flex items-center justify-between gap-1">
                    <span class="font-bold text-xs flex items-center gap-1">
                      <Show when={isAiCard}>
                        <Bot class="w-3.5 h-3.5 text-secondary shrink-0" />
                      </Show>
                      {opt.label}
                    </span>
                    <div class="flex items-center gap-1">
                      <Show when={isAiCard}>
                        <span class="badge badge-info badge-outline badge-xs">Beta</span>
                      </Show>
                      <Show when={opt.requiresHostPlus && !props.isHostPlus}>
                        <span class="badge badge-warning badge-xs">Host Plus</span>
                      </Show>
                      <Show when={active()}>
                        <Check class="w-3.5 h-3.5 text-primary shrink-0" />
                      </Show>
                    </div>
                  </div>
                  <p class="text-[11px] font-medium text-primary/90 mt-0.5">{opt.tagline}</p>
                  <p class="text-[11px] opacity-70 mt-1 leading-snug">{opt.description}</p>
                </button>
              );
            }}
          </For>
        </div>

        {/* Anchored directly under the AI Smart Pricing Agent card with live pixel alignment */}
        <Show when={hostPlusGate()?.source === "AI_CARD"}>
          <div class="lg:ml-auto lg:w-2/3">
            <AnchoredHostPlusCallout
              featureName={hostPlusGate()!.featureName}
              headline="Upgrade to Host Plus to unlock AI Smart Pricing Agent"
              detail={hostPlusGate()!.reason}
              returnTo={props.returnTo ?? "/dashboard"}
              anchorEl={hostPlusGate()!.anchorEl ?? null}
              pointerAlign="ai-grid-card"
              onDismiss={() => setHostPlusGate(null)}
            />
          </div>
        </Show>
      </div>

      {/* Step 2: Strategy-Tailored Date & Time Rules */}
      <div class="space-y-3 bg-base-200/50 rounded-box p-3.5 border border-base-300">
        <div class="text-xs font-bold uppercase tracking-wide opacity-75">
          Date &amp; Stay Setup for {getPricingStrategyLabel(props.strategy)}
        </div>

        {/* Specialized AI Smart Pricing Agent Panel */}
        <Show when={isAiDynamic()}>
          <div class="rounded-box border border-secondary/40 bg-base-100 p-3 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="text-xs font-bold flex items-center gap-1.5">
                  <Bot class="w-4 h-4 text-secondary" /> Specialized AI Short-Term Rental Pricing
                  Agent
                  <span class="badge badge-info badge-outline badge-xs">Beta</span>
                </div>
                <p class="text-[11px] opacity-70">
                  Calculates a market-calibrated nightly price from local comps, property layout,
                  amenities, and demand—then applies your plus/minus adjustment.
                </p>
              </div>
              <button
                type="button"
                class="btn btn-secondary btn-xs gap-1"
                disabled={agentLoading()}
                onClick={(e) => void handleRunAgent(e.currentTarget)}
              >
                <Sparkles class="w-3.5 h-3.5" />
                {agentLoading()
                  ? "Calculating AI Price..."
                  : props.aiSuggestedRateCents
                  ? "Refresh AI Market Price"
                  : "Run AI Pricing Agent"}
              </button>
            </div>

            <Show when={agentError()}>
              <div class="alert alert-error text-xs py-1.5">
                <span>{agentError()}</span>
              </div>
            </Show>

            {/* Part 1 & Part 3: Personalize AI Pricing Questions + Collapsible Advanced Overrides */}
            <AiPricingProfilePanel
              profile={activeAiProfile()}
              onChange={handleAiProfileChange}
              defaultOpen={!props.aiSuggestedRateCents}
            />

            <Show when={props.aiSuggestedRateCents}>
              {(aiCents) => (
                <div class="rounded-lg bg-secondary/10 border border-secondary/30 p-2.5 space-y-1.5">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span class="font-semibold">
                      AI Generated Market Price:{" "}
                      <span class="text-secondary font-bold">
                        ${(aiCents() / 100).toFixed(0)}/night
                      </span>
                    </span>
                    <Show when={effectiveAiRateCents()}>
                      {(eff) => (
                        <div class="flex flex-wrap items-center gap-1">
                          <span class="badge badge-primary badge-sm font-bold">
                            Your Effective Price: ${(eff() / 100).toFixed(0)}/night (AI{" "}
                            {formatSignedAdjustment(aiAdjType(), aiAdjVal())})
                          </span>
                          <Show when={baseFloorApplied()}>
                            <span class="badge badge-warning badge-xs font-semibold">
                              Min Floor Applied
                            </span>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </div>

                  {/* PriceLabs-style Conservative / Market / Premium Base Price Tier Selector */}
                  <Show when={agentResult()?.positioningTiers}>
                    {(tiers) => (
                      <div class="flex flex-wrap items-center gap-1.5 pt-1">
                        <span class="text-[11px] font-semibold opacity-75">
                          Positioning Tier:
                        </span>
                        <button
                          type="button"
                          class={`btn btn-xs ${
                            selectedTier() === "conservative" ? "btn-secondary" : "btn-outline"
                          }`}
                          onClick={() => {
                            setSelectedTier("conservative");
                            props.onAiSuggestedRateCentsChange?.(tiers().conservativeRateCents);
                            syncBaseRateFromAi(
                              tiers().conservativeRateCents,
                              aiAdjType(),
                              aiAdjVal()
                            );
                          }}
                        >
                          Conservative · ${Math.round(tiers().conservativeRateCents / 100)}/nt
                        </button>
                        <button
                          type="button"
                          class={`btn btn-xs ${
                            selectedTier() === "market" ? "btn-secondary" : "btn-outline"
                          }`}
                          onClick={() => {
                            setSelectedTier("market");
                            props.onAiSuggestedRateCentsChange?.(tiers().marketRateCents);
                            syncBaseRateFromAi(tiers().marketRateCents, aiAdjType(), aiAdjVal());
                          }}
                        >
                          Market Median · ${Math.round(tiers().marketRateCents / 100)}/nt
                        </button>
                        <button
                          type="button"
                          class={`btn btn-xs ${
                            selectedTier() === "premium" ? "btn-secondary" : "btn-outline"
                          }`}
                          onClick={() => {
                            setSelectedTier("premium");
                            props.onAiSuggestedRateCentsChange?.(tiers().premiumRateCents);
                            syncBaseRateFromAi(tiers().premiumRateCents, aiAdjType(), aiAdjVal());
                          }}
                        >
                          Premium · ${Math.round(tiers().premiumRateCents / 100)}/nt
                        </button>
                      </div>
                    )}
                  </Show>
                  <Show when={agentResult()}>
                    {(res) => (
                      <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <Show when={res().webGrounded}>
                          <span class="badge badge-success badge-outline badge-xs">
                            Live Web Comps
                          </span>
                        </Show>
                        <Show when={props.weekendRateDollars.trim()}>
                          <span class="badge badge-secondary badge-outline badge-xs">
                            AI Weekends: ${props.weekendRateDollars}/nt
                          </span>
                        </Show>
                        <Show when={res().marketAdrCents}>
                          <span class="badge badge-ghost badge-xs">
                            Market ADR: ${Math.round(res().marketAdrCents! / 100)}/nt
                          </span>
                        </Show>
                        <Show when={res().estimatedOccupancyPercent}>
                          <span class="badge badge-ghost badge-xs">
                            Est. Occupancy: {res().estimatedOccupancyPercent}%
                          </span>
                        </Show>
                        <Show when={res().recommendedMinRateCents}>
                          <span class="badge badge-ghost badge-xs">
                            Floor: ${Math.round(res().recommendedMinRateCents! / 100)}/nt
                          </span>
                        </Show>
                        <Show when={(res().lastMinuteDiscountPercent ?? 0) > 0}>
                          <span class="badge badge-ghost badge-xs">
                            Last-Min: -{res().lastMinuteDiscountPercent}%
                          </span>
                        </Show>
                        <span class="opacity-75">
                          {res().marketComps.compCount > 0 && res().marketComps.medianRateCents
                            ? `${res().marketComps.compCount} VMP comps (${res().marketComps.scopeLabel}) · Confidence: ${res().confidence}`
                            : `${res().marketComps.scopeLabel} · Confidence: ${res().confidence}`}
                        </span>
                      </div>
                    )}
                  </Show>
                  <Show when={props.aiPricingRationale}>
                    <p class="text-[11px] opacity-80 leading-snug">{props.aiPricingRationale}</p>
                  </Show>
                </div>
              )}
            </Show>

            {/* Host Plus/Minus Adjustment Controls */}
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">
                  Your Price Offset (AI Price ± Amount)
                </span>
                <div class="join w-full">
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      aiAdjSign() === 1 ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => updateAiAdjustment(1, aiAdjType(), aiAdjMagnitudeInput())}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      aiAdjSign() === -1 ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => updateAiAdjustment(-1, aiAdjType(), aiAdjMagnitudeInput())}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={aiAdjType() === "PERCENT" ? 200 : 5000}
                    step="1"
                    class="input input-bordered input-xs join-item w-full"
                    aria-label="AI price offset amount"
                    value={aiAdjMagnitudeInput()}
                    onInput={(e) =>
                      updateAiAdjustment(aiAdjSign(), aiAdjType(), e.currentTarget.value)
                    }
                  />
                  <select
                    class="select select-bordered select-xs join-item"
                    aria-label="AI price offset unit"
                    value={aiAdjType()}
                    onChange={(e) =>
                      updateAiAdjustment(
                        aiAdjSign(),
                        e.currentTarget.value as PriceAdjustmentType,
                        aiAdjMagnitudeInput()
                      )
                    }
                  >
                    <option value="DOLLARS">$</option>
                    <option value="PERCENT">%</option>
                  </select>
                </div>
              </div>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1 flex items-center gap-1">
                  Minimum Acceptable Price ($/night)
                  <span class="text-error font-bold">*</span>
                  <span class="badge badge-warning badge-outline badge-xs">Required</span>
                </span>
                <input
                  type="number"
                  min={1}
                  step="1"
                  required={isAiDynamic()}
                  placeholder={
                    agentResult()?.recommendedMinRateCents
                      ? `e.g. ${Math.round(agentResult()!.recommendedMinRateCents! / 100)}`
                      : "e.g. 75"
                  }
                  class={`input input-bordered input-xs w-full ${
                    !props.aiMinRateDollars?.trim() ? "input-warning" : ""
                  }`}
                  value={props.aiMinRateDollars ?? ""}
                  onInput={(e) => {
                    const nextMin = e.currentTarget.value;
                    props.onAiMinRateDollarsChange?.(nextMin);
                    syncBaseRateFromAi(
                      props.aiSuggestedRateCents ?? null,
                      aiAdjType(),
                      aiAdjVal(),
                      nextMin,
                      props.aiMaxRateDollars ?? ""
                    );
                  }}
                />
                <span class="text-[10px] opacity-65 mt-0.5">
                  Required floor: AI rates will never drop below this break-even amount.
                </span>
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">
                  Max Ceiling ($/night, recommended)
                </span>
                <input
                  type="number"
                  min={1}
                  step="1"
                  placeholder="e.g. 450"
                  class="input input-bordered input-xs w-full"
                  value={props.aiMaxRateDollars ?? ""}
                  onInput={(e) => {
                    const nextMax = e.currentTarget.value;
                    props.onAiMaxRateDollarsChange?.(nextMax);
                    syncBaseRateFromAi(
                      props.aiSuggestedRateCents ?? null,
                      aiAdjType(),
                      aiAdjVal(),
                      props.aiMinRateDollars ?? "",
                      nextMax
                    );
                  }}
                />
                <span class="text-[10px] opacity-65 mt-0.5">
                  Caps peak holiday/event surges (engine hard cap: 3× base if blank).
                </span>
              </label>
            </div>

            {/* Beta & Host Responsibility Legal Disclaimer */}
            <div class="rounded-lg border border-base-300 bg-base-200/50 px-2.5 py-2 text-[11px] leading-snug opacity-80">
              <strong>AI Smart Pricing (Beta) — Host Responsibility Notice:</strong> Automated rates
              are market-based recommendations only. You retain full unilateral control and are
              solely responsible for setting your Minimum Floor, Maximum Ceiling, and reviewing
              final listing prices (including compliance with local emergency price-gouging laws).
              Vacation Marketplace does not guarantee occupancy, bookings, or revenue.
            </div>

            {/* AI-Managed Local Seasons (Auto-Applied when AI Pricing Agent runs) */}
            <Show
              when={aiManagedSeasons().length > 0}
              fallback={
                <p class="text-[11px] opacity-75 pt-1 border-t border-base-200">
                  When you run the AI Pricing Agent, local seasons, holidays, and low-season
                  discounts are automatically detected, applied, and refreshed each year.
                </p>
              }
            >
              <div class="space-y-1.5 pt-2 border-t border-base-200">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="text-[11px] font-bold opacity-85">
                    AI-Managed Local Seasons ({aiManagedSeasons().length} auto-applied · refreshes
                    yearly)
                  </div>
                </div>
                <div class="space-y-1">
                  <For each={aiManagedSeasons()}>
                    {(ov) => (
                      <div class="flex flex-wrap items-center justify-between gap-2 bg-base-200/60 rounded px-2.5 py-1.5 text-xs">
                        <div class="min-w-0 flex flex-wrap items-center gap-1.5">
                          <span class="font-semibold">{ov.label || "AI Season"}</span>
                          <span class="opacity-70">
                            ({formatUsDate(ov.startDate)} to {formatUsDate(ov.endDate)})
                          </span>
                          <span class="badge badge-secondary badge-xs">
                            AI ${(ov.nightlyRateCents / 100).toFixed(0)}/night
                          </span>
                          <Show when={ov.minNights}>
                            <span class="badge badge-ghost badge-xs">
                              {ov.minNights}+ nt min
                            </span>
                          </Show>
                        </div>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error"
                          aria-label={`Remove ${ov.label || "AI season"}`}
                          onClick={() => void props.onRemoveOverride(ov.id)}
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>
          </div>
        </Show>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Minimum Stay (nights)</span>
            <input
              type="number"
              min={1}
              max={365}
              class="input input-bordered input-sm w-full"
              value={props.minNights}
              onInput={(e) =>
                props.onMinNightsChange(Math.max(1, Number(e.currentTarget.value) || 1))
              }
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Maximum Stay (nights)</span>
            <input
              type="number"
              min={1}
              max={365}
              class="input input-bordered input-sm w-full"
              value={props.maxNights}
              onInput={(e) =>
                props.onMaxNightsChange(Math.max(1, Number(e.currentTarget.value) || 30))
              }
            />
          </label>
        </div>

        <Show when={supportsWeekend() && !isAiDynamic()}>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-base-300">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">
                Weekend Nightly Rate (USD $)
              </span>
              <input
                type="number"
                min={1}
                step="1"
                placeholder={`e.g. ${Math.round((Number(props.baseRateDollars) || 185) * 1.2)}`}
                class="input input-bordered input-sm w-full"
                value={props.weekendRateDollars}
                onInput={(e) => props.onWeekendRateDollarsChange(e.currentTarget.value)}
              />
            </label>

            <div>
              <span class="label-text text-xs font-semibold block mb-1">
                Which nights use the weekend rate?
              </span>
              <div class="flex flex-wrap gap-1.5">
                <For each={WEEKDAY_LABELS}>
                  {(wd) => {
                    const selected = () => props.weekendDays.includes(wd.day);
                    return (
                      <button
                        type="button"
                        class={`btn btn-xs ${selected() ? "btn-primary" : "btn-outline"}`}
                        onClick={() => toggleWeekendDay(wd.day)}
                      >
                        {wd.label}
                      </button>
                    );
                  }}
                </For>
              </div>
            </div>
          </div>
        </Show>

        <Show when={supportsStayDiscounts()}>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-base-300">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">
                Weekly Discount (7+ nights, %)
              </span>
              <input
                type="number"
                min={0}
                max={75}
                class="input input-bordered input-sm w-full"
                value={props.weeklyDiscountPercent}
                onInput={(e) =>
                  props.onWeeklyDiscountPercentChange(
                    Math.max(0, Math.min(75, Number(e.currentTarget.value) || 0))
                  )
                }
              />
            </label>

            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">
                Monthly Discount (28+ nights, %)
              </span>
              <input
                type="number"
                min={0}
                max={80}
                class="input input-bordered input-sm w-full"
                value={props.monthlyDiscountPercent}
                onInput={(e) =>
                  props.onMonthlyDiscountPercentChange(
                    Math.max(0, Math.min(80, Number(e.currentTarget.value) || 0))
                  )
                }
              />
            </label>
          </div>
        </Show>

        <Show when={supportsSeasonal()}>
          <div class="space-y-3 pt-2 border-t border-base-300">
            <Show when={isAiDynamic()}>
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-100 border border-base-300 px-3 py-2">
                <div>
                  <div class="text-xs font-bold flex items-center gap-1.5">
                    <Calendar class="w-3.5 h-3.5 text-primary" />
                    Custom Date Overrides (Optional)
                    <Show when={manualOverridesCount() > 0}>
                      <span class="badge badge-primary badge-xs">
                        {manualOverridesCount()} custom
                      </span>
                    </Show>
                  </div>
                  <p class="text-[11px] opacity-70">
                    AI already adjusts for local seasons, holidays, and events. Only expand this to
                    lock a manual rate or minimum stay for specific dates.
                  </p>
                </div>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs gap-1"
                  onClick={() => setShowManualOverrides((prev) => !prev)}
                >
                  {showManualOverrides() ? "Hide Date Overrides" : "Add / Manage Overrides"}
                  <Show when={showManualOverrides()} fallback={<ChevronDown class="w-3.5 h-3.5" />}>
                    <ChevronUp class="w-3.5 h-3.5" />
                  </Show>
                </button>
              </div>
            </Show>

            <Show when={!isAiDynamic() || showManualOverrides()}>
              <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="text-xs font-bold flex items-center gap-1.5">
                  <Calendar class="w-3.5 h-3.5 text-primary" />{" "}
                  {isAiDynamic()
                    ? "Lock a Custom Date Override"
                    : "Seasonal & Holiday Rate Windows"}
                </span>
                <p class="text-[11px] opacity-70">
                  {isAiDynamic()
                    ? "Pin a fixed rate or custom AI ± offset for a specific event, holiday, or personal window."
                    : "Mix & match per season: set a fixed rate for one season and use the AI generated price ± your offset for another season on the same property."}
                </p>
              </div>
              <div class="flex flex-wrap gap-1">
                <button
                  type="button"
                  class="btn btn-outline btn-xs"
                  onClick={() => applySeasonalPreset("SUMMER")}
                >
                  + Peak Summer
                </button>
                <button
                  type="button"
                  class="btn btn-outline btn-xs"
                  onClick={() => applySeasonalPreset("THANKSGIVING")}
                >
                  + Thanksgiving
                </button>
                <button
                  type="button"
                  class="btn btn-outline btn-xs"
                  onClick={() => applySeasonalPreset("HOLIDAYS")}
                >
                  + Winter Holidays
                </button>
              </div>
            </div>

            {/* Per-Season Mode Switcher: Fixed Price vs AI Price ± Offset */}
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[11px] font-semibold opacity-75">Season Pricing Mode:</span>
                <div class="join">
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      ovPricingMode() === "FIXED" ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => handleSelectSeasonMode("FIXED")}
                  >
                    Fixed Price
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs join-item gap-1 ${
                      hostPlusGate()?.source === "SEASON_AI"
                        ? "btn-warning ring-2 ring-warning"
                        : ovPricingMode() === "AI_ADJUSTED"
                        ? "btn-secondary"
                        : "btn-outline"
                    }`}
                    onClick={(e) => handleSelectSeasonMode("AI_ADJUSTED", e.currentTarget)}
                  >
                    <Sparkles class="w-3 h-3" />
                    AI Price ± Offset
                    <Show when={!props.isHostPlus}>
                      <span class="badge badge-warning badge-xs">Host Plus</span>
                    </Show>
                  </button>
                </div>
              </div>

              <Show when={hostPlusGate()?.source === "SEASON_AI"}>
                <AnchoredHostPlusCallout
                  featureName={hostPlusGate()!.featureName}
                  headline="Upgrade to Host Plus to unlock AI Smart Pricing Agent"
                  detail={hostPlusGate()!.reason}
                  returnTo={props.returnTo ?? "/dashboard"}
                  anchorEl={hostPlusGate()!.anchorEl ?? null}
                  pointerAlign="left"
                  onDismiss={() => setHostPlusGate(null)}
                />
              </Show>
            </div>

            <Show when={ovError()}>
              <div class="alert alert-error text-xs py-1.5">
                <span>{ovError()}</span>
              </div>
            </Show>

            <div class="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
              <label class="form-control sm:col-span-2">
                <span class="label-text text-[11px] font-semibold mb-0.5">Season / Event Label</span>
                <input
                  type="text"
                  placeholder="e.g. Spring Break"
                  class="input input-bordered input-xs w-full"
                  value={ovLabel()}
                  onInput={(e) => setOvLabel(e.currentTarget.value)}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-0.5">Start Date</span>
                <input
                  type="date"
                  class="input input-bordered input-xs w-full"
                  value={ovStart()}
                  onInput={(e) => setOvStart(e.currentTarget.value)}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-0.5">End Date</span>
                <input
                  type="date"
                  class="input input-bordered input-xs w-full"
                  value={ovEnd()}
                  onInput={(e) => setOvEnd(e.currentTarget.value)}
                />
              </label>

              <Show
                when={ovPricingMode() === "FIXED"}
                fallback={
                  <div class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-0.5">AI Season Price</span>
                    <button
                      type="button"
                      class="btn btn-secondary btn-xs w-full gap-1"
                      disabled={ovAiLoading()}
                      onClick={(e) => void handleFetchAiSeasonPrice(e.currentTarget)}
                    >
                      <Sparkles class="w-3 h-3" />
                      {ovAiLoading()
                        ? "Pricing..."
                        : ovAiRateCents()
                        ? `AI $${Math.round(ovAiRateCents()! / 100)}`
                        : "Get AI Price"}
                    </button>
                  </div>
                }
              >
                <label class="form-control">
                  <span class="label-text text-[11px] font-semibold mb-0.5">Fixed ($/night)</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="250"
                    class="input input-bordered input-xs w-full"
                    value={ovRateDollars()}
                    onInput={(e) => setOvRateDollars(e.currentTarget.value)}
                  />
                </label>
              </Show>

              <label class="form-control">
                <span class="label-text text-[11px] font-semibold mb-0.5">Min Nights</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Optional"
                  class="input input-bordered input-xs w-full"
                  value={ovMinNights()}
                  onInput={(e) => setOvMinNights(e.currentTarget.value)}
                />
              </label>
            </div>

            {/* AI Season Offset Controls when AI_ADJUSTED mode is selected */}
            <Show when={ovPricingMode() === "AI_ADJUSTED"}>
              <div class="rounded-lg border border-secondary/30 bg-base-100 p-2.5 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-3 text-xs">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-semibold">Season Offset (AI ± Amount):</span>
                      <div class="join">
                        <button
                          type="button"
                          class={`btn btn-xs join-item ${
                            ovAdjSign() === 1 ? "btn-secondary" : "btn-outline"
                          }`}
                          onClick={() => setOvAdjSign(1)}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          class={`btn btn-xs join-item ${
                            ovAdjSign() === -1 ? "btn-secondary" : "btn-outline"
                          }`}
                          onClick={() => setOvAdjSign(-1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={ovAdjType() === "PERCENT" ? 200 : 5000}
                          step="1"
                          class="input input-bordered input-xs join-item w-20"
                          aria-label="Seasonal AI price offset amount"
                          value={ovAdjAmount()}
                          onInput={(e) => setOvAdjAmount(e.currentTarget.value)}
                        />
                        <select
                          class="select select-bordered select-xs join-item"
                          aria-label="Seasonal AI price offset unit"
                          value={ovAdjType()}
                          onChange={(e) =>
                            setOvAdjType(e.currentTarget.value as PriceAdjustmentType)
                          }
                        >
                          <option value="DOLLARS">$</option>
                          <option value="PERCENT">%</option>
                        </select>
                      </div>
                    </div>

                    <label class="flex items-center gap-1.5">
                      <span class="font-semibold">Min Acceptable ($/nt):</span>
                      <input
                        type="number"
                        min={1}
                        step="1"
                        placeholder="e.g. 75"
                        aria-label="Minimum acceptable AI price per night"
                        class="input input-bordered input-xs w-20"
                        value={props.aiMinRateDollars ?? ""}
                        onInput={(e) => {
                          const nextMin = e.currentTarget.value;
                          props.onAiMinRateDollarsChange?.(nextMin);
                          if (isAiDynamic()) {
                            syncBaseRateFromAi(
                              props.aiSuggestedRateCents ?? null,
                              aiAdjType(),
                              aiAdjVal(),
                              nextMin,
                              props.aiMaxRateDollars ?? ""
                            );
                          }
                        }}
                      />
                    </label>
                  </div>

                  <Show when={ovEffectiveAiRateCents()}>
                    {(eff) => (
                      <div class="text-xs font-bold text-secondary flex flex-wrap items-center gap-1">
                        <span>
                          AI ${(ovAiRateCents()! / 100).toFixed(0)}{" "}
                          {formatSignedAdjustment(ovAdjType(), ovSignedAdjValue())} = $
                          {(eff() / 100).toFixed(0)}/night
                        </span>
                        <Show when={ovFloorApplied()}>
                          <span class="badge badge-warning badge-xs font-semibold">
                            Min Floor Applied
                          </span>
                        </Show>
                        <Show when={ovAiDemand()}>
                          <span class="badge badge-ghost badge-xs">
                            {typeof ovAiMeta()?.demandIndex === "number"
                              ? `${ovAiMeta()!.demandIndex!.toFixed(2)}× ${ovAiDemand()}`
                              : ovAiDemand()}
                          </span>
                        </Show>
                        <Show when={ovAiMeta()?.webGrounded}>
                          <span class="badge badge-success badge-outline badge-xs">
                            Live Web Comps
                          </span>
                        </Show>
                      </div>
                    )}
                  </Show>
                </div>

                <Show
                  when={
                    ovAiMeta()?.anchoredToBaseRateCents ||
                    ovAiMeta()?.marketAdrCents ||
                    ovAiMeta()?.estimatedOccupancyPercent
                  }
                >
                  <div class="flex flex-wrap items-center gap-2 text-[11px] opacity-75">
                    <Show when={ovAiMeta()?.anchoredToBaseRateCents}>
                      <span>
                        Anchored to{" "}
                        <strong>
                          ${Math.round(ovAiMeta()!.anchoredToBaseRateCents! / 100)} base
                        </strong>
                      </span>
                    </Show>
                    <Show when={ovAiMeta()?.marketAdrCents}>
                      <span>
                        Local Market ADR:{" "}
                        <strong>${Math.round(ovAiMeta()!.marketAdrCents! / 100)}/nt</strong>
                      </span>
                    </Show>
                    <Show when={ovAiMeta()?.estimatedOccupancyPercent}>
                      <span>
                        Est. Season Occupancy:{" "}
                        <strong>{ovAiMeta()!.estimatedOccupancyPercent}%</strong>
                      </span>
                    </Show>
                  </div>
                </Show>

                <Show when={ovAiRationale()}>
                  <p class="text-[11px] opacity-75">{ovAiRationale()}</p>
                </Show>

                <label class="flex items-start gap-2 cursor-pointer text-[11px] pt-1 border-t border-base-200">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs checkbox-secondary mt-0.5"
                    checked={ovRepeatAnnually()}
                    onChange={(e) => setOvRepeatAnnually(e.currentTarget.checked)}
                  />
                  <span>
                    <strong>Auto-refresh AI price at the start of every season &amp; repeat yearly</strong>
                    <span class="block opacity-75">
                      Before each season begins (and each new year), Vacation Marketplace automatically
                      re-pulls the fresh AI market price, applies your offset, updates your rate, and
                      notifies you by email/SMS.
                    </span>
                  </span>
                </label>
              </div>
            </Show>

            <div class="flex justify-end">
              <button
                type="button"
                class="btn btn-outline btn-primary btn-xs gap-1"
                disabled={props.addingOverride}
                onClick={() => void handleAddOverrideClick()}
              >
                <PlusCircle class="w-3.5 h-3.5" />
                {props.addingOverride
                  ? "Adding Window..."
                  : ovPricingMode() === "AI_ADJUSTED"
                  ? "Add AI-Priced Season Window"
                  : "Add Fixed Season Window"}
              </button>
            </div>

            <Show
              when={props.rateOverrides.length > 0}
              fallback={
                <p class="text-[11px] opacity-65">
                  No seasonal/holiday rate windows added yet. Use a preset above or pick custom
                  dates.
                </p>
              }
            >
              <div class="space-y-1.5">
                <For each={props.rateOverrides}>
                  {(ov) => (
                    <div class="flex flex-wrap items-center justify-between gap-2 bg-base-100 rounded border border-base-300 px-2.5 py-1.5 text-xs">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold">{ov.label || "Seasonal Rate"}</span>
                        <span class="opacity-70">
                          ({formatUsDate(ov.startDate)} to {formatUsDate(ov.endDate)})
                        </span>
                        <Show
                          when={ov.pricingMode === "AI_ADJUSTED" && ov.aiSuggestedRateCents}
                          fallback={
                            <span class="badge badge-primary badge-xs">
                              Fixed · ${(ov.nightlyRateCents / 100).toFixed(0)}/night
                            </span>
                          }
                        >
                          <span class="badge badge-secondary badge-xs">
                            AI ${(ov.aiSuggestedRateCents! / 100).toFixed(0)}{" "}
                            {formatSignedAdjustment(
                              ov.adjustmentType ?? "DOLLARS",
                              ov.adjustmentValue ?? 0
                            )}{" "}
                            = ${(ov.nightlyRateCents / 100).toFixed(0)}/night
                          </span>
                        </Show>
                        <Show when={ov.minNights}>
                          <span class="badge badge-ghost badge-xs">
                            {ov.minNights}+ nights min
                          </span>
                        </Show>
                        <Show when={ov.pricingMode === "AI_ADJUSTED" && ov.repeatAnnually !== false}>
                          <span class="badge badge-info badge-outline badge-xs">
                            Auto-AI refresh yearly
                          </span>
                        </Show>
                        <Show when={ov.aiLastRefreshedAt}>
                          {(ts) => (
                            <span class="text-[10px] opacity-65">
                              Refreshed {formatUsDate(ts())}
                            </span>
                          )}
                        </Show>
                      </div>
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs text-error"
                        aria-label={`Remove ${ov.label || "seasonal rate"}`}
                        onClick={() => void props.onRemoveOverride(ov.id)}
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
          </div>
        </Show>
      </div>
    </div>
  );
}
