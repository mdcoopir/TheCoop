import { For, Show, createMemo, createSignal } from "solid-js";
import {
  CalendarClock,
  CheckCircle2,
  XCircle,
  Users,
  MessageSquare,
  ChevronDown,
  ChevronUp,
} from "@lucide/solid";
import { formatUsDate } from "~/lib/date-format";
import { formatUsd } from "~/lib/platform-pricing";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export interface HostBookingChangeRequest {
  id: string;
  bookingId: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  guestId: string;
  guestName: string;
  guestEmail: string;
  currentCheckIn: string;
  currentCheckOut: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  currentGuestCount: number;
  requestedGuestCount: number;
  previousTotalCents: number;
  proposedTotalCents: number;
  priceDifferenceCents: number;
  guestNote: string | null;
  hostResponseNote: string | null;
  status: "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN";
  bookingStatus: string;
  createdAt: string;
  respondedAt: string | null;
}

interface HostChangeRequestsCardProps {
  requests: HostBookingChangeRequest[];
  respondingId: string | null;
  onRespond: (
    requestId: string,
    decision: "APPROVE" | "DECLINE",
    responseNote: string
  ) => Promise<void>;
}

export default function HostChangeRequestsCard(props: HostChangeRequestsCardProps) {
  const [notesById, setNotesById] = createSignal<Record<string, string>>({});
  const [showHistory, setShowHistory] = createSignal(false);
  const actionFb = createActionFeedback();

  const pendingRequests = createMemo(() =>
    props.requests.filter((r) => r.status === "PENDING")
  );

  const resolvedRequests = createMemo(() =>
    props.requests.filter((r) => r.status === "APPROVED" || r.status === "DECLINED")
  );

  const getNote = (id: string) => notesById()[id] ?? "";
  const setNote = (id: string, value: string) =>
    setNotesById((prev) => ({ ...prev, [id]: value }));

  const formatDelta = (cents: number) => {
    if (cents === 0) return "No price change";
    if (cents > 0) return `+${formatUsd(cents)}`;
    return `-${formatUsd(Math.abs(cents))} refund`;
  };

  return (
    <Show when={pendingRequests().length > 0 || resolvedRequests().length > 0}>
      <section
        aria-label="Guest Date Change Requests"
        class={`card shadow-sm ${
          pendingRequests().length > 0
            ? "bg-warning/5 border-2 border-warning"
            : "bg-base-100 border border-base-300"
        }`}
      >
        <div class="card-body p-4 sm:p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <CalendarClock
                class={`w-5 h-5 ${
                  pendingRequests().length > 0 ? "text-warning" : "text-primary"
                }`}
              />
              <h2 class="font-bold text-base">Reservation Date Change Requests</h2>
              <Show when={pendingRequests().length > 0}>
                <span class="badge badge-warning badge-sm font-bold">
                  {pendingRequests().length} Pending Approval
                </span>
              </Show>
            </div>

            <Show when={resolvedRequests().length > 0}>
              <button
                type="button"
                class="btn btn-ghost btn-xs gap-1"
                onClick={() => setShowHistory((v) => !v)}
              >
                {showHistory() ? (
                  <>
                    <ChevronUp class="w-3.5 h-3.5" /> Hide History ({resolvedRequests().length})
                  </>
                ) : (
                  <>
                    <ChevronDown class="w-3.5 h-3.5" /> Recent Decisions ({resolvedRequests().length})
                  </>
                )}
              </button>
            </Show>
          </div>

          <Show when={pendingRequests().length > 0}>
            <div class="space-y-3">
              <For each={pendingRequests()}>
                {(req) => {
                  const isBusy = () => props.respondingId === req.id;
                  return (
                    <div class="rounded-box bg-base-100 border border-base-300 p-4 space-y-3">
                      <div class="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 class="font-bold text-sm">{req.propertyTitle}</h3>
                          <p class="text-xs opacity-75">
                            Guest: <strong>{req.guestName}</strong> ({req.guestEmail})
                          </p>
                        </div>
                        <span class="badge badge-warning badge-outline badge-xs font-semibold">
                          Awaiting Your Approval
                        </span>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div class="rounded-lg bg-base-200/70 p-2.5">
                          <div class="opacity-65 font-semibold uppercase text-[10px]">
                            Current Dates
                          </div>
                          <div class="font-medium mt-0.5 line-through opacity-70">
                            {formatUsDate(req.currentCheckIn)} &rarr;{" "}
                            {formatUsDate(req.currentCheckOut)}
                          </div>
                        </div>

                        <div class="rounded-lg bg-primary/10 border border-primary/30 p-2.5">
                          <div class="text-primary font-semibold uppercase text-[10px]">
                            Requested New Dates
                          </div>
                          <div class="font-bold mt-0.5">
                            {formatUsDate(req.requestedCheckIn)} &rarr;{" "}
                            {formatUsDate(req.requestedCheckOut)}
                          </div>
                        </div>

                        <div class="rounded-lg bg-base-200/70 p-2.5">
                          <div class="opacity-65 font-semibold uppercase text-[10px]">
                            Updated Total
                          </div>
                          <div class="font-bold mt-0.5">
                            {formatUsd(req.proposedTotalCents)}{" "}
                            <span
                              class={`font-semibold ${
                                req.priceDifferenceCents > 0
                                  ? "text-success"
                                  : req.priceDifferenceCents < 0
                                  ? "text-warning"
                                  : "opacity-70"
                              }`}
                            >
                              ({formatDelta(req.priceDifferenceCents)})
                            </span>
                          </div>
                        </div>
                      </div>

                      <div class="flex flex-wrap items-center gap-4 text-xs opacity-80">
                        <span class="flex items-center gap-1">
                          <Users class="w-3.5 h-3.5 text-primary" />
                          Guests:{" "}
                          <Show
                            when={req.requestedGuestCount !== req.currentGuestCount}
                            fallback={
                              <strong>
                                {req.requestedGuestCount} guest
                                {req.requestedGuestCount === 1 ? "" : "s"}
                              </strong>
                            }
                          >
                            <span class="line-through opacity-65">{req.currentGuestCount}</span>{" "}
                            &rarr;{" "}
                            <strong>
                              {req.requestedGuestCount} guest
                              {req.requestedGuestCount === 1 ? "" : "s"}
                            </strong>
                          </Show>
                        </span>
                      </div>

                      <Show when={req.guestNote}>
                        {(note) => (
                          <div class="rounded-lg bg-base-200/60 px-3 py-2 text-xs flex items-start gap-2">
                            <MessageSquare class="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                            <div>
                              <span class="font-semibold">Guest note:</span>{" "}
                              <span class="italic">&ldquo;{note()}&rdquo;</span>
                            </div>
                          </div>
                        )}
                      </Show>

                      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                        <input
                          type="text"
                          maxlength={1000}
                          placeholder="Optional note to guest (e.g. Happy to move your dates!)"
                          aria-label={`Response note for ${req.guestName}`}
                          class="input input-bordered input-xs flex-1 bg-base-100"
                          value={getNote(req.id)}
                          onInput={(e) => setNote(req.id, e.currentTarget.value)}
                          disabled={isBusy()}
                        />
                        <div class="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            class="btn btn-error btn-outline btn-xs gap-1"
                            disabled={isBusy()}
                            onClick={async () => {
                              await props.onRespond(req.id, "DECLINE", getNote(req.id));
                              actionFb.markDone(`decline:${req.id}`);
                            }}
                          >
                            <ActionLabel
                              pending={isBusy()}
                              done={actionFb.isDone(`decline:${req.id}`)}
                              idle="Decline"
                              pendingText="Working..."
                              doneText="Declined"
                              idleIcon={<XCircle class="w-3.5 h-3.5" />}
                            />
                          </button>
                          <button
                            type="button"
                            class="btn btn-success btn-xs gap-1"
                            disabled={isBusy()}
                            onClick={async () => {
                              await props.onRespond(req.id, "APPROVE", getNote(req.id));
                              actionFb.markDone(`approve:${req.id}`);
                            }}
                          >
                            <ActionLabel
                              pending={isBusy()}
                              done={actionFb.isDone(`approve:${req.id}`)}
                              idle="Approve Date Change"
                              pendingText="Approving..."
                              doneText="Approved!"
                              idleIcon={<CheckCircle2 class="w-3.5 h-3.5" />}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>

          <Show when={showHistory() && resolvedRequests().length > 0}>
            <div class="space-y-2 pt-2 border-t border-base-300">
              <For each={resolvedRequests().slice(0, 10)}>
                {(req) => (
                  <div class="rounded-lg bg-base-100 border border-base-300 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>{req.propertyTitle}</strong> · {req.guestName} ·{" "}
                      {formatUsDate(req.requestedCheckIn)} &rarr;{" "}
                      {formatUsDate(req.requestedCheckOut)}
                      <Show when={req.hostResponseNote}>
                        {(note) => <span class="opacity-70"> — &ldquo;{note()}&rdquo;</span>}
                      </Show>
                    </div>
                    <span
                      class={`badge badge-xs font-semibold ${
                        req.status === "APPROVED" ? "badge-success" : "badge-error"
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
      </section>
    </Show>
  );
}
