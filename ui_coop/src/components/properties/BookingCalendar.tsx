import { For, Show, createMemo, createSignal } from "solid-js";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, ShieldCheck } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

export interface CalendarBlockRange {
  id: string;
  blockedDates: string; // PostgreSQL half-open daterange e.g. "[2026-12-10,2026-12-15)"
  reason: "BOOKED" | "OWNER_BLOCK" | "MAINTENANCE";
}

export interface RateOverrideRange {
  id: string;
  dateRange: string; // PostgreSQL half-open daterange
  nightlyRateCents: number;
}

export interface BookingCalendarProps {
  propertyId: string;
  baseNightlyRateCents: number;
  cleaningFeeCents: number;
  securityDepositCents: number;
  maxGuests: number;
  blockedRanges: CalendarBlockRange[];
  rateOverrides: RateOverrideRange[];
  onBookingCreated?: (bookingId: string, totalAmountCents: number) => void;
}

interface ParsedRange {
  start: string; // YYYY-MM-DD (inclusive)
  end: string;   // YYYY-MM-DD (exclusive)
  rateCents?: number;
}

function parsePgDateRange(rangeStr: string, rateCents?: number): ParsedRange | null {
  const match = rangeStr.match(/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2], rateCents };
}

function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  const m = String(monthZeroIndexed + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export default function BookingCalendar(props: BookingCalendarProps) {
  const { user, getIdToken } = useAuth();

  const today = new Date();
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());

  const [viewYear, setViewYear] = createSignal(today.getFullYear());
  const [viewMonth, setViewMonth] = createSignal(today.getMonth());
  const [checkIn, setCheckIn] = createSignal<string | null>(null);
  const [checkOut, setCheckOut] = createSignal<string | null>(null);
  const [guestCount, setGuestCount] = createSignal(1);
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const parsedBlocks = createMemo(() =>
    props.blockedRanges
      .map((b) => parsePgDateRange(b.blockedDates))
      .filter((r): r is ParsedRange => r !== null)
  );

  const parsedOverrides = createMemo(() =>
    props.rateOverrides
      .map((o) => parsePgDateRange(o.dateRange, o.nightlyRateCents))
      .filter((r): r is ParsedRange => r !== null)
  );

  // A night is occupied if dateIso falls inside [start, end)
  const isNightBlocked = (dateIso: string): boolean => {
    if (dateIso < todayIso) return true;
    return parsedBlocks().some((b) => dateIso >= b.start && dateIso < b.end);
  };

  // Check whether every night in [startIso, endIso) is open
  const isRangeClear = (startIso: string, endIso: string): boolean => {
    return !parsedBlocks().some((b) => startIso < b.end && endIso > b.start);
  };

  const getNightlyRateCents = (dateIso: string): number => {
    const match = parsedOverrides().find((o) => dateIso >= o.start && dateIso < o.end);
    return match?.rateCents ?? props.baseNightlyRateCents;
  };

  // Build calendar grid cells for the currently viewed month
  const monthDays = createMemo(() => {
    const year = viewYear();
    const month = viewMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, iso: toIsoDate(year, month, d) });
    }
    return cells;
  });

  const monthLabel = createMemo(() =>
    new Date(viewYear(), viewMonth(), 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    })
  );

  const prevMonth = () => {
    if (viewMonth() === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth() === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDateClick = (iso: string) => {
    setErrorMsg(null);
    const currentIn = checkIn();
    const currentOut = checkOut();

    // Start new selection if nothing selected, both selected, or clicked before checkIn
    if (!currentIn || (currentIn && currentOut) || iso <= currentIn) {
      if (isNightBlocked(iso)) return;
      setCheckIn(iso);
      setCheckOut(null);
      return;
    }

    // Selecting checkOut (note: checkOut itself can be the start date of a blocked range)
    if (!isRangeClear(currentIn, iso)) {
      setErrorMsg("Your selected dates overlap an unavailable date. Please choose another range.");
      return;
    }

    setCheckOut(iso);
  };

  // Itemized price calculation matching backend booking.service.ts
  const pricing = createMemo(() => {
    const start = checkIn();
    const end = checkOut();
    if (!start || !end) return null;

    let nights = 0;
    let subtotalCents = 0;
    const cursor = new Date(`${start}T00:00:00Z`);
    const endDate = new Date(`${end}T00:00:00Z`);

    while (cursor < endDate) {
      const iso = cursor.toISOString().slice(0, 10);
      subtotalCents += getNightlyRateCents(iso);
      nights += 1;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const serviceFeeCents = Math.round(subtotalCents * 0.12);
    const totalAmountCents = subtotalCents + props.cleaningFeeCents + serviceFeeCents;

    return {
      nights,
      subtotalCents,
      cleaningFeeCents: props.cleaningFeeCents,
      serviceFeeCents,
      securityDepositCents: props.securityDepositCents,
      totalAmountCents,
    };
  });

  const handleReserve = async () => {
    const start = checkIn();
    const end = checkOut();
    if (!start || !end) return;

    const currentUser = user();
    if (!currentUser) {
      setErrorMsg("Please sign in to reserve this property.");
      return;
    }
    if (!currentUser.emailVerified || !currentUser.phoneVerified) {
      setErrorMsg("Verify both your email and phone number in Account > Verification before booking.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/bookings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyId: props.propertyId,
          checkIn: start,
          checkOut: end,
          guestCount: guestCount(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to reserve selected dates.");
        return;
      }

      props.onBookingCreated?.(data.booking.id, data.totalAmountCents);
    } catch {
      setErrorMsg("Network error while locking your reservation dates.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div class="card bg-base-100 border border-base-300 shadow-lg">
      <div class="card-body p-5 space-y-4">
        {/* Header Rate */}
        <div class="flex items-baseline justify-between">
          <div>
            <span class="text-2xl font-bold">{formatUsd(props.baseNightlyRateCents)}</span>
            <span class="text-sm opacity-70"> / night</span>
          </div>
          <Show when={checkIn() && !checkOut()}>
            <span class="badge badge-primary badge-outline badge-sm">Select check-out</span>
          </Show>
        </div>

        {/* Selected Dates & Guests Box */}
        <div class="grid grid-cols-2 border border-base-300 rounded-box overflow-hidden text-xs">
          <div class="p-2.5 border-r border-base-300">
            <div class="font-bold uppercase opacity-60">Check-In</div>
            <div class="text-sm font-medium mt-0.5">{checkIn() ?? "Add date"}</div>
          </div>
          <div class="p-2.5">
            <div class="font-bold uppercase opacity-60">Check-Out</div>
            <div class="text-sm font-medium mt-0.5">{checkOut() ?? "Add date"}</div>
          </div>
          <div class="col-span-2 p-2.5 border-t border-base-300 flex items-center justify-between">
            <div>
              <div class="font-bold uppercase opacity-60">Guests</div>
              <div class="text-sm">{guestCount()} guest{guestCount() > 1 ? "s" : ""}</div>
            </div>
            <select
              aria-label="Guest count"
              class="select select-bordered select-xs"
              value={guestCount()}
              onChange={(e) => setGuestCount(Number(e.currentTarget.value))}
            >
              <For each={Array.from({ length: props.maxGuests }, (_, i) => i + 1)}>
                {(n) => <option value={n}>{n} guest{n > 1 ? "s" : ""}</option>}
              </For>
            </select>
          </div>
        </div>

        {/* Interactive Month Calendar */}
        <div class="border border-base-300 rounded-box p-3 bg-base-200/40">
          <div class="flex items-center justify-between mb-2">
            <button type="button" class="btn btn-ghost btn-xs btn-circle" onClick={prevMonth}>
              <ChevronLeft class="w-4 h-4" />
            </button>
            <span class="text-sm font-semibold flex items-center gap-1.5">
              <CalendarIcon class="w-3.5 h-3.5 opacity-70" />
              {monthLabel()}
            </span>
            <button type="button" class="btn btn-ghost btn-xs btn-circle" onClick={nextMonth}>
              <ChevronRight class="w-4 h-4" />
            </button>
          </div>

          <div class="grid grid-cols-7 text-center text-[11px] font-semibold opacity-60 mb-1">
            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
          </div>

          <div class="grid grid-cols-7 gap-1 text-center">
            <For each={monthDays()}>
              {(cell) => {
                if (!cell.iso || !cell.day) return <div class="h-8" />;
                const iso = cell.iso;

                const isStart = () => checkIn() === iso;
                const isEnd = () => checkOut() === iso;
                const isInRange = () => {
                  const s = checkIn();
                  const e = checkOut();
                  return Boolean(s && e && iso > s && iso < e);
                };

                // Allow clicking a blocked start date ONLY when picking checkOut
                const isDisabled = () => {
                  const s = checkIn();
                  const e = checkOut();
                  if (s && !e && iso > s) {
                    return !isRangeClear(s, iso);
                  }
                  return isNightBlocked(iso);
                };

                return (
                  <button
                    type="button"
                    disabled={isDisabled()}
                    onClick={() => handleDateClick(iso)}
                    class={`h-8 rounded-btn text-xs font-medium transition ${
                      isStart() || isEnd()
                        ? "bg-primary text-primary-content font-bold"
                        : isInRange()
                        ? "bg-primary/20 text-base-content"
                        : isDisabled()
                        ? "opacity-30 line-through cursor-not-allowed"
                        : "hover:bg-base-300"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              }}
            </For>
          </div>
        </div>

        <Show when={errorMsg()}>
          <div class="alert alert-error text-xs py-2">
            <span>{errorMsg()}</span>
          </div>
        </Show>

        {/* Itemized Price Breakdown */}
        <Show when={pricing()}>
          {(p) => (
            <div class="space-y-2 pt-2 border-t border-base-300 text-sm">
              <div class="flex justify-between">
                <span class="opacity-80">{p().nights} night{p().nights > 1 ? "s" : ""}</span>
                <span>{formatUsd(p().subtotalCents)}</span>
              </div>
              <Show when={p().cleaningFeeCents > 0}>
                <div class="flex justify-between">
                  <span class="opacity-80">Cleaning fee</span>
                  <span>{formatUsd(p().cleaningFeeCents)}</span>
                </div>
              </Show>
              <div class="flex justify-between">
                <span class="opacity-80">Coop service fee</span>
                <span>{formatUsd(p().serviceFeeCents)}</span>
              </div>
              <div class="flex justify-between font-bold text-base pt-2 border-t border-base-300">
                <span>Total</span>
                <span>{formatUsd(p().totalAmountCents)}</span>
              </div>
              <Show when={p().securityDepositCents > 0}>
                <div class="flex items-center gap-1.5 text-xs opacity-70 pt-1">
                  <ShieldCheck class="w-4 h-4 text-success shrink-0" />
                  <span>Includes {formatUsd(p().securityDepositCents)} refundable security hold</span>
                </div>
              </Show>
            </div>
          )}
        </Show>

        <button
          type="button"
          class="btn btn-primary w-full"
          disabled={!checkIn() || !checkOut() || submitting()}
          onClick={handleReserve}
        >
          {submitting() ? <span class="loading loading-spinner loading-sm" /> : "Reserve & Checkout"}
        </button>
      </div>
    </div>
  );
}