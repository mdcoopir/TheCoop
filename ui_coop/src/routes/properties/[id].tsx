import { For, Show, createMemo, createSignal } from "solid-js";
import { useParams, useNavigate, query } from "@solidjs/router";
import StripePaymentForm from "~/components/checkout/StripePaymentForm";
import { Title, Meta } from "@solidjs/meta";
import { MapPin, Users, BedDouble, Bath, CheckCircle2, ArrowLeft } from "@lucide/solid";
import BookingCalendar, {
  type CalendarBlockRange,
  type RateOverrideRange,
} from "~/components/properties/BookingCalendar";
import AdSlot from "~/components/ads/AdSlot";
import { useAuth } from "~/lib/auth-context";

interface PropertyPhoto {
  id: string;
  storageUrl: string;
  caption: string | null;
  displayOrder: number;
  isCover: boolean;
}

interface PropertyDetailResponse {
  property: {
    id: string;
    landlordId: string;
    title: string;
    description: string;
    propertyType: string;
    city: string;
    stateProvince: string;
    countryCode: string;
    lat: number;
    lng: number;
    maxGuests: number;
    bedrooms: number;
    beds: number;
    bathrooms: string;
    baseNightlyRateCents: number;
    cleaningFeeCents: number;
    securityDepositCents: number;
    amenities: string[];
    status: string;
  };
  photos: PropertyPhoto[];
  calendar: {
    blockedRanges: CalendarBlockRange[];
    rateOverrides: RateOverrideRange[];
  };
}

