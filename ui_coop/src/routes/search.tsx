import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { Title, Meta } from "@solidjs/meta";
import { Search, SlidersHorizontal, RotateCcw, ArrowUpDown, MapPin, Star } from "@lucide/solid";
import PropertyCard, { type PropertySummary } from "~/components/properties/PropertyCard";
import ExternalPropertyPreviewModal from "~/components/properties/ExternalPropertyPreviewModal";
import VacationExperienceCarousel from "~/components/experiences/VacationExperienceCarousel";
import AdSlot from "~/components/ads/AdSlot";
import DateRangePickerPopover from "~/components/forms/DateRangePickerPopover";
import {
  loadVacationExperiencesCatalog,
  type PublicVacationExperience,
} from "~/lib/vacation-experiences";
import { formatUsd, loadPlatformPricing } from "~/lib/platform-pricing";

const COMMON_AMENITIES = [
  { id: "wifi", label: "Fast Wi-Fi" },
  { id: "pool", label: "Pool" },
  { id: "ev_charger", label: "EV Charger" },
  { id: "kitchen", label: "Full Kitchen" },
  { id: "free_parking", label: "Free Parking" },
  { id: "pet_friendly", label: "Pet Friendly" },
  { id: "hot_tub", label: "Hot Tub" },
  { id: "ac", label: "Air Conditioning" },
] as const;

type SearchSortOrder =
  | "recommended"
  | "distance"
  | "price_asc"
  | "price_desc"
  | "guests_desc"
  | "bedrooms_desc";

const SORT_OPTIONS: Array<{ value: SearchSortOrder; label: string }> = [
  { value: "recommended", label: "Recommended" },
  { value: "distance", label: "Distance: Nearest first" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "guests_desc", label: "Most Guests" },
  { value: "bedrooms_desc", label: "Most Bedrooms" },
];

interface SearchQueryInput {
  city: string;
  state: string;
  experience: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  maxPriceDollars: string;
  amenities: string[];
  sort: string;
}

interface ResolvedSearchLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  radiusMiles: number;
  precision: "exact" | "fallback";
}

interface SearchApiResponse {
  results: PropertySummary[];
  appliedSort: SearchSortOrder;
  resolvedLocation: ResolvedSearchLocation | null;
  pendingSources: Array<"VRBO" | "AIRBNB">;
}

function formatPendingSources(pending: Array<"VRBO" | "AIRBNB">): string {
  const labels = pending.map((s) => (s === "VRBO" ? "Vrbo" : "Airbnb"));
  return labels.join(" & ");
}

const COUNTRY_SUFFIX_PATTERN = /^(us|usa|united states|united states of america)$/i;

function looksLikeExactAddressInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^\d{5}(?:-\d{4})?$/.test(trimmed)) return true;
  if (/^\d+[a-zA-Z]?\s+\S/.test(trimmed)) return true;

  const rawSegments = trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const segments =
    rawSegments.length >= 2 &&
    COUNTRY_SUFFIX_PATTERN.test(rawSegments[rawSegments.length - 1]!)
      ? rawSegments.slice(0, -1)
      : rawSegments;
  return segments.length >= 3;
}

function buildSearchQueryString(params: SearchQueryInput): string {
  const qs = new URLSearchParams();
  if (params.city.trim()) qs.set("city", params.city.trim());
  if (params.state.trim()) qs.set("state", params.state.trim());
  if (params.experience.trim()) qs.set("experience", params.experience.trim());
  if (params.checkIn && params.checkOut) {
    qs.set("checkIn", params.checkIn);
    qs.set("checkOut", params.checkOut);
  }
  if (params.guests) qs.set("guests", params.guests);
  if (params.maxPriceDollars) {
    qs.set("maxNightlyRateCents", String(Math.round(Number(params.maxPriceDollars) * 100)));
  }
  if (params.amenities.length > 0) {
    qs.set("amenities", params.amenities.join(","));
  }
  if (params.sort) {
    qs.set("sort", params.sort);
  }
  return qs.toString();
}

