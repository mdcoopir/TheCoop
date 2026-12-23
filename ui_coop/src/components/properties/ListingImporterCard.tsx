import { Show, createEffect, createSignal } from "solid-js";
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  Globe,
  MapPin,
  Sparkles,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import type { BedType } from "~/lib/bed-configurations";

export type ListingImportSource = "VRBO" | "AIRBNB" | "ZILLOW";

export interface ImportedBedConfiguration {
  id?: string;
  bedType: BedType;
  quantity: number;
  sleepCapacity: number;
  roomLabel?: string | null;
}

export interface ImportedPropertyDraft {
  source: ListingImportSource;
  sourceUrl: string | null;
  title: string | null;
  descriptionHtml: string | null;
  propertyType: "entire_home" | "cabin" | "condo" | "private_room" | "villa" | null;
  addressLine1: string | null;
  city: string | null;
  stateProvince: string | null;
  postalCode: string | null;
  countryCode: string | null;
  lat: number | null;
  lng: number | null;
  maxGuests: number | null;
  bedrooms: number | null;
  beds: number | null;
  bedConfigurations?: ImportedBedConfiguration[];
  bathrooms: number | null;
  nightlyRateDollars: number | null;
  cleaningFeeDollars: number | null;
  amenities: string[];
  photoUrls: string[];
}

interface ListingImporterCardProps {
  getIdToken: () => Promise<string>;
  address: string;
  onImported: (draft: ImportedPropertyDraft) => void;
}

