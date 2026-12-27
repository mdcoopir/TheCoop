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

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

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

export interface DateInputProps {
  /** ISO YYYY-MM-DD value (or empty string) */
  value: string;
  onChange: (nextIso: string) => void;
  /** Optional minimum ISO YYYY-MM-DD date */
  min?: string;
  /** Optional maximum ISO YYYY-MM-DD date */
  max?: string;
  size?: "xs" | "sm" | "md";
  placeholder?: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
  autocomplete?: string;
  align?: "left" | "right";
  class?: string;
}

export default function DateInput(props: DateInputProps) {
  const today = getTodayParts();

  const [open, setOpen] = createSignal(false);
  const [viewYear, setViewYear] = createSignal(today.year);
  const [viewMonth, setViewMonth] = createSignal(today.month);
  const [draft, setDraft] = createSignal<string | null>(null);
  const [inputError, setInputError] = createSignal<string | null>(null);

  let containerEl: HTMLDivElement | undefined;
  let inputEl: HTMLInputElement | undefined;

  const displayedValue = createMemo(
    () => draft() ?? (props.value ? formatUsDate(props.value) : "")
  );

  const minBounds = createMemo(() =>
    props.min ? parseIsoYearMonth(props.min) : null
  );
  const maxBounds = createMemo(() =>
    props.max ? parseIsoYearMonth(props.max) : null
  );

  const yearOptions = createMemo(() => {
    const minY = minBounds()?.year ?? Math.min(today.year - 10, 2020);
    const maxY = maxBounds()?.year ?? today.year + 10;
    const years: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      years.push(y);
    }
    if (!years.includes(viewYear())) {
      years.push(viewYear());
      years.sort((a, b) => a - b);
    }
    return years;
  });

  const isDateDisabled = (iso: string): boolean => {
    if (props.min && iso < props.min) return true;
    if (props.max && iso > props.max) return true;
    return false;
  };

  const canGoPrevMonth = createMemo(() => {
    const mb = minBounds();
    if (!mb) return viewYear() > 1900 || viewMonth() > 0;
    return viewYear() > mb.year || (viewYear() === mb.year && viewMonth() > mb.month);
  });

  const canGoNextMonth = createMemo(() => {
    const xb = maxBounds();
    if (!xb) return viewYear() < 2100 || viewMonth() < 11;
    return viewYear() < xb.year || (viewYear() === xb.year && viewMonth() < xb.month);
  });

  const monthCells = createMemo(() => buildMonthCells(viewYear(), viewMonth()));

  const jumpCalendarToIso = (iso: string) => {
    const parsed = parseIsoYearMonth(iso);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      return;
    }
    // Anchor inside [min, max] if today is outside bounds (e.g. 18+ birth date)
    if (props.max && today.iso > props.max) {
      const xb = maxBounds();
      if (xb) {
        setViewYear(xb.year);
        setViewMonth(xb.month);
        return;
      }
    }
    if (props.min && today.iso < props.min) {
      const mb = minBounds();
      if (mb) {
        setViewYear(mb.year);
        setViewMonth(mb.month);
        return;
      }
    }
    setViewYear(today.year);
    setViewMonth(today.month);
  };

  const openPopover = () => {
    if (props.disabled) return;
    jumpCalendarToIso(props.value);
    setOpen(true);
  };

  const togglePopover = () => {
    if (props.disabled) return;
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
    if (!canGoNextMonth()) return;
    if (viewMonth() === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const applyTypedValue = (raw: string, onCommit: boolean): boolean => {
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setInputError(null);
      if (onCommit) setDraft(null);
      if (props.value) {
        props.onChange("");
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

    if (props.min && parsed.iso < props.min) {
      setInputError(`Date must be on or after ${formatUsDate(props.min)}.`);
      return false;
    }

    if (props.max && parsed.iso > props.max) {
      setInputError(`Date must be on or before ${formatUsDate(props.max)}.`);
      return false;
    }

    setInputError(null);
    props.onChange(parsed.iso);
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    if (onCommit) {
      setDraft(null);
      if (inputEl) inputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const handleDateClick = (iso: string) => {
    if (props.disabled || isDateDisabled(iso)) return;
    setInputError(null);
    setDraft(null);
    props.onChange(iso);
    setOpen(false);
  };

  const handleClear = (e?: Event) => {
    e?.stopPropagation();
    if (props.disabled) return;
    setDraft(null);
    setInputError(null);
    props.onChange("");
  };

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

  const sizeClasses = () => {
    if (props.size === "xs") return "h-6 text-xs";
    if (props.size === "md") return "h-10 text-sm";
    return "h-8 text-xs";
  };

  const iconClasses = () => {
    if (props.size === "xs") return "w-3 h-3";
    if (props.size === "md") return "w-4 h-4";
    return "w-3.5 h-3.5";
  };

  const hasValue = () => Boolean(props.value || draft());
  const canPickToday = () => !isDateDisabled(today.iso);

  return (
    <div
      ref={(el) => {
        containerEl = el;
      }}
      class={`relative ${props.class ?? ""}`}
    >
      <div
        class={`flex items-center border rounded-field bg-base-100 transition ${
          props.disabled
            ? "opacity-60 cursor-not-allowed border-base-content/15"
            : inputError()
            ? "border-error ring-2 ring-error/20"
            : open()
            ? "border-primary ring-2 ring-primary/20"
            : "border-base-content/20 hover:border-base-content/40"
        } ${sizeClasses()}`}
      >
        <input
          ref={(el) => {
            inputEl = el;
          }}
          type="text"
          inputmode="numeric"
          autocomplete={props.autocomplete ?? "off"}
          aria-label={props.ariaLabel}
          placeholder={props.placeholder ?? "MM-DD-YYYY"}
          required={props.required}
          disabled={props.disabled}
          value={displayedValue()}
          onFocus={() => {
            if (!open()) openPopover();
          }}
          onClick={() => {
            if (!open()) openPopover();
          }}
          onInput={(e) => {
            const raw = e.currentTarget.value;
            setDraft(raw);
            if (!open()) setOpen(true);
            applyTypedValue(raw, false);
          }}
          onBlur={(e) => {
            const raw = e.currentTarget.value;
            const formatted = props.value ? formatUsDate(props.value) : "";
            if (raw !== formatted || draft() !== null) {
              applyTypedValue(raw, true);
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const raw = e.currentTarget.value;
            const formatted = props.value ? formatUsDate(props.value) : "";
            if (raw !== formatted || draft() !== null) {
              const ok = applyTypedValue(raw, true);
              if (!ok) {
                e.preventDefault();
                return;
              }
            }
            setOpen(false);
          }}
          class="w-full min-w-0 h-full pl-2.5 pr-1 bg-transparent outline-none text-base-content placeholder:opacity-55"
        />

        <Show when={hasValue() && !props.disabled}>
          <button
            type="button"
            aria-label="Clear date"
            title="Clear date"
            onClick={handleClear}
            class="btn btn-ghost btn-xs btn-square h-5 w-5 min-h-0 shrink-0 opacity-65 hover:opacity-100"
          >
            <X class="w-3 h-3" />
          </button>
        </Show>

        <button
          type="button"
          disabled={props.disabled}
          aria-expanded={open() ? "true" : "false"}
          aria-haspopup="dialog"
          aria-label={props.ariaLabel ? `Open calendar for ${props.ariaLabel}` : "Open calendar"}
          title="Open calendar"
          onClick={togglePopover}
          class="btn btn-ghost btn-xs btn-square h-5 w-5 min-h-0 mr-1 shrink-0 opacity-75 hover:opacity-100"
        >
          <CalendarIcon class={iconClasses()} />
        </button>
      </div>

      <Show when={inputError() && !open()}>
        <p role="alert" class="mt-1 text-[11px] text-error">
          {inputError()}
        </p>
      </Show>

      <Show when={open()}>
        <div
          role="dialog"
          aria-label={props.ariaLabel ? `Calendar for ${props.ariaLabel}` : "Select date"}
          class={`absolute ${
            props.align === "right" ? "right-0" : "left-0"
          } z-50 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-box border border-base-300 bg-base-100 p-3 shadow-2xl space-y-2.5`}
        >
          <Show when={inputError()}>
            <div role="alert" class="alert alert-error alert-soft py-1.5 px-2.5 text-[11px]">
              <span>{inputError()}</span>
            </div>
          </Show>

          {/* Header with Prev / Month & Year selects / Next */}
          <div class="flex items-center justify-between gap-1">
            <button
              type="button"
              aria-label="Previous month"
              disabled={!canGoPrevMonth()}
              class="btn btn-ghost btn-xs btn-circle shrink-0"
              onClick={prevMonth}
            >
              <ChevronLeft class="w-3.5 h-3.5" />
            </button>

            <div class="flex items-center gap-1 min-w-0">
              <select
                aria-label="Month"
                class="select select-bordered select-xs min-w-0 max-w-[6.75rem]"
                value={viewMonth()}
                onChange={(e) => setViewMonth(Number(e.currentTarget.value))}
              >
                <For each={MONTH_NAMES}>
                  {(name, idx) => <option value={idx()}>{name}</option>}
                </For>
              </select>

              <select
                aria-label="Year"
                class="select select-bordered select-xs w-[4.75rem]"
                value={viewYear()}
                onChange={(e) => setViewYear(Number(e.currentTarget.value))}
              >
                <For each={yearOptions()}>
                  {(y) => <option value={y}>{y}</option>}
                </For>
              </select>
            </div>

            <button
              type="button"
              aria-label="Next month"
              disabled={!canGoNextMonth()}
              class="btn btn-ghost btn-xs btn-circle shrink-0"
              onClick={nextMonth}
            >
              <ChevronRight class="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Weekday headers */}
          <div class="grid grid-cols-7 text-center text-[11px] font-semibold opacity-60">
            <span>Su</span>
            <span>Mo</span>
            <span>Tu</span>
            <span>We</span>
            <span>Th</span>
            <span>Fr</span>
            <span>Sa</span>
          </div>

          {/* Day grid */}
          <div class="grid grid-cols-7 gap-0.5 text-center">
            <For each={monthCells()}>
              {(cell) => {
                if (!cell.iso || !cell.day) return <div class="h-7" />;
                const iso = cell.iso;
                const disabled = () => isDateDisabled(iso);
                const selected = () => props.value === iso;
                const isToday = () => iso === today.iso;

                return (
                  <button
                    type="button"
                    disabled={disabled()}
                    aria-label={iso}
                    aria-pressed={selected() ? "true" : "false"}
                    onClick={() => handleDateClick(iso)}
                    class={`h-7 rounded-btn text-xs font-medium transition ${
                      selected()
                        ? "bg-primary text-primary-content font-bold"
                        : disabled()
                        ? "opacity-30 line-through cursor-not-allowed"
                        : isToday()
                        ? "border border-primary/60 hover:bg-base-200 cursor-pointer"
                        : "hover:bg-base-200 cursor-pointer"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              }}
            </For>
          </div>

          {/* Footer */}
          <div class="flex items-center justify-between pt-2 border-t border-base-200 text-[11px]">
            <Show when={canPickToday()} fallback={<span class="opacity-65">Type MM-DD-YYYY</span>}>
              <button
                type="button"
                class="btn btn-ghost btn-xs text-primary"
                onClick={() => handleDateClick(today.iso)}
              >
                Today
              </button>
            </Show>

            <div class="flex items-center gap-1">
              <Show when={hasValue()}>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={handleClear}
                >
                  Clear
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
