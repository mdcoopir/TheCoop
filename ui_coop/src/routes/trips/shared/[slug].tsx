import { For, Show, createMemo, createSignal } from "solid-js";
import { query, useParams } from "@solidjs/router";
import { Meta, Title } from "@solidjs/meta";
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ExternalLink,
  MapPin,
  User,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { richTextToPlainText, sanitizeRichText } from "~/lib/rich-text";
import TripShareBar from "~/components/trips/TripShareBar";

interface SharedTripPhoto {
  id: string;
  storageUrl: string;
  caption: string | null;
  isCover: boolean;
}

interface SharedTripJournalResponse {
  journal: {
    id: string;
    title: string;
    contentHtml: string;
    shareSlug: string;
    authorFirstName: string;
    updatedAt: string;
    tripPhase: "UPCOMING" | "CURRENT" | "PAST";
    checkIn: string;
    checkOut: string;
    propertyId: string;
    propertyTitle: string;
    propertyCity: string;
    propertyState: string;
    coverPhotoUrl: string | null;
    photos: SharedTripPhoto[];
  };
}

const phaseBadgeMeta = (phase: "UPCOMING" | "CURRENT" | "PAST") => {
  switch (phase) {
    case "UPCOMING":
      return { label: "Reserved Trip", badgeClass: "badge-info" };
    case "CURRENT":
      return { label: "Happening Now", badgeClass: "badge-success" };
    case "PAST":
      return { label: "Past Trip", badgeClass: "badge-neutral" };
  }
};

