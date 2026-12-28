import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  Home,
  MapPin,
  DollarSign,
  Users,
  ImagePlus,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Star,
  Trash2,
  Compass,
  RefreshCw,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import {
  formatFullStreetAddress,
  isLookupReadyPostalCode,
  lookupPropertyAddress,
  splitStreetAndUnit,
  type AddressSuggestion,
} from "~/lib/address-lookup";
import StreetAddressAutocomplete from "~/components/forms/StreetAddressAutocomplete";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { RichTextEditor } from "~/components/editor/RichTextEditor";
import { richTextToPlainText, sanitizeRichText } from "~/lib/rich-text";
import {
  describeCancellationPolicy,
  loadCancellationPolicySettings,
  type CancellationPolicySettings,
} from "~/lib/cancellation-policies";
import VacationExperiencePicker from "~/components/experiences/VacationExperiencePicker";
import ListingImporterCard, {
  type ImportedPropertyDraft,
} from "~/components/properties/ListingImporterCard";
import AiListingCopyCard from "~/components/properties/AiListingCopyCard";
import SeasonalPhotosManager from "~/components/properties/SeasonalPhotosManager";
import type { GalleryPhotoLike, PropertyPhotoSeason } from "~/lib/seasonal-photos";
import type { PropertyDateRestriction } from "~/lib/date-restrictions";
import PricingStrategyFields from "~/components/properties/PricingStrategyFields";
import PricingGuideWizard, {
  clearPricingGuideCheckpoint,
  loadPricingGuideCheckpoint,
  savePricingGuideCheckpoint,
  type PricingGuideCheckpoint,
} from "~/components/properties/PricingGuideWizard";
import ListPropertyTabs, {
  LIST_PROPERTY_TAB_ORDER,
  type ListPropertyTabKey,
  type ListPropertyTabStatusMap,
} from "~/components/properties/ListPropertyTabs";
import HostCalendarPanel, {
  type DraftCalendarBlock,
} from "~/components/dashboard/HostCalendarPanel";
import {
  BaseRateAiButton,
  BaseRateAiResultBanner,
  BaseRateTrackChangesControl,
  type BaseRateAiState,
} from "~/components/properties/BaseRateAiHelper";
import BedConfigurationsEditor from "~/components/properties/BedConfigurationsEditor";
import {
  buildStarterBedConfigurations,
  createBedItem,
  makeBedId,
  summarizeBedConfigurations,
  type BedConfigurationItem,
} from "~/lib/bed-configurations";
import {
  DEFAULT_AI_PRICING_PROFILE,
  DEFAULT_HOST_PRICING_STRATEGY,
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
} from "~/lib/pricing-strategies";
import {
  MAX_VACATION_EXPERIENCES,
  fetchPropertyExperienceSuggestions,
  loadVacationExperiencesCatalog,
  type PublicVacationExperience,
  type SuggestedPropertyExperience,
} from "~/lib/vacation-experiences";

const PROPERTY_TYPES = [
  { value: "entire_home", label: "Entire Home" },
  { value: "cabin", label: "Cabin / Retreat" },
  { value: "condo", label: "Condo / Apartment" },
  { value: "private_room", label: "Private Room" },
  { value: "villa", label: "Villa" },
] as const;

const AMENITY_OPTIONS = [
  { id: "wifi", label: "Fast Wi-Fi" },
  { id: "pool", label: "Pool" },
  { id: "hot_tub", label: "Hot Tub" },
  { id: "ev_charger", label: "EV Charger" },
  { id: "kitchen", label: "Full Kitchen" },
  { id: "free_parking", label: "Free Parking" },
  { id: "ac", label: "Air Conditioning" },
  { id: "washer_dryer", label: "Washer & Dryer" },
  { id: "pet_friendly", label: "Pet Friendly" },
  { id: "workspace", label: "Dedicated Workspace" },
] as const;

const CANCELLATION_POLICY_TIERS = ["FLEXIBLE", "MODERATE", "STRICT"] as const;

function resolveInitialListPropertyTab(queryTab?: string | string[]): ListPropertyTabKey {
  const raw = typeof queryTab === "string" ? queryTab : "";
  if (
    raw === "basics" ||
    raw === "space" ||
    raw === "pricing" ||
    raw === "calendar" ||
    raw === "policies" ||
    raw === "photos"
  ) {
    return raw;
  }
  return "basics";
}

