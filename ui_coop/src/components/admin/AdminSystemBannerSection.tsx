import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { AlertTriangle, CalendarClock, Megaphone, PartyPopper, Pencil, Plus, Sparkles, Trash2 } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  CelebrationDecorLayer,
  SYSTEM_BANNER_UPDATED_EVENT,
  getToneClasses,
  type SystemBannerPayload,
  type SystemBannerStatus,
  type SystemBannerTone,
} from "~/components/layout/SystemMessageBanner";

export interface AdminSystemMessageRecord extends SystemBannerPayload {
  id: string;
  status: SystemBannerStatus;
}

interface AdminSystemBannerSectionProps {
  getIdToken: () => Promise<string>;
}

const OVERLAP_WARN_THRESHOLD = 3;

const TONE_OPTIONS: Array<{ value: SystemBannerTone; label: string }> = [
  { value: "CELEBRATION", label: "🎉 Celebration / Grand Opening (Animated · High Contrast)" },
  { value: "INFO", label: "Info (Deep Blue · High Contrast)" },
  { value: "SUCCESS", label: "Announcement / Promo (Deep Green · High Contrast)" },
  { value: "WARNING", label: "Notice / Maintenance (Amber & Charcoal · High Contrast)" },
  { value: "ALERT", label: "Urgent Alert (Deep Crimson · High Contrast)" },
];

function isoToDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function datetimeLocalValueToIso(localVal: string): string | null {
  const trimmed = localVal.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function formatScheduleWindow(startsAt?: string | null, endsAt?: string | null): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };
  const startText = startsAt ? fmt(startsAt) : "Starts immediately";
  const endText = endsAt ? fmt(endsAt) : "No expiration";
  return `${startText} → ${endText}`;
}

function sortMessagesChronologically(list: AdminSystemMessageRecord[]): AdminSystemMessageRecord[] {
  return [...list].sort((a, b) => {
    const aMs = a.startsAt ? new Date(a.startsAt).getTime() : Number.NEGATIVE_INFINITY;
    const bMs = b.startsAt ? new Date(b.startsAt).getTime() : Number.NEGATIVE_INFINITY;
    if (aMs !== bMs) return aMs - bMs;
    return a.id.localeCompare(b.id);
  });
}

function computePeakConcurrentForDraft(
  draftStartIso: string | null,
  draftEndIso: string | null,
  existing: AdminSystemMessageRecord[],
  excludeId: string | null
): number {
  const candStart = draftStartIso ? new Date(draftStartIso).getTime() : Number.NEGATIVE_INFINITY;
  const candEnd = draftEndIso ? new Date(draftEndIso).getTime() : Number.POSITIVE_INFINITY;
  if (candStart >= candEnd) return 0;

  const events: Array<{ time: number; delta: number }> = [{ time: candStart, delta: 1 }];
  if (Number.isFinite(candEnd)) events.push({ time: candEnd, delta: -1 });

  for (const item of existing) {
    if (excludeId && item.id === excludeId) continue;
    const itemStart = item.startsAt ? new Date(item.startsAt).getTime() : Number.NEGATIVE_INFINITY;
    const itemEnd = item.endsAt ? new Date(item.endsAt).getTime() : Number.POSITIVE_INFINITY;
    const oStart = Math.max(candStart, itemStart);
    const oEnd = Math.min(candEnd, itemEnd);
    if (oStart < oEnd) {
      events.push({ time: oStart, delta: 1 });
      if (Number.isFinite(oEnd)) events.push({ time: oEnd, delta: -1 });
    }
  }

  events.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.delta - b.delta));
  let cur = 0;
  let max = 0;
  for (const ev of events) {
    cur += ev.delta;
    if (cur > max) max = cur;
  }
  return max;
}