export default function ListingImporterCard(props: ListingImporterCardProps) {
  const [mode, setMode] = createSignal<"ADDRESS" | "URL" | "TEXT">("ADDRESS");
  const [importingSource, setImportingSource] = createSignal<ListingImportSource | null>(null);
  const [urlInput, setUrlInput] = createSignal("");
  const [textSource, setTextSource] = createSignal<ListingImportSource>("VRBO");
  const [rawTextInput, setRawTextInput] = createSignal("");
  const [photoUrlsInput, setPhotoUrlsInput] = createSignal("");
  const [importing, setImporting] = createSignal(false);
  const [mockSamplesEnabled, setMockSamplesEnabled] = createSignal(false);
  const [statusMessage, setStatusMessage] = createSignal<{
    type: "success" | "warning" | "error";
    text: string;
  } | null>(null);

  createEffect(
    () => true,
    () => {
      void (async () => {
        try {
          const token = await props.getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/properties/import-listing/config`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = (await res.json()) as { mockSamplesEnabled?: boolean };
            setMockSamplesEnabled(Boolean(data.mockSamplesEnabled));
          }
        } catch {
          // Non-critical
        }
      })();
    }
  );

  const summarizeImportedFields = (draft: ImportedPropertyDraft): string => {
    const parts: string[] = [];
    if (draft.title) parts.push("title");
    if (draft.descriptionHtml) parts.push("description");
    if (draft.city || draft.addressLine1) parts.push("location");
    if (draft.bedrooms !== null || draft.bathrooms !== null) parts.push("rooms");
    if (draft.bedConfigurations && draft.bedConfigurations.length > 0) {
      const totalBeds = draft.bedConfigurations.reduce((s, b) => s + b.quantity, 0);
      const totalGuests = draft.bedConfigurations.reduce(
        (s, b) => s + b.quantity * b.sleepCapacity,
        0
      );
      parts.push(`${totalBeds} bed${totalBeds === 1 ? "" : "s"} (sleeps ${totalGuests})`);
    }
    if (draft.nightlyRateDollars !== null) parts.push("nightly rate");
    if (draft.amenities.length > 0) parts.push(`${draft.amenities.length} amenities`);
    if (draft.photoUrls.length > 0) {
      parts.push(`${draft.photoUrls.length} photo${draft.photoUrls.length === 1 ? "" : "s"}`);
    }
    return parts.length > 0
      ? `Imported ${parts.join(", ")} from ${draft.source}. Review and adjust any fields below before saving.`
      : `Completed import from ${draft.source}. Review and fill in any remaining details below.`;
  };

  const runAddressImport = async (source: ListingImportSource) => {
    const targetAddress = props.address.trim();
    if (targetAddress.length < 5) {
      setStatusMessage({
        type: "error",
        text: "Enter your street address, city, and state in the Property Address section above first.",
      });
      return;
    }

    setImporting(true);
    setImportingSource(source);
    setStatusMessage(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/import-listing`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "ADDRESS",
          source,
          address: targetAddress,
        }),
      });
      const data = (await res.json()) as {
        draft?: ImportedPropertyDraft;
        blockedBySite?: boolean;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setStatusMessage({
          type: "error",
          text: data.error || `Unable to import from ${source} for that address.`,
        });
        return;
      }

      props.onImported(data.draft);

      if (data.blockedBySite) {
        setTextSource(source);
        setStatusMessage({
          type: "warning",
          text:
            data.warnings?.[0] ||
            `${source} restricted automated access for that address. You can still import using the Listing URL or Paste Text & Photos tabs.`,
        });
        return;
      }

      setStatusMessage({
        type: data.warnings && data.warnings.length > 0 ? "warning" : "success",
        text:
          data.warnings && data.warnings.length > 0
            ? data.warnings[0]!
            : summarizeImportedFields(data.draft),
      });
    } catch {
      setStatusMessage({
        type: "error",
        text: `Network error importing from ${source}.`,
      });
    } finally {
      setImporting(false);
      setImportingSource(null);
    }
  };

  const runUrlImport = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? urlInput()).trim();
    if (!targetUrl) {
      setStatusMessage({
        type: "error",
        text: "Paste a Vrbo, Airbnb, or Zillow listing URL first.",
      });
      return;
    }
    if (overrideUrl) setUrlInput(overrideUrl);

    setImporting(true);
    setStatusMessage(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/import-listing`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: "URL", url: targetUrl }),
      });
      const data = (await res.json()) as {
        draft?: ImportedPropertyDraft;
        blockedBySite?: boolean;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setStatusMessage({
          type: "error",
          text: data.error || "Unable to import from that URL.",
        });
        return;
      }

      if (data.blockedBySite) {
        setTextSource(data.draft.source);
        setMode("TEXT");
        setStatusMessage({
          type: "warning",
          text:
            data.warnings?.[0] ||
            `${data.draft.source} restricted automated fetching on this page. Paste your listing text and photo URLs below to import it right away.`,
        });
        return;
      }

      props.onImported(data.draft);
      setStatusMessage({
        type: data.warnings && data.warnings.length > 0 ? "warning" : "success",
        text:
          data.warnings && data.warnings.length > 0
            ? data.warnings[0]!
            : summarizeImportedFields(data.draft),
      });
    } catch {
      setStatusMessage({
        type: "error",
        text: "Network error importing listing data.",
      });
    } finally {
      setImporting(false);
    }
  };

  const runTextImport = async () => {
    const rawText = rawTextInput().trim();
    if (rawText.length < 20) {
      setStatusMessage({
        type: "error",
        text: "Paste at least 20 characters of your listing description or details.",
      });
      return;
    }

    const photoUrls = photoUrlsInput()
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    setImporting(true);
    setStatusMessage(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/import-listing`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "TEXT",
          source: textSource(),
          rawText,
          photoUrls,
        }),
      });
      const data = (await res.json()) as {
        draft?: ImportedPropertyDraft;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setStatusMessage({
          type: "error",
          text: data.error || "Unable to parse listing text.",
        });
        return;
      }

      props.onImported(data.draft);
      setStatusMessage({
        type: "success",
        text: summarizeImportedFields(data.draft),
      });
    } catch {
      setStatusMessage({
        type: "error",
        text: "Network error parsing listing text.",
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <section class="card bg-base-100 border-2 border-primary/25 shadow-sm p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-bold text-base flex items-center gap-2">
            <Download class="w-4 h-4 text-primary" /> Import from Vrbo, Airbnb, or Zillow
          </h2>
          <p class="text-xs opacity-75 mt-0.5">
            Pull your description, room details, amenities, and photos using the address above — or
            paste a direct listing URL.
          </p>
        </div>

        <div class="join">
          <button
            type="button"
            class={`btn btn-xs join-item gap-1 ${
              mode() === "ADDRESS" ? "btn-primary" : "btn-outline"
            }`}
            onClick={() => setMode("ADDRESS")}
          >
            <MapPin class="w-3 h-3" /> By Address
          </button>
          <button
            type="button"
            class={`btn btn-xs join-item gap-1 ${
              mode() === "URL" ? "btn-primary" : "btn-outline"
            }`}
            onClick={() => setMode("URL")}
          >
            <Globe class="w-3 h-3" /> Listing URL
          </button>
          <button
            type="button"
            class={`btn btn-xs join-item gap-1 ${
              mode() === "TEXT" ? "btn-primary" : "btn-outline"
            }`}
            onClick={() => setMode("TEXT")}
          >
            <ClipboardPaste class="w-3 h-3" /> Paste Text &amp; Photos
          </button>
        </div>
      </div>

      {/* MODE 1: USES ADDRESS ENTERED ABOVE + 3 DEDICATED SOURCE BUTTONS */}
      <Show when={mode() === "ADDRESS"}>
        <div class="space-y-3">
          <div class="rounded-box bg-base-200/70 border border-base-300 px-3 py-2 text-xs flex items-center gap-2">
            <MapPin class="w-3.5 h-3.5 text-primary shrink-0" />
            <Show
              when={props.address.trim().length >= 5}
              fallback={
                <span class="opacity-75">
                  Enter your street address, city, and state above, then click one of the import
                  buttons below.
                </span>
              }
            >
              <span>
                Using address above: <strong>{props.address.trim()}</strong>
              </span>
            </Show>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-primary btn-sm gap-1.5"
              disabled={importing()}
              onClick={() => void runAddressImport("VRBO")}
            >
              <Show
                when={importingSource() !== "VRBO"}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Download class="w-3.5 h-3.5" />
              </Show>
              {importingSource() === "VRBO" ? "Importing Vrbo..." : "Import from Vrbo"}
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-sm gap-1.5"
              disabled={importing()}
              onClick={() => void runAddressImport("AIRBNB")}
            >
              <Show
                when={importingSource() !== "AIRBNB"}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Download class="w-3.5 h-3.5" />
              </Show>
              {importingSource() === "AIRBNB" ? "Importing Airbnb..." : "Import from Airbnb"}
            </button>

            <button
              type="button"
              class="btn btn-accent btn-sm gap-1.5"
              disabled={importing()}
              onClick={() => void runAddressImport("ZILLOW")}
            >
              <Show
                when={importingSource() !== "ZILLOW"}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Download class="w-3.5 h-3.5" />
              </Show>
              {importingSource() === "ZILLOW" ? "Importing Zillow..." : "Import from Zillow"}
            </button>
          </div>

          <p class="text-[11px] opacity-70">
            Have the direct listing link instead? Switch to{" "}
            <button
              type="button"
              class="link link-primary font-medium"
              onClick={() => setMode("URL")}
            >
              Listing URL
            </button>{" "}
            to paste a Vrbo, Airbnb, or Zillow URL directly.
          </p>
        </div>
      </Show>

      {/* MODE 2: BY LISTING URL */}
      <Show when={mode() === "URL"}>
        <div class="space-y-2.5">
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              placeholder="https://www.vrbo.com/... , https://www.airbnb.com/rooms/... , or https://www.zillow.com/homedetails/..."
              aria-label="Vrbo, Airbnb, or Zillow listing URL"
              class="input input-bordered input-sm flex-1"
              value={urlInput()}
              onInput={(e) => setUrlInput(e.currentTarget.value)}
            />
            <button
              type="button"
              class="btn btn-primary btn-sm gap-1.5 shrink-0"
              disabled={importing()}
              onClick={() => void runUrlImport()}
            >
              <Show
                when={!importing()}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Download class="w-3.5 h-3.5" />
              </Show>
              {importing() ? "Importing..." : "Import Listing"}
            </button>
          </div>

          <p class="text-[11px] opacity-70">
            Supports public <strong>vrbo.com</strong>, <strong>airbnb.com</strong>, and{" "}
            <strong>zillow.com</strong> URLs. If a site blocks automated fetching, switch to{" "}
            <button
              type="button"
              class="link link-primary font-medium"
              onClick={() => setMode("TEXT")}
            >
              Paste Text &amp; Photos
            </button>
            .
          </p>

          <Show when={mockSamplesEnabled()}>
            <div class="space-y-1.5 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[11px] font-semibold opacity-70">Test Environment Samples:</span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://vrbo/sedona-retreat")}
                >
                  Try Vrbo Sample
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://airbnb/malibu-villa")}
                >
                  Try Airbnb Sample
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://zillow/aspen-cabin")}
                >
                  Try Zillow Sample
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[11px] font-semibold opacity-70">
                  257 Clubhouse Dr. #13 (Branson, MO):
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://vrbo/branson-clubhouse-13")}
                >
                  Branson Vrbo
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://airbnb/branson-clubhouse-13")}
                >
                  Branson Airbnb
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs border border-base-300"
                  disabled={importing()}
                  onClick={() => void runUrlImport("mock://zillow/branson-clubhouse-13")}
                >
                  Branson Zillow
                </button>
              </div>
            </div>
          </Show>
        </div>
      </Show>

      {/* MODE 3: PASTE LISTING TEXT & PHOTOS */}
      <Show when={mode() === "TEXT"}>
        <div class="space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold">Source site:</span>
            {(["VRBO", "AIRBNB", "ZILLOW"] as const).map((src) => (
              <button
                type="button"
                class={`btn btn-xs ${textSource() === src ? "btn-primary" : "btn-outline"}`}
                onClick={() => setTextSource(src)}
              >
                {src === "VRBO" ? "Vrbo" : src === "AIRBNB" ? "Airbnb" : "Zillow"}
              </button>
            ))}
          </div>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">
              Paste your listing title, description, room counts, and amenities
            </span>
            <textarea
              rows={4}
              placeholder="Copy and paste text from your Vrbo, Airbnb, or Zillow listing page..."
              class="textarea textarea-bordered textarea-sm w-full"
              value={rawTextInput()}
              onInput={(e) => setRawTextInput(e.currentTarget.value)}
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">
              Photo URLs to import (optional, one https:// image link per line)
            </span>
            <textarea
              rows={2}
              placeholder={"https://example.com/living-room.jpg\nhttps://example.com/patio.jpg"}
              class="textarea textarea-bordered textarea-sm w-full font-mono text-xs"
              value={photoUrlsInput()}
              onInput={(e) => setPhotoUrlsInput(e.currentTarget.value)}
            />
          </label>

          <div class="flex justify-end">
            <button
              type="button"
              class="btn btn-primary btn-sm gap-1.5"
              disabled={importing()}
              onClick={() => void runTextImport()}
            >
              <Show
                when={!importing()}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Sparkles class="w-3.5 h-3.5" />
              </Show>
              {importing() ? "Parsing..." : "Parse & Fill Form"}
            </button>
          </div>
        </div>
      </Show>

      <Show when={statusMessage()}>
        {(msg) => (
          <div
            role="status"
            class={`alert py-2 px-3 text-xs ${
              msg().type === "success"
                ? "alert-success"
                : msg().type === "warning"
                ? "alert-warning"
                : "alert-error"
            }`}
          >
            <Show when={msg().type === "success"}>
              <CheckCircle2 class="w-4 h-4 shrink-0" />
            </Show>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>
    </section>
  );
}
