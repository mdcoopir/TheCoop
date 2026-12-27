import { For, Show, createEffect, createMemo, createSignal, untrack } from "solid-js";
import {
  Ban,
  CalendarDays,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  DollarSign,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Trash2,
  User,
  Wrench,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import { formatUsDate, formatUsDateRange } from "~/lib/date-format";
import DateInput from "~/components/forms/DateInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  buildMonthWeeksWithBars,
  getPropertyPalette,
  type CalendarTimelineItem,
  type WeekBarSegment,
} from "~/lib/host-calendar-bars";
import {
  computeDynamicPreviewNight,
  type AiPricingProfile,
} from "~/lib/pricing-strategies";
import {
  buildUpcomingUsHolidayPresets,
  formatRestrictionBadgeLabel,
  getDayRestrictionStatus,
  type PropertyDateRestriction,
} from "~/lib/date-restrictions";

export interface HostCalendarPropertySummary {
  id: string;
  title: string;
  city: string;
  stateProvince: string;
  status: string;
}

export interface HostCalendarPropertyDetail extends HostCalendarPropertySummary {
  baseNightlyRateCents: number;
  pricingStrategy: string;
  weekendNightlyRateCents: number | null;
  weekendDays: number[];
  minNights: number;
  maxNights: number;
  aiMinNightlyRateCents: number | null;
  aiMaxNightlyRateCents: number | null;
  aiPricingProfile: AiPricingProfile | null;
  airbnbIcalUrl: string | null;
  vrboIcalUrl: string | null;
  icalExportToken: string | null;
  externalCalendarSyncedAt: string | null;
  /** Optional default 24-hour check-in hour (defaults to 15 = 3:00 PM -> 2nd half of check-in day). */
  checkInHour?: number | null;
  /** Optional default 24-hour check-out hour (defaults to 11 = 11:00 AM -> 1st half of checkout day). */
  checkOutHour?: number | null;
}

export interface HostCalendarBlock {
  id: string;
  bookingId: string | null;
  blockedDates: string; // Postgres half-open daterange "[YYYY-MM-DD,YYYY-MM-DD)"
  reason: "BOOKED" | "OWNER_BLOCK" | "MAINTENANCE";
  externalSource: string | null;
  notes: string | null;
  createdAt?: string;
  checkInHour?: number | null;
  checkOutHour?: number | null;
}

export interface HostCalendarBooking {
  id: string;
  stayDates: string;
  guestCount: number;
  totalAmountCents: number;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  guestName: string;
  checkInHour?: number | null;
  checkOutHour?: number | null;
}

export interface HostCalendarRateOverride {
  id: string;
  dateRange: string;
  nightlyRateCents: number;
  label: string | null;
  minNights: number | null;
  pricingMode?: "FIXED" | "AI_ADJUSTED";
  repeatAnnually?: boolean;
}

export interface HostCalendarData {
  property: HostCalendarPropertyDetail;
  blocks: HostCalendarBlock[];
  bookings: HostCalendarBooking[];
  rateOverrides: HostCalendarRateOverride[];
  dateRestrictions?: PropertyDateRestriction[];
}

export interface DraftCalendarBlock {
  id: string;
  startDate: string;
  endDate: string;
  reason: "OWNER_BLOCK" | "MAINTENANCE";
  notes?: string | null;
}

export interface HostCalendarDraftConfig {
  property: HostCalendarPropertyDetail;
  blocks: DraftCalendarBlock[];
  rateOverrides: Array<{
    id: string;
    startDate: string;
    endDate: string;
    nightlyRateCents: number;
    label: string | null;
    minNights: number | null;
    pricingMode?: "FIXED" | "AI_ADJUSTED";
    repeatAnnually?: boolean;
  }>;
  onAddBlock: (block: Omit<DraftCalendarBlock, "id">) => void;
  onRemoveBlock: (id: string) => void;
  onAddRateOverride: (override: {
    startDate: string;
    endDate: string;
    nightlyRateCents: number;
    label: string | null;
    minNights: number | null;
    pricingMode?: "FIXED" | "AI_ADJUSTED";
    repeatAnnually?: boolean;
  }) => void;
  onRemoveRateOverride: (id: string) => void;
  dateRestrictions?: PropertyDateRestriction[];
  onAddDateRestriction?: (rule: {
    startDate: string;
    endDate?: string;
    noCheckIn: boolean;
    noCheckOut: boolean;
    repeatAnnually: boolean;
    label: string | null;
  }) => void;
  onRemoveDateRestriction?: (id: string) => void;
}

export interface HostCalendarPanelProps {
  properties: HostCalendarPropertySummary[];
  initialPropertyId?: string | null;
  onSelectProperty?: (propertyId: string) => void;
  /** Hides the multi-property picker bar when embedded inside a single property page */
  embedded?: boolean;
  /** Draft mode for unsaved properties on List Your Property (/properties/new) */
  draftConfig?: HostCalendarDraftConfig;
  /** Optional injectable loader for unit tests */
  loadCalendarData?: (propertyId: string) => Promise<HostCalendarData>;
}

interface ParsedHostBlock extends HostCalendarBlock {
  propertyId: string;
  propertyTitle: string;
  propertyColorIndex: number;
  start: string;
  end: string;
  booking: HostCalendarBooking | null;
}

interface ParsedHostOverride extends HostCalendarRateOverride {
  propertyId: string;
  propertyTitle: string;
  propertyColorIndex: number;
  start: string;
  end: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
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

export function parsePgHalfOpenRange(rangeStr: string): { start: string; end: string } | null {
  const match = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(rangeStr.trim());
  if (!match || !match[1] || !match[2]) return null;
  return { start: match[1], end: match[2] };
}

function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  return `${year}-${String(monthZeroIndexed + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatMoneyCents(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars)
    ? `$${dollars.toLocaleString("en-US")}`
    : `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatShortRange(start: string, end: string): string {
  return formatUsDateRange(start, end, " – ");
}

export default function HostCalendarPanel(props: HostCalendarPanelProps) {
  const { getIdToken } = useAuth();

  const today = new Date();
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());

  const resolveInitialIds = () => {
    if (props.initialPropertyId && props.properties.some((p) => p.id === props.initialPropertyId)) {
      return [props.initialPropertyId];
    }
    return props.properties[0]?.id ? [props.properties[0].id] : [];
  };

  const [selectedPropertyIds, setSelectedPropertyIds] = createSignal<string[]>(resolveInitialIds());
  const [manageTargetPropertyId, setManageTargetPropertyId] = createSignal<string>(
    resolveInitialIds()[0] ?? ""
  );
  const [viewYear, setViewYear] = createSignal(today.getFullYear());
  const [viewMonth, setViewMonth] = createSignal(today.getMonth());
  const [calendarByPropertyId, setCalendarByPropertyId] = createSignal<
    Record<string, HostCalendarData>
  >({});
  const [loadingIds, setLoadingIds] = createSignal<Record<string, boolean>>({});
  const [feedback, setFeedback] = createSignal<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Interactive date selection & inspector
  const [selStart, setSelStart] = createSignal<string>("");
  const [selEnd, setSelEnd] = createSignal<string>("");
  const [selectedBlockRef, setSelectedBlockRef] = createSignal<{
    propertyId: string;
    blockId: string;
  } | null>(null);
  const [actionMode, setActionMode] = createSignal<"block" | "rate" | "restrict">("block");

  // Manual Block form state
  const [blockReason, setBlockReason] = createSignal<"OWNER_BLOCK" | "MAINTENANCE">("OWNER_BLOCK");
  const [blockNotes, setBlockNotes] = createSignal("");
  const [savingBlock, setSavingBlock] = createSignal(false);
  const [deletingBlockId, setDeletingBlockId] = createSignal<string | null>(null);

  // Custom Rate Override form state
  const [overrideRateDollars, setOverrideRateDollars] = createSignal("");
  const [overrideLabel, setOverrideLabel] = createSignal("");
  const [overrideMinNights, setOverrideMinNights] = createSignal("");
  const [savingOverride, setSavingOverride] = createSignal(false);
  const [deletingOverrideId, setDeletingOverrideId] = createSignal<string | null>(null);

  // No Check-In / No Check-Out Date Restriction form state
  const [restrictNoCheckIn, setRestrictNoCheckIn] = createSignal(true);
  const [restrictNoCheckOut, setRestrictNoCheckOut] = createSignal(true);
  const [restrictRepeatAnnually, setRestrictRepeatAnnually] = createSignal(false);
  const [restrictLabel, setRestrictLabel] = createSignal("");
  const [savingRestriction, setSavingRestriction] = createSignal(false);
  const [deletingRestrictionId, setDeletingRestrictionId] = createSignal<string | null>(null);
  const holidayPresets = createMemo(() => buildUpcomingUsHolidayPresets(todayIso));

