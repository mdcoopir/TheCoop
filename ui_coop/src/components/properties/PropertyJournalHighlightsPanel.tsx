import { For, Show, createEffect, createSignal } from "solid-js";
import {
  Check,
  Crown,
  ExternalLink,
  Quote,
  Sparkles,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export interface PropertyJournalHighlightItem {
  id: string;
  journalId: string | null;
  headline: string;
  highlightText: string;
  guestFirstName: string | null;
  stayMonthLabel: string | null;
  isSelected: boolean;
  displayOrder: number;
  createdAt?: string;
}

interface PropertyJournalHighlightsPanelProps {
  propertyId: string;
  propertyTitle: string;
  isHostPlus: boolean;
  getIdToken: () => Promise<string>;
  onClose: () => void;
  showPreviewLink?: boolean;
  anchorEl?: HTMLElement | null;
  onSelectionSaved?: (
    selectedCount: number,
    selectedHighlights: PropertyJournalHighlightItem[]
  ) => void;
}

export default function PropertyJournalHighlightsPanel(
  props: PropertyJournalHighlightsPanelProps
) {
  const [loading, setLoading] = createSignal(false);
  const [extracting, setExtracting] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const actionFb = createActionFeedback();
  const [highlights, setHighlights] = createSignal<PropertyJournalHighlightItem[]>([]);
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const [sharedJournalCount, setSharedJournalCount] = createSignal<number>(0);
  const [maxSelected, setMaxSelected] = createSignal<number>(8);
  const [hostPlusGateRequired, setHostPlusGateRequired] = createSignal<boolean>(
    !props.isHostPlus
  );
  const [notice, setNotice] = createSignal<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const loadHighlights = async (propertyId: string) => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/journal-highlights`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        isHostPlus?: boolean;
        maxSelected?: number;
        sharedJournalCount?: number;
        highlights?: PropertyJournalHighlightItem[];
        error?: string;
      };
      if (!res.ok) {
        setNotice({
          type: "error",
          text: data.error || "Unable to load trip journal highlights.",
        });
        return;
      }

      const items = data.highlights ?? [];
      setHighlights(items);
      setSelectedIds(items.filter((h) => h.isSelected).map((h) => h.id));
      setSharedJournalCount(data.sharedJournalCount ?? 0);
      setMaxSelected(data.maxSelected ?? 8);
      if (data.isHostPlus === false) {
        setHostPlusGateRequired(true);
      }
    } catch {
      setNotice({
        type: "error",
        text: "Network error loading trip journal highlights.",
      });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => ({ id: props.propertyId, hostPlus: props.isHostPlus }),
    ({ id, hostPlus }) => {
      setHostPlusGateRequired(!hostPlus);
      if (hostPlus && id) {
        void loadHighlights(id);
      }
    }
  );

  const handleExtractHighlights = async () => {
    if (!props.isHostPlus) {
      setHostPlusGateRequired(true);
      return;
    }

    setExtracting(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/journal-highlights/extract`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as {
        code?: string;
        error?: string;
        message?: string;
        generatedCount?: number;
        sharedJournalCount?: number;
        extractionMode?: "AI" | "FALLBACK";
        highlights?: PropertyJournalHighlightItem[];
      };

      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateRequired(true);
        return;
      }
      if (!res.ok) {
        setNotice({
          type: "error",
          text: data.error || "Failed to extract trip journal highlights.",
        });
        return;
      }

      const items = data.highlights ?? [];
      setHighlights(items);
      setSelectedIds(items.filter((h) => h.isSelected).map((h) => h.id));
      if (typeof data.sharedJournalCount === "number") {
        setSharedJournalCount(data.sharedJournalCount);
      }

      if (data.message) {
        setNotice({ type: "info", text: data.message });
      } else if ((data.generatedCount ?? 0) > 0) {
        setNotice({
          type: "success",
          text: `Pulled ${data.generatedCount} highlight${
            data.generatedCount === 1 ? "" : "s"
          } from guest trip journals. Check the ones you want to show on your property page and click Save.`,
        });
      } else {
        setNotice({
          type: "info",
          text: "No new unique highlights were found beyond the ones already listed.",
        });
      }
    } catch {
      setNotice({
        type: "error",
        text: "Network error pulling AI highlights.",
      });
    } finally {
      setExtracting(false);
    }
  };

  const toggleHighlight = (highlightId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(highlightId)) {
        return prev.filter((id) => id !== highlightId);
      }
      if (prev.length >= maxSelected()) {
        setNotice({
          type: "info",
          text: `You can display up to ${maxSelected()} highlights on your property page.`,
        });
        return prev;
      }
      return [...prev, highlightId];
    });
  };

  const handleSaveSelection = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${props.propertyId}/journal-highlights/selection`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ selectedIds: selectedIds() }),
        }
      );
      const data = (await res.json()) as {
        code?: string;
        error?: string;
        highlights?: PropertyJournalHighlightItem[];
        selectedCount?: number;
      };

      if (res.status === 403 && data.code === "HOST_PLUS_REQUIRED") {
        setHostPlusGateRequired(true);
        return;
      }
      if (!res.ok) {
        setNotice({
          type: "error",
          text: data.error || "Unable to save selected highlights.",
        });
        return;
      }

      const items = data.highlights ?? [];
      const selectedItems = items.filter((h) => h.isSelected);
      const count = data.selectedCount ?? selectedItems.length;
      setHighlights(items);
      setSelectedIds(selectedItems.map((h) => h.id));
      props.onSelectionSaved?.(count, selectedItems);
      actionFb.markDone("save");
      setNotice({
        type: "success",
        text:
          count > 0
            ? `Saved! ${count} highlight${count === 1 ? "" : "s"} ${
                count === 1 ? "is" : "are"
              } now displayed in "What customers are saying" on ${props.propertyTitle}.`
            : `Cleared highlights from "What customers are saying" on ${props.propertyTitle}.`,
      });
    } catch {
      setNotice({
        type: "error",
        text: "Network error saving selected highlights.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="mt-3 pt-3 border-t border-base-200 space-y-3">
      <Show
        when={!hostPlusGateRequired()}
        fallback={
          <AnchoredPlusCallout
            plan="HOST_PLUS"
            featureName="AI Trip Journal Highlights"
            headline="Host Plus Membership Required"
            detail="You need to be a Host Plus member to use AI to pull highlights from guest trip journals and showcase them on your property page."
            subscribeLabel="Upgrade to Host Plus"
            anchorEl={props.anchorEl ?? null}
            pointerAlign="left"
            onDismiss={props.onClose}
          />
        }
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-bold flex items-center gap-1.5">
              <Sparkles class="w-3.5 h-3.5 text-primary" />
              AI Trip Journal Highlights
            </span>
            <span class="badge badge-primary badge-xs gap-1">
              <Crown class="w-2.5 h-2.5" /> Host Plus
            </span>
            <span class="text-[11px] opacity-70">
              {sharedJournalCount()} shared guest trip{" "}
              {sharedJournalCount() === 1 ? "journal" : "journals"}
            </span>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="btn btn-primary btn-xs gap-1"
              disabled={extracting() || loading()}
              onClick={() => void handleExtractHighlights()}
            >
              <Show
                when={!extracting()}
                fallback={<span class="loading loading-spinner loading-xs" />}
              >
                <Sparkles class="w-3 h-3" />
              </Show>
              {extracting() ? "Pulling Highlights..." : "Pull AI Highlights"}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              onClick={props.onClose}
            >
              Close
            </button>
          </div>
        </div>

        <p class="text-[11px] opacity-75">
          AI reads shared guest trip journals for this property and suggests standout quotes.
          Select up to {maxSelected()} highlights to display in the &ldquo;What customers are
          saying&rdquo; section of your property page.
        </p>

        <Show when={notice()}>
          {(msg) => (
            <div
              class={`alert py-2 px-3 text-xs ${
                msg().type === "success"
                  ? "alert-success"
                  : msg().type === "error"
                  ? "alert-error"
                  : "alert-info"
              }`}
            >
              <span>{msg().text}</span>
            </div>
          )}
        </Show>

        <Show
          when={!loading()}
          fallback={<div class="skeleton h-24 w-full rounded-box" />}
        >
          <Show
            when={highlights().length > 0}
            fallback={
              <div class="rounded-box bg-base-200/70 border border-base-300 p-4 text-center space-y-1.5">
                <p class="text-xs font-semibold">No highlights extracted yet</p>
                <p class="text-[11px] opacity-75">
                  Click <strong>Pull AI Highlights</strong> above to scan shared guest trip
                  journals for standout memories you can feature on your listing.
                </p>
              </div>
            }
          >
            <div class="space-y-2 max-h-80 overflow-y-auto pr-1">
              <For each={highlights()}>
                {(item) => {
                  const isChecked = () => selectedIds().includes(item.id);
                  return (
                    <label
                      class={`flex items-start gap-2.5 p-3 rounded-box border cursor-pointer transition-colors ${
                        isChecked()
                          ? "border-primary bg-primary/5"
                          : "border-base-300 bg-base-100 hover:bg-base-200/40"
                      }`}
                    >
                      <input
                        type="checkbox"
                        class="checkbox checkbox-primary checkbox-xs mt-1"
                        checked={isChecked()}
                        onChange={() => toggleHighlight(item.id)}
                      />
                      <div class="flex-1 min-w-0 space-y-1">
                        <div class="flex flex-wrap items-center justify-between gap-1.5">
                          <span class="text-xs font-bold">{item.headline}</span>
                          <Show when={isChecked()}>
                            <span class="badge badge-success badge-xs gap-0.5">
                              <Check class="w-2.5 h-2.5" /> Selected
                            </span>
                          </Show>
                        </div>
                        <p class="text-xs opacity-85 leading-relaxed flex items-start gap-1">
                          <Quote class="w-3 h-3 shrink-0 mt-0.5 opacity-50" />
                          <span>&ldquo;{item.highlightText}&rdquo;</span>
                        </p>
                        <Show when={item.guestFirstName || item.stayMonthLabel}>
                          <p class="text-[11px] opacity-60">
                            &mdash; {item.guestFirstName ?? "Guest"}
                            <Show when={item.stayMonthLabel}>
                              {(month) => <> &middot; {month()}</>}
                            </Show>
                          </p>
                        </Show>
                      </div>
                    </label>
                  );
                }}
              </For>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-base-200">
              <span class="text-[11px] opacity-75">
                <strong>{selectedIds().length}</strong> of {maxSelected()} selected for your
                property page
              </span>
              <div class="flex items-center gap-2">
                <Show when={props.showPreviewLink !== false}>
                  <a
                    href={`/properties/${props.propertyId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-ghost btn-xs gap-1"
                  >
                    Preview Page <ExternalLink class="w-3 h-3" />
                  </a>
                </Show>
                <button
                  type="button"
                  class={`btn btn-xs gap-1 ${actionFb.isDone("save") ? "btn-success" : "btn-primary"}`}
                  disabled={saving()}
                  onClick={() => void handleSaveSelection()}
                >
                  <ActionLabel
                    pending={saving()}
                    done={actionFb.isDone("save")}
                    idle="Save to Property Page"
                    pendingText="Saving..."
                    doneText="Saved!"
                    idleIcon={<Check class="w-3 h-3" />}
                  />
                </button>
              </div>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