export default function NewPropertyPage() {
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = createSignal<ListPropertyTabKey>(
    resolveInitialListPropertyTab(searchParams.tab)
  );

  const handleSelectTab = (tab: ListPropertyTabKey) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const nextUrl = tab === "basics" ? "/properties/new" : `/properties/new?tab=${tab}`;
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
    }
  };

  const activeTabIndex = () => LIST_PROPERTY_TAB_ORDER.indexOf(activeTab());
  const canGoPrevTab = () => activeTabIndex() > 0;
  const canGoNextTab = () => activeTabIndex() < LIST_PROPERTY_TAB_ORDER.length - 1;
  const goPrevTab = () => {
    const idx = activeTabIndex();
    if (idx > 0) handleSelectTab(LIST_PROPERTY_TAB_ORDER[idx - 1]);
  };
  const goNextTab = () => {
    const idx = activeTabIndex();
    if (idx >= 0 && idx < LIST_PROPERTY_TAB_ORDER.length - 1) {
      handleSelectTab(LIST_PROPERTY_TAB_ORDER[idx + 1]);
    }
  };

  // Basic Details
  const [title, setTitle] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [propertyType, setPropertyType] = createSignal("entire_home");

  // Location & PostGIS Coordinates
  const [addressLine1, setAddressLine1] = createSignal("");
  const [addressLine2, setAddressLine2] = createSignal("");
  const [city, setCity] = createSignal("");
  const [stateProvince, setStateProvince] = createSignal("");
  const [postalCode, setPostalCode] = createSignal("");
  const [countryCode, setCountryCode] = createSignal("US");
  const [lat, setLat] = createSignal("34.8697");
  const [lng, setLng] = createSignal("-111.7610");
  const [lookingUpAddress, setLookingUpAddress] = createSignal(false);
  const [addressLookupNote, setAddressLookupNote] = createSignal<string | null>(null);
  let lastAutoLookupKey = "";

  const handleSelectAddressSuggestion = (suggestion: AddressSuggestion) => {
    const typedUnit = splitStreetAndUnit(addressLine1()).unit;
    const suggestionParts = splitStreetAndUnit(suggestion.addressLine1);
    const formattedUnit = splitStreetAndUnit(suggestion.formattedAddress).unit;
    const nextLine1 = suggestionParts.street || suggestion.addressLine1;
    const preservedUnit = typedUnit ?? suggestionParts.unit ?? formattedUnit;

    setAddressLine1(nextLine1);
    if (preservedUnit) {
      setAddressLine2(preservedUnit);
    }
    setCity(suggestion.city);
    setStateProvince(suggestion.stateProvince);
    if (suggestion.postalCode) setPostalCode(suggestion.postalCode);
    if (suggestion.countryCode) setCountryCode(suggestion.countryCode);
    setLat(suggestion.lat.toFixed(6));
    setLng(suggestion.lng.toFixed(6));
    lastAutoLookupKey = `${nextLine1.trim().toLowerCase()}|${(
      suggestion.postalCode || postalCode()
    )
      .trim()
      .toLowerCase()}|${(suggestion.countryCode || countryCode() || "US").trim().toUpperCase()}`;
    setAddressLookupNote(
      `Autofilled ${formatFullStreetAddress(nextLine1, preservedUnit ?? addressLine2())}, ${suggestion.city}, ${suggestion.stateProvince} & exact map coordinates.`
    );
  };

  const runAddressLookup = async (force = false, signal?: AbortSignal) => {
    const zip = postalCode().trim();
    const cc = countryCode().trim().toUpperCase() || "US";
    const street = addressLine1().trim();
    if (!isLookupReadyPostalCode(zip, cc)) {
      if (force) {
        setAddressLookupNote("Enter a valid 5-digit ZIP / postal code to derive city and state.");
      }
      return;
    }

    const key = `${street.toLowerCase()}|${zip.toLowerCase()}|${cc}`;
    if (!force && key === lastAutoLookupKey) return;
    lastAutoLookupKey = key;

    setLookingUpAddress(true);
    setAddressLookupNote(null);
    try {
      const token = await getIdToken();
      const resolved = await lookupPropertyAddress({
        addressLine1: street,
        postalCode: zip,
        countryCode: cc,
        token,
        ...(signal ? { signal } : {}),
      });
      if (!resolved) {
        if (force) {
          setAddressLookupNote("Could not find a matching city/state for that ZIP code.");
        }
        return;
      }
      setCity(resolved.city);
      setStateProvince(resolved.stateProvince);
      setLat(resolved.lat.toFixed(6));
      setLng(resolved.lng.toFixed(6));
      setAddressLookupNote(
        `Derived ${resolved.city}, ${resolved.stateProvince} & coordinates from your address and ZIP.`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (force) {
        setAddressLookupNote("Address lookup failed right now. You can still enter city and state manually.");
      }
    } finally {
      setLookingUpAddress(false);
    }
  };

  createEffect(
    () => ({
      street: addressLine1().trim(),
      zip: postalCode().trim(),
      cc: countryCode().trim().toUpperCase() || "US",
      hasUser: Boolean(user()),
    }),
    ({ street, zip, cc, hasUser }) => {
      if (typeof window === "undefined" || !hasUser) return;
      if (!isLookupReadyPostalCode(zip, cc)) return;
      // Trigger automatically once ZIP is valid (with or without street address)
      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        void runAddressLookup(false, controller.signal);
      }, street ? 350 : 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );

  // Capacity (Max Guests & Total Beds derived automatically from configured beds)
  const [bedrooms, setBedrooms] = createSignal(2);
  const [bathrooms, setBathrooms] = createSignal(2);
  const [spaceTouchedByHost, setSpaceTouchedByHost] = createSignal(false);
  const [amenitiesTouchedByHost, setAmenitiesTouchedByHost] = createSignal(false);
  const [bedConfigurations, setBedConfigurations] = createSignal<BedConfigurationItem[]>([
    createBedItem("KING", "Primary Bedroom", 1, 2),
    createBedItem("QUEEN", "Bedroom 2", 1, 2),
  ]);
  const bedTotals = createMemo(() => summarizeBedConfigurations(bedConfigurations()));
  const maxGuests = () => Math.max(1, bedTotals().maxGuests);
  const beds = () => bedTotals().totalBeds;

  // Pricing (entered in USD dollars, converted to integer cents on submit)
  const [nightlyRateDollars, setNightlyRateDollars] = createSignal("185");
  const [cleaningFeeDollars, setCleaningFeeDollars] = createSignal("75");
  const [securityDepositDollars, setSecurityDepositDollars] = createSignal("250");
  const [pricingStrategy, setPricingStrategy] = createSignal<PricingStrategyType>("FIXED_BASE");
  const [weekendRateDollars, setWeekendRateDollars] = createSignal("");
  const [weekendDays, setWeekendDays] = createSignal<number[]>([5, 6]);
  const [weeklyDiscountPercent, setWeeklyDiscountPercent] = createSignal(0);
  const [monthlyDiscountPercent, setMonthlyDiscountPercent] = createSignal(0);
  const [minNights, setMinNights] = createSignal(1);
  const [maxNights, setMaxNights] = createSignal(30);
  const [aiSuggestedRateCents, setAiSuggestedRateCents] = createSignal<number | null>(null);
  const [aiPriceAdjustmentType, setAiPriceAdjustmentType] =
    createSignal<PriceAdjustmentType>("DOLLARS");
  const [aiPriceAdjustmentValue, setAiPriceAdjustmentValue] = createSignal(0);
  const [aiMinRateDollars, setAiMinRateDollars] = createSignal("");
  const [aiMaxRateDollars, setAiMaxRateDollars] = createSignal("");
  const [aiPricingRationale, setAiPricingRationale] = createSignal<string | null>(null);
  const [aiPricingProfile, setAiPricingProfile] = createSignal<AiPricingProfile>({
    ...DEFAULT_AI_PRICING_PROFILE,
  });
  const [draftOverrides, setDraftOverrides] = createSignal<DraftRateOverride[]>([]);
  const [draftCalendarBlocks, setDraftCalendarBlocks] = createSignal<DraftCalendarBlock[]>([]);
  const [draftDateRestrictions, setDraftDateRestrictions] = createSignal<PropertyDateRestriction[]>(
    []
  );
  const [hostDefaultPricing, setHostDefaultPricing] = createSignal<HostDefaultPricingStrategy>(
    DEFAULT_HOST_PRICING_STRATEGY
  );
  const [hasCustomDefaultPricing, setHasCustomDefaultPricing] = createSignal(false);
  const [prefilledFromDefault, setPrefilledFromDefault] = createSignal(false);
  const [pricingTouchedByHost, setPricingTouchedByHost] = createSignal(false);
  const [showPricingGuide, setShowPricingGuide] = createSignal(false);
  const [savedGuideCheckpoint, setSavedGuideCheckpoint] =
    createSignal<PricingGuideCheckpoint | null>(null);
  const pricingGuideStorageKey = () => `coop.pricingGuideProgress:${user()?.id ?? "anon"}:new`;

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      if (typeof window === "undefined") return;
      const key = `coop.pricingGuideProgress:${userId ?? "anon"}:new`;
      const saved = loadPricingGuideCheckpoint(key);
      if (!saved) return;
      setSavedGuideCheckpoint(saved);
      if (!untrack(() => pricingTouchedByHost())) {
        const snap = saved.pricingSnapshot;
        const canUseAi = untrack(() => isHostPlus());
        setNightlyRateDollars(snap.baseRateDollars);
        setCleaningFeeDollars(snap.cleaningFeeDollars);
        setSecurityDepositDollars(snap.securityDepositDollars);
        setPricingStrategy(
          snap.strategy === "AI_DYNAMIC" && !canUseAi ? "FIXED_BASE" : snap.strategy
        );
        setMinNights(snap.minNights);
        setMaxNights(snap.maxNights);
        setWeekendRateDollars(snap.weekendRateDollars);
        setWeekendDays(snap.weekendDays?.length ? snap.weekendDays : [5, 6]);
        setWeeklyDiscountPercent(snap.weeklyDiscountPercent);
        setMonthlyDiscountPercent(snap.monthlyDiscountPercent);
        if (Array.isArray(snap.rateOverrides)) {
          setDraftOverrides(snap.rateOverrides);
        }
        setAiPriceAdjustmentType(snap.aiPriceAdjustmentType);
        setAiPriceAdjustmentValue(snap.aiPriceAdjustmentValue);
        setAiMinRateDollars(snap.aiMinRateDollars);
        setAiMaxRateDollars(snap.aiMaxRateDollars);
        if (snap.aiPricingProfile) {
          setAiPricingProfile(snap.aiPricingProfile);
        }
        setPricingTouchedByHost(true);
      }
    }
  );
  const [baseRateAiState, setBaseRateAiState] = createSignal<BaseRateAiState>({
    loading: false,
    error: null,
    estimate: null,
    selectedTier: "market",
    showHostPlusGate: false,
    anchorEl: null,
  });

  const isHostPlus = () => {
    const u = user();
    if (!u) return false;
    if (typeof u.hasHostPlus === "boolean") return u.hasHostPlus;
    if (u.tier !== "PREMIUM") return false;
    if (!u.premiumExpiresAt) return true;
    const expiryMs = new Date(u.premiumExpiresAt).getTime();
    return Number.isNaN(expiryMs) || expiryMs > Date.now();
  };

  const runAiPricingAgentForDraft = async (
    mode: "QUICK_BASE" | "FULL" = "FULL"
  ): Promise<AiPropertyPricingEstimate | null> => {
    const token = await getIdToken();
    const res = await fetch(`${getApiBaseUrl()}/api/properties/ai-pricing-agent/estimate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: title().trim() || undefined,
        propertyType: propertyType(),
        addressLine1: addressLine1().trim() || undefined,
        addressLine2: addressLine2().trim() || undefined,
        city: city().trim(),
        stateProvince: stateProvince().trim(),
        postalCode: postalCode().trim() || undefined,
        bedrooms: bedrooms(),
        bathrooms: bathrooms(),
        maxGuests: maxGuests(),
        amenities: selectedAmenities(),
        vacationExperiences: selectedExperiences(),
        currentBaseRateCents: Math.max(100, Math.round((Number(nightlyRateDollars()) || 185) * 100)),
        minAcceptableRateCents: aiMinRateDollars().trim()
          ? Math.max(100, Math.round(Number(aiMinRateDollars()) * 100))
          : null,
        aiPricingProfile: aiPricingProfile(),
        mode,
      }),
    });
    const data = (await res.json()) as {
      estimate?: AiPropertyPricingEstimate;
      code?: string;
      error?: string;
    };
    if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
      throw Object.assign(
        new Error(
          data.error || "To use this feature, you have to be a Host Plus member."
        ),
        { code: "HOST_PLUS_REQUIRED" }
      );
    }
    if (!res.ok || !data.estimate) {
      throw new Error(data.error || "Unable to compute AI market pricing.");
    }
    return data.estimate;
  };

  const handleGetAiBasePrice = async (anchorEl: HTMLElement) => {
    if (!isHostPlus()) {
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
      const estimate = await runAiPricingAgentForDraft("QUICK_BASE");
      if (!estimate) return;
      const tierFromProfile =
        aiPricingProfile().propertyTier === "BUDGET"
          ? "conservative"
          : aiPricingProfile().propertyTier === "UPSCALE" ||
            aiPricingProfile().propertyTier === "LUXURY"
          ? "premium"
          : "market";
      // Track-changes mode: hold all 3 AI recommendations (Base Rate, Cleaning Fee, Security Deposit)
      // as pending proposals instead of overwriting immediately
      setBaseRateAiState({
        loading: false,
        error: null,
        estimate,
        selectedTier: tierFromProfile,
        pendingProposedRateCents: estimate.aiSuggestedNightlyRateCents,
        pendingCleaningFeeCents:
          typeof estimate.recommendedCleaningFeeCents === "number"
            ? estimate.recommendedCleaningFeeCents
            : null,
        pendingSecurityDepositCents:
          typeof estimate.recommendedSecurityDepositCents === "number"
            ? estimate.recommendedSecurityDepositCents
            : null,
        previousRateDollars: nightlyRateDollars(),
        showHostPlusGate: false,
        anchorEl,
      });
    } catch (err) {
      if ((err as { code?: string })?.code === "HOST_PLUS_REQUIRED") {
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
      setBaseRateAiState((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : "Unable to calculate AI Base Nightly Rate.",
      }));
    }
  };

  const runAiSeasonPriceForDraft = async (season: {
    label: string;
    startDate: string;
    endDate: string;
  }): Promise<AiSeasonPricingEstimate | null> => {
    const token = await getIdToken();
    const res = await fetch(`${getApiBaseUrl()}/api/properties/ai-pricing-agent/estimate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: title().trim() || undefined,
        propertyType: propertyType(),
        addressLine1: addressLine1().trim() || undefined,
        addressLine2: addressLine2().trim() || undefined,
        city: city().trim(),
        stateProvince: stateProvince().trim(),
        postalCode: postalCode().trim() || undefined,
        bedrooms: bedrooms(),
        bathrooms: bathrooms(),
        maxGuests: maxGuests(),
        amenities: selectedAmenities(),
        vacationExperiences: selectedExperiences(),
        currentBaseRateCents: Math.max(100, Math.round((Number(nightlyRateDollars()) || 185) * 100)),
        minAcceptableRateCents: aiMinRateDollars().trim()
          ? Math.max(100, Math.round(Number(aiMinRateDollars()) * 100))
          : null,
        aiPricingProfile: aiPricingProfile(),
        season,
      }),
    });
    const data = (await res.json()) as {
      seasonEstimate?: AiSeasonPricingEstimate;
      code?: string;
      error?: string;
    };
    if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
      throw Object.assign(
        new Error(
          data.error || "To use this feature, you have to be a Host Plus member."
        ),
        { code: "HOST_PLUS_REQUIRED" }
      );
    }
    if (!res.ok || !data.seasonEstimate) {
      throw new Error(data.error || "Unable to compute AI seasonal pricing.");
    }
    return data.seasonEstimate;
  };

  const applyDefaultPricingToDraft = (
    def: HostDefaultPricingStrategy,
    markPrefilled = false
  ) => {
    setPricingStrategy(
      def.pricingStrategy === "AI_DYNAMIC" && !isHostPlus() ? "FIXED_BASE" : def.pricingStrategy
    );
    setWeekendDays(def.weekendDays?.length ? def.weekendDays : [5, 6]);
    setWeeklyDiscountPercent(def.weeklyDiscountPercent ?? 0);
    setMonthlyDiscountPercent(def.monthlyDiscountPercent ?? 0);
    setMinNights(def.minNights ?? 1);
    setMaxNights(def.maxNights ?? 30);
    setAiPriceAdjustmentType(def.aiPriceAdjustmentType ?? "DOLLARS");
    setAiPriceAdjustmentValue(def.aiPriceAdjustmentValue ?? 0);
    if (def.aiPricingProfileDefaults) {
      setAiPricingProfile((prev) => ({
        ...prev,
        ...def.aiPricingProfileDefaults,
      }));
    }
    if (strategySupportsWeekendRates(def.pricingStrategy) && def.weekendPremiumPercent > 0) {
      const base = Math.max(1, Number(nightlyRateDollars()) || 185);
      setWeekendRateDollars(String(Math.round(base * (1 + def.weekendPremiumPercent / 100))));
    } else {
      setWeekendRateDollars("");
    }
    setPrefilledFromDefault(markPrefilled);
  };

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      if (!userId) return;
      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-pricing-strategy`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) return;
          const data = (await res.json()) as {
            hasCustomDefault?: boolean;
            defaultPricingStrategy?: HostDefaultPricingStrategy;
          };
          if (data.defaultPricingStrategy) {
            setHostDefaultPricing(data.defaultPricingStrategy);
            setHasCustomDefaultPricing(Boolean(data.hasCustomDefault));
            if (data.hasCustomDefault && !pricingTouchedByHost()) {
              applyDefaultPricingToDraft(data.defaultPricingStrategy, true);
            }
          }
        } catch {
          // Ignore if default strategy fails to load
        }
      })();
    }
  );
  const [cancellationPolicy, setCancellationPolicy] =
    createSignal<"FLEXIBLE" | "MODERATE" | "STRICT">("MODERATE");
  const [policyTouchedByHost, setPolicyTouchedByHost] = createSignal(false);
  const [prefilledPolicyFromDefault, setPrefilledPolicyFromDefault] = createSignal(false);
  const [savingDefaultPolicy, setSavingDefaultPolicy] = createSignal(false);
  const [defaultPolicySavedMsg, setDefaultPolicySavedMsg] = createSignal<string | null>(null);
  const [cancellationPolicySettings, setCancellationPolicySettings] =
    createSignal<CancellationPolicySettings | null>(null);
  const [cancellationPolicyError, setCancellationPolicyError] = createSignal<string | null>(null);

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      if (!userId) return;
      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-cancellation-policy`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) return;
          const data = (await res.json()) as {
            hasCustomDefault?: boolean;
            defaultCancellationPolicy?: "FLEXIBLE" | "MODERATE" | "STRICT";
          };
          if (
            data.defaultCancellationPolicy &&
            !untrack(() => policyTouchedByHost())
          ) {
            setCancellationPolicy(data.defaultCancellationPolicy);
            setPrefilledPolicyFromDefault(Boolean(data.hasCustomDefault));
          }
        } catch {
          // Keep default MODERATE silently
        }
      })();
    }
  );

  const handleSaveAsDefaultCancellationPolicy = async () => {
    setSavingDefaultPolicy(true);
    setDefaultPolicySavedMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-cancellation-policy`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ cancellationPolicy: cancellationPolicy() }),
      });
      if (res.ok) {
        setPrefilledPolicyFromDefault(true);
        const tierName =
          cancellationPolicy().charAt(0) + cancellationPolicy().slice(1).toLowerCase();
        setDefaultPolicySavedMsg(
          `Saved ${tierName} as your default cancellation policy for future listings.`
        );
      }
    } finally {
      setSavingDefaultPolicy(false);
    }
  };

  createEffect(
    () => true,
    () => {
      void loadCancellationPolicySettings()
        .then(setCancellationPolicySettings)
        .catch(() =>
          setCancellationPolicyError("Unable to load current cancellation policy terms.")
        );
    }
  );

  // Amenities, Vacation Experiences & Queued Photos
  const [selectedAmenities, setSelectedAmenities] = createSignal<string[]>(["wifi", "free_parking"]);
  const [experienceCatalog, setExperienceCatalog] = createSignal<PublicVacationExperience[]>([]);
  const [suggestedExperiences, setSuggestedExperiences] = createSignal<SuggestedPropertyExperience[]>([]);
  const [selectedExperiences, setSelectedExperiences] = createSignal<string[]>([]);
  const [airbnbIcalUrl, setAirbnbIcalUrl] = createSignal("");
  const [vrboIcalUrl, setVrboIcalUrl] = createSignal("");
  const [managementMode, setManagementMode] = createSignal<"VMP" | "OWNERREZ">("VMP");
  const [ownerrezIcalUrl, setOwnerrezIcalUrl] = createSignal("");

  createEffect(
    () => user()?.defaultManagementMode,
    (defaultMode) => {
      if (defaultMode === "OWNERREZ") {
        setManagementMode("OWNERREZ");
      }
    }
  );

  type DraftPhotoItem =
    | {
        id: string;
        kind: "remote";
        sourceUrl: string;
        previewUrl: string;
        label: string;
      }
    | {
        id: string;
        kind: "file";
        file: File;
        previewUrl: string;
        label: string;
      };

  let nextDraftPhotoSeq = 1;
  const makeDraftPhotoId = () => `draft-photo-${nextDraftPhotoSeq++}`;

  const [draftPhotos, setDraftPhotos] = createSignal<DraftPhotoItem[]>([]);
  const [draftPhotoSeasons, setDraftPhotoSeasons] = createSignal<PropertyPhotoSeason[]>([]);

  const draftGalleryPhotos = createMemo<GalleryPhotoLike[]>(() =>
    draftPhotos().map((item, idx) => ({
      id: item.id,
      storageUrl: item.previewUrl,
      caption: item.label,
      displayOrder: idx,
      isCover: idx === 0,
    }))
  );

  const hasRemoteDraftPhotos = createMemo(() =>
    draftPhotos().some((item) => item.kind === "remote")
  );

  onCleanup(() => {
    for (const item of draftPhotos()) {
      if (item.kind === "file" && item.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
  });

  const addRemoteDraftPhotos = (
    items: Array<{ url: string; previewUrl?: string; label?: string }>
  ) => {
    if (items.length === 0) return;
    setDraftPhotos((prev) => {
      const existingRemote = new Set(
        prev.filter((p): p is Extract<DraftPhotoItem, { kind: "remote" }> => p.kind === "remote").map((p) => p.sourceUrl)
      );
      const next = [...prev];
      for (const item of items) {
        if (next.length >= 20) break;
        if (!item.url || existingRemote.has(item.url)) continue;
        existingRemote.add(item.url);
        next.push({
          id: makeDraftPhotoId(),
          kind: "remote",
          sourceUrl: item.url,
          previewUrl: item.previewUrl || item.url,
          label: item.label || "Imported photo",
        });
      }
      return next;
    });
  };

  const handleApplyImportedListing = (draft: ImportedPropertyDraft) => {
    if (draft.title) setTitle(draft.title);
    if (draft.descriptionHtml) setDescription(draft.descriptionHtml);
    if (draft.propertyType) setPropertyType(draft.propertyType);
    if (draft.addressLine1) {
      const parsed = splitStreetAndUnit(draft.addressLine1);
      setAddressLine1(parsed.street);
      if (parsed.unit && !addressLine2().trim()) {
        setAddressLine2(parsed.unit);
      }
    }
    if (draft.city) setCity(draft.city);
    if (draft.stateProvince) setStateProvince(draft.stateProvince);
    if (draft.postalCode) setPostalCode(draft.postalCode);
    if (draft.countryCode) setCountryCode(draft.countryCode);
    if (draft.lat !== null) setLat(String(draft.lat));
    if (draft.lng !== null) setLng(String(draft.lng));
    if (draft.bedrooms !== null) {
      setSpaceTouchedByHost(true);
      setBedrooms(draft.bedrooms);
    }
    if (draft.bedConfigurations && draft.bedConfigurations.length > 0) {
      setBedConfigurations(
        draft.bedConfigurations.map((b) => ({
          id: b.id || makeBedId(),
          bedType: b.bedType,
          quantity: Math.max(1, Number(b.quantity) || 1),
          sleepCapacity: Math.max(1, Number(b.sleepCapacity) || 1),
          roomLabel: b.roomLabel ?? null,
        }))
      );
    } else if (
      draft.beds !== null ||
      draft.maxGuests !== null ||
      draft.bedrooms !== null
    ) {
      setBedConfigurations(
        buildStarterBedConfigurations(
          draft.bedrooms ?? bedrooms(),
          draft.beds ?? beds(),
          draft.maxGuests ?? maxGuests()
        )
      );
    }
    if (draft.bathrooms !== null) setBathrooms(draft.bathrooms);
    if (draft.nightlyRateDollars !== null) {
      setNightlyRateDollars(String(draft.nightlyRateDollars));
    }
    if (draft.cleaningFeeDollars !== null) {
      setCleaningFeeDollars(String(draft.cleaningFeeDollars));
    }
    if (draft.amenities.length > 0) {
      setAmenitiesTouchedByHost(true);
      setSelectedAmenities((prev) => Array.from(new Set([...prev, ...draft.amenities])));
    }
    if (draft.photoUrls.length > 0) {
      addRemoteDraftPhotos(
        draft.photoUrls.slice(0, 10).map((url, idx) => ({
          url,
          previewUrl: url,
          label: `Imported photo ${idx + 1}`,
        }))
      );
    }
  };

  const handleSetDraftHeroPhoto = (photoId: string) => {
    setDraftPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (!target) return prev;
      return [target, ...prev.filter((p) => p.id !== photoId)];
    });
  };

  const handleMoveDraftPhoto = (index: number, delta: -1 | 1) => {
    setDraftPhotos((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[index]!;
      next[index] = next[target]!;
      next[target] = tmp;
      return next;
    });
  };

  const handleRemoveDraftPhoto = (photoId: string) => {
    const removed = draftPhotos().find((p) => p.id === photoId);
    if (removed && removed.kind === "file" && removed.previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(removed.previewUrl);
    }
    setDraftPhotos((prev) => prev.filter((p) => p.id !== photoId));
    setDraftPhotoSeasons((prev) =>
      prev.map((season) => {
        const nextOrder = season.photoOrder.filter((id) => id !== photoId);
        const nextHero =
          season.heroPhotoId === photoId ? nextOrder[0] ?? null : season.heroPhotoId;
        return { ...season, heroPhotoId: nextHero, photoOrder: nextOrder };
      })
    );
  };

  const importRemotePhoto = async (
    token: string,
    propertyId: string,
    sourceUrl: string,
    displayOrder: number
  ): Promise<string | null> => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/uploads/import-photo-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId,
          sourceUrl,
          displayOrder,
          isCover: displayOrder === 0,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as { photo?: { id?: string } };
      return data.photo?.id ?? null;
    } catch {
      return null;
    }
  };

  createEffect(
    () => true,
    () => {
      void loadVacationExperiencesCatalog()
        .then(setExperienceCatalog)
        .catch(() => {
          // Leave catalog empty if API is temporarily unreachable
        });
    }
  );

  createEffect(
    () => ({
      city: city().trim(),
      state: stateProvince().trim(),
      propertyType: propertyType(),
      amenities: selectedAmenities().join(","),
    }),
    ({ city: c, state: s, propertyType: pt, amenities: am }) => {
      if (typeof window === "undefined") return;
      if (!c && !s) {
        setSuggestedExperiences([]);
        return;
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        void fetchPropertyExperienceSuggestions(
          {
            city: c,
            state: s,
            propertyType: pt,
            amenities: am ? am.split(",") : [],
          },
          controller.signal
        )
          .then(setSuggestedExperiences)
          .catch(() => {
            // Ignore aborted or failed suggestion lookups
          });
      }, 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );

  const locationSuggestionHeading = () => {
    const label = [city().trim(), stateProvince().trim().toUpperCase()].filter(Boolean).join(", ");
    return label
      ? `Suggested for ${label}`
      : "Suggested Vacation Experiences";
  };

  // Submission Status
  const [submitting, setSubmitting] = createSignal(false);
  const [statusStep, setStatusStep] = createSignal<string | null>(null);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const toggleAmenity = (id: string) => {
    setAmenitiesTouchedByHost(true);
    setSelectedAmenities((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    const valid = Array.from(fileList).filter((f) =>
      ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(f.type)
    );
    if (valid.length === 0) return;
    setDraftPhotos((prev) => {
      const remainingSlots = Math.max(0, 20 - prev.length);
      const additions: DraftPhotoItem[] = valid.slice(0, remainingSlots).map((file) => ({
        id: makeDraftPhotoId(),
        kind: "file",
        file,
        previewUrl: URL.createObjectURL(file),
        label: file.name,
      }));
      return [...prev, ...additions];
    });
  };

  const uploadSinglePhoto = async (
    token: string,
    propertyId: string,
    file: File,
    displayOrder: number
  ): Promise<string | null> => {
    try {
      const signRes = await fetch(`${getApiBaseUrl()}/api/uploads/signed-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: "PROPERTY_PHOTO",
          contentType: file.type,
          propertyId,
        }),
      });

      if (!signRes.ok) return null;
      const signData = (await signRes.json()) as { uploadUrl: string; publicUrl: string };

      const putRes = await fetch(signData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) return null;

      const attachRes = await fetch(`${getApiBaseUrl()}/api/uploads/property-photos`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId,
          storageUrl: signData.publicUrl,
          displayOrder,
          isCover: displayOrder === 0,
        }),
      });
      if (!attachRes.ok) return null;
      const data = (await attachRes.json().catch(() => ({}))) as { photo?: { id?: string } };
      return data.photo?.id ?? null;
    } catch {
      return null;
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!postalCode().trim()) {
      handleSelectTab("basics");
      setErrorMsg("Please enter a ZIP / Postal Code on the Location & Details tab.");
      return;
    }
    if (!addressLine1().trim()) {
      handleSelectTab("basics");
      setErrorMsg("Please enter a street address on the Location & Details tab.");
      return;
    }
    if (!city().trim() || !stateProvince().trim()) {
      handleSelectTab("basics");
      setErrorMsg("Please enter both City and State / Province on the Location & Details tab.");
      return;
    }
    if (countryCode().trim().length !== 2) {
      handleSelectTab("basics");
      setErrorMsg("Country code must be a 2-letter code (e.g. US).");
      return;
    }

    const parsedLat = Number(lat());
    const parsedLng = Number(lng());
    if (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      handleSelectTab("basics");
      setErrorMsg("Latitude must be a valid number between -90 and 90.");
      return;
    }
    if (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      handleSelectTab("basics");
      setErrorMsg("Longitude must be a valid number between -180 and 180.");
      return;
    }

    if (title().trim().length < 5) {
      handleSelectTab("basics");
      setErrorMsg("Listing headline must be at least 5 characters.");
      return;
    }

    const descriptionHtml = sanitizeRichText(description());
    if (richTextToPlainText(descriptionHtml).length < 20) {
      handleSelectTab("basics");
      setErrorMsg("Description must contain at least 20 characters.");
      return;
    }
    if (descriptionHtml.length > 5000) {
      handleSelectTab("basics");
      setErrorMsg("Description cannot exceed 5000 characters.");
      return;
    }

    const baseNightlyRateCents = Math.round(Number(nightlyRateDollars()) * 100);
    const cleaningFeeCents = Math.round(Number(cleaningFeeDollars() || "0") * 100);
    const securityDepositCents = Math.round(Number(securityDepositDollars() || "0") * 100);

    if (!Number.isFinite(baseNightlyRateCents) || baseNightlyRateCents < 100) {
      handleSelectTab("pricing");
      setErrorMsg("Base nightly rate must be at least $1.00.");
      return;
    }

    const weekendNightlyRateCents =
      strategySupportsWeekendRates(pricingStrategy()) && weekendRateDollars().trim()
        ? Math.round(Number(weekendRateDollars()) * 100)
        : null;
    if (
      weekendNightlyRateCents !== null &&
      (!Number.isFinite(weekendNightlyRateCents) || weekendNightlyRateCents < 100)
    ) {
      handleSelectTab("pricing");
      setErrorMsg("Weekend nightly rate must be at least $1.00.");
      return;
    }
    if (maxNights() < minNights()) {
      handleSelectTab("pricing");
      setErrorMsg("Maximum stay nights must be greater than or equal to minimum stay nights.");
      return;
    }
    if (
      pricingStrategy() === "AI_DYNAMIC" &&
      (!aiMinRateDollars().trim() ||
        !Number.isFinite(Number(aiMinRateDollars())) ||
        Number(aiMinRateDollars()) < 1)
    ) {
      handleSelectTab("pricing");
      setErrorMsg("Minimum Acceptable Price Floor is required when using AI Smart Pricing.");
      return;
    }

    const form = e.currentTarget;
    if (form instanceof HTMLFormElement) {
      const firstInvalid = form.querySelector(":invalid");
      if (firstInvalid instanceof HTMLElement) {
        const panel = firstInvalid.closest("[data-property-tab]");
        const panelKey = panel?.getAttribute("data-property-tab") as ListPropertyTabKey | null;
        if (panelKey && LIST_PROPERTY_TAB_ORDER.includes(panelKey) && panelKey !== activeTab()) {
          handleSelectTab(panelKey);
        }
        setErrorMsg("Please check the highlighted fields and correct any invalid values.");
        return;
      }
    }

    setSubmitting(true);
    setStatusStep("Creating property draft...");

    try {
      const token = await getIdToken();

      const createRes = await fetch(`${getApiBaseUrl()}/api/properties`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title().trim(),
          description: descriptionHtml,
          propertyType: propertyType(),
          addressLine1: addressLine1().trim(),
          addressLine2: addressLine2().trim() || null,
          city: city().trim(),
          stateProvince: stateProvince().trim(),
          postalCode: postalCode().trim(),
          countryCode: countryCode().trim().toUpperCase(),
          lat: parsedLat,
          lng: parsedLng,
          maxGuests: maxGuests(),
          bedrooms: bedrooms(),
          beds: beds(),
          bedConfigurations: bedConfigurations().map((b) => ({
            id: b.id,
            bedType: b.bedType,
            quantity: b.quantity,
            sleepCapacity: b.sleepCapacity,
            roomLabel: b.roomLabel ?? null,
          })),
          bathrooms: bathrooms(),
          baseNightlyRateCents,
          pricingStrategy: pricingStrategy(),
          aiSuggestedNightlyRateCents: aiSuggestedRateCents(),
          aiPriceAdjustmentType: aiPriceAdjustmentType(),
          aiPriceAdjustmentValue: aiPriceAdjustmentValue(),
          aiMinNightlyRateCents: aiMinRateDollars().trim()
            ? Math.round(Number(aiMinRateDollars()) * 100)
            : null,
          aiMaxNightlyRateCents: aiMaxRateDollars().trim()
            ? Math.round(Number(aiMaxRateDollars()) * 100)
            : null,
          aiPricingRationale: aiPricingRationale(),
          aiPricingProfile: pricingStrategy() === "AI_DYNAMIC" ? aiPricingProfile() : null,
          weekendNightlyRateCents,
          weekendDays: weekendDays(),
          weeklyDiscountPercent: strategySupportsLengthOfStayDiscounts(pricingStrategy())
            ? weeklyDiscountPercent()
            : 0,
          monthlyDiscountPercent: strategySupportsLengthOfStayDiscounts(pricingStrategy())
            ? monthlyDiscountPercent()
            : 0,
          minNights: minNights(),
          maxNights: maxNights(),
          rateOverrides: draftOverrides().map((ov) => ({
            startDate: ov.startDate,
            endDate: ov.endDate,
            nightlyRateCents: ov.nightlyRateCents,
            label: ov.label,
            minNights: ov.minNights,
            pricingMode: ov.pricingMode ?? "FIXED",
            aiSuggestedRateCents: ov.aiSuggestedRateCents ?? null,
            adjustmentType: ov.adjustmentType ?? "DOLLARS",
            adjustmentValue: ov.adjustmentValue ?? 0,
            aiRationale: ov.aiRationale ?? null,
            repeatAnnually: ov.repeatAnnually ?? ov.pricingMode === "AI_ADJUSTED",
          })),
          cleaningFeeCents,
          securityDepositCents,
          cancellationPolicy: cancellationPolicy(),
          amenities: selectedAmenities(),
          vacationExperiences: selectedExperiences(),
          airbnbIcalUrl: airbnbIcalUrl().trim() || null,
          vrboIcalUrl: vrboIcalUrl().trim() || null,
          managementMode: managementMode(),
          ownerrezIcalUrl:
            managementMode() === "OWNERREZ" ? ownerrezIcalUrl().trim() || null : null,
        }),
      });

      const createData = (await createRes.json()) as {
        property?: { id: string };
        error?: string;
        details?: Array<{ path: string; message: string }>;
      };
      if (!createRes.ok || !createData.property?.id) {
        const detailMessage = createData.details
          ?.map(({ path, message }) => `${path}: ${message}`)
          .join(" ");
        setErrorMsg(
          detailMessage
            ? `${createData.error || "Failed to create property listing."}: ${detailMessage}`
            : createData.error || "Failed to create property listing."
        );
        return;
      }

      const propertyId: string = createData.property.id;
      const blocksToSave = draftCalendarBlocks();
      if (blocksToSave.length > 0) {
        setStatusStep(`Saving ${blocksToSave.length} blocked calendar range${blocksToSave.length === 1 ? "" : "s"}...`);
        for (const blk of blocksToSave) {
          await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/calendar/blocks`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              startDate: blk.startDate,
              endDate: blk.endDate,
              reason: blk.reason,
              notes: blk.notes ?? undefined,
            }),
          }).catch(() => {});
        }
      }

      const restrictionsToSave = draftDateRestrictions();
      if (restrictionsToSave.length > 0) {
        setStatusStep(
          `Saving ${restrictionsToSave.length} check-in/check-out date rule${
            restrictionsToSave.length === 1 ? "" : "s"
          }...`
        );
        for (const rule of restrictionsToSave) {
          await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/calendar/restrictions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              startDate: rule.restrictedDate,
              noCheckIn: rule.noCheckIn,
              noCheckOut: rule.noCheckOut,
              repeatAnnually: rule.repeatAnnually,
              label: rule.label ?? null,
            }),
          }).catch(() => {});
        }
      }

      const orderedPhotos = draftPhotos();
      const totalPhotos = orderedPhotos.length;
      let failedPhotos = 0;
      let displayOrder = 0;
      const draftIdToRealId = new Map<string, string>();

      for (const item of orderedPhotos) {
        setStatusStep(
          `${item.kind === "remote" ? "Importing" : "Uploading"} photo ${displayOrder + 1} of ${totalPhotos}...`
        );
        const realPhotoId =
          item.kind === "remote"
            ? await importRemotePhoto(token, propertyId, item.sourceUrl, displayOrder)
            : await uploadSinglePhoto(token, propertyId, item.file, displayOrder);
        if (realPhotoId) {
          draftIdToRealId.set(item.id, realPhotoId);
          displayOrder += 1;
        } else {
          failedPhotos += 1;
        }
      }

      const seasonsToSave = draftPhotoSeasons();
      if (seasonsToSave.length > 0 && draftIdToRealId.size > 0) {
        setStatusStep(
          `Saving ${seasonsToSave.length} seasonal photo gallery${seasonsToSave.length === 1 ? "" : "s"}...`
        );
        for (let idx = 0; idx < seasonsToSave.length; idx++) {
          const season = seasonsToSave[idx]!;
          const mappedOrder = season.photoOrder
            .map((draftId) => draftIdToRealId.get(draftId))
            .filter((id): id is string => Boolean(id));
          const mappedHero =
            (season.heroPhotoId ? draftIdToRealId.get(season.heroPhotoId) : null) ??
            mappedOrder[0] ??
            null;
          await fetch(
            `${getApiBaseUrl()}/api/uploads/property-photos/${propertyId}/seasons`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                name: season.name,
                startMonth: season.startMonth,
                startDay: season.startDay,
                endMonth: season.endMonth,
                endDay: season.endDay,
                heroPhotoId: mappedHero,
                photoOrder: mappedOrder,
                displayOrder: idx,
              }),
            }
          ).catch(() => {});
        }
      }

      clearPricingGuideCheckpoint(pricingGuideStorageKey());
      setSavedGuideCheckpoint(null);
      navigate(failedPhotos > 0 ? "/dashboard?draftPhotoWarning=1" : "/dashboard");
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? `Unable to save draft: ${error.message}`
          : "Unable to save draft due to an unexpected error."
      );
    } finally {
      setSubmitting(false);
      setStatusStep(null);
    }
  };

  const tabStatus = createMemo<ListPropertyTabStatusMap>(() => {
    const basicsMissing: string[] = [];
    if (!postalCode().trim()) basicsMissing.push("ZIP / Postal Code");
    if (!addressLine1().trim()) basicsMissing.push("Street Address");
    if (!city().trim()) basicsMissing.push("City");
    if (!stateProvince().trim()) basicsMissing.push("State / Province");
    if (countryCode().trim().length !== 2) basicsMissing.push("2-letter Country Code");

    const parsedLat = Number(lat());
    const parsedLng = Number(lng());
    if (!lat().trim() || Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      basicsMissing.push("Valid Latitude");
    }
    if (!lng().trim() || Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      basicsMissing.push("Valid Longitude");
    }
    if (title().trim().length < 5) basicsMissing.push("Listing Headline (5+ chars)");

    const descriptionHtml = sanitizeRichText(description());
    const plainDescLen = richTextToPlainText(descriptionHtml).length;
    if (plainDescLen < 20) {
      basicsMissing.push("Description (20+ chars)");
    } else if (descriptionHtml.length > 5000) {
      basicsMissing.push("Description under 5,000 chars");
    }

    const spaceMissing: string[] = [];
    if (!Number.isFinite(bedrooms()) || bedrooms() < 0 || bedrooms() > 20) {
      spaceMissing.push("Valid Bedrooms count");
    }
    if (!Number.isFinite(bathrooms()) || bathrooms() < 0 || bathrooms() > 20) {
      spaceMissing.push("Valid Bathrooms count");
    }
    if (bedConfigurations().length === 0 || maxGuests() < 1) {
      spaceMissing.push("At least 1 bed configuration");
    }

    const pricingMissing: string[] = [];
    const baseRateNum = Number(nightlyRateDollars());
    if (!nightlyRateDollars().trim() || !Number.isFinite(baseRateNum) || baseRateNum < 1) {
      pricingMissing.push("Base Nightly Rate ($1+)");
    }
    if (strategySupportsWeekendRates(pricingStrategy()) && weekendRateDollars().trim()) {
      const wkndNum = Number(weekendRateDollars());
      if (!Number.isFinite(wkndNum) || wkndNum < 1) {
        pricingMissing.push("Valid Weekend Nightly Rate");
      }
    }
    if (maxNights() < minNights()) {
      pricingMissing.push("Max Stay ≥ Min Stay");
    }
    if (pricingStrategy() === "AI_DYNAMIC") {
      const floorNum = Number(aiMinRateDollars());
      if (!aiMinRateDollars().trim() || !Number.isFinite(floorNum) || floorNum < 1) {
        pricingMissing.push("AI Minimum Price Floor");
      }
    }

    const policiesMissing: string[] = [];
    if (!cancellationPolicy()) {
      policiesMissing.push("Cancellation Policy");
    }

    return {
      basics: { missingItems: basicsMissing },
      space: { missingItems: spaceMissing },
      pricing: { missingItems: pricingMissing },
      policies: { missingItems: policiesMissing },
      photos: { missingItems: [] },
    };
  });

  return (
    <main class="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <Title>Create New Property Listing | Vacation Marketplace</Title>

      <div>
        <a href="/dashboard" class="btn btn-ghost btn-xs gap-1 mb-1">
          <ArrowLeft class="w-3.5 h-3.5" /> Back to Dashboard
        </a>
        <h1 class="text-2xl font-bold flex items-center gap-2">
          <Home class="w-6 h-6 text-primary" /> List Your Property
        </h1>
        <p class="text-sm opacity-75">
          Your property will be saved as a <strong>DRAFT</strong> first so you can review photos
          and connect Stripe payouts before publishing live.
        </p>
      </div>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-96 w-full rounded-box" />}
      >
        <Show
          when={user() && user()?.emailVerified && user()?.phoneVerified}
          fallback={
            <div class="alert alert-warning text-sm flex justify-between">
              <span>
                You must verify your email address and phone number before creating a listing.
              </span>
              <a href="/account/verify" class="btn btn-sm btn-neutral">
                Open Profile & ID Verification
              </a>
            </div>
          }
        >
          <form
            onSubmit={handleSubmit}
            novalidate
            class="space-y-6"
          >
            <ListPropertyTabs
              active={activeTab()}
              onSelect={handleSelectTab}
              photoCount={draftPhotos().length}
              calendarBlockCount={draftCalendarBlocks().length}
              tabStatus={tabStatus()}
            />

            {/* TAB 1: LOCATION & BASIC DETAILS */}
            <div
              data-property-tab="basics"
              class={activeTab() === "basics" ? "space-y-6" : "hidden"}
            >
            {/* Fast-Path for OwnerRez & PriceLabs Hosts */}
            <div class="rounded-box border border-primary/30 bg-primary/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div class="space-y-0.5">
                <p class="font-bold text-sm">
                  Already use OwnerRez or PriceLabs? Keep your tools in charge.
                </p>
                <p class="opacity-80">
                  Vacation Marketplace is a 0% host-fee booking channel—import properties in 1 click
                  from OwnerRez or sync daily rates from PriceLabs instead of entering everything
                  manually.
                </p>
              </div>
              <a
                href="/dashboard?tab=integrations"
                class="btn btn-primary btn-xs shrink-0"
              >
                Import / Connect PMS &amp; PriceLabs
              </a>
            </div>

            {/* 1. PROPERTY ADDRESS & COORDINATES */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <MapPin class="w-4 h-4 text-primary" /> 1. Property Address &amp; Location
                </h2>
                <button
                  type="button"
                  class="btn btn-outline btn-xs gap-1"
                  disabled={lookingUpAddress() || !isLookupReadyPostalCode(postalCode(), countryCode())}
                  onClick={() => void runAddressLookup(true)}
                >
                  <Show
                    when={!lookingUpAddress()}
                    fallback={<span class="loading loading-spinner loading-xs" />}
                  >
                    <MapPin class="w-3 h-3" />
                  </Show>
                  {lookingUpAddress() ? "Deriving..." : "Derive City & State"}
                </button>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">ZIP / Postal Code</span>
                  <input
                    type="text"
                    placeholder="86336"
                    class="input input-bordered input-sm w-full"
                    value={postalCode()}
                    onInput={(e) => setPostalCode(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control sm:col-span-3">
                  <span class="label-text text-xs font-semibold mb-1">
                    Street Address (Enter ZIP first, then start typing to autofill — hidden publicly until confirmed)
                  </span>
                  <StreetAddressAutocomplete
                    value={addressLine1()}
                    postalCode={postalCode()}
                    city={city()}
                    stateProvince={stateProvince()}
                    countryCode={countryCode()}
                    getIdToken={getIdToken}
                    enabled={Boolean(user())}
                    placeholder="123 Canyon View Rd"
                    required
                    onInput={setAddressLine1}
                    onSelectSuggestion={handleSelectAddressSuggestion}
                  />
                </label>

                <label class="form-control sm:col-span-4">
                  <span class="label-text text-xs font-semibold mb-1">
                    Address Line 2 — Apt, Suite, Unit, or Building (Optional)
                  </span>
                  <input
                    type="text"
                    maxlength={255}
                    placeholder="e.g. Unit #13, Apt 4B, Bldg 2, Suite 200"
                    class="input input-bordered input-sm w-full"
                    value={addressLine2()}
                    onInput={(e) => setAddressLine2(e.currentTarget.value)}
                  />
                </label>
              </div>

              <Show when={lookingUpAddress() || addressLookupNote()}>
                <p class="text-[11px] opacity-80 flex items-center gap-1.5" aria-live="polite">
                  <Show when={lookingUpAddress()}>
                    <span class="loading loading-spinner loading-xs text-primary" />
                    <span>Deriving city, state, and map coordinates from your address and ZIP...</span>
                  </Show>
                  <Show when={!lookingUpAddress() && addressLookupNote()}>
                    <CheckCircle2 class="w-3.5 h-3.5 text-success shrink-0" />
                    <span>{addressLookupNote()}</span>
                  </Show>
                </p>
              </Show>

              <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label class="form-control sm:col-span-2">
                  <span class="label-text text-xs font-semibold mb-1">City</span>
                  <input
                    type="text"
                    placeholder="Auto-filled from address & ZIP (or type manually)"
                    class="input input-bordered input-sm w-full"
                    value={city()}
                    onInput={(e) => setCity(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">State / Province</span>
                  <input
                    type="text"
                    placeholder="AZ"
                    class="input input-bordered input-sm w-full"
                    value={stateProvince()}
                    onInput={(e) => setStateProvince(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Country (2-Letter)</span>
                  <input
                    type="text"
                    maxlength={2}
                    placeholder="US"
                    class="input input-bordered input-sm w-full uppercase"
                    value={countryCode()}
                    onInput={(e) => setCountryCode(e.currentTarget.value)}
                    required
                  />
                </label>
              </div>

              <div class="grid grid-cols-2 gap-3 pt-1">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Latitude (for radius search)
                  </span>
                  <input
                    type="number"
                    step="any"
                    class="input input-bordered input-sm w-full font-mono"
                    value={lat()}
                    onInput={(e) => setLat(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Longitude (for radius search)
                  </span>
                  <input
                    type="number"
                    step="any"
                    class="input input-bordered input-sm w-full font-mono"
                    value={lng()}
                    onInput={(e) => setLng(e.currentTarget.value)}
                    required
                  />
                </label>
              </div>
            </section>

            {/* OPTIONAL AI HEADLINE & DESCRIPTION GENERATOR (USES ADDRESS ABOVE) */}
            <AiListingCopyCard
              getIdToken={getIdToken}
              addressLine1={formatFullStreetAddress(addressLine1(), addressLine2())}
              city={city()}
              stateProvince={stateProvince()}
              postalCode={postalCode()}
              countryCode={countryCode()}
              propertyType={propertyType()}
              maxGuests={maxGuests()}
              bedrooms={bedrooms()}
              beds={beds()}
              bathrooms={bathrooms()}
              amenities={selectedAmenities()}
              vacationExperiences={selectedExperiences()}
              currentTitle={title()}
              hasHostEnteredCapacity={spaceTouchedByHost()}
              hasHostEnteredAmenities={amenitiesTouchedByHost()}
              existingPhotoCount={draftPhotos().length}
              onOpenPhotosTab={() => setActiveTab("photos")}
              onSelectHeadline={setTitle}
              onSelectDescription={setDescription}
              onApplyDetectedDetails={(details) => {
                if (
                  details.propertyType ||
                  details.bedrooms !== null ||
                  details.bathrooms !== null ||
                  details.beds !== null ||
                  details.maxGuests !== null
                ) {
                  setSpaceTouchedByHost(true);
                }
                if (details.propertyType) setPropertyType(details.propertyType);
                if (details.bedrooms !== null) setBedrooms(details.bedrooms);
                if (details.bathrooms !== null) setBathrooms(details.bathrooms);
                if (details.beds !== null || details.maxGuests !== null || details.bedrooms !== null) {
                  setBedConfigurations(
                    buildStarterBedConfigurations(
                      details.bedrooms ?? bedrooms(),
                      details.beds ?? beds(),
                      details.maxGuests ?? maxGuests()
                    )
                  );
                }
                if (details.amenities.length > 0) {
                  setAmenitiesTouchedByHost(true);
                  setSelectedAmenities((prev) =>
                    Array.from(new Set([...prev, ...details.amenities]))
                  );
                }
              }}
              onImportPhotos={(photos) => {
                addRemoteDraftPhotos(
                  photos.slice(0, 10).map((p) => ({
                    url: p.url,
                    previewUrl: p.previewUrl || p.url,
                    label: p.caption || p.sourceLabel || "Imported photo",
                  }))
                );
              }}
            />

            {/* OPTIONAL IMPORT FROM VRBO, AIRBNB, OR ZILLOW (USES ADDRESS ABOVE) */}
            <ListingImporterCard
              getIdToken={getIdToken}
              address={[
                formatFullStreetAddress(addressLine1(), addressLine2()),
                city().trim(),
                [stateProvince().trim(), postalCode().trim()].filter(Boolean).join(" "),
              ]
                .filter(Boolean)
                .join(", ")}
              onImported={handleApplyImportedListing}
            />

            {/* 2. BASIC DETAILS */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base">2. Basic Details</h2>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label class="form-control sm:col-span-2">
                  <span class="label-text text-xs font-semibold mb-1">Listing Headline</span>
                  <input
                    type="text"
                    minlength={5}
                    maxlength={150}
                    placeholder="e.g. Red Rock Modern Desert Retreat with Heated Pool"
                    class="input input-bordered input-sm w-full"
                    value={title()}
                    onInput={(e) => setTitle(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Property Type</span>
                  <select
                    class="select select-bordered select-sm w-full"
                    value={propertyType()}
                    onChange={(e) => {
                      setSpaceTouchedByHost(true);
                      setPropertyType(e.currentTarget.value);
                    }}
                  >
                    <For each={PROPERTY_TYPES}>
                      {(pt) => <option value={pt.value}>{pt.label}</option>}
                    </For>
                  </select>
                </label>
              </div>

              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Description</span>
                <RichTextEditor
                  value={description()}
                  onChange={setDescription}
                  placeholder="Describe your space, neighborhood highlights, parking, and house rules..."
                  minTextLength={20}
                  maxLength={5000}
                />
              </div>
            </section>
            </div>

            {/* TAB 2: SPACE, AMENITIES & EXPERIENCES */}
            <div
              data-property-tab="space"
              class={activeTab() === "space" ? "space-y-6" : "hidden"}
            >
            {/* 3. CAPACITY & AMENITIES */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base flex items-center gap-2">
                <Users class="w-4 h-4 text-primary" /> 3. Capacity & Amenities
              </h2>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Bedrooms</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    class="input input-bordered input-sm w-full"
                    value={bedrooms()}
                    onInput={(e) => {
                      setSpaceTouchedByHost(true);
                      setBedrooms(Number(e.currentTarget.value));
                    }}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Bathrooms</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step="0.5"
                    class="input input-bordered input-sm w-full"
                    value={bathrooms()}
                    onInput={(e) => {
                      setSpaceTouchedByHost(true);
                      setBathrooms(Number(e.currentTarget.value));
                    }}
                    required
                  />
                </label>

                <div class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Total Beds (Auto)</span>
                  <div class="input input-bordered input-sm w-full flex items-center bg-base-200/70 font-semibold">
                    {beds()}
                  </div>
                </div>

                <div class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Max Guests (Auto)</span>
                  <div class="input input-bordered input-sm w-full flex items-center bg-primary/10 border-primary/30 text-primary font-bold">
                    {maxGuests()}
                  </div>
                </div>
              </div>

              <BedConfigurationsEditor
                beds={bedConfigurations()}
                onChange={(next) => {
                  setSpaceTouchedByHost(true);
                  setBedConfigurations(next);
                }}
              />

              <div class="space-y-2 pt-2">
                <span class="label-text text-xs font-semibold block">Included Amenities</span>
                <div class="flex flex-wrap gap-2">
                  <For each={AMENITY_OPTIONS}>
                    {(item) => {
                      const active = () => selectedAmenities().includes(item.id);
                      return (
                        <button
                          type="button"
                          onClick={() => toggleAmenity(item.id)}
                          class={`badge badge-md gap-1 cursor-pointer transition ${
                            active() ? "badge-primary" : "badge-outline hover:bg-base-200"
                          }`}
                        >
                          <Show when={active()}>
                            <CheckCircle2 class="w-3 h-3" />
                          </Show>
                          {item.label}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </section>

            {/* VACATION EXPERIENCES (MAX 7 + LOCATION SUGGESTIONS) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
              <div>
                <h2 class="font-bold text-base flex items-center gap-2">
                  <Compass class="w-4 h-4 text-primary" /> Vacation Experiences (Up to{" "}
                  {MAX_VACATION_EXPERIENCES})
                </h2>
                <p class="text-xs opacity-70 mt-0.5">
                  Choose up to {MAX_VACATION_EXPERIENCES} U.S. vacation experiences so guests
                  browsing those experiences on the search page can discover your property.
                </p>
              </div>

              <Show
                when={experienceCatalog().length > 0}
                fallback={<div class="skeleton h-32 w-full rounded-box" />}
              >
                <VacationExperiencePicker
                  catalog={experienceCatalog()}
                  selected={selectedExperiences()}
                  onChange={setSelectedExperiences}
                  maxSelections={MAX_VACATION_EXPERIENCES}
                  suggestions={suggestedExperiences()}
                  suggestionsHeading={locationSuggestionHeading()}
                  applySuggestionsLabel="Select Top Suggestions"
                  emptySuggestionsHint="Enter a city and state above to see location-based vacation experience suggestions."
                />
              </Show>
            </section>
            </div>

            {/* TAB 3: PRICING & FEES */}
            <div
              data-property-tab="pricing"
              class={activeTab() === "pricing" ? "space-y-6" : "hidden"}
            >
            {/* 4. PRICING (USD) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <DollarSign class="w-4 h-4 text-primary" /> 4. Nightly Rate & Fees (USD)
                </h2>
                <button
                  type="button"
                  class={`btn btn-xs gap-1 ${
                    savedGuideCheckpoint() ? "btn-primary" : "btn-primary btn-outline"
                  }`}
                  onClick={() => setShowPricingGuide(true)}
                >
                  <Compass class="w-3.5 h-3.5" />
                  <Show when={savedGuideCheckpoint()} fallback="Guide Me">
                    {(cp) => (
                      <>
                        Resume Guide
                        <span class="badge badge-xs badge-ghost">
                          Step {cp().stepNumber}/{cp().totalSteps}
                        </span>
                      </>
                    )}
                  </Show>
                </button>
              </div>

              <Show when={savedGuideCheckpoint()}>
                {(cp) => (
                  <div class="rounded-lg border border-info/35 bg-info/10 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Pricing guide paused on <strong>{cp().stepTitle}</strong> (Step{" "}
                      {cp().stepNumber} of {cp().totalSteps}). Click{" "}
                      <strong>Resume Guide</strong> to pick up where you left off.
                    </span>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs text-xs"
                      onClick={() => {
                        clearPricingGuideCheckpoint(pricingGuideStorageKey());
                        setSavedGuideCheckpoint(null);
                      }}
                    >
                      Start Fresh
                    </button>
                  </div>
                )}
              </Show>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div class="form-control">
                  <div class="flex items-center justify-between gap-1 mb-1">
                    <label for="new-base-nightly-rate" class="label-text text-xs font-semibold">
                      Base Nightly Rate ($)
                    </label>
                    <BaseRateAiButton
                      loading={baseRateAiState().loading}
                      isHostPlus={isHostPlus()}
                      onClick={(el) => void handleGetAiBasePrice(el)}
                    />
                  </div>
                  <Show
                    when={baseRateAiState().pendingProposedRateCents}
                    fallback={
                      <input
                        id="new-base-nightly-rate"
                        type="number"
                        min={1}
                        step="1"
                        class="input input-bordered input-sm w-full"
                        value={nightlyRateDollars()}
                        onInput={(e) => setNightlyRateDollars(e.currentTarget.value)}
                        required
                      />
                    }
                  >
                    {(proposedCents) => (
                      <BaseRateTrackChangesControl
                        currentRateDollars={nightlyRateDollars()}
                        proposedRateCents={proposedCents()}
                        onAccept={() => {
                          const est = baseRateAiState().estimate;
                          const acceptedCents = proposedCents();
                          setPricingTouchedByHost(true);
                          setNightlyRateDollars(String(Math.round(acceptedCents / 100)));
                          setAiSuggestedRateCents(acceptedCents);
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
                          setBaseRateAiState((prev) => {
                            const hasOtherPending =
                              prev.pendingCleaningFeeCents != null ||
                              prev.pendingSecurityDepositCents != null;
                            return {
                              ...prev,
                              error: null,
                              estimate: hasOtherPending ? prev.estimate : null,
                              pendingProposedRateCents: null,
                              previousRateDollars: null,
                              showHostPlusGate: false,
                            };
                          })
                        }
                      />
                    )}
                  </Show>
                </div>

                <div class="form-control">
                  <label for="new-cleaning-fee" class="label-text text-xs font-semibold mb-1">
                    Cleaning Fee ($)
                  </label>
                  <Show
                    when={typeof baseRateAiState().pendingCleaningFeeCents === "number"}
                    fallback={
                      <input
                        id="new-cleaning-fee"
                        type="number"
                        min={0}
                        step="1"
                        class="input input-bordered input-sm w-full"
                        value={cleaningFeeDollars()}
                        onInput={(e) => setCleaningFeeDollars(e.currentTarget.value)}
                      />
                    }
                  >
                    <BaseRateTrackChangesControl
                      fieldLabel="Cleaning Fee"
                      allowZero={true}
                      currentRateDollars={cleaningFeeDollars()}
                      proposedRateCents={baseRateAiState().pendingCleaningFeeCents!}
                      onAccept={() => {
                        const accepted = baseRateAiState().pendingCleaningFeeCents!;
                        setCleaningFeeDollars(String(Math.round(accepted / 100)));
                        setBaseRateAiState((prev) => ({
                          ...prev,
                          pendingCleaningFeeCents: null,
                        }));
                      }}
                      onDecline={() =>
                        setBaseRateAiState((prev) => {
                          const hasOtherPending =
                            prev.pendingProposedRateCents != null ||
                            prev.pendingSecurityDepositCents != null;
                          return {
                            ...prev,
                            estimate: hasOtherPending ? prev.estimate : null,
                            pendingCleaningFeeCents: null,
                          };
                        })
                      }
                    />
                  </Show>
                </div>

                <div class="form-control">
                  <label for="new-security-deposit" class="label-text text-xs font-semibold mb-1">
                    Security Deposit (Handled Separately) ($)
                  </label>
                  <Show
                    when={typeof baseRateAiState().pendingSecurityDepositCents === "number"}
                    fallback={
                      <input
                        id="new-security-deposit"
                        type="number"
                        min={0}
                        step="1"
                        class="input input-bordered input-sm w-full"
                        value={securityDepositDollars()}
                        onInput={(e) => setSecurityDepositDollars(e.currentTarget.value)}
                      />
                    }
                  >
                    <BaseRateTrackChangesControl
                      fieldLabel="Security Deposit"
                      allowZero={true}
                      currentRateDollars={securityDepositDollars()}
                      proposedRateCents={baseRateAiState().pendingSecurityDepositCents!}
                      onAccept={() => {
                        const accepted = baseRateAiState().pendingSecurityDepositCents!;
                        setSecurityDepositDollars(String(Math.round(accepted / 100)));
                        setBaseRateAiState((prev) => ({
                          ...prev,
                          pendingSecurityDepositCents: null,
                        }));
                      }}
                      onDecline={() =>
                        setBaseRateAiState((prev) => {
                          const hasOtherPending =
                            prev.pendingProposedRateCents != null ||
                            prev.pendingCleaningFeeCents != null;
                          return {
                            ...prev,
                            estimate: hasOtherPending ? prev.estimate : null,
                            pendingSecurityDepositCents: null,
                          };
                        })
                      }
                    />
                  </Show>
                </div>
              </div>

              <BaseRateAiResultBanner
                state={baseRateAiState()}
                returnTo="/properties/new"
                onSelectTier={(tier, rateCents) => {
                  setBaseRateAiState((prev) => ({
                    ...prev,
                    selectedTier: tier,
                    pendingProposedRateCents: rateCents,
                    previousRateDollars: nightlyRateDollars(),
                  }));
                }}
                onAcceptAll={() => {
                  const st = baseRateAiState();
                  const est = st.estimate;
                  if (typeof st.pendingProposedRateCents === "number") {
                    setPricingTouchedByHost(true);
                    setNightlyRateDollars(String(Math.round(st.pendingProposedRateCents / 100)));
                    setAiSuggestedRateCents(st.pendingProposedRateCents);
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
                          est.estimatedOccupancyPercent ?? prev.aiTargetOccupancyPercent ?? 55,
                      }));
                    }
                  }
                  if (typeof st.pendingCleaningFeeCents === "number") {
                    setCleaningFeeDollars(String(Math.round(st.pendingCleaningFeeCents / 100)));
                  }
                  if (typeof st.pendingSecurityDepositCents === "number") {
                    setSecurityDepositDollars(
                      String(Math.round(st.pendingSecurityDepositCents / 100))
                    );
                  }
                  setBaseRateAiState((prev) => ({
                    ...prev,
                    pendingProposedRateCents: null,
                    pendingCleaningFeeCents: null,
                    pendingSecurityDepositCents: null,
                    previousRateDollars: null,
                  }));
                }}
                onDeclineAll={() =>
                  setBaseRateAiState((prev) => ({
                    ...prev,
                    error: null,
                    estimate: null,
                    pendingProposedRateCents: null,
                    pendingCleaningFeeCents: null,
                    pendingSecurityDepositCents: null,
                    previousRateDollars: null,
                    showHostPlusGate: false,
                  }))
                }
                onApplyRecommendedExtras={(est) => {
                  setPricingTouchedByHost(true);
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
                    pendingCleaningFeeCents: null,
                    pendingSecurityDepositCents: null,
                    previousRateDollars: null,
                    showHostPlusGate: false,
                  }))
                }
              />

              <PricingStrategyFields
                strategy={pricingStrategy()}
                onStrategyChange={(next) => {
                  setPricingTouchedByHost(true);
                  setPrefilledFromDefault(false);
                  setPricingStrategy(next);
                }}
                baseRateDollars={nightlyRateDollars()}
                onBaseRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setNightlyRateDollars(next);
                }}
                weekendRateDollars={weekendRateDollars()}
                onWeekendRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeekendRateDollars(next);
                }}
                weekendDays={weekendDays()}
                onWeekendDaysChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeekendDays(next);
                }}
                weeklyDiscountPercent={weeklyDiscountPercent()}
                onWeeklyDiscountPercentChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeeklyDiscountPercent(next);
                }}
                monthlyDiscountPercent={monthlyDiscountPercent()}
                onMonthlyDiscountPercentChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMonthlyDiscountPercent(next);
                }}
                minNights={minNights()}
                onMinNightsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMinNights(next);
                }}
                maxNights={maxNights()}
                onMaxNightsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMaxNights(next);
                }}
                aiSuggestedRateCents={aiSuggestedRateCents()}
                onAiSuggestedRateCentsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiSuggestedRateCents(next);
                }}
                aiPriceAdjustmentType={aiPriceAdjustmentType()}
                onAiPriceAdjustmentTypeChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPriceAdjustmentType(next);
                }}
                aiPriceAdjustmentValue={aiPriceAdjustmentValue()}
                onAiPriceAdjustmentValueChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPriceAdjustmentValue(next);
                }}
                aiMinRateDollars={aiMinRateDollars()}
                onAiMinRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiMinRateDollars(next);
                }}
                aiMaxRateDollars={aiMaxRateDollars()}
                onAiMaxRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiMaxRateDollars(next);
                }}
                aiPricingRationale={aiPricingRationale()}
                onAiPricingRationaleChange={setAiPricingRationale}
                aiPricingProfile={aiPricingProfile()}
                onAiPricingProfileChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPricingProfile(next);
                }}
                onRunAiPricingAgent={runAiPricingAgentForDraft}
                onRunAiSeasonPrice={runAiSeasonPriceForDraft}
                rateOverrides={draftOverrides()}
                onAddOverride={(ov) => {
                  setPricingTouchedByHost(true);
                  setDraftOverrides((prev) => [
                    ...prev,
                    {
                      ...ov,
                      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    },
                  ]);
                }}
                onRemoveOverride={(id) => {
                  setDraftOverrides((prev) => prev.filter((item) => item.id !== id));
                }}
                defaultStrategy={hostDefaultPricing()}
                hasCustomDefault={hasCustomDefaultPricing()}
                prefilledFromDefault={prefilledFromDefault()}
                onApplyDefault={() => applyDefaultPricingToDraft(hostDefaultPricing(), false)}
                isHostPlus={isHostPlus()}
                returnTo="/properties/new"
              />

              <PricingGuideWizard
                open={showPricingGuide()}
                onClose={() => setShowPricingGuide(false)}
                city={city()}
                stateProvince={stateProvince()}
                propertyType={propertyType()}
                bedrooms={bedrooms()}
                bathrooms={bathrooms()}
                maxGuests={maxGuests()}
                baseRateDollars={nightlyRateDollars()}
                onBaseRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setNightlyRateDollars(next);
                }}
                cleaningFeeDollars={cleaningFeeDollars()}
                onCleaningFeeDollarsChange={setCleaningFeeDollars}
                securityDepositDollars={securityDepositDollars()}
                onSecurityDepositDollarsChange={setSecurityDepositDollars}
                strategy={pricingStrategy()}
                onStrategyChange={(next) => {
                  setPricingTouchedByHost(true);
                  setPrefilledFromDefault(false);
                  setPricingStrategy(next);
                }}
                minNights={minNights()}
                onMinNightsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMinNights(next);
                }}
                maxNights={maxNights()}
                onMaxNightsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMaxNights(next);
                }}
                weekendRateDollars={weekendRateDollars()}
                onWeekendRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeekendRateDollars(next);
                }}
                weekendDays={weekendDays()}
                onWeekendDaysChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeekendDays(next);
                }}
                weeklyDiscountPercent={weeklyDiscountPercent()}
                onWeeklyDiscountPercentChange={(next) => {
                  setPricingTouchedByHost(true);
                  setWeeklyDiscountPercent(next);
                }}
                monthlyDiscountPercent={monthlyDiscountPercent()}
                onMonthlyDiscountPercentChange={(next) => {
                  setPricingTouchedByHost(true);
                  setMonthlyDiscountPercent(next);
                }}
                rateOverrides={draftOverrides()}
                onAddOverride={(ov) => {
                  setPricingTouchedByHost(true);
                  setDraftOverrides((prev) => [
                    ...prev,
                    {
                      ...ov,
                      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    },
                  ]);
                }}
                onRemoveOverride={(id) => {
                  setDraftOverrides((prev) => prev.filter((item) => item.id !== id));
                }}
                aiPriceAdjustmentType={aiPriceAdjustmentType()}
                onAiPriceAdjustmentTypeChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPriceAdjustmentType(next);
                }}
                aiPriceAdjustmentValue={aiPriceAdjustmentValue()}
                onAiPriceAdjustmentValueChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPriceAdjustmentValue(next);
                }}
                aiMinRateDollars={aiMinRateDollars()}
                onAiMinRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiMinRateDollars(next);
                }}
                aiMaxRateDollars={aiMaxRateDollars()}
                onAiMaxRateDollarsChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiMaxRateDollars(next);
                }}
                aiPricingProfile={aiPricingProfile()}
                onAiPricingProfileChange={(next) => {
                  setPricingTouchedByHost(true);
                  setAiPricingProfile(next);
                }}
                estimate={baseRateAiState().estimate}
                onLoadLiveAiEstimate={async () => {
                  const est = await runAiPricingAgentForDraft("QUICK_BASE");
                  if (est) {
                    setBaseRateAiState((prev) => ({
                      ...prev,
                      estimate: est,
                    }));
                  }
                  return est;
                }}
                isHostPlus={isHostPlus()}
                returnTo="/properties/new"
                resumeCheckpoint={savedGuideCheckpoint()}
                onFinishLater={(cp) => {
                  savePricingGuideCheckpoint(pricingGuideStorageKey(), cp);
                  setSavedGuideCheckpoint(cp);
                }}
                onComplete={() => {
                  clearPricingGuideCheckpoint(pricingGuideStorageKey());
                  setSavedGuideCheckpoint(null);
                }}
                onRestart={() => {
                  clearPricingGuideCheckpoint(pricingGuideStorageKey());
                  setSavedGuideCheckpoint(null);
                }}
              />
            </section>
            </div>

            {/* TAB 4: AVAILABILITY CALENDAR */}
            <div
              data-property-tab="calendar"
              class={activeTab() === "calendar" ? "space-y-6" : "hidden"}
            >
              <HostCalendarPanel
                properties={[]}
                embedded={true}
                draftConfig={{
                  property: {
                    id: "draft",
                    title: title().trim() || "New Property Draft",
                    city: city().trim(),
                    stateProvince: stateProvince().trim(),
                    status: "DRAFT",
                    baseNightlyRateCents: Math.max(
                      100,
                      Math.round((Number(nightlyRateDollars()) || 185) * 100)
                    ),
                    pricingStrategy: pricingStrategy(),
                    weekendNightlyRateCents: weekendRateDollars().trim()
                      ? Math.max(100, Math.round(Number(weekendRateDollars()) * 100))
                      : null,
                    weekendDays: weekendDays(),
                    minNights: minNights(),
                    maxNights: maxNights(),
                    aiMinNightlyRateCents: aiMinRateDollars().trim()
                      ? Math.max(100, Math.round(Number(aiMinRateDollars()) * 100))
                      : null,
                    aiMaxNightlyRateCents: aiMaxRateDollars().trim()
                      ? Math.max(100, Math.round(Number(aiMaxRateDollars()) * 100))
                      : null,
                    aiPricingProfile:
                      pricingStrategy() === "AI_DYNAMIC" ? aiPricingProfile() : null,
                    airbnbIcalUrl: airbnbIcalUrl().trim() || null,
                    vrboIcalUrl: vrboIcalUrl().trim() || null,
                    icalExportToken: null,
                    externalCalendarSyncedAt: null,
                  },
                  blocks: draftCalendarBlocks(),
                  rateOverrides: draftOverrides(),
                  onAddBlock: (blk) => {
                    setDraftCalendarBlocks((prev) => [
                      ...prev,
                      {
                        ...blk,
                        id: `draft-blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                      },
                    ]);
                  },
                  onRemoveBlock: (id) => {
                    setDraftCalendarBlocks((prev) => prev.filter((item) => item.id !== id));
                  },
                  onAddRateOverride: (ov) => {
                    setPricingTouchedByHost(true);
                    setDraftOverrides((prev) => [
                      ...prev,
                      {
                        ...ov,
                        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                      },
                    ]);
                  },
                  onRemoveRateOverride: (id) => {
                    setDraftOverrides((prev) => prev.filter((item) => item.id !== id));
                  },
                  dateRestrictions: draftDateRestrictions(),
                  onAddDateRestriction: (rule) => {
                    const start = new Date(`${rule.startDate}T00:00:00Z`);
                    const end = new Date(`${rule.endDate ?? rule.startDate}T00:00:00Z`);
                    const dates: string[] = [];
                    const cursor = new Date(start);
                    while (cursor <= end && dates.length < 31) {
                      dates.push(cursor.toISOString().slice(0, 10));
                      cursor.setUTCDate(cursor.getUTCDate() + 1);
                    }
                    setDraftDateRestrictions((prev) => {
                      const next = [...prev];
                      for (const iso of dates) {
                        const existingIdx = next.findIndex((r) => r.restrictedDate === iso);
                        const item: PropertyDateRestriction = {
                          id:
                            existingIdx >= 0
                              ? next[existingIdx]!.id
                              : `draft-rest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          restrictedDate: iso,
                          noCheckIn: rule.noCheckIn,
                          noCheckOut: rule.noCheckOut,
                          repeatAnnually: rule.repeatAnnually,
                          label: rule.label,
                        };
                        if (existingIdx >= 0) next[existingIdx] = item;
                        else next.push(item);
                      }
                      return next.sort((a, b) => a.restrictedDate.localeCompare(b.restrictedDate));
                    });
                  },
                  onRemoveDateRestriction: (id) => {
                    setDraftDateRestrictions((prev) => prev.filter((item) => item.id !== id));
                  },
                }}
              />
            </div>

            {/* TAB 5: POLICIES & CALENDAR SYNC */}
            <div
              data-property-tab="policies"
              class={activeTab() === "policies" ? "space-y-6" : "hidden"}
            >
            {/* CANCELLATION POLICY */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="font-bold text-base">Cancellation Policy</h2>
                  <Show when={prefilledPolicyFromDefault()}>
                    <span class="badge badge-primary badge-outline badge-xs">
                      Using Your Host Default
                    </span>
                  </Show>
                </div>
                <button
                  type="button"
                  class="btn btn-outline btn-xs"
                  disabled={savingDefaultPolicy()}
                  onClick={() => void handleSaveAsDefaultCancellationPolicy()}
                >
                  {savingDefaultPolicy()
                    ? "Saving Default..."
                    : "Set as Default for New Listings"}
                </button>
              </div>
              <Show when={defaultPolicySavedMsg()}>
                {(msg) => (
                  <div role="status" class="alert alert-success text-xs py-2">
                    <span>{msg()}</span>
                  </div>
                )}
              </Show>
              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Guest Cancellation Rule</span>
                <select
                  class="select select-bordered select-sm w-full"
                  value={cancellationPolicy()}
                  onChange={(e) => {
                    setPolicyTouchedByHost(true);
                    setPrefilledPolicyFromDefault(false);
                    setDefaultPolicySavedMsg(null);
                    setCancellationPolicy(
                      e.currentTarget.value as "FLEXIBLE" | "MODERATE" | "STRICT"
                    );
                  }}
                  required
                >
                  <option value="FLEXIBLE">Flexible</option>
                  <option value="MODERATE">Moderate</option>
                  <option value="STRICT">Strict</option>
                </select>
              </label>
              <Show when={cancellationPolicyError()}>
                <div class="alert alert-error text-xs py-2">
                  <span>{cancellationPolicyError()}</span>
                </div>
              </Show>
              <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <For each={CANCELLATION_POLICY_TIERS}>
                  {(tier) => {
                    const policyDescription = () => {
                      const settings = cancellationPolicySettings();
                      return settings
                        ? describeCancellationPolicy(tier, settings[tier])
                        : "Loading cancellation terms...";
                    };
                    return (
                      <div class={`rounded-lg border p-3 ${cancellationPolicy() === tier ? "border-primary bg-primary/5" : "border-base-300"}`}>
                        <strong>{tier.charAt(0) + tier.slice(1).toLowerCase()}</strong>
                        <p class="mt-1 opacity-75">
                          {policyDescription()}
                        </p>
                      </div>
                    );
                  }}
                </For>
              </div>
            </section>

            {/* PROPERTY MANAGEMENT MODE (VMP vs OWNERREZ) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
              <div>
                <h2 class="font-bold text-base">Property Management Mode (VMP vs. OwnerRez)</h2>
                <p class="text-xs opacity-70 mt-0.5">
                  Choose whether VMP manages automated messages &amp; pricing rules for this
                  property, or let OwnerRez manage operations while guests still book &amp; pay on
                  VMP.
                </p>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setManagementMode("VMP")}
                  class={`text-left rounded-box border p-3 transition cursor-pointer ${
                    managementMode() === "VMP"
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-base-300 hover:border-primary/40"
                  }`}
                >
                  <div class="font-semibold text-xs">VMP Built-In Management</div>
                  <div class="text-[11px] opacity-75 mt-0.5">
                    Use VMP calendar, AI pricing, and automated guest messages.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setManagementMode("OWNERREZ")}
                  class={`text-left rounded-box border p-3 transition cursor-pointer ${
                    managementMode() === "OWNERREZ"
                      ? "border-secondary bg-secondary/10 ring-1 ring-secondary"
                      : "border-base-300 hover:border-secondary/40"
                  }`}
                >
                  <div class="font-semibold text-xs">OwnerRez Property Management</div>
                  <div class="text-[11px] opacity-75 mt-0.5">
                    Sync dates with OwnerRez &amp; pause VMP auto-messages/AI rate refreshes.
                  </div>
                </button>
              </div>
              <Show when={managementMode() === "OWNERREZ"}>
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    OwnerRez iCal URL (Optional — can also connect OAuth in Host Dashboard → PMS &amp; OwnerRez)
                  </span>
                  <input
                    type="text"
                    placeholder="https://app.ownerrez.com/feeds/ical/..."
                    class="input input-bordered input-sm w-full"
                    value={ownerrezIcalUrl()}
                    onInput={(e) => setOwnerrezIcalUrl(e.currentTarget.value)}
                  />
                </label>
              </Show>
            </section>

            {/* EXTERNAL CALENDAR SYNC (AIRBNB & VRBO ICAL) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
              <div>
                <h2 class="font-bold text-base flex items-center gap-2">
                  <RefreshCw class="w-4 h-4 text-primary" /> Airbnb & Vrbo Calendar Sync (Optional)
                </h2>
                <p class="text-xs opacity-70 mt-0.5">
                  Paste your Airbnb or Vrbo iCal export URLs so VMP automatically blocks those dates
                  and verifies live availability before any guest reserves.
                </p>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Airbnb iCal URL (.ics)</span>
                  <input
                    type="text"
                    placeholder="https://www.airbnb.com/calendar/ical/..."
                    class="input input-bordered input-sm w-full"
                    value={airbnbIcalUrl()}
                    onInput={(e) => setAirbnbIcalUrl(e.currentTarget.value)}
                  />
                </label>
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Vrbo iCal URL (.ics)</span>
                  <input
                    type="text"
                    placeholder="https://www.vrbo.com/icalendar/..."
                    class="input input-bordered input-sm w-full"
                    value={vrboIcalUrl()}
                    onInput={(e) => setVrboIcalUrl(e.currentTarget.value)}
                  />
                </label>
              </div>
            </section>
            </div>

            {/* TAB 6: PROPERTY PHOTOS */}
            <div
              data-property-tab="photos"
              class={activeTab() === "photos" ? "space-y-6" : "hidden"}
            >
            {/* 6. INITIAL PHOTOS (DIRECT GCS UPLOAD + HERO & ORDER) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="font-bold text-base flex items-center gap-2">
                    <ImagePlus class="w-4 h-4 text-primary" /> 6. Property Photos ({draftPhotos().length})
                  </h2>
                  <p class="text-xs opacity-70">
                    Select photos, choose your default Hero / Cover photo (#1), and set the photo
                    order. Photos are uploaded when you save your draft.
                  </p>
                </div>

                <label class="btn btn-primary btn-xs gap-1.5 cursor-pointer">
                  <ImagePlus class="w-3.5 h-3.5" /> Select Images
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    class="hidden"
                    onChange={(e) => {
                      handleFilesSelected(e.currentTarget.files);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>

              <Show when={hasRemoteDraftPhotos()}>
                <p class="text-[11px] opacity-70">
                  Imported photos will be copied to your listing when you save. Review them and
                  remove any image you do not own or have permission to use before publishing.
                </p>
              </Show>

              <Show
                when={draftPhotos().length > 0}
                fallback={
                  <div class="rounded-box bg-base-200/70 border border-base-300 p-6 text-center text-xs opacity-75">
                    No photos added yet. Click <strong>Select Images</strong> above (or import photos
                    on Tab #1) to choose your Hero photo, set gallery order, and configure seasonal
                    galleries.
                  </div>
                }
              >
                <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <For each={draftPhotos()}>
                    {(photo, idx) => (
                      <div
                        class={`card bg-base-100 border overflow-hidden ${
                          idx() === 0 ? "border-primary ring-2 ring-primary/35" : "border-base-300"
                        }`}
                      >
                        <figure class="h-36 bg-base-200 relative">
                          <img
                            src={photo.previewUrl}
                            alt={photo.label}
                            class="w-full h-full object-cover"
                            referrerpolicy="no-referrer"
                            loading="lazy"
                          />
                          <Show when={idx() === 0}>
                            <span class="badge badge-primary badge-xs gap-1 absolute top-2 left-2 shadow">
                              <Star class="w-2.5 h-2.5 fill-current" /> Hero / Cover
                            </span>
                          </Show>
                          <span class="badge badge-neutral badge-xs absolute top-2 right-2 shadow">
                            #{idx() + 1}
                          </span>
                        </figure>
                        <div class="p-2 flex items-center justify-between gap-1.5">
                          <div class="flex items-center gap-0.5">
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs px-1"
                              disabled={idx() === 0}
                              aria-label={`Move photo ${idx() + 1} earlier`}
                              onClick={() => handleMoveDraftPhoto(idx(), -1)}
                            >
                              <ChevronLeft class="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs px-1"
                              disabled={idx() === draftPhotos().length - 1}
                              aria-label={`Move photo ${idx() + 1} later`}
                              onClick={() => handleMoveDraftPhoto(idx(), 1)}
                            >
                              <ChevronRight class="w-3.5 h-3.5" />
                            </button>
                            <Show
                              when={idx() > 0}
                              fallback={
                                <span class="text-[11px] font-semibold text-primary pl-1">Hero</span>
                              }
                            >
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs gap-1"
                                onClick={() => handleSetDraftHeroPhoto(photo.id)}
                              >
                                <Star class="w-3 h-3" /> Set Hero
                              </button>
                            </Show>
                          </div>
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs text-error gap-1"
                            onClick={() => handleRemoveDraftPhoto(photo.id)}
                            aria-label="Remove photo"
                          >
                            <Trash2 class="w-3 h-3" /> Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </section>

            {/* SEASONAL HERO PHOTO & CUSTOM GALLERY ORDER (SAVED ON LISTING CREATION) */}
            <SeasonalPhotosManager
              photos={draftGalleryPhotos()}
              seasons={draftPhotoSeasons()}
              onSeasonsChange={setDraftPhotoSeasons}
            />
            </div>

            {/* SUBMIT & TAB NAVIGATION BAR */}
            <div class="space-y-3 pt-2 border-t border-base-300">
              <Show when={errorMsg()}>
                <div class="alert alert-error text-sm" role="alert" aria-live="assertive">
                  <span>{errorMsg()}</span>
                </div>
              </Show>
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <Show when={canGoPrevTab()}>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm gap-1"
                      onClick={() => goPrevTab()}
                    >
                      <ChevronLeft class="w-4 h-4" />
                      Previous
                    </button>
                  </Show>
                  <Show when={canGoNextTab()}>
                    <button
                      type="button"
                      class="btn btn-outline btn-primary btn-sm gap-1"
                      onClick={() => goNextTab()}
                    >
                      Next
                      <ChevronRight class="w-4 h-4" />
                    </button>
                  </Show>
                </div>

                <div class="flex items-center gap-3">
                  <a href="/dashboard" class="btn btn-ghost btn-sm">
                    Cancel
                  </a>
                  <button
                    type="submit"
                    class="btn btn-primary btn-sm gap-1.5"
                    disabled={submitting()}
                  >
                    <ActionLabel
                      pending={submitting()}
                      idle="Save Property Draft"
                      pendingText={statusStep() ?? "Saving..."}
                      doneText="Draft Saved!"
                    />
                  </button>
                </div>
              </div>
            </div>
          </form>
        </Show>
      </Show>
    </main>
  );
}