  // Sync & copy state
  const [syncingExternal, setSyncingExternal] = createSignal(false);
  const actionFb = createActionFeedback();
  const [copiedIcal, setCopiedIcal] = createSignal(false);
  let selectAllCheckboxRef: HTMLInputElement | undefined;

  const isDraftMode = () => Boolean(props.draftConfig);

  const propertyIndexMap = createMemo(() => {
    const map = new Map<string, number>();
    props.properties.forEach((p, idx) => map.set(p.id, idx));
    return map;
  });

  const isMultiProperty = () => !isDraftMode() && !props.embedded && selectedPropertyIds().length > 1;
  const allPropertiesSelected = () =>
    props.properties.length > 0 &&
    props.properties.every((p) => selectedPropertyIds().includes(p.id));
  const somePropertiesSelected = () =>
    selectedPropertyIds().length > 0 && !allPropertiesSelected();

  createEffect(
    () => somePropertiesSelected(),
    (ind) => {
      if (selectAllCheckboxRef) {
        selectAllCheckboxRef.indeterminate = ind;
      }
    }
  );

  const loading = createMemo(() => {
    if (isDraftMode()) return false;
    const ids = selectedPropertyIds();
    const map = loadingIds();
    const cache = calendarByPropertyId();
    // Show skeleton only while any selected property has never loaded yet
    return ids.some((id) => map[id] && !cache[id]);
  });

  const effectiveCalendars = createMemo<HostCalendarData[]>(() => {
    const dc = props.draftConfig;
    if (dc) {
      return [
        {
          property: dc.property,
          blocks: dc.blocks.map((b) => ({
            id: b.id,
            bookingId: null,
            blockedDates: `[${b.startDate},${b.endDate})`,
            reason: b.reason,
            externalSource: null,
            notes: b.notes ?? null,
          })),
          bookings: [],
          rateOverrides: dc.rateOverrides.map((ov) => ({
            id: ov.id,
            dateRange: `[${ov.startDate},${ov.endDate})`,
            nightlyRateCents: ov.nightlyRateCents,
            label: ov.label,
            minNights: ov.minNights,
            pricingMode: ov.pricingMode,
            repeatAnnually: ov.repeatAnnually,
          })),
          dateRestrictions: dc.dateRestrictions ?? [],
        },
      ];
    }

    const cache = calendarByPropertyId();
    const list: HostCalendarData[] = [];
    for (const id of selectedPropertyIds()) {
      const data = cache[id];
      if (data) list.push(data);
    }
    return list;
  });

  // Single-property convenience view (for nightly rate preview, single Guest View link, etc.)
  const singleCalendarData = createMemo<HostCalendarData | null>(() => {
    const list = effectiveCalendars();
    return list.length === 1 ? list[0]! : null;
  });

  const activeManagePropertyId = createMemo<string>(() => {
    if (isDraftMode()) return props.draftConfig?.property.id ?? "";
    const selected = selectedPropertyIds();
    const current = manageTargetPropertyId();
    if (current && selected.includes(current)) return current;
    return selected[0] ?? "";
  });

  // Sync when initialPropertyId or properties list updates
  createEffect(
    () => ({
      initId: props.initialPropertyId ?? "",
      propIdsKey: props.properties.map((p) => p.id).join(","),
    }),
    ({ initId }) => {
      if (isDraftMode()) return;
      const validIds = new Set(props.properties.map((p) => p.id));
      const current = untrack(() => selectedPropertyIds()).filter((id) => validIds.has(id));

      if (initId && validIds.has(initId)) {
        if (props.embedded) {
          setSelectedPropertyIds([initId]);
          setManageTargetPropertyId(initId);
        } else if (current.length === 0) {
          setSelectedPropertyIds([initId]);
          setManageTargetPropertyId(initId);
        } else if (!current.includes(initId)) {
          setSelectedPropertyIds([initId]);
          setManageTargetPropertyId(initId);
        }
        return;
      }

      if (current.length === 0 && props.properties[0]?.id) {
        setSelectedPropertyIds([props.properties[0].id]);
        setManageTargetPropertyId(props.properties[0].id);
      } else if (current.length !== untrack(() => selectedPropertyIds()).length) {
        setSelectedPropertyIds(current);
        setManageTargetPropertyId(current[0] ?? "");
      }
    }
  );