function getStatusBadge(status: SystemBannerStatus): { label: string; cls: string } {
  switch (status) {
    case "ACTIVE":
      return { label: "Live Now", cls: "badge-success" };
    case "SCHEDULED":
      return { label: "Scheduled", cls: "badge-info" };
    case "EXPIRED":
      return { label: "Expired", cls: "badge-warning" };
    default:
      return { label: "Hidden", cls: "badge-ghost" };
  }
}

export default function AdminSystemBannerSection(props: AdminSystemBannerSectionProps) {
  const [messages, setMessages] = createSignal<AdminSystemMessageRecord[]>([]);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [message, setMessage] = createSignal("");
  const [tone, setTone] = createSignal<SystemBannerTone>("INFO");
  const [startsAtLocal, setStartsAtLocal] = createSignal("");
  const [endsAtLocal, setEndsAtLocal] = createSignal("");
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const actionFb = createActionFeedback();
  const [deletingId, setDeletingId] = createSignal<string | null>(null);
  const [scheduleOverlapWarning, setScheduleOverlapWarning] = createSignal<string | null>(null);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const broadcastActiveBanners = (activeBanners?: SystemBannerPayload[]) => {
    if (typeof window !== "undefined" && Array.isArray(activeBanners)) {
      window.dispatchEvent(
        new CustomEvent<SystemBannerPayload[]>(SYSTEM_BANNER_UPDATED_EVENT, {
          detail: activeBanners,
        })
      );
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setMessage("");
    setTone("INFO");
    setStartsAtLocal("");
    setEndsAtLocal("");
  };

  createEffect(
    () => true,
    () => {
      void (async () => {
        setLoading(true);
        try {
          const token = await props.getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/admin/system-messages`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = (await res.json()) as {
              messages?: AdminSystemMessageRecord[];
              overlapWarning?: string | null;
            };
            setMessages(sortMessagesChronologically(data.messages ?? []));
            setScheduleOverlapWarning(data.overlapWarning ?? null);
          }
        } catch {
          setFeedback({ type: "error", text: "Unable to load system-wide messages." });
        } finally {
          setLoading(false);
        }
      })();
    }
  );

  const draftPeakConcurrent = createMemo(() => {
    if (!message().trim()) return 0;
    return computePeakConcurrentForDraft(
      datetimeLocalValueToIso(startsAtLocal()),
      datetimeLocalValueToIso(endsAtLocal()),
      messages(),
      editingId()
    );
  });

  const startEditing = (item: AdminSystemMessageRecord) => {
    actionFb.clear("saveBanner");
    setEditingId(item.id);
    setMessage(item.message);
    setTone(item.tone);
    setStartsAtLocal(isoToDatetimeLocalValue(item.startsAt));
    setEndsAtLocal(isoToDatetimeLocalValue(item.endsAt));
    setFeedback(null);
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    const trimmed = message().trim();
    if (!trimmed) {
      setFeedback({ type: "error", text: "Please enter a system message." });
      return;
    }

    const startsAtIso = datetimeLocalValueToIso(startsAtLocal());
    const endsAtIso = datetimeLocalValueToIso(endsAtLocal());
    if (
      startsAtIso &&
      endsAtIso &&
      new Date(endsAtIso).getTime() <= new Date(startsAtIso).getTime()
    ) {
      setFeedback({ type: "error", text: "End date & time must be after Start date & time." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    const currentEditingId = editingId();

    try {
      const token = await props.getIdToken();
      const url = currentEditingId
        ? `${getApiBaseUrl()}/api/admin/system-messages/${currentEditingId}`
        : `${getApiBaseUrl()}/api/admin/system-messages`;
      const method = currentEditingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: trimmed,
          tone: tone(),
          startsAt: startsAtIso,
          endsAt: endsAtIso,
        }),
      });

      const data = (await res.json()) as {
        message?: AdminSystemMessageRecord;
        activeBanners?: SystemBannerPayload[];
        overlapWarning?: string | null;
        error?: string;
      };

      if (!res.ok || !data.message) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to save system message.",
        });
        return;
      }

      const saved = data.message;
      setMessages((prev) =>
        sortMessagesChronologically([...prev.filter((item) => item.id !== saved.id), saved])
      );
      setScheduleOverlapWarning(data.overlapWarning ?? null);
      broadcastActiveBanners(data.activeBanners);
      resetForm();
      actionFb.markDone("saveBanner");

      setFeedback({
        type: "success",
        text: currentEditingId
          ? "System message updated."
          : saved.status === "ACTIVE"
          ? "System message published and live above the top menu."
          : "System message scheduled.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving system message." });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: AdminSystemMessageRecord) => {
    setDeletingId(item.id);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/system-messages/${item.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        deletedId?: string;
        activeBanners?: SystemBannerPayload[];
        overlapWarning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to delete system message." });
        return;
      }
      setMessages((prev) => prev.filter((m) => m.id !== item.id));
      if (editingId() === item.id) {
        resetForm();
      }
      setScheduleOverlapWarning(data.overlapWarning ?? null);
      broadcastActiveBanners(data.activeBanners);
      setFeedback({ type: "success", text: "System message deleted." });
    } catch {
      setFeedback({ type: "error", text: "Network error deleting system message." });
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = () => messages().filter((m) => m.status === "ACTIVE").length;
  const scheduledCount = () => messages().filter((m) => m.status === "SCHEDULED").length;

  return (
    <section class="space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="text-lg font-bold flex items-center gap-2">
            <Megaphone class="w-5 h-5 text-primary" /> System-Wide Message Banners
          </h2>
          <p class="text-xs opacity-75">
            Schedule one or more messages above the top menu across all pages. Overlapping
            timeboxes are allowed (a warning appears when more than 3 overlap at once). Leave Start
            blank to start immediately, or leave End blank for no expiration.
          </p>
        </div>
        <div class="flex items-center gap-1.5">
          <Show when={activeCount() > 0}>
            <span class="badge badge-success badge-sm font-semibold">
              {activeCount()} Live Now
            </span>
          </Show>
          <Show when={scheduledCount() > 0}>
            <span class="badge badge-info badge-sm font-semibold">
              {scheduledCount()} Scheduled
            </span>
          </Show>
        </div>
      </div>

      <Show when={scheduleOverlapWarning()}>
        {(warningText) => (
          <div role="alert" class="alert alert-warning text-xs py-2.5 flex items-center gap-2">
            <AlertTriangle class="w-4 h-4 shrink-0" />
            <span>{warningText()}</span>
          </div>
        )}
      </Show>

      <Show when={feedback()}>
        {(msg) => (
          <div
            role="status"
            class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-xs py-2`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      {/* Create / Edit System Message Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        class={`card bg-base-100 border shadow-sm p-5 space-y-4 ${
          editingId() ? "border-primary" : "border-base-300"
        }`}
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-bold text-sm flex items-center gap-1.5">
            <Show
              when={editingId()}
              fallback={
                <>
                  <Plus class="w-4 h-4 text-primary" /> Schedule New System Message
                </>
              }
            >
              <Pencil class="w-4 h-4 text-primary" /> Edit System Message
            </Show>
          </h3>
          <Show when={editingId()}>
            <button type="button" class="btn btn-ghost btn-xs" onClick={resetForm}>
              Cancel Edit
            </button>
          </Show>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-4 gap-3 items-start">
          <label class="form-control md:col-span-3">
            <span class="label-text text-xs font-semibold mb-1">System-Wide Message *</span>
            <input
              type="text"
              required
              maxlength={500}
              placeholder="e.g. Grand Opening! Book direct with our 7% platform fee — half the fees of major sites."
              class="input input-bordered input-sm w-full"
              value={message()}
              onInput={(e) => setMessage(e.currentTarget.value)}
            />
          </label>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Banner Style</span>
            <select
              class="select select-bordered select-sm w-full"
              value={tone()}
              onChange={(e) => setTone(e.currentTarget.value as SystemBannerTone)}
            >
              {TONE_OPTIONS.map((opt) => (
                <option value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div class="form-control">
            <span class="label-text text-xs font-semibold mb-1 flex items-center gap-1.5">
              <CalendarClock class="w-3.5 h-3.5 opacity-75" />
              Start Date &amp; Time (optional — blank starts immediately)
            </span>
            <div class="flex items-center gap-1.5">
              <DateInput
                size="sm"
                ariaLabel="Start Date"
                class="flex-1 min-w-0"
                value={startsAtLocal() ? startsAtLocal().slice(0, 10) : ""}
                onChange={(nextDate) => {
                  if (!nextDate) {
                    setStartsAtLocal("");
                    return;
                  }
                  const time = startsAtLocal().includes("T")
                    ? startsAtLocal().slice(11, 16) || "00:00"
                    : "00:00";
                  setStartsAtLocal(`${nextDate}T${time}`);
                }}
              />
              <input
                type="time"
                aria-label="Start Time"
                class="input input-bordered input-sm w-28 shrink-0"
                disabled={!startsAtLocal()}
                value={startsAtLocal().includes("T") ? startsAtLocal().slice(11, 16) : ""}
                onInput={(e) => {
                  const datePart = startsAtLocal().slice(0, 10);
                  if (!datePart) return;
                  setStartsAtLocal(`${datePart}T${e.currentTarget.value || "00:00"}`);
                }}
              />
              <Show when={startsAtLocal()}>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs shrink-0"
                  onClick={() => setStartsAtLocal("")}
                >
                  Clear
                </button>
              </Show>
            </div>
          </div>

          <div class="form-control">
            <span class="label-text text-xs font-semibold mb-1 flex items-center gap-1.5">
              <CalendarClock class="w-3.5 h-3.5 opacity-75" />
              End Date &amp; Time (optional — blank never expires)
            </span>
            <div class="flex items-center gap-1.5">
              <DateInput
                size="sm"
                align="right"
                ariaLabel="End Date"
                class="flex-1 min-w-0"
                value={endsAtLocal() ? endsAtLocal().slice(0, 10) : ""}
                onChange={(nextDate) => {
                  if (!nextDate) {
                    setEndsAtLocal("");
                    return;
                  }
                  const time = endsAtLocal().includes("T")
                    ? endsAtLocal().slice(11, 16) || "23:59"
                    : "23:59";
                  setEndsAtLocal(`${nextDate}T${time}`);
                }}
              />
              <input
                type="time"
                aria-label="End Time"
                class="input input-bordered input-sm w-28 shrink-0"
                disabled={!endsAtLocal()}
                value={endsAtLocal().includes("T") ? endsAtLocal().slice(11, 16) : ""}
                onInput={(e) => {
                  const datePart = endsAtLocal().slice(0, 10);
                  if (!datePart) return;
                  setEndsAtLocal(`${datePart}T${e.currentTarget.value || "23:59"}`);
                }}
              />
              <Show when={endsAtLocal()}>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs shrink-0"
                  onClick={() => setEndsAtLocal("")}
                >
                  Clear
                </button>
              </Show>
            </div>
          </div>
        </div>

        {/* Live Pre-Save Warning When > 3 Messages Would Overlap */}
        <Show when={draftPeakConcurrent() > OVERLAP_WARN_THRESHOLD}>
          <div role="alert" class="alert alert-warning text-xs py-2 flex items-center gap-2">
            <AlertTriangle class="w-4 h-4 shrink-0" />
            <span>
              Warning: Saving this message will result in{" "}
              <strong>{draftPeakConcurrent()} overlapping system messages</strong> at the same time
              (more than {OVERLAP_WARN_THRESHOLD} may crowd the top of the page). You can still
              save it if needed.
            </span>
          </div>
        </Show>

        <Show when={message().trim().length > 0}>
          <div class="space-y-1">
            <span class="text-[11px] font-semibold uppercase tracking-wide opacity-60 block">
              Live Preview
            </span>
            <div
              class={`rounded-lg border-2 px-4 py-3 text-sm font-semibold text-left flex items-center gap-2 ${getToneClasses(
                tone()
              )}`}
            >
              <Show when={tone() === "CELEBRATION"}>
                <CelebrationDecorLayer />
              </Show>
              <div
                class={`relative z-10 flex flex-wrap items-center gap-2 ${
                  tone() === "CELEBRATION"
                    ? "bg-black/30 backdrop-blur-[2px] border border-[#F5C451]/50 rounded-full px-3 py-1"
                    : ""
                }`}
              >
                <Show when={tone() === "CELEBRATION"}>
                  <PartyPopper
                    class="w-5 h-5 shrink-0 text-[#F5C451] celebration-icon-pop"
                    aria-hidden="true"
                  />
                  <span class="celebration-badge-glow inline-flex items-center gap-1 rounded-full bg-[#F5C451] text-[#111827] text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 shrink-0">
                    <Sparkles class="w-3 h-3" aria-hidden="true" /> Celebrating
                  </span>
                </Show>
                <span class={tone() === "CELEBRATION" ? "text-white font-bold" : ""}>
                  {message().trim()}
                </span>
                <Show when={tone() === "CELEBRATION"}>
                  <PartyPopper
                    class="w-5 h-5 shrink-0 text-[#F5C451] -scale-x-100 celebration-icon-pop-mirror hidden sm:inline"
                    aria-hidden="true"
                  />
                </Show>
              </div>
            </div>
          </div>
        </Show>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs opacity-65">{message().trim().length}/500 characters</span>
          <div class="flex items-center gap-2">
            <Show when={editingId()}>
              <button type="button" class="btn btn-ghost btn-sm" onClick={resetForm}>
                Cancel
              </button>
            </Show>
            <button
              type="submit"
              class={`btn btn-sm gap-1.5 ${actionFb.isDone("saveBanner") ? "btn-success" : "btn-primary"}`}
              disabled={saving()}
            >
              <ActionLabel
                pending={saving()}
                done={actionFb.isDone("saveBanner")}
                idle={editingId() ? "Update System Message" : "Schedule System Message"}
                pendingText="Saving..."
                doneText="Saved!"
              />
            </button>
          </div>
        </div>
      </form>

      {/* Scheduled, Live & Expired System Messages List */}
      <Show when={!loading()} fallback={<div class="skeleton h-28 w-full rounded-box" />}>
        <Show
          when={messages().length > 0}
          fallback={
            <div class="card bg-base-200 p-4 text-xs opacity-75">
              No system-wide messages scheduled. Create one above to display a banner across all
              pages.
            </div>
          }
        >
          <div class="space-y-2.5">
            <For each={messages()}>
              {(item) => {
                const badge = () => getStatusBadge(item.status);
                return (
                  <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-2.5">
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class={`badge badge-sm font-semibold ${badge().cls}`}>
                          {badge().label}
                        </span>
                        <span class="text-xs opacity-75 flex items-center gap-1">
                          <CalendarClock class="w-3.5 h-3.5" />
                          {formatScheduleWindow(item.startsAt, item.endsAt)}
                        </span>
                      </div>

                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          class="btn btn-outline btn-xs gap-1"
                          onClick={() => startEditing(item)}
                        >
                          <Pencil class="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error gap-1"
                          disabled={deletingId() === item.id}
                          aria-label={`Delete system message: ${item.message}`}
                          onClick={() => void handleDelete(item)}
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                          {deletingId() === item.id ? "Deleting..." : "Delete"}
                        </button>
                      </div>
                    </div>

                    <div
                      class={`rounded-lg border px-3 py-2 text-xs sm:text-sm font-semibold text-left ${getToneClasses(
                        item.tone
                      )}`}
                    >
                      {item.message}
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
