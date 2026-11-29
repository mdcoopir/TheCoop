import { For, Show, createMemo, createSignal } from "solid-js";
import { useNavigate, query } from "@solidjs/router";
import { Title, Meta } from "@solidjs/meta";
import {
  Search,
  ShieldCheck,
  CalendarCheck2,
  Sparkles,
  Crown,
  ArrowRight,
  Building2,
} from "@lucide/solid";
import AdSlot from "~/components/ads/AdSlot";
import PropertyCard, { type PropertySummary } from "~/components/properties/PropertyCard";
import { useAuth } from "~/lib/auth-context";

const fetchFeaturedListings = query(async (): Promise<PropertySummary[]> => {
  const res = await fetch(`${import.meta.env.VITE_API_URL}/api/properties/search?limit=8`);
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: PropertySummary[] };
  return data.results ?? [];
}, "featured-listings");

export default function HomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Destination Search Form State
  const [city, setCity] = createSignal("");
  const [checkIn, setCheckIn] = createSignal("");
  const [checkOut, setCheckOut] = createSignal("");
  const [guests, setGuests] = createSignal("2");

  // Solid 2.0 async createMemo resolves featured listings on SSR & client
  const featured = createMemo(() => fetchFeaturedListings());

  const handleHeroSearch = (e: Event) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (city().trim()) qs.set("city", city().trim());
    if (checkIn() && checkOut()) {
      qs.set("checkIn", checkIn());
      qs.set("checkOut", checkOut());
    }
    if (Number(guests()) > 1) {
      qs.set("guests", guests());
    }

    const queryString = qs.toString();
    navigate(queryString ? `/search?${queryString}` : "/search");
  };

  return (
    <main class="pb-16">
      <Title>The Coop | Verified Short-Term Rentals & Direct Host Stays</Title>
      <Meta
        name="description"
        content="Discover verified short-term vacation rentals, cabins, and homes with instant calendar locking, secure Stripe checkout, and 24/7 AI trip assistance."
      />

      {/* =================================================================== */}
      {/* 1. HERO SECTION & DESTINATION SEARCH BAR                            */}
      {/* =================================================================== */}
      <section class="bg-linear-to-br from-base-200 via-base-100 to-base-200 border-b border-base-300">
        <div class="max-w-6xl mx-auto px-4 py-12 sm:py-16 space-y-8">
          <div class="max-w-2xl space-y-3">
            <span class="badge badge-primary badge-outline font-medium">
              Verified Hosts & Instant Calendar Locks
            </span>
            <h1 class="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              Find your next stay, backed by real-time availability.
            </h1>
            <p class="text-base opacity-75">
              Book directly with ID-verified hosts, get instant price breakdowns with zero hidden
              surprises, or ask our AI assistant to plan your trip.
            </p>
          </div>

          {/* Search Bar Card */}
          <form
            onSubmit={handleHeroSearch}
            class="card bg-base-100 border border-base-300 shadow-lg p-4 sm:p-5"
          >
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <label class="form-control lg:col-span-2">
                <span class="label-text text-xs font-bold uppercase opacity-70 mb-1">
                  Where to?
                </span>
                <input
                  type="text"
                  placeholder="City (e.g. Sedona, Scottsdale, Flagstaff)"
                  class="input input-bordered w-full"
                  value={city()}
                  onInput={(e) => setCity(e.currentTarget.value)}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-bold uppercase opacity-70 mb-1">
                  Check-In
                </span>
                <input
                  type="date"
                  class="input input-bordered w-full"
                  value={checkIn()}
                  onInput={(e) => setCheckIn(e.currentTarget.value)}
                />
              </label>

              <label class="form-control">
                <span class="label-text text-xs font-bold uppercase opacity-70 mb-1">
                  Check-Out
                </span>
                <input
                  type="date"
                  class="input input-bordered w-full"
                  value={checkOut()}
                  onInput={(e) => setCheckOut(e.currentTarget.value)}
                />
              </label>

              <div class="flex gap-2">
                <label class="form-control w-24 shrink-0">
                  <span class="label-text text-xs font-bold uppercase opacity-70 mb-1">
                    Guests
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    class="input input-bordered w-full"
                    value={guests()}
                    onInput={(e) => setGuests(e.currentTarget.value)}
                  />
                </label>

                <button type="submit" class="btn btn-primary flex-1 self-end gap-1.5">
                  <Search class="w-4 h-4" /> Search
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      <div class="max-w-7xl mx-auto px-4 space-y-12 pt-6">
        {/* ================================================================= */}
        {/* 2. TIER-AWARE HOME HERO AD SLOT (Suppressed for PREMIUM users)    */}
        {/* ================================================================= */}
        <AdSlot placement="HOME_HERO" />

        {/* ================================================================= */}
        {/* 3. FEATURED LISTINGS GRID                                         */}
        {/* ================================================================= */}
        <section class="space-y-5">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 class="text-2xl font-bold">Featured Stays</h2>
              <p class="text-sm opacity-70">
                Handpicked active rentals ready for instant booking.
              </p>
            </div>
            <a href="/search" class="btn btn-ghost btn-sm gap-1 text-primary">
              Explore all listings <ArrowRight class="w-4 h-4" />
            </a>
          </div>

          <Show
            when={featured()}
            fallback={
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <For each={[1, 2, 3, 4]}>
                  {() => <div class="skeleton h-80 w-full rounded-box" />}
                </For>
              </div>
            }
          >
            {(listings) => (
              <Show
                when={listings().length > 0}
                fallback={
                  <div class="card bg-base-200 p-10 text-center space-y-3">
                    <h3 class="font-bold text-lg">No active listings published yet</h3>
                    <p class="text-sm opacity-75">
                      Are you a property owner? Be the first to list your space on The Coop.
                    </p>
                    <div>
                      <a href="/properties/new" class="btn btn-primary btn-sm">
                        Create First Listing
                      </a>
                    </div>
                  </div>
                }
              >
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  <For each={listings()}>
                    {(property) => <PropertyCard property={property} />}
                  </For>
                </div>
              </Show>
            )}
          </Show>
        </section>

        {/* ================================================================= */}
        {/* 4. WHY BOOK & HOST ON THE COOP                                    */}
        {/* ================================================================= */}
        <section class="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4">
          <div class="card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <ShieldCheck class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">SMS & Email Verified Community</h3>
            <p class="text-sm opacity-75">
              Every host and guest verifies both their email and mobile number before booking or
              listing a property.
            </p>
          </div>

          <div class="card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <CalendarCheck2 class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">Zero Double-Booking Guarantee</h3>
            <p class="text-sm opacity-75">
              Dates lock atomically at checkout with database-enforced exclusivity, eliminating
              calendar conflicts.
            </p>
          </div>

          <div class="card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <Sparkles class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">24/7 AI Trip & Host Assistant</h3>
            <p class="text-sm opacity-75">
              Search stays, check policies, or manage landlord calendar blocks conversationally in
              real time.
            </p>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 5. HOST & AD-FREE PREMIUM CALLOUT BANNERS                         */}
        {/* ================================================================= */}
        <section class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="card bg-base-200 border border-base-300 p-6 flex flex-col justify-between space-y-4">
            <div class="space-y-2">
              <span class="badge badge-neutral badge-sm gap-1">
                <Building2 class="w-3 h-3" /> For Property Owners
              </span>
              <h3 class="text-xl font-bold">Earn on your schedule with automated payouts</h3>
              <p class="text-sm opacity-80">
                Set seasonal rates, block personal dates anytime, and receive direct payouts via
                Stripe Connect.
              </p>
            </div>
            <div>
              <a href="/dashboard" class="btn btn-neutral btn-sm">
                Open Host Dashboard
              </a>
            </div>
          </div>

          <Show when={user()?.tier !== "PREMIUM"}>
            <div class="card bg-primary/10 border border-primary/30 p-6 flex flex-col justify-between space-y-4">
              <div class="space-y-2">
                <span class="badge badge-primary badge-sm gap-1">
                  <Crown class="w-3 h-3" /> Coop Premium
                </span>
                <h3 class="text-xl font-bold">Browse 100% ad-free across every device</h3>
                <p class="text-sm opacity-80">
                  Upgrade to a Premium membership to remove all promoted banners and 3rd-party
                  advertisements platform-wide.
                </p>
              </div>
              <div>
                <a href="/account/subscription" class="btn btn-primary btn-sm">
                  Upgrade to Premium
                </a>
              </div>
            </div>
          </Show>
        </section>
      </div>
    </main>
  );
}