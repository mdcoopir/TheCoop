import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  ShieldCheck,
  FlaskConical,
  CheckCircle2,
  RotateCcw,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { formatUsd, loadPlatformPricing } from "~/lib/platform-pricing";
import {
  formatUsDate,
  parseIsoYearMonth,
  parseUserDateInput,
} from "~/lib/date-format";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import PlusSavingsPromo from "~/components/membership/PlusSavingsPromo";
import {
  getDayRestrictionStatus,
  type PropertyDateRestriction,
} from "~/lib/date-restrictions";

export interface CalendarBlockRange {
  id: string;
  blockedDates: string; // PostgreSQL half-open daterange e.g. "[2026-12-10,2026-12-15)"
  reason: "BOOKED" | "OWNER_BLOCK" | "MAINTENANCE";
  externalSource?: "AIRBNB" | "VRBO" | string | null;
}

export interface RateOverrideRange {
  id: string;
  dateRange: string; // PostgreSQL half-open daterange
  nightlyRateCents: number;
  label?: string | null;
  minNights?: number | null;
}

export interface PropertyTaxRule {
  id: string;
  name: string;
  taxType: "PERCENTAGE" | "FLAT_PER_NIGHT" | "FLAT_PER_STAY" | string;
  rateBasisPoints: number;
  flatAmountCents: number;
  appliesToCleaningFee: boolean;
}

export interface BookingCalendarProps {
  propertyId: string;
  baseNightlyRateCents: number;
  pricingStrategy?: string;
  weekendNightlyRateCents?: number | null;
  weekendDays?: number[] | null;
  weeklyDiscountPercent?: number | null;
  monthlyDiscountPercent?: number | null;
  minNights?: number | null;
  maxNights?: number | null;
  cleaningFeeCents: number;
  securityDepositCents: number;
  maxGuests: number;
  blockedRanges: CalendarBlockRange[];
  rateOverrides: RateOverrideRange[];
  dateRestrictions?: PropertyDateRestriction[];
  taxRules?: PropertyTaxRule[];
  previewMode?: boolean;
  onBookingCreated?: (bookingId: string, totalAmountCents: number) => void;
}

interface ParsedRange {
  start: string; // YYYY-MM-DD (inclusive)
  end: string;   // YYYY-MM-DD (exclusive)
  rateCents?: number;
  minNights?: number | null;
  externalSource?: string | null;
}

function parsePgDateRange(
  rangeStr: string,
  rateCents?: number,
  externalSource?: string | null,
  minNights?: number | null
): ParsedRange | null {
  const match = rangeStr.match(/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2], rateCents, externalSource, minNights };
}