export default function SharedTripJournalPage() {
  const params = useParams<{ slug: string }>();
  const [notFound, setNotFound] = createSignal(false);

  const fetchSharedJournal = query(
    async (slug: string): Promise<SharedTripJournalResponse | null> => {
      setNotFound(false);
      const res = await fetch(
        `${getApiBaseUrl()}/api/trips/shared/${encodeURIComponent(slug)}`
      );
      if (!res.ok) {
        setNotFound(true);
        return null;
      }
      return res.json();
    },
    "shared-trip-journal"
  );

  const data = createMemo(() => {
    if (!params.slug) {
      setNotFound(true);
      return null;
    }
    return fetchSharedJournal(params.slug);
  });

  const buildShareUrl = (slug: string) =>
    typeof window !== "undefined"
      ? `${window.location.origin}/trips/shared/${slug}`
      : `/trips/shared/${slug}`;

  return (
    <main class="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <a href="/search" class="btn btn-ghost btn-sm gap-1.5">
          <ArrowLeft class="w-4 h-4" /> Explore Stays
        </a>
        <a href="/trips" class="btn btn-ghost btn-sm gap-1.5">
          <BookOpen class="w-4 h-4" /> Start Your Own Trip Journal
        </a>
      </div>

      <Show
        when={!notFound()}
        fallback={
          <div class="card bg-base-200 border border-base-300 p-10 text-center space-y-3">
            <Title>Trip Journal Not Found | Vacation Marketplace</Title>
            <h1 class="text-2xl font-bold">Trip Journal Not Found or Private</h1>
            <p class="text-sm opacity-75 max-w-md mx-auto">
              This trip journal may have been set to private by its author, or the link may be
              incomplete.
            </p>
            <div class="pt-2">
              <a href="/search" class="btn btn-primary btn-sm">
                Discover Vacation Stays
              </a>
            </div>
          </div>
        }
      >
        <Show
          when={data()}
          fallback={<div class="skeleton h-96 w-full rounded-box" />}
        >
          {(payload) => {
            const j = () => payload().journal;
            const phase = () => phaseBadgeMeta(j().tripPhase);
            const destination = () => `${j().propertyCity}, ${j().propertyState}`;
            const secondaryPhotos = () => j().photos.slice(1, 5);
            const summaryText = () =>
              richTextToPlainText(j().contentHtml).slice(0, 155) ||
              `${j().authorFirstName}'s trip to ${destination()}`;

            return (
              <div class="space-y-6">
                <Title>{j().title} | Shared Trip Journal</Title>
                <Meta name="description" content={summaryText()} />
                <Meta property="og:title" content={`${j().title} — ${destination()}`} />
                <Meta property="og:description" content={summaryText()} />
                <Show when={j().coverPhotoUrl}>
                  {(url) => <Meta property="og:image" content={url()} />}
                </Show>

                {/* Header */}
                <header class="space-y-3">
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span class={`badge font-semibold ${phase().badgeClass}`}>
                      {phase().label}
                    </span>
                    <span class="inline-flex items-center gap-1 opacity-75">
                      <MapPin class="w-3.5 h-3.5" /> {destination()}
                    </span>
                    <span class="inline-flex items-center gap-1 opacity-75">
                      <Calendar class="w-3.5 h-3.5" /> {formatUsDate(j().checkIn)} &rarr; {formatUsDate(j().checkOut)}
                    </span>
                    <span class="inline-flex items-center gap-1 opacity-75">
                      <User class="w-3.5 h-3.5" /> Shared by {j().authorFirstName}
                    </span>
                  </div>

                  <h1 class="text-3xl sm:text-4xl font-extrabold tracking-tight">
                    {j().title}
                  </h1>
                  <p class="text-sm opacity-75">
                    Staying at{" "}
                    <a
                      href={`/properties/${j().propertyId}`}
                      class="link link-primary font-medium"
                    >
                      {j().propertyTitle}
                    </a>
                  </p>
                </header>

                {/* Photo Gallery */}
                <Show when={j().coverPhotoUrl}>
                  {(coverUrl) => (
                    <section class="space-y-2.5">
                      <div class="rounded-box overflow-hidden bg-base-200 border border-base-300 h-64 sm:h-96">
                        <img
                          src={coverUrl()}
                          alt={j().propertyTitle}
                          class="w-full h-full object-cover"
                        />
                      </div>
                      <Show when={secondaryPhotos().length > 0}>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <For each={secondaryPhotos()}>
                            {(photo) => (
                              <div class="h-24 sm:h-28 rounded-box overflow-hidden bg-base-200 border border-base-300">
                                <img
                                  src={photo.storageUrl}
                                  alt={photo.caption ?? j().propertyTitle}
                                  class="w-full h-full object-cover"
                                  loading="lazy"
                                />
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </section>
                  )}
                </Show>

                {/* Rich Text Journal Story */}
                <article class="card bg-base-100 border border-base-300 shadow-sm">
                  <div class="card-body">
                    <Show
                      when={richTextToPlainText(j().contentHtml).trim().length > 0}
                      fallback={
                        <p class="text-sm opacity-70 italic">
                          {j().authorFirstName} hasn&apos;t added notes to this trip journal yet.
                        </p>
                      }
                    >
                      <div
                        class="rich-text max-w-none leading-relaxed"
                        // eslint-disable-next-line solid/no-innerhtml
                        innerHTML={sanitizeRichText(j().contentHtml)}
                      />
                    </Show>
                  </div>
                </article>

                {/* Share Bar */}
                <TripShareBar
                  shareUrl={buildShareUrl(j().shareSlug)}
                  title={j().title}
                  destination={destination()}
                  showPreviewLink={false}
                />

                {/* Destination CTA */}
                <section class="card bg-base-200 border border-base-300">
                  <div class="card-body sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <h2 class="font-bold text-lg">Inspired by this trip?</h2>
                      <p class="text-sm opacity-75">
                        View availability, photos, and amenities for{" "}
                        <strong>{j().propertyTitle}</strong> in {destination()}.
                      </p>
                    </div>
                    <a
                      href={`/properties/${j().propertyId}`}
                      class="btn btn-primary btn-sm gap-1.5 shrink-0"
                    >
                      View Property <ExternalLink class="w-4 h-4" />
                    </a>
                  </div>
                </section>
              </div>
            );
          }}
        </Show>
      </Show>
    </main>
  );
}
