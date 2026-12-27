import { For, Show, createMemo, createSignal } from "solid-js";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, RotateCcw } from "@lucide/solid";
import type { CalendarBlockRange } from "~/components/properties/BookingCalendar";
import {
  formatUsDate,
  parseIsoYearMonth,
  parseUserDateInput,
} from "~/lib/date-format";

interface ParsedBlock {
  start: string;
  end: string;
  externalSource?: string | null;
}

function parsePgDateRange(
  rangeStr: string,
  externalSource?: string | null
): ParsedBlock | null {
  const match = rangeStr.match(/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2], externalSource };
}

function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  const m = String(monthZeroIndexed + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function resolveInitialYearMonth(anchorIso: string): { year: number; month: number } {
  const today = new Date();
  const match = anchorIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return { year: today.getFullYear(), month: today.getMonth() };
  }
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const currentStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const anchorStart = new Date(y, m, 1).getTime();
  if (Number.isNaN(anchorStart) || anchorStart < currentStart) {
    return { year: today.getFullYear(), month: today.getMonth() };
  }
  return { year: y, month: m };
}

export interface ReservationDateRangePickerProps {
  checkIn: string | null;
  checkOut: string | null;
  currentCheckIn: string;
  currentCheckOut: string;
  blockedRanges: CalendarBlockRange[];
  loading?: boolean;
  disabled?: boolean;
  onChange: (nextCheckIn: string | null, nextCheckOut: string | null) => void;
}

