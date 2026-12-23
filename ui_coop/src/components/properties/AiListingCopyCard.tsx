import { For, Show, createSignal } from "solid-js";
import { Check, Home, MapPin, Sparkles } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { sanitizeRichText } from "~/lib/rich-text";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export interface DetectedPropertyDetails {
  propertyType: "entire_home" | "cabin" | "condo" | "private_room" | "villa" | null;
  bedrooms: number | null;
  bathrooms: number | null;
  beds: number | null;
  maxGuests: number | null;
  amenities: string[];
  sourceSummary: string | null;
  webGrounded: boolean;
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

const DETECTED_AMENITY_LABELS: Record<string, string> = {
  wifi: "Fast Wi-Fi",
  pool: "Pool",
  hot_tub: "Hot Tub",
  ev_charger: "EV Charger",
  kitchen: "Full Kitchen",
  free_parking: "Free Parking",
  ac: "A/C",
  washer_dryer: "Washer & Dryer",
  pet_friendly: "Pet Friendly",
  workspace: "Workspace",
};

const DETECTED_TYPE_LABELS: Record<string, string> = {
  entire_home: "Entire Home",
  cabin: "Cabin",
  condo: "Condo",
  private_room: "Private Room",
  villa: "Villa",
};

export type CopyStyleChoice =
  | "ALL"
  | "WARM_WELCOMING"
  | "LUXURY_BOUTIQUE"
  | "ADVENTURE_LOCAL"
  | "SHORT_PUNCHY";

interface HeadlineOption {
  style: Exclude<CopyStyleChoice, "ALL">;
  styleLabel: string;
  text: string;
}

interface DescriptionOption {
  style: Exclude<CopyStyleChoice, "ALL">;
  styleLabel: string;
  summary: string;
  html: string;
}

interface AiListingCopyCardProps {
  getIdToken: () => Promise<string>;
  addressLine1: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
  propertyType: string;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: string[];
  vacationExperiences: string[];
  currentTitle: string;
  hasHostEnteredCapacity?: boolean;
  hasHostEnteredAmenities?: boolean;
  onSelectHeadline: (headline: string) => void;
  onSelectDescription: (html: string) => void;
  onApplyDetectedDetails?: (details: DetectedPropertyDetails) => void;
}

const STYLE_OPTIONS: Array<{ id: CopyStyleChoice; label: string }> = [
  { id: "ALL", label: "Mix of Styles (3 options)" },
  { id: "WARM_WELCOMING", label: "Warm & Welcoming" },
  { id: "LUXURY_BOUTIQUE", label: "Luxury & Boutique" },
  { id: "ADVENTURE_LOCAL", label: "Adventure & Local Attractions" },
  { id: "SHORT_PUNCHY", label: "Modern & Concise" },
];

export default function AiListingCopyCard(props: AiListingCopyCardProps) {
  const [preferredStyle, setPreferredStyle] = createSignal<CopyStyleChoice>("ALL");
  const [extraNotes, setExtraNotes] = createSignal("");
  const [generating, setGenerating] = createSignal(false);
  const actionFb = createActionFeedback();
  const [headlines, setHeadlines] = createSignal<HeadlineOption[]>([]);
  const [descriptions, setDescriptions] = createSignal<DescriptionOption[]>([]);
  const [nearbyHighlights, setNearbyHighlights] = createSignal<string[]>([]);
  const [detectedDetails, setDetectedDetails] = createSignal<DetectedPropertyDetails | null>(null);
  const [appliedDetails, setAppliedDetails] = createSignal(false);
  const [appliedHeadlineStyle, setAppliedHeadlineStyle] = createSignal<string | null>(null);
  const [appliedDescStyle, setAppliedDescStyle] = createSignal<string | null>(null);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  let generateBtnRef: HTMLButtonElement | undefined;
  const [hostPlusGateMsg, setHostPlusGateMsg] = createSignal<string | null>(null);

  const locationSummary = () =>
    [
      props.addressLine1.trim(),
      props.city.trim(),
      [props.stateProvince.trim(), props.postalCode.trim()].filter(Boolean).join(" "),
    ]
      .filter(Boolean)
      .join(", ");

  const hasAddressContext = () =>
    Boolean(
      props.addressLine1.trim() ||
        props.city.trim() ||
        props.stateProvince.trim() ||
        props.postalCode.trim()
    );

  const handleGenerate = async () => {
    if (!hasAddressContext()) {
      setErrorMsg(
        "Enter at least a street address, city, or state in the Property Address section above so AI can consider nearby attractions."
      );
      return;
    }

    setGenerating(true);
    setErrorMsg(null);
    setHostPlusGateMsg(null);
    setAppliedHeadlineStyle(null);
    setAppliedDescStyle(null);
    setDetectedDetails(null);
    setAppliedDetails(false);

    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/generate-copy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          addressLine1: props.addressLine1.trim() || null,
          city: props.city.trim() || null,
          stateProvince: props.stateProvince.trim() || null,
          postalCode: props.postalCode.trim() || null,
          countryCode: props.countryCode.trim().toUpperCase() || "US",
          propertyType:
            props.hasHostEnteredCapacity === false ? null : props.propertyType || "entire_home",
          maxGuests: props.hasHostEnteredCapacity === false ? null : props.maxGuests,
          bedrooms: props.hasHostEnteredCapacity === false ? null : props.bedrooms,
          beds: props.hasHostEnteredCapacity === false ? null : props.beds,
          bathrooms: props.hasHostEnteredCapacity === false ? null : props.bathrooms,
          amenities: props.hasHostEnteredAmenities === false ? [] : props.amenities,
          vacationExperiences: props.vacationExperiences,
          preferredStyle: preferredStyle(),
          extraNotes: extraNotes().trim() || null,
          currentTitle: props.currentTitle.trim() || null,
        }),
      });

      const data = (await res.json()) as {
        headlines?: HeadlineOption[];
        descriptions?: DescriptionOption[];
        nearbyHighlights?: string[];
        detectedPropertyDetails?: DetectedPropertyDetails | null;
        code?: string;
        error?: string;
      };

      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateMsg(
          data.error ||
            "To use this feature, you have to be a Host Plus member. Upgrade to Host Plus to use the AI Headline & Description Writer, plus get 10% off Listing Boosts and ads."
        );
        return;
      }

      if (!res.ok || !data.headlines || !data.descriptions) {
        setErrorMsg(data.error || "Unable to generate listing headlines and descriptions.");
        return;
      }

      setHeadlines(data.headlines);
      setDescriptions(data.descriptions);
      setNearbyHighlights(data.nearbyHighlights ?? []);
      actionFb.markDone("generate");
      const detected = data.detectedPropertyDetails ?? null;
      setDetectedDetails(detected);

      // On a fresh listing where the host hasn't edited Space & Amenities yet,
      // automatically apply verified HIGH/MEDIUM online matches so Tab 2 reflects the real unit specs right away.
      if (
        detected &&
        props.onApplyDetectedDetails &&
        props.hasHostEnteredCapacity === false &&
        (detected.confidence === "HIGH" || detected.confidence === "MEDIUM")
      ) {
        props.onApplyDetectedDetails(detected);
        setAppliedDetails(true);
      }
    } catch {
      setErrorMsg("Network error generating AI listing copy.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section class="card bg-base-100 border border-secondary/35 shadow-sm p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-bold text-base flex items-center gap-2">
            <Sparkles class="w-4 h-4 text-secondary" /> AI Headline &amp; Description Writer
          </h2>
          <p class="text-xs opacity-75 mt-0.5">
            Generate styled headlines &amp; descriptions and automatically look up your property's
            capacity and amenities online from real-estate and vacation rental listings.
          </p>
        </div>

        <button
          ref={generateBtnRef}
          type="button"
          class={`btn btn-sm gap-1.5 shrink-0 ${
            actionFb.isDone("generate") ? "btn-success" : "btn-secondary"
          } ${hostPlusGateMsg() ? "ring-2 ring-warning border-warning" : ""}`}
          disabled={generating()}
          onClick={() => void handleGenerate()}
        >
          <ActionLabel
            pending={generating()}
            done={actionFb.isDone("generate")}
            idle="Generate Headlines & Descriptions"
            pendingText="Writing Options..."
            doneText="Options Ready!"
            idleIcon={<Sparkles class="w-3.5 h-3.5" />}
          />
        </button>
      </div>

      {/* Anchored directly under Generate Headlines & Descriptions button */}
      <Show when={hostPlusGateMsg()}>
        {(gateText) => (
          <div role="status">
            <AnchoredPlusCallout
              plan="HOST_PLUS"
              featureName="AI Headline & Description Writer"
              headline="Host Plus Feature"
              detail={gateText()}
              subscribeLabel="Upgrade to Host Plus"
              anchorEl={generateBtnRef ?? null}
              pointerAlign="right"
              onDismiss={() => setHostPlusGateMsg(null)}
            />
          </div>
        )}
      </Show>

      {/* Style Focus Selector + Optional Host Notes */}
      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-semibold mr-1">Style focus:</span>
          <For each={STYLE_OPTIONS}>
            {(opt) => (
              <button
                type="button"
                class={`btn btn-xs ${
                  preferredStyle() === opt.id ? "btn-secondary" : "btn-outline"
                }`}
                onClick={() => setPreferredStyle(opt.id)}
              >
                {opt.label}
              </button>
            )}
          </For>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-center">
          <div class="rounded-box bg-base-200/70 border border-base-300 px-3 py-2 text-xs flex items-center gap-2">
            <MapPin class="w-3.5 h-3.5 text-secondary shrink-0" />
            <Show
              when={hasAddressContext()}
              fallback={
                <span class="opacity-75">
                  Enter your address above to include nearby attractions.
                </span>
              }
            >
              <span class="truncate">
                Location context: <strong>{locationSummary()}</strong>
              </span>
            </Show>
          </div>

          <input
            type="text"
            maxlength={500}
            aria-label="Optional extra details for AI copy"
            placeholder="Optional notes (e.g. newly remodeled kitchen, sunset patio, 5 min to trails)"
            class="input input-bordered input-xs w-full"
            value={extraNotes()}
            onInput={(e) => setExtraNotes(e.currentTarget.value)}
          />
        </div>
      </div>

      <Show when={errorMsg()}>
        <div role="alert" class="alert alert-error py-2 px-3 text-xs">
          <span>{errorMsg()}</span>
        </div>
      </Show>

      {/* Detected Capacity & Amenities from Online Real-Estate / Rental Listings */}
      <Show when={detectedDetails()}>
        {(details) => (
          <div class="rounded-box border border-secondary/35 bg-secondary/5 p-3 space-y-2 text-xs">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="space-y-0.5">
                <div class="font-bold flex flex-wrap items-center gap-1.5">
                  <Home class="w-3.5 h-3.5 text-secondary" />
                  Detected Property Capacity &amp; Amenities
                  <Show when={details().webGrounded}>
                    <span class="badge badge-success badge-outline badge-xs">Live Web Match</span>
                  </Show>
                  <Show when={!details().webGrounded}>
                    <span class="badge badge-ghost badge-xs">Estimated</span>
                  </Show>
                </div>
                <Show when={details().sourceSummary}>
                  <p class="text-[11px] opacity-75">Sources: {details().sourceSummary}</p>
                </Show>
              </div>
              <Show when={props.onApplyDetectedDetails}>
                <button
                  type="button"
                  class={`btn btn-xs gap-1 shrink-0 ${
                    appliedDetails() ? "btn-success" : "btn-secondary"
                  }`}
                  onClick={() => {
                    props.onApplyDetectedDetails?.(details());
                    setAppliedDetails(true);
                  }}
                >
                  <Check class="w-3 h-3" />
                  {appliedDetails() ? "Capacity & Amenities Applied" : "Apply Capacity & Amenities"}
                </button>
              </Show>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <Show when={details().propertyType}>
                <span class="badge badge-primary badge-outline badge-xs font-semibold">
                  {DETECTED_TYPE_LABELS[details().propertyType!] ?? details().propertyType}
                </span>
              </Show>
              <Show when={details().bedrooms !== null}>
                <span class="badge badge-ghost badge-xs font-semibold">
                  {details().bedrooms} {details().bedrooms === 1 ? "Bedroom" : "Bedrooms"}
                </span>
              </Show>
              <Show when={details().bathrooms !== null}>
                <span class="badge badge-ghost badge-xs font-semibold">
                  {details().bathrooms} {details().bathrooms === 1 ? "Bath" : "Baths"}
                </span>
              </Show>
              <Show when={details().beds !== null}>
                <span class="badge badge-ghost badge-xs font-semibold">
                  {details().beds} {details().beds === 1 ? "Bed" : "Beds"}
                </span>
              </Show>
              <Show when={details().maxGuests !== null}>
                <span class="badge badge-ghost badge-xs font-semibold">
                  Sleeps {details().maxGuests}
                </span>
              </Show>
              <For each={details().amenities}>
                {(id) => (
                  <span class="badge badge-secondary badge-outline badge-xs">
                    {DETECTED_AMENITY_LABELS[id] ?? id.replace(/_/g, " ")}
                  </span>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>

      {/* Nearby Attractions Considered */}
      <Show when={nearbyHighlights().length > 0}>
        <div class="flex flex-wrap items-center gap-1.5 pt-1">
          <span class="text-[11px] font-semibold opacity-70">
            Nearby attractions &amp; highlights considered:
          </span>
          <For each={nearbyHighlights()}>
            {(spot) => <span class="badge badge-outline badge-xs">{spot}</span>}
          </For>
        </div>
      </Show>

      {/* Generated Headline Options */}
      <Show when={headlines().length > 0}>
        <div class="space-y-2 pt-2 border-t border-base-200">
          <h3 class="text-xs font-bold uppercase tracking-wide opacity-75">
            Choose a Headline Style
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <For each={headlines()}>
              {(option) => {
                const isApplied = () => appliedHeadlineStyle() === option.style;
                return (
                  <div
                    class={`rounded-box border p-3 flex flex-col justify-between gap-2.5 ${
                      isApplied()
                        ? "border-success bg-success/5"
                        : "border-base-300 bg-base-100"
                    }`}
                  >
                    <div class="space-y-1.5">
                      <span class="badge badge-secondary badge-outline badge-xs">
                        {option.styleLabel}
                      </span>
                      <p class="text-sm font-semibold leading-snug">{option.text}</p>
                    </div>
                    <button
                      type="button"
                      class={`btn btn-xs w-full gap-1 ${
                        isApplied() ? "btn-success" : "btn-outline btn-primary"
                      }`}
                      onClick={() => {
                        props.onSelectHeadline(option.text);
                        setAppliedHeadlineStyle(option.style);
                      }}
                    >
                      <Show when={isApplied()}>
                        <Check class="w-3 h-3" />
                      </Show>
                      {isApplied() ? "Headline Applied" : "Use This Headline"}
                    </button>
                  </div>
                );
              }}
            </For>
          </div>
        </div>
      </Show>

      {/* Generated Description Options */}
      <Show when={descriptions().length > 0}>
        <div class="space-y-2 pt-2 border-t border-base-200">
          <h3 class="text-xs font-bold uppercase tracking-wide opacity-75">
            Choose a Description Style
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <For each={descriptions()}>
              {(option) => {
                const isApplied = () => appliedDescStyle() === option.style;
                return (
                  <div
                    class={`rounded-box border p-3 flex flex-col justify-between gap-2.5 ${
                      isApplied()
                        ? "border-success bg-success/5"
                        : "border-base-300 bg-base-100"
                    }`}
                  >
                    <div class="space-y-1.5">
                      <span class="badge badge-secondary badge-outline badge-xs">
                        {option.styleLabel}
                      </span>
                      <p class="text-[11px] opacity-70">{option.summary}</p>
                      <div
                        class="rich-text text-xs leading-relaxed max-h-44 overflow-y-auto rounded bg-base-200/50 p-2.5 border border-base-200"
                        // eslint-disable-next-line solid/no-innerhtml
                        innerHTML={sanitizeRichText(option.html)}
                      />
                    </div>
                    <button
                      type="button"
                      class={`btn btn-xs w-full gap-1 ${
                        isApplied() ? "btn-success" : "btn-outline btn-primary"
                      }`}
                      onClick={() => {
                        props.onSelectDescription(option.html);
                        setAppliedDescStyle(option.style);
                      }}
                    >
                      <Show when={isApplied()}>
                        <Check class="w-3 h-3" />
                      </Show>
                      {isApplied() ? "Description Applied" : "Use This Description"}
                    </button>
                  </div>
                );
              }}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}
