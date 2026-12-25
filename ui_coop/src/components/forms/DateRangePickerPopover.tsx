import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  X,
} from "@lucide/solid";
import { formatUsDate } from "~/lib/date-format";

function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  const m = String(monthZeroIndexed + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function getTodayParts(): { year: number; month: number; day: number; iso: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  return { year, month, day, iso: toIsoDate(year, month, day) };
}

function parseIsoYearMonth(iso: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { year, month };
}

function countNights(checkIn: string, checkOut: string): number {
  const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checkIn);
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checkOut);
  if (!startMatch || !endMatch) return 0;
  const startUtc = Date.UTC(
    Number(startMatch[1]),
    Number(startMatch[2]) - 1,
    Number(startMatch[3])
  );
  const endUtc = Date.UTC(
    Number(endMatch[1]),
    Number(endMatch[2]) - 1,
    Number(endMatch[3])
  );
  return Math.max(0, Math.round((endUtc - startUtc) / 86_400_000));
}

function buildMonthCells(year: number, month: number) {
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
}

export interface DateRangePickerPopoverProps {
  checkIn: string;
  checkOut: string;
  onChange: (nextCheckIn: string, nextCheckOut: string) => void;
  size?: "sm" | "md";
  labelClass?: string;
  class?: string;
}

