import { For, Show, createMemo, createSignal } from "solid-js";
import { useSearchParams, query } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { Search, SlidersHorizontal, RotateCcw } from "@lucide/solid";
import PropertyCard, { type PropertySummary } from "~/components/properties/PropertyCard";
import AdSlot from "~/components/ads/AdSlot";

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

interface SearchQueryInput {
  city: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  maxPriceDollars: string;
  amenities: string[];
}

const fetchSearchResults = query(async (params: SearchQueryInput): Promise<PropertySummary[]> => {
  const qs = new URLSearchParams();
  if (params.city.trim()) qs.set("city", params.city.trim());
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

  const res = await fetch(`${import.meta.env.VITE_API_URL}/api/properties/search?${qs.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: PropertySummary[] };
  return data.results ?? [];
}, "property-search");

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [city, setCity] = createSignal(typeof searchParams.city === "string" ? searchParams.city : "");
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

  const activeFilters = (): SearchQueryInput => ({
    city: typeof searchParams.city === "string" ? searchParams.city : "",
    checkIn: typeof searchParams.checkIn === "string" ? searchParams.checkIn : "",
    checkOut: typeof searchParams.checkOut === "string" ? searchParams.checkOut : "",
    guests: typeof searchParams.guests === "string" ? searchParams.guests : "",
    maxPriceDollars: typeof searchParams.maxPrice === "string" ? searchParams.maxPrice : "",
    amenities:
      typeof searchParams.amenities === "string" && searchParams.amenities.length > 0
        ? searchParams.amenities.split(",")
        : [],
  });

  // Solid 2.0: async createMemo automatically re-fetches when activeFilters() changes
  const results = createMemo(() => fetchSearchResults(activeFilters()));

  const toggleAmenity = (id: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const applySearch = (e: Event) => {
    e.preventDefault();
    setSearchParams({
      city: city().trim() || undefined,
      checkIn: checkIn() && checkOut() ? checkIn() : undefined,
      checkOut: checkIn() && checkOut() ? checkOut() : undefined,
      guests: Number(guests()) > 1 ? guests() : undefined,
      maxPrice: maxPriceDollars() ? maxPriceDollars() : undefined,
      amenities: selectedAmenities().length > 0 ? selectedAmenities().join(",") : undefined,
    });
  };

  const resetFilters = () => {
    setCity("");
    setCheckIn("");
    setCheckOut("");
    setGuests("1");
    setMaxPriceDollars("");
    setSelectedAmenities([]);
    setSearchParams({
      city: undefined,
      checkIn: undefined,
      checkOut: undefined,
      guests: undefined,
      maxPrice: undefined,
      amenities: undefined,
    });
  };

  return (
    <main class="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <Title>Explore Stays | The Coop</Title>

      {/* Top Filter Bar */}
      <form
        onSubmit={applySearch}
        class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-4"
      >
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <label class="form-control lg:col-span-2">
            <span class="label-text text-xs font-semibold mb-1">Destination City</span>
            <input
              type="text"
              placeholder="e.g. Sedona, Scottsdale..."
              class="input input-bordered input-sm w-full"
              value={city()}
              onInput={(e) => setCity(e.currentTarget.value)}
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Check-In</span>
            <input
              type="date"
              class="input input-bordered input-sm w-full"
              value={checkIn()}
              onInput={(e) => setCheckIn(e.currentTarget.value)}
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Check-Out</span>
            <input
              type="date"
              class="input input-bordered input-sm w-full"
              value={checkOut()}
              onInput={(e) => setCheckOut(e.currentTarget.value)}
            />
          </label>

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

      <AdSlot placement="SEARCH_TOP" />

      <Show
        when={results()}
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
        {(list) => (
          <>
            <div class="flex items-center justify-between">
              <h1 class="text-xl font-bold">
                {list().length} stay{list().length === 1 ? "" : "s"} available
              </h1>
            </div>

            <Show
              when={list().length > 0}
              fallback={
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
              }
            >
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                <For each={list()}>
                  {(property) => <PropertyCard property={property} />}
                </For>
              </div>
            </Show>
          </>
        )}
      </Show>
    </main>
  );
}