export default function ReservationDateRangePicker(
  props: ReservationDateRangePickerProps
) {
  const today = new Date();
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());
  const initial = resolveInitialYearMonth(props.currentCheckIn);

  const [viewYear, setViewYear] = createSignal(initial.year);
  const [viewMonth, setViewMonth] = createSignal(initial.month);
  const [checkInDraft, setCheckInDraft] = createSignal<string | null>(null);
  const [checkOutDraft, setCheckOutDraft] = createSignal<string | null>(null);
  const [rangeError, setRangeError] = createSignal<string | null>(null);

  let checkInInputEl: HTMLInputElement | undefined;
  let checkOutInputEl: HTMLInputElement | undefined;

  const displayedCheckIn = createMemo(
    () => checkInDraft() ?? (props.checkIn ? formatUsDate(props.checkIn) : "")
  );
  const displayedCheckOut = createMemo(
    () => checkOutDraft() ?? (props.checkOut ? formatUsDate(props.checkOut) : "")
  );

  const parsedBlocks = createMemo(() =>
    props.blockedRanges
      .map((b) => parsePgDateRange(b.blockedDates, b.externalSource ?? null))
      .filter((r): r is ParsedBlock => r !== null)
  );

  const getNightBlock = (dateIso: string): ParsedBlock | undefined =>
    parsedBlocks().find((b) => dateIso >= b.start && dateIso < b.end);

  const isNightBlocked = (dateIso: string): boolean => {
    if (dateIso < todayIso) return true;
    return Boolean(getNightBlock(dateIso));
  };

  const getBlockedTooltip = (dateIso: string): string | undefined => {
    if (dateIso < todayIso) return "Past date";
    const block = getNightBlock(dateIso);
    if (!block) return undefined;
    if (block.externalSource === "AIRBNB") return "Unavailable (booked on Airbnb)";
    if (block.externalSource === "VRBO") return "Unavailable (booked on Vrbo)";
    return "Unavailable";
  };

  const isRangeClear = (startIso: string, endIso: string): boolean =>
    !parsedBlocks().some((b) => startIso < b.end && endIso > b.start);

  const buildMonthCells = (year: number, month: number) => {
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
  };

  const displayedMonths = createMemo(() => {
    const y1 = viewYear();
    const m1 = viewMonth();
    const y2 = m1 === 11 ? y1 + 1 : y1;
    const m2 = (m1 + 1) % 12;

    const formatMonthTitle = (y: number, m: number) =>
      new Date(y, m, 1).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });

    return [
      {
        key: `${y1}-${m1}`,
        year: y1,
        month: m1,
        label: formatMonthTitle(y1, m1),
        days: buildMonthCells(y1, m1),
      },
      {
        key: `${y2}-${m2}`,
        year: y2,
        month: m2,
        label: formatMonthTitle(y2, m2),
        days: buildMonthCells(y2, m2),
      },
    ];
  });

  const monthRangeLabel = createMemo(() => {
    const [first, second] = displayedMonths();
    if (!first || !second) return "";
    const firstShort = new Date(first.year, first.month, 1).toLocaleDateString("en-US", {
      month: "short",
    });
    const secondShort = new Date(second.year, second.month, 1).toLocaleDateString("en-US", {
      month: "short",
    });
    return first.year === second.year
      ? `${firstShort} – ${secondShort} ${first.year}`
      : `${firstShort} ${first.year} – ${secondShort} ${second.year}`;
  });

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

  const jumpCalendarToIso = (iso: string) => {
    const parsed = parseIsoYearMonth(iso);
    if (
      parsed &&
      (parsed.year > today.getFullYear() ||
        (parsed.year === today.getFullYear() && parsed.month >= today.getMonth()))
    ) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  };

  const applyTypedCheckIn = (raw: string, onCommit: boolean): boolean => {
    if (props.disabled) return false;
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setRangeError(null);
      if (onCommit) setCheckInDraft(null);
      props.onChange(null, props.checkOut);
      return true;
    }

    if (parsed.kind === "incomplete") {
      setRangeError(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setRangeError(parsed.message);
      return false;
    }

    if (parsed.iso < todayIso) {
      setRangeError("Check-in date cannot be in the past.");
      return false;
    }

    if (isNightBlocked(parsed.iso)) {
      setRangeError(`${formatUsDate(parsed.iso)} is unavailable. Please choose an open check-in date.`);
      return false;
    }

    setRangeError(null);
    const keepOut =
      props.checkOut &&
      props.checkOut > parsed.iso &&
      isRangeClear(parsed.iso, props.checkOut)
        ? props.checkOut
        : null;
    if (!keepOut && props.checkOut) {
      setCheckOutDraft(null);
    }
    props.onChange(parsed.iso, keepOut);
    jumpCalendarToIso(parsed.iso);
    if (onCommit) {
      setCheckInDraft(null);
      if (checkInInputEl) checkInInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const applyTypedCheckOut = (raw: string, onCommit: boolean): boolean => {
    if (props.disabled) return false;
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setRangeError(null);
      if (onCommit) setCheckOutDraft(null);
      props.onChange(props.checkIn, null);
      return true;
    }

    if (parsed.kind === "incomplete") {
      setRangeError(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setRangeError(parsed.message);
      return false;
    }

    if (parsed.iso < todayIso) {
      setRangeError("Check-out date cannot be in the past.");
      return false;
    }

    if (props.checkIn && parsed.iso <= props.checkIn) {
      setRangeError("Check-out must be after check-in.");
      return false;
    }

    if (props.checkIn && !isRangeClear(props.checkIn, parsed.iso)) {
      setRangeError(
        "Your selected dates overlap an unavailable date. Please choose another range."
      );
      return false;
    }

    setRangeError(null);
    props.onChange(props.checkIn, parsed.iso);
    jumpCalendarToIso(props.checkIn || parsed.iso);
    if (onCommit) {
      setCheckOutDraft(null);
      if (checkOutInputEl) checkOutInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const handleDateClick = (iso: string) => {
    if (props.disabled) return;
    setRangeError(null);
    setCheckInDraft(null);
    setCheckOutDraft(null);

    const currentIn = props.checkIn;
    const currentOut = props.checkOut;

    if (!currentIn || (currentIn && currentOut) || iso <= currentIn) {
      if (isNightBlocked(iso)) return;
      props.onChange(iso, null);
      return;
    }

    if (!isRangeClear(currentIn, iso)) {
      setRangeError(
        "Your selected dates overlap an unavailable date. Please choose another range."
      );
      return;
    }

    props.onChange(currentIn, iso);
  };

  const hasModifiedDates = () =>
    props.checkIn !== props.currentCheckIn || props.checkOut !== props.currentCheckOut;

  return (
    <div class="space-y-3">
      {/* Selected Check-In / Check-Out Editable Summary Bar */}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="grid grid-cols-2 border border-base-300 rounded-box overflow-hidden bg-base-100 flex-1 min-w-[220px]">
          <div class="px-3 py-2 border-r border-base-300 focus-within:bg-primary/5 transition">
            <div class="text-[10px] font-bold uppercase opacity-60">Check-In</div>
            <input
              ref={(el) => {
                checkInInputEl = el;
              }}
              type="text"
              inputmode="numeric"
              autocomplete="off"
              aria-label="Check-in date"
              placeholder="MM-DD-YYYY"
              disabled={props.disabled}
              value={displayedCheckIn()}
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckInDraft(raw);
                applyTypedCheckIn(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = props.checkIn ? formatUsDate(props.checkIn) : "";
                if (raw !== formatted || checkInDraft() !== null) {
                  applyTypedCheckIn(raw, true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const raw = e.currentTarget.value;
                const ok = applyTypedCheckIn(raw, true);
                if (ok && raw.trim() && !props.checkOut) {
                  checkOutInputEl?.focus();
                }
              }}
              class="w-full min-w-0 text-xs font-semibold mt-0.5 bg-transparent outline-none text-base-content placeholder:font-normal placeholder:opacity-55"
            />
          </div>
          <div class="px-3 py-2 focus-within:bg-primary/5 transition">
            <div class="text-[10px] font-bold uppercase opacity-60">Check-Out</div>
            <input
              ref={(el) => {
                checkOutInputEl = el;
              }}
              type="text"
              inputmode="numeric"
              autocomplete="off"
              aria-label="Check-out date"
              placeholder="MM-DD-YYYY"
              disabled={props.disabled}
              value={displayedCheckOut()}
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckOutDraft(raw);
                applyTypedCheckOut(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = props.checkOut ? formatUsDate(props.checkOut) : "";
                if (raw !== formatted || checkOutDraft() !== null) {
                  applyTypedCheckOut(raw, true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const raw = e.currentTarget.value;
                const ok = applyTypedCheckOut(raw, true);
                if (ok && raw.trim() && !props.checkIn) {
                  checkInInputEl?.focus();
                }
              }}
              class="w-full min-w-0 text-xs font-semibold mt-0.5 bg-transparent outline-none text-base-content placeholder:font-normal placeholder:opacity-55"
            />
          </div>
        </div>

        <Show when={props.checkIn && !props.checkOut && !props.disabled}>
          <span class="badge badge-primary badge-outline badge-sm">Select check-out</span>
        </Show>

        <Show when={hasModifiedDates() && !props.disabled}>
          <button
            type="button"
            class="btn btn-ghost btn-xs gap-1"
            onClick={() => {
              setRangeError(null);
              setCheckInDraft(null);
              setCheckOutDraft(null);
              props.onChange(props.currentCheckIn, props.currentCheckOut);
            }}
          >
            <RotateCcw class="w-3 h-3" /> Reset Dates
          </button>
        </Show>
      </div>

      {/* Interactive Two-Month Calendar */}
      <div
        class={`border border-base-300 rounded-box p-3 bg-base-100 space-y-3 ${
          props.disabled ? "opacity-65" : ""
        }`}
      >
        <div class="flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous month"
            class="btn btn-ghost btn-xs btn-circle"
            onClick={prevMonth}
          >
            <ChevronLeft class="w-4 h-4" />
          </button>
          <span class="text-xs font-semibold flex items-center gap-1.5">
            <CalendarIcon class="w-3.5 h-3.5 opacity-70" />
            {monthRangeLabel()}
            <Show when={props.loading}>
              <span class="loading loading-spinner loading-xs text-primary ml-1" />
            </Show>
          </span>
          <button
            type="button"
            aria-label="Next month"
            class="btn btn-ghost btn-xs btn-circle"
            onClick={nextMonth}
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <For each={displayedMonths()}>
            {(monthBlock) => (
              <div>
                <h5 class="text-xs font-bold text-center mb-1.5 opacity-85">
                  {monthBlock.label}
                </h5>

                <div class="grid grid-cols-7 text-center text-[11px] font-semibold opacity-60 mb-1">
                  <span>Su</span>
                  <span>Mo</span>
                  <span>Tu</span>
                  <span>We</span>
                  <span>Th</span>
                  <span>Fr</span>
                  <span>Sa</span>
                </div>

                <div class="grid grid-cols-7 gap-1 text-center">
                  <For each={monthBlock.days}>
                    {(cell) => {
                      if (!cell.iso || !cell.day) return <div class="h-7" />;
                      const iso = cell.iso;

                      const isStart = () => props.checkIn === iso;
                      const isEnd = () => props.checkOut === iso;
                      const isInRange = () => {
                        const s = props.checkIn;
                        const e = props.checkOut;
                        return Boolean(s && e && iso > s && iso < e);
                      };
                      const isInOriginalStay = () =>
                        iso >= props.currentCheckIn && iso <= props.currentCheckOut;

                      const isDisabled = () => {
                        if (props.disabled) return true;
                        const s = props.checkIn;
                        const e = props.checkOut;
                        if (s && !e && iso > s) {
                          return !isRangeClear(s, iso);
                        }
                        return isNightBlocked(iso);
                      };

                      return (
                        <button
                          type="button"
                          disabled={isDisabled()}
                          title={
                            getBlockedTooltip(iso) ??
                            (isInOriginalStay() ? "Current reservation date" : undefined)
                          }
                          onClick={() => handleDateClick(iso)}
                          class={`h-7 rounded-btn text-xs font-medium transition ${
                            isStart() || isEnd()
                              ? "bg-primary text-primary-content font-bold"
                              : isInRange()
                              ? "bg-primary/20 text-base-content"
                              : isDisabled()
                              ? "opacity-30 line-through cursor-not-allowed"
                              : isInOriginalStay()
                              ? "border border-dashed border-warning bg-warning/10 hover:bg-warning/20"
                              : "hover:bg-base-200"
                          }`}
                        >
                          {cell.day}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>

        {/* Legend */}
        <div class="flex flex-wrap items-center gap-3 pt-2 border-t border-base-200 text-[11px] opacity-75">
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-3 h-3 rounded bg-primary" /> Selected Dates
          </span>
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-3 h-3 rounded border border-dashed border-warning bg-warning/15" />{" "}
            Current Reservation
          </span>
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-3 h-3 rounded bg-base-300 opacity-50" /> Unavailable
          </span>
        </div>
      </div>

      <Show when={rangeError()}>
        {(err) => (
          <div class="alert alert-error text-xs py-2">
            <span>{err()}</span>
          </div>
        )}
      </Show>
    </div>
  );
}
