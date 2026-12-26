export interface PropertyDateRestriction {
  id: string;
  restrictedDate: string; // YYYY-MM-DD
  noCheckIn: boolean;
  noCheckOut: boolean;
  repeatAnnually: boolean;
  label: string | null;
}

export interface DayRestrictionStatus {
  noCheckIn: boolean;
  noCheckOut: boolean;
  labels: string[];
}

export function matchesDateRestriction(
  targetIso: string,
  rule: Pick<PropertyDateRestriction, "restrictedDate" | "repeatAnnually">
): boolean {
  const target = targetIso.trim().slice(0, 10);
  const restricted = rule.restrictedDate.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target) || !/^\d{4}-\d{2}-\d{2}$/.test(restricted)) {
    return false;
  }
  if (rule.repeatAnnually) {
    return target.slice(5, 10) === restricted.slice(5, 10);
  }
  return target === restricted;
}

export function getDayRestrictionStatus(
  targetIso: string,
  rules: readonly PropertyDateRestriction[] | undefined
): DayRestrictionStatus {
  if (!rules || rules.length === 0) {
    return { noCheckIn: false, noCheckOut: false, labels: [] };
  }
  let noCheckIn = false;
  let noCheckOut = false;
  const labels: string[] = [];
  for (const rule of rules) {
    if (!matchesDateRestriction(targetIso, rule)) continue;
    if (rule.noCheckIn) noCheckIn = true;
    if (rule.noCheckOut) noCheckOut = true;
    const trimmed = rule.label?.trim();
    if (trimmed && !labels.includes(trimmed)) {
      labels.push(trimmed);
    }
  }
  return { noCheckIn, noCheckOut, labels };
}

export function formatRestrictionBadgeLabel(status: Pick<DayRestrictionStatus, "noCheckIn" | "noCheckOut">): string {
  if (status.noCheckIn && status.noCheckOut) return "No In/Out";
  if (status.noCheckIn) return "No In";
  if (status.noCheckOut) return "No Out";
  return "";
}

export interface HolidayRestrictionPreset {
  label: string;
  date: string; // YYYY-MM-DD (next upcoming occurrence)
  repeatAnnually: boolean;
}

function nthWeekdayOfMonthIso(year: number, month1To12: number, weekday0To6: number, nth: number): string {
  const firstDow = new Date(Date.UTC(year, month1To12 - 1, 1)).getUTCDay();
  const offset = (weekday0To6 - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return `${year}-${String(month1To12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function lastWeekdayOfMonthIso(year: number, month1To12: number, weekday0To6: number): string {
  const lastDay = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month1To12 - 1, lastDay)).getUTCDay();
  const offset = (lastDow - weekday0To6 + 7) % 7;
  const day = lastDay - offset;
  return `${year}-${String(month1To12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function nextOccurrence(todayIso: string, dateForYear: (y: number) => string): string {
  const y = Number(todayIso.slice(0, 4));
  const candidate = dateForYear(y);
  return candidate >= todayIso ? candidate : dateForYear(y + 1);
}

/**
 * Generates upcoming major U.S. holiday presets for 1-click No Check-In / No Check-Out rules.
 */
export function buildUpcomingUsHolidayPresets(todayIso?: string): HolidayRestrictionPreset[] {
  const ref = todayIso ?? new Date().toISOString().slice(0, 10);
  return [
    {
      label: "New Year's Day",
      date: nextOccurrence(ref, (y) => `${y}-01-01`),
      repeatAnnually: true,
    },
    {
      label: "Memorial Day",
      date: nextOccurrence(ref, (y) => lastWeekdayOfMonthIso(y, 5, 1)),
      repeatAnnually: false,
    },
    {
      label: "Independence Day",
      date: nextOccurrence(ref, (y) => `${y}-07-04`),
      repeatAnnually: true,
    },
    {
      label: "Labor Day",
      date: nextOccurrence(ref, (y) => nthWeekdayOfMonthIso(y, 9, 1, 1)),
      repeatAnnually: false,
    },
    {
      label: "Thanksgiving Day",
      date: nextOccurrence(ref, (y) => nthWeekdayOfMonthIso(y, 11, 4, 4)),
      repeatAnnually: false,
    },
    {
      label: "Christmas Eve",
      date: nextOccurrence(ref, (y) => `${y}-12-24`),
      repeatAnnually: true,
    },
    {
      label: "Christmas Day",
      date: nextOccurrence(ref, (y) => `${y}-12-25`),
      repeatAnnually: true,
    },
    {
      label: "New Year's Eve",
      date: nextOccurrence(ref, (y) => `${y}-12-31`),
      repeatAnnually: true,
    },
  ];
}
