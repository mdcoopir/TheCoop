import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  DollarSign,
  PlusCircle,
  Sparkles,
  Trash2,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import AnchoredHostPlusCallout from "~/components/membership/AnchoredHostPlusCallout";
import AiPricingProfilePanel from "~/components/properties/AiPricingProfilePanel";
import {
  BaseRateAiButton,
  BaseRateAiResultBanner,
  BaseRateTrackChangesControl,
  type BaseRateAiState,
} from "~/components/properties/BaseRateAiHelper";
import {
  DEFAULT_AI_PRICING_PROFILE,
  PRICING_STRATEGY_OPTIONS,
  applyAiPriceAdjustment,
  computeDynamicPreviewNight,
  formatSignedAdjustment,
  strategySupportsLengthOfStayDiscounts,
  strategySupportsSeasonalOverrides,
  strategySupportsWeekendRates,
  type AiPricingProfile,
  type AiPropertyPricingEstimate,
  type AiSeasonPricingEstimate,
  type PreviewNightBreakdown,
  type PriceAdjustmentType,
  type PricingStrategyOption,
  type PricingStrategyType,
  type SeasonalPricingMode,
} from "~/lib/pricing-strategies";

export type { PricingStrategyType };

interface RateOverrideItem {
  id: string;
  dateRange: string;
  nightlyRateCents: number;
  label: string | null;
  minNights: number | null;
  pricingMode?: SeasonalPricingMode;
  aiSuggestedRateCents?: number | null;
  adjustmentType?: PriceAdjustmentType;
  adjustmentValue?: number;
  aiRationale?: string | null;
  repeatAnnually?: boolean;
  aiLastRefreshedAt?: string | null;
}

interface HostPricingStrategyPanelProps {
  propertyId: string;
  propertyTitle: string;
  isHostPlus: boolean;
  getIdToken: () => Promise<string>;
  onClose: () => void;
  onSaved?: (summary: {
    pricingStrategy: PricingStrategyType;
    baseNightlyRateCents: number;
  }) => void;
}

const DEFAULT_STRATEGIES: PricingStrategyOption[] = PRICING_STRATEGY_OPTIONS;

const WEEKDAY_LABELS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
];

