/**
 * Pure layout math for Host Calendar reservation & block timeline bars.
 *
 * Half-day check-in / check-out rules:
 * - Check-in after 11:00 AM (default 3:00 PM / hour 15): starts at the 2nd half of the check-in day (+0.5).
 * - Check-in at or before 11:00 AM (hour <= 11): starts at the beginning of the check-in day (+0.0).
 * - Morning check-out (default 11:00 AM / hour <= 12): ends at the 1st half of the checkout day (+0.5).
 * - Late/afternoon check-out (hour > 12): occupies the full checkout day (+1.0).
 */

export const DEFAULT_CHECK_IN_HOUR = 15; // 3:00 PM (after 11 AM)
export const DEFAULT_CHECK_OUT_HOUR = 11; // 11:00 AM (next morning)

export interface CalendarTimelineItem {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyColorIndex: number;
  start: string; // YYYY-MM-DD (check-in / inclusive start)
  end: string; // YYYY-MM-DD (checkout / exclusive end in half-open daterange)
  reason: "BOOKED" | "OWNER_BLOCK" | "MAINTENANCE";
  externalSource: string | null;
  guestName: string | null;
  notes: string | null;
  /** Optional 24-hour check-in hour (0-23). Defaults to 15 (3 PM -> 2nd half of check-in day). */
  checkInHour?: number | null;
  /** Optional 24-hour check-out hour (0-23). Defaults to 11 (11 AM -> 1st half of checkout day). */
  checkOutHour?: number | null;
}

export interface WeekBarSegment {
  item: CalendarTimelineItem;
  /** Fractional column start within the 7-column week (0.0 .. 7.0). */
  segStart: number;
  /** Fractional column end within the 7-column week (0.0 .. 7.0). */
  segEnd: number;
  /** CSS left percentage (0..100). */
  leftPercent: number;
  /** CSS width percentage (0..100). */
  widthPercent: number;
  /** True when the reservation actually begins inside this week row (rounded left edge). */
  startsInWeek: boolean;
  /** True when the reservation actually ends inside this week row (rounded right edge). */
  endsInWeek: boolean;
  /** Vertical lane index (0-based) for non-overlapping stacked bars. */
  lane: number;
  /** Primary display text shown inside the reservation bar. */
  displayLabel: string;
}

export interface MonthWeekRow {
  weekIndex: number;
  weekStartIso: string;
  days: Array<{ iso: string; day: number; dow: number } | null>;
  visMinCol: number;
  visMaxCol: number;
  segments: WeekBarSegment[];
  laneCount: number;
}

const MS_PER_DAY = 86_400_000;

export function diffIsoDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / MS_PER_DAY);
}

export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Returns the fractional day offset (0.0 or 0.5) where a reservation bar starts on its check-in day.
 * Check-in strictly after 11:00 AM starts at the 2nd half of the day (0.5).
 */
export function getCheckInDayOffset(checkInHour?: number | null): number {
  const hour = typeof checkInHour === "number" && Number.isFinite(checkInHour)
    ? checkInHour
    : DEFAULT_CHECK_IN_HOUR;
  return hour > 11 ? 0.5 : 0;
}

/**
 * Returns the fractional day offset (0.5 or 1.0) where a reservation bar ends on its check-out day.
 * Morning check-out (<= 12:00 PM) shows the 1st half of the checkout day (0.5).
 */
export function getCheckOutDayOffset(checkOutHour?: number | null): number {
  const hour = typeof checkOutHour === "number" && Number.isFinite(checkOutHour)
    ? checkOutHour
    : DEFAULT_CHECK_OUT_HOUR;
  return hour <= 12 ? 0.5 : 1;
}

/**
 * Formats the primary text rendered inside a reservation / block bar.
 */
export function formatTimelineBarLabel(
  item: CalendarTimelineItem,
  showPropertyName: boolean
): string {
  let personOrReason: string;
  if (item.guestName && item.guestName.trim()) {
    personOrReason = item.guestName.trim();
  } else if (item.externalSource) {
    const src =
      item.externalSource === "AIRBNB"
        ? "Airbnb"
        : item.externalSource === "VRBO"
          ? "Vrbo"
          : item.externalSource;
    personOrReason = item.notes?.trim() ? `${src}: ${item.notes.trim()}` : `${src} Guest`;
  } else if (item.reason === "BOOKED") {
    personOrReason = "Guest Booking";
  } else if (item.reason === "OWNER_BLOCK") {
    personOrReason = item.notes?.trim() ? `Owner: ${item.notes.trim()}` : "Owner Stay";
  } else {
    personOrReason = item.notes?.trim() ? `Maint: ${item.notes.trim()}` : "Maintenance";
  }

  if (showPropertyName && item.propertyTitle.trim()) {
    return `${personOrReason} · ${item.propertyTitle.trim()}`;
  }
  return personOrReason;
}

/**
 * Builds week rows for a calendar month and computes half-day positioned,
 * non-overlapping reservation bars for every week row.
 */
