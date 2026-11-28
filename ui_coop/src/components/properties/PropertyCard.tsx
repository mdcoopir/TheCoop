import { Show } from "solid-js";
import { MapPin, Users, BedDouble, Bath } from "@lucide/solid";

export interface PropertySummary {
  id: string;
  title: string;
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
}

export default function PropertyCard(props: { property: PropertySummary }) {
  const nightlyDollars = () => Math.round(props.property.baseNightlyRateCents / 100);

  return (
    <a
      href={`/properties/${props.property.id}`}
      class="card bg-base-100 border border-base-300 shadow-sm hover:shadow-md transition overflow-hidden group"
    >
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
        <span class="badge badge-neutral badge-sm absolute top-3 left-3 capitalize">
          {props.property.propertyType.replace("_", " ")}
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

        <div class="pt-2 border-t border-base-200 flex items-baseline justify-between">
          <div>
            <span class="font-bold text-lg">${nightlyDollars()}</span>
            <span class="text-xs opacity-70"> / night</span>
          </div>
          <span class="text-xs text-primary font-medium">View dates →</span>
        </div>
      </div>
    </a>
  );
}