export default function PropertyDetailPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { getIdToken } = useAuth();

  const [notFound, setNotFound] = createSignal(false);

  const fetchPropertyDetail = query(async (id: string): Promise<PropertyDetailResponse | null> => {
    setNotFound(false);
    const res = await fetch(`${import.meta.env.VITE_API_URL}/api/properties/${id}`);
    if (!res.ok) {
      setNotFound(true);
      return null;
    }
    return res.json();
  }, "property-detail");

  const data = createMemo(() => {
    if (!params.id) {
      setNotFound(true);
      return null;
    }
    return fetchPropertyDetail(params.id);
  });

  const [checkoutState, setCheckoutState] = createSignal<{
    bookingId: string;
    clientSecret: string;
    totalAmountCents: number;
  } | null>(null);
  const [checkoutError, setCheckoutError] = createSignal<string | null>(null);

  const handleBookingCreated = async (bookingId: string, totalAmountCents: number) => {
    setCheckoutError(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/checkout/booking`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId }),
      });

      const payload = await res.json();
      if (!res.ok || typeof payload.clientSecret !== "string") {
        setCheckoutError(payload.error || "Failed to initialize Stripe payment.");
        return;
      }

      setCheckoutState({
        bookingId,
        clientSecret: payload.clientSecret,
        totalAmountCents,
      });
    } catch {
      setCheckoutError("Network error while preparing payment.");
    }
  };

  return (
    <main class="max-w-6xl mx-auto px-4 py-6">
      <div class="mb-4">
        <a href="/search" class="btn btn-ghost btn-sm gap-1.5">
          <ArrowLeft class="w-4 h-4" /> Back to search
        </a>
      </div>

      <Show
        when={!notFound()}
        fallback={
          <div class="card bg-base-200 p-10 text-center space-y-2">
            <Title>Property Not Found | The Coop</Title>
            <h1 class="text-xl font-bold">Property Not Found</h1>
            <p class="text-sm opacity-75">
              This listing may have been paused or removed by the host.
            </p>
            <div class="pt-2">
              <a href="/search" class="btn btn-primary btn-sm">
                Browse Available Stays
              </a>
            </div>
          </div>
        }
      >
        <Show
          when={data()}
          fallback={<div class="skeleton h-96 w-full rounded-box" />}
        >
          {(detail) => {
            const prop = () => detail().property;
            const coverPhoto = () => detail().photos[0];
            const secondaryPhotos = () => detail().photos.slice(1, 5);

            return (
              <div class="space-y-6">
                <Title>{prop().title} | The Coop</Title>
                <Meta name="description" content={prop().description.slice(0, 155)} />

                <div class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="badge badge-primary badge-outline capitalize">
                      {prop().propertyType.replace("_", " ")}
                    </span>
                    <span class="text-sm opacity-75 flex items-center gap-1">
                      <MapPin class="w-4 h-4" />
                      {prop().city}, {prop().stateProvince}, {prop().countryCode}
                    </span>
                  </div>
                  <h1 class="text-2xl sm:text-3xl font-bold">{prop().title}</h1>
                </div>

                {/* Photo Gallery Grid */}
                <div class="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-box overflow-hidden bg-base-200">
                  <div class="md:col-span-2 h-72 sm:h-96">
                    <Show
                      when={coverPhoto()}
                      fallback={
                        <div class="w-full h-full flex items-center justify-center opacity-50">
                          No photos available
                        </div>
                      }
                    >
                      {(photo) => (
                        <img
                          src={photo().storageUrl}
                          alt={photo().caption ?? prop().title}
                          class="w-full h-full object-cover"
                        />
                      )}
                    </Show>
                  </div>

                  <Show when={secondaryPhotos().length > 0}>
                    <div class="md:col-span-2 grid grid-cols-2 gap-3 h-72 sm:h-96">
                      <For each={secondaryPhotos()}>
                        {(photo) => (
                          <img
                            src={photo.storageUrl}
                            alt={photo.caption ?? prop().title}
                            class="w-full h-full object-cover"
                          />
                        )}
                      </For>
                    </div>
                  </Show>
                </div>

                {/* Two-Column Content + Sticky Booking Sidebar */}
                <div class="grid grid-cols-1 lg:grid-cols-3 gap-8 pt-2">
                  <div class="lg:col-span-2 space-y-6">
                    <div class="flex flex-wrap gap-6 py-4 border-y border-base-300 text-sm font-medium">
                      <span class="flex items-center gap-2">
                        <Users class="w-4 h-4 text-primary" /> Up to {prop().maxGuests} guests
                      </span>
                      <span class="flex items-center gap-2">
                        <BedDouble class="w-4 h-4 text-primary" /> {prop().bedrooms} bedrooms ·{" "}
                        {prop().beds} beds
                      </span>
                      <span class="flex items-center gap-2">
                        <Bath class="w-4 h-4 text-primary" /> {prop().bathrooms} baths
                      </span>
                    </div>

                    <section class="space-y-2">
                      <h2 class="text-lg font-bold">About this space</h2>
                      <p class="text-sm leading-relaxed whitespace-pre-line opacity-90">
                        {prop().description}
                      </p>
                    </section>

                    <Show when={prop().amenities.length > 0}>
                      <section class="space-y-3 pt-4 border-t border-base-300">
                        <h2 class="text-lg font-bold">What this place offers</h2>
                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <For each={prop().amenities}>
                            {(amenity) => (
                              <div class="flex items-center gap-2 text-sm capitalize">
                                <CheckCircle2 class="w-4 h-4 text-success shrink-0" />
                                <span>{amenity.replace("_", " ")}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>
                  </div>

                  <aside class="space-y-4">
                    <div class="sticky top-6 space-y-4">
                      <BookingCalendar
                        propertyId={prop().id}
                        baseNightlyRateCents={prop().baseNightlyRateCents}
                        cleaningFeeCents={prop().cleaningFeeCents}
                        securityDepositCents={prop().securityDepositCents}
                        maxGuests={prop().maxGuests}
                        blockedRanges={detail().calendar.blockedRanges}
                        rateOverrides={detail().calendar.rateOverrides}
                        onBookingCreated={handleBookingCreated}
                      />

                      <Show when={checkoutError()}>
                        <div class="alert alert-error text-xs">
                          <span>{checkoutError()}</span>
                        </div>
                      </Show>

                      <Show when={checkoutState()}>
                        {(session) => (
                          <div class="card bg-base-200 border border-primary p-4 space-y-3">
                            <div class="flex items-center justify-between">
                              <span class="badge badge-warning badge-sm">Dates Locked</span>
                              <span class="text-xs opacity-70">
                                Booking #{session().bookingId.slice(0, 8)}
                              </span>
                            </div>
                            <StripePaymentForm
                              clientSecret={session().clientSecret}
                              amountCents={session().totalAmountCents}
                              submitLabel={`Confirm & Pay $${(session().totalAmountCents / 100).toFixed(2)}`}
                              returnUrl={`${window.location.origin}/trips`}
                              onSuccess={() => navigate("/trips")}
                            />
                          </div>
                        )}
                      </Show>

                      <AdSlot placement="LISTING_SIDEBAR" />
                    </div>
                  </aside>
                </div>
              </div>
            );
          }}
        </Show>
      </Show>
    </main>
  );
}