import { For, Show, createSignal } from "solid-js";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Star,
  Trash2,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  MONTH_OPTIONS,
  formatSeasonWindow,
  getMaxDaysForMonth,
  isDateInPhotoSeason,
  resolveOrderedPhotosForSeason,
  type GalleryPhotoLike,
  type PropertyPhotoSeason,
} from "~/lib/seasonal-photos";

interface SeasonalPhotosManagerProps {
  propertyId?: string;
  photos: GalleryPhotoLike[];
  seasons: PropertyPhotoSeason[];
  getIdToken?: () => Promise<string>;
  onSeasonsChange: (next: PropertyPhotoSeason[]) => void;
}

const SEASON_PRESETS = [
  { name: "Winter", startMonth: 12, startDay: 1, endMonth: 2, endDay: 28 },
  { name: "Spring", startMonth: 3, startDay: 1, endMonth: 5, endDay: 31 },
  { name: "Summer", startMonth: 6, startDay: 1, endMonth: 8, endDay: 31 },
  { name: "Fall", startMonth: 9, startDay: 1, endMonth: 11, endDay: 30 },
  { name: "Holiday", startMonth: 11, startDay: 15, endMonth: 1, endDay: 5 },
];

export default function SeasonalPhotosManager(props: SeasonalPhotosManagerProps) {
  const [editorOpen, setEditorOpen] = createSignal(false);
  const [editingSeasonId, setEditingSeasonId] = createSignal<string | null>(null);
  const [name, setName] = createSignal("");
  const [startMonth, setStartMonth] = createSignal(6);
  const [startDay, setStartDay] = createSignal(1);
  const [endMonth, setEndMonth] = createSignal(8);
  const [endDay, setEndDay] = createSignal(31);
  const [draftPhotoOrder, setDraftPhotoOrder] = createSignal<string[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [deletingId, setDeletingId] = createSignal<string | null>(null);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const actionFb = createActionFeedback();

  const startDayOptions = () =>
    Array.from({ length: getMaxDaysForMonth(startMonth()) }, (_, i) => i + 1);
  const endDayOptions = () =>
    Array.from({ length: getMaxDaysForMonth(endMonth()) }, (_, i) => i + 1);

  const wrapsYear = () => startMonth() * 100 + startDay() > endMonth() * 100 + endDay();

  const buildOrderWithAllPhotos = (preferredIds: string[]): string[] => {
    const validIds = new Set(props.photos.map((p) => p.id));
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const id of preferredIds) {
      if (validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    for (const p of props.photos) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        ordered.push(p.id);
      }
    }
    return ordered;
  };

  const draftOrderedPhotos = () => {
    const ids = buildOrderWithAllPhotos(draftPhotoOrder());
    const byId = new Map(props.photos.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is GalleryPhotoLike => Boolean(p));
  };

  const openNewSeasonForm = () => {
    setEditingSeasonId(null);
    setName("");
    setStartMonth(6);
    setStartDay(1);
    setEndMonth(8);
    setEndDay(31);
    setDraftPhotoOrder(props.photos.map((p) => p.id));
    setFeedback(null);
    setEditorOpen(true);
  };

  const openEditSeasonForm = (season: PropertyPhotoSeason) => {
    setEditingSeasonId(season.id);
    setName(season.name);
    setStartMonth(season.startMonth);
    setStartDay(season.startDay);
    setEndMonth(season.endMonth);
    setEndDay(season.endDay);
    const ordered = resolveOrderedPhotosForSeason(props.photos, season).map((p) => p.id);
    setDraftPhotoOrder(ordered);
    setFeedback(null);
    setEditorOpen(true);
  };

  const handleSetSeasonHero = (photoId: string) => {
    const current = buildOrderWithAllPhotos(draftPhotoOrder());
    setDraftPhotoOrder([photoId, ...current.filter((id) => id !== photoId)]);
  };

  const handleMoveSeasonPhoto = (index: number, delta: -1 | 1) => {
    const current = buildOrderWithAllPhotos(draftPhotoOrder());
    const target = index + delta;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    const tmp = next[index]!;
    next[index] = next[target]!;
    next[target] = tmp;
    setDraftPhotoOrder(next);
  };

  const handleSaveSeason = async () => {
    const trimmedName = name().trim();
    if (!trimmedName) {
      setFeedback({ type: "error", text: "Enter a name for this season (e.g., Winter or Summer)." });
      return;
    }

    const order = buildOrderWithAllPhotos(draftPhotoOrder());
    const heroPhotoId = order[0] ?? null;

    // Draft mode (List Your Property before listing is created): persist locally in form state
    if (!props.propertyId || !props.getIdToken) {
      const existingId = editingSeasonId();
      const localSeason: PropertyPhotoSeason = {
        id:
          existingId ??
          `draft-season-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmedName,
        startMonth: startMonth(),
        startDay: startDay(),
        endMonth: endMonth(),
        endDay: endDay(),
        heroPhotoId,
        photoOrder: order,
        displayOrder: existingId
          ? props.seasons.find((s) => s.id === existingId)?.displayOrder ?? props.seasons.length
          : props.seasons.length,
      };
      const nextList = existingId
        ? props.seasons.map((s) => (s.id === existingId ? localSeason : s))
        : [...props.seasons, localSeason];
      props.onSeasonsChange(nextList);
      actionFb.markDone("saveSeason");
      setEditorOpen(false);
      setEditingSeasonId(null);
      setFeedback({
        type: "success",
        text: `Saved "${localSeason.name}" (${formatSeasonWindow(localSeason)}) — will be applied when you create your listing.`,
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const existingId = editingSeasonId();
      const endpoint = existingId
        ? `${getApiBaseUrl()}/api/uploads/property-photos/${props.propertyId}/seasons/${existingId}`
        : `${getApiBaseUrl()}/api/uploads/property-photos/${props.propertyId}/seasons`;

      const res = await fetch(endpoint, {
        method: existingId ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: trimmedName,
          startMonth: startMonth(),
          startDay: startDay(),
          endMonth: endMonth(),
          endDay: endDay(),
          heroPhotoId,
          photoOrder: order,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        season?: PropertyPhotoSeason;
        error?: string;
      };
      if (!res.ok || !data.season) {
        setFeedback({ type: "error", text: data.error || "Unable to save photo season." });
        return;
      }

      const saved = data.season;
      const nextList = existingId
        ? props.seasons.map((s) => (s.id === existingId ? saved : s))
        : [...props.seasons, saved];
      props.onSeasonsChange(nextList);
      actionFb.markDone("saveSeason");
      setEditorOpen(false);
      setEditingSeasonId(null);
      setFeedback({
        type: "success",
        text: `Saved "${saved.name}" (${formatSeasonWindow(saved)}) hero photo & gallery order.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving photo season." });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSeason = async (season: PropertyPhotoSeason) => {
    if (!props.propertyId || !props.getIdToken) {
      props.onSeasonsChange(props.seasons.filter((s) => s.id !== season.id));
      if (editingSeasonId() === season.id) {
        setEditorOpen(false);
        setEditingSeasonId(null);
      }
      setFeedback({ type: "success", text: `Deleted "${season.name}" photo season.` });
      return;
    }

    setDeletingId(season.id);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/uploads/property-photos/${props.propertyId}/seasons/${season.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to delete photo season." });
        return;
      }
      props.onSeasonsChange(props.seasons.filter((s) => s.id !== season.id));
      if (editingSeasonId() === season.id) {
        setEditorOpen(false);
        setEditingSeasonId(null);
      }
      setFeedback({ type: "success", text: `Deleted "${season.name}" photo season.` });
    } catch {
      setFeedback({ type: "error", text: "Network error deleting photo season." });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section class="card bg-base-100 border border-base-300 shadow-sm p-6 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-bold text-base flex items-center gap-2">
            <CalendarRange class="w-4 h-4 text-primary" /> Seasonal Hero Photo &amp; Gallery Order
          </h2>
          <p class="text-xs opacity-75 mt-0.5">
            Define custom seasons (recurring annually) to show a different hero photo and photo
            order during each season &mdash; both on your listing page and when guests search dates
            in that season.
          </p>
        </div>

        <Show when={props.photos.length > 0 && !editorOpen()}>
          <button
            type="button"
            class="btn btn-primary btn-outline btn-xs gap-1 shrink-0"
            onClick={openNewSeasonForm}
          >
            <Plus class="w-3.5 h-3.5" /> Add Season
          </button>
        </Show>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div
            role={msg().type === "error" ? "alert" : "status"}
            class={`alert py-2 px-3 text-xs ${
              msg().type === "success" ? "alert-success" : "alert-error"
            }`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={props.photos.length > 0}
        fallback={
          <div class="rounded-box bg-base-200/70 border border-base-300 p-4 text-xs opacity-75">
            Upload at least one property photo above to set up seasonal hero photos and custom
            gallery orders.
          </div>
        }
      >
        {/* Create / Edit Season Form */}
        <Show when={editorOpen()}>
          <div class="rounded-box border border-primary/40 bg-primary/5 p-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-bold text-sm">
                {editingSeasonId() ? "Edit Photo Season" : "New Photo Season"}
              </h3>
              <div class="flex flex-wrap items-center gap-1">
                <span class="text-[11px] opacity-70 mr-1">Quick presets:</span>
                <For each={SEASON_PRESETS}>
                  {(preset) => (
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs text-[11px] border border-base-300"
                      onClick={() => {
                        setName(preset.name);
                        setStartMonth(preset.startMonth);
                        setStartDay(preset.startDay);
                        setEndMonth(preset.endMonth);
                        setEndDay(preset.endDay);
                      }}
                    >
                      {preset.name}
                    </button>
                  )}
                </For>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Season Name *</span>
                <input
                  type="text"
                  maxlength={80}
                  placeholder="e.g. Winter Ski Season"
                  class="input input-bordered input-sm w-full"
                  value={name()}
                  onInput={(e) => setName(e.currentTarget.value)}
                />
              </label>

              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Starts (Every Year)</span>
                <div class="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Season start month"
                    class="select select-bordered select-sm w-full"
                    value={startMonth()}
                    onChange={(e) => {
                      const m = Number(e.currentTarget.value);
                      setStartMonth(m);
                      const max = getMaxDaysForMonth(m);
                      if (startDay() > max) setStartDay(max);
                    }}
                  >
                    <For each={MONTH_OPTIONS}>
                      {(m) => <option value={m.value}>{m.fullLabel}</option>}
                    </For>
                  </select>
                  <select
                    aria-label="Season start day"
                    class="select select-bordered select-sm w-full"
                    value={startDay()}
                    onChange={(e) => setStartDay(Number(e.currentTarget.value))}
                  >
                    <For each={startDayOptions()}>
                      {(d) => <option value={d}>{d}</option>}
                    </For>
                  </select>
                </div>
              </div>

              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Ends (Every Year)</span>
                <div class="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Season end month"
                    class="select select-bordered select-sm w-full"
                    value={endMonth()}
                    onChange={(e) => {
                      const m = Number(e.currentTarget.value);
                      setEndMonth(m);
                      const max = getMaxDaysForMonth(m);
                      if (endDay() > max) setEndDay(max);
                    }}
                  >
                    <For each={MONTH_OPTIONS}>
                      {(m) => <option value={m.value}>{m.fullLabel}</option>}
                    </For>
                  </select>
                  <select
                    aria-label="Season end day"
                    class="select select-bordered select-sm w-full"
                    value={endDay()}
                    onChange={(e) => setEndDay(Number(e.currentTarget.value))}
                  >
                    <For each={endDayOptions()}>
                      {(d) => <option value={d}>{d}</option>}
                    </For>
                  </select>
                </div>
              </div>
            </div>

            <Show when={wrapsYear()}>
              <p class="text-[11px] opacity-80">
                This season wraps across New Year (
                <strong>
                  {formatSeasonWindow({
                    startMonth: startMonth(),
                    startDay: startDay(),
                    endMonth: endMonth(),
                    endDay: endDay(),
                  })}
                </strong>
                ).
              </p>
            </Show>

            {/* Seasonal Hero Photo & Order Grid */}
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-semibold">
                  Season Hero Photo &amp; Gallery Order (Photo #1 is the Hero / Cover Photo)
                </span>
                <span class="text-[11px] opacity-70">
                  Click <strong>Set Hero</strong> or use arrows to reorder
                </span>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                <For each={draftOrderedPhotos()}>
                  {(photo, idx) => (
                    <div
                      class={`card bg-base-100 border overflow-hidden ${
                        idx() === 0 ? "border-primary ring-2 ring-primary/40" : "border-base-300"
                      }`}
                    >
                      <figure class="h-24 bg-base-200 relative">
                        <img
                          src={photo.storageUrl}
                          alt={photo.caption ?? `Season photo ${idx() + 1}`}
                          class="w-full h-full object-cover"
                          referrerpolicy="no-referrer"
                        />
                        <span
                          class={`badge badge-xs absolute top-1.5 left-1.5 gap-0.5 shadow ${
                            idx() === 0 ? "badge-primary" : "badge-neutral"
                          }`}
                        >
                          <Show when={idx() === 0}>
                            <Star class="w-2.5 h-2.5 fill-current" />
                          </Show>
                          {idx() === 0 ? "#1 Hero" : `#${idx() + 1}`}
                        </span>
                      </figure>

                      <div class="p-1.5 flex items-center justify-between gap-1">
                        <div class="flex items-center gap-0.5">
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs px-1"
                            disabled={idx() === 0}
                            aria-label={`Move photo ${idx() + 1} earlier`}
                            onClick={() => handleMoveSeasonPhoto(idx(), -1)}
                          >
                            <ChevronLeft class="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs px-1"
                            disabled={idx() === draftOrderedPhotos().length - 1}
                            aria-label={`Move photo ${idx() + 1} later`}
                            onClick={() => handleMoveSeasonPhoto(idx(), 1)}
                          >
                            <ChevronRight class="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <Show
                          when={idx() > 0}
                          fallback={
                            <span class="text-[10px] font-bold text-primary pr-1">Hero</span>
                          }
                        >
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs text-[10px] gap-0.5 px-1.5"
                            onClick={() => handleSetSeasonHero(photo.id)}
                          >
                            <Star class="w-2.5 h-2.5" /> Set Hero
                          </button>
                        </Show>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </div>

            <div class="flex items-center justify-end gap-2 pt-2 border-t border-primary/20">
              <button
                type="button"
                class="btn btn-ghost btn-xs"
                onClick={() => {
                  setEditorOpen(false);
                  setEditingSeasonId(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                class={`btn btn-xs gap-1 ${
                  actionFb.isDone("saveSeason") ? "btn-success" : "btn-primary"
                }`}
                disabled={saving()}
                onClick={() => void handleSaveSeason()}
              >
                <ActionLabel
                  pending={saving()}
                  done={actionFb.isDone("saveSeason")}
                  idle={editingSeasonId() ? "Save Season Changes" : "Save Season"}
                  pendingText="Saving..."
                  doneText="Saved!"
                />
              </button>
            </div>
          </div>
        </Show>

        {/* Saved Seasons List */}
        <Show
          when={props.seasons.length > 0}
          fallback={
            <Show when={!editorOpen()}>
              <div class="rounded-box bg-base-200/60 border border-base-300 p-4 text-xs opacity-75">
                No seasonal galleries configured yet &mdash; your default cover photo and order are
                shown year-round. Click <strong>Add Season</strong> to create a seasonal hero photo
                and custom photo order.
              </div>
            </Show>
          }
        >
          <div class="space-y-2.5">
            <For each={props.seasons}>
              {(season) => {
                const ordered = () => resolveOrderedPhotosForSeason(props.photos, season);
                const isActiveToday = () => isDateInPhotoSeason(new Date(), season);
                return (
                  <div class="rounded-box border border-base-300 bg-base-100 p-3.5 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-bold text-sm">{season.name}</span>
                        <span class="badge badge-outline badge-xs">
                          {formatSeasonWindow(season)}
                        </span>
                        <Show when={isActiveToday()}>
                          <span class="badge badge-success badge-xs">Active Today</span>
                        </Show>
                      </div>
                      <div class="flex items-center gap-1">
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs gap-1"
                          onClick={() => openEditSeasonForm(season)}
                        >
                          <Pencil class="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error gap-1"
                          disabled={deletingId() === season.id}
                          onClick={() => void handleDeleteSeason(season)}
                        >
                          <Trash2 class="w-3 h-3" /> Delete
                        </button>
                      </div>
                    </div>

                    <div class="flex items-center gap-2 overflow-x-auto pb-1">
                      <For each={ordered().slice(0, 6)}>
                        {(photo, idx) => (
                          <div
                            class={`relative rounded-lg overflow-hidden border shrink-0 w-20 h-14 bg-base-200 ${
                              idx() === 0 ? "border-primary ring-1 ring-primary" : "border-base-300"
                            }`}
                          >
                            <img
                              src={photo.storageUrl}
                              alt={photo.caption ?? `${season.name} photo ${idx() + 1}`}
                              class="w-full h-full object-cover"
                              referrerpolicy="no-referrer"
                            />
                            <span
                              class={`badge badge-xs absolute top-0.5 left-0.5 text-[9px] px-1 ${
                                idx() === 0 ? "badge-primary" : "badge-neutral"
                              }`}
                            >
                              {idx() === 0 ? "★ Hero" : `#${idx() + 1}`}
                            </span>
                          </div>
                        )}
                      </For>
                      <Show when={ordered().length > 6}>
                        <span class="text-[11px] opacity-70 shrink-0 pl-1">
                          +{ordered().length - 6} more
                        </span>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </Show>
    </section>
  );
}
