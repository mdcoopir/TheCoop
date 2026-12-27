import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  DollarSign,
  ExternalLink,
  Eye,
  Home,
  ImagePlus,
  MapPin,
  RefreshCw,
  Star,
  Trash2,
  Users,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import {
  formatFullStreetAddress,
  isLookupReadyPostalCode,
  lookupPropertyAddress,
  splitStreetAndUnit,
  type AddressSuggestion,
} from "~/lib/address-lookup";
import StreetAddressAutocomplete from "~/components/forms/StreetAddressAutocomplete";
import { RichTextEditor } from "~/components/editor/RichTextEditor";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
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
import type { PropertyPhotoSeason } from "~/lib/seasonal-photos";
import PricingStrategyFields from "~/components/properties/PricingStrategyFields";
import ListPropertyTabs, {
  LIST_PROPERTY_TAB_ORDER,
  type ListPropertyTabKey,
  type ListPropertyTabStatusMap,
} from "~/components/properties/ListPropertyTabs";
import HostCalendarPanel from "~/components/dashboard/HostCalendarPanel";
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
  type BedType,
} from "~/lib/bed-configurations";
import {
  DEFAULT_AI_PRICING_PROFILE,
  DEFAULT_HOST_PRICING_STRATEGY,
  strategySupportsLengthOfStayDiscounts,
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

interface EditablePropertyPhoto {
  id: string;
  storageUrl: string;
  caption: string | null;
  displayOrder: number;
  isCover: boolean;
}

interface EditablePropertyPayload {
  property: {
    id: string;
    hostId: string;
    title: string;
    description: string;
    propertyType: string;
    addressLine1: string;
    addressLine2?: string | null;
    city: string;
    stateProvince: string;
    postalCode: string;
    countryCode: string;
    lat: number;
    lng: number;
    maxGuests: number;
    bedrooms: number;
    beds: number;
    bedConfigurations?: Array<{
      id?: string;
      bedType: BedType;
      quantity: number;
      sleepCapacity: number;
      roomLabel?: string | null;
    }>;
    bathrooms: string;
    baseNightlyRateCents: number;
    pricingStrategy?: PricingStrategyType;
    aiSuggestedNightlyRateCents?: number | null;
    aiPriceAdjustmentType?: PriceAdjustmentType | null;
    aiPriceAdjustmentValue?: number | null;
    aiMinNightlyRateCents?: number | null;
    aiMaxNightlyRateCents?: number | null;
    aiPricingRationale?: string | null;
    aiPricingProfile?: AiPricingProfile | null;
    weekendNightlyRateCents?: number | null;
    weekendDays?: number[] | null;
    weeklyDiscountPercent?: number | null;
    monthlyDiscountPercent?: number | null;
    minNights?: number | null;
    maxNights?: number | null;
    cleaningFeeCents: number;
    securityDepositCents: number;
    cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT";
    amenities: string[];
    vacationExperiences: string[];
    airbnbIcalUrl: string | null;
    vrboIcalUrl: string | null;
    managementMode?: "VMP" | "OWNERREZ";
    ownerrezPropertyId?: string | null;
    ownerrezIcalUrl?: string | null;
    status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  };
  photos: EditablePropertyPhoto[];
  photoSeasons?: PropertyPhotoSeason[];
}

function centsToDollarInput(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

function resolveInitialEditPropertyTab(queryTab?: string | string[]): ListPropertyTabKey {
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

export default function EditPropertyPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading, getIdToken } = useAuth();

  const [activeTab, setActiveTab] = createSignal<ListPropertyTabKey>(
    resolveInitialEditPropertyTab(searchParams.tab)
  );

  const handleSelectTab = (tab: ListPropertyTabKey) => {
    setActiveTab(tab);
    if (typeof window !== "undefined" && params.id) {
      const basePath = `/properties/edit/${params.id}`;
      const nextUrl = tab === "basics" ? basePath : `${basePath}?tab=${tab}`;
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

  const [fetching, setFetching] = createSignal(true);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [propertyStatus, setPropertyStatus] = createSignal<string>("DRAFT");
  const [loadedKey, setLoadedKey] = createSignal(0);

  // Editable fields
  const [title, setTitle] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [propertyType, setPropertyType] = createSignal("entire_home");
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
  const [addressUserEdited, setAddressUserEdited] = createSignal(false);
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
    markDirty();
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
      markDirty();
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
      edited: addressUserEdited(),
      hasUser: Boolean(user()),
    }),
    ({ street, zip, cc, edited, hasUser }) => {
      if (typeof window === "undefined" || !hasUser || !edited) return;
      if (!isLookupReadyPostalCode(zip, cc)) return;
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
  const [bedrooms, setBedrooms] = createSignal(2);
  const [bathrooms, setBathrooms] = createSignal(2);
  const [bedConfigurations, setBedConfigurations] = createSignal<BedConfigurationItem[]>([
    createBedItem("KING", "Primary Bedroom", 1, 2),
    createBedItem("QUEEN", "Bedroom 2", 1, 2),
  ]);
  const bedTotals = createMemo(() => summarizeBedConfigurations(bedConfigurations()));
  const maxGuests = () => Math.max(1, bedTotals().maxGuests);
  const beds = () => bedTotals().totalBeds;
  const [nightlyRateDollars, setNightlyRateDollars] = createSignal("185");
  const [cleaningFeeDollars, setCleaningFeeDollars] = createSignal("0");
  const [securityDepositDollars, setSecurityDepositDollars] = createSignal("0");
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
  const [baseRateAiState, setBaseRateAiState] = createSignal<BaseRateAiState>({
    loading: false,
    error: null,
    estimate: null,
    selectedTier: "market",
    showHostPlusGate: false,
    anchorEl: null,
  });
  const [rateOverrides, setRateOverrides] = createSignal<DraftRateOverride[]>([]);
  const [addingOverride, setAddingOverride] = createSignal(false);
  const [hostDefaultPricing, setHostDefaultPricing] = createSignal<HostDefaultPricingStrategy>(
    DEFAULT_HOST_PRICING_STRATEGY
  );
  const [hasCustomDefaultPricing, setHasCustomDefaultPricing] = createSignal(false);
  const [aiPricingLoading, setAiPricingLoading] = createSignal(false);
  const [aiPricingTip, setAiPricingTip] = createSignal<{
    rationale: string;
    seasonalTip: string;
  } | null>(null);

  const isHostPlus = () => {
    const u = user();
    if (!u) return false;
    if (typeof u.hasHostPlus === "boolean") return u.hasHostPlus;
    if (u.tier !== "PREMIUM") return false;
    if (!u.premiumExpiresAt) return true;
    const expiryMs = new Date(u.premiumExpiresAt).getTime();
    return Number.isNaN(expiryMs) || expiryMs > Date.now();
  };

  const runAiPricingAgentForEdit = async (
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
        propertyId: params.id,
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
    markDirty();
    return data.estimate;
  };

  const handleGetAiBasePriceForEdit = async (anchorEl: HTMLElement) => {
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
      const estimate = await runAiPricingAgentForEdit("QUICK_BASE");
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

  const runAiSeasonPriceForEdit = async (season: {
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
        propertyId: params.id,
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

  const parsePgDateRange = (range: string): { startDate: string; endDate: string } | null => {
    const match = range.match(/^[\[(](\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})[\])]$/);
    if (!match || !match[1] || !match[2]) return null;
    return { startDate: match[1], endDate: match[2] };
  };

  const applyDefaultPricingToProperty = () => {
    const def = hostDefaultPricing();
    setPricingStrategy(def.pricingStrategy);
    setWeekendDays(def.weekendDays?.length ? def.weekendDays : [5, 6]);
    setWeeklyDiscountPercent(def.weeklyDiscountPercent ?? 0);
    setMonthlyDiscountPercent(def.monthlyDiscountPercent ?? 0);
    setMinNights(def.minNights ?? 1);
    setMaxNights(def.maxNights ?? 30);
    if (strategySupportsWeekendRates(def.pricingStrategy) && def.weekendPremiumPercent > 0) {
      const base = Math.max(1, Number(nightlyRateDollars()) || 185);
      setWeekendRateDollars(String(Math.round(base * (1 + def.weekendPremiumPercent / 100))));
    } else {
      setWeekendRateDollars("");
    }
    markDirty();
  };

  const handleAddLiveOverride = async (ov: Omit<DraftRateOverride, "id">) => {
    if (!params.id) return;
    setAddingOverride(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${params.id}/rate-overrides`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(ov),
      });
      const data = (await res.json()) as {
        override?: {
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
        };
        error?: string;
      };
      if (!res.ok || !data.override) {
        setErrorMsg(data.error || "Unable to add seasonal rate window.");
        return;
      }
      const parsed = parsePgDateRange(data.override.dateRange);
      setRateOverrides((prev) => [
        ...prev,
        {
          id: data.override!.id,
          startDate: parsed?.startDate ?? ov.startDate,
          endDate: parsed?.endDate ?? ov.endDate,
          nightlyRateCents: data.override!.nightlyRateCents,
          label: data.override!.label,
          minNights: data.override!.minNights,
          pricingMode: data.override!.pricingMode ?? ov.pricingMode ?? "FIXED",
          aiSuggestedRateCents:
            data.override!.aiSuggestedRateCents ?? ov.aiSuggestedRateCents ?? null,
          adjustmentType: data.override!.adjustmentType ?? ov.adjustmentType ?? "DOLLARS",
          adjustmentValue: data.override!.adjustmentValue ?? ov.adjustmentValue ?? 0,
          aiRationale: data.override!.aiRationale ?? ov.aiRationale ?? null,
          repeatAnnually:
            data.override!.repeatAnnually ?? ov.repeatAnnually ?? ov.pricingMode === "AI_ADJUSTED",
          aiLastRefreshedAt: data.override!.aiLastRefreshedAt ?? null,
        },
      ]);
    } catch {
      setErrorMsg("Network error adding seasonal rate window.");
    } finally {
      setAddingOverride(false);
    }
  };

  const handleRemoveLiveOverride = async (overrideId: string) => {
    if (!params.id) return;
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${params.id}/rate-overrides/${overrideId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (res.ok) {
        setRateOverrides((prev) => prev.filter((item) => item.id !== overrideId));
      }
    } catch {
      setErrorMsg("Unable to delete seasonal rate window.");
    }
  };

  const handleAiRecommendStrategy = async () => {
    if (!params.id) return;
    setAiPricingLoading(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${params.id}/pricing-strategy/ai-suggest`,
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
        error?: string;
      };
      if (!res.ok || !data.recommendation) {
        setErrorMsg(data.error || "Unable to generate AI pricing recommendation.");
        return;
      }
      const rec = data.recommendation;
      setPricingStrategy(rec.recommendedStrategy);
      setWeekendRateDollars(String(Math.round(rec.weekendNightlyRateCents / 100)));
      setWeekendDays(rec.weekendDays?.length ? rec.weekendDays : [5, 6]);
      setWeeklyDiscountPercent(rec.weeklyDiscountPercent ?? 0);
      setMonthlyDiscountPercent(rec.monthlyDiscountPercent ?? 0);
      setMinNights(rec.minNights ?? 1);
      setMaxNights(rec.maxNights ?? 30);
      setAiPricingTip({ rationale: rec.rationale, seasonalTip: rec.seasonalTip });
      markDirty();
    } catch {
      setErrorMsg("Network error requesting AI pricing strategy.");
    } finally {
      setAiPricingLoading(false);
    }
  };
  const [cancellationPolicy, setCancellationPolicy] =
    createSignal<"FLEXIBLE" | "MODERATE" | "STRICT">("MODERATE");
  const [selectedAmenities, setSelectedAmenities] = createSignal<string[]>([]);
  const [selectedExperiences, setSelectedExperiences] = createSignal<string[]>([]);
  const [airbnbIcalUrl, setAirbnbIcalUrl] = createSignal("");
  const [vrboIcalUrl, setVrboIcalUrl] = createSignal("");
  const [managementMode, setManagementMode] = createSignal<"VMP" | "OWNERREZ">("VMP");
  const [ownerrezIcalUrl, setOwnerrezIcalUrl] = createSignal("");

  // Supporting catalogs & photos
  const [photos, setPhotos] = createSignal<EditablePropertyPhoto[]>([]);
  const [photoSeasons, setPhotoSeasons] = createSignal<PropertyPhotoSeason[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = createSignal(false);
  const [busyPhotoId, setBusyPhotoId] = createSignal<string | null>(null);
  const [photoFeedback, setPhotoFeedback] = createSignal<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [cancellationPolicySettings, setCancellationPolicySettings] =
    createSignal<CancellationPolicySettings | null>(null);
  const [experienceCatalog, setExperienceCatalog] = createSignal<PublicVacationExperience[]>([]);
  const [suggestedExperiences, setSuggestedExperiences] = createSignal<
    SuggestedPropertyExperience[]
  >([]);

  // Save state
  const [saving, setSaving] = createSignal(false);
  const [saveStatus, setSaveStatus] = createSignal<"saved" | "unsaved" | "saving">("saved");
  const actionFb = createActionFeedback();
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [confirmRemove, setConfirmRemove] = createSignal(false);
  const [removing, setRemoving] = createSignal(false);

  const handleRemoveProperty = async () => {
    if (!params.id) return;
    setRemoving(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${params.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to remove this property right now.");
        return;
      }
      navigate("/dashboard");
    } catch {
      setErrorMsg("Network error removing property.");
    } finally {
      setRemoving(false);
    }
  };

  const markDirty = () => {
    setSaveStatus("unsaved");
    setErrorMsg(null);
  };

  createEffect(
    () => true,
    () => {
      void loadCancellationPolicySettings()
        .then(setCancellationPolicySettings)
        .catch(() => {});
      void loadVacationExperiencesCatalog()
        .then(setExperienceCatalog)
        .catch(() => {});
    }
  );

  // Load owner property details
  createEffect(
    () => ({ id: params.id, currentUser: user() }),
    ({ id, currentUser }) => {
      if (!id || !currentUser) return;
      setFetching(true);
      setLoadError(null);
      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/properties/${id}/edit`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = (await res.json()) as Partial<EditablePropertyPayload> & {
            error?: string;
          };
          if (!res.ok || !data.property) {
            setLoadError(
              data.error || "Property not found or you do not have permission to edit it."
            );
            return;
          }

          const p = data.property;
          setPropertyStatus(p.status);
          setTitle(p.title);
          setDescription(p.description);
          setPropertyType(p.propertyType);
          setAddressLine1(p.addressLine1);
          setAddressLine2(p.addressLine2 ?? "");
          setCity(p.city);
          setStateProvince(p.stateProvince);
          setPostalCode(p.postalCode);
          setCountryCode(p.countryCode);
          setLat(String(p.lat));
          setLng(String(p.lng));
          setBedrooms(p.bedrooms);
          setBathrooms(Number(p.bathrooms) || 1);
          if (Array.isArray(p.bedConfigurations) && p.bedConfigurations.length > 0) {
            setBedConfigurations(
              p.bedConfigurations.map((b) => ({
                id: b.id || makeBedId(),
                bedType: b.bedType,
                quantity: Math.max(1, Number(b.quantity) || 1),
                sleepCapacity: Math.max(1, Number(b.sleepCapacity) || 1),
                roomLabel: b.roomLabel ?? null,
              }))
            );
          } else {
            setBedConfigurations(
              buildStarterBedConfigurations(p.bedrooms, p.beds, p.maxGuests)
            );
          }
          setNightlyRateDollars(centsToDollarInput(p.baseNightlyRateCents));
          setPricingStrategy(p.pricingStrategy ?? "FIXED_BASE");
          setAiSuggestedRateCents(p.aiSuggestedNightlyRateCents ?? null);
          setAiPriceAdjustmentType(p.aiPriceAdjustmentType ?? "DOLLARS");
          setAiPriceAdjustmentValue(p.aiPriceAdjustmentValue ?? 0);
          setAiMinRateDollars(
            p.aiMinNightlyRateCents ? centsToDollarInput(p.aiMinNightlyRateCents) : ""
          );
          setAiMaxRateDollars(
            p.aiMaxNightlyRateCents ? centsToDollarInput(p.aiMaxNightlyRateCents) : ""
          );
          setAiPricingRationale(p.aiPricingRationale ?? null);
          if (p.aiPricingProfile) {
            setAiPricingProfile({
              ...DEFAULT_AI_PRICING_PROFILE,
              ...p.aiPricingProfile,
            });
          }
          setWeekendRateDollars(
            p.weekendNightlyRateCents ? centsToDollarInput(p.weekendNightlyRateCents) : ""
          );
          setWeekendDays(
            Array.isArray(p.weekendDays) && p.weekendDays.length > 0 ? p.weekendDays : [5, 6]
          );
          setWeeklyDiscountPercent(p.weeklyDiscountPercent ?? 0);
          setMonthlyDiscountPercent(p.monthlyDiscountPercent ?? 0);
          setMinNights(p.minNights ?? 1);
          setMaxNights(p.maxNights ?? 30);
          setCleaningFeeDollars(centsToDollarInput(p.cleaningFeeCents));
          setSecurityDepositDollars(centsToDollarInput(p.securityDepositCents));
          setCancellationPolicy(p.cancellationPolicy);
          setSelectedAmenities(p.amenities ?? []);
          setSelectedExperiences(p.vacationExperiences ?? []);
          setAirbnbIcalUrl(p.airbnbIcalUrl ?? "");
          setVrboIcalUrl(p.vrboIcalUrl ?? "");
          setManagementMode(p.managementMode === "OWNERREZ" ? "OWNERREZ" : "VMP");
          setOwnerrezIcalUrl(p.ownerrezIcalUrl ?? "");
          setPhotos(data.photos ?? []);
          setPhotoSeasons(data.photoSeasons ?? []);
          setSaveStatus("saved");
          setAddressUserEdited(false);
          setAddressLookupNote(null);
          lastAutoLookupKey = `${p.addressLine1.trim().toLowerCase()}|${p.postalCode.trim().toLowerCase()}|${p.countryCode.trim().toUpperCase()}`;
          setLoadedKey((k) => k + 1);

          // Load seasonal rate overrides & host default pricing strategy in parallel
          void Promise.all([
            fetch(`${getApiBaseUrl()}/api/properties/${id}/pricing-strategy`, {
              headers: { Authorization: `Bearer ${token}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .then(
                (
                  psData: {
                    rateOverrides?: Array<{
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
                    }>;
                  } | null
                ) => {
                  if (!psData?.rateOverrides) return;
                  setRateOverrides(
                    psData.rateOverrides
                      .map((item) => {
                        const parsed = parsePgDateRange(item.dateRange);
                        if (!parsed) return null;
                        return {
                          id: item.id,
                          startDate: parsed.startDate,
                          endDate: parsed.endDate,
                          nightlyRateCents: item.nightlyRateCents,
                          label: item.label,
                          minNights: item.minNights,
                          pricingMode: item.pricingMode ?? "FIXED",
                          aiSuggestedRateCents: item.aiSuggestedRateCents ?? null,
                          adjustmentType: item.adjustmentType ?? "DOLLARS",
                          adjustmentValue: item.adjustmentValue ?? 0,
                          aiRationale: item.aiRationale ?? null,
                        };
                      })
                      .filter((x): x is NonNullable<typeof x> => x !== null)
                  );
                }
              )
              .catch(() => {}),
            fetch(`${getApiBaseUrl()}/api/users/me/default-pricing-strategy`, {
              headers: { Authorization: `Bearer ${token}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .then(
                (
                  defData: {
                    hasCustomDefault?: boolean;
                    defaultPricingStrategy?: HostDefaultPricingStrategy;
                  } | null
                ) => {
                  if (defData?.defaultPricingStrategy) {
                    setHostDefaultPricing(defData.defaultPricingStrategy);
                    setHasCustomDefaultPricing(Boolean(defData.hasCustomDefault));
                  }
                }
              )
              .catch(() => {}),
          ]);
        } catch {
          setLoadError("Unable to load property details right now.");
        } finally {
          setFetching(false);
        }
      })();
    }
  );

  // Location-based vacation experience suggestions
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
          .catch(() => {});
      }, 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );

  const toggleAmenity = (id: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    markDirty();
  };

  const handleUploadNewPhotos = async (fileList: FileList | null) => {
    if (!fileList || !params.id) return;
    const valid = Array.from(fileList).filter((f) =>
      ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(f.type)
    );
    if (valid.length === 0) return;

    setUploadingPhoto(true);
    setPhotoFeedback(null);
    let uploadedCount = 0;
    const rejectionErrors: string[] = [];

    try {
      const token = await getIdToken();
      for (const file of valid) {
        const signRes = await fetch(`${getApiBaseUrl()}/api/uploads/signed-url`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            category: "PROPERTY_PHOTO",
            contentType: file.type,
            propertyId: params.id,
          }),
        });
        if (!signRes.ok) continue;
        const signData = (await signRes.json()) as { uploadUrl: string; publicUrl: string };

        const putRes = await fetch(signData.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!putRes.ok) continue;

        const nextOrder = photos().length;
        const attachRes = await fetch(`${getApiBaseUrl()}/api/uploads/property-photos`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            propertyId: params.id,
            storageUrl: signData.publicUrl,
            displayOrder: nextOrder,
            isCover: nextOrder === 0,
          }),
        });
        if (!attachRes.ok) {
          const errData = (await attachRes.json().catch(() => ({}))) as { error?: string };
          if (errData.error) rejectionErrors.push(`${file.name}: ${errData.error}`);
          continue;
        }
        const attached = (await attachRes.json()) as { photo?: EditablePropertyPhoto };
        if (attached.photo) {
          setPhotos((prev) => [...prev, attached.photo!]);
          uploadedCount += 1;
        }
      }

      if (uploadedCount > 0 && rejectionErrors.length === 0) {
        actionFb.markDone("uploadPhotos");
        setPhotoFeedback({
          type: "success",
          text: `Uploaded ${uploadedCount} photo${uploadedCount === 1 ? "" : "s"}.`,
        });
      } else if (uploadedCount > 0 && rejectionErrors.length > 0) {
        actionFb.markDone("uploadPhotos");
        setPhotoFeedback({
          type: "error",
          text: `Uploaded ${uploadedCount} photo${uploadedCount === 1 ? "" : "s"}, but ${rejectionErrors.length} could not be posted: ${rejectionErrors[0]}`,
        });
      } else {
        setPhotoFeedback({
          type: "error",
          text: rejectionErrors[0] || "Photo upload failed. Please try again.",
        });
      }
    } catch {
      setPhotoFeedback({
        type: "error",
        text: "Network error uploading photo.",
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSetCoverPhoto = async (photoId: string) => {
    if (!params.id) return;
    setBusyPhotoId(photoId);
    setPhotoFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/uploads/property-photos/${params.id}/${photoId}/cover`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setPhotoFeedback({ type: "error", text: "Unable to update cover photo." });
        return;
      }
      setPhotos((prev) =>
        prev
          .map((p) => ({ ...p, isCover: p.id === photoId }))
          .sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.displayOrder - b.displayOrder)
      );
      setPhotoFeedback({ type: "success", text: "Cover photo updated." });
    } catch {
      setPhotoFeedback({ type: "error", text: "Network error updating cover photo." });
    } finally {
      setBusyPhotoId(null);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (!params.id) return;
    setBusyPhotoId(photoId);
    setPhotoFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/uploads/property-photos/${params.id}/${photoId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setPhotoFeedback({ type: "error", text: "Unable to delete photo." });
        return;
      }
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
      setPhotoFeedback({ type: "success", text: "Photo deleted." });
    } catch {
      setPhotoFeedback({ type: "error", text: "Network error deleting photo." });
    } finally {
      setBusyPhotoId(null);
    }
  };

  const handleMoveDefaultPhoto = async (index: number, delta: -1 | 1) => {
    if (!params.id) return;
    const current = photos();
    const target = index + delta;
    if (target < 0 || target >= current.length) return;
    const reordered = [...current];
    const tmp = reordered[index]!;
    reordered[index] = reordered[target]!;
    reordered[target] = tmp;
    const updatedLocal = reordered.map((p, idx) => ({ ...p, displayOrder: idx }));
    setPhotos(updatedLocal);
    setPhotoFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/uploads/property-photos/${params.id}/order`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ photoIds: updatedLocal.map((p) => p.id) }),
        }
      );
      if (!res.ok) {
        setPhotos(current);
        setPhotoFeedback({ type: "error", text: "Unable to save default photo order." });
        return;
      }
      setPhotoFeedback({ type: "success", text: "Default photo order updated." });
    } catch {
      setPhotos(current);
      setPhotoFeedback({ type: "error", text: "Network error updating photo order." });
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!params.id) return;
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
      setErrorMsg("Property title must be at least 5 characters.");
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

    setSaving(true);
    setSaveStatus("saving");
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${params.id}`, {
        method: "PUT",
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
          aiPricingProfile: pricingStrategy() === "AI_DYNAMIC" ? aiPricingProfile() : undefined,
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
          cleaningFeeCents,
          securityDepositCents,
          cancellationPolicy: cancellationPolicy(),
          amenities: selectedAmenities(),
          vacationExperiences: selectedExperiences(),
          airbnbIcalUrl: airbnbIcalUrl().trim() || null,
          vrboIcalUrl: vrboIcalUrl().trim() || null,
          managementMode: managementMode(),
          ownerrezIcalUrl: ownerrezIcalUrl().trim() || null,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        details?: Array<{ path: string; message: string }>;
      };
      if (!res.ok) {
        const detailMessage = data.details
          ?.map(({ path, message }) => `${path}: ${message}`)
          .join(" ");
        setSaveStatus("unsaved");
        setErrorMsg(
          detailMessage
            ? `${data.error || "Unable to save property changes."}: ${detailMessage}`
            : data.error || "Unable to save property changes."
        );
        return;
      }

      setSaveStatus("saved");
      actionFb.markDone("save");
    } catch (error) {
      setSaveStatus("unsaved");
      setErrorMsg(
        error instanceof Error
          ? `Unable to save property changes: ${error.message}`
          : "Network error saving property changes."
      );
    } finally {
      setSaving(false);
    }
  };

  const locationSuggestionHeading = () => {
    const label = [city().trim(), stateProvince().trim().toUpperCase()].filter(Boolean).join(", ");
    return label ? `Suggested for ${label}` : "Suggested Vacation Experiences";
  };

  const composedAddress = () =>
    [
      formatFullStreetAddress(addressLine1(), addressLine2()),
      city().trim(),
      [stateProvince().trim(), postalCode().trim()].filter(Boolean).join(" "),
    ]
      .filter(Boolean)
      .join(", ");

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
    if (draft.bedrooms !== null) setBedrooms(draft.bedrooms);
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
      setSelectedAmenities((prev) => Array.from(new Set([...prev, ...draft.amenities])));
    }
    markDirty();

    if (draft.photoUrls.length > 0) {
      importRemotePhotoUrlsToProperty(draft.photoUrls, draft.source);
    }
  };

  const importRemotePhotoUrlsToProperty = (urls: string[], sourceLabel: string) => {
    if (urls.length === 0 || !params.id) return;
    const propertyId = params.id;
    void (async () => {
      setUploadingPhoto(true);
      setPhotoFeedback(null);
      let importedCount = 0;
      try {
        const token = await getIdToken();
        for (const sourceUrl of urls.slice(0, 10)) {
          const nextOrder = photos().length;
          const res = await fetch(`${getApiBaseUrl()}/api/uploads/import-photo-url`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              propertyId,
              sourceUrl,
              displayOrder: nextOrder,
              isCover: nextOrder === 0,
            }),
          });
          if (!res.ok) continue;
          const attached = (await res.json()) as { photo?: EditablePropertyPhoto };
          if (attached.photo) {
            setPhotos((prev) => [...prev, attached.photo!]);
            importedCount += 1;
          }
        }
        if (importedCount > 0) {
          setPhotoFeedback({
            type: "success",
            text: `Imported ${importedCount} photo${importedCount === 1 ? "" : "s"} from ${sourceLabel} into your gallery below.`,
          });
        }
      } catch {
        // Leave form text updates intact even if remote photo mirroring fails
      } finally {
        setUploadingPhoto(false);
      }
    })();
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
    if (title().trim().length < 5) basicsMissing.push("Property Title (5+ chars)");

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
      <Title>Edit Property Listing | Vacation Marketplace</Title>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="/dashboard" class="btn btn-ghost btn-xs gap-1 mb-1">
            <ArrowLeft class="w-3.5 h-3.5" /> Back to Host Dashboard
          </a>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Home class="w-6 h-6 text-primary" /> Edit Property Listing
          </h1>
          <p class="text-sm opacity-75">
            Update your listing details, pricing, amenities, experiences, and photos.
          </p>
        </div>

        <Show when={params.id && !loadError()}>
          <div class="flex items-center gap-2">
            <span
              class={`badge badge-sm ${
                propertyStatus() === "DRAFT"
                  ? "badge-warning font-semibold"
                  : "badge-outline"
              }`}
            >
              {propertyStatus()}
            </span>
            <a
              href={`/properties/${params.id}`}
              class={`btn btn-sm gap-1.5 ${
                propertyStatus() === "DRAFT" || propertyStatus() === "PAUSED"
                  ? "btn-warning btn-outline"
                  : "btn-outline"
              }`}
            >
              <Show
                when={propertyStatus() === "DRAFT" || propertyStatus() === "PAUSED"}
                fallback={
                  <>
                    <ExternalLink class="w-4 h-4" /> View Property Page
                  </>
                }
              >
                <Eye class="w-4 h-4" /> Preview &amp; Test Draft
              </Show>
            </a>
          </div>
        </Show>
      </div>

      <Show
        when={!authLoading() && !fetching()}
        fallback={<div class="skeleton h-96 w-full rounded-box" />}
      >
        <Show
          when={user()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to edit your listing</p>
              <div>
                <a href="/login" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          <Show
            when={!loadError()}
            fallback={
              <div class="card bg-base-200 p-8 text-center space-y-3">
                <p class="font-semibold text-error">{loadError()}</p>
                <div>
                  <a href="/dashboard" class="btn btn-primary btn-sm">
                    Back to Host Dashboard
                  </a>
                </div>
              </div>
            }
          >
            {/* Core Property Form */}
            <form onSubmit={(e) => void handleSubmit(e)} novalidate class="space-y-6">
              <ListPropertyTabs
                active={activeTab()}
                onSelect={handleSelectTab}
                photoCount={photos().length}
                tabStatus={tabStatus()}
              />

              {/* TAB 1: LOCATION & DETAILS */}
              <div
                data-property-tab="basics"
                class={activeTab() === "basics" ? "space-y-6" : "hidden"}
              >
              {/* 1. Property Address & Location */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h2 class="font-bold text-base flex items-center gap-2">
                    <MapPin class="w-4 h-4 text-primary" /> Property Address &amp; Map Coordinates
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
                    <span class="label-text text-xs font-semibold mb-1">ZIP / Postal Code *</span>
                    <input
                      type="text"
                      required
                      class="input input-bordered input-sm w-full"
                      value={postalCode()}
                      onInput={(e) => {
                        setPostalCode(e.currentTarget.value);
                        setAddressUserEdited(true);
                        markDirty();
                      }}
                    />
                  </label>

                  <label class="form-control sm:col-span-3">
                    <span class="label-text text-xs font-semibold mb-1">
                      Street Address * (Enter ZIP first, then start typing to autofill)
                    </span>
                    <StreetAddressAutocomplete
                      value={addressLine1()}
                      postalCode={postalCode()}
                      city={city()}
                      stateProvince={stateProvince()}
                      countryCode={countryCode()}
                      getIdToken={getIdToken}
                      enabled={Boolean(user())}
                      required
                      minlength={3}
                      maxlength={255}
                      onInput={(val) => {
                        setAddressLine1(val);
                        setAddressUserEdited(true);
                        markDirty();
                      }}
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
                      onInput={(e) => {
                        setAddressLine2(e.currentTarget.value);
                        markDirty();
                      }}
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
                    <span class="label-text text-xs font-semibold mb-1">City *</span>
                    <input
                      type="text"
                      required
                      class="input input-bordered input-sm w-full"
                      value={city()}
                      onInput={(e) => {
                        setCity(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">State / Province *</span>
                    <input
                      type="text"
                      required
                      class="input input-bordered input-sm w-full"
                      value={stateProvince()}
                      onInput={(e) => {
                        setStateProvince(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Country Code *</span>
                    <input
                      type="text"
                      required
                      maxlength={2}
                      class="input input-bordered input-sm w-full uppercase"
                      value={countryCode()}
                      onInput={(e) => {
                        setCountryCode(e.currentTarget.value.toUpperCase());
                        setAddressUserEdited(true);
                        markDirty();
                      }}
                    />
                  </label>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Latitude *</span>
                    <input
                      type="number"
                      step="any"
                      required
                      class="input input-bordered input-sm w-full"
                      value={lat()}
                      onInput={(e) => {
                        setLat(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Longitude *</span>
                    <input
                      type="number"
                      step="any"
                      required
                      class="input input-bordered input-sm w-full"
                      value={lng()}
                      onInput={(e) => {
                        setLng(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>
                </div>
              </section>

              {/* Optional AI Headline & Description Generator (Uses Address Above) */}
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
                existingPhotoCount={photos().length}
                onOpenPhotosTab={() => setActiveTab("photos")}
                onSelectHeadline={(next) => {
                  setTitle(next);
                  markDirty();
                }}
                onSelectDescription={(nextHtml) => {
                  setDescription(nextHtml);
                  markDirty();
                }}
                onApplyDetectedDetails={(details) => {
                  if (details.propertyType) setPropertyType(details.propertyType);
                  if (details.bedrooms !== null) setBedrooms(details.bedrooms);
                  if (details.bathrooms !== null) setBathrooms(details.bathrooms);
                  if (
                    details.beds !== null ||
                    details.maxGuests !== null ||
                    details.bedrooms !== null
                  ) {
                    setBedConfigurations(
                      buildStarterBedConfigurations(
                        details.bedrooms ?? bedrooms(),
                        details.beds ?? beds(),
                        details.maxGuests ?? maxGuests()
                      )
                    );
                  }
                  if (details.amenities.length > 0) {
                    setSelectedAmenities((prev) =>
                      Array.from(new Set([...prev, ...details.amenities]))
                    );
                  }
                  markDirty();
                }}
                onImportPhotos={(selected) => {
                  importRemotePhotoUrlsToProperty(
                    selected.map((p) => p.url),
                    "AI Listing Assistant"
                  );
                }}
              />

              {/* Optional Import from Vrbo, Airbnb, or Zillow (Uses Address Above) */}
              <ListingImporterCard
                getIdToken={getIdToken}
                address={composedAddress()}
                onImported={handleApplyImportedListing}
              />

              {/* 2. Listing Overview */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <Home class="w-4 h-4 text-primary" /> Listing Overview
                </h2>

                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label class="form-control md:col-span-2">
                    <span class="label-text text-xs font-semibold mb-1">Property Title *</span>
                    <input
                      type="text"
                      minlength={5}
                      maxlength={150}
                      required
                      class="input input-bordered input-sm w-full"
                      value={title()}
                      onInput={(e) => {
                        setTitle(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Property Type *</span>
                    <select
                      class="select select-bordered select-sm w-full"
                      value={propertyType()}
                      onChange={(e) => {
                        setPropertyType(e.currentTarget.value);
                        markDirty();
                      }}
                    >
                      <For each={PROPERTY_TYPES}>
                        {(pt) => <option value={pt.value}>{pt.label}</option>}
                      </For>
                    </select>
                  </label>
                </div>

                <div class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Description *</span>
                  <Show when={loadedKey() > 0}>
                    <RichTextEditor
                      value={description()}
                      onChange={(html) => {
                        setDescription(html);
                        markDirty();
                      }}
                      ariaLabel="Property description editor"
                      minTextLength={20}
                      maxLength={5000}
                    />
                  </Show>
                </div>
              </section>
              </div>

              {/* TAB 2: SPACE, AMENITIES & EXPERIENCES */}
              <div
                data-property-tab="space"
                class={activeTab() === "space" ? "space-y-6" : "hidden"}
              >
              {/* 3a. Capacity & Beds */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <Users class="w-4 h-4 text-primary" /> Capacity &amp; Beds
                </h2>

                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Bedrooms *</span>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      required
                      class="input input-bordered input-sm w-full"
                      value={bedrooms()}
                      onInput={(e) => {
                        setBedrooms(Number(e.currentTarget.value));
                        markDirty();
                      }}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Bathrooms *</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={20}
                      required
                      class="input input-bordered input-sm w-full"
                      value={bathrooms()}
                      onInput={(e) => {
                        setBathrooms(Number(e.currentTarget.value));
                        markDirty();
                      }}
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
                    setBedConfigurations(next);
                    markDirty();
                  }}
                />
              </section>

              {/* 4. Amenities */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-3">
                <h2 class="font-bold text-base">Amenities</h2>
                <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                  <For each={AMENITY_OPTIONS}>
                    {(amenity) => {
                      const active = () => selectedAmenities().includes(amenity.id);
                      return (
                        <button
                          type="button"
                          class={`btn btn-xs justify-start gap-1.5 ${
                            active() ? "btn-primary" : "btn-outline"
                          }`}
                          onClick={() => toggleAmenity(amenity.id)}
                        >
                          <CheckCircle2 class="w-3.5 h-3.5 shrink-0" />
                          <span class="truncate">{amenity.label}</span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </section>

              {/* 5. Vacation Experiences */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-3">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <Compass class="w-4 h-4 text-primary" /> Vacation Experiences (Up to{" "}
                  {MAX_VACATION_EXPERIENCES})
                </h2>
                <VacationExperiencePicker
                  catalog={experienceCatalog()}
                  selected={selectedExperiences()}
                  onChange={(next) => {
                    setSelectedExperiences(next);
                    markDirty();
                  }}
                  maxSelections={MAX_VACATION_EXPERIENCES}
                  suggestions={suggestedExperiences()}
                  suggestionsHeading={locationSuggestionHeading()}
                  applySuggestionsLabel="Select Top Suggestions"
                />
              </section>
              </div>

              {/* TAB 3: PRICING & FEES */}
              <div
                data-property-tab="pricing"
                class={activeTab() === "pricing" ? "space-y-6" : "hidden"}
              >
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <DollarSign class="w-4 h-4 text-primary" /> Nightly Rate &amp; Fees (USD)
                </h2>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div class="form-control">
                    <div class="flex items-center justify-between gap-1 mb-1">
                      <label
                        for="edit-base-nightly-rate"
                        class="label-text text-xs font-semibold flex items-center gap-1"
                      >
                        <DollarSign class="w-3.5 h-3.5" /> Base Nightly Rate (USD) *
                      </label>
                      <BaseRateAiButton
                        loading={baseRateAiState().loading}
                        isHostPlus={isHostPlus()}
                        onClick={(el) => void handleGetAiBasePriceForEdit(el)}
                      />
                    </div>
                    <Show
                      when={baseRateAiState().pendingProposedRateCents}
                      fallback={
                        <input
                          id="edit-base-nightly-rate"
                          type="number"
                          min={1}
                          step="0.01"
                          required
                          class="input input-bordered input-sm w-full"
                          value={nightlyRateDollars()}
                          onInput={(e) => {
                            setNightlyRateDollars(e.currentTarget.value);
                            markDirty();
                          }}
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
                            markDirty();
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
                    <label for="edit-cleaning-fee" class="label-text text-xs font-semibold mb-1">
                      Cleaning Fee (USD)
                    </label>
                    <Show
                      when={typeof baseRateAiState().pendingCleaningFeeCents === "number"}
                      fallback={
                        <input
                          id="edit-cleaning-fee"
                          type="number"
                          min={0}
                          step="0.01"
                          class="input input-bordered input-sm w-full"
                          value={cleaningFeeDollars()}
                          onInput={(e) => {
                            setCleaningFeeDollars(e.currentTarget.value);
                            markDirty();
                          }}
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
                          markDirty();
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
                    <label
                      for="edit-security-deposit"
                      class="label-text text-xs font-semibold mb-1"
                    >
                      Security Deposit (USD)
                    </label>
                    <Show
                      when={typeof baseRateAiState().pendingSecurityDepositCents === "number"}
                      fallback={
                        <input
                          id="edit-security-deposit"
                          type="number"
                          min={0}
                          step="0.01"
                          class="input input-bordered input-sm w-full"
                          value={securityDepositDollars()}
                          onInput={(e) => {
                            setSecurityDepositDollars(e.currentTarget.value);
                            markDirty();
                          }}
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
                          markDirty();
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
                  returnTo={`/properties/edit/${params.id}`}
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
                    markDirty();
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
                    if (est.recommendedMinRateCents) {
                      setAiMinRateDollars(String(Math.round(est.recommendedMinRateCents / 100)));
                    }
                    setWeekendRateDollars(
                      String(Math.round(est.recommendedWeekendNightlyRateCents / 100))
                    );
                    markDirty();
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
                    setPricingStrategy(next);
                    markDirty();
                  }}
                  baseRateDollars={nightlyRateDollars()}
                  onBaseRateDollarsChange={(next) => {
                    setNightlyRateDollars(next);
                    markDirty();
                  }}
                  weekendRateDollars={weekendRateDollars()}
                  onWeekendRateDollarsChange={(next) => {
                    setWeekendRateDollars(next);
                    markDirty();
                  }}
                  weekendDays={weekendDays()}
                  onWeekendDaysChange={(next) => {
                    setWeekendDays(next);
                    markDirty();
                  }}
                  weeklyDiscountPercent={weeklyDiscountPercent()}
                  onWeeklyDiscountPercentChange={(next) => {
                    setWeeklyDiscountPercent(next);
                    markDirty();
                  }}
                  monthlyDiscountPercent={monthlyDiscountPercent()}
                  onMonthlyDiscountPercentChange={(next) => {
                    setMonthlyDiscountPercent(next);
                    markDirty();
                  }}
                  minNights={minNights()}
                  onMinNightsChange={(next) => {
                    setMinNights(next);
                    markDirty();
                  }}
                  maxNights={maxNights()}
                  onMaxNightsChange={(next) => {
                    setMaxNights(next);
                    markDirty();
                  }}
                  aiSuggestedRateCents={aiSuggestedRateCents()}
                  onAiSuggestedRateCentsChange={(next) => {
                    setAiSuggestedRateCents(next);
                    markDirty();
                  }}
                  aiPriceAdjustmentType={aiPriceAdjustmentType()}
                  onAiPriceAdjustmentTypeChange={(next) => {
                    setAiPriceAdjustmentType(next);
                    markDirty();
                  }}
                  aiPriceAdjustmentValue={aiPriceAdjustmentValue()}
                  onAiPriceAdjustmentValueChange={(next) => {
                    setAiPriceAdjustmentValue(next);
                    markDirty();
                  }}
                  aiMinRateDollars={aiMinRateDollars()}
                  onAiMinRateDollarsChange={(next) => {
                    setAiMinRateDollars(next);
                    markDirty();
                  }}
                  aiMaxRateDollars={aiMaxRateDollars()}
                  onAiMaxRateDollarsChange={(next) => {
                    setAiMaxRateDollars(next);
                    markDirty();
                  }}
                  aiPricingRationale={aiPricingRationale()}
                  onAiPricingRationaleChange={setAiPricingRationale}
                  aiPricingProfile={aiPricingProfile()}
                  onAiPricingProfileChange={(next) => {
                    setAiPricingProfile(next);
                    markDirty();
                  }}
                  onRunAiPricingAgent={runAiPricingAgentForEdit}
                  onRunAiSeasonPrice={runAiSeasonPriceForEdit}
                  rateOverrides={rateOverrides()}
                  onAddOverride={handleAddLiveOverride}
                  onRemoveOverride={handleRemoveLiveOverride}
                  addingOverride={addingOverride()}
                  defaultStrategy={hostDefaultPricing()}
                  hasCustomDefault={hasCustomDefaultPricing()}
                  onApplyDefault={applyDefaultPricingToProperty}
                  onAiRecommend={handleAiRecommendStrategy}
                  aiLoading={aiPricingLoading()}
                  isHostPlus={isHostPlus()}
                  aiTip={aiPricingTip()}
                  returnTo={`/properties/edit/${params.id}`}
                />
              </section>
              </div>

              {/* TAB 4: AVAILABILITY CALENDAR */}
              <div
                data-property-tab="calendar"
                class={activeTab() === "calendar" ? "space-y-6" : "hidden"}
              >
                <Show when={params.id}>
                  {(propId) => (
                    <HostCalendarPanel
                      embedded={true}
                      properties={[
                        {
                          id: propId(),
                          title: title() || "Property",
                          city: city(),
                          stateProvince: stateProvince(),
                          status: propertyStatus(),
                        },
                      ]}
                      initialPropertyId={propId()}
                    />
                  )}
                </Show>
              </div>

              {/* TAB 5: POLICIES & SYNC */}
              <div
                data-property-tab="policies"
                class={activeTab() === "policies" ? "space-y-6" : "hidden"}
              >
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <h2 class="font-bold text-base">Cancellation Policy</h2>
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Guest Cancellation Rule</span>
                  <select
                    class="select select-bordered select-sm w-full max-w-xs"
                    value={cancellationPolicy()}
                    onChange={(e) => {
                      setCancellationPolicy(
                        e.currentTarget.value as "FLEXIBLE" | "MODERATE" | "STRICT"
                      );
                      markDirty();
                    }}
                  >
                    <For each={CANCELLATION_POLICY_TIERS}>
                      {(tier) => <option value={tier}>{tier}</option>}
                    </For>
                  </select>
                  <Show when={cancellationPolicySettings()}>
                    {(settings) => (
                      <span class="text-xs opacity-70 mt-1">
                        {describeCancellationPolicy(
                          cancellationPolicy(),
                          settings()[cancellationPolicy()]
                        )}
                      </span>
                    )}
                  </Show>
                </label>
              </section>

              {/* Property Management Mode (VMP vs OwnerRez) */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-3">
                <div>
                  <h2 class="font-bold text-base">Property Management Mode (VMP vs. OwnerRez)</h2>
                  <p class="text-xs opacity-70 mt-0.5">
                    Choose whether VMP built-in tools or OwnerRez manage this property&apos;s
                    operations. Manage OAuth linking &amp; VMP iCal export in{" "}
                    <a href="/dashboard?tab=integrations" class="link link-primary">
                      Host Dashboard → PMS &amp; OwnerRez
                    </a>
                    .
                  </p>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setManagementMode("VMP");
                      markDirty();
                    }}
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
                    onClick={() => {
                      setManagementMode("OWNERREZ");
                      markDirty();
                    }}
                    class={`text-left rounded-box border p-3 transition cursor-pointer ${
                      managementMode() === "OWNERREZ"
                        ? "border-secondary bg-secondary/10 ring-1 ring-secondary"
                        : "border-base-300 hover:border-secondary/40"
                    }`}
                  >
                    <div class="font-semibold text-xs">OwnerRez Property Management</div>
                    <div class="text-[11px] opacity-75 mt-0.5">
                      Guests book &amp; pay on VMP while OwnerRez handles PMS ops; VMP pauses
                      conflicting auto-messages &amp; AI rate refreshes.
                    </div>
                  </button>
                </div>
                <Show when={managementMode() === "OWNERREZ"}>
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">
                      OwnerRez iCal Import URL
                    </span>
                    <input
                      type="text"
                      placeholder="https://app.ownerrez.com/feeds/ical/..."
                      class="input input-bordered input-sm w-full"
                      value={ownerrezIcalUrl()}
                      onInput={(e) => {
                        setOwnerrezIcalUrl(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>
                </Show>
              </section>

              {/* 6. External Calendar Sync */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-3">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <RefreshCw class="w-4 h-4 text-primary" /> External Calendar Sync (Optional)
                </h2>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Airbnb iCal URL (.ics)</span>
                    <input
                      type="text"
                      placeholder="https://www.airbnb.com/calendar/ical/..."
                      class="input input-bordered input-sm w-full"
                      value={airbnbIcalUrl()}
                      onInput={(e) => {
                        setAirbnbIcalUrl(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Vrbo iCal URL (.ics)</span>
                    <input
                      type="text"
                      placeholder="https://www.vrbo.com/icalendar/..."
                      class="input input-bordered input-sm w-full"
                      value={vrboIcalUrl()}
                      onInput={(e) => {
                        setVrboIcalUrl(e.currentTarget.value);
                        markDirty();
                      }}
                    />
                  </label>
                </div>
              </section>

              {/* Remove / Archive Property (3-Year Retention) */}
              <Show when={propertyStatus() !== "ARCHIVED"}>
                <section class="card bg-base-100 border border-error/30 shadow-sm p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 class="font-bold text-sm text-error flex items-center gap-1.5">
                        <Trash2 class="w-4 h-4" /> Remove Property Listing
                      </h2>
                      <p class="text-xs opacity-75 mt-0.5">
                        Removing a property takes it offline immediately and archives it for{" "}
                        <strong>3 years</strong> before permanent automatic deletion.
                      </p>
                    </div>
                    <Show when={!confirmRemove()}>
                      <button
                        type="button"
                        class="btn btn-error btn-outline btn-xs gap-1"
                        onClick={() => setConfirmRemove(true)}
                      >
                        <Trash2 class="w-3.5 h-3.5" /> Remove Property
                      </button>
                    </Show>
                  </div>

                  <Show when={confirmRemove()}>
                    <div class="p-3 rounded-box bg-error/5 border border-error/30 flex flex-wrap items-center justify-between gap-3">
                      <span class="text-xs">
                        Are you sure? The property will be archived for 3 years and then permanently
                        deleted.
                      </span>
                      <div class="flex items-center gap-2">
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs"
                          onClick={() => setConfirmRemove(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          class="btn btn-error btn-xs gap-1"
                          disabled={removing()}
                          onClick={() => void handleRemoveProperty()}
                        >
                          <ActionLabel
                            pending={removing()}
                            idle="Confirm Remove & Archive"
                            pendingText="Removing..."
                            doneText="Removed!"
                            idleIcon={<Trash2 class="w-3 h-3" />}
                          />
                        </button>
                      </div>
                    </div>
                  </Show>
                </section>
              </Show>
              </div>

              {/* TAB 5: PROPERTY PHOTOS */}
              <div
                data-property-tab="photos"
                class={activeTab() === "photos" ? "space-y-6" : "hidden"}
              >
              {/* Photo Gallery Manager (saves immediately on upload / cover / delete) */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="font-bold text-base flex items-center gap-2">
                      <ImagePlus class="w-4 h-4 text-primary" /> Property Photos ({photos().length})
                    </h2>
                    <p class="text-xs opacity-75">
                      Upload new photos, choose your cover image, or remove old photos. Changes here
                      apply immediately.
                    </p>
                  </div>
                  <label class={`btn btn-xs gap-1.5 cursor-pointer ${actionFb.isDone("uploadPhotos") ? "btn-success" : "btn-primary"}`}>
                    <ActionLabel
                      pending={uploadingPhoto()}
                      done={actionFb.isDone("uploadPhotos")}
                      idle="Upload Photos"
                      pendingText="Uploading..."
                      doneText="Uploaded!"
                      idleIcon={<ImagePlus class="w-3.5 h-3.5" />}
                    />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      multiple
                      class="hidden"
                      disabled={uploadingPhoto()}
                      onChange={(e) => {
                        void handleUploadNewPhotos(e.currentTarget.files);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
                </div>

                <Show when={photoFeedback()}>
                  {(msg) => (
                    <div
                      class={`alert py-2 px-3 text-xs ${
                        msg().type === "success" ? "alert-success" : "alert-error"
                      }`}
                    >
                      <span>{msg().text}</span>
                    </div>
                  )}
                </Show>

                <Show
                  when={photos().length > 0}
                  fallback={
                    <div class="rounded-box bg-base-200/70 border border-base-300 p-6 text-center text-xs opacity-75">
                      No photos uploaded yet. Use <strong>Upload Photos</strong> above to add listing
                      images.
                    </div>
                  }
                >
                  <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <For each={photos()}>
                      {(photo, idx) => (
                        <div class="card bg-base-100 border border-base-300 overflow-hidden">
                          <figure class="h-36 bg-base-200 relative">
                            <img
                              src={photo.storageUrl}
                              alt={photo.caption ?? title()}
                              class="w-full h-full object-cover"
                            />
                            <Show when={photo.isCover}>
                              <span class="badge badge-primary badge-xs gap-1 absolute top-2 left-2 shadow">
                                <Star class="w-2.5 h-2.5 fill-current" /> Cover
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
                                disabled={idx() === 0 || busyPhotoId() === photo.id}
                                aria-label={`Move photo ${idx() + 1} earlier`}
                                onClick={() => void handleMoveDefaultPhoto(idx(), -1)}
                              >
                                <ChevronLeft class="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs px-1"
                                disabled={idx() === photos().length - 1 || busyPhotoId() === photo.id}
                                aria-label={`Move photo ${idx() + 1} later`}
                                onClick={() => void handleMoveDefaultPhoto(idx(), 1)}
                              >
                                <ChevronRight class="w-3.5 h-3.5" />
                              </button>
                              <Show
                                when={!photo.isCover}
                                fallback={<span class="text-[11px] font-semibold opacity-70 pl-1">Cover</span>}
                              >
                                <button
                                  type="button"
                                  class="btn btn-ghost btn-xs gap-1"
                                  disabled={busyPhotoId() === photo.id}
                                  onClick={() => void handleSetCoverPhoto(photo.id)}
                                >
                                  <Star class="w-3 h-3" /> Set Cover
                                </button>
                              </Show>
                            </div>
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs text-error gap-1"
                              disabled={busyPhotoId() === photo.id}
                              onClick={() => void handleDeletePhoto(photo.id)}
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

              <Show when={params.id}>
                {(propId) => (
                  <SeasonalPhotosManager
                    propertyId={propId()}
                    photos={photos()}
                    seasons={photoSeasons()}
                    getIdToken={getIdToken}
                    onSeasonsChange={setPhotoSeasons}
                  />
                )}
              </Show>
              </div>

              <Show when={errorMsg()}>
                <div class="alert alert-error text-sm" role="alert" aria-live="assertive">
                  <span>{errorMsg()}</span>
                </div>
              </Show>

              {/* Save & Tab Navigation Footer */}
              <div class="card bg-base-100 border border-base-300 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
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
                  <span
                    role="status"
                    aria-live="polite"
                    class={`text-xs font-semibold inline-flex items-center gap-1.5 ml-1 ${
                      saveStatus() === "saved"
                        ? "text-success"
                        : saveStatus() === "saving"
                        ? "text-info"
                        : "text-warning"
                    }`}
                  >
                    <Show when={saveStatus() === "saved"}>
                      <CheckCircle2 class="w-4 h-4" /> Saved
                    </Show>
                    <Show when={saveStatus() === "saving"}>
                      <span class="loading loading-spinner loading-xs" /> Saving changes...
                    </Show>
                    <Show when={saveStatus() === "unsaved"}>Not saved yet</Show>
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <a href="/dashboard" class="btn btn-ghost btn-sm">
                    Back to Dashboard
                  </a>
                  <button
                    type="submit"
                    class={`btn btn-sm gap-1.5 ${actionFb.isDone("save") ? "btn-success" : "btn-primary"}`}
                    disabled={saving()}
                  >
                    <ActionLabel
                      pending={saving()}
                      done={actionFb.isDone("save")}
                      idle="Save Property Changes"
                      pendingText="Saving..."
                      doneText="Saved!"
                    />
                  </button>
                </div>
              </div>
            </form>
          </Show>
        </Show>
      </Show>
    </main>
  );
}
