import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { ChevronLeft, ChevronRight, Compass, SlidersHorizontal, X } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import {
  fetchUserExperienceRecommendations,
  type PublicVacationExperience,
} from "~/lib/vacation-experiences";

interface VacationExperienceCarouselProps {
  activeExperienceSlug?: string;
  onSelectExperience?: (slug: string) => void;
  onClearExperience?: () => void;
  autoRotateMs?: number;
  compact?: boolean;
}

export default function VacationExperienceCarousel(props: VacationExperienceCarouselProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [fallbackExperiences, setFallbackExperiences] = createSignal<PublicVacationExperience[]>([]);
  const [fallbackSummary, setFallbackSummary] = createSignal(
    "Top 7 U.S. national vacation experiences"
  );
  const [activeIndex, setActiveIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  const activeSlug = () => props.activeExperienceSlug ?? "";
  const autoRotateMs = () => props.autoRotateMs ?? 7000;
  const selectExperience = (slug: string) => {
    if (props.onSelectExperience) {
      props.onSelectExperience(slug);
    } else {
      navigate(`/search?experience=${encodeURIComponent(slug)}`);
    }
  };

  // Load national defaults when not signed in (or if profile lacks resolved experiences)
  createEffect(
    () => user()?.effectiveVacationExperiences?.experiences?.length ?? 0,
    (profileCount) => {
      if (typeof window === "undefined" || profileCount > 0) return;
      if (fallbackExperiences().length > 0) return;

      const controller = new AbortController();
      void fetchUserExperienceRecommendations({}, controller.signal)
        .then((rec) => {
          setFallbackExperiences(rec.experiences);
          setFallbackSummary(rec.summary);
        })
        .catch(() => {
          // Ignore network error
        });

      return () => controller.abort();
    }
  );

  const experiences = createMemo<PublicVacationExperience[]>(() => {
    const profileExps = user()?.effectiveVacationExperiences?.experiences;
    if (profileExps && profileExps.length > 0) return profileExps;
    return fallbackExperiences();
  });

  const subtitle = createMemo(() => {
    const profileEffective = user()?.effectiveVacationExperiences;
    if (profileEffective) return profileEffective.summary;
    return fallbackSummary();
  });

  // Sync carousel slide when an active experience filter matches one of the 7
  createEffect(
    () => ({ slug: activeSlug(), list: experiences() }),
    ({ slug, list }) => {
      if (!slug || list.length === 0) return;
      const idx = list.findIndex((item) => item.slug === slug);
      if (idx >= 0) {
        setActiveIndex(idx);
      }
    }
  );

  // Auto-scroll carousel unless hovered, focused, or filtering by a specific experience
  createEffect(
    () => ({
      count: experiences().length,
      isPaused: paused(),
      hasActiveFilter: Boolean(activeSlug()),
      intervalMs: autoRotateMs(),
    }),
    ({ count, isPaused, hasActiveFilter, intervalMs }) => {
      if (count <= 1) {
        setActiveIndex(0);
        return;
      }
      if (activeIndex() >= count) {
        setActiveIndex(0);
      }
      if (isPaused || hasActiveFilter || intervalMs <= 0 || typeof window === "undefined") {
        return;
      }
      const timer = window.setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % count);
      }, intervalMs);
      return () => window.clearInterval(timer);
    }
  );

  const goPrev = (count: number) => {
    setActiveIndex((prev) => (prev - 1 + count) % count);
  };

  const goNext = (count: number) => {
    setActiveIndex((prev) => (prev + 1) % count);
  };

  return (
    <Show when={experiences().length > 0}>
      <section
        aria-label="Vacation experiences"
        class="space-y-2.5"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusIn={() => setPaused(true)}
        onFocusOut={() => setPaused(false)}
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-bold text-sm flex items-center gap-1.5">
              <Compass class="w-4 h-4 text-primary" /> Vacation Experiences
            </span>
            <Show when={!props.compact}>
              <span class="text-xs opacity-70">{subtitle()}</span>
            </Show>
          </div>
          <div class="flex items-center gap-2">
            <Show when={activeSlug() && props.onClearExperience}>
              <button
                type="button"
                class="btn btn-ghost btn-xs gap-1 text-xs"
                onClick={() => props.onClearExperience?.()}
              >
                <X class="w-3.5 h-3.5" /> Clear Experience Filter
              </button>
            </Show>
            <a href="/account/verify" class="btn btn-ghost btn-xs gap-1 text-xs">
              <SlidersHorizontal class="w-3 h-3" />
              {props.compact
                ? "Top 7"
                : user()
                ? "Customize Top 7"
                : "Personalize in Profile"}
            </a>
          </div>
        </div>

        {(() => {
          const list = () => experiences();
          const count = () => list().length;

          return (
            <>
              {/* Hero Auto-Rotating Banner with Crossfade */}
              <div
                class="relative card bg-base-100 shadow-sm border border-base-300 overflow-hidden hover:shadow-md transition group"
                aria-roledescription={count() > 1 ? "carousel" : undefined}
                aria-label="Scrolling vacation experiences"
              >
                <div
                  class={`relative w-full ${
                    props.compact ? "h-36" : "h-40 sm:h-48"
                  }`}
                >
                  <For each={list()}>
                    {(item, idx) => {
                      const isCurrent = () => activeIndex() % count() === idx();
                      const isFiltered = () => activeSlug() === item.slug;
                      return (
                        <button
                          type="button"
                          aria-hidden={isCurrent() ? undefined : "true"}
                          tabindex={isCurrent() ? 0 : -1}
                          onClick={() => selectExperience(item.slug)}
                          class={`absolute inset-0 w-full h-full text-left cursor-pointer transition-opacity duration-700 ease-in-out ${
                            isCurrent()
                              ? "opacity-100 z-10 pointer-events-auto"
                              : "opacity-0 z-0 pointer-events-none"
                          }`}
                        >
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            class="w-full h-full object-cover"
                          />
                          <div class="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/10 pointer-events-none" />

                          <div class="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
                            <span class="badge badge-primary badge-sm shadow font-semibold">
                              {item.category}
                            </span>
                            <Show when={isFiltered()}>
                              <span class="badge badge-success badge-sm shadow font-semibold">
                                Active Filter
                              </span>
                            </Show>
                          </div>

                          <div
                            class={`absolute bottom-3.5 left-4 text-white space-y-0.5 ${
                              props.compact ? "right-4" : "right-20"
                            }`}
                          >
                            <p
                              class={`font-bold drop-shadow line-clamp-1 ${
                                props.compact ? "text-sm" : "text-base sm:text-xl"
                              }`}
                            >
                              {item.name}
                            </p>
                            <p
                              class={`text-white/90 drop-shadow line-clamp-1 ${
                                props.compact ? "text-xs" : "text-xs sm:text-sm"
                              }`}
                            >
                              {item.tagline}
                            </p>
                          </div>

                          <Show when={!props.compact}>
                            <div class="absolute bottom-3.5 right-4 hidden sm:block">
                              <span class="btn btn-primary btn-xs shadow">
                                {isFiltered() ? "Showing Stays" : "Explore Stays →"}
                              </span>
                            </div>
                          </Show>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <Show when={count() > 1}>
                  <div class="absolute top-3 right-3 z-20 flex items-center gap-1.5 pointer-events-none">
                    <span class="badge badge-base-100/90 badge-sm text-xs font-medium shadow">
                      {(activeIndex() % count()) + 1} / {count()}
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-label="Previous vacation experience"
                    class="btn btn-circle btn-xs sm:btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 absolute left-2.5 top-1/2 -translate-y-1/2 z-20 shadow"
                    onClick={() => goPrev(count())}
                  >
                    <ChevronLeft class="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next vacation experience"
                    class="btn btn-circle btn-xs sm:btn-sm bg-base-100/85 hover:bg-base-100 border-base-300 absolute right-2.5 top-1/2 -translate-y-1/2 z-20 shadow"
                    onClick={() => goNext(count())}
                  >
                    <ChevronRight class="w-4 h-4" />
                  </button>

                  <div class="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
                    <For each={list()}>
                      {(item, idx) => (
                        <button
                          type="button"
                          aria-label={`Show experience ${idx() + 1} of ${count()}: ${item.name}`}
                          aria-current={activeIndex() % count() === idx() ? "true" : undefined}
                          onClick={() => setActiveIndex(idx())}
                          class={`h-2 rounded-full transition-all cursor-pointer ${
                            activeIndex() % count() === idx()
                              ? "w-5 bg-white"
                              : "w-2 bg-white/55 hover:bg-white/85"
                          }`}
                        />
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              {/* Quick-select strip of all 7 experiences */}
              <Show when={!props.compact}>
                <div class="flex gap-2 overflow-x-auto pb-1">
                  <For each={list()}>
                    {(exp, idx) => {
                      const isActiveFilter = () => activeSlug() === exp.slug;
                      const isCurrentSlide = () => activeIndex() % count() === idx();
                      return (
                        <button
                          type="button"
                          aria-pressed={isActiveFilter() ? "true" : "false"}
                          onClick={() => {
                            setActiveIndex(idx());
                            if (isActiveFilter() && props.onClearExperience) {
                              props.onClearExperience();
                            } else {
                              selectExperience(exp.slug);
                            }
                          }}
                          class={`btn btn-xs shrink-0 rounded-full transition ${
                            isActiveFilter()
                              ? "btn-primary"
                              : isCurrentSlide()
                              ? "btn-neutral"
                              : "btn-outline border-base-300 hover:bg-base-200"
                          }`}
                        >
                          {exp.name}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </>
          );
        })()}
      </section>
    </Show>
  );
}