function parsePgRange(range: string): { start: string; end: string } | null {
  const match = range.match(/^[\[(](\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})[\])]$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2] };
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export default function HostPricingStrategyPanel(props: HostPricingStrategyPanelProps) {
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const actionFb = createActionFeedback();
  const [addingOverride, setAddingOverride] = createSignal(false);
  const [aiLoading, setAiLoading] = createSignal(false);
  const [hostPlusGateSource, setHostPlusGateSource] = createSignal<
    "AI_RECOMMEND" | "AI_CARD" | "SEASON_AI" | null
  >(null);
  const [hostPlusGateAnchorEl, setHostPlusGateAnchorEl] = createSignal<HTMLElement | null>(null);
  const [aiTip, setAiTip] = createSignal<{ rationale: string; seasonalTip: string } | null>(null);
  const [notice, setNotice] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [strategies, setStrategies] = createSignal<PricingStrategyOption[]>(DEFAULT_STRATEGIES);
  const [strategy, setStrategy] = createSignal<PricingStrategyType>("FIXED_BASE");
  const [baseRateDollars, setBaseRateDollars] = createSignal("200");
  const [weekendRateDollars, setWeekendRateDollars] = createSignal("");
  const [weekendDays, setWeekendDays] = createSignal<number[]>([5, 6]);
  const [weeklyDiscount, setWeeklyDiscount] = createSignal(0);
  const [monthlyDiscount, setMonthlyDiscount] = createSignal(0);
  const [minNights, setMinNights] = createSignal(1);
  const [maxNights, setMaxNights] = createSignal(30);
  const [overrides, setOverrides] = createSignal<RateOverrideItem[]>([]);

  // AI Smart Pricing Agent State
  const [aiSuggestedRateCents, setAiSuggestedRateCents] = createSignal<number | null>(null);
  const [aiAdjType, setAiAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
  const [aiAdjSign, setAiAdjSign] = createSignal<1 | -1>(1);
  const [aiAdjMag, setAiAdjMag] = createSignal("0");
  const [aiMinRateDollars, setAiMinRateDollars] = createSignal("");
  const [aiMaxRateDollars, setAiMaxRateDollars] = createSignal("");
  const [aiPricingRationale, setAiPricingRationale] = createSignal<string | null>(null);
  const [aiWeekendRatio, setAiWeekendRatio] = createSignal<number>(1.15);
  const [aiPricingProfile, setAiPricingProfile] = createSignal<AiPricingProfile>({
    ...DEFAULT_AI_PRICING_PROFILE,
  });
  const [agentLoading, setAgentLoading] = createSignal(false);
  const [selectedPreviewIso, setSelectedPreviewIso] = createSignal<string | null>(null);
  const [baseRateAiState, setBaseRateAiState] = createSignal<BaseRateAiState>({
    loading: false,
    error: null,
    estimate: null,
    selectedTier: "market",
    showHostPlusGate: false,
    anchorEl: null,
  });

  // New Date-Range Override Form
  const [ovPricingMode, setOvPricingMode] = createSignal<SeasonalPricingMode>("FIXED");
  const [ovLabel, setOvLabel] = createSignal("");
  const [ovStart, setOvStart] = createSignal("");
  const [ovEnd, setOvEnd] = createSignal("");
  const [ovRateDollars, setOvRateDollars] = createSignal("");
  const [ovMinNights, setOvMinNights] = createSignal("");
  const [ovAiRateCents, setOvAiRateCents] = createSignal<number | null>(null);
  const [ovAiRationale, setOvAiRationale] = createSignal<string | null>(null);
  const [ovAdjSign, setOvAdjSign] = createSignal<1 | -1>(1);
  const [ovAdjType, setOvAdjType] = createSignal<PriceAdjustmentType>("DOLLARS");
  const [ovAdjMag, setOvAdjMag] = createSignal("0");
  const [ovRepeatAnnually, setOvRepeatAnnually] = createSignal(true);
  const [ovAiLoading, setOvAiLoading] = createSignal(false);
  const [refreshingAiSeasons, setRefreshingAiSeasons] = createSignal(false);
  const [showManualOverrides, setShowManualOverrides] = createSignal(false);

  // Live Preview Calendar Month
  const today = new Date();
  const [viewYear, setViewYear] = createSignal(today.getFullYear());
  const [viewMonth, setViewMonth] = createSignal(today.getMonth());

  const supportsWeekend = () => strategySupportsWeekendRates(strategy());
  const supportsSeasonal = () => strategySupportsSeasonalOverrides(strategy());
  const supportsStayDiscounts = () => strategySupportsLengthOfStayDiscounts(strategy());
  const isAiDynamic = () => strategy() === "AI_DYNAMIC";
  const aiManagedOverrides = createMemo(() =>
    overrides().filter((o) => o.pricingMode === "AI_ADJUSTED")
  );
  const manualOverridesCount = createMemo(
    () => overrides().filter((o) => o.pricingMode !== "AI_ADJUSTED").length
  );

  const signedAiAdjValue = () => {
    const raw = Math.max(0, Number(aiAdjMag()) || 0);
    const mag = aiAdjType() === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
    return aiAdjSign() * mag;
  };

  const ovSignedAdjValue = () => {
    const raw = Math.max(0, Number(ovAdjMag()) || 0);
    const mag = ovAdjType() === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
    return ovAdjSign() * mag;
  };

  const syncBaseFromAi = (
    suggested = aiSuggestedRateCents(),
    type = aiAdjType(),
    val = signedAiAdjValue(),
    minStr = aiMinRateDollars(),
    maxStr = aiMaxRateDollars(),
    weekendRatioOverride?: number
  ) => {
    if (!suggested || suggested < 100) return;
    const minCents = minStr.trim() ? Math.round(Number(minStr) * 100) : null;
    const maxCents = maxStr.trim() ? Math.round(Number(maxStr) * 100) : null;
    const eff = applyAiPriceAdjustment(suggested, type, val, minCents, maxCents);
    setBaseRateDollars(String(Math.round(eff / 100)));

    if (isAiDynamic()) {
      const ratio = Math.max(1.0, Math.min(1.6, weekendRatioOverride ?? aiWeekendRatio()));
      const aiWeekendCents = applyAiPriceAdjustment(
        Math.round(suggested * ratio),
        type,
        val,
        minCents,
        maxCents
      );
      setWeekendRateDollars(String(Math.round(aiWeekendCents / 100)));
    }
  };

  const loadData = async (propertyId: string) => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/pricing-strategy`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        property?: {
          baseNightlyRateCents: number;
          pricingStrategy: PricingStrategyType;
          aiSuggestedNightlyRateCents?: number | null;
          aiPriceAdjustmentType?: PriceAdjustmentType;
          aiPriceAdjustmentValue?: number;
          aiMinNightlyRateCents?: number | null;
          aiMaxNightlyRateCents?: number | null;
          aiPricingRationale?: string | null;
          aiPricingProfile?: AiPricingProfile | null;
          weekendNightlyRateCents: number | null;
          weekendDays: number[];
          weeklyDiscountPercent: number;
          monthlyDiscountPercent: number;
          minNights: number;
          maxNights: number;
        };
        rateOverrides?: RateOverrideItem[];
        strategies?: PricingStrategyOption[];
        error?: string;
      };
      if (!res.ok || !data.property) {
        setNotice({ type: "error", text: data.error || "Unable to load pricing strategy." });
        return;
      }

      const p = data.property;
      setStrategy(p.pricingStrategy || "FIXED_BASE");
      setBaseRateDollars((p.baseNightlyRateCents / 100).toFixed(0));
      setAiSuggestedRateCents(p.aiSuggestedNightlyRateCents ?? null);
      const loadedAdjType: PriceAdjustmentType =
        p.aiPriceAdjustmentType === "PERCENT" ? "PERCENT" : "DOLLARS";
      const loadedAdjVal = p.aiPriceAdjustmentValue ?? 0;
      setAiAdjType(loadedAdjType);
      setAiAdjSign(loadedAdjVal < 0 ? -1 : 1);
      setAiAdjMag(
        loadedAdjType === "PERCENT"
          ? String(Math.abs(loadedAdjVal))
          : String(Math.round(Math.abs(loadedAdjVal) / 100))
      );
      setAiMinRateDollars(
        p.aiMinNightlyRateCents ? (p.aiMinNightlyRateCents / 100).toFixed(0) : ""
      );
      setAiMaxRateDollars(
        p.aiMaxNightlyRateCents ? (p.aiMaxNightlyRateCents / 100).toFixed(0) : ""
      );
      setAiPricingRationale(p.aiPricingRationale ?? null);
      if (p.aiPricingProfile) {
        setAiPricingProfile({
          ...DEFAULT_AI_PRICING_PROFILE,
          ...p.aiPricingProfile,
        });
      }
      setWeekendRateDollars(
        p.weekendNightlyRateCents ? (p.weekendNightlyRateCents / 100).toFixed(0) : ""
      );
      setWeekendDays(Array.isArray(p.weekendDays) && p.weekendDays.length ? p.weekendDays : [5, 6]);
      setWeeklyDiscount(p.weeklyDiscountPercent ?? 0);
      setMonthlyDiscount(p.monthlyDiscountPercent ?? 0);
      setMinNights(p.minNights ?? 1);
      setMaxNights(p.maxNights ?? 30);
      setOverrides(data.rateOverrides ?? []);
      if (data.strategies?.length) {
        setStrategies(data.strategies);
      }
    } catch {
      setNotice({ type: "error", text: "Network error loading pricing strategy." });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => props.propertyId,
    (id) => {
      if (id) void loadData(id);
    }
  );

  const toggleWeekendDay = (day: number) => {
    setWeekendDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleSaveStrategy = async (e: Event) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const baseCents = Math.round(Number(baseRateDollars()) * 100);
      const weekendCents =
        supportsWeekend() && weekendRateDollars().trim()
          ? Math.round(Number(weekendRateDollars()) * 100)
          : null;

      if (!Number.isFinite(baseCents) || baseCents < 100) {
        setNotice({ type: "error", text: "Base nightly rate must be at least $1.00." });
        return;
      }
      if (weekendCents !== null && (!Number.isFinite(weekendCents) || weekendCents < 100)) {
        setNotice({ type: "error", text: "Weekend nightly rate must be at least $1.00." });
        return;
      }

      const aiMinCents = aiMinRateDollars().trim()
        ? Math.round(Number(aiMinRateDollars()) * 100)
        : null;
      const aiMaxCents = aiMaxRateDollars().trim()
        ? Math.round(Number(aiMaxRateDollars()) * 100)
        : null;

      if (isAiDynamic()) {
        if (aiMinCents === null || !Number.isFinite(aiMinCents) || aiMinCents < 100) {
          setNotice({
            type: "error",
            text: "Please enter a Minimum Floor ($/night) before enabling AI Smart Pricing so your rate can never drop below your break-even price.",
          });
          return;
        }
        if (aiMaxCents !== null && (!Number.isFinite(aiMaxCents) || aiMaxCents < aiMinCents)) {
          setNotice({
            type: "error",
            text: "Max Ceiling must be greater than or equal to your Minimum Floor.",
          });
          return;
        }
      }

      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/pricing-strategy`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            pricingStrategy: strategy(),
            baseNightlyRateCents: baseCents,
            aiSuggestedNightlyRateCents: aiSuggestedRateCents(),
            aiPriceAdjustmentType: aiAdjType(),
            aiPriceAdjustmentValue: signedAiAdjValue(),
            aiMinNightlyRateCents: aiMinRateDollars().trim()
              ? Math.round(Number(aiMinRateDollars()) * 100)
              : null,
            aiMaxNightlyRateCents: aiMaxRateDollars().trim()
              ? Math.round(Number(aiMaxRateDollars()) * 100)
              : null,
            aiPricingRationale: aiPricingRationale(),
            aiPricingProfile: isAiDynamic() ? aiPricingProfile() : undefined,
            weekendNightlyRateCents: weekendCents,
            weekendDays: weekendDays(),
            weeklyDiscountPercent: supportsStayDiscounts() ? weeklyDiscount() : 0,
            monthlyDiscountPercent: supportsStayDiscounts() ? monthlyDiscount() : 0,
            minNights: minNights(),
            maxNights: maxNights(),
          }),
        }
      );
      const data = (await res.json()) as { error?: string; code?: string };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateSource("AI_CARD");
        return;
      }
      if (!res.ok) {
        setNotice({ type: "error", text: data.error || "Unable to save pricing strategy." });
        return;
      }

      actionFb.markDone("save");
      setNotice({
        type: "success",
        text: "Pricing strategy and date/stay rules saved! Guests will see updated rates immediately.",
      });
      props.onSaved?.({ pricingStrategy: strategy(), baseNightlyRateCents: baseCents });
    } catch {
      setNotice({ type: "error", text: "Network error saving pricing strategy." });
    } finally {
      setSaving(false);
    }
  };

  const handleRunAiPricingAgent = async (anchorEl?: HTMLElement | null) => {
    setNotice(null);
    if (!props.isHostPlus) {
      setHostPlusGateAnchorEl(anchorEl ?? null);
      setHostPlusGateSource("AI_CARD");
      return;
    }
    setHostPlusGateSource(null);
    setAgentLoading(true);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/ai-pricing-agent/estimate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId: props.propertyId,
          minAcceptableRateCents: aiMinRateDollars().trim()
            ? Math.round(Number(aiMinRateDollars()) * 100)
            : null,
          aiPricingProfile: aiPricingProfile(),
          mode: "FULL",
        }),
      });
      const data = (await res.json()) as {
        estimate?: AiPropertyPricingEstimate;
        code?: string;
        error?: string;
      };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateSource("AI_CARD");
        return;
      }
      if (!res.ok || !data.estimate) {
        setNotice({ type: "error", text: data.error || "Unable to calculate AI market price." });
        return;
      }
      setAiSuggestedRateCents(data.estimate.aiSuggestedNightlyRateCents);
      setAiPricingRationale(data.estimate.rationale);
      setAiPricingProfile((prev) => ({
        ...prev,
        aiLastMinuteMaxDiscountPercent:
          data.estimate!.lastMinuteDiscountPercent ?? prev.aiLastMinuteMaxDiscountPercent ?? 15,
        aiFarOutPremiumPercent:
          data.estimate!.farOutPremiumPercent ?? prev.aiFarOutPremiumPercent ?? 10,
        aiTargetOccupancyPercent:
          data.estimate!.estimatedOccupancyPercent ?? prev.aiTargetOccupancyPercent ?? 55,
        ...(Array.isArray(data.estimate!.recommendedMonthlySeasonalityCurve) &&
        data.estimate!.recommendedMonthlySeasonalityCurve.length === 12
          ? { aiMonthlySeasonalityCurve: data.estimate!.recommendedMonthlySeasonalityCurve }
          : {}),
        ...(data.estimate!.recommendedDayOfWeekCurve
          ? { aiDayOfWeekCurve: data.estimate!.recommendedDayOfWeekCurve }
          : {}),
      }));
      const rawBaseCents =
        data.estimate.rawAiRateCents ?? data.estimate.aiSuggestedNightlyRateCents;
      const ratio =
        rawBaseCents >= 100 && data.estimate.recommendedWeekendNightlyRateCents >= 100
          ? Math.max(1.0, Math.min(1.6, data.estimate.recommendedWeekendNightlyRateCents / rawBaseCents))
          : 1.15;
      setAiWeekendRatio(ratio);
      syncBaseFromAi(
        data.estimate.aiSuggestedNightlyRateCents,
        aiAdjType(),
        signedAiAdjValue(),
        aiMinRateDollars(),
        aiMaxRateDollars(),
        ratio
      );

      // Automatically save AI-detected local seasons so hosts don't have to build seasonal windows manually
      let autoAddedSeasons = 0;
      if (
        Array.isArray(data.estimate.seasonalSuggestions) &&
        data.estimate.seasonalSuggestions.length > 0
      ) {
        const existingKeys = new Set(
          overrides()
            .map((o) => parsePgRange(o.dateRange))
            .filter((r): r is { start: string; end: string } => r !== null)
            .map((r) => `${r.start}|${r.end}`)
        );
        const minCents = aiMinRateDollars().trim()
          ? Math.round(Number(aiMinRateDollars()) * 100)
          : null;
        const maxCents = aiMaxRateDollars().trim()
          ? Math.round(Number(aiMaxRateDollars()) * 100)
          : null;
        const effBaseCents = applyAiPriceAdjustment(
          data.estimate.aiSuggestedNightlyRateCents,
          aiAdjType(),
          signedAiAdjValue(),
          minCents,
          maxCents
        );
        const createdOverrides: RateOverrideItem[] = [];
        for (const sug of data.estimate.seasonalSuggestions) {
          const key = `${sug.startDate}|${sug.endDate}`;
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);
          const seasonBaseCents =
            typeof sug.demandIndex === "number" && effBaseCents >= 100
              ? Math.round((effBaseCents * sug.demandIndex) / 100) * 100
              : sug.rawAiRateCents ?? sug.aiSuggestedRateCents;
          const seasonEffectiveCents = applyAiPriceAdjustment(
            seasonBaseCents,
            aiAdjType(),
            signedAiAdjValue(),
            minCents,
            maxCents
          );
          try {
            const ovRes = await fetch(
              `${getApiBaseUrl()}/api/properties/${props.propertyId}/rate-overrides`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  startDate: sug.startDate,
                  endDate: sug.endDate,
                  nightlyRateCents: seasonEffectiveCents,
                  label: sug.label,
                  minNights: sug.minNights,
                  pricingMode: "AI_ADJUSTED",
                  aiSuggestedRateCents: seasonBaseCents,
                  adjustmentType: aiAdjType(),
                  adjustmentValue: signedAiAdjValue(),
                  aiRationale: sug.rationale,
                  repeatAnnually: true,
                }),
              }
            );
            const ovData = (await ovRes.json()) as { override?: RateOverrideItem };
            if (ovRes.ok && ovData.override) {
              createdOverrides.push(ovData.override);
              autoAddedSeasons += 1;
            }
          } catch {
            // Non-blocking: keep base AI estimate even if one seasonal insert fails
          }
        }
        if (createdOverrides.length > 0) {
          setOverrides((prev) => [...prev, ...createdOverrides]);
        }
      }

      setNotice({
        type: "success",
        text: `AI Pricing Agent calculated $${Math.round(data.estimate.aiSuggestedNightlyRateCents / 100)}/night${
          autoAddedSeasons > 0
            ? ` and automatically applied ${autoAddedSeasons} local seasonal window${autoAddedSeasons === 1 ? "" : "s"}`
            : ""
        }. Adjust your +/- offset below and click Save Pricing Strategy.`,
      });
    } catch {
      setNotice({ type: "error", text: "Network error running AI Pricing Agent." });
    } finally {
      setAgentLoading(false);
    }
  };

  const handleGetAiBaseRate = async (anchorEl: HTMLElement) => {
    setNotice(null);
    if (!props.isHostPlus) {
      setBaseRateAiState({
        loading: false,
        error: null,
        estimate: null,
        selectedTier: "market",
        showHostPlusGate: true,
        anchorEl,
      });
      return;
    }
    setBaseRateAiState({
      loading: true,
      error: null,
      estimate: null,
      selectedTier: "market",
      showHostPlusGate: false,
      anchorEl,
    });
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/ai-pricing-agent/estimate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId: props.propertyId,
          minAcceptableRateCents: aiMinRateDollars().trim()
            ? Math.round(Number(aiMinRateDollars()) * 100)
            : null,
          aiPricingProfile: aiPricingProfile(),
          mode: "QUICK_BASE",
        }),
      });
      const data = (await res.json()) as {
        estimate?: AiPropertyPricingEstimate;
        code?: string;
        error?: string;
      };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setBaseRateAiState({
          loading: false,
          error: null,
          estimate: null,
          selectedTier: "market",
          showHostPlusGate: true,
          anchorEl,
        });
        return;
      }
      if (!res.ok || !data.estimate) {
        setBaseRateAiState((prev) => ({
          ...prev,
          loading: false,
          error: data.error || "Unable to calculate AI Base Nightly Rate.",
        }));
        return;
      }
      const est = data.estimate;
      const tierFromProfile =
        aiPricingProfile().propertyTier === "BUDGET"
          ? "conservative"
          : aiPricingProfile().propertyTier === "UPSCALE" ||
            aiPricingProfile().propertyTier === "LUXURY"
          ? "premium"
          : "market";
      // Track-changes mode: hold the AI rate as a pending proposal instead of overwriting immediately
      setBaseRateAiState({
        loading: false,
        error: null,
        estimate: est,
        selectedTier: tierFromProfile,
        pendingProposedRateCents: est.aiSuggestedNightlyRateCents,
        previousRateDollars: baseRateDollars(),
        showHostPlusGate: false,
        anchorEl,
      });
    } catch {
      setBaseRateAiState((prev) => ({
        ...prev,
        loading: false,
        error: "Network error calculating AI Base Nightly Rate.",
      }));
    }
  };

  const handleFetchAiSeasonPrice = async (anchorEl?: HTMLElement | null) => {
    setNotice(null);
    if (!props.isHostPlus) {
      setHostPlusGateAnchorEl(anchorEl ?? null);
      setHostPlusGateSource("SEASON_AI");
      return;
    }
    if (!ovStart() || !ovEnd()) {
      setNotice({ type: "error", text: "Select start and end dates first to get an AI season price." });
      return;
    }
    setHostPlusGateSource(null);
    setOvAiLoading(true);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/ai-pricing-agent/estimate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId: props.propertyId,
          minAcceptableRateCents: aiMinRateDollars().trim()
            ? Math.round(Number(aiMinRateDollars()) * 100)
            : null,
          aiPricingProfile: aiPricingProfile(),
          season: {
            label: ovLabel().trim() || "Seasonal Window",
            startDate: ovStart(),
            endDate: ovEnd(),
          },
        }),
      });
      const data = (await res.json()) as {
        seasonEstimate?: AiSeasonPricingEstimate;
        code?: string;
        error?: string;
      };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateSource("SEASON_AI");
        return;
      }
      if (!res.ok || !data.seasonEstimate) {
        setNotice({ type: "error", text: data.error || "Unable to compute AI seasonal rate." });
        return;
      }
      setOvAiRateCents(data.seasonEstimate.aiSuggestedRateCents);
      setOvAiRationale(data.seasonEstimate.rationale);
      if (!ovMinNights()) setOvMinNights(String(data.seasonEstimate.recommendedMinNights));
    } catch {
      setNotice({ type: "error", text: "Network error generating AI seasonal price." });
    } finally {
      setOvAiLoading(false);
    }
  };

  const handleAddOverride = async () => {
    if (!ovStart() || !ovEnd()) {
      setNotice({ type: "error", text: "Enter start date and end date." });
      return;
    }

    let rateCents = 0;
    const isAiMode = ovPricingMode() === "AI_ADJUSTED";
    if (isAiMode) {
      if (!props.isHostPlus) {
        setHostPlusGateSource("SEASON_AI");
        return;
      }
      if (!ovAiRateCents()) {
        setNotice({ type: "error", text: 'Click "Get AI Price" first to generate the AI season rate.' });
        return;
      }
      rateCents = applyAiPriceAdjustment(ovAiRateCents()!, ovAdjType(), ovSignedAdjValue());
    } else {
      if (!ovRateDollars()) {
        setNotice({ type: "error", text: "Enter start date, end date, and nightly rate." });
        return;
      }
      rateCents = Math.round(Number(ovRateDollars()) * 100);
      if (!Number.isFinite(rateCents) || rateCents < 100) {
        setNotice({ type: "error", text: "Override rate must be at least $1.00." });
        return;
      }
    }

    setAddingOverride(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/rate-overrides`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            startDate: ovStart(),
            endDate: ovEnd(),
            nightlyRateCents: rateCents,
            label: ovLabel().trim() || null,
            minNights: ovMinNights().trim() ? Number(ovMinNights()) : null,
            pricingMode: ovPricingMode(),
            aiSuggestedRateCents: isAiMode ? ovAiRateCents() : null,
            adjustmentType: isAiMode ? ovAdjType() : "DOLLARS",
            adjustmentValue: isAiMode ? ovSignedAdjValue() : 0,
            aiRationale: isAiMode ? ovAiRationale() : null,
            repeatAnnually: isAiMode ? ovRepeatAnnually() : false,
          }),
        }
      );
      const data = (await res.json()) as { override?: RateOverrideItem; error?: string };
      if (!res.ok || !data.override) {
        setNotice({ type: "error", text: data.error || "Unable to add seasonal rate window." });
        return;
      }
      setOverrides((prev) => [...prev, data.override!]);
      setOvLabel("");
      setOvStart("");
      setOvEnd("");
      setOvRateDollars("");
      setOvMinNights("");
      setOvAiRateCents(null);
      setOvAiRationale(null);
      setOvAdjMag("0");
      setNotice({ type: "success", text: "Added seasonal/holiday rate window." });
    } catch {
      setNotice({ type: "error", text: "Network error adding rate window." });
    } finally {
      setAddingOverride(false);
    }
  };

  const handleRefreshAiSeasonsNow = async (anchorEl?: HTMLElement | null) => {
    if (!props.isHostPlus) {
      setHostPlusGateAnchorEl(anchorEl ?? null);
      setHostPlusGateSource("SEASON_AI");
      return;
    }
    setRefreshingAiSeasons(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/rate-overrides/refresh-ai`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        summary?: { refreshed: number; rolledOver: number; notified: number };
        rateOverrides?: RateOverrideItem[];
        error?: string;
      };
      if (!res.ok) {
        setNotice({ type: "error", text: data.error || "Unable to refresh AI seasonal rates." });
        return;
      }
      if (Array.isArray(data.rateOverrides)) {
        setOverrides(data.rateOverrides);
      }
      const refreshed = data.summary?.refreshed ?? 0;
      const notified = data.summary?.notified ?? 0;
      actionFb.markDone("refreshAiSeasons");
      setNotice({
        type: "success",
        text:
          refreshed > 0
            ? `Refreshed ${refreshed} AI seasonal window${refreshed === 1 ? "" : "s"} with current market rates${notified > 0 ? " and sent your price update notification" : ""}.`
            : "No upcoming AI seasonal windows needed a refresh.",
      });
    } catch {
      setNotice({ type: "error", text: "Network error refreshing AI seasonal rates." });
    } finally {
      setRefreshingAiSeasons(false);
    }
  };

  const handleDeleteOverride = async (overrideId: string) => {
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/rate-overrides/${overrideId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (res.ok) {
        setOverrides((prev) => prev.filter((o) => o.id !== overrideId));
        setNotice({ type: "success", text: "Removed seasonal rate window." });
      }
    } catch {
      setNotice({ type: "error", text: "Unable to delete rate window." });
    }
  };

  const applySeasonalPreset = (preset: "SUMMER" | "THANKSGIVING" | "HOLIDAYS") => {
    const year = new Date().getFullYear() + 1;
    const base = Math.max(50, Number(baseRateDollars()) || 200);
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

  const handleAiSuggest = async () => {
    setNotice(null);
    setHostPlusGateSource(null);

    if (!props.isHostPlus) {
      setHostPlusGateSource("AI_RECOMMEND");
      return;
    }

    setAiLoading(true);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/pricing-strategy/ai-suggest`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        recommendation?: {
          recommendedStrategy: PricingStrategyType;
          rationale: string;
          weekendNightlyRateCents: number;
          weekendDays: number[];
          weeklyDiscountPercent: number;
          monthlyDiscountPercent: number;
          minNights: number;
          maxNights: number;
          seasonalTip: string;
        };
        code?: string;
        error?: string;
      };
      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateSource("AI_RECOMMEND");
        return;
      }
      if (!res.ok || !data.recommendation) {
        setNotice({ type: "error", text: data.error || "Unable to generate AI strategy." });
        return;
      }
      const rec = data.recommendation;
      setStrategy(rec.recommendedStrategy);
      setWeekendRateDollars(String(Math.round(rec.weekendNightlyRateCents / 100)));
      setWeekendDays(rec.weekendDays);
      setWeeklyDiscount(rec.weeklyDiscountPercent);
      setMonthlyDiscount(rec.monthlyDiscountPercent);
      setMinNights(rec.minNights);
      setMaxNights(rec.maxNights);
      setAiTip({ rationale: rec.rationale, seasonalTip: rec.seasonalTip });
      setNotice({
        type: "success",
        text: "Applied AI recommended pricing strategy — review below and click Save Strategy.",
      });
    } catch {
      setNotice({ type: "error", text: "Network error requesting AI pricing recommendation." });
    } finally {
      setAiLoading(false);
    }
  };

  // Calendar preview cells with exact per-day rate & source
  const parsedOverrides = createMemo(() =>
    overrides()
      .map((o) => {
        const parsed = parsePgRange(o.dateRange);
        return parsed ? { ...o, start: parsed.start, end: parsed.end } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
  );

  const previewMonthLabel = createMemo(() =>
    new Date(viewYear(), viewMonth(), 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    })
  );

  const previewCells = createMemo(() => {
    const y = viewYear();
    const m = viewMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const baseDollars = Math.max(0, Math.round(Number(baseRateDollars()) || 0));
    const wkndDollars = Math.max(0, Math.round(Number(weekendRateDollars()) || 0));
    const wkndList = supportsWeekend() ? weekendDays() : [];
    const minFloor = aiMinRateDollars().trim() ? Math.round(Number(aiMinRateDollars())) : null;
    const maxCeil = aiMaxRateDollars().trim() ? Math.round(Number(aiMaxRateDollars())) : null;
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeProfile = aiPricingProfile();
    const aiActive = isAiDynamic();

    const cells: Array<{
      day: number;
      iso: string;
      dollars: number;
      kind: "base" | "weekend" | "override";
      label?: string;
      breakdown: PreviewNightBreakdown;
    } | null> = [];

    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIsoDate(y, m, d);
      const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
      const matched = supportsSeasonal()
        ? parsedOverrides().find((o) => iso >= o.start && iso < o.end)
        : undefined;

      const breakdown = computeDynamicPreviewNight({
        isoDate: iso,
        todayIso,
        dayOfWeek: dow,
        baseDollars,
        weekendDollars: wkndDollars,
        weekendDays: wkndList,
        matchedOverride: matched
          ? {
              dollars: Math.round(matched.nightlyRateCents / 100),
              label: matched.label,
              isFixed: matched.pricingMode !== "AI_ADJUSTED",
            }
          : null,
        minFloorDollars: minFloor,
        maxCeilingDollars: maxCeil,
        profile: activeProfile,
        isAiDynamic: aiActive,
      });

      const kind: "base" | "weekend" | "override" = matched
        ? "override"
        : supportsWeekend() && wkndDollars > 0 && wkndList.includes(dow)
        ? "weekend"
        : "base";

      cells.push({
        day: d,
        iso,
        dollars: breakdown.finalDollars,
        kind,
        ...(matched?.label ? { label: matched.label } : {}),
        breakdown,
      });
    }
    return cells;
  });

  const selectedPreviewCell = createMemo(() => {
    const iso = selectedPreviewIso();
    if (!iso) return null;
    return previewCells().find((c) => c && c.iso === iso) ?? null;
  });

  const prevMonth = () => {
    if (viewMonth() === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };
  const nextMonth = () => {
    if (viewMonth() === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div class="mt-3 pt-4 border-t border-base-200 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="font-bold text-sm flex items-center gap-1.5">
            <DollarSign class="w-4 h-4 text-primary" />
            Pricing Strategy &amp; Stay Rules — {props.propertyTitle}
          </h4>
          <p class="text-[11px] opacity-75">
            Step 1: Choose your pricing strategy. Step 2: Configure the date, weekend, and stay-length
            options for that strategy.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class={`btn btn-secondary btn-outline btn-xs gap-1 ${
              hostPlusGateSource() === "AI_RECOMMEND" ? "ring-2 ring-warning border-warning" : ""
            }`}
            disabled={aiLoading()}
            onClick={(e) => {
              setHostPlusGateAnchorEl(e.currentTarget);
              void handleAiSuggest();
            }}
          >
            <Sparkles class="w-3.5 h-3.5" />
            {aiLoading() ? "Analyzing..." : "AI Recommend Strategy"}
          </button>
          <button type="button" class="btn btn-ghost btn-xs" onClick={props.onClose}>
            Close
          </button>
        </div>
      </div>

      <Show when={hostPlusGateSource() === "AI_RECOMMEND"}>
        <AnchoredHostPlusCallout
          featureName="AI Recommend Strategy"
          headline="Get AI pricing strategy recommendations with Host Plus"
          detail="To use this feature, you have to be a Host Plus member. Host Plus recommends optimal weekend rates, seasonal boosts, and stay discounts for your market, plus gives you Host Listing Boost & website ad discounts."
          returnTo="/dashboard"
          anchorEl={hostPlusGateAnchorEl()}
          pointerAlign="right"
          onDismiss={() => setHostPlusGateSource(null)}
        />
      </Show>

      <Show when={aiTip()}>
        {(tip) => (
          <div class="rounded-box bg-secondary/10 border border-secondary/35 p-3 text-xs space-y-1">
            <p class="font-semibold">AI Strategy Rationale: {tip().rationale}</p>
            <p class="opacity-80">Seasonal Tip: {tip().seasonalTip}</p>
          </div>
        )}
      </Show>

      <Show when={notice()}>
        {(n) => (
          <div class={`alert ${n().type === "success" ? "alert-success" : "alert-error"} py-2 px-3 text-xs`}>
            <span>{n().text}</span>
          </div>
        )}
      </Show>

      <Show when={!loading()} fallback={<div class="skeleton h-48 w-full rounded-box" />}>
        <form onSubmit={(e) => void handleSaveStrategy(e)} class="space-y-4">
          {/* STEP 1: CHOOSE PRICING STRATEGY */}
          <div class="space-y-2">
            <span class="text-xs font-bold uppercase tracking-wide opacity-75 block">
              Step 1 — Select Your Pricing Strategy
            </span>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <For each={strategies()}>
                {(opt) => {
                  const selected = () => strategy() === opt.id;
                  const isGateTarget = () =>
                    opt.id === "AI_DYNAMIC" && hostPlusGateSource() === "AI_CARD";
                  return (
                    <button
                      type="button"
                      class={`text-left rounded-box border p-3 transition space-y-1 ${
                        isGateTarget()
                          ? "border-warning bg-warning/10 ring-2 ring-warning shadow-sm"
                          : selected()
                          ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                          : opt.id === "AI_DYNAMIC"
                          ? "border-secondary/50 bg-secondary/5 hover:border-secondary"
                          : "border-base-300 bg-base-100 hover:bg-base-200/50"
                      }`}
                      onClick={(e) => {
                        if (opt.id === "AI_DYNAMIC" && !props.isHostPlus) {
                          setHostPlusGateAnchorEl(e.currentTarget);
                          setHostPlusGateSource("AI_CARD");
                          return;
                        }
                        setHostPlusGateSource(null);
                        setStrategy(opt.id);
                        const base = Math.max(50, Number(baseRateDollars()) || 200);
                        if (opt.id === "AI_DYNAMIC") {
                          if (!aiMinRateDollars().trim()) {
                            setAiMinRateDollars(String(Math.max(1, Math.round(base * 0.7))));
                          }
                          if (!aiMaxRateDollars().trim()) {
                            setAiMaxRateDollars(String(Math.max(1, Math.round(base * 2.5))));
                          }
                        }
                        if (
                          (opt.id === "WEEKEND_PREMIUM" ||
                            opt.id === "SMART_BALANCED" ||
                            opt.id === "AI_DYNAMIC") &&
                          !weekendRateDollars()
                        ) {
                          setWeekendRateDollars(String(Math.round(base * 1.2)));
                        }
                        if (
                          (opt.id === "LENGTH_OF_STAY" ||
                            opt.id === "SMART_BALANCED" ||
                            opt.id === "AI_DYNAMIC") &&
                          weeklyDiscount() === 0 &&
                          monthlyDiscount() === 0
                        ) {
                          setWeeklyDiscount(10);
                          setMonthlyDiscount(20);
                        }
                      }}
                    >
                      <div class="flex items-center justify-between gap-1">
                        <span class="font-bold text-xs flex items-center gap-1">
                          <Show when={opt.id === "AI_DYNAMIC"}>
                            <Bot class="w-3.5 h-3.5 text-secondary shrink-0" />
                          </Show>
                          {opt.label}
                        </span>
                        <div class="flex items-center gap-1">
                          <Show when={opt.id === "AI_DYNAMIC"}>
                            <span class="badge badge-info badge-outline badge-xs">Beta</span>
                          </Show>
                          <Show when={opt.id === "AI_DYNAMIC" && !props.isHostPlus}>
                            <span class="badge badge-warning badge-xs">Host Plus</span>
                          </Show>
                          <Show when={selected()}>
                            <Check class="w-3.5 h-3.5 text-primary shrink-0" />
                          </Show>
                        </div>
                      </div>
                      <p class="text-[11px] font-semibold text-primary/90">{opt.tagline}</p>
                      <p class="text-[11px] opacity-75 leading-snug">{opt.description}</p>
                    </button>
                  );
                }}
              </For>
            </div>

            <Show when={hostPlusGateSource() === "AI_CARD"}>
              <div class="lg:ml-auto lg:w-2/3">
                <AnchoredHostPlusCallout
                  featureName="AI Smart Pricing Agent"
                  headline="Upgrade to Host Plus to unlock AI Smart Pricing Agent"
                  detail="To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to let our specialized AI pricing agent calculate market-driven rates plus or minus your custom offset."
                  returnTo="/dashboard"
                  anchorEl={hostPlusGateAnchorEl()}
                  pointerAlign="ai-grid-card"
                  onDismiss={() => setHostPlusGateSource(null)}
                />
              </div>
            </Show>
          </div>

          {/* STEP 2: TAILORED DATE, TIME & STAY SETUP */}
          <div class="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-4">
            <span class="text-xs font-bold uppercase tracking-wide opacity-75 block">
              Step 2 — Configure Date, Time &amp; Stay Setup
            </span>

            {/* Specialized AI Smart Pricing Agent Controls */}
            <Show when={isAiDynamic()}>
              <div class="rounded-box bg-base-100 border border-secondary/40 p-3 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="text-xs font-bold flex items-center gap-1.5">
                    <Bot class="w-4 h-4 text-secondary" /> AI Smart Pricing Agent (AI Price ± Offset)
                    <span class="badge badge-info badge-outline badge-xs">Beta</span>
                  </div>
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs gap-1"
                    disabled={agentLoading()}
                    onClick={(e) => void handleRunAiPricingAgent(e.currentTarget)}
                  >
                    <Sparkles class="w-3.5 h-3.5" />
                    {agentLoading() ? "Calculating..." : "Run AI Pricing Agent"}
                  </button>
                </div>

                <Show when={aiSuggestedRateCents()}>
                  {(aiCents) => (
                    <div class="text-xs bg-secondary/10 rounded px-2.5 py-1.5 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span>
                          AI Generated Rate: <strong>${(aiCents() / 100).toFixed(0)}/night</strong>{" "}
                          {formatSignedAdjustment(aiAdjType(), signedAiAdjValue())} ={" "}
                          <strong>${baseRateDollars()}/night</strong>
                        </span>
                        <Show when={weekendRateDollars().trim()}>
                          <span class="badge badge-secondary badge-outline badge-xs">
                            AI Weekends: ${weekendRateDollars()}/nt
                          </span>
                        </Show>
                      </div>
                      <Show when={aiPricingRationale()}>
                        <p class="text-[11px] opacity-80">{aiPricingRationale()}</p>
                      </Show>
                    </div>
                  )}
                </Show>

                {/* Personalize AI Pricing Questions + Collapsible Advanced Overrides */}
                <AiPricingProfilePanel
                  profile={aiPricingProfile()}
                  onChange={setAiPricingProfile}
                  defaultOpen={!aiSuggestedRateCents()}
                />

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <span class="label-text text-[11px] font-semibold block mb-1">
                      AI Price Offset (± $ or %)
                    </span>
                    <div class="join w-full">
                      <button
                        type="button"
                        class={`btn btn-xs join-item ${aiAdjSign() === 1 ? "btn-secondary" : "btn-outline"}`}
                        onClick={() => {
                          setAiAdjSign(1);
                          syncBaseFromAi(aiSuggestedRateCents(), aiAdjType(), Math.abs(signedAiAdjValue()));
                        }}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        class={`btn btn-xs join-item ${aiAdjSign() === -1 ? "btn-secondary" : "btn-outline"}`}
                        onClick={() => {
                          setAiAdjSign(-1);
                          syncBaseFromAi(aiSuggestedRateCents(), aiAdjType(), -Math.abs(signedAiAdjValue()));
                        }}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        class="input input-bordered input-xs join-item w-full"
                        value={aiAdjMag()}
                        onInput={(e) => {
                          setAiAdjMag(e.currentTarget.value);
                          const raw = Math.max(0, Number(e.currentTarget.value) || 0);
                          const mag = aiAdjType() === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
                          syncBaseFromAi(aiSuggestedRateCents(), aiAdjType(), aiAdjSign() * mag);
                        }}
                      />
                      <select
                        class="select select-bordered select-xs join-item"
                        value={aiAdjType()}
                        onChange={(e) => {
                          const t = e.currentTarget.value as PriceAdjustmentType;
                          setAiAdjType(t);
                          const raw = Math.max(0, Number(aiAdjMag()) || 0);
                          const mag = t === "PERCENT" ? Math.round(raw) : Math.round(raw * 100);
                          syncBaseFromAi(aiSuggestedRateCents(), t, aiAdjSign() * mag);
                        }}
                      >
                        <option value="DOLLARS">$</option>
                        <option value="PERCENT">%</option>
                      </select>
                    </div>
                  </div>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1 flex items-center gap-1">
                      Min Floor ($)
                      <span class="text-error font-bold">*</span>
                      <span class="badge badge-warning badge-outline badge-xs">Required</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      required={isAiDynamic()}
                      class={`input input-bordered input-xs bg-base-100 ${
                        !aiMinRateDollars().trim() ? "input-warning" : ""
                      }`}
                      value={aiMinRateDollars()}
                      onInput={(e) => {
                        setAiMinRateDollars(e.currentTarget.value);
                        syncBaseFromAi(
                          aiSuggestedRateCents(),
                          aiAdjType(),
                          signedAiAdjValue(),
                          e.currentTarget.value,
                          aiMaxRateDollars()
                        );
                      }}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">
                      Max Ceiling ($, rec.)
                    </span>
                    <input
                      type="number"
                      min={1}
                      class="input input-bordered input-xs bg-base-100"
                      value={aiMaxRateDollars()}
                      onInput={(e) => {
                        setAiMaxRateDollars(e.currentTarget.value);
                        syncBaseFromAi(
                          aiSuggestedRateCents(),
                          aiAdjType(),
                          signedAiAdjValue(),
                          aiMinRateDollars(),
                          e.currentTarget.value
                        );
                      }}
                    />
                  </label>
                </div>

                {/* Beta & Host Responsibility Legal Disclaimer */}
                <div class="rounded-lg border border-base-300 bg-base-200/50 px-2.5 py-2 text-[11px] leading-snug opacity-80">
                  <strong>AI Smart Pricing (Beta) — Host Responsibility Notice:</strong> Automated
                  rates are market-based recommendations only. You retain full unilateral control
                  and are solely responsible for setting your Minimum Floor, Maximum Ceiling, and
                  reviewing final listing prices (including compliance with local emergency
                  price-gouging laws). Vacation Marketplace does not guarantee occupancy, bookings,
                  or revenue.
                </div>

                {/* AI-Managed Local Seasons Summary */}
                <Show
                  when={aiManagedOverrides().length > 0}
                  fallback={
                    <p class="text-[11px] opacity-75 pt-1 border-t border-base-200">
                      Running the AI Pricing Agent automatically detects, applies, and yearly
                      refreshes your local seasons and holiday rates.
                    </p>
                  }
                >
                  <div class="pt-2 border-t border-base-200 space-y-1.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-[11px] font-bold opacity-85">
                        AI-Managed Local Seasons ({aiManagedOverrides().length} auto-applied ·
                        refreshes yearly)
                      </span>
                      <button
                        type="button"
                        class={`btn btn-xs gap-1 ${actionFb.isDone("refreshAiSeasons") ? "btn-success" : "btn-secondary btn-outline"}`}
                        disabled={refreshingAiSeasons()}
                        onClick={(e) => void handleRefreshAiSeasonsNow(e.currentTarget)}
                      >
                        <ActionLabel
                          pending={refreshingAiSeasons()}
                          done={actionFb.isDone("refreshAiSeasons")}
                          idle="Refresh AI Seasons Now"
                          pendingText="Refreshing..."
                          doneText="Refreshed!"
                          idleIcon={<Sparkles class="w-3 h-3" />}
                        />
                      </button>
                    </div>
                    <div class="space-y-1">
                      <For each={aiManagedOverrides()}>
                        {(ov) => {
                          const parsed = parsePgRange(ov.dateRange);
                          return (
                            <div class="flex flex-wrap items-center justify-between gap-2 rounded bg-base-200/60 px-2.5 py-1.5 text-xs">
                              <div class="flex flex-wrap items-center gap-1.5">
                                <span class="font-semibold">{ov.label || "AI Season"}:</span>
                                <span class="font-mono text-[11px]">
                                  {parsed ? `${formatUsDate(parsed.start)} → ${formatUsDate(parsed.end)}` : ov.dateRange}
                                </span>
                                <span class="badge badge-secondary badge-xs">
                                  AI ${(ov.nightlyRateCents / 100).toFixed(0)}/night
                                </span>
                                <Show when={ov.minNights}>
                                  <span class="opacity-75">· {ov.minNights}-night min</span>
                                </Show>
                              </div>
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs text-error"
                                onClick={() => void handleDeleteOverride(ov.id)}
                              >
                                <Trash2 class="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  </div>
                </Show>
              </div>
            </Show>

            {/* Base Rate + Stay Length Rules (Always shown) */}
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="form-control">
                <div class="flex items-center justify-between gap-1 mb-1">
                  <label
                    for={`panel-base-rate-${props.propertyId}`}
                    class="label-text text-xs font-semibold"
                  >
                    Base Nightly Rate (USD)
                  </label>
                  <BaseRateAiButton
                    loading={baseRateAiState().loading}
                    isHostPlus={props.isHostPlus}
                    onClick={(el) => void handleGetAiBaseRate(el)}
                  />
                </div>
                <Show
                  when={baseRateAiState().pendingProposedRateCents}
                  fallback={
                    <input
                      id={`panel-base-rate-${props.propertyId}`}
                      type="number"
                      min={1}
                      step="1"
                      required
                      class="input input-bordered input-sm bg-base-100"
                      value={baseRateDollars()}
                      onInput={(e) => setBaseRateDollars(e.currentTarget.value)}
                    />
                  }
                >
                  {(proposedCents) => (
                    <BaseRateTrackChangesControl
                      currentRateDollars={baseRateDollars()}
                      proposedRateCents={proposedCents()}
                      onAccept={() => {
                        const est = baseRateAiState().estimate;
                        const acceptedCents = proposedCents();
                        setAiSuggestedRateCents(acceptedCents);
                        if (isAiDynamic()) {
                          syncBaseFromAi(acceptedCents);
                        } else {
                          setBaseRateDollars(String(Math.round(acceptedCents / 100)));
                        }
                        if (est) {
                          setAiPricingRationale(est.rationale);
                          setAiPricingProfile((prev) => ({
                            ...prev,
                            aiLastMinuteMaxDiscountPercent:
                              est.lastMinuteDiscountPercent ??
                              prev.aiLastMinuteMaxDiscountPercent ??
                              15,
                            aiFarOutPremiumPercent:
                              est.farOutPremiumPercent ?? prev.aiFarOutPremiumPercent ?? 10,
                            aiTargetOccupancyPercent:
                              est.estimatedOccupancyPercent ??
                              prev.aiTargetOccupancyPercent ??
                              55,
                          }));
                        }
                        setBaseRateAiState((prev) => ({
                          ...prev,
                          pendingProposedRateCents: null,
                          previousRateDollars: null,
                        }));
                      }}
                      onDecline={() =>
                        setBaseRateAiState((prev) => ({
                          ...prev,
                          error: null,
                          estimate: null,
                          pendingProposedRateCents: null,
                          previousRateDollars: null,
                          showHostPlusGate: false,
                        }))
                      }
                    />
                  )}
                </Show>
              </div>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Minimum Nights</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  class="input input-bordered input-sm bg-base-100"
                  value={minNights()}
                  onInput={(e) => setMinNights(Math.max(1, Number(e.currentTarget.value) || 1))}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Maximum Nights</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  class="input input-bordered input-sm bg-base-100"
                  value={maxNights()}
                  onInput={(e) => setMaxNights(Math.max(1, Number(e.currentTarget.value) || 30))}
                />
              </label>
            </div>

            <BaseRateAiResultBanner
              state={baseRateAiState()}
              returnTo="/dashboard"
              onSelectTier={(tier, rateCents) => {
                setBaseRateAiState((prev) => ({
                  ...prev,
                  selectedTier: tier,
                  pendingProposedRateCents: rateCents,
                  previousRateDollars: baseRateDollars(),
                }));
              }}
              onApplyRecommendedExtras={(est) => {
                if (est.recommendedMinRateCents) {
                  setAiMinRateDollars(String(Math.round(est.recommendedMinRateCents / 100)));
                }
                setWeekendRateDollars(
                  String(Math.round(est.recommendedWeekendNightlyRateCents / 100))
                );
              }}
              onDismiss={() =>
                setBaseRateAiState((prev) => ({
                  ...prev,
                  error: null,
                  estimate: null,
                  pendingProposedRateCents: null,
                  previousRateDollars: null,
                  showHostPlusGate: false,
                }))
              }
            />

            {/* Weekend Rate Setup (hidden under AI_DYNAMIC since AI manages weekend fluctuations) */}
            <Show when={supportsWeekend() && !isAiDynamic()}>
              <div class="pt-3 border-t border-base-300 space-y-2.5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">
                      Weekend Nightly Rate (USD)
                    </span>
                    <input
                      type="number"
                      min={1}
                      step="1"
                      placeholder="e.g. 240"
                      class="input input-bordered input-sm bg-base-100"
                      value={weekendRateDollars()}
                      onInput={(e) => setWeekendRateDollars(e.currentTarget.value)}
                    />
                  </label>

                  <div>
                    <span class="label-text text-xs font-semibold block mb-1.5">
                      Days Treated as Weekend Nights
                    </span>
                    <div class="flex flex-wrap gap-1">
                      <For each={WEEKDAY_LABELS}>
                        {(item) => (
                          <button
                            type="button"
                            class={`btn btn-xs ${
                              weekendDays().includes(item.day) ? "btn-secondary" : "btn-outline"
                            }`}
                            onClick={() => toggleWeekendDay(item.day)}
                          >
                            {item.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                </div>
              </div>
            </Show>

            {/* Weekly & Monthly Discounts Setup */}
            <Show when={supportsStayDiscounts()}>
              <div class="pt-3 border-t border-base-300 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Weekly Stay Discount (7+ nights, %)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={75}
                    class="input input-bordered input-sm bg-base-100"
                    value={weeklyDiscount()}
                    onInput={(e) =>
                      setWeeklyDiscount(
                        Math.max(0, Math.min(75, Number(e.currentTarget.value) || 0))
                      )
                    }
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Monthly Stay Discount (28+ nights, %)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    class="input input-bordered input-sm bg-base-100"
                    value={monthlyDiscount()}
                    onInput={(e) =>
                      setMonthlyDiscount(
                        Math.max(0, Math.min(80, Number(e.currentTarget.value) || 0))
                      )
                    }
                  />
                </label>
              </div>
            </Show>

            {/* Seasonal & Holiday Date-Range Overrides */}
            <Show when={supportsSeasonal()}>
              <div class="pt-3 border-t border-base-300 space-y-3">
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
                        AI already adjusts for local seasons, holidays, and events. Only expand
                        this to lock a manual rate or minimum stay for specific dates.
                      </p>
                    </div>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs gap-1"
                      onClick={() => setShowManualOverrides((prev) => !prev)}
                    >
                      {showManualOverrides() ? "Hide Date Overrides" : "Add / Manage Overrides"}
                      <Show
                        when={showManualOverrides()}
                        fallback={<ChevronDown class="w-3.5 h-3.5" />}
                      >
                        <ChevronUp class="w-3.5 h-3.5" />
                      </Show>
                    </button>
                  </div>
                </Show>

                <Show when={!isAiDynamic() || showManualOverrides()}>
                  <div class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-bold flex items-center gap-1.5">
                    <Calendar class="w-3.5 h-3.5 text-primary" />{" "}
                    {isAiDynamic()
                      ? "Lock a Custom Date Override"
                      : "Seasonal & Holiday Date Windows"}
                  </span>
                  <div class="flex flex-wrap gap-1">
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost"
                      onClick={() => applySeasonalPreset("SUMMER")}
                    >
                      + Summer Peak Preset
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost"
                      onClick={() => applySeasonalPreset("THANKSGIVING")}
                    >
                      + Thanksgiving
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost"
                      onClick={() => applySeasonalPreset("HOLIDAYS")}
                    >
                      + Winter Holidays
                    </button>
                  </div>
                </div>

                <div class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span class="font-semibold opacity-75">Season Mode:</span>
                    <div class="join">
                      <button
                        type="button"
                        class={`btn btn-xs join-item ${
                          ovPricingMode() === "FIXED" ? "btn-primary" : "btn-outline"
                        }`}
                        onClick={() => setOvPricingMode("FIXED")}
                      >
                        Fixed Price
                      </button>
                      <button
                        type="button"
                        class={`btn btn-xs join-item gap-1 ${
                          hostPlusGateSource() === "SEASON_AI"
                            ? "btn-warning ring-2 ring-warning"
                            : ovPricingMode() === "AI_ADJUSTED"
                            ? "btn-secondary"
                            : "btn-outline"
                        }`}
                        onClick={(e) => {
                          if (!props.isHostPlus) {
                            setHostPlusGateAnchorEl(e.currentTarget);
                            setHostPlusGateSource("SEASON_AI");
                            return;
                          }
                          setHostPlusGateSource(null);
                          setOvPricingMode("AI_ADJUSTED");
                        }}
                      >
                        <Sparkles class="w-3 h-3" /> AI Price ± Offset
                        <Show when={!props.isHostPlus}>
                          <span class="badge badge-warning badge-xs">Host Plus</span>
                        </Show>
                      </button>
                    </div>
                  </div>

                  <Show when={hostPlusGateSource() === "SEASON_AI"}>
                    <AnchoredHostPlusCallout
                      featureName="AI Seasonal Pricing (± Offset)"
                      headline="Upgrade to Host Plus for AI Seasonal Pricing"
                      detail="To use this feature, you have to be a Host Plus member. Subscribe to Host Plus to generate AI seasonal rates and apply your own plus or minus dollar or percentage offset per season."
                      returnTo="/dashboard"
                      anchorEl={hostPlusGateAnchorEl()}
                      pointerAlign="left"
                      onDismiss={() => setHostPlusGateSource(null)}
                    />
                  </Show>
                </div>

                <div class="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                  <label class="form-control col-span-2">
                    <span class="label-text text-[11px] font-semibold mb-1">Season / Event Label</span>
                    <input
                      type="text"
                      placeholder="e.g. Holiday Week"
                      class="input input-bordered input-xs bg-base-100"
                      value={ovLabel()}
                      onInput={(e) => setOvLabel(e.currentTarget.value)}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">Start Date</span>
                    <input
                      type="date"
                      class="input input-bordered input-xs bg-base-100"
                      value={ovStart()}
                      onInput={(e) => setOvStart(e.currentTarget.value)}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">End Date</span>
                    <input
                      type="date"
                      class="input input-bordered input-xs bg-base-100"
                      value={ovEnd()}
                      onInput={(e) => setOvEnd(e.currentTarget.value)}
                    />
                  </label>
                  <Show
                    when={ovPricingMode() === "FIXED"}
                    fallback={
                      <button
                        type="button"
                        class="btn btn-secondary btn-xs gap-1"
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
                    }
                  >
                    <label class="form-control">
                      <span class="label-text text-[11px] font-semibold mb-1">Rate (USD)</span>
                      <input
                        type="number"
                        min={1}
                        placeholder="295"
                        class="input input-bordered input-xs bg-base-100"
                        value={ovRateDollars()}
                        onInput={(e) => setOvRateDollars(e.currentTarget.value)}
                      />
                    </label>
                  </Show>
                  <button
                    type="button"
                    class="btn btn-primary btn-outline btn-xs gap-1"
                    disabled={addingOverride()}
                    onClick={() => void handleAddOverride()}
                  >
                    <PlusCircle class="w-3.5 h-3.5" /> Add
                  </button>
                </div>

                <Show when={ovPricingMode() === "AI_ADJUSTED"}>
                  <div class="rounded bg-base-100 border border-secondary/30 p-2 space-y-2 text-xs">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <span class="font-semibold">Season Offset:</span>
                        <div class="join">
                          <button
                            type="button"
                            class={`btn btn-xs join-item ${ovAdjSign() === 1 ? "btn-secondary" : "btn-outline"}`}
                            onClick={() => setOvAdjSign(1)}
                          >
                            +
                          </button>
                          <button
                            type="button"
                            class={`btn btn-xs join-item ${ovAdjSign() === -1 ? "btn-secondary" : "btn-outline"}`}
                            onClick={() => setOvAdjSign(-1)}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            class="input input-bordered input-xs join-item w-16"
                            value={ovAdjMag()}
                            onInput={(e) => setOvAdjMag(e.currentTarget.value)}
                          />
                          <select
                            class="select select-bordered select-xs join-item"
                            value={ovAdjType()}
                            onChange={(e) => setOvAdjType(e.currentTarget.value as PriceAdjustmentType)}
                          >
                            <option value="DOLLARS">$</option>
                            <option value="PERCENT">%</option>
                          </select>
                        </div>
                      </div>
                      <Show when={ovAiRateCents()}>
                        {(aiRate) => (
                          <strong class="text-secondary">
                            AI ${(aiRate() / 100).toFixed(0)}{" "}
                            {formatSignedAdjustment(ovAdjType(), ovSignedAdjValue())} = $
                            {(
                              applyAiPriceAdjustment(aiRate(), ovAdjType(), ovSignedAdjValue()) / 100
                            ).toFixed(0)}
                            /night
                          </strong>
                        )}
                      </Show>
                    </div>
                    <label class="flex items-center gap-2 cursor-pointer text-[11px] opacity-85">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-secondary"
                        checked={ovRepeatAnnually()}
                        onChange={(e) => setOvRepeatAnnually(e.currentTarget.checked)}
                      />
                      <span>
                        Auto-refresh AI price at season start, repeat yearly, and notify me of the new
                        price
                      </span>
                    </label>
                  </div>
                </Show>

                <Show when={overrides().some((o) => o.pricingMode === "AI_ADJUSTED")}>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-80">
                    <span>
                      AI seasonal windows automatically re-pull fresh market rates at the start of
                      each season and notify you of the updated price.
                    </span>
                    <button
                      type="button"
                      class={`btn btn-xs gap-1 ${actionFb.isDone("refreshAiSeasons") ? "btn-success" : "btn-secondary btn-outline"}`}
                      disabled={refreshingAiSeasons()}
                      onClick={(e) => void handleRefreshAiSeasonsNow(e.currentTarget)}
                    >
                      <ActionLabel
                        pending={refreshingAiSeasons()}
                        done={actionFb.isDone("refreshAiSeasons")}
                        idle="Refresh AI Season Prices Now"
                        pendingText="Refreshing..."
                        doneText="Refreshed!"
                        idleIcon={<Sparkles class="w-3 h-3" />}
                      />
                    </button>
                  </div>
                </Show>

                <Show when={overrides().length > 0}>
                  <div class="space-y-1.5">
                    <For each={overrides()}>
                      {(ov) => {
                        const parsed = parsePgRange(ov.dateRange);
                        return (
                          <div class="flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-100 border border-base-300 px-3 py-1.5 text-xs">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span class="font-semibold">
                                {ov.label || "Custom Season"}:
                              </span>
                              <span class="font-mono text-[11px]">
                                {parsed ? `${formatUsDate(parsed.start)} → ${formatUsDate(parsed.end)}` : ov.dateRange}
                              </span>
                              <Show
                                when={ov.pricingMode === "AI_ADJUSTED" && ov.aiSuggestedRateCents}
                                fallback={
                                  <strong>Fixed · ${(ov.nightlyRateCents / 100).toFixed(0)}/night</strong>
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
                                <span class="opacity-75">· {ov.minNights}-night min</span>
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
                              onClick={() => void handleDeleteOverride(ov.id)}
                            >
                              <Trash2 class="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      }}
                    </For>
                  </div>
                </Show>
                  </div>
                </Show>
              </div>
            </Show>

            {/* Live Monthly Rate Calendar Preview */}
            <div class="pt-3 border-t border-base-300 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-bold">Live Nightly Rate Preview</span>
                <div class="flex items-center gap-2 text-[10px]">
                  <span class="badge badge-ghost badge-xs">Base</span>
                  <Show when={supportsWeekend()}>
                    <span class="badge badge-secondary badge-outline badge-xs">Weekend</span>
                  </Show>
                  <Show when={supportsSeasonal()}>
                    <span class="badge badge-warning badge-outline badge-xs">Seasonal</span>
                  </Show>
                  <div class="flex items-center gap-1 ml-1">
                    <button type="button" class="btn btn-ghost btn-xs btn-circle" onClick={prevMonth}>
                      <ChevronLeft class="w-3.5 h-3.5" />
                    </button>
                    <span class="font-semibold text-xs min-w-[105px] text-center">
                      {previewMonthLabel()}
                    </span>
                    <button type="button" class="btn btn-ghost btn-xs btn-circle" onClick={nextMonth}>
                      <ChevronRight class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div class="grid grid-cols-7 gap-1 text-center text-[10px]">
                <For each={["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]}>
                  {(d) => <span class="font-semibold opacity-60">{d}</span>}
                </For>
                <For each={previewCells()}>
                  {(cell) =>
                    cell ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPreviewIso((prev) => (prev === cell.iso ? null : cell.iso))
                        }
                        title={
                          cell.label
                            ? `${cell.label}: $${cell.dollars}/night (click for breakdown)`
                            : `$${cell.dollars}/night (click for breakdown)`
                        }
                        class={`rounded border py-1 px-0.5 leading-tight transition text-center ${
                          selectedPreviewIso() === cell.iso ? "ring-2 ring-primary" : ""
                        } ${
                          cell.kind === "override"
                            ? "border-warning bg-warning/15 font-semibold"
                            : cell.kind === "weekend"
                              ? "border-secondary/50 bg-secondary/10 font-semibold"
                              : "border-base-300 bg-base-100 hover:border-primary/50"
                        }`}
                      >
                        <div class="opacity-65 text-[9px]">{cell.day}</div>
                        <div class="font-mono text-[10px]">${cell.dollars}</div>
                      </button>
                    ) : (
                      <div />
                    )
                  }
                </For>
              </div>

              <Show when={selectedPreviewCell()}>
                {(sel) => (
                  <div class="rounded-box bg-base-100 border border-primary/40 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="font-bold">Why ${sel().dollars}/night on {sel().iso}:</span>
                      <span>
                        {sel().breakdown.anchorSource} (${sel().breakdown.anchorDollars})
                      </span>
                      <Show when={sel().breakdown.leadTimePercent !== 0}>
                        <span class="badge badge-info badge-outline badge-xs">
                          Lead-Time {sel().breakdown.leadTimePercent > 0 ? "+" : ""}
                          {sel().breakdown.leadTimePercent}%
                        </span>
                      </Show>
                      <Show when={sel().breakdown.pacingPercent !== 0}>
                        <span class="badge badge-secondary badge-outline badge-xs">
                          Pacing {sel().breakdown.pacingPercent > 0 ? "+" : ""}
                          {sel().breakdown.pacingPercent}%
                        </span>
                      </Show>
                      <Show when={sel().breakdown.floorApplied}>
                        <span class="badge badge-warning badge-xs">Floor Clamped</span>
                      </Show>
                      <Show when={sel().breakdown.ceilingApplied}>
                        <span class="badge badge-warning badge-xs">Ceiling Clamped</span>
                      </Show>
                    </div>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      onClick={() => setSelectedPreviewIso(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </Show>
            </div>

            <div class="flex justify-end pt-1">
              <button
                type="submit"
                class={`btn btn-sm gap-1.5 ${actionFb.isDone("save") ? "btn-success" : "btn-primary"}`}
                disabled={saving()}
              >
                <ActionLabel
                  pending={saving()}
                  done={actionFb.isDone("save")}
                  idle="Save Pricing Strategy"
                  pendingText="Saving..."
                  doneText="Saved!"
                  idleIcon={<Check class="w-4 h-4" />}
                />
              </button>
            </div>
          </div>
        </form>
      </Show>
    </div>
  );
}