  const fetchPropertyCalendar = async (propertyId: string, force = false) => {
    if (isDraftMode() || !propertyId) return;
    if (!force && untrack(() => calendarByPropertyId()[propertyId])) return;

    setLoadingIds((prev) => ({ ...prev, [propertyId]: true }));
    try {
      if (props.loadCalendarData) {
        const data = await props.loadCalendarData(propertyId);
        setCalendarByPropertyId((prev) => ({ ...prev, [propertyId]: data }));
        return;
      }
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propertyId}/host-calendar`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as HostCalendarData & { error?: string };
      if (!res.ok || !data.property) {
        setFeedback({ type: "error", text: data.error || "Unable to load property calendar." });
        return;
      }
      setCalendarByPropertyId((prev) => ({ ...prev, [propertyId]: data }));
    } catch {
      setFeedback({ type: "error", text: "Network error loading property calendar." });
    } finally {
      setLoadingIds((prev) => ({ ...prev, [propertyId]: false }));
    }
  };

  // Load any selected property calendars not yet cached
  createEffect(
    () => ({ idsKey: selectedPropertyIds().join(","), draft: isDraftMode() }),
    ({ idsKey, draft }) => {
      if (draft) return;
      const ids = idsKey ? idsKey.split(",") : [];
      if (ids.length === 0) {
        setSelectedBlockRef(null);
        return;
      }
      const currentTarget = untrack(() => manageTargetPropertyId());
      if (!currentTarget || !ids.includes(currentTarget)) {
        setManageTargetPropertyId(ids[0]!);
      }
      void Promise.all(ids.map((id) => fetchPropertyCalendar(id, false)));
    }
  );

  const togglePropertySelection = (propertyId: string) => {
    setSelectedBlockRef(null);
    setFeedback(null);
    setSelectedPropertyIds((prev) => {
      if (prev.includes(propertyId)) {
        return prev.filter((id) => id !== propertyId);
      }
      const next = [...prev, propertyId];
      // Preserve property list order
      const order = propertyIndexMap();
      next.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
      return next;
    });
    props.onSelectProperty?.(propertyId);
  };

  const handleToggleSelectAll = () => {
    setSelectedBlockRef(null);
    setFeedback(null);
    if (allPropertiesSelected()) {
      setSelectedPropertyIds([]);
    } else {
      const allIds = props.properties.map((p) => p.id);
      setSelectedPropertyIds(allIds);
      if (allIds[0]) {
        setManageTargetPropertyId(allIds[0]);
      }
    }
  };

  const parsedBlocks = createMemo<ParsedHostBlock[]>(() => {
    const out: ParsedHostBlock[] = [];
    const idxMap = propertyIndexMap();

    for (const cal of effectiveCalendars()) {
      const prop = cal.property;
      const colorIdx = idxMap.get(prop.id) ?? 0;
      const bookingMap = new Map<string, HostCalendarBooking>();
      for (const b of cal.bookings ?? []) {
        bookingMap.set(b.id, b);
      }

      for (const blk of cal.blocks ?? []) {
        const range = parsePgHalfOpenRange(blk.blockedDates);
        if (!range) continue;
        const booking = blk.bookingId ? bookingMap.get(blk.bookingId) ?? null : null;
        out.push({
          ...blk,
          propertyId: prop.id,
          propertyTitle: prop.title,
          propertyColorIndex: colorIdx,
          start: range.start,
          end: range.end,
          booking,
          checkInHour: blk.checkInHour ?? booking?.checkInHour ?? prop.checkInHour ?? null,
          checkOutHour: blk.checkOutHour ?? booking?.checkOutHour ?? prop.checkOutHour ?? null,
        });
      }
    }
    return out;
  });

  const parsedOverrides = createMemo<ParsedHostOverride[]>(() => {
    const out: ParsedHostOverride[] = [];
    const idxMap = propertyIndexMap();

    for (const cal of effectiveCalendars()) {
      const prop = cal.property;
      const colorIdx = idxMap.get(prop.id) ?? 0;
      for (const ov of cal.rateOverrides ?? []) {
        const range = parsePgHalfOpenRange(ov.dateRange);
        if (!range) continue;
        out.push({
          ...ov,
          propertyId: prop.id,
          propertyTitle: prop.title,
          propertyColorIndex: colorIdx,
          start: range.start,
          end: range.end,
        });
      }
    }
    return out;
  });

  const timelineItems = createMemo<CalendarTimelineItem[]>(() =>
    parsedBlocks().map((blk) => ({
      id: blk.id,
      propertyId: blk.propertyId,
      propertyTitle: blk.propertyTitle,
      propertyColorIndex: blk.propertyColorIndex,
      start: blk.start,
      end: blk.end,
      reason: blk.reason,
      externalSource: blk.externalSource,
      guestName: blk.booking?.guestName ?? null,
      notes: blk.notes,
      checkInHour: blk.checkInHour,
      checkOutHour: blk.checkOutHour,
    }))
  );

  const displayedMonths = createMemo(() => {
    const y1 = viewYear();
    const m1 = viewMonth();
    const y2 = m1 === 11 ? y1 + 1 : y1;
    const m2 = (m1 + 1) % 12;
    const items = timelineItems();
    const multi = isMultiProperty();
    return [
      {
        key: `${y1}-${m1}`,
        year: y1,
        month: m1,
        label: `${MONTH_NAMES[m1]} ${y1}`,
        weeks: buildMonthWeeksWithBars(y1, m1, items, multi),
      },
      {
        key: `${y2}-${m2}`,
        year: y2,
        month: m2,
        label: `${MONTH_NAMES[m2]} ${y2}`,
        weeks: buildMonthWeeksWithBars(y2, m2, items, multi),
      },
    ];
  });

  const rangeHeaderLabel = createMemo(() => {
    const [first, second] = displayedMonths();
    if (!first || !second) return "";
    return first.year === second.year
      ? `${MONTH_NAMES[first.month]} – ${MONTH_NAMES[second.month]} ${first.year}`
      : `${MONTH_NAMES[first.month]} ${first.year} – ${MONTH_NAMES[second.month]} ${second.year}`;
  });

  const selectedBlock = createMemo<ParsedHostBlock | null>(() => {
    const ref = selectedBlockRef();
    if (!ref) return null;
    return (
      parsedBlocks().find((b) => b.id === ref.blockId && b.propertyId === ref.propertyId) ?? null
    );
  });

  const upcomingManualBlocks = createMemo(() =>
    parsedBlocks()
      .filter((b) => b.reason !== "BOOKED" && !b.externalSource && b.end >= todayIso)
      .sort((a, b) => a.start.localeCompare(b.start))
  );

  const upcomingOverrides = createMemo(() =>
    parsedOverrides()
      .filter((ov) => ov.end >= todayIso)
      .sort((a, b) => a.start.localeCompare(b.start))
  );

  const findSinglePropertyBlockForDate = (isoDate: string) => {
    const single = singleCalendarData();
    if (!single) return null;
    return (
      parsedBlocks().find(
        (b) => b.propertyId === single.property.id && isoDate >= b.start && isoDate < b.end
      ) ?? null
    );
  };

  const findOverrideForDate = (isoDate: string) => {
    const single = singleCalendarData();
    if (!single) return null;
    const matches = parsedOverrides().filter(
      (ov) => ov.propertyId === single.property.id && isoDate >= ov.start && isoDate < ov.end
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => a.end.localeCompare(b.end) - b.start.localeCompare(a.start));
    return matches[0] ?? null;
  };

  const computeNightDollars = (isoDate: string, dayOfWeek: number) => {
    const prop = singleCalendarData()?.property;
    if (!prop) return { dollars: 0, hasOverride: false, overrideLabel: null as string | null };
    const ov = findOverrideForDate(isoDate);
    const preview = computeDynamicPreviewNight({
      isoDate,
      todayIso,
      dayOfWeek,
      baseDollars: Math.round(prop.baseNightlyRateCents / 100),
      weekendDollars: prop.weekendNightlyRateCents
        ? Math.round(prop.weekendNightlyRateCents / 100)
        : 0,
      weekendDays: prop.weekendDays ?? [5, 6],
      matchedOverride: ov
        ? {
            dollars: Math.round(ov.nightlyRateCents / 100),
            label: ov.label,
            isFixed: ov.pricingMode !== "AI_ADJUSTED",
          }
        : null,
      minFloorDollars: prop.aiMinNightlyRateCents
        ? Math.round(prop.aiMinNightlyRateCents / 100)
        : null,
      maxCeilingDollars: prop.aiMaxNightlyRateCents
        ? Math.round(prop.aiMaxNightlyRateCents / 100)
        : null,
      profile: prop.aiPricingProfile,
      isAiDynamic: prop.pricingStrategy === "AI_DYNAMIC",
    });
    return {
      dollars: preview.finalDollars,
      hasOverride: Boolean(ov),
      overrideLabel: ov?.label ?? null,
    };
  };

  const handleDayClick = (iso: string) => {
    // In single-property mode, clicking a day covered by a booking/block opens its inspector
    const existingBlock = findSinglePropertyBlockForDate(iso);
    if (existingBlock) {
      setSelectedBlockRef({ propertyId: existingBlock.propertyId, blockId: existingBlock.id });
      return;
    }

    setSelectedBlockRef(null);
    const currentStart = selStart();
    const currentEnd = selEnd();

    if (
      !currentStart ||
      (currentEnd && currentEnd > addDaysIso(currentStart, 1)) ||
      iso < currentStart
    ) {
      setSelStart(iso);
      setSelEnd(addDaysIso(iso, 1));
      return;
    }

    if (iso === currentStart && currentEnd === addDaysIso(currentStart, 1)) {
      setSelStart("");
      setSelEnd("");
      return;
    }

    setSelEnd(addDaysIso(iso, 1));
  };

  const isDateInSelection = (iso: string) => {
    const s = selStart();
    const e = selEnd();
    return Boolean(s && e && iso >= s && iso < e);
  };

  const prevMonth = () => {
    if (viewMonth() === 0) {
      setViewYear(viewYear() - 1);
      setViewMonth(11);
    } else {
      setViewMonth(viewMonth() - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth() === 11) {
      setViewYear(viewYear() + 1);
      setViewMonth(0);
    } else {
      setViewMonth(viewMonth() + 1);
    }
  };

  const goToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
  };

  const getBarClasses = (seg: WeekBarSegment): string => {
    const item = seg.item;
    if (isMultiProperty()) {
      const palette = getPropertyPalette(item.propertyColorIndex);
      if (item.reason === "MAINTENANCE") {
        return `${palette.bar} opacity-80 border-dashed`;
      }
      if (item.reason === "OWNER_BLOCK") {
        return `${palette.bar} opacity-90 border-dashed`;
      }
      return palette.bar;
    }

    // Single-property mode: color-code by reservation / block type
    if (item.externalSource) {
      return "bg-secondary text-secondary-content border-secondary/80 hover:brightness-110";
    }
    if (item.reason === "BOOKED") {
      return "bg-primary text-primary-content border-primary/80 hover:brightness-110";
    }
    if (item.reason === "OWNER_BLOCK") {
      return "bg-warning text-warning-content border-warning/80 hover:brightness-105";
    }
    return "bg-neutral text-neutral-content border-neutral/80 hover:brightness-110";
  };

  const handleCreateManualBlock = async () => {
    if (!selStart() || !selEnd() || selEnd() <= selStart()) {
      setFeedback({ type: "error", text: "Choose valid start and checkout dates first." });
      return;
    }

    if (props.draftConfig) {
      const overlaps = parsedBlocks().some((b) => selStart() < b.end && selEnd() > b.start);
      if (overlaps) {
        setFeedback({
          type: "error",
          text: "Those dates overlap an existing blocked range on your draft calendar.",
        });
        return;
      }
      props.draftConfig.onAddBlock({
        startDate: selStart(),
        endDate: selEnd(),
        reason: blockReason(),
        notes: blockNotes().trim() || null,
      });
      setBlockNotes("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("block");
      setFeedback({ type: "success", text: "Dates blocked on your draft calendar." });
      return;
    }

    const propId = activeManagePropertyId();
    if (!propId) {
      setFeedback({ type: "error", text: "Select a property first." });
      return;
    }

    setSavingBlock(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propId}/calendar/blocks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          startDate: selStart(),
          endDate: selEnd(),
          reason: blockReason(),
          notes: blockNotes().trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text:
            data.error ||
            "Could not block dates (they may overlap an existing booking or block).",
        });
        return;
      }
      setBlockNotes("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("block");
      setFeedback({ type: "success", text: "Calendar dates blocked." });
      await fetchPropertyCalendar(propId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error blocking dates." });
    } finally {
      setSavingBlock(false);
    }
  };

  const handleDeleteManualBlock = async (propertyId: string, blockId: string) => {
    if (props.draftConfig) {
      props.draftConfig.onRemoveBlock(blockId);
      if (selectedBlockRef()?.blockId === blockId) setSelectedBlockRef(null);
      setFeedback({ type: "success", text: "Dates unblocked and reopened." });
      return;
    }

    if (!propertyId) return;
    setDeletingBlockId(blockId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/calendar/blocks/${blockId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Could not unblock dates." });
        return;
      }
      if (selectedBlockRef()?.blockId === blockId) setSelectedBlockRef(null);
      setFeedback({ type: "success", text: "Dates unblocked and reopened for guests." });
      await fetchPropertyCalendar(propertyId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error unblocking dates." });
    } finally {
      setDeletingBlockId(null);
    }
  };

  const allDateRestrictions = createMemo(() => {
    const out: Array<
      PropertyDateRestriction & {
        propertyId: string;
        propertyTitle: string;
        propertyColorIndex: number;
      }
    > = [];
    const idxMap = propertyIndexMap();
    for (const cal of effectiveCalendars()) {
      const colorIdx = idxMap.get(cal.property.id) ?? 0;
      for (const r of cal.dateRestrictions ?? []) {
        out.push({
          ...r,
          propertyId: cal.property.id,
          propertyTitle: cal.property.title,
          propertyColorIndex: colorIdx,
        });
      }
    }
    return out.sort((a, b) => a.restrictedDate.localeCompare(b.restrictedDate));
  });

  const singlePropertyDateRestrictions = createMemo<PropertyDateRestriction[]>(() => {
    const single = singleCalendarData();
    return single?.dateRestrictions ?? [];
  });

  const handleCreateDateRestriction = async () => {
    if (!selStart()) {
      setFeedback({ type: "error", text: "Select at least a date (or choose a holiday preset) first." });
      return;
    }
    if (!restrictNoCheckIn() && !restrictNoCheckOut()) {
      setFeedback({
        type: "error",
        text: "Select at least one restriction: No Check-In or No Check-Out.",
      });
      return;
    }
    const endDateValue = selEnd().trim() && selEnd() > selStart() ? selEnd() : undefined;

    if (props.draftConfig) {
      props.draftConfig.onAddDateRestriction?.({
        startDate: selStart(),
        ...(endDateValue ? { endDate: endDateValue } : {}),
        noCheckIn: restrictNoCheckIn(),
        noCheckOut: restrictNoCheckOut(),
        repeatAnnually: restrictRepeatAnnually(),
        label: restrictLabel().trim() || null,
      });
      setRestrictLabel("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("restrict");
      setFeedback({
        type: "success",
        text: "Saved check-in/check-out date restriction on your draft calendar.",
      });
      return;
    }

    const propId = activeManagePropertyId();
    if (!propId) {
      setFeedback({ type: "error", text: "Select a property first." });
      return;
    }

    setSavingRestriction(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propId}/calendar/restrictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            startDate: selStart(),
            ...(endDateValue ? { endDate: endDateValue } : {}),
            noCheckIn: restrictNoCheckIn(),
            noCheckOut: restrictNoCheckOut(),
            repeatAnnually: restrictRepeatAnnually(),
            label: restrictLabel().trim() || null,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Could not save check-in/check-out restriction.",
        });
        return;
      }
      setRestrictLabel("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("restrict");
      setFeedback({ type: "success", text: "Check-in/check-out date rule saved." });
      await fetchPropertyCalendar(propId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error saving date restriction." });
    } finally {
      setSavingRestriction(false);
    }
  };

  const handleDeleteDateRestriction = async (propertyId: string, restrictionId: string) => {
    if (props.draftConfig) {
      props.draftConfig.onRemoveDateRestriction?.(restrictionId);
      setFeedback({ type: "success", text: "Date restriction removed." });
      return;
    }

    if (!propertyId) return;
    setDeletingRestrictionId(restrictionId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/calendar/restrictions/${restrictionId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Could not remove date restriction." });
        return;
      }
      setFeedback({ type: "success", text: "Date restriction removed." });
      await fetchPropertyCalendar(propertyId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error removing date restriction." });
    } finally {
      setDeletingRestrictionId(null);
    }
  };

  const handleCreateRateOverride = async () => {
    const rateNum = Number(overrideRateDollars());
    if (!selStart() || !selEnd() || selEnd() <= selStart()) {
      setFeedback({ type: "error", text: "Select start and checkout dates first." });
      return;
    }
    if (!Number.isFinite(rateNum) || rateNum < 1) {
      setFeedback({ type: "error", text: "Enter a nightly rate of at least $1." });
      return;
    }

    const minNightsParsed = overrideMinNights().trim()
      ? Math.max(1, Math.min(365, Math.round(Number(overrideMinNights()))))
      : null;

    if (props.draftConfig) {
      props.draftConfig.onAddRateOverride({
        startDate: selStart(),
        endDate: selEnd(),
        nightlyRateCents: Math.round(rateNum * 100),
        label: overrideLabel().trim() || "Custom Rate",
        minNights: minNightsParsed,
        pricingMode: "FIXED",
      });
      setOverrideRateDollars("");
      setOverrideLabel("");
      setOverrideMinNights("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("rate");
      setFeedback({
        type: "success",
        text: "Custom nightly rate added to draft calendar & pricing overrides.",
      });
      return;
    }

    const propId = activeManagePropertyId();
    if (!propId) {
      setFeedback({ type: "error", text: "Select a property first." });
      return;
    }

    setSavingOverride(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/properties/${propId}/rate-overrides`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          startDate: selStart(),
          endDate: selEnd(),
          nightlyRateCents: Math.round(rateNum * 100),
          label: overrideLabel().trim() || "Custom Rate",
          minNights: minNightsParsed,
          pricingMode: "FIXED",
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to save custom rate." });
        return;
      }
      setOverrideRateDollars("");
      setOverrideLabel("");
      setOverrideMinNights("");
      setSelStart("");
      setSelEnd("");
      actionFb.markDone("rate");
      setFeedback({ type: "success", text: "Custom nightly rate saved to calendar." });
      await fetchPropertyCalendar(propId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error saving custom rate." });
    } finally {
      setSavingOverride(false);
    }
  };

  const handleDeleteRateOverride = async (propertyId: string, overrideId: string) => {
    if (props.draftConfig) {
      props.draftConfig.onRemoveRateOverride(overrideId);
      setFeedback({ type: "success", text: "Custom rate override removed." });
      return;
    }

    if (!propertyId) return;
    setDeletingOverrideId(overrideId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/properties/${propertyId}/rate-overrides/${overrideId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to delete custom rate override." });
        return;
      }
      setFeedback({ type: "success", text: "Custom rate override removed." });
      await fetchPropertyCalendar(propertyId, true);
    } catch {
      setFeedback({ type: "error", text: "Network error deleting rate override." });
    } finally {
      setDeletingOverrideId(null);
    }
  };

  const syncableSelectedCalendars = createMemo(() => {
    if (isDraftMode()) return [];
    return effectiveCalendars().filter(
      (c) => Boolean(c.property.airbnbIcalUrl || c.property.vrboIcalUrl)
    );
  });

  const handleSyncExternalNow = async () => {
    const targets = syncableSelectedCalendars();
    if (targets.length === 0) return;
    setSyncingExternal(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      let failed = 0;
      await Promise.all(
        targets.map(async (cal) => {
          const res = await fetch(
            `${getApiBaseUrl()}/api/properties/${cal.property.id}/calendar-sync`,
            {
              method: "POST",
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          if (!res.ok) {
            failed += 1;
          } else {
            await fetchPropertyCalendar(cal.property.id, true);
          }
        })
      );
      if (failed > 0) {
        setFeedback({
          type: "error",
          text: `External calendar sync failed for ${failed} propert${failed === 1 ? "y" : "ies"}.`,
        });
        return;
      }
      actionFb.markDone("syncExternal");
      setFeedback({ type: "success", text: "External Airbnb / Vrbo calendars synced." });
    } catch {
      setFeedback({ type: "error", text: "Network error syncing external calendar." });
    } finally {
      setSyncingExternal(false);
    }
  };

  const handleCopyIcalUrl = async () => {
    const prop = singleCalendarData()?.property;
    if (!prop?.icalExportToken) return;
    const url = `${getApiBaseUrl()}/api/properties/${prop.id}/ical/${prop.icalExportToken}.ics`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedIcal(true);
      setTimeout(() => setCopiedIcal(false), 2000);
    } catch {
      setFeedback({ type: "error", text: "Could not copy iCal URL to clipboard." });
    }
  };

  const hasExternalSyncConfigured = () => syncableSelectedCalendars().length > 0;

  return (
    <div class="space-y-4">
      <Show
        when={isDraftMode() || props.properties.length > 0}
        fallback={
          <div class="card bg-base-200 p-8 text-center space-y-2">
            <CalendarDays class="w-8 h-8 mx-auto opacity-50" />
            <p class="font-bold text-sm">No properties yet</p>
            <p class="text-xs opacity-75">
              Create your first property listing to view and manage its availability calendar and
              custom nightly rates.
            </p>
            <div class="pt-1">
              <a href="/properties/new" class="btn btn-primary btn-sm">
                List a Property
              </a>
            </div>
          </div>
        }
      >
        {/* Top Property Selector & Sync Controls */}
        <Show
          when={!props.embedded}
          fallback={
            <div class="card bg-base-100 border border-base-300 shadow-sm p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="font-bold text-base flex items-center gap-2">
                  <CalendarDays class="w-4 h-4 text-primary" /> Availability Calendar &amp; Custom
                  Date Rates
                </h2>
                <p class="text-xs opacity-75 mt-0.5">
                  All future dates default to available. Click dates below (or enter dates in
                  Manage Dates) to <strong>Block</strong> personal/maintenance stays, set{" "}
                  <strong>Custom Rates</strong>, or add <strong>No In/Out</strong> rules to prevent
                  check-in or check-out on holidays and specific dates while still allowing guests
                  to stay through them.
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Show when={hasExternalSyncConfigured()}>
                  <button
                    type="button"
                    class={`btn btn-xs gap-1 ${actionFb.isDone("syncExternal") ? "btn-success" : "btn-outline"}`}
                    disabled={syncingExternal()}
                    onClick={() => void handleSyncExternalNow()}
                  >
                    <ActionLabel
                      pending={syncingExternal()}
                      done={actionFb.isDone("syncExternal")}
                      idle="Sync Airbnb / Vrbo"
                      pendingText="Syncing..."
                      doneText="Synced!"
                      idleIcon={<RefreshCw class="w-3.5 h-3.5" />}
                    />
                  </button>
                </Show>

                <Show when={!isDraftMode() && singleCalendarData()?.property.icalExportToken}>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs gap-1"
                    onClick={() => void handleCopyIcalUrl()}
                  >
                    <Show when={copiedIcal()} fallback={<Copy class="w-3.5 h-3.5" />}>
                      <Check class="w-3.5 h-3.5 text-success" />
                    </Show>
                    {copiedIcal() ? "Copied .ics URL" : "Copy Export .ics"}
                  </button>
                </Show>
              </div>
            </div>
          }
        >
          {/* Host Dashboard Multi-Property Selector Card */}
          <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-3">
                <span class="text-xs font-bold uppercase tracking-wide opacity-75 flex items-center gap-1.5">
                  <CalendarDays class="w-4 h-4 text-primary" />
                  Properties ({selectedPropertyIds().length}/{props.properties.length})
                </span>

                <Show when={props.properties.length > 1}>
                  <label class="inline-flex items-center gap-1.5 cursor-pointer text-xs font-semibold px-2 py-1 rounded-btn border border-base-300 bg-base-200/60 hover:bg-base-200 transition">
                    <input
                      type="checkbox"
                      aria-label="Select all properties"
                      class="checkbox checkbox-primary checkbox-xs"
                      checked={allPropertiesSelected()}
                      ref={(el) => {
                        selectAllCheckboxRef = el;
                        el.indeterminate = somePropertiesSelected();
                      }}
                      onChange={() => handleToggleSelectAll()}
                    />
                    <span>Select All</span>
                  </label>
                </Show>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <Show when={singleCalendarData()?.property}>
                  {(p) => (
                    <a href={`/properties/${p().id}`} class="btn btn-ghost btn-xs gap-1">
                      <ExternalLink class="w-3.5 h-3.5" /> Guest View
                    </a>
                  )}
                </Show>

                <Show when={hasExternalSyncConfigured()}>
                  <button
                    type="button"
                    class={`btn btn-xs gap-1 ${actionFb.isDone("syncExternal") ? "btn-success" : "btn-outline"}`}
                    disabled={syncingExternal()}
                    onClick={() => void handleSyncExternalNow()}
                  >
                    <ActionLabel
                      pending={syncingExternal()}
                      done={actionFb.isDone("syncExternal")}
                      idle="Sync Airbnb / Vrbo"
                      pendingText="Syncing..."
                      doneText="Synced!"
                      idleIcon={<RefreshCw class="w-3.5 h-3.5" />}
                    />
                  </button>
                </Show>

                <Show when={singleCalendarData()?.property.icalExportToken}>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs gap-1"
                    onClick={() => void handleCopyIcalUrl()}
                  >
                    <Show when={copiedIcal()} fallback={<Copy class="w-3.5 h-3.5" />}>
                      <Check class="w-3.5 h-3.5 text-success" />
                    </Show>
                    {copiedIcal() ? "Copied .ics URL" : "Copy Export .ics"}
                  </button>
                </Show>
              </div>
            </div>

            {/* Multi-select Property Checkboxes */}
            <div
              role="group"
              aria-label="Select properties to display on calendar"
              class="flex flex-wrap gap-2"
            >
              <For each={props.properties}>
                {(prop, idx) => {
                  const isChecked = () => selectedPropertyIds().includes(prop.id);
                  const palette = () => getPropertyPalette(idx());
                  return (
                    <label
                      class={`inline-flex items-center gap-2 cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs transition ${
                        isChecked()
                          ? `${palette().pillActive} font-semibold shadow-xs`
                          : "border-base-300 bg-base-100 opacity-70 hover:opacity-100"
                      }`}
                    >
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-primary"
                        checked={isChecked()}
                        onChange={() => togglePropertySelection(prop.id)}
                      />
                      <span
                        class={`w-2.5 h-2.5 rounded-full shrink-0 ${palette().dot}`}
                        aria-hidden="true"
                      />
                      <span class="truncate max-w-[220px]">{prop.title}</span>
                      <span class="text-[10px] opacity-65 hidden sm:inline">
                        ({prop.city}, {prop.stateProvince})
                      </span>
                    </label>
                  );
                }}
              </For>
            </div>
          </div>
        </Show>

        <Show when={feedback()}>
          {(msg) => (
            <div
              role="status"
              class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-xs py-2.5`}
            >
              <span>{msg().text}</span>
            </div>
          )}
        </Show>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Left 2 Columns: Interactive Month Grid with Half-Day Reservation Bars */}
          <div class="lg:col-span-2 card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3">
            {/* Month Header */}
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square"
                  aria-label="Previous month"
                  onClick={() => prevMonth()}
                >
                  <ChevronLeft class="w-4 h-4" />
                </button>
                <h2 class="font-bold text-base min-w-[200px] text-center">
                  {rangeHeaderLabel()}
                </h2>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square"
                  aria-label="Next month"
                  onClick={() => nextMonth()}
                >
                  <ChevronRight class="w-4 h-4" />
                </button>
              </div>
              <button type="button" class="btn btn-outline btn-xs" onClick={() => goToday()}>
                Today
              </button>
            </div>

            {/* Legend */}
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] opacity-85 border-y border-base-200 py-2">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Show
                  when={!isMultiProperty()}
                  fallback={
                    <span class="font-medium opacity-80">
                      Bars are color-coded by property (dashed = Owner/Maintenance block)
                    </span>
                  }
                >
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-base-100 border border-base-300 inline-block" />
                    Available
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-primary inline-block" />
                    VMP Booking
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-secondary inline-block" />
                    Airbnb / Vrbo
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-warning inline-block" />
                    Owner Stay
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-neutral inline-block" />
                    Maintenance
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="w-2.5 h-2.5 rounded-sm bg-accent/30 border border-accent inline-block" />
                    Custom Rate
                  </span>
                </Show>
              </div>
              <span class="text-[10px] opacity-70">
                Check-in &gt;11 AM = 2nd half · Morning checkout = 1st half
              </span>
            </div>

            {/* Two-Month Grid (Week Rows + Continuous Half-Day Reservation Bars) */}
            <Show
              when={isDraftMode() || selectedPropertyIds().length > 0}
              fallback={
                <div class="rounded-box border border-dashed border-base-300 bg-base-200/40 p-10 text-center text-xs opacity-75 space-y-2">
                  <p class="font-semibold">No properties selected</p>
                  <p>
                    Check one or more properties above (or click <strong>Select All</strong>) to
                    display reservations on the calendar.
                  </p>
                </div>
              }
            >
              <Show
                when={!loading()}
                fallback={<div class="skeleton h-80 w-full rounded-box" />}
              >
                <div class="space-y-6">
                  <For each={displayedMonths()}>
                    {(monthBlock, monthIdx) => (
                      <div
                        class={`space-y-2 ${
                          monthIdx() > 0 ? "pt-4 border-t border-base-200" : ""
                        }`}
                      >
                        <h3 class="text-sm font-bold tracking-tight flex items-center justify-between">
                          <span>{monthBlock.label}</span>
                        </h3>

                        {/* Weekday Header */}
                        <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold opacity-70">
                          <For each={WEEKDAYS}>{(day) => <div>{day}</div>}</For>
                        </div>

                        <div class="space-y-1">
                          <For each={monthBlock.weeks}>
                    {(week) => {
                      const rowMinHeightPx = () => Math.max(82, 46 + week.laneCount * 24);
                      return (
                        <div class="relative">
                          {/* Base 7-Column Day Grid */}
                          <div class="grid grid-cols-7 gap-1">
                            <For each={week.days}>
                              {(cell) => (
                                <Show
                                  when={cell}
                                  fallback={
                                    <div
                                      style={{ "min-height": `${rowMinHeightPx()}px` }}
                                      class="rounded-lg bg-base-200/30"
                                    />
                                  }
                                >
                                  {(c) => {
                                    const singleBlk = () => findSinglePropertyBlockForDate(c().iso);
                                    const priceInfo = () => computeNightDollars(c().iso, c().dow);
                                    const restrictionStatus = () =>
                                      isMultiProperty()
                                        ? { noCheckIn: false, noCheckOut: false, labels: [] }
                                        : getDayRestrictionStatus(
                                            c().iso,
                                            singlePropertyDateRestrictions()
                                          );
                                    const hasRestriction = () =>
                                      restrictionStatus().noCheckIn ||
                                      restrictionStatus().noCheckOut;
                                    const inSelection = () => isDateInSelection(c().iso);
                                    const isToday = () => c().iso === todayIso;
                                    const isPast = () => c().iso < todayIso;

                                    const cellStyle = () => {
                                      if (inSelection()) {
                                        return "bg-primary/15 border-primary ring-2 ring-primary/40";
                                      }
                                      if (hasRestriction()) {
                                        return "bg-warning/10 border-warning/60 hover:border-primary";
                                      }
                                      if (!isMultiProperty() && priceInfo().hasOverride) {
                                        return "bg-accent/10 border-accent/50 hover:border-primary";
                                      }
                                      return "bg-base-100 border-base-300 hover:border-primary/70";
                                    };

                                    return (
                                      <button
                                        type="button"
                                        onClick={() => handleDayClick(c().iso)}
                                        style={{ "min-height": `${rowMinHeightPx()}px` }}
                                        aria-label={`${c().iso}${
                                          singleBlk()?.booking?.guestName
                                            ? ` ${singleBlk()!.booking!.guestName}`
                                            : !isMultiProperty() && priceInfo().dollars > 0
                                              ? ` $${priceInfo().dollars}`
                                              : ""
                                        }`}
                                        class={`rounded-lg border p-1.5 flex flex-col justify-between text-left transition cursor-pointer ${cellStyle()} ${
                                          isPast() && !singleBlk() ? "opacity-60" : ""
                                        }`}
                                      >
                                        <div class="flex items-center justify-between w-full">
                                          <span
                                            class={`text-xs font-bold leading-none ${
                                              isToday()
                                                ? "text-primary underline decoration-2"
                                                : ""
                                            }`}
                                          >
                                            {c().day}
                                          </span>
                                          <Show
                                            when={
                                              !isMultiProperty() &&
                                              priceInfo().hasOverride &&
                                              !singleBlk()
                                            }
                                          >
                                            <span
                                              class="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                                              title={priceInfo().overrideLabel ?? "Custom Rate"}
                                            />
                                          </Show>
                                        </div>

                                        <div class="flex items-center justify-between gap-1 w-full">
                                          <Show when={!isMultiProperty() && priceInfo().dollars > 0}>
                                            <div class="text-[10px] font-semibold opacity-75 truncate">
                                              ${priceInfo().dollars}
                                            </div>
                                          </Show>
                                          <Show when={hasRestriction()}>
                                            <span
                                              class="badge badge-warning badge-xs text-[9px] px-1 leading-none shrink-0"
                                              title={`${
                                                restrictionStatus().labels.length > 0
                                                  ? `${restrictionStatus().labels.join(", ")} — `
                                                  : ""
                                              }${formatRestrictionBadgeLabel(restrictionStatus())}`}
                                            >
                                              {formatRestrictionBadgeLabel(restrictionStatus())}
                                            </span>
                                          </Show>
                                        </div>
                                      </button>
                                    );
                                  }}
                                </Show>
                              )}
                            </For>
                          </div>

                          {/* Continuous Half-Day Reservation & Block Bars Overlay */}
                          <Show when={week.segments.length > 0}>
                            <div
                              class="pointer-events-none absolute left-0 right-0"
                              style={{ top: "24px" }}
                            >
                              <For each={week.segments}>
                                {(seg) => {
                                  const isSelected = () =>
                                    selectedBlockRef()?.blockId === seg.item.id &&
                                    selectedBlockRef()?.propertyId === seg.item.propertyId;
                                  const leftInset = seg.startsInWeek ? 3 : 0;
                                  const rightInset = seg.endsInWeek ? 3 : 0;
                                  const roundClass = `${
                                    seg.startsInWeek ? "rounded-l-full" : "rounded-l-none"
                                  } ${seg.endsInWeek ? "rounded-r-full" : "rounded-r-none"}`;

                                  return (
                                    <button
                                      type="button"
                                      data-reservation-bar={seg.item.id}
                                      data-property-id={seg.item.propertyId}
                                      data-seg-start={seg.segStart}
                                      data-seg-end={seg.segEnd}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedBlockRef({
                                          propertyId: seg.item.propertyId,
                                          blockId: seg.item.id,
                                        });
                                      }}
                                      title={`${seg.displayLabel} (${formatShortRange(
                                        seg.item.start,
                                        seg.item.end
                                      )})`}
                                      aria-label={`Reservation bar: ${seg.displayLabel} (${formatShortRange(
                                        seg.item.start,
                                        seg.item.end
                                      )})`}
                                      style={{
                                        position: "absolute",
                                        left: `calc(${seg.leftPercent}% + ${leftInset}px)`,
                                        width: `calc(${seg.widthPercent}% - ${
                                          leftInset + rightInset
                                        }px)`,
                                        top: `${seg.lane * 23}px`,
                                        height: "20px",
                                      }}
                                      class={`pointer-events-auto border px-2 text-[10px] font-bold leading-none flex items-center gap-1 overflow-hidden shadow-xs transition cursor-pointer ${roundClass} ${getBarClasses(
                                        seg
                                      )} ${
                                        isSelected()
                                          ? "ring-2 ring-offset-1 ring-base-content z-20"
                                          : "z-10"
                                      }`}
                                    >
                                      <span class="truncate">{seg.displayLabel}</span>
                                    </button>
                                  );
                                }}
                              </For>
                            </div>
                          </Show>
                        </div>
                      );
                    }}
                          </For>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </Show>

            <p class="text-[11px] opacity-70">
              Tip: Click any reservation bar to inspect guest details or unblock dates. Click any
              open date (or two open dates for a range) to block dates or set a custom nightly rate.
            </p>
          </div>

          {/* Right Column: Inspector, Actions & Lists */}
          <div class="space-y-4 lg:sticky lg:top-6">
            {/* Selected Booking / Block Inspector */}
            <Show when={selectedBlock()}>
              {(blk) => (
                <div class="card bg-base-100 border-2 border-primary/40 shadow-sm p-4 space-y-2.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <h3 class="font-bold text-sm flex items-center gap-1.5">
                      <Show
                        when={blk().reason === "BOOKED" && !blk().externalSource}
                        fallback={
                          blk().externalSource ? (
                            <RefreshCw class="w-4 h-4 text-secondary" />
                          ) : blk().reason === "OWNER_BLOCK" ? (
                            <CalendarOff class="w-4 h-4 text-warning" />
                          ) : (
                            <Wrench class="w-4 h-4" />
                          )
                        }
                      >
                        <User class="w-4 h-4 text-primary" />
                      </Show>
                      <span>
                        {blk().externalSource
                          ? `${blk().externalSource} Synced Block`
                          : blk().reason === "BOOKED"
                            ? "VMP Guest Booking"
                            : blk().reason === "OWNER_BLOCK"
                              ? "Owner Personal Stay"
                              : "Maintenance Block"}
                      </span>
                    </h3>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      onClick={() => setSelectedBlockRef(null)}
                    >
                      Close
                    </button>
                  </div>

                  <div class="flex items-center gap-1.5 text-[11px] font-semibold opacity-85">
                    <span
                      class={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        getPropertyPalette(blk().propertyColorIndex).dot
                      }`}
                    />
                    <span class="truncate">{blk().propertyTitle}</span>
                  </div>

                  <div class="font-semibold">
                    {formatUsDateRange(blk().start, blk().end, " – ")}
                  </div>

                  <Show when={blk().booking}>
                    {(bk) => (
                      <div class="rounded-lg bg-base-200/60 p-2.5 space-y-1">
                        <div>
                          Guest: <strong>{bk().guestName}</strong> ({bk().guestCount}{" "}
                          {bk().guestCount === 1 ? "guest" : "guests"})
                        </div>
                        <div>
                          Total: <strong>{formatMoneyCents(bk().totalAmountCents)}</strong> ·{" "}
                          <span class="badge badge-primary badge-xs">{bk().status}</span>
                        </div>
                        <div class="pt-1">
                          <a
                            href="/dashboard?tab=messages"
                            class="link link-primary inline-flex items-center gap-1"
                          >
                            <MessageSquare class="w-3 h-3" /> Open Guest Inbox
                          </a>
                        </div>
                      </div>
                    )}
                  </Show>

                  <Show when={blk().notes}>
                    <p class="opacity-80">Notes: {blk().notes}</p>
                  </Show>

                  <Show when={blk().externalSource}>
                    <p class="opacity-75">
                      Synced automatically from {blk().externalSource}. To free these dates, cancel
                      or unblock them on {blk().externalSource} and click{" "}
                      <strong>Sync Airbnb / Vrbo</strong>.
                    </p>
                  </Show>

                  <Show when={blk().reason !== "BOOKED" && !blk().externalSource}>
                    <button
                      type="button"
                      class="btn btn-error btn-outline btn-xs w-full gap-1"
                      disabled={deletingBlockId() === blk().id}
                      onClick={() => void handleDeleteManualBlock(blk().propertyId, blk().id)}
                    >
                      <Trash2 class="w-3.5 h-3.5" />
                      {deletingBlockId() === blk().id ? "Unblocking..." : "Unblock These Dates"}
                    </button>
                  </Show>
                </div>
              )}
            </Show>

            {/* Interactive Date Action Card (Block Dates / Set Custom Rate) */}
            <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-bold text-sm">Manage Dates</h3>
                <div class="join">
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      actionMode() === "block" ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => setActionMode("block")}
                  >
                    <CalendarOff class="w-3 h-3" /> Block
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      actionMode() === "rate" ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => setActionMode("rate")}
                  >
                    <DollarSign class="w-3 h-3" /> Custom Rate
                  </button>
                  <button
                    type="button"
                    class={`btn btn-xs join-item ${
                      actionMode() === "restrict" ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => setActionMode("restrict")}
                  >
                    <Ban class="w-3 h-3" /> No In/Out
                  </button>
                </div>
              </div>

              <Show when={isMultiProperty()}>
                <label class="form-control">
                  <span class="label-text text-[11px] font-semibold mb-1">Apply to Property</span>
                  <select
                    aria-label="Target property for date action"
                    class="select select-bordered select-xs w-full"
                    value={activeManagePropertyId()}
                    onChange={(e) => setManageTargetPropertyId(e.currentTarget.value)}
                  >
                    <For each={effectiveCalendars()}>
                      {(cal) => <option value={cal.property.id}>{cal.property.title}</option>}
                    </For>
                  </select>
                </label>
              </Show>

              <div class="grid grid-cols-2 gap-2">
                <div class="form-control">
                  <span class="label-text text-[11px] font-semibold mb-1">
                    {actionMode() === "restrict" ? "Date (or Range Start)" : "Start Date"}
                  </span>
                  <DateInput
                    size="xs"
                    ariaLabel={actionMode() === "restrict" ? "Date (or Range Start)" : "Start Date"}
                    value={selStart()}
                    onChange={setSelStart}
                  />
                </div>
                <div class="form-control">
                  <span class="label-text text-[11px] font-semibold mb-1">
                    {actionMode() === "restrict" ? "Through Date (opt)" : "Checkout Date"}
                  </span>
                  <DateInput
                    size="xs"
                    align="right"
                    ariaLabel={actionMode() === "restrict" ? "Through Date (optional)" : "Checkout Date"}
                    value={selEnd()}
                    onChange={setSelEnd}
                  />
                </div>
              </div>

              <Show when={actionMode() === "restrict"}>
                <div class="space-y-2.5">
                  <p class="text-[11px] opacity-75">
                    Prevent check-in and/or check-out on holidays or specific dates while still
                    allowing guests to stay <em>through</em> those dates.
                  </p>
                  <div class="space-y-1">
                    <span class="text-[11px] font-semibold opacity-75 block">Holiday Quick Fill:</span>
                    <div class="flex flex-wrap gap-1">
                      <For each={holidayPresets()}>
                        {(preset) => (
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs text-[10px] border border-base-300 h-6 min-h-0 px-1.5"
                            onClick={() => {
                              setSelStart(preset.date);
                              setSelEnd("");
                              setRestrictLabel(preset.label);
                              setRestrictRepeatAnnually(preset.repeatAnnually);
                            }}
                          >
                            {preset.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-3 pt-0.5">
                    <label class="flex items-center gap-1.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-warning"
                        checked={restrictNoCheckIn()}
                        onChange={(e) => setRestrictNoCheckIn(e.currentTarget.checked)}
                      />
                      <span>No Check-In</span>
                    </label>
                    <label class="flex items-center gap-1.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-warning"
                        checked={restrictNoCheckOut()}
                        onChange={(e) => setRestrictNoCheckOut(e.currentTarget.checked)}
                      />
                      <span>No Check-Out</span>
                    </label>
                    <label class="flex items-center gap-1.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-primary"
                        checked={restrictRepeatAnnually()}
                        onChange={(e) => setRestrictRepeatAnnually(e.currentTarget.checked)}
                      />
                      <span>Repeat every year</span>
                    </label>
                  </div>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">
                      Holiday / Reason Label (optional)
                    </span>
                    <input
                      type="text"
                      maxlength={100}
                      placeholder="e.g. Christmas Day or Cleaner Holiday"
                      class="input input-bordered input-xs w-full"
                      value={restrictLabel()}
                      onInput={(e) => setRestrictLabel(e.currentTarget.value)}
                    />
                  </label>
                  <button
                    type="button"
                    class={`btn btn-xs w-full gap-1.5 ${actionFb.isDone("restrict") ? "btn-success" : "btn-primary"}`}
                    disabled={
                      savingRestriction() ||
                      (!actionFb.isDone("restrict") &&
                        (!selStart() ||
                          (!restrictNoCheckIn() && !restrictNoCheckOut()) ||
                          (!isDraftMode() && !activeManagePropertyId())))
                    }
                    onClick={() => void handleCreateDateRestriction()}
                  >
                    <ActionLabel
                      pending={savingRestriction()}
                      done={actionFb.isDone("restrict")}
                      idle="Save Check-In / Check-Out Rule"
                      pendingText="Saving Rule..."
                      doneText="Rule Saved!"
                    />
                  </button>
                </div>
              </Show>

              <Show when={actionMode() === "rate"}>
                  <div class="space-y-2.5">
                    <div class="grid grid-cols-2 gap-2">
                      <label class="form-control">
                        <span class="label-text text-[11px] font-semibold mb-1">
                          Nightly Rate ($)
                        </span>
                        <input
                          type="number"
                          min={1}
                          step="1"
                          placeholder="e.g. 240"
                          class="input input-bordered input-xs w-full"
                          value={overrideRateDollars()}
                          onInput={(e) => setOverrideRateDollars(e.currentTarget.value)}
                        />
                      </label>
                      <label class="form-control">
                        <span class="label-text text-[11px] font-semibold mb-1">
                          Min Nights (opt)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          placeholder="Default"
                          class="input input-bordered input-xs w-full"
                          value={overrideMinNights()}
                          onInput={(e) => setOverrideMinNights(e.currentTarget.value)}
                        />
                      </label>
                    </div>
                    <label class="form-control">
                      <span class="label-text text-[11px] font-semibold mb-1">
                        Label (optional)
                      </span>
                      <input
                        type="text"
                        maxlength={100}
                        placeholder="e.g. Holiday Weekend"
                        class="input input-bordered input-xs w-full"
                        value={overrideLabel()}
                        onInput={(e) => setOverrideLabel(e.currentTarget.value)}
                      />
                    </label>
                    <button
                      type="button"
                      class={`btn btn-xs w-full gap-1.5 ${actionFb.isDone("rate") ? "btn-success" : "btn-primary"}`}
                      disabled={
                        savingOverride() ||
                        (!actionFb.isDone("rate") &&
                          (!selStart() || !selEnd() || (!isDraftMode() && !activeManagePropertyId())))
                      }
                      onClick={() => void handleCreateRateOverride()}
                    >
                      <ActionLabel
                        pending={savingOverride()}
                        done={actionFb.isDone("rate")}
                        idle="Save Custom Nightly Rate"
                        pendingText="Saving Rate..."
                        doneText="Rate Saved!"
                      />
                    </button>
                  </div>
              </Show>

              <Show when={actionMode() === "block"}>
                <div class="space-y-2.5">
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">Reason</span>
                    <select
                      class="select select-bordered select-xs w-full"
                      value={blockReason()}
                      onChange={(e) =>
                        setBlockReason(
                          e.currentTarget.value === "MAINTENANCE" ? "MAINTENANCE" : "OWNER_BLOCK"
                        )
                      }
                    >
                      <option value="OWNER_BLOCK">Owner Personal Stay</option>
                      <option value="MAINTENANCE">Cleaning / Maintenance</option>
                    </select>
                  </label>
                  <label class="form-control">
                    <span class="label-text text-[11px] font-semibold mb-1">Notes (optional)</span>
                    <input
                      type="text"
                      maxlength={255}
                      placeholder="e.g. Family visit or HVAC service"
                      class="input input-bordered input-xs w-full"
                      value={blockNotes()}
                      onInput={(e) => setBlockNotes(e.currentTarget.value)}
                    />
                  </label>
                  <button
                    type="button"
                    class={`btn btn-xs w-full gap-1.5 ${actionFb.isDone("block") ? "btn-success" : "btn-primary"}`}
                    disabled={
                      savingBlock() ||
                      (!actionFb.isDone("block") &&
                        (!selStart() || !selEnd() || (!isDraftMode() && !activeManagePropertyId())))
                    }
                    onClick={() => void handleCreateManualBlock()}
                  >
                    <ActionLabel
                      pending={savingBlock()}
                      done={actionFb.isDone("block")}
                      idle="Block Selected Dates"
                      pendingText="Blocking Dates..."
                      doneText="Dates Blocked!"
                    />
                  </button>
                </div>
              </Show>
            </div>

            {/* Upcoming Manual Blocks List (with quick Unblock) */}
            <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-2">
              <h3 class="font-bold text-xs uppercase tracking-wide opacity-75">
                Upcoming Manual Blocks ({upcomingManualBlocks().length})
              </h3>
              <Show
                when={upcomingManualBlocks().length > 0}
                fallback={
                  <p class="text-xs opacity-65">No upcoming personal or maintenance blocks.</p>
                }
              >
                <div class="space-y-1.5 max-h-44 overflow-y-auto">
                  <For each={upcomingManualBlocks()}>
                    {(blk) => (
                      <div class="flex items-center justify-between gap-2 rounded-lg border border-base-200 px-2.5 py-1.5 text-xs">
                        <div class="min-w-0">
                          <div class="font-semibold truncate flex items-center gap-1.5">
                            <Show when={isMultiProperty()}>
                              <span
                                class={`w-2 h-2 rounded-full shrink-0 ${
                                  getPropertyPalette(blk.propertyColorIndex).dot
                                }`}
                              />
                            </Show>
                            <span class="truncate">{formatShortRange(blk.start, blk.end)}</span>
                          </div>
                          <div class="text-[11px] opacity-70 truncate">
                            <Show when={isMultiProperty()}>{blk.propertyTitle} · </Show>
                            {blk.reason === "OWNER_BLOCK" ? "Owner Stay" : "Maintenance"}
                            {blk.notes ? ` · ${blk.notes}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error shrink-0"
                          title="Unblock dates"
                          aria-label={`Unblock ${formatUsDate(blk.start)} to ${formatUsDate(blk.end)}`}
                          disabled={deletingBlockId() === blk.id}
                          onClick={() => void handleDeleteManualBlock(blk.propertyId, blk.id)}
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>

            {/* Active Custom Rate Overrides List */}
            <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-2">
              <h3 class="font-bold text-xs uppercase tracking-wide opacity-75">
                Custom Date Rates ({upcomingOverrides().length})
              </h3>
              <Show
                when={upcomingOverrides().length > 0}
                fallback={
                  <p class="text-xs opacity-65">No custom date rate overrides scheduled.</p>
                }
              >
                <div class="space-y-1.5 max-h-44 overflow-y-auto">
                  <For each={upcomingOverrides()}>
                    {(ov) => (
                      <div class="flex items-center justify-between gap-2 rounded-lg border border-base-200 px-2.5 py-1.5 text-xs">
                        <div class="min-w-0">
                          <div class="font-semibold truncate flex items-center gap-1.5">
                            <Show when={isMultiProperty()}>
                              <span
                                class={`w-2 h-2 rounded-full shrink-0 ${
                                  getPropertyPalette(ov.propertyColorIndex).dot
                                }`}
                              />
                            </Show>
                            <span class="truncate">
                              {ov.label || "Custom Rate"} · {formatMoneyCents(ov.nightlyRateCents)}
                              /nt
                            </span>
                          </div>
                          <div class="text-[11px] opacity-70 truncate">
                            <Show when={isMultiProperty()}>{ov.propertyTitle} · </Show>
                            {formatShortRange(ov.start, ov.end)}
                          </div>
                        </div>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error shrink-0"
                          title="Remove custom rate"
                          aria-label={`Remove custom rate ${ov.label || ov.start}`}
                          disabled={deletingOverrideId() === ov.id}
                          onClick={() => void handleDeleteRateOverride(ov.propertyId, ov.id)}
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
            {/* Restricted Check-In / Check-Out Dates List */}
            <div class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-2">
              <h3 class="font-bold text-xs uppercase tracking-wide opacity-75">
                No Check-In / Check-Out Dates ({allDateRestrictions().length})
              </h3>
              <Show
                when={allDateRestrictions().length > 0}
                fallback={
                  <p class="text-xs opacity-65">
                    No holiday or date check-in/check-out restrictions set.
                  </p>
                }
              >
                <div class="space-y-1.5 max-h-44 overflow-y-auto">
                  <For each={allDateRestrictions()}>
                    {(rule) => (
                      <div class="flex items-center justify-between gap-2 rounded-lg border border-base-200 px-2.5 py-1.5 text-xs">
                        <div class="min-w-0 space-y-0.5">
                          <div class="font-semibold truncate flex items-center gap-1.5">
                            <Show when={isMultiProperty()}>
                              <span
                                class={`w-2 h-2 rounded-full shrink-0 ${
                                  getPropertyPalette(rule.propertyColorIndex).dot
                                }`}
                              />
                            </Show>
                            <span class="truncate">
                              {formatUsDate(rule.restrictedDate)}
                              {rule.label ? ` · ${rule.label}` : ""}
                            </span>
                          </div>
                          <div class="flex flex-wrap items-center gap-1 text-[10px]">
                            <Show when={rule.noCheckIn}>
                              <span class="badge badge-warning badge-outline badge-xs">
                                No Check-In
                              </span>
                            </Show>
                            <Show when={rule.noCheckOut}>
                              <span class="badge badge-warning badge-outline badge-xs">
                                No Check-Out
                              </span>
                            </Show>
                            <Show when={rule.repeatAnnually}>
                              <span class="badge badge-ghost badge-xs">Yearly</span>
                            </Show>
                          </div>
                        </div>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error shrink-0"
                          title="Remove date restriction"
                          aria-label={`Remove restriction on ${formatUsDate(rule.restrictedDate)}`}
                          disabled={deletingRestrictionId() === rule.id}
                          onClick={() =>
                            void handleDeleteDateRestriction(rule.propertyId, rule.id)
                          }
                        >
                          <Trash2 class="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
}