export default function DateRangePickerPopover(props: DateRangePickerPopoverProps) {
  const today = getTodayParts();

  const [open, setOpen] = createSignal(false);
  const [viewYear, setViewYear] = createSignal(today.year);
  const [viewMonth, setViewMonth] = createSignal(today.month);
  const [hoveredIso, setHoveredIso] = createSignal<string | null>(null);
  let containerEl: HTMLDivElement | undefined;

  const nights = createMemo(() =>
    props.checkIn && props.checkOut ? countNights(props.checkIn, props.checkOut) : 0
  );

  const canGoPrevMonth = createMemo(
    () =>
      viewYear() > today.year ||
      (viewYear() === today.year && viewMonth() > today.month)
  );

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

  const openPopover = () => {
    const parsed = props.checkIn ? parseIsoYearMonth(props.checkIn) : null;
    if (
      parsed &&
      (parsed.year > today.year ||
        (parsed.year === today.year && parsed.month >= today.month))
    ) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    } else {
      setViewYear(today.year);
      setViewMonth(today.month);
    }
    setOpen(true);
  };

  const togglePopover = () => {
    if (open()) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  const prevMonth = () => {
    if (!canGoPrevMonth()) return;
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
    if (iso < today.iso) return;

    const currentIn = props.checkIn;
    const currentOut = props.checkOut;

    if (!currentIn || (currentIn && currentOut) || iso <= currentIn) {
      props.onChange(iso, "");
      return;
    }

    props.onChange(currentIn, iso);
    setHoveredIso(null);
    setOpen(false);
  };

  const handleClear = (e?: Event) => {
    e?.stopPropagation();
    props.onChange("", "");
    setHoveredIso(null);
  };

  // Close on outside click or Escape while popover is open
  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen || typeof document === "undefined") return;

      const handlePointerDown = (event: MouseEvent) => {
        const target = event.target as Node | null;
        if (containerEl && target && !containerEl.contains(target)) {
          setOpen(false);
        }
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setOpen(false);
        }
      };

      document.addEventListener("mousedown", handlePointerDown);
      document.addEventListener("keydown", handleKeyDown);

      return () => {
        document.removeEventListener("mousedown", handlePointerDown);
        document.removeEventListener("keydown", handleKeyDown);
      };
    }
  );

  const isSmall = () => props.size === "sm";
  const resolvedLabelClass = () =>
    props.labelClass ??
    (isSmall()
      ? "label-text text-xs font-semibold mb-1"
      : "label-text text-xs font-bold uppercase opacity-70 mb-1");

  return (
    <div
      ref={(el) => {
        containerEl = el;
      }}
      class={`relative ${props.class ?? ""}`}
    >
      {/* Column labels matching sibling form inputs */}
      <div class="grid grid-cols-2 gap-3">
        <span class={resolvedLabelClass()}>Check-In</span>
        <span class={resolvedLabelClass()}>Check-Out</span>
      </div>

      {/* Combined Check-In | Check-Out Trigger */}
      <div
        class={`flex items-center border rounded-field bg-base-100 transition ${
          open()
            ? "border-primary ring-2 ring-primary/20"
            : "border-base-content/20 hover:border-base-content/40"
        } ${isSmall() ? "h-8 text-xs" : "h-10 text-sm"}`}
      >
        <button
          type="button"
          aria-expanded={open() ? "true" : "false"}
          aria-haspopup="dialog"
          aria-label="Choose check-in and check-out dates"
          onClick={togglePopover}
          class="grid grid-cols-2 flex-1 h-full items-center text-left cursor-pointer"
        >
          <span
            class={`flex items-center gap-1.5 px-3 h-full border-r border-base-300 truncate ${
              props.checkIn ? "font-medium text-base-content" : "opacity-55"
            }`}
          >
            <CalendarIcon class={isSmall() ? "w-3.5 h-3.5 shrink-0 opacity-70" : "w-4 h-4 shrink-0 opacity-70"} />
            <span class="truncate">
              {props.checkIn ? formatUsDate(props.checkIn) : "Add date"}
            </span>
          </span>
          <span
            class={`flex items-center justify-between gap-1 px-3 h-full truncate ${
              props.checkOut ? "font-medium text-base-content" : "opacity-55"
            }`}
          >
            <span class="truncate">
              {props.checkOut ? formatUsDate(props.checkOut) : "Add date"}
            </span>
            <Show when={nights() > 0 && !isSmall()}>
              <span class="badge badge-primary badge-soft badge-xs shrink-0">
                {nights()}n
              </span>
            </Show>
          </span>
        </button>

        <Show when={props.checkIn || props.checkOut}>
          <button
            type="button"
            aria-label="Clear dates"
            title="Clear dates"
            onClick={handleClear}
            class="btn btn-ghost btn-xs btn-square mr-1 shrink-0"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </Show>
      </div>

      {/* Two-Month Calendar Popover */}
      <Show when={open()}>
        <div
          role="dialog"
          aria-label="Select check-in and check-out dates"
          class="absolute left-0 right-0 sm:right-auto sm:w-[34rem] max-w-[calc(100vw-2rem)] z-50 mt-2 rounded-box border border-base-300 bg-base-100 p-4 shadow-2xl space-y-3"
          onMouseLeave={() => setHoveredIso(null)}
        >
          {/* Header: Month Navigation + Status Prompt */}
          <div class="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous month"
              disabled={!canGoPrevMonth()}
              class="btn btn-ghost btn-xs btn-circle"
              onClick={prevMonth}
            >
              <ChevronLeft class="w-4 h-4" />
            </button>

            <div class="flex flex-wrap items-center justify-center gap-2">
              <span class="text-xs font-semibold flex items-center gap-1.5">
                <CalendarIcon class="w-3.5 h-3.5 opacity-70" />
                {monthRangeLabel()}
              </span>
              <Show
                when={props.checkIn && !props.checkOut}
                fallback={
                  <Show when={nights() > 0}>
                    <span class="badge badge-primary badge-sm">
                      {nights()} {nights() === 1 ? "night" : "nights"}
                    </span>
                  </Show>
                }
              >
                <span class="badge badge-primary badge-outline badge-xs">
                  Select check-out
                </span>
              </Show>
            </div>

            <button
              type="button"
              aria-label="Next month"
              class="btn btn-ghost btn-xs btn-circle"
              onClick={nextMonth}
            >
              <ChevronRight class="w-4 h-4" />
            </button>
          </div>

          {/* Two-Month Grid */}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <For each={displayedMonths()}>
              {(monthBlock) => (
                <div>
                  <h5 class="text-xs font-bold text-center mb-2 opacity-85">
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
                        if (!cell.iso || !cell.day) return <div class="h-8" />;
                        const iso = cell.iso;

                        const isPast = () => iso < today.iso;
                        const isStart = () => props.checkIn === iso;
                        const isEnd = () => props.checkOut === iso;
                        const isInSelectedRange = () => {
                          const s = props.checkIn;
                          const e = props.checkOut;
                          return Boolean(s && e && iso > s && iso < e);
                        };
                        const isInHoverRange = () => {
                          const s = props.checkIn;
                          const e = props.checkOut;
                          const h = hoveredIso();
                          return Boolean(s && !e && h && h > s && iso > s && iso <= h);
                        };

                        return (
                          <button
                            type="button"
                            disabled={isPast()}
                            aria-label={iso}
                            aria-pressed={isStart() || isEnd() ? "true" : "false"}
                            onMouseEnter={() => {
                              if (!isPast()) setHoveredIso(iso);
                            }}
                            onClick={() => handleDateClick(iso)}
                            class={`h-8 rounded-btn text-xs font-medium transition ${
                              isStart() || isEnd()
                                ? "bg-primary text-primary-content font-bold"
                                : isInSelectedRange()
                                ? "bg-primary/20 text-base-content"
                                : isInHoverRange()
                                ? "bg-primary/10 text-base-content"
                                : isPast()
                                ? "opacity-30 line-through cursor-not-allowed"
                                : "hover:bg-base-200 cursor-pointer"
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

          {/* Footer */}
          <div class="flex items-center justify-between pt-2 border-t border-base-200 text-xs">
            <span class="opacity-70">
              <Show
                when={props.checkIn && props.checkOut}
                fallback={
                  props.checkIn
                    ? `Check-in: ${formatUsDate(props.checkIn)} — pick check-out`
                    : "Click a check-in date, then check-out"
                }
              >
                {formatUsDate(props.checkIn)} → {formatUsDate(props.checkOut)}
              </Show>
            </span>

            <div class="flex items-center gap-1.5">
              <Show when={props.checkIn || props.checkOut}>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={handleClear}
                >
                  Clear dates
                </button>
              </Show>
              <button
                type="button"
                class="btn btn-primary btn-xs"
                onClick={() => setOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
}
