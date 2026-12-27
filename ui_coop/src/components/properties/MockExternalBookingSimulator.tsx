import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { FlaskConical, ExternalLink, Trash2 } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import { formatUsDate } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export interface MockBookingRange {
  startDate: string;
  endDate: string;
}

export interface MockSimulatorProperty {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
  mockAirbnbBookings?: MockBookingRange[];
  mockVrboBookings?: MockBookingRange[];
}

interface MockExternalBookingSimulatorProps {
  properties: MockSimulatorProperty[];
  onUpdated: () => Promise<void> | void;
}

export default function MockExternalBookingSimulator(
  props: MockExternalBookingSimulatorProps
) {
  const { getIdToken } = useAuth();

  const [propertyId, setPropertyId] = createSignal("");
  const [source, setSource] = createSignal<"AIRBNB" | "VRBO">("AIRBNB");
  const [checkIn, setCheckIn] = createSignal("");
  const [checkOut, setCheckOut] = createSignal("");
  const [syncImmediately, setSyncImmediately] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [removingKey, setRemovingKey] = createSignal<string | null>(null);
  const actionFb = createActionFeedback();
  const [statusMsg, setStatusMsg] = createSignal<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  createEffect(
    () => props.properties,
    (list) => {
      if (list.length > 0 && !list.some((p) => p.id === propertyId())) {
        setPropertyId(list[0]!.id);
      }
    }
  );

  const selectedProperty = createMemo(() =>
    props.properties.find((p) => p.id === propertyId()) ?? null
  );

  const activeMockEntries = createMemo(() => {
    const prop = selectedProperty();
    if (!prop) return [];
    const entries: Array<{ source: "AIRBNB" | "VRBO"; startDate: string; endDate: string }> = [];
    for (const r of prop.mockAirbnbBookings ?? []) {
      entries.push({ source: "AIRBNB", ...r });
    }
    for (const r of prop.mockVrboBookings ?? []) {
      entries.push({ source: "VRBO", ...r });
    }
    return entries.sort((a, b) => a.startDate.localeCompare(b.startDate));
  });

  const handleSimulate = async (e: Event) => {
    e.preventDefault();
    if (!propertyId() || !checkIn() || !checkOut()) return;

    setSubmitting(true);
    setStatusMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId()}/calendar-sync/mock-booking`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            source: source(),
            checkIn: checkIn(),
            checkOut: checkOut(),
            syncImmediately: syncImmediately(),
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setStatusMsg({
          type: "error",
          text: data.error || "Unable to simulate external booking.",
        });
        return;
      }

      const label = source() === "AIRBNB" ? "Airbnb" : "Vrbo";
      actionFb.markDone("simulate");
      setStatusMsg({
        type: "success",
        text: syncImmediately()
          ? `Simulated ${label} booking (${formatUsDate(checkIn())} to ${formatUsDate(checkOut())}) and blocked it on the calendar.`
          : `Added unsynced ${label} booking (${formatUsDate(checkIn())} to ${formatUsDate(checkOut())}). Dates still look open — try reserving them to watch live pre-booking conflict detection block checkout!`,
      });
      setCheckIn("");
      setCheckOut("");
      await props.onUpdated();
    } catch {
      setStatusMsg({ type: "error", text: "Network error simulating external booking." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveMock = async (entry: {
    source: "AIRBNB" | "VRBO";
    startDate: string;
    endDate: string;
  }) => {
    const id = propertyId();
    if (!id) return;
    const key = `${entry.source}:${entry.startDate}:${entry.endDate}`;
    setRemovingKey(key);
    setStatusMsg(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${id}/calendar-sync/mock-booking`,
        {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            source: entry.source,
            checkIn: entry.startDate,
            checkOut: entry.endDate,
          }),
        }
      );
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setStatusMsg({ type: "error", text: data.error || "Unable to remove mock booking." });
        return;
      }
      setStatusMsg({
        type: "success",
        text: `Removed mock ${entry.source === "AIRBNB" ? "Airbnb" : "Vrbo"} booking (${formatUsDate(entry.startDate)} to ${formatUsDate(entry.endDate)}).`,
      });
      await props.onUpdated();
    } catch {
      setStatusMsg({ type: "error", text: "Network error removing mock booking." });
    } finally {
      setRemovingKey(null);
    }
  };

  return (
    <form
      onSubmit={handleSimulate}
      class="card bg-base-100 border border-warning/60 shadow-sm p-5 space-y-3.5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-bold text-base flex items-center gap-2">
          <FlaskConical class="w-4 h-4 text-warning" /> Simulate Airbnb / Vrbo Booking
        </h2>
        <span class="badge badge-warning badge-xs font-semibold">Test Env Only</span>
      </div>

      <p class="text-xs opacity-75">
        Inject a fake Airbnb or Vrbo booking for any dates to test calendar sync or live
        pre-booking double-booking protection.
      </p>

      <Show when={statusMsg()}>
        {(msg) => (
          <div
            class={`alert ${
              msg().type === "success" ? "alert-success" : "alert-error"
            } text-xs py-2`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <label class="form-control">
        <span class="label-text text-xs font-semibold mb-1">Property</span>
        <select
          class="select select-bordered select-sm w-full"
          value={propertyId()}
          onChange={(e) => setPropertyId(e.currentTarget.value)}
          required
        >
          <For each={props.properties}>
            {(prop) => (
              <option value={prop.id}>
                {prop.title} ({prop.city}, {prop.stateProvince})
              </option>
            )}
          </For>
        </select>
      </label>

      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={source() === "AIRBNB" ? "true" : "false"}
          class={`btn btn-xs ${source() === "AIRBNB" ? "btn-secondary" : "btn-outline"}`}
          onClick={() => setSource("AIRBNB")}
        >
          Airbnb
        </button>
        <button
          type="button"
          aria-pressed={source() === "VRBO" ? "true" : "false"}
          class={`btn btn-xs ${source() === "VRBO" ? "btn-info" : "btn-outline"}`}
          onClick={() => setSource("VRBO")}
        >
          Vrbo
        </button>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div class="form-control">
          <span class="label-text text-xs font-semibold mb-1">Check-In</span>
          <DateInput
            size="sm"
            ariaLabel="Simulated check-in date"
            value={checkIn()}
            onChange={setCheckIn}
            required
          />
        </div>
        <div class="form-control">
          <span class="label-text text-xs font-semibold mb-1">Check-Out</span>
          <DateInput
            size="sm"
            align="right"
            ariaLabel="Simulated check-out date"
            value={checkOut()}
            onChange={setCheckOut}
            required
          />
        </div>
      </div>

      <label class="flex items-start gap-2 text-xs cursor-pointer">
        <input
          type="checkbox"
          class="checkbox checkbox-xs checkbox-primary mt-0.5"
          checked={syncImmediately()}
          onChange={(e) => setSyncImmediately(e.currentTarget.checked)}
        />
        <span>
          <strong>Pre-sync onto calendar immediately</strong> (leave unchecked to test a
          last-second booking caught live when clicking Reserve &amp; Checkout)
        </span>
      </label>

      <button
        type="submit"
        class={`btn btn-sm w-full gap-1.5 ${actionFb.isDone("simulate") ? "btn-success" : "btn-warning"}`}
        disabled={submitting() || props.properties.length === 0}
      >
        <ActionLabel
          pending={submitting()}
          done={actionFb.isDone("simulate")}
          idle={`Add Mock ${source() === "AIRBNB" ? "Airbnb" : "Vrbo"} Booking`}
          pendingText="Simulating..."
          doneText="Added!"
        />
      </button>

      <Show when={selectedProperty()}>
        {(prop) => (
          <div class="pt-2 border-t border-base-200 space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold">
                Simulated Bookings ({activeMockEntries().length})
              </span>
              <a
                href={`/properties/${prop().id}`}
                class="link link-primary inline-flex items-center gap-1"
              >
                Test on Property <ExternalLink class="w-3 h-3" />
              </a>
            </div>
            <Show
              when={activeMockEntries().length > 0}
              fallback={
                <p class="text-[11px] opacity-65">
                  No custom simulated dates yet for this property.
                </p>
              }
            >
              <div class="space-y-1.5">
                <For each={activeMockEntries()}>
                  {(entry) => {
                    const key = `${entry.source}:${entry.startDate}:${entry.endDate}`;
                    return (
                      <div class="flex items-center justify-between gap-2 rounded-lg bg-base-200 px-2.5 py-1.5 text-xs">
                        <div class="flex items-center gap-1.5 min-w-0">
                          <span
                            class={`badge badge-xs ${
                              entry.source === "AIRBNB" ? "badge-secondary" : "badge-info"
                            }`}
                          >
                            {entry.source === "AIRBNB" ? "Airbnb" : "Vrbo"}
                          </span>
                          <span class="font-mono text-[11px] truncate">
                            {formatUsDate(entry.startDate)} → {formatUsDate(entry.endDate)}
                          </span>
                        </div>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error px-1"
                          title="Remove simulated booking"
                          disabled={removingKey() === key}
                          onClick={() => void handleRemoveMock(entry)}
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
          </div>
        )}
      </Show>
    </form>
  );
}