function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  const m = String(monthZeroIndexed + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export default function BookingCalendar(props: BookingCalendarProps) {
  const { user, getIdToken } = useAuth();

  const today = new Date();
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());

  const [viewYear, setViewYear] = createSignal(today.getFullYear());
  const [viewMonth, setViewMonth] = createSignal(today.getMonth());
  const [checkIn, setCheckIn] = createSignal<string | null>(null);
  const [checkOut, setCheckOut] = createSignal<string | null>(null);
  const [checkInDraft, setCheckInDraft] = createSignal<string | null>(null);
  const [checkOutDraft, setCheckOutDraft] = createSignal<string | null>(null);
  const [guestCount, setGuestCount] = createSignal(1);
  let checkInInputEl: HTMLInputElement | undefined;
  let checkOutInputEl: HTMLInputElement | undefined;

  const displayedCheckIn = createMemo(
    () => checkInDraft() ?? (checkIn() ? formatUsDate(checkIn()) : "")
  );
  const displayedCheckOut = createMemo(
    () => checkOutDraft() ?? (checkOut() ? formatUsDate(checkOut()) : "")
  );
  const [submitting, setSubmitting] = createSignal(false);
  const [dryRunStep, setDryRunStep] = createSignal<"idle" | "checkout" | "confirmed">("idle");
  const actionFb = createActionFeedback();
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [serviceFeeBasisPoints, setServiceFeeBasisPoints] = createSignal<number | null>(null);
  const [serviceFeeDiscountPercent, setServiceFeeDiscountPercent] = createSignal<number>(0);
  const [guestPlusBookingDiscount, setGuestPlusBookingDiscount] = createSignal<number>(20);
  const [pricingError, setPricingError] = createSignal<string | null>(null);

  const hasGuestPlus = () => {
    const u = user();
    if (!u) return false;
    return typeof u.hasGuestPlus === "boolean" ? u.hasGuestPlus : u.tier === "PREMIUM";
  };

  const showGuestPlusBookingPromo = () =>
    !props.previewMode &&
    !hasGuestPlus() &&
    guestPlusBookingDiscount() > 0 &&
    serviceFeeDiscountPercent() < guestPlusBookingDiscount();

  createEffect(
    () => user()?.id ?? null,
    (userId) => {
      void (async () => {
        try {
          const token = userId ? await getIdToken().catch(() => null) : null;
          const pricing = await loadPlatformPricing(token);
          setServiceFeeBasisPoints(pricing.bookingServiceFeeBasisPoints);
          setServiceFeeDiscountPercent(
            pricing.appliedDiscounts?.bookingServiceFeeDiscountPercent ?? 0
          );
          setGuestPlusBookingDiscount(pricing.guestPlusBookingFeeDiscountPercent ?? 20);
          setPricingError(null);
        } catch {
          setPricingError("Unable to load current service fee pricing.");
        }
      })();
    }
  );

  const parsedBlocks = createMemo(() =>
    props.blockedRanges
      .map((b) => parsePgDateRange(b.blockedDates, undefined, b.externalSource ?? null))
      .filter((r): r is ParsedRange => r !== null)
  );

  const parsedOverrides = createMemo(() =>
    props.rateOverrides
      .map((o) => parsePgDateRange(o.dateRange, o.nightlyRateCents, null, o.minNights ?? null))
      .filter((r): r is ParsedRange => r !== null)
  );

  // A night is occupied if dateIso falls inside [start, end)
  const getNightBlock = (dateIso: string): ParsedRange | undefined => {
    return parsedBlocks().find((b) => dateIso >= b.start && dateIso < b.end);
  };

  const isNightBlocked = (dateIso: string): boolean => {
    if (dateIso < todayIso) return true;
    return Boolean(getNightBlock(dateIso));
  };

  const getDateRestriction = (dateIso: string) =>
    getDayRestrictionStatus(dateIso, props.dateRestrictions);

  const getBlockedTooltip = (dateIso: string): string | undefined => {
    if (dateIso < todayIso) return "Past date";
    const block = getNightBlock(dateIso);
    if (block) {
      if (block.externalSource === "AIRBNB") return "Unavailable (booked on Airbnb)";
      if (block.externalSource === "VRBO") return "Unavailable (booked on Vrbo)";
      return "Unavailable";
    }
    const rest = getDateRestriction(dateIso);
    const labelSuffix = rest.labels.length > 0 ? ` (${rest.labels.join(", ")})` : "";
    const s = checkIn();
    const e = checkOut();
    if (s && !e && dateIso > s) {
      if (rest.noCheckOut) {
        return `Check-out not allowed on this date${labelSuffix} — you can still stay through it`;
      }
      return undefined;
    }
    if (rest.noCheckIn && rest.noCheckOut) {
      return `No check-in or check-out on this date${labelSuffix} — you can still stay through it`;
    }
    if (rest.noCheckIn) {
      return `Check-in not allowed on this date${labelSuffix} — you can still stay through it`;
    }
    if (rest.noCheckOut) {
      return `Check-out not allowed on this date${labelSuffix}`;
    }
    return undefined;
  };

  // Check whether every night in [startIso, endIso) is open
  const isRangeClear = (startIso: string, endIso: string): boolean => {
    return !parsedBlocks().some((b) => startIso < b.end && endIso > b.start);
  };

  const strategy = () => props.pricingStrategy ?? "FIXED_BASE";
  const useSeasonalOverrides = () =>
    strategy() === "SEASONAL_AND_HOLIDAY" || strategy() === "SMART_BALANCED";
  const useWeekendRates = () =>
    (strategy() === "WEEKEND_PREMIUM" || strategy() === "SMART_BALANCED") &&
    Boolean(props.weekendNightlyRateCents && props.weekendNightlyRateCents > 0);
  const useStayDiscounts = () =>
    strategy() === "LENGTH_OF_STAY" || strategy() === "SMART_BALANCED";
  const weekendDaySet = createMemo(() => {
    const days = props.weekendDays;
    return new Set(Array.isArray(days) && days.length > 0 ? days : [5, 6]);
  });

  const getNightlyRateInfo = (dateIso: string): { rateCents: number; minNights: number | null } => {
    if (useSeasonalOverrides()) {
      const match = parsedOverrides().find((o) => dateIso >= o.start && dateIso < o.end);
      if (match && typeof match.rateCents === "number") {
        return { rateCents: match.rateCents, minNights: match.minNights ?? null };
      }
    }
    if (useWeekendRates() && props.weekendNightlyRateCents) {
      const dow = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
      if (weekendDaySet().has(dow)) {
        return { rateCents: props.weekendNightlyRateCents, minNights: null };
      }
    }
    return { rateCents: props.baseNightlyRateCents, minNights: null };
  };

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

  // Build calendar grids for 2 consecutive months starting on the viewed month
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
    setDryRunStep("idle");
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setErrorMsg(null);
      if (onCommit) setCheckInDraft(null);
      setCheckIn(null);
      return true;
    }

    if (parsed.kind === "incomplete") {
      setErrorMsg(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setErrorMsg(parsed.message);
      return false;
    }

    if (parsed.iso < todayIso) {
      setErrorMsg("Check-in date cannot be in the past.");
      return false;
    }

    if (isNightBlocked(parsed.iso)) {
      setErrorMsg(`${formatUsDate(parsed.iso)} is unavailable. Please choose an open check-in date.`);
      return false;
    }

    const inRest = getDateRestriction(parsed.iso);
    if (inRest.noCheckIn) {
      const labelSuffix = inRest.labels.length > 0 ? ` (${inRest.labels.join(", ")})` : "";
      setErrorMsg(
        `Check-in is not allowed on ${formatUsDate(parsed.iso)}${labelSuffix}. You can still stay through this date by checking in earlier.`
      );
      return false;
    }

    setErrorMsg(null);
    setCheckIn(parsed.iso);
    const currentOut = checkOut();
    if (currentOut && (currentOut <= parsed.iso || !isRangeClear(parsed.iso, currentOut))) {
      setCheckOut(null);
      setCheckOutDraft(null);
    }
    jumpCalendarToIso(parsed.iso);
    if (onCommit) {
      setCheckInDraft(null);
      if (checkInInputEl) checkInInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const applyTypedCheckOut = (raw: string, onCommit: boolean): boolean => {
    setDryRunStep("idle");
    const parsed = parseUserDateInput(raw, onCommit);

    if (parsed.kind === "empty") {
      setErrorMsg(null);
      if (onCommit) setCheckOutDraft(null);
      setCheckOut(null);
      return true;
    }

    if (parsed.kind === "incomplete") {
      setErrorMsg(null);
      return false;
    }

    if (parsed.kind === "invalid") {
      setErrorMsg(parsed.message);
      return false;
    }

    if (parsed.iso < todayIso) {
      setErrorMsg("Check-out date cannot be in the past.");
      return false;
    }

    const currentIn = checkIn();
    if (currentIn && parsed.iso <= currentIn) {
      setErrorMsg("Check-out must be after check-in.");
      return false;
    }

    if (currentIn && !isRangeClear(currentIn, parsed.iso)) {
      setErrorMsg("Your selected dates overlap an unavailable date. Please choose another range.");
      return false;
    }

    const outRest = getDateRestriction(parsed.iso);
    if (outRest.noCheckOut) {
      const labelSuffix = outRest.labels.length > 0 ? ` (${outRest.labels.join(", ")})` : "";
      setErrorMsg(
        `Check-out is not allowed on ${formatUsDate(parsed.iso)}${labelSuffix}. Please pick an earlier or later check-out date.`
      );
      return false;
    }

    setErrorMsg(null);
    setCheckOut(parsed.iso);
    jumpCalendarToIso(currentIn || parsed.iso);
    if (onCommit) {
      setCheckOutDraft(null);
      if (checkOutInputEl) checkOutInputEl.value = formatUsDate(parsed.iso);
    }
    return true;
  };

  const handleDateClick = (iso: string) => {
    setErrorMsg(null);
    setDryRunStep("idle");
    setCheckInDraft(null);
    setCheckOutDraft(null);
    const currentIn = checkIn();
    const currentOut = checkOut();

    // Start new selection if nothing selected, both selected, or clicked before checkIn
    if (!currentIn || (currentIn && currentOut) || iso <= currentIn) {
      if (isNightBlocked(iso)) return;
      const inRest = getDateRestriction(iso);
      if (inRest.noCheckIn) {
        const labelSuffix = inRest.labels.length > 0 ? ` (${inRest.labels.join(", ")})` : "";
        setErrorMsg(
          `Check-in is not allowed on ${formatUsDate(iso)}${labelSuffix}. You can still stay through this date by checking in earlier.`
        );
        return;
      }
      setCheckIn(iso);
      setCheckOut(null);
      return;
    }

    // Selecting checkOut (note: checkOut itself can be the start date of a blocked range)
    if (!isRangeClear(currentIn, iso)) {
      setErrorMsg("Your selected dates overlap an unavailable date. Please choose another range.");
      return;
    }

    const outRest = getDateRestriction(iso);
    if (outRest.noCheckOut) {
      const labelSuffix = outRest.labels.length > 0 ? ` (${outRest.labels.join(", ")})` : "";
      setErrorMsg(
        `Check-out is not allowed on ${formatUsDate(iso)}${labelSuffix}. Please pick an earlier or later check-out date.`
      );
      return;
    }

    setCheckOut(iso);
  };

  // Itemized price calculation matching backend pricing-strategy.service.ts
  const pricing = createMemo(() => {
    const start = checkIn();
    const end = checkOut();
    const feeBasisPoints = serviceFeeBasisPoints();
    if (!start || !end || feeBasisPoints === null) return null;

    let nights = 0;
    let rawSubtotalCents = 0;
    let effectiveMinNights = Math.max(1, props.minNights ?? 1);
    const effectiveMaxNights = Math.max(effectiveMinNights, props.maxNights ?? 30);
    const cursor = new Date(`${start}T00:00:00Z`);
    const endDate = new Date(`${end}T00:00:00Z`);

    while (cursor < endDate) {
      const iso = cursor.toISOString().slice(0, 10);
      const info = getNightlyRateInfo(iso);
      rawSubtotalCents += info.rateCents;
      if (info.minNights && info.minNights > effectiveMinNights) {
        effectiveMinNights = info.minNights;
      }
      nights += 1;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    let lengthOfStayDiscountPercent = 0;
    if (useStayDiscounts()) {
      const monthlyPct = props.monthlyDiscountPercent ?? 0;
      const weeklyPct = props.weeklyDiscountPercent ?? 0;
      if (nights >= 28 && monthlyPct > 0) {
        lengthOfStayDiscountPercent = monthlyPct;
      } else if (nights >= 7 && weeklyPct > 0) {
        lengthOfStayDiscountPercent = weeklyPct;
      }
    }

    const lengthOfStayDiscountCents =
      lengthOfStayDiscountPercent > 0
        ? Math.round((rawSubtotalCents * lengthOfStayDiscountPercent) / 100)
        : 0;
    const subtotalCents = Math.max(0, rawSubtotalCents - lengthOfStayDiscountCents);
    const serviceFeeCents = Math.round((subtotalCents * feeBasisPoints) / 10_000);

    const taxLineItems: Array<{ id: string; name: string; rateLabel: string; amountCents: number }> =
      [];
    let taxTotalCents = 0;
    for (const rule of props.taxRules ?? []) {
      let amountCents = 0;
      let rateLabel = "";
      if (rule.taxType === "FLAT_PER_NIGHT") {
        const flat = Math.max(0, Math.round(rule.flatAmountCents || 0));
        amountCents = flat * nights;
        rateLabel = `${formatUsd(flat)}/night`;
      } else if (rule.taxType === "FLAT_PER_STAY") {
        const flat = Math.max(0, Math.round(rule.flatAmountCents || 0));
        amountCents = flat;
        rateLabel = `${formatUsd(flat)}/stay`;
      } else {
        const bps = Math.max(0, Math.min(5000, Math.round(rule.rateBasisPoints || 0)));
        const taxableBase = subtotalCents + (rule.appliesToCleaningFee ? props.cleaningFeeCents : 0);
        amountCents = Math.round((taxableBase * bps) / 10_000);
        rateLabel = `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
      }
      if (amountCents > 0) {
        taxTotalCents += amountCents;
        taxLineItems.push({ id: rule.id, name: rule.name, rateLabel, amountCents });
      }
    }

    const totalAmountCents =
      subtotalCents + props.cleaningFeeCents + serviceFeeCents + taxTotalCents;

    const stayRuleError =
      nights < effectiveMinNights
        ? `Minimum stay for these dates is ${effectiveMinNights} night${effectiveMinNights === 1 ? "" : "s"}.`
        : nights > effectiveMaxNights
          ? `Maximum stay for this property is ${effectiveMaxNights} nights.`
          : null;

    return {
      nights,
      rawSubtotalCents,
      lengthOfStayDiscountPercent,
      lengthOfStayDiscountCents,
      subtotalCents,
      cleaningFeeCents: props.cleaningFeeCents,
      serviceFeeCents,
      taxLineItems,
      taxTotalCents,
      securityDepositCents: props.securityDepositCents,
      totalAmountCents,
      stayRuleError,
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
      setErrorMsg("Complete Profile & ID Verification, including email and phone verification, before booking.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/bookings`, {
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

      actionFb.markDone("reserve");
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
        <Show when={props.previewMode}>
          <div class="rounded-lg border border-warning/70 bg-warning/15 px-3 py-2 text-xs flex items-start gap-2">
            <FlaskConical class="w-4 h-4 text-warning shrink-0 mt-0.5" />
            <div>
              <p class="font-bold">Dry-Run Booking Simulator</p>
              <p class="opacity-80">
                Test dates, rates, discounts &amp; taxes like a real guest — no charge and no dates blocked.
              </p>
            </div>
          </div>
        </Show>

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
          <div class="p-2.5 border-r border-base-300 focus-within:bg-primary/5 transition">
            <div class="font-bold uppercase opacity-60">Check-In</div>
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
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckInDraft(raw);
                applyTypedCheckIn(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = checkIn() ? formatUsDate(checkIn()) : "";
                if (raw !== formatted || checkInDraft() !== null) {
                  applyTypedCheckIn(raw, true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const raw = e.currentTarget.value;
                const ok = applyTypedCheckIn(raw, true);
                if (ok && raw.trim() && !checkOut()) {
                  checkOutInputEl?.focus();
                }
              }}
              class="w-full min-w-0 text-sm font-medium mt-0.5 bg-transparent outline-none text-base-content placeholder:font-normal placeholder:opacity-55"
            />
          </div>
          <div class="p-2.5 focus-within:bg-primary/5 transition">
            <div class="font-bold uppercase opacity-60">Check-Out</div>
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
              onInput={(e) => {
                const raw = e.currentTarget.value;
                setCheckOutDraft(raw);
                applyTypedCheckOut(raw, false);
              }}
              onBlur={(e) => {
                const raw = e.currentTarget.value;
                const formatted = checkOut() ? formatUsDate(checkOut()) : "";
                if (raw !== formatted || checkOutDraft() !== null) {
                  applyTypedCheckOut(raw, true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const raw = e.currentTarget.value;
                const ok = applyTypedCheckOut(raw, true);
                if (ok && raw.trim() && !checkIn()) {
                  checkInInputEl?.focus();
                }
              }}
              class="w-full min-w-0 text-sm font-medium mt-0.5 bg-transparent outline-none text-base-content placeholder:font-normal placeholder:opacity-55"
            />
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
              onChange={(e) => {
                setGuestCount(Number(e.currentTarget.value));
                setDryRunStep("idle");
              }}
            >
              <For each={Array.from({ length: props.maxGuests }, (_, i) => i + 1)}>
                {(n) => <option value={n}>{n} guest{n > 1 ? "s" : ""}</option>}
              </For>
            </select>
          </div>
        </div>

        {/* Interactive Two-Month Calendar */}
        <div class="border border-base-300 rounded-box p-3 bg-base-200/40 space-y-3">
          <div class="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              class="btn btn-ghost btn-xs btn-circle"
              onClick={prevMonth}
            >
              <ChevronLeft class="w-4 h-4" />
            </button>
            <span class="text-sm font-semibold flex items-center gap-1.5">
              <CalendarIcon class="w-3.5 h-3.5 opacity-70" />
              {monthRangeLabel()}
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

          <div class="space-y-3">
            <For each={displayedMonths()}>
              {(monthBlock, idx) => (
                <div class={idx() > 0 ? "pt-2.5 border-t border-base-300/70" : ""}>
                  <h3 class="text-xs font-bold text-center mb-1.5 opacity-85">
                    {monthBlock.label}
                  </h3>

                  <div class="grid grid-cols-7 text-center text-[11px] font-semibold opacity-60 mb-1">
                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                  </div>

                  <div class="grid grid-cols-7 gap-1 text-center">
                    <For each={monthBlock.days}>
                      {(cell) => {
                        if (!cell.iso || !cell.day) return <div class="h-7" />;
                        const iso = cell.iso;

                        const isStart = () => checkIn() === iso;
                        const isEnd = () => checkOut() === iso;
                        const isInRange = () => {
                          const s = checkIn();
                          const e = checkOut();
                          return Boolean(s && e && iso > s && iso < e);
                        };

                        const dayRest = () => getDateRestriction(iso);
                        const isRestrictedForCurrentStep = () => {
                          const s = checkIn();
                          const e = checkOut();
                          if (s && !e && iso > s) {
                            return dayRest().noCheckOut;
                          }
                          return dayRest().noCheckIn;
                        };

                        // Allow clicking a blocked start date ONLY when picking checkOut
                        const isDisabled = () => {
                          const s = checkIn();
                          const e = checkOut();
                          if (s && !e && iso > s) {
                            return !isRangeClear(s, iso) || dayRest().noCheckOut;
                          }
                          return isNightBlocked(iso) || dayRest().noCheckIn;
                        };

                        const isRestrictedOnly = () =>
                          !isNightBlocked(iso) &&
                          (dayRest().noCheckIn || dayRest().noCheckOut);

                        return (
                          <button
                            type="button"
                            disabled={isDisabled()}
                            title={getBlockedTooltip(iso)}
                            onClick={() => handleDateClick(iso)}
                            class={`relative h-7 rounded-btn text-xs font-medium transition ${
                              isStart() || isEnd()
                                ? "bg-primary text-primary-content font-bold"
                                : isInRange()
                                ? "bg-primary/20 text-base-content"
                                : isDisabled() && isRestrictedOnly() && isRestrictedForCurrentStep()
                                ? "bg-warning/15 text-base-content/50 border border-warning/50 cursor-not-allowed"
                                : isDisabled()
                                ? "opacity-30 line-through cursor-not-allowed"
                                : isRestrictedOnly()
                                ? "border border-warning/50 hover:bg-base-300"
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
              )}
            </For>
          </div>
          <Show when={(props.dateRestrictions?.length ?? 0) > 0}>
            <div class="pt-2 border-t border-base-300/60 flex items-center gap-1.5 text-[11px] opacity-80">
              <span class="inline-block w-3 h-3 rounded bg-warning/20 border border-warning/60 shrink-0" />
              <span>
                Highlighted dates restrict check-in or check-out (hover for details) &mdash; you
                can still stay through them.
              </span>
            </div>
          </Show>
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
              <Show when={p().stayRuleError}>
                <div class="alert alert-warning text-xs py-2">
                  <span>{p().stayRuleError}</span>
                </div>
              </Show>
              <div class="flex justify-between">
                <span class="opacity-80">{p().nights} night{p().nights > 1 ? "s" : ""}</span>
                <span>{formatUsd(p().rawSubtotalCents)}</span>
              </div>
              <Show when={p().lengthOfStayDiscountCents > 0}>
                <div class="flex justify-between text-success font-medium">
                  <span>
                    {p().nights >= 28 ? "Monthly" : "Weekly"} stay discount ({p().lengthOfStayDiscountPercent}% off)
                  </span>
                  <span>-{formatUsd(p().lengthOfStayDiscountCents)}</span>
                </div>
              </Show>
              <Show when={p().cleaningFeeCents > 0}>
                <div class="flex justify-between">
                  <span class="opacity-80">Cleaning fee</span>
                  <span>{formatUsd(p().cleaningFeeCents)}</span>
                </div>
              </Show>
              <div class="flex justify-between items-center gap-2">
                <span class="opacity-80 flex flex-wrap items-center gap-1.5">
                  <span>Vacation Marketplace service fee</span>
                  <Show when={serviceFeeDiscountPercent() > 0}>
                    <span class="badge badge-success badge-outline badge-xs">
                      {user()?.hasGuestPlus &&
                      guestPlusBookingDiscount() > 0 &&
                      serviceFeeDiscountPercent() === guestPlusBookingDiscount()
                        ? `Guest Plus ${serviceFeeDiscountPercent()}% off`
                        : `${serviceFeeDiscountPercent()}% off applied`}
                    </span>
                  </Show>
                </span>
                <span>{formatUsd(p().serviceFeeCents)}</span>
              </div>
              <For each={p().taxLineItems}>
                {(tax) => (
                  <div class="flex justify-between gap-2">
                    <span class="opacity-80">
                      {tax.name} ({tax.rateLabel})
                    </span>
                    <span>{formatUsd(tax.amountCents)}</span>
                  </div>
                )}
              </For>
              <div class="flex justify-between font-bold text-base pt-2 border-t border-base-300">
                <span>Total</span>
                <span>{formatUsd(p().totalAmountCents)}</span>
              </div>
              <div class="flex items-center gap-1.5 text-[11px] text-success/90 bg-success/10 rounded-lg px-2.5 py-1.5">
                <ShieldCheck class="w-3.5 h-3.5 shrink-0" />
                <span>
                  <strong>0% host commission</strong> — 100% of the nightly rate goes to your host,
                  keeping guest fees well below major OTAs.
                </span>
              </div>
              <Show when={p().securityDepositCents > 0}>
                <div class="flex items-center gap-1.5 text-xs opacity-70 pt-1">
                  <ShieldCheck class="w-4 h-4 text-success shrink-0" />
                  <span>
                    Listing security deposit: {formatUsd(p().securityDepositCents)}. It is not collected by the platform and any separately collected deposit must be refunded in full.
                  </span>
                </div>
              </Show>
            </div>
          )}
        </Show>
        <Show when={pricingError()}>
          <div class="alert alert-error text-xs py-2">
            <span>{pricingError()}</span>
          </div>
        </Show>

        {/* Guest Plus Service Fee Savings Promo (non-Guest Plus users) */}
        <Show when={showGuestPlusBookingPromo()}>
          {(() => {
            const pct = () => guestPlusBookingDiscount();
            const currentPricing = () => pricing();
            const potentialSavingsCents = () => {
              const p = currentPricing();
              if (!p || p.serviceFeeCents <= 0) return 0;
              return Math.round((p.serviceFeeCents * pct()) / 100);
            };
            return (
              <PlusSavingsPromo
                plan="GUEST_PLUS"
                compact
                returnTo={`/properties/${props.propertyId}`}
                headline={
                  potentialSavingsCents() > 0
                    ? `Save ${formatUsd(potentialSavingsCents())} on this stay with Guest Plus`
                    : `Save ${pct()}% on booking service fees with Guest Plus`
                }
                detail={`Guest Plus members get ${pct()}% off Vacation Marketplace booking service fees (hosts still keep 100%) and AI trip assistance.`}
              />
            );
          })()}
        </Show>

        <Show
          when={props.previewMode}
          fallback={
            <button
              type="button"
              class={`btn w-full gap-1.5 ${actionFb.isDone("reserve") ? "btn-success" : "btn-primary"}`}
              disabled={
                !checkIn() ||
                !checkOut() ||
                serviceFeeBasisPoints() === null ||
                Boolean(pricing()?.stayRuleError) ||
                submitting()
              }
              onClick={handleReserve}
            >
              <ActionLabel
                pending={submitting()}
                done={actionFb.isDone("reserve")}
                idle="Reserve & Checkout"
                pendingText="Reserving..."
                doneText="Dates Reserved!"
              />
            </button>
          }
        >
          <Show when={dryRunStep() === "idle"}>
            <button
              type="button"
              class="btn btn-warning w-full gap-1.5"
              disabled={
                !checkIn() ||
                !checkOut() ||
                serviceFeeBasisPoints() === null ||
                Boolean(pricing()?.stayRuleError)
              }
              onClick={() => {
                if (!checkIn() || !checkOut() || pricing()?.stayRuleError) return;
                setErrorMsg(null);
                setDryRunStep("checkout");
              }}
            >
              <FlaskConical class="w-4 h-4" />
              Test Booking Flow (Dry Run)
            </button>
          </Show>

          <Show when={dryRunStep() === "checkout" && pricing()}>
            {(p) => {
              const hostPayoutCents = () => p().subtotalCents + p().cleaningFeeCents;
              return (
                <div class="rounded-box border-2 border-warning bg-base-200 p-3.5 space-y-3 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="badge badge-warning badge-sm font-bold gap-1">
                      <FlaskConical class="w-3 h-3" /> Simulated Checkout
                    </span>
                    <span class="opacity-70">Dry Run — No Charge</span>
                  </div>

                  <div class="space-y-1.5">
                    <div class="flex justify-between">
                      <span class="opacity-75">Dates</span>
                      <span class="font-semibold">
                        {formatUsDate(checkIn())} &rarr; {formatUsDate(checkOut())} ({p().nights} night{p().nights === 1 ? "" : "s"})
                      </span>
                    </div>
                    <div class="flex justify-between">
                      <span class="opacity-75">Guests</span>
                      <span class="font-semibold">
                        {guestCount()} guest{guestCount() === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div class="flex justify-between pt-1 border-t border-base-300">
                      <span class="opacity-75">Guest Total</span>
                      <span class="font-bold">{formatUsd(p().totalAmountCents)}</span>
                    </div>
                    <div class="flex justify-between text-success font-semibold">
                      <span>Estimated Host Payout (100%)</span>
                      <span>{formatUsd(hostPayoutCents())}</span>
                    </div>
                    <div class="flex justify-between opacity-75">
                      <span>Platform Service Fee (paid by guest)</span>
                      <span>{formatUsd(p().serviceFeeCents)}</span>
                    </div>
                    <Show when={p().taxTotalCents > 0}>
                      <div class="flex justify-between opacity-75">
                        <span>Estimated Taxes</span>
                        <span>{formatUsd(p().taxTotalCents)}</span>
                      </div>
                    </Show>
                  </div>

                  <div class="space-y-1.5 pt-1">
                    <button
                      type="button"
                      class="btn btn-success btn-sm w-full gap-1.5"
                      onClick={() => setDryRunStep("confirmed")}
                    >
                      <CheckCircle2 class="w-4 h-4" />
                      Simulate Successful Payment
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs w-full"
                      onClick={() => setDryRunStep("idle")}
                    >
                      Back to Calendar
                    </button>
                  </div>
                </div>
              );
            }}
          </Show>

          <Show when={dryRunStep() === "confirmed" && pricing()}>
            {(p) => {
              const hostPayoutCents = () => p().subtotalCents + p().cleaningFeeCents;
              return (
                <div
                  role="status"
                  class="rounded-box border-2 border-success bg-success/10 p-3.5 space-y-3 text-xs"
                >
                  <div class="flex items-start gap-2">
                    <CheckCircle2 class="w-5 h-5 text-success shrink-0 mt-0.5" />
                    <div>
                      <p class="font-bold text-sm">Simulated Booking Confirmed</p>
                      <p class="opacity-80 mt-0.5">
                        Dry run complete — no card was charged, no emails were sent, and no dates
                        were blocked on your calendar.
                      </p>
                    </div>
                  </div>

                  <div class="rounded-lg bg-base-100 border border-base-300 p-2.5 space-y-1">
                    <div class="flex justify-between">
                      <span class="opacity-70">Stay</span>
                      <span class="font-semibold">
                        {formatUsDate(checkIn())} &ndash; {formatUsDate(checkOut())}
                      </span>
                    </div>
                    <div class="flex justify-between">
                      <span class="opacity-70">Guests</span>
                      <span class="font-semibold">{guestCount()}</span>
                    </div>
                    <div class="flex justify-between">
                      <span class="opacity-70">Guest Total</span>
                      <span class="font-bold">{formatUsd(p().totalAmountCents)}</span>
                    </div>
                    <div class="flex justify-between text-success font-semibold">
                      <span>Your Estimated Payout</span>
                      <span>{formatUsd(hostPayoutCents())}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    class="btn btn-outline btn-sm w-full gap-1.5 bg-base-100"
                    onClick={() => {
                      setDryRunStep("idle");
                      setCheckIn(null);
                      setCheckOut(null);
                      setCheckInDraft(null);
                      setCheckOutDraft(null);
                      setErrorMsg(null);
                    }}
                  >
                    <RotateCcw class="w-3.5 h-3.5" /> Reset Test
                  </button>
                </div>
              );
            }}
          </Show>
        </Show>
      </div>
    </div>
  );
}