export function buildMonthWeeksWithBars(
  year: number,
  monthZeroIndexed: number,
  items: CalendarTimelineItem[],
  showPropertyName: boolean
): MonthWeekRow[] {
  const firstDow = new Date(Date.UTC(year, monthZeroIndexed, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthZeroIndexed + 1, 0)).getUTCDate();
  const toIso = (d: number) =>
    `${year}-${String(monthZeroIndexed + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  const flatCells: Array<{ iso: string; day: number; dow: number } | null> = [];
  for (let i = 0; i < firstDow; i++) flatCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    flatCells.push({ iso: toIso(d), day: d, dow: (firstDow + d - 1) % 7 });
  }
  while (flatCells.length % 7 !== 0) flatCells.push(null);

  const firstMonthIso = toIso(1);
  const weeks: MonthWeekRow[] = [];

  for (let w = 0; w < flatCells.length / 7; w++) {
    const days = flatCells.slice(w * 7, w * 7 + 7);
    const weekStartIso = addIsoDays(firstMonthIso, w * 7 - firstDow);

    let visMinCol = 7;
    let visMaxCol = 0;
    for (let col = 0; col < 7; col++) {
      if (days[col] !== null) {
        if (col < visMinCol) visMinCol = col;
        if (col + 1 > visMaxCol) visMaxCol = col + 1;
      }
    }

    const rawSegments: Array<Omit<WeekBarSegment, "lane">> = [];

    for (const item of items) {
      if (!item.start || !item.end || item.end <= item.start) continue;

      const checkInOffset = getCheckInDayOffset(item.checkInHour);
      const checkOutOffset = getCheckOutDayOffset(item.checkOutHour);

      const rawStart = diffIsoDays(weekStartIso, item.start) + checkInOffset;
      const rawEnd = diffIsoDays(weekStartIso, item.end) + checkOutOffset;

      if (rawEnd <= visMinCol || rawStart >= visMaxCol) continue;

      const segStart = Math.max(visMinCol, rawStart);
      const segEnd = Math.min(visMaxCol, rawEnd);
      if (segEnd <= segStart) continue;

      rawSegments.push({
        item,
        segStart,
        segEnd,
        leftPercent: (segStart / 7) * 100,
        widthPercent: ((segEnd - segStart) / 7) * 100,
        startsInWeek: rawStart >= visMinCol,
        endsInWeek: rawEnd <= visMaxCol,
        displayLabel: formatTimelineBarLabel(item, showPropertyName),
      });
    }

    // Sort by property order (keeps multi-property rows visually grouped), then start column
    rawSegments.sort((a, b) => {
      if (a.item.propertyColorIndex !== b.item.propertyColorIndex) {
        return a.item.propertyColorIndex - b.item.propertyColorIndex;
      }
      if (a.segStart !== b.segStart) return a.segStart - b.segStart;
      return b.segEnd - a.segEnd;
    });

    // Greedy interval packing per lane.
    // Same-day turnover (endPos === next.startPos) shares the SAME lane for the same property!
    const laneEndByIndex: Array<{ end: number; propertyId: string }> = [];
    const segments: WeekBarSegment[] = [];

    for (const seg of rawSegments) {
      let assignedLane = -1;
      for (let laneIdx = 0; laneIdx < laneEndByIndex.length; laneIdx++) {
        const laneState = laneEndByIndex[laneIdx]!;
        const sameProperty = laneState.propertyId === seg.item.propertyId;
        // When multiple properties are shown, keep each property on its own lane if overlapping;
        // allow same-property turnover or non-overlapping bars to reuse a lane cleanly.
        if (laneState.end <= seg.segStart && (sameProperty || !showPropertyName)) {
          assignedLane = laneIdx;
          laneEndByIndex[laneIdx] = { end: seg.segEnd, propertyId: seg.item.propertyId };
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneEndByIndex.length;
        laneEndByIndex.push({ end: seg.segEnd, propertyId: seg.item.propertyId });
      }
      segments.push({ ...seg, lane: assignedLane });
    }

    weeks.push({
      weekIndex: w,
      weekStartIso,
      days,
      visMinCol,
      visMaxCol,
      segments,
      laneCount: laneEndByIndex.length,
    });
  }

  return weeks;
}

export interface PropertyPaletteStyle {
  dot: string;
  bar: string;
  pillActive: string;
}

export const PROPERTY_COLOR_PALETTE: PropertyPaletteStyle[] = [
  {
    dot: "bg-primary",
    bar: "bg-primary text-primary-content border-primary/80 hover:brightness-110",
    pillActive: "border-primary bg-primary/10 text-base-content",
  },
  {
    dot: "bg-secondary",
    bar: "bg-secondary text-secondary-content border-secondary/80 hover:brightness-110",
    pillActive: "border-secondary bg-secondary/10 text-base-content",
  },
  {
    dot: "bg-accent",
    bar: "bg-accent text-accent-content border-accent/80 hover:brightness-110",
    pillActive: "border-accent bg-accent/10 text-base-content",
  },
  {
    dot: "bg-info",
    bar: "bg-info text-info-content border-info/80 hover:brightness-110",
    pillActive: "border-info bg-info/10 text-base-content",
  },
  {
    dot: "bg-success",
    bar: "bg-success text-success-content border-success/80 hover:brightness-110",
    pillActive: "border-success bg-success/10 text-base-content",
  },
  {
    dot: "bg-warning",
    bar: "bg-warning text-warning-content border-warning/80 hover:brightness-110",
    pillActive: "border-warning bg-warning/15 text-base-content",
  },
  {
    dot: "bg-error",
    bar: "bg-error text-error-content border-error/80 hover:brightness-110",
    pillActive: "border-error bg-error/10 text-base-content",
  },
];

export function getPropertyPalette(index: number): PropertyPaletteStyle {
  const safe = ((index % PROPERTY_COLOR_PALETTE.length) + PROPERTY_COLOR_PALETTE.length) %
    PROPERTY_COLOR_PALETTE.length;
  return PROPERTY_COLOR_PALETTE[safe]!;
}
