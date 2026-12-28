import { Show } from "solid-js";
import { MapPin, Users, BedDouble, Bath, ExternalLink, Star } from "@lucide/solid";

export type ListingSource = "VMP" | "VRBO" | "AIRBNB";

export interface PropertySummary {
  id: string;
  source?: ListingSource;
  externalUrl?: string | null;
  title: string;
  description?: string | null;
  propertyType: string;
  city: string;
  stateProvince: string;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: string | number;
  baseNightlyRateCents: number;
  cleaningFeeCents: number;
  amenities: string[];
  distanceMiles: number | null;
  coverPhotoUrl: string | null;
  photos?: string[];
  isFeatured?: boolean;
  featuredUntil?: string | null;
}

export function getSourceLabel(source?: ListingSource): string {
  if (source === "VRBO") return "Vrbo";
  if (source === "AIRBNB") return "Airbnb";
  return "VMP";
}

export default function PropertyCard(props: {
  property: PropertySummary;
  checkIn?: string;
  checkOut?: string;
  onSelectExternal?: (property: PropertySummary) => void;
}) {
  const source = () => props.property.source ?? "VMP";
  const isExternal = () => source() !== "VMP";
  const isFeatured = () => Boolean(props.property.isFeatured) && !isExternal();
  const nightlyDollars = () => Math.round(props.property.baseNightlyRateCents / 100);
  const stayNights = () => {
    const ci = props.checkIn?.trim();
    const co = props.checkOut?.trim();
    if (!ci || !co || !/^\d{4}-\d{2}-\d{2}$/.test(ci) || !/^\d{4}-\d{2}-\d{2}$/.test(co)) {
      return 0;
    }
    const diffMs = new Date(`${co}T00:00:00Z`).getTime() - new Date(`${ci}T00:00:00Z`).getTime();
    const nights = Math.round(diffMs / 86_400_000);
    return nights > 0 && nights <= 365 ? nights : 0;
  };
  const estStayTotalDollars = () => {
    const nights = stayNights();
    if (nights <= 0 || props.property.baseNightlyRateCents <= 0) return null;
    const totalCents =
      props.property.baseNightlyRateCents * nights + (props.property.cleaningFeeCents || 0);
    return Math.round(totalCents / 100);
  };

  const sourceBadgeClass = () => {
    if (source() === "VRBO") return "badge-info";
    if (source() === "AIRBNB") return "badge-secondary";
    return "badge-neutral";
  };

  const cardInner = () => (
    <>
      <figure class="relative h-52 bg-base-200 overflow-hidden">
        <Show
          when={props.property.coverPhotoUrl}
          fallback={
            <div class="w-full h-full flex items-center justify-center text-sm opacity-50">
              No photo uploaded
            </div>
          }
        >
          {(url) => (
            <img
              src={url()}
              alt={props.property.title}
              class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
            />
          )}
        </Show>
        <div class="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
          <Show when={isFeatured()}>
            <span class="badge badge-warning badge-sm font-semibold shadow gap-1">
              <Star class="w-3 h-3 fill-current" /> Featured
            </span>
          </Show>
          <span class="badge badge-primary badge-sm capitalize shadow">
            {props.property.propertyType.replace("_", " ")}
          </span>
        </div>
        <span class={`badge ${sourceBadgeClass()} badge-sm absolute top-3 right-3 font-semibold shadow`}>
          {getSourceLabel(source())}
        </span>
        <Show when={props.property.distanceMiles !== null}>
          <span class="badge badge-base-100 badge-sm absolute bottom-3 right-3 shadow">
            {props.property.distanceMiles} mi away
          </span>
        </Show>
      </figure>

      <div class="card-body p-4 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <h3 class="card-title text-base line-clamp-1">{props.property.title}</h3>
        </div>

        <p class="text-xs opacity-70 flex items-center gap-1">
          <MapPin class="w-3.5 h-3.5 shrink-0" />
          {props.property.city}, {props.property.stateProvince}
        </p>

        <div class="flex items-center gap-3 text-xs opacity-75 pt-1">
          <span class="flex items-center gap-1">
            <Users class="w-3.5 h-3.5" /> {props.property.maxGuests} guests
          </span>
          <span class="flex items-center gap-1">
            <BedDouble class="w-3.5 h-3.5" /> {props.property.bedrooms} bd · {props.property.beds} beds
          </span>
          <span class="flex items-center gap-1">
            <Bath class="w-3.5 h-3.5" /> {props.property.bathrooms} ba
          </span>
        </div>

        <div class="pt-2 border-t border-base-200 flex items-baseline justify-between gap-2">
          <div>
            <Show
              when={props.property.baseNightlyRateCents > 0}
              fallback={<span class="text-xs font-medium opacity-75">View live rate</span>}
            >
              <div>
                <span class="font-bold text-lg">${nightlyDollars()}</span>
                <span class="text-xs opacity-70"> / night</span>
              </div>
              <Show when={estStayTotalDollars() !== null}>
                <div class="text-[11px] opacity-75">
                  ~${estStayTotalDollars()!.toLocaleString()} est. ({stayNights()} nt, pre-tax)
                </div>
              </Show>
            </Show>
          </div>
          <Show
            when={isExternal()}
            fallback={
              <div class="text-right">
                <span class="badge badge-success badge-outline badge-xs mb-0.5">Lower fees</span>
                <span class="block text-xs text-primary font-medium">View dates →</span>
              </div>
            }
          >
            <span class="text-xs text-primary font-medium inline-flex items-center gap-1">
              Preview {getSourceLabel(source())} <ExternalLink class="w-3 h-3" />
            </span>
          </Show>
        </div>
      </div>
    </>
  );

  const cardClass = () =>
    `vacation-property-card card bg-base-100 border ${
      isFeatured()
        ? "border-amber-400/80 ring-1 ring-amber-400/40"
        : "border-base-300"
    } shadow-sm hover:shadow-md transition overflow-hidden group text-left w-full cursor-pointer`;

  const detailHref = () => {
    const ci = props.checkIn?.trim();
    return ci && /^\d{4}-\d{2}-\d{2}$/.test(ci)
      ? `/properties/${props.property.id}?checkIn=${encodeURIComponent(ci)}`
      : `/properties/${props.property.id}`;
  };

  return (
    <Show
      when={isExternal()}
      fallback={
        <a href={detailHref()} class={cardClass()}>
          {cardInner()}
        </a>
      }
    >
      <button
        type="button"
        class={cardClass()}
        onClick={() => props.onSelectExternal?.(props.property)}
      >
        {cardInner()}
      </button>
    </Show>
  );
}
