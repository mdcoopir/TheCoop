import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { MapPin } from "@lucide/solid";
import {
  lookupPropertyAddress,
  suggestPropertyAddresses,
  type AddressSuggestion,
} from "~/lib/address-lookup";

export interface StreetAddressAutocompleteProps {
  value: string;
  postalCode: string;
  city: string;
  stateProvince: string;
  countryCode: string;
  getIdToken: () => Promise<string>;
  enabled?: boolean;
  placeholder?: string;
  required?: boolean;
  minlength?: number;
  maxlength?: number;
  autocomplete?: string;
  ariaLabel?: string;
  onInput: (nextValue: string) => void;
  onSelectSuggestion: (suggestion: AddressSuggestion) => void;
}

export default function StreetAddressAutocomplete(props: StreetAddressAutocompleteProps) {
  const [suggestions, setSuggestions] = createSignal<AddressSuggestion[]>([]);
  const [open, setOpen] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(-1);
  const [userTyping, setUserTyping] = createSignal(false);
  let containerRef: HTMLDivElement | undefined;
  let suppressNextFetchValue: string | null = null;

  // Inline ghost completion suffix when the active suggestion starts with what the user typed
  const activeSuggestion = createMemo(() => {
    const list = suggestions();
    if (!open() || list.length === 0) return null;
    const idx = activeIndex() >= 0 && activeIndex() < list.length ? activeIndex() : 0;
    return list[idx] ?? null;
  });

  const ghostRemainder = createMemo(() => {
    const top = activeSuggestion();
    const typed = props.value;
    if (!top || !typed.trim()) return "";
    if (top.addressLine1.toLowerCase().startsWith(typed.toLowerCase())) {
      return top.addressLine1.slice(typed.length);
    }
    return "";
  });

  createEffect(
    () => ({
      q: props.value.trim(),
      zip: props.postalCode.trim(),
      city: props.city.trim(),
      state: props.stateProvince.trim(),
      cc: (props.countryCode.trim() || "US").toUpperCase(),
      typing: userTyping(),
      enabled: props.enabled ?? true,
    }),
    ({ q, zip, city, state, cc, typing, enabled }) => {
      if (typeof window === "undefined" || !enabled || !typing) return;
      if (suppressNextFetchValue !== null && q === suppressNextFetchValue) {
        suppressNextFetchValue = null;
        return;
      }
      if (q.length < 3) {
        setSuggestions([]);
        setOpen(false);
        setActiveIndex(-1);
        return;
      }

      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        setLoading(true);
        void (async () => {
          try {
            const token = await props.getIdToken();
            const items = await suggestPropertyAddresses({
              query: q,
              postalCode: zip,
              city,
              stateProvince: state,
              countryCode: cc,
              token,
              signal: controller.signal,
            });
            setSuggestions(items);
            setOpen(items.length > 0);
            setActiveIndex(items.length > 0 ? 0 : -1);
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            setSuggestions([]);
            setOpen(false);
          } finally {
            setLoading(false);
          }
        })();
      }, 180);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );

  // Close suggestions when clicking outside the combobox
  if (typeof document !== "undefined") {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef && !containerRef.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    onCleanup(() => document.removeEventListener("mousedown", handleOutsideClick));
  }

  const pickSuggestion = (suggestion: AddressSuggestion) => {
    suppressNextFetchValue = suggestion.addressLine1.trim();
    setUserTyping(false);
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    props.onSelectSuggestion(suggestion);

    // If the suggestion came from ArcGIS suggest with a magicKey, refine exact rooftop lat/lng in background
    if (suggestion.magicKey) {
      void (async () => {
        try {
          const token = await props.getIdToken();
          const exact = await lookupPropertyAddress({
            addressLine1: suggestion.addressLine1,
            postalCode: suggestion.postalCode,
            countryCode: suggestion.countryCode,
            magicKey: suggestion.magicKey,
            token,
          });
          if (exact) {
            props.onSelectSuggestion({
              ...suggestion,
              city: exact.city,
              stateProvince: exact.stateProvince,
              postalCode: exact.postalCode || suggestion.postalCode,
              countryCode: exact.countryCode || suggestion.countryCode,
              lat: exact.lat,
              lng: exact.lng,
              formattedAddress: exact.formattedAddress,
            });
          }
        } catch {
          // Keep the already-applied suggestion fields if rooftop refinement fails
        }
      })();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const list = suggestions();
    if (!open() || list.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % list.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (idx <= 0 ? list.length - 1 : idx - 1));
    } else if (
      (e.key === "Tab" || e.key === "Enter") &&
      activeIndex() >= 0 &&
      list[activeIndex()]
    ) {
      e.preventDefault();
      pickSuggestion(list[activeIndex()]!);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} class="relative w-full">
      <div class="relative">
        {/* Inline ghost completion preview behind the input text */}
        <Show when={ghostRemainder().length > 0}>
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 flex items-center px-3 text-sm overflow-hidden whitespace-pre"
          >
            <span class="invisible">{props.value}</span>
            <span class="opacity-40">{ghostRemainder()}</span>
          </div>
        </Show>

        <input
          type="text"
          role="combobox"
          aria-autocomplete="both"
          aria-expanded={open() ? "true" : "false"}
          aria-label={props.ariaLabel}
          placeholder={props.placeholder ?? "Start typing street address..."}
          required={props.required}
          minlength={props.minlength}
          maxlength={props.maxlength}
          autocomplete={props.autocomplete ?? "off"}
          class="input input-bordered input-sm w-full pr-16 bg-transparent relative z-10"
          value={props.value}
          onFocus={() => {
            if (suggestions().length > 0) setOpen(true);
          }}
          onInput={(e) => {
            setUserTyping(true);
            props.onInput(e.currentTarget.value);
          }}
          onKeyDown={handleKeyDown}
        />

        <Show when={loading()}>
          <span
            aria-hidden="true"
            class="loading loading-spinner loading-xs text-primary absolute right-2.5 top-1/2 -translate-y-1/2 z-20"
          />
        </Show>

        <Show when={!loading() && ghostRemainder().length > 0}>
          <span class="kbd kbd-xs absolute right-2 top-1/2 -translate-y-1/2 z-20 opacity-70 pointer-events-none">
            Tab
          </span>
        </Show>
      </div>

      <Show when={open() && suggestions().length > 0}>
        <ul
          role="listbox"
          class="absolute z-40 left-0 right-0 mt-1 rounded-box bg-base-100 border border-base-300 shadow-lg overflow-hidden text-xs"
        >
          <li class="px-3 py-1.5 bg-base-200/80 text-[10px] font-semibold uppercase tracking-wide opacity-70 border-b border-base-200 flex items-center justify-between gap-2">
            <span>Recognized addresses — click or press Tab to autofill</span>
          </li>
          <For each={suggestions()}>
            {(item, index) => (
              <li role="option" aria-selected={activeIndex() === index() ? "true" : "false"}>
                <button
                  type="button"
                  class={`w-full text-left px-3 py-2 flex items-start gap-2 transition ${
                    activeIndex() === index()
                      ? "bg-primary/15 text-base-content"
                      : "hover:bg-base-200/70"
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickSuggestion(item);
                  }}
                >
                  <MapPin class="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span class="min-w-0">
                    <span class="font-semibold block truncate">{item.addressLine1}</span>
                    <span class="opacity-70 block truncate">
                      {item.city}, {item.stateProvince} {item.postalCode}
                    </span>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
