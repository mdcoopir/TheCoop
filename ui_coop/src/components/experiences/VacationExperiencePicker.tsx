import { For, Show, createMemo, createSignal } from "solid-js";
import { CheckCircle2, Sparkles, Search, X } from "@lucide/solid";
import {
  MAX_VACATION_EXPERIENCES,
  type ExperienceCategory,
  type PublicVacationExperience,
} from "~/lib/vacation-experiences";

export interface ExperienceSuggestionHint {
  slug: string;
  reason?: string;
}

interface VacationExperiencePickerProps {
  catalog: PublicVacationExperience[];
  selected: string[];
  onChange: (next: string[]) => void;
  maxSelections?: number;
  suggestions?: ExperienceSuggestionHint[];
  suggestionsHeading?: string;
  applySuggestionsLabel?: string;
  onApplySuggestions?: () => void;
  emptySuggestionsHint?: string;
  compact?: boolean;
}

const CATEGORIES: Array<"All" | ExperienceCategory> = [
  "All",
  "Coastal & Water",
  "Mountains & Outdoors",
  "Culture & Entertainment",
  "Relaxation & Lifestyle",
];

export default function VacationExperiencePicker(props: VacationExperiencePickerProps) {
  const [activeCategory, setActiveCategory] = createSignal<"All" | ExperienceCategory>("All");
  const [filterText, setFilterText] = createSignal("");

  const maxLimit = () => props.maxSelections ?? MAX_VACATION_EXPERIENCES;
  const atLimit = () => props.selected.length >= maxLimit();

  const suggestionMap = createMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const s of props.suggestions ?? []) {
      map.set(s.slug, s.reason);
    }
    return map;
  });

  const suggestedItems = createMemo(() => {
    const bySlug = new Map(props.catalog.map((item) => [item.slug, item]));
    return (props.suggestions ?? [])
      .map((s) => {
        const exp = bySlug.get(s.slug);
        return exp ? { exp, reason: s.reason } : null;
      })
      .filter((entry): entry is { exp: PublicVacationExperience; reason: string | undefined } =>
        Boolean(entry)
      );
  });

  const filteredCatalog = createMemo(() => {
    const query = filterText().trim().toLowerCase();
    const cat = activeCategory();
    return props.catalog.filter((exp) => {
      if (cat !== "All" && exp.category !== cat) return false;
      if (!query) return true;
      return (
        exp.name.toLowerCase().includes(query) ||
        exp.tagline.toLowerCase().includes(query) ||
        exp.category.toLowerCase().includes(query)
      );
    });
  });

  const toggleExperience = (slug: string) => {
    if (props.selected.includes(slug)) {
      props.onChange(props.selected.filter((item) => item !== slug));
      return;
    }
    if (props.selected.length >= maxLimit()) return;
    props.onChange([...props.selected, slug]);
  };

  const applyAllSuggested = () => {
    if (props.onApplySuggestions) {
      props.onApplySuggestions();
      return;
    }
    const next = (props.suggestions ?? [])
      .map((s) => s.slug)
      .slice(0, maxLimit());
    props.onChange(next);
  };

  return (
    <div class="space-y-3">
      {/* Selection count bar */}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span
            class={`badge badge-sm font-semibold ${
              atLimit() ? "badge-primary" : "badge-neutral"
            }`}
          >
            {props.selected.length} / {maxLimit()} selected
          </span>
          <Show when={atLimit()}>
            <span class="text-xs opacity-70">
              Maximum of {maxLimit()} reached — remove one to choose another.
            </span>
          </Show>
        </div>
        <Show when={props.selected.length > 0}>
          <button
            type="button"
            class="btn btn-ghost btn-xs text-xs gap-1"
            onClick={() => props.onChange([])}
          >
            <X class="w-3 h-3" /> Clear selections
          </button>
        </Show>
      </div>

      {/* Location / Profile Suggestions Box */}
      <Show
        when={suggestedItems().length > 0}
        fallback={
          <Show when={props.emptySuggestionsHint}>
            <p class="text-xs opacity-70">{props.emptySuggestionsHint}</p>
          </Show>
        }
      >
        <div class="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-semibold flex items-center gap-1.5 text-primary">
              <Sparkles class="w-3.5 h-3.5 shrink-0" />
              {props.suggestionsHeading ?? "Suggested Vacation Experiences"}
            </span>
            <button
              type="button"
              class="btn btn-primary btn-outline btn-xs"
              onClick={applyAllSuggested}
            >
              {props.applySuggestionsLabel ?? `Use Suggested (${suggestedItems().length})`}
            </button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <For each={suggestedItems()}>
              {({ exp, reason }) => {
                const isSelected = () => props.selected.includes(exp.slug);
                const isDisabled = () => !isSelected() && atLimit();
                return (
                  <button
                    type="button"
                    aria-pressed={isSelected() ? "true" : "false"}
                    disabled={isDisabled()}
                    title={reason ?? exp.tagline}
                    onClick={() => toggleExperience(exp.slug)}
                    class={`badge badge-md gap-1 cursor-pointer transition ${
                      isSelected()
                        ? "badge-primary"
                        : isDisabled()
                        ? "badge-ghost opacity-45 cursor-not-allowed"
                        : "badge-outline bg-base-100 hover:bg-base-200"
                    }`}
                  >
                    <Show when={isSelected()}>
                      <CheckCircle2 class="w-3 h-3" />
                    </Show>
                    <span>{exp.name}</span>
                  </button>
                );
              }}
            </For>
          </div>
        </div>
      </Show>

      {/* Filter & Category Tabs */}
      <div class="flex flex-wrap items-center gap-2">
        <label class="input input-bordered input-xs flex items-center gap-1.5 flex-1 min-w-[180px] max-w-xs">
          <Search class="w-3.5 h-3.5 opacity-60" />
          <input
            type="text"
            placeholder="Filter U.S. experiences..."
            class="grow"
            value={filterText()}
            onInput={(e) => setFilterText(e.currentTarget.value)}
          />
        </label>
        <div class="flex flex-wrap gap-1">
          <For each={CATEGORIES}>
            {(cat) => (
              <button
                type="button"
                aria-pressed={activeCategory() === cat ? "true" : "false"}
                onClick={() => setActiveCategory(cat)}
                class={`btn btn-xs ${
                  activeCategory() === cat ? "btn-neutral" : "btn-ghost"
                }`}
              >
                {cat}
              </button>
            )}
          </For>
        </div>
      </div>

      {/* Full National Catalog Grid */}
      <div
        class={`grid gap-2 ${
          props.compact
            ? "grid-cols-1 sm:grid-cols-2 max-h-64 overflow-y-auto pr-1"
            : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        }`}
      >
        <For each={filteredCatalog()}>
          {(exp) => {
            const isSelected = () => props.selected.includes(exp.slug);
            const isSuggested = () => suggestionMap().has(exp.slug);
            const suggestionReason = () => suggestionMap().get(exp.slug);
            const isDisabled = () => !isSelected() && atLimit();

            return (
              <button
                type="button"
                aria-pressed={isSelected() ? "true" : "false"}
                disabled={isDisabled()}
                onClick={() => toggleExperience(exp.slug)}
                class={`text-left rounded-xl border p-2.5 transition flex items-start gap-2.5 ${
                  isSelected()
                    ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                    : isDisabled()
                    ? "border-base-300 bg-base-200/40 opacity-50 cursor-not-allowed"
                    : "border-base-300 bg-base-100 hover:border-primary/50 hover:bg-base-200/40 cursor-pointer"
                }`}
              >
                <img
                  src={exp.imageUrl}
                  alt=""
                  class="w-11 h-11 rounded-lg object-cover shrink-0 bg-base-200"
                  loading="lazy"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex items-start justify-between gap-1">
                    <span class="font-semibold text-xs leading-snug line-clamp-1">
                      {exp.name}
                    </span>
                    <Show when={isSelected()}>
                      <CheckCircle2 class="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                    </Show>
                  </div>
                  <p class="text-[11px] opacity-70 line-clamp-1 mt-0.5">
                    {suggestionReason() ?? exp.tagline}
                  </p>
                  <div class="flex items-center gap-1 mt-1">
                    <span class="badge badge-ghost badge-xs text-[10px]">{exp.category}</span>
                    <Show when={isSuggested()}>
                      <span class="badge badge-primary badge-outline badge-xs text-[10px]">
                        Suggested
                      </span>
                    </Show>
                  </div>
                </div>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}