async function fetchSearchFallback(queryString: string, signal: AbortSignal): Promise<SearchApiResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/properties/search?${queryString}`, { signal });
  if (!res.ok) {
    return {
      results: [],
      appliedSort: "recommended",
      resolvedLocation: null,
      pendingSources: [],
    };
  }
  const data = (await res.json()) as {
    results?: PropertySummary[];
    appliedSort?: SearchSortOrder;
    resolvedLocation?: ResolvedSearchLocation | null;
  };
  return {
    results: data.results ?? [],
    appliedSort: data.appliedSort ?? "recommended",
    resolvedLocation: data.resolvedLocation ?? null,
    pendingSources: [],
  };
}

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const initialDestination = () => {
    const c = typeof searchParams.city === "string" ? searchParams.city.trim() : "";
    const s = typeof searchParams.state === "string" ? searchParams.state.trim() : "";
    if (c && s && !c.includes(",")) return `${c}, ${s}`;
    return c || s;
  };
  const [city, setCity] = createSignal(initialDestination());
  const [checkIn, setCheckIn] = createSignal(
    typeof searchParams.checkIn === "string" ? searchParams.checkIn : ""
  );
  const [checkOut, setCheckOut] = createSignal(
    typeof searchParams.checkOut === "string" ? searchParams.checkOut : ""
  );
  const [guests, setGuests] = createSignal(
    typeof searchParams.guests === "string" ? searchParams.guests : "1"
  );
  const [maxPriceDollars, setMaxPriceDollars] = createSignal(
    typeof searchParams.maxPrice === "string" ? searchParams.maxPrice : ""
  );
  const [selectedAmenities, setSelectedAmenities] = createSignal<string[]>(
    typeof searchParams.amenities === "string" && searchParams.amenities.length > 0
      ? searchParams.amenities.split(",")
      : []
  );
  const [previewProperty, setPreviewProperty] = createSignal<PropertySummary | null>(null);
  const [experienceCatalog, setExperienceCatalog] = createSignal<PublicVacationExperience[]>([]);
  const [featuredMonthlyPriceCents, setFeaturedMonthlyPriceCents] = createSignal(1900);

  // Keep Destination input synced when URL params change via ad clicks or links
  createEffect(
    () => initialDestination(),
    (dest) => {
      setCity(dest);
    }
  );

  createEffect(
    () => true,
    () => {
      void loadVacationExperiencesCatalog()
        .then(setExperienceCatalog)
        .catch(() => {
          // Ignore catalog load errors
        });
      void loadPlatformPricing()
        .then((pricing) => {
          if (pricing.featuredPropertyMonthlyPriceCents) {
            setFeaturedMonthlyPriceCents(pricing.featuredPropertyMonthlyPriceCents);
          }
        })
        .catch(() => {
          // Keep default launch price label
        });
    }
  );

  const activeExperienceSlug = () =>
    typeof searchParams.experience === "string" ? searchParams.experience.trim() : "";

  const activeAdLabel = () =>
    typeof searchParams.ad === "string" ? searchParams.ad.trim() : "";

  const activeExperienceName = () => {
    const slug = activeExperienceSlug();
    if (!slug) return "";
    return (
      experienceCatalog().find((e) => e.slug === slug)?.name ??
      slug.replace(/-/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
    );
  };

  const activeFilters = (): SearchQueryInput => ({
    city: typeof searchParams.city === "string" ? searchParams.city : "",
    state: typeof searchParams.state === "string" ? searchParams.state : "",
    experience: activeExperienceSlug(),
    checkIn: typeof searchParams.checkIn === "string" ? searchParams.checkIn : "",
    checkOut: typeof searchParams.checkOut === "string" ? searchParams.checkOut : "",
    guests: typeof searchParams.guests === "string" ? searchParams.guests : "",
    maxPriceDollars: typeof searchParams.maxPrice === "string" ? searchParams.maxPrice : "",
    amenities:
      typeof searchParams.amenities === "string" && searchParams.amenities.length > 0
        ? searchParams.amenities.split(",")
        : [],
    sort: typeof searchParams.sort === "string" ? searchParams.sort : "",
  });

  const [searchResponse, setSearchResponse] = createSignal<SearchApiResponse | null>(null);
  const [isUpdatingResults, setIsUpdatingResults] = createSignal(false);
  let activeSearchSeq = 0;
  let resultsAnchorRef: HTMLDivElement | undefined;

  const hasActiveSearchCriteria = () => {
    const f = activeFilters();
    return Boolean(
      f.city.trim() ||
        f.state.trim() ||
        f.experience.trim() ||
        (typeof searchParams.ad === "string" && searchParams.ad.trim()) ||
        (f.checkIn && f.checkOut) ||
        (f.guests && Number(f.guests) > 1) ||
        f.maxPriceDollars ||
        f.amenities.length > 0
    );
  };

  // Auto-scroll once per explicit search (or arrival from home page with search params) once results arrive
  let pendingAutoScroll = hasActiveSearchCriteria();

  const scrollToResults = () => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      resultsAnchorRef?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const maybeScrollToResults = (resultsCount: number) => {
    if (pendingAutoScroll && resultsCount > 0) {
      pendingAutoScroll = false;
      scrollToResults();
    }
  };

  createEffect(
    () => buildSearchQueryString(activeFilters()),
    (queryString) => {
      if (typeof window === "undefined") return;

      const seq = ++activeSearchSeq;
      const controller = new AbortController();
      let eventSource: EventSource | null = null;
      let receivedAnyEvent = false;
      setIsUpdatingResults(true);

      const runFallback = () => {
        void fetchSearchFallback(queryString, controller.signal)
          .then((payload) => {
            if (seq === activeSearchSeq) {
              setSearchResponse(payload);
              setIsUpdatingResults(false);
              maybeScrollToResults(payload.results.length);
            }
          })
          .catch(() => {
            if (seq === activeSearchSeq && !controller.signal.aborted) {
              setSearchResponse({
                results: [],
                appliedSort: "recommended",
                resolvedLocation: null,
                pendingSources: [],
              });
              setIsUpdatingResults(false);
            }
          });
      };

      if (typeof EventSource === "undefined") {
        runFallback();
        return () => controller.abort();
      }

      const streamUrl = `${getApiBaseUrl()}/api/properties/search/stream?${queryString}`;
      eventSource = new EventSource(streamUrl);

      eventSource.addEventListener("results", (event) => {
        if (seq !== activeSearchSeq) return;
        receivedAnyEvent = true;
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            results?: PropertySummary[];
            appliedSort?: SearchSortOrder;
            resolvedLocation?: ResolvedSearchLocation | null;
            pendingSources?: Array<"VRBO" | "AIRBNB">;
          };
          const nextResults = data.results ?? [];
          setSearchResponse({
            results: nextResults,
            appliedSort: data.appliedSort ?? "recommended",
            resolvedLocation: data.resolvedLocation ?? null,
            pendingSources: data.pendingSources ?? [],
          });
          setIsUpdatingResults(false);
          maybeScrollToResults(nextResults.length);
        } catch {
          // Ignore malformed event chunk
        }
      });

      eventSource.addEventListener("done", () => {
        if (seq !== activeSearchSeq) return;
        eventSource?.close();
        setIsUpdatingResults(false);
        setSearchResponse((prev) =>
          prev ? { ...prev, pendingSources: [] } : prev
        );
        if ((searchResponse()?.results.length ?? 0) === 0) {
          pendingAutoScroll = false;
        }
      });

      eventSource.addEventListener("error", () => {
        if (seq !== activeSearchSeq) return;
        eventSource?.close();
        if (!receivedAnyEvent) {
          runFallback();
        } else {
          setIsUpdatingResults(false);
          setSearchResponse((prev) =>
            prev ? { ...prev, pendingSources: [] } : prev
          );
        }
      });

      return () => {
        controller.abort();
        eventSource?.close();
      };
    }
  );

  const toggleAmenity = (id: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const applySearch = (e: Event) => {
    e.preventDefault();
    const nextDest = city().trim();
    const prevDest = (
      typeof searchParams.city === "string" ? searchParams.city : ""
    ).trim();
    const currentSort =
      typeof searchParams.sort === "string" ? searchParams.sort : undefined;

    let nextSort: string | undefined = currentSort;
    if (
      nextDest &&
      nextDest.toLowerCase() !== prevDest.toLowerCase() &&
      looksLikeExactAddressInput(nextDest)
    ) {
      nextSort = "distance";
    } else if (!nextDest && currentSort === "distance") {
      nextSort = undefined;
    }

    const prevQueryString = buildSearchQueryString(activeFilters());
    pendingAutoScroll = true;

    setSearchParams(
      {
        city: nextDest || undefined,
        state: undefined,
        ad: undefined,
        checkIn: checkIn() && checkOut() ? checkIn() : undefined,
        checkOut: checkIn() && checkOut() ? checkOut() : undefined,
        guests: Number(guests()) > 1 ? guests() : undefined,
        maxPrice: maxPriceDollars() ? maxPriceDollars() : undefined,
        amenities: selectedAmenities().length > 0 ? selectedAmenities().join(",") : undefined,
        sort: nextSort,
      },
      { scroll: false }
    );

    // If the user re-submitted the exact same query and results are already loaded, scroll right away
    const nextQueryString = buildSearchQueryString(activeFilters());
    if (nextQueryString === prevQueryString) {
      maybeScrollToResults(searchResponse()?.results.length ?? 0);
    }
  };

  const handleSortChange = (nextSort: string) => {
    setSearchParams(
      {
        sort: nextSort || undefined,
      },
      { scroll: false }
    );
  };

  const handleSelectExperience = (slug: string) => {
    pendingAutoScroll = true;
    setCity("");
    setSearchParams(
      {
        experience: slug,
        ad: undefined,
        city: undefined,
        state: undefined,
      },
      { scroll: false }
    );
  };

  const handleClearExperience = () => {
    setSearchParams(
      {
        experience: undefined,
      },
      { scroll: false }
    );
  };

  const handleClearAdFilter = () => {
    setCity("");
    setSelectedAmenities([]);
    setMaxPriceDollars("");
    setSearchParams(
      {
        ad: undefined,
        city: undefined,
        state: undefined,
        experience: undefined,
        amenities: undefined,
        maxPrice: undefined,
      },
      { scroll: false }
    );
  };

  const resetFilters = () => {
    setCity("");
    setCheckIn("");
    setCheckOut("");
    setGuests("1");
    setMaxPriceDollars("");
    setSelectedAmenities([]);
    setSearchParams(
      {
        city: undefined,
        state: undefined,
        experience: undefined,
        ad: undefined,
        checkIn: undefined,
        checkOut: undefined,
        guests: undefined,
        maxPrice: undefined,
        amenities: undefined,
        sort: undefined,
      },
      { scroll: false }
    );
  };

  const seoTitle = () => {
    const dest = [activeFilters().city.trim(), activeFilters().state.trim()]
      .filter(Boolean)
      .join(", ");
    const expName = activeExperienceName();
    if (dest && expName) return `${dest} ${expName} Vacation Rentals | Vacation Marketplace`;
    if (dest) return `${dest} Vacation Rentals — Lower-Fee Stays | Vacation Marketplace`;
    if (expName) return `${expName} Vacation Rentals | Vacation Marketplace`;
    return "Explore Stays — Lower-Fee Vacation Rentals | Vacation Marketplace";
  };

  const seoDescription = () => {
    const dest = [activeFilters().city.trim(), activeFilters().state.trim()]
      .filter(Boolean)
      .join(", ");
    const expName = activeExperienceName();
    if (dest) {
      return `Browse verified ${expName ? `${expName.toLowerCase()} ` : ""}vacation rentals in ${dest} with 0% host commission and lower guest fees than major OTAs.`;
    }
    return "Search verified short-term vacation rentals across the US with 0% host commission and lower guest service fees than Airbnb and Vrbo.";
  };

  return (
    <main class="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <Title>{seoTitle()}</Title>
      <Meta name="description" content={seoDescription()} />

      {/* Top Filter Bar */}
      <form
        onSubmit={applySearch}
        class="card relative z-20 bg-base-100 border border-base-300 shadow-sm p-4 space-y-4"
      >
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <label class="form-control lg:col-span-2">
            <span class="label-text text-xs font-semibold mb-1">
              Destination (Address, City, State)
            </span>
            <input
              type="text"
              placeholder="e.g. 7014 E Camelback Rd, Scottsdale, AZ or Sedona, AZ"
              class="input input-bordered input-sm w-full"
              value={city()}
              onInput={(e) => setCity(e.currentTarget.value)}
            />
          </label>

          <DateRangePickerPopover
            size="sm"
            checkIn={checkIn()}
            checkOut={checkOut()}
            onChange={(nextIn, nextOut) => {
              setCheckIn(nextIn);
              setCheckOut(nextOut);
            }}
            class="sm:col-span-2"
          />

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Guests & Max $/Night</span>
            <div class="flex gap-2">
              <input
                type="number"
                min={1}
                max={30}
                placeholder="Guests"
                class="input input-bordered input-sm w-20"
                value={guests()}
                onInput={(e) => setGuests(e.currentTarget.value)}
              />
              <input
                type="number"
                min={10}
                placeholder="Max $"
                class="input input-bordered input-sm flex-1"
                value={maxPriceDollars()}
                onInput={(e) => setMaxPriceDollars(e.currentTarget.value)}
              />
            </div>
          </label>

          <div class="flex gap-2">
            <button type="submit" class="btn btn-primary btn-sm flex-1 gap-1.5">
              <Search class="w-4 h-4" /> Search
            </button>
            <button
              type="button"
              title="Reset filters"
              class="btn btn-ghost btn-sm btn-square"
              onClick={resetFilters}
            >
              <RotateCcw class="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Amenity Filter Pills */}
        <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-base-200">
          <span class="text-xs font-semibold opacity-70 flex items-center gap-1 mr-1">
            <SlidersHorizontal class="w-3.5 h-3.5" /> Amenities:
          </span>
          <For each={COMMON_AMENITIES}>
            {(amenity) => {
              const active = () => selectedAmenities().includes(amenity.id);
              return (
                <button
                  type="button"
                  onClick={() => toggleAmenity(amenity.id)}
                  class={`badge badge-md cursor-pointer transition ${
                    active() ? "badge-primary" : "badge-outline hover:bg-base-200"
                  }`}
                >
                  {amenity.label}
                </button>
              );
            }}
          </For>
        </div>
      </form>

      <VacationExperienceCarousel
        activeExperienceSlug={activeExperienceSlug()}
        onSelectExperience={handleSelectExperience}
        onClearExperience={handleClearExperience}
      />

      <AdSlot placement="SEARCH_TOP" maxAds={5} />

      <div
        ref={(el) => {
          resultsAnchorRef = el;
        }}
        class="scroll-mt-20 space-y-6"
      >
      <Show
        when={searchResponse()}
        fallback={
          <div class="space-y-4">
            <div class="skeleton h-7 w-48" />
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              <For each={[1, 2, 3, 4]}>
                {() => <div class="skeleton h-80 w-full rounded-box" />}
              </For>
            </div>
          </div>
        }
      >
        {(payload) => {
          const list = () => payload().results;
          const featuredList = () =>
            list().filter((item) => Boolean(item.isFeatured) && (!item.source || item.source === "VMP"));
          const regularList = () =>
            list().filter((item) => !(Boolean(item.isFeatured) && (!item.source || item.source === "VMP")));
          const activeSort = () =>
            (typeof searchParams.sort === "string" && searchParams.sort) ||
            payload().appliedSort;
          const hasDestination = () =>
            Boolean(activeFilters().city.trim() || activeFilters().state.trim());

          return (
            <>
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-3">
                  <h1 class="text-xl font-bold">
                    {list().length} stay{list().length === 1 ? "" : "s"} available
                  </h1>
                  <Show when={activeExperienceSlug()}>
                    <button
                      type="button"
                      onClick={handleClearExperience}
                      class="badge badge-primary badge-md gap-1.5 cursor-pointer"
                      title="Remove vacation experience filter"
                    >
                      {activeExperienceName()} ✕
                    </button>
                  </Show>
                  <Show when={activeAdLabel()}>
                    <button
                      type="button"
                      onClick={handleClearAdFilter}
                      class="badge badge-secondary badge-md gap-1.5 cursor-pointer max-w-xs"
                      title="Remove advertisement filter"
                    >
                      <span class="truncate">Ad: {activeAdLabel()}</span> ✕
                    </button>
                  </Show>
                  <div class="flex items-center gap-1.5 text-xs">
                    <Show when={featuredList().length > 0}>
                      <span class="badge badge-warning badge-sm gap-1 font-semibold">
                        <Star class="w-3 h-3 fill-current" />
                        {featuredList().length} Featured
                      </span>
                    </Show>
                    <span class="badge badge-neutral badge-sm">
                      {list().filter((item) => !item.source || item.source === "VMP").length} VMP
                    </span>
                    <Show when={list().some((item) => item.source === "VRBO")}>
                      <span class="badge badge-info badge-sm">
                        {list().filter((item) => item.source === "VRBO").length} Vrbo
                      </span>
                    </Show>
                    <Show when={list().some((item) => item.source === "AIRBNB")}>
                      <span class="badge badge-secondary badge-sm">
                        {list().filter((item) => item.source === "AIRBNB").length} Airbnb
                      </span>
                    </Show>
                  </div>
                  <Show when={isUpdatingResults()}>
                    <span class="badge badge-ghost badge-sm gap-1.5 text-xs">
                      <span class="loading loading-spinner loading-xs" />
                      Updating stays...
                    </span>
                  </Show>
                  <Show when={!isUpdatingResults() && payload().pendingSources.length > 0}>
                    <span class="badge badge-ghost badge-sm gap-1.5 text-xs">
                      <span class="loading loading-spinner loading-xs" />
                      Loading {formatPendingSources(payload().pendingSources)}...
                    </span>
                  </Show>
                </div>

                <label class="flex items-center gap-2 text-xs font-medium">
                  <span class="inline-flex items-center gap-1 opacity-75 shrink-0">
                    <ArrowUpDown class="w-3.5 h-3.5" /> Sort by:
                  </span>
                  <select
                    aria-label="Sort search results"
                    class="select select-bordered select-sm"
                    value={activeSort()}
                    onChange={(e) => handleSortChange(e.currentTarget.value)}
                  >
                    <For each={SORT_OPTIONS}>
                      {(opt) => (
                        <option
                          value={opt.value}
                          disabled={opt.value === "distance" && !hasDestination()}
                        >
                          {opt.label}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
              </div>

              <Show when={payload().resolvedLocation}>
                {(loc) => (
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-200 px-4 py-2.5 text-xs">
                    <span class="inline-flex items-center gap-1.5">
                      <MapPin class="w-3.5 h-3.5 text-primary shrink-0" />
                      Showing stays within <strong>{loc().radiusMiles} miles</strong> of{" "}
                      <strong>{loc().formattedAddress}</strong>
                      <Show when={loc().precision === "fallback"}>
                        <span class="opacity-70">(area center)</span>
                      </Show>
                    </span>
                    <span class="opacity-70">
                      {activeSort() === "recommended"
                        ? "Ordered VMP → Vrbo → Airbnb"
                        : "VMP stays first, followed by Vrbo & Airbnb sorted together"}
                    </span>
                  </div>
                )}
              </Show>

              <div
                class={`transition-opacity duration-150 ${
                  isUpdatingResults() ? "opacity-60" : "opacity-100"
                }`}
              >
              <Show
                when={list().length > 0}
                fallback={
                  <Show
                    when={payload().pendingSources.length === 0}
                    fallback={
                      <div class="card bg-base-200 p-10 text-center space-y-2">
                        <div class="flex items-center justify-center gap-2 text-sm font-medium">
                          <span class="loading loading-spinner loading-sm" />
                          Checking {formatPendingSources(payload().pendingSources)} for matching stays...
                        </div>
                      </div>
                    }
                  >
                    <div class="card bg-base-200 p-10 text-center space-y-3">
                      <h2 class="font-bold text-lg">No matching properties found</h2>
                      <p class="text-sm opacity-75">
                        Try adjusting your dates, expanding your price limit, or clearing amenity filters.
                      </p>
                      <div>
                        <button type="button" class="btn btn-outline btn-sm" onClick={resetFilters}>
                          Clear All Filters
                        </button>
                      </div>
                    </div>
                  </Show>
                }
              >
                <Show
                  when={featuredList().length > 0}
                  fallback={
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                      <For each={list()}>
                        {(property) => (
                          <PropertyCard
                            property={property}
                            checkIn={checkIn()}
                            checkOut={checkOut()}
                            onSelectExternal={(selected) => setPreviewProperty(selected)}
                          />
                        )}
                      </For>
                    </div>
                  }
                >
                  <div class="space-y-8">
                    <section
                      aria-label="Featured properties"
                      class="rounded-2xl border border-amber-400/50 bg-amber-50/40 dark:bg-amber-950/15 p-4 sm:p-5 space-y-4"
                    >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                          <Star class="w-5 h-5 text-amber-500 fill-amber-400 shrink-0" />
                          <h2 class="text-lg font-bold">Featured Properties</h2>
                          <span class="badge badge-warning badge-sm font-semibold">
                            {featuredList().length}
                          </span>
                        </div>
                        <a
                          href="/dashboard"
                          class="text-xs font-medium link link-hover opacity-80"
                        >
                          Own a property? Feature it at the top for{" "}
                          {formatUsd(featuredMonthlyPriceCents()).replace(/\.00$/, "")}/mo →
                        </a>
                      </div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                        <For each={featuredList()}>
                          {(property) => (
                            <PropertyCard
                              property={property}
                              checkIn={checkIn()}
                              checkOut={checkOut()}
                              onSelectExternal={(selected) => setPreviewProperty(selected)}
                            />
                          )}
                        </For>
                      </div>
                    </section>

                    <Show when={regularList().length > 0}>
                      <section aria-label="All other stays" class="space-y-4">
                        <h2 class="text-lg font-bold">
                          More Stays ({regularList().length})
                        </h2>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                          <For each={regularList()}>
                            {(property) => (
                              <PropertyCard
                                property={property}
                                checkIn={checkIn()}
                                checkOut={checkOut()}
                                onSelectExternal={(selected) => setPreviewProperty(selected)}
                              />
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>
                  </div>
                </Show>
              </Show>
              </div>
            </>
          );
        }}
      </Show>
      </div>

      <ExternalPropertyPreviewModal
        property={previewProperty()}
        onClose={() => setPreviewProperty(null)}
      />
    </main>
  );
}