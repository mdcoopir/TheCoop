import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  Briefcase,
  Calendar,
  MapPin,
  Users,
  Star,
  XCircle,
  MessageSquarePlus,
  ExternalLink,
  CheckCircle2,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

interface TenantBooking {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  addressLine1: string | null;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  totalAmountCents: number;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  coverPhotoUrl: string | null;
  review: {
    id: string;
    rating: number;
    comment: string | null;
  } | null;
}

export default function TenantTripsPage() {
  const { user, firebaseUser, loading, getIdToken } = useAuth();

  const [bookingsList, setBookingsList] = createSignal<TenantBooking[]>([]);
  const [fetching, setFetching] = createSignal(true);
  const [cancellingId, setCancellingId] = createSignal<string | null>(null);

  // Inline Review Composer State
  const [activeReviewBookingId, setActiveReviewBookingId] = createSignal<string | null>(null);
  const [ratingInput, setRatingInput] = createSignal(5);
  const [commentInput, setCommentInput] = createSignal("");
  const [submittingReview, setSubmittingReview] = createSignal(false);

  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadTrips = async () => {
    setFetching(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/bookings/mine`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { bookings?: TenantBooking[] };
        setBookingsList(data.bookings ?? []);
      }
    } finally {
      setFetching(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser) {
        void loadTrips();
      } else {
        setFetching(false);
      }
    }
  );

  const todayIso = () => new Date().toISOString().slice(0, 10);

  const upcomingTrips = createMemo(() =>
    bookingsList().filter(
      (b) =>
        (b.status === "CONFIRMED" || b.status === "PENDING_PAYMENT") &&
        b.checkOut > todayIso()
    )
  );

  const pastTrips = createMemo(() =>
    bookingsList().filter(
      (b) =>
        b.status === "COMPLETED" ||
        b.status === "CANCELLED" ||
        ((b.status === "CONFIRMED" || b.status === "PENDING_PAYMENT") &&
          b.checkOut <= todayIso())
    )
  );

  const handleCancelTrip = async (bookingId: string) => {
    setCancellingId(bookingId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/bookings/${bookingId}/cancel`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        setFeedback({ type: "error", text: errData.error || "Unable to cancel booking." });
        return;
      }

      setBookingsList((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: "CANCELLED" } : b))
      );
      setFeedback({
        type: "success",
        text: "Reservation cancelled and calendar dates released.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error cancelling reservation." });
    } finally {
      setCancellingId(null);
    }
  };

  const openReviewForm = (bookingId: string) => {
    setActiveReviewBookingId(bookingId);
    setRatingInput(5);
    setCommentInput("");
    setFeedback(null);
  };

  const handleSubmitReview = async (e: Event, bookingId: string) => {
    e.preventDefault();
    setSubmittingReview(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/bookings/${bookingId}/review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            rating: ratingInput(),
            comment: commentInput().trim() || undefined,
          }),
        }
      );

      const data = (await res.json()) as {
        review?: { id: string; rating: number; comment: string | null };
        error?: string;
      };

      if (!res.ok || !data.review) {
        setFeedback({ type: "error", text: data.error || "Failed to submit review." });
        return;
      }

      const savedReview = data.review;
      setBookingsList((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, status: "COMPLETED", review: savedReview } : b
        )
      );
      setActiveReviewBookingId(null);
      setFeedback({ type: "success", text: "Thank you! Your review has been published." });
    } catch {
      setFeedback({ type: "error", text: "Network error submitting review." });
    } finally {
      setSubmittingReview(false);
    }
  };

  const renderTripCard = (trip: TenantBooking, isPast: boolean) => {
    const canReview = () =>
      isPast && trip.status !== "CANCELLED" && trip.review === null;

    return (
      <div class="card card-side bg-base-100 border border-base-300 shadow-sm overflow-hidden flex-col sm:flex-row">
        <figure class="sm:w-52 h-44 sm:h-auto bg-base-200 shrink-0">
          <Show
            when={trip.coverPhotoUrl}
            fallback={
              <div class="w-full h-full flex items-center justify-center text-xs opacity-50">
                No photo
              </div>
            }
          >
            {(url) => (
              <img
                src={url()}
                alt={trip.propertyTitle}
                class="w-full h-full object-cover"
              />
            )}
          </Show>
        </figure>

        <div class="card-body p-4 sm:p-5 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 class="font-bold text-base">{trip.propertyTitle}</h3>
              <p class="text-xs opacity-75 flex items-center gap-1 mt-0.5">
                <MapPin class="w-3.5 h-3.5 shrink-0" />
                {trip.addressLine1 ? `${trip.addressLine1}, ` : ""}
                {trip.propertyCity}, {trip.propertyState}
              </p>
            </div>

            <span
              class={`badge badge-sm ${
                trip.status === "CONFIRMED"
                  ? "badge-success"
                  : trip.status === "COMPLETED"
                  ? "badge-primary"
                  : trip.status === "CANCELLED"
                  ? "badge-error"
                  : "badge-warning"
              }`}
            >
              {trip.status}
            </span>
          </div>

          <div class="flex flex-wrap gap-4 text-xs opacity-85">
            <span class="flex items-center gap-1.5">
              <Calendar class="w-3.5 h-3.5 text-primary" />
              <strong>Check-in:</strong> {trip.checkIn} → <strong>Check-out:</strong>{" "}
              {trip.checkOut}
            </span>
            <span class="flex items-center gap-1.5">
              <Users class="w-3.5 h-3.5 text-primary" /> {trip.guestCount} guest
              {trip.guestCount === 1 ? "" : "s"}
            </span>
            <span>
              <strong>Total:</strong> ${(trip.totalAmountCents / 100).toFixed(2)}
            </span>
          </div>

          {/* Existing Review Display */}
          <Show when={trip.review}>
            {(rev) => (
              <div class="p-3 rounded-lg bg-base-200 text-xs space-y-1">
                <div class="flex items-center gap-1 font-semibold text-amber-600">
                  <Star class="w-3.5 h-3.5 fill-current" /> Your Rating: {rev().rating} / 5
                </div>
                <Show when={rev().comment}>
                  <p class="opacity-85 italic">"{rev().comment}"</p>
                </Show>
              </div>
            )}
          </Show>

          {/* Inline Review Submission Form */}
          <Show when={activeReviewBookingId() === trip.id}>
            <form
              onSubmit={(e) => handleSubmitReview(e, trip.id)}
              class="p-3 rounded-box bg-base-200 border border-base-300 space-y-3"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold">Rate Your Stay</span>
                <div class="flex items-center gap-1">
                  <For each={[1, 2, 3, 4, 5]}>
                    {(star) => (
                      <button
                        type="button"
                        onClick={() => setRatingInput(star)}
                        class={`btn btn-xs btn-square ${
                          ratingInput() >= star ? "btn-warning" : "btn-ghost"
                        }`}
                        aria-label={`${star} stars`}
                      >
                        <Star class="w-3.5 h-3.5" />
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <textarea
                rows={2}
                placeholder="Share what you loved about the property and host..."
                class="textarea textarea-bordered textarea-xs w-full"
                value={commentInput()}
                onInput={(e) => setCommentInput(e.currentTarget.value)}
              />

              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={() => setActiveReviewBookingId(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class="btn btn-primary btn-xs"
                  disabled={submittingReview()}
                >
                  {submittingReview() ? "Submitting..." : "Publish Review"}
                </button>
              </div>
            </form>
          </Show>

          {/* Action Buttons */}
          <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-base-200">
            <a href={`/properties/${trip.propertyId}`} class="btn btn-ghost btn-xs gap-1">
              <ExternalLink class="w-3.5 h-3.5" /> View Listing
            </a>

            <Show
              when={
                !isPast &&
                (trip.status === "CONFIRMED" || trip.status === "PENDING_PAYMENT")
              }
            >
              <button
                type="button"
                class="btn btn-error btn-outline btn-xs gap-1"
                disabled={cancellingId() === trip.id}
                onClick={() => void handleCancelTrip(trip.id)}
              >
                <XCircle class="w-3.5 h-3.5" />
                {cancellingId() === trip.id ? "Cancelling..." : "Cancel Trip"}
              </button>
            </Show>

            <Show when={canReview() && activeReviewBookingId() !== trip.id}>
              <button
                type="button"
                class="btn btn-primary btn-xs gap-1"
                onClick={() => openReviewForm(trip.id)}
              >
                <MessageSquarePlus class="w-3.5 h-3.5" /> Leave Review
              </button>
            </Show>
          </div>
        </div>
      </div>
    );
  };

  return (
    <main class="max-w-5xl mx-auto px-4 py-6 space-y-6">
      <Title>My Trips & Reviews | The Coop</Title>

      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Briefcase class="w-6 h-6 text-primary" /> My Trips & Stays
          </h1>
          <p class="text-sm opacity-75">
            View check-in details for upcoming reservations and review past stays.
          </p>
        </div>

        <a href="/search" class="btn btn-primary btn-sm">
          Find Another Stay
        </a>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-80 w-full rounded-box" />}
      >
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to view your trips</p>
              <div>
                <a href="/login?redirect=/trips" class="btn btn-primary btn-sm">
                  Log In
                </a>
              </div>
            </div>
          }
        >
          <Show
            when={!fetching()}
            fallback={<div class="skeleton h-64 w-full rounded-box" />}
          >
            <div class="space-y-8">
              {/* UPCOMING RESERVATIONS */}
              <section class="space-y-3">
                <h2 class="text-lg font-bold">
                  Upcoming Reservations ({upcomingTrips().length})
                </h2>
                <Show
                  when={upcomingTrips().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      You have no upcoming trips scheduled.
                    </div>
                  }
                >
                  <div class="space-y-4">
                    <For each={upcomingTrips()}>
                      {(trip) => renderTripCard(trip, false)}
                    </For>
                  </div>
                </Show>
              </section>

              {/* PAST & COMPLETED STAYS */}
              <section class="space-y-3 pt-4 border-t border-base-300">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <CheckCircle2 class="w-5 h-5 text-primary" /> Past & Completed Stays (
                  {pastTrips().length})
                </h2>
                <Show
                  when={pastTrips().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      No past stays yet.
                    </div>
                  }
                >
                  <div class="space-y-4">
                    <For each={pastTrips()}>
                      {(trip) => renderTripCard(trip, true)}
                    </For>
                  </div>
                </Show>
              </section>
            </div>
          </Show>
        </Show>
      </Show>
    </main>
  );
}