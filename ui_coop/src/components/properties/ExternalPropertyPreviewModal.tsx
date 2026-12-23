import { For, Show, createEffect, createSignal } from "solid-js";
import {
  X,
  MapPin,
  Users,
  BedDouble,
  Bath,
  CheckCircle2,
  ExternalLink,
} from "@lucide/solid";
import { getSourceLabel, type PropertySummary } from "./PropertyCard";

export default function ExternalPropertyPreviewModal(props: {
  property: PropertySummary | null;
  onClose: () => void;
}) {
  const [activePhotoIndex, setActivePhotoIndex] = createSignal(0);

  createEffect(
    () => props.property?.id,
    () => {
      setActivePhotoIndex(0);
    }
  );

  createEffect(
    () => Boolean(props.property),
    (isOpen) => {
      if (!isOpen || typeof window === "undefined") return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") props.onClose();
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  );

  const gallery = () => {
    const prop = props.property;
    if (!prop) return [];
    if (prop.photos && prop.photos.length > 0) return prop.photos;
    return prop.coverPhotoUrl ? [prop.coverPhotoUrl] : [];
  };

  return (
    <Show when={props.property}>
      {(prop) => {
        const providerName = () => getSourceLabel(prop().source);
        const nightlyDollars = () => Math.round(prop().baseNightlyRateCents / 100);
        const cleaningDollars = () => Math.round(prop().cleaningFeeCents / 100);
        const activePhoto = () => gallery()[activePhotoIndex()] ?? gallery()[0] ?? null;

        return (
          <div
            class="modal modal-open z-50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="external-preview-title"
          >
            <div class="modal-box max-w-3xl p-0 overflow-hidden bg-base-100 border border-base-300">
              {/* Top Image Gallery */}
              <div class="relative bg-base-200 h-64 sm:h-80 overflow-hidden">
                <Show
                  when={activePhoto()}
                  fallback={
                    <div class="w-full h-full flex items-center justify-center text-sm opacity-60">
                      No photo available
                    </div>
                  }
                >
                  {(url) => (
                    <img
                      src={url()}
                      alt={prop().title}
                      class="w-full h-full object-cover"
                    />
                  )}
                </Show>

                <div class="absolute top-3 left-3 flex items-center gap-2">
                  <span
                    class={`badge ${prop().source === "AIRBNB" ? "badge-secondary" : "badge-info"} font-semibold shadow`}
                  >
                    {providerName()} Partner Listing
                  </span>
                  <span class="badge badge-primary badge-outline bg-base-100/90 capitalize shadow">
                    {prop().propertyType.replace("_", " ")}
                  </span>
                </div>

                <button
                  type="button"
                  aria-label="Close preview"
                  class="btn btn-circle btn-sm bg-base-100/90 hover:bg-base-100 border-base-300 absolute top-3 right-3 shadow"
                  onClick={() => props.onClose()}
                >
                  <X class="w-4 h-4" />
                </button>
              </div>

              <Show when={gallery().length > 1}>
                <div class="flex gap-2 px-6 pt-3 overflow-x-auto">
                  <For each={gallery()}>
                    {(photoUrl, idx) => (
                      <button
                        type="button"
                        onClick={() => setActivePhotoIndex(idx())}
                        class={`h-14 w-20 rounded-lg overflow-hidden border-2 shrink-0 transition ${
                          activePhotoIndex() === idx()
                            ? "border-primary"
                            : "border-transparent opacity-70 hover:opacity-100"
                        }`}
                      >
                        <img
                          src={photoUrl}
                          alt={`${prop().title} photo ${idx() + 1}`}
                          class="w-full h-full object-cover"
                        />
                      </button>
                    )}
                  </For>
                </div>
              </Show>

              {/* Details & Outbound CTA */}
              <div class="p-6 space-y-5">
                <div class="space-y-1">
                  <h2 id="external-preview-title" class="text-2xl font-bold leading-snug">
                    {prop().title}
                  </h2>
                  <p class="text-sm opacity-75 flex items-center gap-1.5">
                    <MapPin class="w-4 h-4 text-primary shrink-0" />
                    {prop().city}, {prop().stateProvince}
                    <Show when={prop().distanceMiles !== null}>
                      <span class="opacity-70">· {prop().distanceMiles} mi away</span>
                    </Show>
                  </p>
                </div>

                <div class="flex flex-wrap gap-5 py-3 border-y border-base-200 text-sm font-medium">
                  <span class="flex items-center gap-1.5">
                    <Users class="w-4 h-4 text-primary" /> Up to {prop().maxGuests} guests
                  </span>
                  <span class="flex items-center gap-1.5">
                    <BedDouble class="w-4 h-4 text-primary" /> {prop().bedrooms} bedrooms ·{" "}
                    {prop().beds} beds
                  </span>
                  <span class="flex items-center gap-1.5">
                    <Bath class="w-4 h-4 text-primary" /> {prop().bathrooms} baths
                  </span>
                </div>

                <Show when={prop().description}>
                  {(desc) => (
                    <p class="text-sm leading-relaxed opacity-85 whitespace-pre-line">{desc()}</p>
                  )}
                </Show>

                <Show when={prop().amenities.length > 0}>
                  <div class="space-y-2">
                    <h3 class="text-sm font-bold">Amenities</h3>
                    <div class="flex flex-wrap gap-2">
                      <For each={prop().amenities}>
                        {(amenity) => (
                          <span class="badge badge-outline badge-sm gap-1 capitalize py-2.5">
                            <CheckCircle2 class="w-3.5 h-3.5 text-success" />
                            {amenity.replace("_", " ")}
                          </span>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>

                <div class="rounded-box bg-base-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div class="space-y-0.5">
                    <Show
                      when={prop().baseNightlyRateCents > 0}
                      fallback={
                        <p class="text-sm font-semibold">
                          Check live nightly rates on {providerName()}
                        </p>
                      }
                    >
                      <p class="text-xl font-bold">
                        ${nightlyDollars()}
                        <span class="text-sm font-normal opacity-75"> / night</span>
                      </p>
                      <Show when={prop().cleaningFeeCents > 0}>
                        <p class="text-xs opacity-70">
                          +${cleaningDollars()} estimated cleaning fee
                        </p>
                      </Show>
                    </Show>
                    <p class="text-xs opacity-70">
                      Hosted via {providerName()}. Final availability and checkout are completed on{" "}
                      {providerName()}.
                    </p>
                  </div>

                  <div class="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onClick={() => props.onClose()}
                    >
                      Close
                    </button>
                    <Show when={prop().externalUrl}>
                      {(externalUrl) => (
                        <a
                          href={externalUrl()}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="btn btn-primary btn-sm gap-1.5"
                        >
                          Book on {providerName()} <ExternalLink class="w-4 h-4" />
                        </a>
                      )}
                    </Show>
                  </div>
                </div>
              </div>
            </div>

            <div class="modal-backdrop" onClick={() => props.onClose()} />
          </div>
        );
      }}
    </Show>
  );
}
