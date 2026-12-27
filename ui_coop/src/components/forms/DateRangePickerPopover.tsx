import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  X,
} from "@lucide/solid";
import {
  formatUsDate,
  getTodayParts,
  parseIsoYearMonth,
  parseUserDateInput,
  toIsoDate,
} from "~/lib/date-format";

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
  const [checkInDraft, setCheckInDraft] = createSignal<string | null>(null);
  const [checkOutDraft, setCheckOutDraft] = createSignal<string | null>(null);
  const [inputError, setInputError] = createSignal<string | null>(null);

  let containerEl: HTMLDivElement | undefined;
  let checkInInputEl: HTMLInputElement | undefined;
  let checkOutInputEl: HTMLInputElement | undefined;

  const displayedCheckIn = createMemo(
    () => checkInDraft() ?? (props.checkIn ? formatUsDate(props.checkIn) : "")
  );
  const displayedCheckOut = createMemo(
    () => checkOutDraft() ?? (props.checkOut ? formatUsDate(props.checkOut) : "")
  );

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

  const jumpCalendarToIso = (iso: string) => {
    const parsed = parseIsoYearMonth(iso);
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
  };

  const openPopover = (anchorIso?: string) => {
    const targetIso = anchorIso || props.checkIn || props.checkOut;
    if (targetIso) {
      jumpCalendarToIso(targetIso);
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

  const applyTypedCheckIn = (raw: string, onCommit: boolean): boolean => {
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setInputError(null);
      if (onCommit) setCheckInDraft(null);
      if (props.checkIn) {
        props.onChange("", props.checkOut);
      }
      return true;
    }

    if (parsed.kind === "incomplete") {
      setInputError(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setInputError(parsed.message);
      return false;
    }

    if (parsed.iso < today.iso) {
      setInputError("Check-in date cannot be in the past.");
      return false;
    }

    setInputError(null);
    const nextOut = props.checkOut && props.checkOut > parsed.iso ? props.checkOut : "";
    if (!nextOut && props.checkOut) {
      setCheckOutDraft(null);
    }
    props.onChange(parsed.iso, nextOut);
    jumpCalendarToIso(parsed.iso);
    if (onCommit) {
      setCheckInDraft(null);
      if (checkInInputEl) checkInInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const applyTypedCheckOut = (raw: string, onCommit: boolean): boolean => {
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setInputError(null);
      if (onCommit) setCheckOutDraft(null);
      if (props.checkOut) {
        props.onChange(props.checkIn, "");
      }
      return true;
    }

    if (parsed.kind === "incomplete") {
      setInputError(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setInputError(parsed.message);
      return false;
    }

    if (parsed.iso < today.iso) {
      setInputError("Check-out date cannot be in the past.");
      return false;
    }

    if (props.checkIn && parsed.iso <= props.checkIn) {
      setInputError("Check-out must be after check-in.");
      return false;
    }

    setInputError(null);
    props.onChange(props.checkIn, parsed.iso);
    jumpCalendarToIso(props.checkIn || parsed.iso);
    if (onCommit) {
      setCheckOutDraft(null);
      if (checkOutInputEl) checkOutInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const handleCheckInKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.key !== "Enter") return;
    const raw = e.currentTarget.value;
    const formatted = props.checkIn ? formatUsDate(props.checkIn) : "";
    if (raw !== formatted || checkInDraft() !== null) {
      const ok = applyTypedCheckIn(raw, true);
      if (!ok) {
        e.preventDefault();
        return;
      }
    }
    if ((props.checkIn || raw.trim()) && !props.checkOut) {
      e.preventDefault();
      checkOutInputEl?.focus();
    } else {
      setOpen(false);
    }
  };

  const handleCheckOutKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.key !== "Enter") return;
    const raw = e.currentTarget.value;
    const formatted = props.checkOut ? formatUsDate(props.checkOut) : "";
    if (raw !== formatted || checkOutDraft() !== null) {
      const ok = applyTypedCheckOut(raw, true);
      if (!ok) {
        e.preventDefault();
        return;
      }
    }
    if ((props.checkOut || raw.trim()) && !props.checkIn) {
      e.preventDefault();
      checkInInputEl?.focus();
    } else {
      setOpen(false);
    }
  };

  const handleDateClick = (iso: string) => {
    if (iso < today.iso) return;

    const currentIn = props.checkIn;
    const currentOut = props.checkOut;

    setInputError(null);
    setCheckInDraft(null);
    setCheckOutDraft(null);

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
    setCheckInDraft(null);
    setCheckOutDraft(null);
    setInputError(null);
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

  const hasAnyValue = () =>
    Boolean(props.checkIn || props.checkOut || checkInDraft() || checkOutDraft());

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

      {/* Combined Check-In | Check-Out Editable Trigger */}
      <div
        class={`flex items-center border rounded-field bg-base-100 transition ${
          inputError()
            ? "border-error ring-2 ring-error/20"
            : open()
            ? "border-primary ring-2 ring-primary/20"
            : "border-base-content/20 hover:border-base-content/40"
        } ${isSmall() ? "h-8 text-xs" : "h-10 text-sm"}`}
      >
        <div class="grid grid-cols-2 flex-1 h-full items-center min-w-0">
          {/* Check-In field + calendar toggle button */}
          <div class="flex items-center gap-1.5 pl-2 pr-2 h-full border-r border-base-300 min-w-0">
            <button
              type="button"
              aria-expanded={open() ? "true" : "false"}
              aria-haspopup="dialog"
              aria-label="Choose check-in and check-out dates"
              title="Open calendar"
              onClick={togglePopover}
              class="btn btn-ghost btn-xs btn-square shrink-0 opacity-75 hover:opacity-100"
            >
              <CalendarIcon class={isSmall() ? "w-3.5 h-3.5" : "w-4 h-4"} />
            </button>
            <input
              ref={(el) => {
                checkInInputEl = el;
              }}
              type="text"
              inputmode="numeric"
              autocomplete="off"
              aria-label="Check-in date"
              placeholder="MM-DD-YYYY"
              value={displayedCheckIn()}
              onFocus={() => {
                if (!open()) openPopover(props.checkIn);
              }}
              onClick={() => {
                if (!open()) openPopover(props.checkIn);
              }}
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckInDraft(raw);
                if (!open()) setOpen(true);
                applyTypedCheckIn(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = props.checkIn ? formatUsDate(props.checkIn) : "";
                if (raw !== formatted || checkInDraft() !== null) {
                  applyTypedCheckIn(raw, true);
                }
              }}
              onKeyDown={handleCheckInKeyDown}
              class="w-full min-w-0 h-full bg-transparent outline-none font-medium text-base-content placeholder:font-normal placeholder:opacity-55"
            />
          </div>

          {/* Check-Out field + nights badge */}
          <div class="flex items-center justify-between gap-1 px-2.5 h-full min-w-0">
            <input
              ref={(el) => {
                checkOutInputEl = el;
              }}
              type="text"
              inputmode="numeric"
              autocomplete="off"
              aria-label="Check-out date"
              placeholder="MM-DD-YYYY"
              value={displayedCheckOut()}
              onFocus={() => {
                if (!open()) openPopover(props.checkOut || props.checkIn);
              }}
              onClick={() => {
                if (!open()) openPopover(props.checkOut || props.checkIn);
              }}
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckOutDraft(raw);
                if (!open()) setOpen(true);
                applyTypedCheckOut(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = props.checkOut ? formatUsDate(props.checkOut) : "";
                if (raw !== formatted || checkOutDraft() !== null) {
                  applyTypedCheckOut(raw, true);
                }
              }}
              onKeyDown={handleCheckOutKeyDown}
              class="w-full min-w-0 h-full bg-transparent outline-none font-medium text-base-content placeholder:font-normal placeholder:opacity-55"
            />
            <Show when={nights() > 0 && !isSmall()}>
              <span class="badge badge-primary badge-soft badge-xs shrink-0">
                {nights()}n
              </span>
            </Show>
          </div>
        </div>

        <Show when={hasAnyValue()}>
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

      {/* Inline validation error when popover is closed */}
      <Show when={inputError() && !open()}>
        <p role="alert" class="mt-1 text-xs text-error">
          {inputError()}
        </p>
      </Show>

      {/* Two-Month Calendar Popover */}
      <Show when={open()}>
        <div
          role="dialog"
          aria-label="Select check-in and check-out dates"
          class="absolute left-0 right-0 sm:right-auto sm:w-[34rem] max-w-[calc(100vw-2rem)] z-50 mt-2 rounded-box border border-base-300 bg-base-100 p-4 shadow-2xl space-y-3"
          onMouseLeave={() => setHoveredIso(null)}
        >
          <Show when={inputError()}>
            <div role="alert" class="alert alert-error alert-soft py-2 px-3 text-xs">
              <span>{inputError()}</span>
            </div>
          </Show>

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
                    ? `Check-in: ${formatUsDate(props.checkIn)} — type or pick check-out`
                    : "Type MM-DD-YYYY above or click dates"
                }
              >
                {formatUsDate(props.checkIn)} → {formatUsDate(props.checkOut)}
              </Show>
            </span>

            <div class="flex items-center gap-1.5">
              <Show when={hasAnyValue()}>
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
