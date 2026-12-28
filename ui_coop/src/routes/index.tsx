import { getApiBaseUrl } from "~/lib/api-config";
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
  MapPin,
  Star,
} from "@lucide/solid";
import VacationExperienceCarousel from "~/components/experiences/VacationExperienceCarousel";
import AdSlot from "~/components/ads/AdSlot";
import PropertyCard, { type PropertySummary } from "~/components/properties/PropertyCard";
import DateRangePickerPopover from "~/components/forms/DateRangePickerPopover";
import { useAuth } from "~/lib/auth-context";

const fetchFeaturedListings = query(async (): Promise<PropertySummary[]> => {
  const res = await fetch(
    `${getApiBaseUrl()}/api/properties/search?limit=8&includeExternal=false`
  );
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
      <Title>Vacation Marketplace | Lower-Fee Short-Term Rentals &amp; Direct Host Stays</Title>
      <Meta
        name="description"
        content="Book verified short-term vacation rentals with 0% host commission and lower guest fees than Airbnb and Vrbo. Works seamlessly with OwnerRez and PriceLabs."
      />
      <script
        type="application/ld+json"
        innerHTML={JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              name: "Vacation Marketplace",
              url: "https://vacationsmarketplace.com",
            },
            {
              "@type": "WebSite",
              name: "Vacation Marketplace",
              url: "https://vacationsmarketplace.com",
              potentialAction: {
                "@type": "SearchAction",
                target: "https://vacationsmarketplace.com/search?city={search_term_string}",
                "query-input": "required name=search_term_string",
              },
            },
          ],
        })}
      />

      {/* =================================================================== */}
      {/* 1. HERO SECTION & DESTINATION SEARCH BAR                            */}
      {/* =================================================================== */}
      <section class="relative isolate z-20 overflow-x-clip border-b border-base-300 bg-[linear-gradient(135deg,oklch(96.5%_0.018_205),oklch(98%_0.012_95)_55%,oklch(95%_0.055_168))]">
        <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
          <div class="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl" />
        </div>
        <div class="relative mx-auto max-w-7xl px-4 py-10 sm:py-14">
          <div class="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
            <div class="max-w-2xl space-y-4">
              <span class="badge badge-primary badge-outline font-medium">
                0% Host Commission · Lower Guest Fees Than Airbnb &amp; Vrbo
              </span>
              <h1 class="vacation-heading text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
                Better vacations. Lower fees. Direct with verified hosts.
              </h1>
              <p class="max-w-xl text-base leading-relaxed opacity-75 sm:text-lg">
                We charge hosts 0% commission and keep guest service fees low—so hosts keep 100% of
                their nightly rate and you pay less than on major OTAs. Works seamlessly with
                OwnerRez, PriceLabs, and the tools hosts already use.
              </p>
              <div class="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-sm font-medium">
                <span class="inline-flex items-center gap-2">
                  <ShieldCheck class="h-4 w-4 text-primary" /> 0% host commission
                </span>
                <span class="inline-flex items-center gap-2">
                  <CalendarCheck2 class="h-4 w-4 text-primary" /> Works with OwnerRez &amp; PriceLabs
                </span>
                <span class="inline-flex items-center gap-2">
                  <Star class="h-4 w-4 fill-amber-400 text-amber-500" /> ID-verified hosts
                </span>
              </div>
            </div>

            <div class="relative mx-auto h-[22rem] w-full max-w-[40rem] sm:h-[28rem] lg:h-[31rem]">
              <div
                class="absolute inset-x-6 inset-y-3 overflow-hidden rounded-[2rem] shadow-2xl ring-1 ring-base-content/10"
              >
                <img
                  src="https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1400&q=85"
                  alt="Modern vacation home with a pool and mountain views"
                  class="h-full w-full object-cover"
                />
                <div
                  class="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/10"
                />
                <div class="absolute bottom-6 right-6 text-right text-white sm:bottom-8 sm:right-8">
                  <p class="max-w-xs text-2xl font-bold leading-tight drop-shadow sm:text-3xl">
                    Better vacations. Lower fees.
                  </p>
                  <p class="mt-1 max-w-xs text-xs font-medium text-white/90 drop-shadow sm:text-sm">
                    0% host fee — hosts keep 100% of their rate so you pay less.
                  </p>
                </div>
                <p class="absolute bottom-28 right-6 z-20 inline-flex items-center gap-1.5 text-sm font-medium text-white drop-shadow-lg sm:right-8">
                  <MapPin class="h-4 w-4" /> Coast to Coast
                </p>
              </div>

              <div
                class="card absolute right-0 top-0 flex-row items-center gap-3 border border-base-300 bg-base-100 p-3 shadow-xl sm:right-1 sm:p-4"
              >
                <span class="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <ShieldCheck class="h-5 w-5" />
                </span>
                <span>
                  <span class="block text-sm font-bold">Book with confidence</span>
                  <span class="block text-xs opacity-70">Real, verified hosts</span>
                </span>
              </div>

              <div
                class="card absolute bottom-12 left-0 z-10 w-52 overflow-hidden border border-base-300 bg-base-100 p-2 shadow-xl sm:left-1 sm:w-56"
              >
                <img
                  src="https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=500&q=80"
                  alt="Cozy cabin tucked among evergreen trees"
                  class="h-20 w-full rounded-xl object-cover sm:h-24"
                  loading="lazy"
                />
                <span class="px-1 pt-1 text-xs font-semibold sm:text-sm">
                  Find your quiet place
                </span>
              </div>

              <div
                class="absolute right-2 top-24 hidden rounded-full border border-base-300 bg-base-100/95 px-4 py-2 text-sm font-semibold shadow-lg sm:flex sm:items-center sm:gap-2"
              >
                <Star class="h-4 w-4 fill-amber-400 text-amber-500" />
                Your next favorite view
              </div>
            </div>
          </div>

          {/* Search Bar Card */}
          <form
            onSubmit={handleHeroSearch}
            class="card relative z-30 mt-8 border border-base-300 bg-base-100 p-4 shadow-xl sm:p-5"
          >
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <label class="form-control lg:col-span-2">
                <span class="label-text text-xs font-bold uppercase opacity-70 mb-1">
                  Where to?
                </span>
                <input
                  type="text"
                  placeholder="Address, City, State (e.g. Sedona, AZ)"
                  class="input input-bordered w-full"
                  value={city()}
                  onInput={(e) => setCity(e.currentTarget.value)}
                />
              </label>

              <DateRangePickerPopover
                checkIn={checkIn()}
                checkOut={checkOut()}
                onChange={(nextIn, nextOut) => {
                  setCheckIn(nextIn);
                  setCheckOut(nextOut);
                }}
                class="sm:col-span-2"
              />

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
        {/* 2. PERSONALIZED VACATION EXPERIENCES CAROUSEL                     */}
        {/* ================================================================= */}
        <VacationExperienceCarousel />

        {/* ================================================================= */}
        {/* 2B. SPONSORED ADS (USER-PAID AD MANAGER FIRST, THEN GOOGLE ADS)   */}
        {/* ================================================================= */}
        <AdSlot placement="HOME_HERO" maxAds={5} />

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
                      Are you a property owner? Be the first to list your space on Vacation Marketplace.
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
        {/* 4. WHY BOOK & HOST ON VACATION MARKET PLACE                       */}
        {/* ================================================================= */}
        <section class="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4">
          <div class="vacation-feature-card card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <Sparkles class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">Lower, Transparent Fees</h3>
            <p class="text-sm opacity-75">
              Hosts pay 0% commission and guests pay a fraction of major OTA service fees—with
              every tax and fee shown clearly upfront before checkout.
            </p>
          </div>

          <div class="vacation-feature-card card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <CalendarCheck2 class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">Works With OwnerRez &amp; PriceLabs</h3>
            <p class="text-sm opacity-75">
              Keep your existing PMS and dynamic pricing stack—sync calendars, rates, and bookings
              seamlessly, or use our optional starter tools if you don&apos;t have a PMS.
            </p>
          </div>

          <div class="vacation-feature-card card bg-base-100 border border-base-300 p-6 space-y-2">
            <div class="p-2.5 rounded-lg bg-primary/10 text-primary w-fit">
              <ShieldCheck class="w-5 h-5" />
            </div>
            <h3 class="font-bold text-base">Verified Hosts &amp; Fair Policies</h3>
            <p class="text-sm opacity-75">
              Every host and guest verifies email and phone, dates lock atomically to prevent
              double-bookings, and cancellation rules stay clear and fair.
            </p>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 5. HOST & AD-FREE PREMIUM CALLOUT BANNERS                         */}
        {/* ================================================================= */}
        <section class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="card bg-[linear-gradient(135deg,oklch(96.5%_0.018_205),oklch(94%_0.055_168))] border border-secondary/30 p-6 flex flex-col justify-between space-y-4">
            <div class="space-y-2">
              <span class="badge badge-neutral badge-sm gap-1">
                <Building2 class="w-3 h-3" /> For Property Owners · 0% Host Fee
              </span>
              <h3 class="text-xl font-bold">
                Add a low-fee booking channel without replacing your PMS
              </h3>
              <p class="text-sm opacity-80">
                Keep 100% of your nightly rate with direct Stripe payouts. Connect{" "}
                <strong>OwnerRez</strong> and <strong>PriceLabs</strong> so your existing tools stay
                in charge—or use our free built-in starter tools if you manage a single home.
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <a href="/properties/new" class="btn btn-neutral btn-sm">
                List Your Property
              </a>
              <a href="/dashboard?tab=integrations" class="btn btn-outline btn-sm">
                Connect OwnerRez &amp; PriceLabs
              </a>
            </div>
          </div>

          <Show when={!user()?.hasAdFree}>
            <div class="card bg-[linear-gradient(135deg,oklch(94%_0.06_82),oklch(95%_0.055_40))] border border-accent/30 p-6 flex flex-col justify-between space-y-4">
              <div class="space-y-2">
                <span class="badge badge-primary badge-sm gap-1">
                  <Crown class="w-3 h-3" /> Ad-Free Browsing
                </span>
                <h3 class="text-xl font-bold">Browse 100% ad-free across every device</h3>
                <p class="text-sm opacity-80">
                  Add our standalone Ad-Free Browsing subscription to remove all promoted banners
                  and 3rd-party advertisements platform-wide.
                </p>
              </div>
              <div>
                <a href="/account/subscription?plan=ad_free" class="btn btn-primary btn-sm">
                  Go Ad-Free
                </a>
              </div>
            </div>
          </Show>
        </section>
      </div>
    </main>
  );
}